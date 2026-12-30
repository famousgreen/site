import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { createResendTransport, MailDeliveryError } from '../server/shop-mail.js'
import type { MailMessage, MailTransport } from '../server/shop-mail.js'
import { createReminderEmailRunner, setReminderEmailPreference } from '../server/shop-reminder-jobs.js'
import { createShopStore } from '../server/shop-store.js'
import type { Customer, Reminder } from '../server/shop-store.js'

const clock = {
  created: Date.parse('2026-07-26T14:00:00Z'),
  due: Date.parse('2026-07-29T07:00:00Z'),
  occasionEnds: Date.parse('2026-07-31T22:00:00Z'),
}
const hour = 3_600_000
const account: Customer = {
  id: 'customer-1', email: 'account@example.test', name: 'Camille', password: 'unused',
  status: 'active', createdAt: new Date(clock.created).toISOString(), loyaltyPoints: 0,
  emailVerifiedAt: new Date(clock.created).toISOString(),
}
const reminder = (date = '2026-07-31'): Reminder => ({
  id: 'reminder-1', customerId: account.id, date, label: 'Anniversaire', email: false, createdAt: account.createdAt,
})
const sample: MailMessage = {
  to: account.email, subject: 'Vérifiez votre adresse', text: 'Code de test : 123456',
  idempotencyKey: 'verify/test-id',
}
const fixture = async (t: TestContext, optedIn = reminder(), customer = account) => {
  const directory = await mkdtemp(join(tmpdir(), 'shop-mail-test-'))
  const path = join(directory, 'shop.json')
  t.after(() => rm(directory, { recursive: true, force: true }))
  const store = createShopStore(path)
  await store.change((state) => {
    state.customers.push({ ...customer })
    state.reminders.push(optedIn)
  })
  return { path, store }
}
const enable = (item = reminder(), at = clock.created) => {
  setReminderEmailPreference(item, true, at)
  return item
}
const recording = () => {
  const sent: MailMessage[] = []
  const transport: MailTransport = { async send(payload) { sent.push(payload); return { id: 'test-id' } } }
  return { sent, transport }
}
const deferred = () => {
  let resolve!: () => void
  const promise = new Promise<void>((complete) => { resolve = complete })
  return { promise, resolve }
}

test('Resend transport sends the documented plain-text payload with a stable request key', async () => {
  const transport = createResendTransport({
    apiKey: 'test-key',
    from: 'Fleuriste <sender@example.test>',
    fetcher: async (target, options) => {
      assert.equal(target, 'https://api.resend.com/emails')
      assert.equal(options?.method, 'POST')
      assert.equal(options?.redirect, 'error')
      assert.ok(options?.signal)
      const headers = new Headers(options.headers)
      assert.equal(headers.get('Authorization'), 'Bearer test-key')
      assert.equal(headers.get('Content-Type'), 'application/json')
      assert.equal(headers.get('Idempotency-Key'), sample.idempotencyKey)
      assert.deepEqual(JSON.parse(String(options.body)), {
        from: 'Fleuriste <sender@example.test>', to: [sample.to], subject: sample.subject, text: sample.text,
      })
      return Response.json({ id: 'resend-message-id' })
    },
  })
  assert.deepEqual(await transport.send(sample), { id: 'resend-message-id' })
})

test('translates provider and network errors without leaking response contents', async () => {
  const privateText = 'private@example.test test-key 123456'
  const cases: { reply: () => Response; retryable: boolean; after?: number }[] = [
    { reply: () => { throw new Error(privateText) }, retryable: true },
    { reply: () => Response.json({ unrelated: privateText }), retryable: true },
    { reply: () => new Response(privateText, { status: 429, headers: { 'Retry-After': '27' } }), retryable: true, after: 27_000 },
    { reply: () => new Response(privateText, { status: 503, headers: { 'Retry-After': new Date(clock.due + 5000).toUTCString() } }), retryable: true, after: 5000 },
    { reply: () => Response.json({ name: 'concurrent_idempotent_requests', message: privateText }, { status: 409 }), retryable: true },
    { reply: () => Response.json({ name: 'invalid_idempotent_request', message: privateText }, { status: 409 }), retryable: false },
    { reply: () => new Response(privateText, { status: 422 }), retryable: false },
  ]
  for (const { reply, retryable, after } of cases) {
    const transport = createResendTransport({
      apiKey: 'test-key', from: 'sender@example.test', fetcher: async () => reply(), now: () => clock.due,
    })
    await assert.rejects(transport.send(sample), (error) => {
      assert.ok(error instanceof MailDeliveryError)
      assert.equal(error.retryable, retryable)
      assert.equal(error.retryAfterMs, after)
      assert.doesNotMatch(error.stack ?? '', /private@example|test-key|123456/)
      return true
    })
  }
})

