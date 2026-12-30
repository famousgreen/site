import { randomUUID } from 'node:crypto'
import { MailDeliveryError } from './shop-mail.js'
import type { MailMessage, MailTransport } from './shop-mail.js'
import type { createShopStore, Customer, Reminder, ShopState } from './shop-store.js'

export type ReminderEmailJob = {
  version: string
  dueAt: number
  expiresAt: number
  status: 'pending' | 'inflight' | 'sent' | 'expired' | 'failed' | 'cancelled'
  attempts: number
  nextAttemptAt?: number
  leaseUntil?: number
  message?: MailMessage
  sentAt?: number
}

const minute = 60_000
const hour = 60 * minute
const maxAttempts = 8
const leaseDuration = minute // Longer than the Resend request timeout.
const paris = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', timeZoneName: 'longOffset' })

const parisOffset = (instant: number) => {
  const zone = paris.formatToParts(instant).find(({ type }) => type === 'timeZoneName')?.value
  const [, sign, hours, minutes, seconds] = /^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(zone ?? '') ?? []
  return sign ? (sign === '+' ? 1 : -1) * (Number(hours) * hour + Number(minutes) * minute + Number(seconds ?? 0) * 1_000) : 0
}

// These wall times (09:00 and 00:00 in Paris) are outside the DST overlap/gap.
const parisInstant = (day: Date, localHour: number) => {
  const utc = new Date(day).setUTCHours(localHour)
  return utc - parisOffset(utc - parisOffset(utc))
}

const newJob = (date: string, optedInAt: number): ReminderEmailJob => {
  const job: ReminderEmailJob = { version: randomUUID(), dueAt: 0, expiresAt: 0, status: 'expired', attempts: 0 }
  const day = new Date(`${date}T00:00:00Z`)
  if (!Number.isFinite(optedInAt) || !Number.isFinite(day.valueOf()) || day.toISOString().slice(0, 10) !== date) return job

  const before = new Date(day)
  before.setUTCDate(before.getUTCDate() - 2)
  const after = new Date(day)
  after.setUTCDate(after.getUTCDate() + 1)
  const dueAt = Math.max(parisInstant(before, 9), optedInAt)
  const expiresAt = parisInstant(after, 0)
  return { ...job, dueAt, expiresAt, status: dueAt < expiresAt ? 'pending' : 'expired' }
}

// Run in the same store transaction as the customer preference update.
export const setReminderEmailPreference = (reminder: Reminder, enabled: boolean, now: number): void => {
  const previouslyEnabled = reminder.email
  reminder.email = enabled
  if (!enabled) {
    if (reminder.emailJob?.attempts === 0) delete reminder.emailJob
    // Keep an attempted version and its result. If re-enabled, never replace a
    // key that Resend might already have accepted for this reminder.
  } else if (!reminder.emailJob) {
    reminder.emailJob = newJob(reminder.date, previouslyEnabled ? Date.parse(reminder.createdAt) : now)
  }
}

const verified = (customer: Customer | undefined, now: number): customer is Customer => {
  const at = Date.parse(customer?.emailVerifiedAt ?? '')
  return Boolean(customer && customer.status !== 'blocked' && Number.isFinite(at) && at <= now)
}

type Action = 'migrate' | 'expired' | 'failed' | 'cancelled' | 'send'
const nextAction = (reminder: Reminder, customer: Customer | undefined, now: number): Action | undefined => {
  const job = reminder.emailJob
  if (!job) return reminder.email ? 'migrate' : undefined
  if (job.status !== 'pending' && job.status !== 'inflight') return
  if (job.status === 'inflight' && (job.leaseUntil ?? 0) > now) return
  if (now >= job.expiresAt) return 'expired'
  if (job.attempts >= maxAttempts) return 'failed'
  if (!customer || (job.message && job.message.to !== customer.email)) return 'cancelled'
  if (reminder.email && (job.nextAttemptAt ?? job.dueAt) <= now && verified(customer, now)) return 'send'
}

const finish = (job: ReminderEmailJob, status: 'sent' | 'expired' | 'failed' | 'cancelled', sentAt?: number) => {
  job.status = status
  if (sentAt !== undefined) job.sentAt = sentAt
  delete job.message
  delete job.leaseUntil
  delete job.nextAttemptAt
}

const reminderMessage = (reminder: Reminder, customer: Customer, version: string): MailMessage => ({
  to: customer.email,
  subject: 'Un rappel de votre fleuriste',
  text: `Bonjour,\n\nVous avez prévu un rappel « ${reminder.label} » le ${reminder.date.split('-').reverse().join('/')}.\n\nÀ bientôt !`,
  idempotencyKey: `shop-reminder/${version}`,
})

type Claim = { reminderId: string; version: string; attempt: number; previousExpiry: number; message: MailMessage }
const customersById = (state: ShopState) => new Map(state.customers.map((customer) => [customer.id, customer]))
const matchingClaim = (reminder: Reminder | undefined, claim: Claim) => {
  const job = reminder?.emailJob
  return job?.status === 'inflight' && job.version === claim.version && job.attempts === claim.attempt ? job : undefined
}

