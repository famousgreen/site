import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'

export class ShopError extends Error {
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }

  readonly status: number
}

export const fail = (status: number, message: string): never => { throw new ShopError(status, message) }
export const digest = (value: string) => createHash('sha256').update(value).digest('hex')
export const token = () => randomBytes(32).toString('base64url')
export const equal = (a: string, b: string) => timingSafeEqual(Buffer.from(digest(a), 'hex'), Buffer.from(digest(b), 'hex'))

const derive = (password: string, salt: string) => new Promise<Buffer>((resolve, reject) => {
  scrypt(password, Buffer.from(salt, 'hex'), 64, { N: 2 ** 16, r: 8, p: 2, maxmem: 96 * 1024 ** 2 }, (error, key) => {
    if (error) reject(error)
    else resolve(key)
  })
})

export const makePassword = async (value: string) => {
  const salt = randomBytes(16).toString('hex')
  return `scrypt-v1:${salt}:${(await derive(value, salt)).toString('hex')}`
}

const missingPassword = `scrypt-v1:${'0'.repeat(32)}:${'0'.repeat(128)}`
export const verifyPassword = async (value: string, stored?: string) => {
  const [, salt, hash] = (stored ?? missingPassword).split(':')
  const actual = await derive(value, salt)
  return timingSafeEqual(actual, Buffer.from(hash, 'hex')) && Boolean(stored)
}

export const text = (value: unknown, min: number, max: number, field: string, multiline = false): string => {
  if (typeof value !== 'string') return fail(400, `Invalid ${field}`)
  const trimmed = (multiline ? value.replace(/\r\n/g, '\n') : value).trim()
  const printable = [...trimmed].every((character) => {
    const code = character.charCodeAt(0)
    return (code >= 32 && code !== 127) || (multiline && code === 10)
  })
  if (trimmed.length < min || trimmed.length > max || !printable) {
    return fail(400, `Invalid ${field}`)
  }
  return trimmed
}

export const safeId = (value: unknown, field = 'ID') => {
  const id = text(value, 1, 64, field)
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(id)) return fail(400, `Invalid ${field}`)
  return id
}

export const normalizedEmail = (value: unknown) => {
  const email = text(value, 3, 254, 'email').toLowerCase()
  if (!/^[^\s@<>"]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email)) return fail(400, 'Invalid email')
  return email
}

export const customerPassword = (value: unknown, minimum = 1): string => {
  if (typeof value !== 'string' || value.length < minimum || Buffer.byteLength(value) > 128) {
    return fail(400, `Password must contain at least ${minimum} characters and at most 128 bytes`)
  }
  return value
}

export const integer = (value: unknown, min: number, max: number, field: string): number => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    return fail(400, `Invalid ${field}`)
  }
  return value
}

export const date = (value: unknown, firstAllowed: string) => {
  const input = text(value, 10, 10, 'date')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input)) return fail(400, 'Invalid date')
  const parsed = new Date(`${input}T00:00:00Z`)
  if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== input || input < firstAllowed) {
    return fail(400, 'Invalid date')
  }
  return input
}

export const record = (input: unknown): Record<string, unknown> => {
  if (typeof input !== 'object' || !input || Array.isArray(input)) return fail(400, 'Expected a JSON object')
  return input as Record<string, unknown>
}

export const parse = (raw: Buffer) => {
  try {
    return record(JSON.parse(raw.toString('utf8')))
  } catch {
    return fail(400, 'Invalid JSON body')
  }
}

export const readBody = async (request: IncomingMessage, max = 24 * 1024) => {
  const chunks: Buffer[] = []
  let length = 0
  if (Number(request.headers['content-length']) > max) {
    request.resume()
    return fail(413, 'Request body is too large')
  }
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    length += bytes.length
    if (length > max) {
      request.resume()
      return fail(413, 'Request body is too large')
    }
    chunks.push(bytes)
  }
  return Buffer.concat(chunks)
}

export const jsonBody = async (request: IncomingMessage) => {
  if (!/^application\/json(?:\s*;|$)/i.test(String(request.headers['content-type'] ?? ''))) {
    return fail(415, 'Expected application/json')
  }
  return parse(await readBody(request))
}

export const header = (request: IncomingMessage, key: string) => {
  const value = request.headers[key]
  return typeof value === 'string' ? value : ''
}

export const originFrom = (value: string): string | undefined => {
  try {
    const url = new URL(value)
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.origin
  } catch {
    return undefined
  }
}

export const mutationOrigin = (request: IncomingMessage, configured?: string, local = false) => {
  const actual = header(request, 'origin')
  if (header(request, 'sec-fetch-site') === 'cross-site') return fail(403, 'Untrusted origin')
  if (configured && actual === configured) return configured
  if (local && /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(actual)
    && originFrom(actual) === actual && new URL(actual).host === header(request, 'host')) return actual
  return fail(403, 'Untrusted origin')
}

export const sessionCookie = (key: 'shop_customer' | 'shop_admin', secret: string, maxAge: number, secure: boolean) =>
  `${key}=${secret}; Path=/api/shop; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`

export const cookie = (request: IncomingMessage, key: 'shop_customer' | 'shop_admin') => {
  const value = header(request, 'cookie').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${key}=`))
  const secret = value?.slice(key.length + 1)
  return secret && /^[A-Za-z0-9_-]{43}$/.test(secret) ? digest(secret) : undefined
}

export const send = (response: ServerResponse, status: number, body: object) => {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(JSON.stringify(body))
}

export const createRateLimit = (now: () => number) => {
  const buckets = new Map<string, { count: number; reset: number }>()
  return (key: string, limit: number, window = 60_000) => {
    const time = now()
    let bucket = buckets.get(key)
    if (!bucket || time >= bucket.reset) {
      if (buckets.size >= 4096) {
        for (const [entry, value] of buckets) if (value.reset <= time) buckets.delete(entry)
        if (buckets.size >= 4096 && !buckets.has(key)) return fail(429, 'Too many requests')
      }
      bucket = { count: 0, reset: time + window }
      buckets.set(key, bucket)
    }
    if (++bucket.count > limit) return fail(429, 'Too many requests')
  }
}
