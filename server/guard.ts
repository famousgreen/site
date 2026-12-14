import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import process from 'node:process'

export type Bucket = { count: number; resetAt: number }
export type RecentBooking = { bookingId: string; expiresAt: number }

const num = (name: string, fallback: number) => {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value > 0 ? value : fallback
}

export const limits = () => ({
  windowMs: num('BOOKING_RATE_WINDOW_MS', 10 * 60_000),
  perClient: num('BOOKING_RATE_LIMIT', 8),
  perUnknown: num('BOOKING_RATE_LIMIT_UNKNOWN', 40),
  maxClients: num('BOOKING_RATE_MAX_CLIENTS', 5_000),
  duplicateTtlMs: num('BOOKING_DUPLICATE_TTL_MS', 10 * 60_000),
  maxDuplicates: num('BOOKING_DUPLICATE_MAX', 1_000),
  minFillMs: num('BOOKING_MIN_FILL_MS', 800),
})

let lastSweep = 0
const buckets = new Map<string, Bucket>()
const recent = new Map<string, RecentBooking>()

export const guardStats = () => ({ clients: buckets.size, duplicates: recent.size })

export const resetGuards = () => {
  lastSweep = 0
  buckets.clear()
  recent.clear()
}

const sweep = <T extends { resetAt?: number; expiresAt?: number }>(map: Map<string, T>, now: number) => {
  for (const [key, entry] of map) {
    if ((entry.resetAt ?? entry.expiresAt ?? 0) <= now) map.delete(key)
  }
}

const makeRoom = <T extends { resetAt?: number; expiresAt?: number }>(map: Map<string, T>, max: number, now: number) => {
  if (map.size < max) return
  sweep(map, now)
  while (map.size >= max) {
    const oldest = map.keys().next().value
    if (oldest === undefined) break
    map.delete(oldest)
  }
}

export const clientKey = (ip: string | null) => (ip ? createHash('sha256').update(ip).digest('hex').slice(0, 24) : 'unknown')

/**
 * Hosts append the real peer address to forwarded headers. The left-most entries are
 * client-controlled, so the address is taken from the right, skipping the configured
 * number of trusted proxy hops (default 1). Anything that is not an IP literal is ignored.
 */
export const clientIp = (headers: Headers): string | null => {
  const valid = (value: string | null | undefined) => {
    const candidate = value?.trim() ?? ''
    return candidate && isIP(candidate) ? candidate : null
  }

  const single = valid(headers.get('x-vercel-forwarded-for')) ?? valid(headers.get('cf-connecting-ip')) ?? valid(headers.get('x-real-ip'))
  if (single) return single

  const chain = (headers.get('x-forwarded-for') ?? '').split(',').map((part) => part.trim()).filter(Boolean)
  const hops = Math.max(1, Math.floor(num('TRUSTED_PROXY_HOPS', 1)))
  return valid(chain[chain.length - hops])
}

const periodicSweep = (now: number) => {
  if (now - lastSweep < 60_000) return
  lastSweep = now
  sweep(buckets, now)
  sweep(recent, now)
}

export const checkRate = (ip: string | null, now = Date.now()): boolean => {
  const config = limits()
  periodicSweep(now)
  const key = clientKey(ip)
  const max = ip ? config.perClient : config.perUnknown
  const current = buckets.get(key)

  if (current && current.resetAt > now) {
    current.count += 1
    return current.count <= max
  }

  buckets.delete(key)
  makeRoom(buckets, config.maxClients, now)
  buckets.set(key, { count: 1, resetAt: now + config.windowMs })
  return true
}

export const bookingFingerprint = (parts: string[]) =>
  createHash('sha256').update(parts.map((part) => part.trim().toLowerCase()).join('\u0000')).digest('hex')

export const findDuplicate = (fingerprint: string, now = Date.now()): RecentBooking | null => {
  const entry = recent.get(fingerprint)
  if (!entry) return null
  if (entry.expiresAt <= now) {
    recent.delete(fingerprint)
    return null
  }
  return entry
}

export const rememberBooking = (fingerprint: string, bookingId: string, now = Date.now()) => {
  const config = limits()
  recent.delete(fingerprint)
  makeRoom(recent, config.maxDuplicates, now)
  recent.set(fingerprint, { bookingId, expiresAt: now + config.duplicateTtlMs })
}

export const forgetBooking = (fingerprint: string) => {
  recent.delete(fingerprint)
}

export type BotSignals = { website?: unknown; elapsedMs?: unknown }

export const looksAutomated = (signals: BotSignals): boolean => {
  if (typeof signals.website === 'string' && signals.website.trim() !== '') return true
  if (typeof signals.elapsedMs === 'number' && Number.isFinite(signals.elapsedMs) && signals.elapsedMs < limits().minFillMs) return true
  return false
}