export const createReminderEmailRunner = ({
  store,
  transport,
  now = Date.now,
  random = Math.random,
}: {
  store: ReturnType<typeof createShopStore>
  transport: MailTransport
  now?: () => number
  random?: () => number
}) => {
  const claimNext = async () => {
    const snapshot = await store.read()
    const customers = customersById(snapshot)
    const checkedAt = now()
    // The JSON store rewrites/fsyncs the entire file for every change. Idle
    // scans and unverified reminders should not incur those writes.
    if (!snapshot.reminders.some((item) => nextAction(item, customers.get(item.customerId), checkedAt))) return

    return store.change((state) => {
      const current = now()
      const byId = customersById(state)
      let claim: Claim | undefined
      for (const reminder of state.reminders) {
        const customer = byId.get(reminder.customerId)
        if (nextAction(reminder, customer, current) === 'migrate') {
          setReminderEmailPreference(reminder, true, current)
        }
        const job = reminder.emailJob
        if (!job) continue
        const action = nextAction(reminder, customer, current)
        if (action === 'expired' || action === 'failed' || action === 'cancelled') finish(job, action)
        else if (action === 'send' && customer && !claim) {
          const message = job.message ?? reminderMessage(reminder, customer, job.version)
          const previousExpiry = job.expiresAt
          // Persist the cutoff before sending: after a crash this claim may
          // already have reached Resend, which keeps the key for only 24h.
          if (!job.attempts) job.expiresAt = Math.min(previousExpiry, current + 23 * hour)
          job.message = message
          job.status = 'inflight'
          job.attempts++
          job.leaseUntil = current + leaseDuration
          claim = { reminderId: reminder.id, version: job.version, attempt: job.attempts, previousExpiry, message }
        }
      }
      return claim
    })
  }

  const deliver = async (claim: Claim) => {
    const state = await store.read()
    const reminder = state.reminders.find(({ id }) => id === claim.reminderId)
    const customer = state.customers.find(({ id }) => id === reminder?.customerId)
    const job = matchingClaim(reminder, claim)
    if (!job) return
    const startedAt = now()
    const admitted = Boolean(reminder?.email && (job.leaseUntil ?? 0) > startedAt
      && (job.nextAttemptAt ?? job.dueAt) <= startedAt && job.expiresAt > startedAt
      && verified(customer, startedAt) && customer.email === claim.message.to)

    // No yield between the final cancellation/verification check and send.
    // Once dispatched the provider request cannot be recalled.
    let result: 'sent' | 'retry' | 'failed' | 'skipped' = 'skipped'
    let retryAfterMs = 0
    if (admitted) {
      try {
        await transport.send({ ...claim.message })
        result = 'sent'
      } catch (error) {
        result = error instanceof MailDeliveryError && !error.retryable ? 'failed' : 'retry'
        if (error instanceof MailDeliveryError && Number.isFinite(error.retryAfterMs)) {
          retryAfterMs = error.retryAfterMs ?? 0
        }
      }
    }

    await store.change((draft) => {
      const current = matchingClaim(draft.reminders.find(({ id }) => id === claim.reminderId), claim)
      if (!current) return // Deleted/replaced reminder, or a stale lease owner.
      const completedAt = now()
      if (result === 'sent') finish(current, 'sent', completedAt)
      else if (result === 'failed') finish(current, 'failed')
      else if (result === 'skipped') {
        // No provider call occurred. Preserve any message/key used by earlier
        // attempts, but don't start the dedupe window on a skipped first claim.
        current.attempts--
        if (!current.attempts) {
          delete current.message
          current.expiresAt = claim.previousExpiry
        }
        if (completedAt >= current.expiresAt) finish(current, 'expired')
        else {
          current.status = 'pending'
          delete current.leaseUntil
        }
      } else if (completedAt >= current.expiresAt) finish(current, 'expired')
      else if (current.attempts >= maxAttempts) finish(current, 'failed')
      else {
        const capped = Math.min(hour, minute * 2 ** (current.attempts - 1))
        const delay = Math.max(Math.round(capped * (0.5 + 0.5 * random())), retryAfterMs)
        const nextAttemptAt = completedAt + delay
        if (nextAttemptAt >= current.expiresAt) finish(current, 'expired')
        else {
          current.status = 'pending'
          current.nextAttemptAt = nextAttemptAt
          delete current.leaseUntil
        }
      }
    })
  }

  let running: Promise<void> | undefined
  return {
    runDue(): Promise<void> {
      return running ??= (async () => {
        // Bound each tick's work so a backlog can't keep a run alive forever.
        for (let count = 0; count < 20; count++) {
          const claim = await claimNext()
          if (!claim) return
          await deliver(claim)
        }
      })().finally(() => { running = undefined })
    },
  }
}
