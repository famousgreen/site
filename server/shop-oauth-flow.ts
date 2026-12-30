import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ShopOAuthStart } from './shop-oauth.js'
import { digest, fail, header, normalizedEmail, readBody, token } from './shop-security.js'
import type { Customer, ShopState } from './shop-store.js'

export type OAuthName = 'google' | 'apple'
export type OAuthIdentity = { subject: string; email?: string; emailAuthoritative?: boolean; name?: string }
type Purpose = 'account' | 'checkout' | 'subscription'
type Binding = { customerId: string; sessionDigest: string }
type Attempt = {
  state: string
  nonce: string
  codeVerifier?: string
  provider: OAuthName
  purpose: Purpose
  link?: Binding
  expiresAt: number
}

const lifetime = 8 * 60_000
export const isOAuthName = (value: string): value is OAuthName => value === 'google' || value === 'apple'
export const oauthPurpose = (value: unknown): Purpose => value === 'checkout' || value === 'subscription' ? value : 'account'
const callbackCookie = (key: string, value: string, apple: boolean, secure: boolean, maxAge: number) =>
  `${key}=${value}; Path=/api/shop/oauth; HttpOnly; SameSite=${apple && secure ? 'None' : 'Lax'}; Max-Age=${maxAge}${secure ? '; Secure' : ''}`

export const createOAuthAttempts = (now: () => number, secure: boolean) => {
  const pending = new Map<string, Attempt>()
  return {
    start(res: ServerResponse, provider: OAuthName, purpose: Purpose, flow: ShopOAuthStart, link?: Binding) {
      for (const [key, row] of pending) {
        if (row.expiresAt <= now()) pending.delete(key)
      }
      if (pending.size >= 1024) return fail(429, 'Too many authentication attempts')
      const browser = token()
      const { state, nonce, codeVerifier } = flow
      const attempt = { state, nonce, codeVerifier, provider, purpose, link, expiresAt: now() + lifetime }
      pending.set(digest(browser), attempt)
      res.setHeader('Set-Cookie', callbackCookie(`shop_oauth_${provider}`, browser, provider === 'apple', secure, lifetime / 1000))
      return attempt
    },
    consume(req: IncomingMessage, res: ServerResponse, provider: OAuthName, state: string) {
      const key = `shop_oauth_${provider}`
      const browser = header(req, 'cookie').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${key}=`))?.slice(key.length + 1)
      if (!browser || !/^[A-Za-z0-9_-]{43}$/.test(browser)) return fail(401, 'Invalid OAuth transaction')
      const lookup = digest(browser)
      const attempt = pending.get(lookup)
      if (!attempt || attempt.expiresAt <= now() || attempt.provider !== provider || attempt.state !== state) {
        return fail(401, 'Invalid OAuth transaction')
      }
      pending.delete(lookup)
      res.setHeader('Set-Cookie', callbackCookie(key, '', provider === 'apple', secure, 0))
      return attempt
    },
  }
}

export async function oauthCallbackParams(req: IncomingMessage, provider: OAuthName) {
  if (provider === 'apple') {
    if (req.method !== 'POST' || !/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(header(req, 'content-type'))) {
      return fail(400, 'Invalid OAuth callback')
    }
    return new URLSearchParams((await readBody(req, 16_384)).toString('utf8'))
  }
  if (req.method !== 'GET') return fail(400, 'Invalid OAuth callback')
  return new URL(req.url ?? '/', 'http://localhost').searchParams
}

export const callbackValue = (params: URLSearchParams, name: string, maxLength: number) => {
  const values = params.getAll(name)
  if (values.length !== 1 || !values[0] || values[0].length > maxLength || /\p{Cc}/u.test(values[0])) {
    return fail(400, 'Invalid OAuth callback')
  }
  return values[0]
}

const matchingSubject = (row: Customer, provider: OAuthName, subject: string) =>
  row.identities?.some((identity) => identity.provider === provider && identity.subject === subject)

const accountName = (identity: OAuthIdentity) =>
  identity.name?.replace(/\p{Cc}/gu, '').trim().slice(0, 100) || 'Client Tige'

export function federatedCustomer(state: ShopState, provider: OAuthName, identity: OAuthIdentity, at: number, link?: Binding) {
  const known = state.customers.find((customer) => matchingSubject(customer, provider, identity.subject))
  const email = identity.email ? normalizedEmail(identity.email) : undefined
  const iso = new Date(at).toISOString()
  if (link) {
    const activeSession = state.sessions.some((row) => row.customerId === link.customerId && row.digest === link.sessionDigest && row.expiresAt > at)
    const customer = state.customers.find((row) => row.id === link.customerId && row.status !== 'blocked')
    if (!activeSession || !customer || !email || customer.email !== email || (known && known.id !== customer.id)) {
      return fail(409, 'OAuth account cannot be linked')
    }
    if (!known && customer.identities?.some((row) => row.provider === provider)) return fail(409, 'OAuth account cannot be linked')
    if (!known) (customer.identities ??= []).push({ provider, subject: identity.subject })
    if (identity.emailAuthoritative) customer.emailVerifiedAt ??= iso
    return customer
  }
  if (known) {
    if (known.status === 'blocked') return fail(401, 'OAuth login unavailable')
    if (email === known.email && identity.emailAuthoritative) known.emailVerifiedAt ??= iso
    return known
  }
  if (!email || state.customers.some((customer) => customer.email === email)) return fail(409, 'OAuth account cannot be linked')
  const newCustomer: Customer = {
    id: randomUUID(), name: accountName(identity), email, createdAt: iso, status: 'active', loyaltyPoints: 0,
    ...(identity.emailAuthoritative ? { emailVerifiedAt: iso } : {}),
    identities: [{ provider, subject: identity.subject }],
  }
  state.customers.push(newCustomer)
  return newCustomer
}
