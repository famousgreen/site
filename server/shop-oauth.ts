import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { createRemoteJWKSet, customFetch, decodeJwt, decodeProtectedHeader, jwtVerify } from 'jose'
import type { JWTPayload } from 'jose'
import { equal, fail, normalizedEmail, token } from './shop-security.js'

export type ShopOAuthProvider = 'google' | 'apple'
export const isShopOAuthProvider = (value: unknown): value is ShopOAuthProvider => value === 'google' || value === 'apple'

export type ShopOAuthStart = { url: string; state: string; nonce: string; codeVerifier?: string }
export type ShopOAuthExchange = { code: string; nonce: string; codeVerifier?: string; user?: string }
export type ShopOAuthIdentity = {
  provider: ShopOAuthProvider
  subject: string
  email?: string
  emailAuthoritative: boolean
  name?: string
}
export type ShopOAuth = {
  start(): ShopOAuthStart
  exchange(input: ShopOAuthExchange): Promise<ShopOAuthIdentity>
}
export type ShopOAuthProviderMap = Partial<Record<ShopOAuthProvider, ShopOAuth>>

export type ShopOAuthProviderMetadata = {
  authorizationEndpoint: string
  tokenEndpoint: string
  jwksUri: string
  issuers: readonly string[]
}

type ShopOAuthOptions = {
  env?: NodeJS.ProcessEnv
  publicOrigin?: string
  fetch?: typeof fetch
  now?: () => number
  metadata?: Partial<Record<ShopOAuthProvider, ShopOAuthProviderMetadata>>
}

const appleIssuer = 'https://appleid.apple.com'
const defaults: Record<ShopOAuthProvider, ShopOAuthProviderMetadata> = {
  google: {
    authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenEndpoint: 'https://oauth2.googleapis.com/token',
    jwksUri: 'https://www.googleapis.com/oauth2/v3/certs',
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
  },
  apple: {
    authorizationEndpoint: `${appleIssuer}/auth/authorize`,
    tokenEndpoint: `${appleIssuer}/auth/token`,
    jwksUri: `${appleIssuer}/auth/keys`,
    issuers: [appleIssuer],
  },
}

const tokenTimeoutMs = 5_000
const jwksTimeoutMs = 5_000
const maxTokenBytes = 32 * 1024
const maxJwksBytes = 128 * 1024
const clockTolerance = 30
const appleSecretLifetime = 15_777_000
const compactJwt = /^[\w-]+\.[\w-]+\.[\w-]+$/
const flowToken = /^[A-Za-z0-9_-]{43}$/

const printable = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.length <= limit && /^[!-~]+$/.test(value)

const object = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined

const urlFrom = (value: string | undefined) => {
  if (!value) return undefined
  try {
    const url = new URL(value)
    if (!url.username && !url.password && !url.hash) return url
  } catch {
    return undefined
  }
}

const callbackOrigin = (value: string | undefined, provider: ShopOAuthProvider, production: boolean) => {
  const url = urlFrom(value)
  if (!url || url.pathname !== '/' || url.search) return undefined
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (provider === 'apple' && (loopback || isIP(url.hostname.replace(/^\[|\]$/g, '')) || !url.hostname.includes('.'))) {
    return undefined
  }
  if (url.protocol === 'https:' || (provider === 'google' && !production && loopback && url.protocol === 'http:')) {
    return url.origin
  }
}

const validAppleSecret = (secret: string, clientId: string, now: number) => {
  if (!compactJwt.test(secret)) return false
  try {
    // Provision a pre-generated ES256 client-secret JWT. Rotate it before exp (at most six months).
    // This is only a local configuration/expiry check; Apple's token endpoint authenticates the secret.
    const header = decodeProtectedHeader(secret)
    const claims = decodeJwt(secret)
    const { exp, iat } = claims
    const seconds = Math.floor(now / 1000)
    return header.alg === 'ES256' && printable(header.kid, 128)
      && claims.aud === appleIssuer && claims.sub === clientId && printable(claims.iss, 128)
      && Number.isSafeInteger(iat) && Number.isSafeInteger(exp)
      && iat !== undefined && exp !== undefined && iat <= seconds + clockTolerance
      && exp > seconds && exp > iat && exp - iat <= appleSecretLifetime
  } catch {
    return false
  }
}