test('uses Paris calendar dates across DST and explicitly expires close opt-ins at Paris midnight', () => {
  const spring = enable(reminder('2026-03-31'), Date.parse('2026-03-26T12:00Z'))
  const fall = enable(reminder('2026-10-27'), Date.parse('2026-10-22T12:00Z'))
  const lastMinute = Date.parse('2026-10-27T22:59Z')
  const close = enable(reminder('2026-10-27'), lastMinute)
  assert.equal(spring.emailJob?.dueAt, Date.parse('2026-03-29T07:00Z'))
  assert.equal(fall.emailJob?.dueAt, Date.parse('2026-10-25T08:00Z'))
  assert.equal(fall.emailJob?.expiresAt, Date.parse('2026-10-27T23:00Z'))
  assert.equal(close.emailJob?.dueAt, lastMinute)
  assert.equal(close.emailJob?.expiresAt, lastMinute + 60_000)
  assert.equal(enable(reminder('2026-10-27'), lastMinute + 60_000).emailJob?.status, 'expired')
})

test('catches up eligible legacy opt-ins verified late, without sending after the occasion', async (t) => {
  let now = clock.due - 1
  const legacy = { ...reminder(), email: true }
  const { store, path } = await fixture(t, legacy, { ...account, emailVerifiedAt: undefined })
  await store.change((state) => {
    state.reminders.push({ ...legacy, id: 'stale', date: '2026-07-28' })
  })
  const { sent, transport } = recording()
  let runner = createReminderEmailRunner({ store, transport, now: () => now })
  await runner.runDue()
  assert.equal((await store.read()).reminders[0].emailJob?.dueAt, clock.due)
  assert.equal((await store.read()).reminders[1].emailJob?.status, 'expired')
  now = clock.due + 24 * hour
  await runner.runDue()
  assert.equal(sent.length, 0)
  assert.equal((await store.read()).reminders[0].emailJob?.attempts, 0)
  assert.equal((await store.read()).reminders[0].emailJob?.expiresAt, clock.occasionEnds)
  await store.change((state) => { state.customers[0].emailVerifiedAt = new Date(now).toISOString() })
  const reopened = createShopStore(path)
  runner = createReminderEmailRunner({ store: reopened, transport, now: () => now })
  await runner.runDue()
  assert.equal(sent.length, 1)
  assert.equal(sent[0].to, account.email)
  assert.match(sent[0].text, /Anniversaire.*31\/07\/2026/)
  assert.equal((await reopened.read()).reminders[0].emailJob?.status, 'sent')
  assert.equal((await reopened.read()).reminders[0].emailJob?.expiresAt, now + 23 * hour)
  assert.equal((await reopened.read()).reminders[0].emailJob?.message, undefined)
  assert.equal((await reopened.read()).reminders[1].emailJob?.status, 'expired')
})

