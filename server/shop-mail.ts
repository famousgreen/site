export type MailMessage = Readonly<{
  to: string
  subject: string
  text: string
  idempotencyKey: string
}>

export type MailTransport = {
  send(message: MailMessage): Promise<{ id: string }>
}

export class MailDeliveryError extends Error {
  readonly retryable: boolean
  readonly retryAfterMs?: number

  constructor(retryable: boolean, retryAfterMs?: number) {
    super(retryable ? 'Mail service temporarily unavailable' : 'Mail request rejected')
    this.name = 'MailDeliveryError'
    this.retryable = retryable
    this.retryAfterMs = retryAfterMs
  }
}

const retryAfter = (value: string | null, now: number) => {
  if (!value) return undefined
  const delay = /^\d+$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - now
  return Number.isFinite(delay) ? Math.max(0, delay) : undefined
}

const jsonObject = async (response: Response) => {
  const value: unknown = await response.json().catch(() => undefined)
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined
}

export const createResendTransport = ({
  apiKey,
  from,
  fetcher = fetch,
  now = Date.now,
}: {
  apiKey: string
  from: string
  fetcher?: typeof fetch
  now?: () => number
}): MailTransport => ({
  async send({ to, subject, text, idempotencyKey }) {
    if (!apiKey || !from || !/^[!-~]{1,256}$/.test(idempotencyKey)) {
      throw new MailDeliveryError(false)
    }

    let response: Response
    try {
      response = await fetcher('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({ from, to: [to], subject, text }),
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
      })
    } catch {
      throw new MailDeliveryError(true)
    }

    if (response.ok) {
      const payload = await jsonObject(response)
      // An unusable response to an accepted request may still mean it was sent.
      if (typeof payload?.id !== 'string' || !payload.id.trim()) throw new MailDeliveryError(true)
      return { id: payload.id }
    }

    const { status } = response
    const concurrent = status === 409
      && (await jsonObject(response))?.name === 'concurrent_idempotent_requests'
    if (status !== 409) void response.body?.cancel().catch(() => undefined)
    const retryable = concurrent || status === 408 || status === 429 || (status >= 500 && status <= 599)
    // Never propagate provider messages: they may contain the recipient or message.
    throw new MailDeliveryError(retryable, retryable ? retryAfter(response.headers.get('retry-after'), now()) : undefined)
  },
})