const boundedJsonBytes = async (response: Response, maxBytes: number) => {
  if (response.status !== 200 || response.redirected || !response.body
    || !/^application\/(?:json|[\w.+-]+\+json)(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')
    || Number(response.headers.get('content-length')) > maxBytes) {
    void response.body?.cancel().catch(() => undefined)
    throw new Error('Invalid OAuth upstream response')
  }
  const reader = response.body.getReader()
  const chunks: Buffer[] = []
  let length = 0
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      length += part.value.byteLength
      if (length > maxBytes) throw new Error('OAuth upstream response too large')
      chunks.push(Buffer.from(part.value))
    }
    return Buffer.concat(chunks, length)
  } finally {
    void reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

const verifiedEmail = (provider: ShopOAuthProvider, claims: JWTPayload) => {
  if (claims.email_verified !== true && !(provider === 'apple' && claims.email_verified === 'true')) return undefined
  try {
    return normalizedEmail(claims.email)
  } catch {
    return undefined
  }
}

const workspaceDomain = /^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i
const authoritativeEmail = (provider: ShopOAuthProvider, email: string | undefined, hd: unknown) => {
  if (!email) return false
  if (provider === 'apple' || email.endsWith('@gmail.com')) return true
  // A verified Google claim for a third-party mailbox is not proof of current mailbox control.
  return typeof hd === 'string' && hd.length <= 253 && workspaceDomain.test(hd)
}

const sanitizeName = (value: unknown): string | undefined => {
  if (typeof value !== 'string' || value.length > 256) return undefined
  return value.normalize('NFC').replace(/\s+/gu, ' ').replace(/[<>\p{C}]/gu, '')
    .replace(/ +/g, ' ').trim().slice(0, 100).replace(/\p{Cs}$/u, '').trimEnd() || undefined
}

const appleName = (raw: string | undefined) => {
  if (typeof raw !== 'string' || raw.length > 4096) return undefined
  try {
    // Apple's first authorization can post a display name separately from the signed token.
    // It is optional profile text, never a source of email, subject or other identity claims.
    const name = object(object(JSON.parse(raw))?.name)
    return sanitizeName([sanitizeName(name?.firstName), sanitizeName(name?.lastName)].filter(Boolean).join(' '))
  } catch {
    return undefined
  }
}

export const loadShopOAuth = ({
  env = process.env, publicOrigin, fetch: fetcher = globalThis.fetch, now = Date.now, metadata,
}: ShopOAuthOptions = {}): ShopOAuthProviderMap => {
  const providers: ShopOAuthProviderMap = {}
  for (const provider of ['google', 'apple'] as const) {
    const origin = callbackOrigin(publicOrigin, provider, env.NODE_ENV === 'production')
    const id = provider === 'google' ? env.SHOP_GOOGLE_CLIENT_ID : env.SHOP_APPLE_CLIENT_ID
    const secret = provider === 'google' ? env.SHOP_GOOGLE_CLIENT_SECRET : env.SHOP_APPLE_CLIENT_SECRET
    if (!origin || !printable(id, 512) || !printable(secret, 4096)
      || (provider === 'apple' && !validAppleSecret(secret, id, now()))) continue

    // Endpoint and issuer overrides are server-side injection only; env cannot redirect credentials or keys.
    const config = metadata?.[provider] ?? defaults[provider]
    const authorization = urlFrom(config.authorizationEndpoint)
    const tokenEndpoint = urlFrom(config.tokenEndpoint)
    const keyEndpoint = urlFrom(config.jwksUri)
    const issuers = [...config.issuers]
    if (authorization?.protocol !== 'https:' || tokenEndpoint?.protocol !== 'https:' || keyEndpoint?.protocol !== 'https:'
      || !issuers.length || !issuers.every((issuer) => printable(issuer, 512))) continue

    const redirectUri = `${origin}/api/shop/oauth/${provider}/callback`
    const jwks = createRemoteJWKSet(keyEndpoint, {
      timeoutDuration: jwksTimeoutMs,
      [customFetch]: async (url, init) => {
        const upstream = await fetcher(url, { ...init, redirect: 'error', cache: 'no-store' })
        const bytes = await boundedJsonBytes(upstream, maxJwksBytes)
        if (init.signal?.aborted) throw init.signal.reason
        return new Response(bytes.toString('utf8'), { headers: { 'Content-Type': 'application/jwk-set+json' } })
      },
    })
    const assertAvailable = () => {
      if (provider === 'apple' && !validAppleSecret(secret, id, now())) return fail(503, 'Sign-in provider is not configured')
    }

    providers[provider] = {
      start() {
        assertAvailable()
        const state = token()
        const nonce = token()
        const url = new URL(authorization)
        const params = url.searchParams
        params.set('client_id', id)
        params.set('redirect_uri', redirectUri)
        params.set('response_type', 'code')
        params.set('scope', provider === 'google' ? 'openid email' : 'name email')
        params.set('state', state)
        params.set('nonce', nonce)
        if (provider === 'apple') {
          params.set('response_mode', 'form_post')
          return { url: url.href, state, nonce }
        }
        const codeVerifier = token()
        params.set('code_challenge', createHash('sha256').update(codeVerifier).digest('base64url'))
        params.set('code_challenge_method', 'S256')
        return { url: url.href, state, nonce, codeVerifier }
      },

      async exchange({ code, nonce, codeVerifier, user }) {
        assertAvailable()
        if (!printable(code, 4096) || !flowToken.test(nonce)
          || (provider === 'google' && (!codeVerifier || !flowToken.test(codeVerifier)))) {
          return fail(400, 'Invalid sign-in callback')
        }
        const body = new URLSearchParams({
          grant_type: 'authorization_code', client_id: id, client_secret: secret, code, redirect_uri: redirectUri,
        })
        if (provider === 'google' && codeVerifier) body.set('code_verifier', codeVerifier)
        let idToken: unknown
        try {
          const signal = AbortSignal.timeout(tokenTimeoutMs)
          const response = await fetcher(tokenEndpoint.href, {
            method: 'POST',
            headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
            body,
            signal,
            redirect: 'error',
            cache: 'no-store',
          })
          const bytes = await boundedJsonBytes(response, maxTokenBytes)
          signal.throwIfAborted()
          idToken = object(JSON.parse(bytes.toString('utf8')))?.id_token
        } catch {
          return fail(502, 'Sign-in provider request failed')
        }

        try {
          if (typeof idToken !== 'string' || !compactJwt.test(idToken)) throw new Error('Missing ID token')
          const { payload } = await jwtVerify(idToken, jwks, {
            algorithms: ['RS256'],
            issuer: issuers,
            audience: id,
            requiredClaims: ['iss', 'aud', 'sub', 'exp', 'iat', 'nonce'],
            maxTokenAge: '10m',
            clockTolerance,
            currentDate: new Date(now()),
          })
          const { aud, azp, exp, iat, sub } = payload
          if (!printable(sub, 255) || !Number.isSafeInteger(exp) || !Number.isSafeInteger(iat)
            || exp === undefined || iat === undefined || exp <= iat
            || (Array.isArray(aud) && aud.length !== 1) || (azp !== undefined && azp !== id)
            || typeof payload.nonce !== 'string' || !equal(payload.nonce, nonce)) throw new Error('Invalid ID token claims')
          const email = verifiedEmail(provider, payload)
          const name = sanitizeName(payload.name) ?? (provider === 'apple' ? appleName(user) : undefined)
          return {
            provider, subject: sub, emailAuthoritative: authoritativeEmail(provider, email, payload.hd),
            ...(email ? { email } : {}), ...(name ? { name } : {}),
          }
        } catch {
          return fail(401, 'Could not verify sign-in identity')
        }
      },
    }
  }
  return providers
}