test('serializes competing ticks and reclaims a crash after provider acceptance using the same key and payload', async (t) => {
  let now = clock.due
  const { store, path } = await fixture(t, enable())
  const requests: MailMessage[] = []
  const accepted = new Map<string, MailMessage>()
  const ready = deferred()
  const response = deferred()
  const transport: MailTransport = {
    async send(message) {
      requests.push(message)
      const prior = accepted.get(message.idempotencyKey)
      if (prior) assert.deepEqual(prior, message)
      else {
        accepted.set(message.idempotencyKey, message)
        ready.resolve()
        await response.promise
      }
      return { id: 'same-provider-id' }
    },
  }
  let writes = 0
  const failSettle: typeof store = {
    ...store,
    async change(update) {
      if (++writes === 2) throw new Error('simulated stop before recording provider result')
      return store.change(update)
    },
  }
  const runner = createReminderEmailRunner({ store: failSettle, transport, now: () => now })
  const running = runner.runDue()
  assert.equal(runner.runDue(), running)
  await ready.promise
  await createReminderEmailRunner({ store, transport, now: () => now }).runDue()
  assert.equal(requests.length, 1)
  response.resolve()
  await assert.rejects(running, /simulated stop/)

  const reopened = createShopStore(path)
  const recovery = createReminderEmailRunner({ store: reopened, transport, now: () => now })
  const old = (await reopened.read()).reminders[0].emailJob
  assert.equal(old?.status, 'inflight')
  assert.equal(old.expiresAt, clock.due + 23 * hour)
  assert.ok(old.leaseUntil)
  now = old.leaseUntil - 1
  await recovery.runDue()
  assert.equal(requests.length, 1)
  now++
  await recovery.runDue()
  await recovery.runDue()
  assert.equal(requests.length, 2)
  assert.equal(accepted.size, 1)
  assert.equal((await reopened.read()).reminders[0].emailJob?.status, 'sent')
  assert.equal((await reopened.read()).reminders[0].emailJob?.expiresAt, old.expiresAt)
})

test('a runner cannot dispatch its stale claim after another runner reclaims the lease', async (t) => {
  let now = clock.due
  const { store } = await fixture(t, enable())
  const { sent, transport } = recording()
  const replacement = createReminderEmailRunner({ store, transport, now: () => now })
  let intercepted = false
  const delayed: typeof store = {
    ...store,
    async change(update) {
      const value = await store.change(update)
      if (!intercepted) {
        intercepted = true
        const leaseUntil = (await store.read()).reminders[0].emailJob?.leaseUntil
        assert.ok(leaseUntil)
        now = leaseUntil
        await replacement.runDue()
      }
      return value
    },
  }
  await createReminderEmailRunner({ store: delayed, transport, now: () => now }).runDue()
  assert.equal(sent.length, 1)
  const job = (await store.read()).reminders[0].emailJob
  assert.equal(job?.attempts, 2)
  assert.equal(job?.status, 'sent')
})

test('applies jitter and Retry-After, keeps the request immutable, and stops on permanent failure', async (t) => {
  let now = clock.due
  const { store } = await fixture(t, enable())
  const requests: MailMessage[] = []
  const runner = createReminderEmailRunner({
    store, now: () => now, random: () => 0.5,
    transport: {
      async send(message) {
        requests.push(message)
        if (requests.length === 1) throw new MailDeliveryError(true)
        if (requests.length === 2) throw new MailDeliveryError(true, 180_000)
        throw new MailDeliveryError(false)
      },
    },
  })
  await runner.runDue()
  assert.equal((await store.read()).reminders[0].emailJob?.nextAttemptAt, now + 45_000)
  now += 44_999
  await runner.runDue()
  assert.equal(requests.length, 1)
  now++
  await store.change((state) => { state.reminders[0].label = 'Changed after first request' })
  await runner.runDue()
  assert.equal((await store.read()).reminders[0].emailJob?.nextAttemptAt, now + 180_000)
  now += 180_000
  await runner.runDue()
  assert.deepEqual(requests, [requests[0], requests[0], requests[0]])
  assert.equal((await store.read()).reminders[0].emailJob?.status, 'failed')
  now += hour
  await runner.runDue()
  assert.equal(requests.length, 3)
})

test('bounds retries by count and by the idempotency window, including abandoned leases', async (t) => {
  const { store, path } = await fixture(t, enable())
  let now = clock.due
  const requests: string[] = []
  const transport: MailTransport = {
    async send({ idempotencyKey }) { requests.push(idempotencyKey); throw new MailDeliveryError(true) },
  }
  const run = createReminderEmailRunner({ store, transport, now: () => now }).runDue
  for (let attempt = 0; attempt < 8; attempt++) {
    await run()
    now = (await store.read()).reminders[0].emailJob?.nextAttemptAt ?? now
  }
  assert.equal(requests.length, 8)
  assert.equal(new Set(requests).size, 1)
  assert.equal((await store.read()).reminders[0].emailJob?.status, 'failed')

  await store.change((state) => {
    const late = enable()
    if (!late.emailJob) throw new Error('missing job')
    Object.assign(late.emailJob, { status: 'inflight', attempts: 1, leaseUntil: clock.due + 60_000, expiresAt: clock.due + 23 * hour })
    state.reminders = [late]
  })
  const reopened = createShopStore(path)
  now = clock.due + 24 * hour
  await createReminderEmailRunner({ store: reopened, transport, now: () => now }).runDue()
  assert.equal(requests.length, 8)
  assert.equal((await reopened.read()).reminders[0].emailJob?.status, 'expired')
})

test('does not retry at or after the event-day expiry even when the provider requests it', async (t) => {
  const now = Date.parse('2026-07-31T21:59Z')
  const { store } = await fixture(t, enable(reminder(), now))
  const transport: MailTransport = { async send() { throw new MailDeliveryError(true, 60_000) } }
  await createReminderEmailRunner({ store, transport, now: () => now }).runDue()
  const job = (await store.read()).reminders[0].emailJob
  assert.equal(job?.attempts, 1)
  assert.equal(job?.status, 'expired')
  assert.equal(job?.nextAttemptAt, undefined)
})

test('honors committed opt-out, deletion, verification revocation, and expiry after a claim but before dispatch', async (t) => {
  for (const action of ['opt-out', 'delete', 'revoke', 'expire'] as const) {
    await t.test(action, async (subtest) => {
      let now = clock.due
      let intercepted = false
      const { store } = await fixture(subtest, enable())
      const { sent, transport } = recording()
      const wrapped: typeof store = {
        ...store,
        async change(update) {
          const value = await store.change(update)
          if (!intercepted) {
            intercepted = true
            await store.change((state) => {
              const entry = state.reminders[0]
              if (action === 'opt-out') setReminderEmailPreference(entry, false, now)
              if (action === 'delete') state.reminders = []
              if (action === 'revoke') delete state.customers[0].emailVerifiedAt
              if (action === 'expire') now = clock.occasionEnds
            })
          }
          return value
        },
      }
      await createReminderEmailRunner({ store: wrapped, transport, now: () => now }).runDue()
      assert.deepEqual(sent, [])
      const saved = (await store.read()).reminders[0]
      if (action === 'delete') assert.equal(saved, undefined)
      if (action === 'expire') assert.equal(saved.emailJob?.status, 'expired')
      if (action === 'opt-out' || action === 'revoke') {
        assert.equal(saved.emailJob?.attempts, 0)
        assert.equal(saved.emailJob?.message, undefined)
        assert.equal(saved.emailJob?.expiresAt, clock.occasionEnds)
      }
    })
  }
})

test('does not retry after opt-out or send to an address changed after the first attempt', async (t) => {
  let now = clock.due
  const { store } = await fixture(t, enable())
  const pending = deferred()
  const called = deferred()
  const requests: MailMessage[] = []
  const runner = createReminderEmailRunner({
    store, now: () => now, random: () => 0,
    transport: {
      async send(message) {
        requests.push(message)
        called.resolve()
        await pending.promise
        throw new MailDeliveryError(true)
      },
    },
  })
  const running = runner.runDue()
  await called.promise
  await store.change((state) => setReminderEmailPreference(state.reminders[0], false, now))
  pending.resolve()
  await running
  now += 60_000
  await runner.runDue()
  assert.equal(requests.length, 1)
  await store.change((state) => {
    state.customers[0].email = 'new-address@example.test'
    state.customers[0].emailVerifiedAt = new Date(now).toISOString()
    setReminderEmailPreference(state.reminders[0], true, now)
  })
  await runner.runDue()
  assert.equal(requests.length, 1)
  assert.equal((await store.read()).reminders[0].emailJob?.status, 'cancelled')
})
