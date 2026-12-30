import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import type { JWTPayload } from 'jose'
import { loadShopOAuth } from '../server/shop-oauth.js'
import type { ShopOAuthProvider, ShopOAuthProviderMetadata } from '../server/shop-oauth.js'

const publicOrigin = 'https://tige.example.test'
const appleIssuer = 'https://appleid.apple.com'
const now = Date.parse('2026-03-20T12:00:00Z')
const epoch = now / 1000
const googleEnv = {
  SHOP_GOOGLE_CLIENT_ID: 'test-google-client',
  SHOP_GOOGLE_CLIENT_SECRET: 'test-google-secret',
}
const appleId = 'test-apple-client'
const metadata: ShopOAuthProviderMetadata = {
  authorizationEndpoint: 'https://provider.example.test/authorize',
  tokenEndpoint: 'https://provider.example.test/token',
  jwksUri: 'https://provider.example.test/keys',
  issuers: ['https://provider.example.test'],
}
const keyPair = generateKeyPair('RS256')
const appleSecretKey = generateKeyPair('ES256')
const clientSecret = async (claims: JWTPayload = {}) =>
  new SignJWT({ iss: 'test-team', aud: appleIssuer, sub: appleId, iat: epoch, exp: epoch + 3600, ...claims })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-client-key' }).sign((await appleSecretKey).privateKey)

const signedToken = async (
  provider: ShopOAuthProvider, nonce: string, changes: JWTPayload = {}, key?: Awaited<typeof keyPair>['privateKey'],
) =>
  new SignJWT({
    iss: metadata.issuers[0],
    aud: provider === 'google' ? googleEnv.SHOP_GOOGLE_CLIENT_ID : appleId,
    sub: 'provider-user-123',
    iat: epoch,
    exp: epoch + 300,
    nonce,
    ...changes,
  }).setProtectedHeader({ alg: 'RS256', kid: 'test-signing-key' }).sign(key ?? (await keyPair).privateKey)

const fakeProvider = async (provider: ShopOAuthProvider, useDefaults = false) => {
  const calls: { url: string; init?: RequestInit }[] = []
  const env = provider === 'google' ? {
    ...googleEnv,
    SHOP_GOOGLE_TOKEN_ENDPOINT: 'https://never-trust-env-endpoints.example.test',
  } : {
    SHOP_APPLE_CLIENT_ID: appleId,
    SHOP_APPLE_CLIENT_SECRET: await clientSecret(),
  }
  const tokenEndpoint = useDefaults
    ? (provider === 'google' ? 'https://oauth2.googleapis.com/token' : `${appleIssuer}/auth/token`)
    : metadata.tokenEndpoint
  const jwksUri = useDefaults
    ? (provider === 'google' ? 'https://www.googleapis.com/oauth2/v3/certs' : `${appleIssuer}/auth/keys`)
    : metadata.jwksUri
  let tokenReply = () => Response.json({})
  const publicKey = await exportJWK((await keyPair).publicKey)
  let keysReply = () => Response.json({ keys: [{ ...publicKey, alg: 'RS256', kid: 'test-signing-key', use: 'sig' }] })
  const providers = loadShopOAuth({
    env, publicOrigin, now: () => now,
    ...(useDefaults ? {} : { metadata: { [provider]: metadata } }),
    fetch: async (input, init) => {
      const url = String(input)
      calls.push({ url, init })
      if (url === tokenEndpoint) return tokenReply()
      if (url === jwksUri) return keysReply()
      assert.fail(`Unexpected fake network call: ${url}`)
    },
  })
  const oauth = providers[provider]
  assert.ok(oauth)
  return {
    oauth, calls, env, tokenEndpoint, jwksUri,
    tokenResponse: (reply: typeof tokenReply) => { tokenReply = reply },
    jwksResponse: (reply: typeof keysReply) => { keysReply = reply },
    useToken: (jwt: string, extra?: object) => { tokenReply = () => Response.json({ ...extra, id_token: jwt }) },
  }
}

test('OAuth providers are opt-in and require a trusted callback origin and complete valid credentials', async () => {
  const secret = await clientSecret()
  const appleEnv = { SHOP_APPLE_CLIENT_ID: appleId, SHOP_APPLE_CLIENT_SECRET: secret }
  const both = { ...googleEnv, ...appleEnv }
  assert.deepEqual(loadShopOAuth({ env: {}, publicOrigin }), {})
  assert.deepEqual(loadShopOAuth({ env: both }), {})
  assert.deepEqual(loadShopOAuth({ env: both, publicOrigin: `${publicOrigin}/unexpected` }), {})
  assert.deepEqual(loadShopOAuth({ env: both, publicOrigin: 'https://user:pass@tige.example.test' }), {})
  assert.deepEqual(loadShopOAuth({ env: both, publicOrigin: 'http://tige.example.test' }), {})
  assert.deepEqual(loadShopOAuth({ env: { ...both, NODE_ENV: 'production' }, publicOrigin: 'http://localhost:3000' }), {})
  assert.deepEqual(Object.keys(loadShopOAuth({ env: both, publicOrigin: 'http://localhost:3000' })), ['google'])
  assert.deepEqual(Object.keys(loadShopOAuth({ env: both, publicOrigin, now: () => now })), ['google', 'apple'])
  assert.deepEqual(loadShopOAuth({ env: { SHOP_GOOGLE_CLIENT_ID: googleEnv.SHOP_GOOGLE_CLIENT_ID }, publicOrigin }), {})
  assert.deepEqual(loadShopOAuth({ env: { ...appleEnv, SHOP_APPLE_CLIENT_ID: 'wrong-client' }, publicOrigin, now: () => now }), {})
  assert.deepEqual(loadShopOAuth({ env: { ...appleEnv, SHOP_APPLE_CLIENT_SECRET: 'not-a-client-secret-jwt' }, publicOrigin }), {})
  assert.deepEqual(loadShopOAuth({ env: appleEnv, publicOrigin, now: () => now + 3600_000 }), {})
  const overlong = await clientSecret({ exp: epoch + 15_777_001 })
  assert.deepEqual(loadShopOAuth({ env: { ...appleEnv, SHOP_APPLE_CLIENT_SECRET: overlong }, publicOrigin, now: () => now }), {})
})

test('Google uses official endpoints, code flow and S256 PKCE; exchange verifies its signed identity', async () => {
  const fake = await fakeProvider('google', true)
  const { url, state, nonce, codeVerifier } = fake.oauth.start()
  assert.ok(codeVerifier)
  assert.equal(new Set([state, nonce, codeVerifier]).size, 3)
  for (const value of [state, nonce, codeVerifier]) assert.match(value, /^[A-Za-z0-9_-]{43}$/)
  assert.notEqual(fake.oauth.start().state, state)
  const authorize = new URL(url)
  assert.equal(`${authorize.origin}${authorize.pathname}`, 'https://accounts.google.com/o/oauth2/v2/auth')
  assert.deepEqual(Object.fromEntries(authorize.searchParams), {
    client_id: googleEnv.SHOP_GOOGLE_CLIENT_ID, redirect_uri: `${publicOrigin}/api/shop/oauth/google/callback`,
    response_type: 'code', scope: 'openid email', state, nonce,
    code_challenge: createHash('sha256').update(codeVerifier).digest('base64url'), code_challenge_method: 'S256',
  })
  assert.ok(!url.includes(googleEnv.SHOP_GOOGLE_CLIENT_SECRET))
  fake.useToken(await signedToken('google', nonce, {
    iss: 'accounts.google.com', email: 'CLIENT@GMAIL.COM', email_verified: true,
  }))
  assert.deepEqual(await fake.oauth.exchange({ code: 'fake+one-time=code', nonce, codeVerifier }), {
    provider: 'google', subject: 'provider-user-123', email: 'client@gmail.com', emailAuthoritative: true,
  })
  assert.deepEqual(fake.calls.map(({ url }) => url), [fake.tokenEndpoint, fake.jwksUri])
  const [exchange, keys] = fake.calls
  assert.equal(exchange.init?.method, 'POST')
  assert.equal(keys.init?.method, 'GET')
  assert.ok(exchange.init?.body instanceof URLSearchParams)
  assert.deepEqual(Object.fromEntries(exchange.init.body), {
    grant_type: 'authorization_code', client_id: googleEnv.SHOP_GOOGLE_CLIENT_ID,
    client_secret: googleEnv.SHOP_GOOGLE_CLIENT_SECRET, code: 'fake+one-time=code',
    redirect_uri: authorize.searchParams.get('redirect_uri'), code_verifier: codeVerifier,
  })
  for (const { init } of fake.calls) {
    assert.equal(init?.redirect, 'error')
    assert.equal(init.cache, 'no-store')
    assert.ok(init.signal instanceof AbortSignal)
  }
  await assert.rejects(fake.oauth.exchange({ code: 'missing-verifier', nonce }), { status: 400 })
  assert.equal(fake.calls.length, 2)
})

test('Apple uses official form_post code flow, protects identity from user JSON and tolerates later missing email', async () => {
  const fake = await fakeProvider('apple', true)
  const { url, state, nonce, codeVerifier } = fake.oauth.start()
  const authorize = new URL(url)
  assert.equal(`${authorize.origin}${authorize.pathname}`, `${appleIssuer}/auth/authorize`)
  assert.equal(codeVerifier, undefined)
  assert.deepEqual(Object.fromEntries(authorize.searchParams), {
    client_id: appleId, redirect_uri: `${publicOrigin}/api/shop/oauth/apple/callback`,
    response_type: 'code', response_mode: 'form_post', scope: 'name email', state, nonce,
  })
  const user = JSON.stringify({
    name: { firstName: '  Cam\u202eille  ', lastName: '<Dépôt>\n' },
    email: 'untrusted@example.test', sub: 'untrusted-subject',
  })
  fake.useToken(await signedToken('apple', nonce, {
    iss: appleIssuer, email: 'relay@privaterelay.appleid.com', email_verified: 'true',
  }))
  assert.deepEqual(await fake.oauth.exchange({ code: 'first-apple-code', nonce, user }), {
    provider: 'apple', subject: 'provider-user-123', email: 'relay@privaterelay.appleid.com',
    emailAuthoritative: true, name: 'Camille Dépôt',
  })
  const [exchange, keys] = fake.calls
  assert.equal(exchange.url, fake.tokenEndpoint)
  assert.equal(keys.url, fake.jwksUri)
  assert.ok(exchange.init?.body instanceof URLSearchParams)
  assert.equal(exchange.init.body.has('code_verifier'), false)
  assert.equal(exchange.init.body.get('client_secret'), fake.env.SHOP_APPLE_CLIENT_SECRET)
  const later = fake.oauth.start()
  fake.useToken(await signedToken('apple', later.nonce, { iss: appleIssuer }), { email: 'unsigned@example.test' })
  assert.deepEqual(await fake.oauth.exchange({ code: 'later-apple-code', nonce: later.nonce, user: '{"email":"untrusted@example.test"}' }), {
    provider: 'apple', subject: 'provider-user-123', emailAuthoritative: false,
  })
  assert.equal(fake.calls.filter((call) => call.url === fake.jwksUri).length, 1)
})

test('Google separates verified email claims from authoritative mailboxes', async () => {
  const fake = await fakeProvider('google')
  for (const [claims, expected] of [
    [{ email: 'Client@Example.test', email_verified: true }, { email: 'client@example.test', emailAuthoritative: false }],
    [{ email: 'Client@Example.test', email_verified: true, hd: 'workspace.example.test' }, { email: 'client@example.test', emailAuthoritative: true }],
    [{ email: 'Client@Example.test', email_verified: true, hd: 'not a domain' }, { email: 'client@example.test', emailAuthoritative: false }],
    [{ email: 'client@gmail.com', email_verified: 'true' }, { emailAuthoritative: false }],
    [{ email: 'client@gmail.com', email_verified: false }, { emailAuthoritative: false }],
    [{ email: 'not-an-email', email_verified: true }, { emailAuthoritative: false }],
  ] as const) {
    const { nonce, codeVerifier } = fake.oauth.start()
    fake.useToken(await signedToken('google', nonce, claims))
    assert.deepEqual(await fake.oauth.exchange({ code: 'example-code', nonce, codeVerifier }), {
      provider: 'google', subject: 'provider-user-123', ...expected,
    })
  }
})

test('rejects invalid ID tokens and returns no claims or credentials in failures', async (t) => {
  const fake = await fakeProvider('google')
  const { nonce, codeVerifier } = fake.oauth.start()
  const wrongKey = (await generateKeyPair('RS256')).privateKey
  const signedWithWrongAlg = await new SignJWT({ sub: 'provider-user-123' })
    .setProtectedHeader({ alg: 'HS256', kid: 'test-signing-key' }).sign(randomBytes(32))
  const invalid = [
    ['wrong issuer', await signedToken('google', nonce, { iss: 'https://untrusted.example.test' })],
    ['wrong audience', await signedToken('google', nonce, { aud: 'wrong-client' })],
    ['additional untrusted audience', await signedToken('google', nonce, { aud: [googleEnv.SHOP_GOOGLE_CLIENT_ID, 'wrong-client'] })],
    ['wrong authorized party', await signedToken('google', nonce, { azp: 'wrong-client' })],
    ['wrong nonce', await signedToken('google', 'wrong-nonce')],
    ['missing nonce', await signedToken('google', nonce, { nonce: undefined })],
    ['missing expiry', await signedToken('google', nonce, { exp: undefined })],
    ['expired', await signedToken('google', nonce, { exp: epoch - 60 })],
    ['missing issuance time', await signedToken('google', nonce, { iat: undefined })],
    ['future issuance', await signedToken('google', nonce, { iat: epoch + 60 })],
    ['stale issuance', await signedToken('google', nonce, { iat: epoch - 700 })],
    ['missing subject', await signedToken('google', nonce, { sub: undefined })],
    ['invalid subject', await signedToken('google', nonce, { sub: 'invalid\nsubject' })],
    ['incorrect signing key', await signedToken('google', nonce, {}, wrongKey)],
    ['non-allowlisted algorithm', signedWithWrongAlg],
  ]
  for (const [label, jwt] of invalid) {
    await t.test(label, async () => {
      fake.useToken(jwt)
      await assert.rejects(fake.oauth.exchange({ code: 'example-code', nonce, codeVerifier }), {
        status: 401, message: 'Could not verify sign-in identity',
      })
    })
  }
})

test('rejects redirected or oversized token and key responses without following redirects', async () => {
  const fake = await fakeProvider('google')
  const { nonce, codeVerifier } = fake.oauth.start()
  const exchange = () => fake.oauth.exchange({ code: 'example-code', nonce, codeVerifier })
  fake.tokenResponse(() => Response.redirect('https://untrusted.example.test/token', 307))
  await assert.rejects(exchange(), { status: 502, message: 'Sign-in provider request failed' })
  fake.tokenResponse(() => Response.json({ id_token: 'a'.repeat(32 * 1024) }))
  await assert.rejects(exchange(), { status: 502, message: 'Sign-in provider request failed' })
  const jwt = await signedToken('google', nonce)
  fake.useToken(jwt)
  fake.jwksResponse(() => Response.redirect('https://untrusted.example.test/keys', 307))
  await assert.rejects(exchange(), { status: 401, message: 'Could not verify sign-in identity' })
  fake.jwksResponse(() => Response.json({ keys: 'a'.repeat(128 * 1024) }))
  await assert.rejects(exchange(), { status: 401, message: 'Could not verify sign-in identity' })
  assert.deepEqual(fake.calls.map(({ url }) => url), [
    fake.tokenEndpoint, fake.tokenEndpoint, fake.tokenEndpoint, fake.jwksUri, fake.tokenEndpoint, fake.jwksUri,
  ])
})

test('enforces deadlines for both the token and key requests', { timeout: 1000 }, async (t) => {
  const deadlines: number[] = []
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    deadlines.push(ms)
    const controller = new AbortController()
    setTimeout(() => controller.abort(new DOMException('Deadline reached', 'TimeoutError')), 5)
    return controller.signal
  })
  const calls: string[] = []
  let tokenReply: Response | undefined
  const { google } = loadShopOAuth({
    env: googleEnv, publicOrigin, now: () => now, metadata: { google: metadata },
    fetch: async (input, init) => {
      const url = String(input)
      calls.push(url)
      if (url === metadata.tokenEndpoint && tokenReply) return tokenReply
      const signal = init?.signal
      assert.ok(signal)
      signal.throwIfAborted()
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    },
  })
  assert.ok(google)
  const { nonce, codeVerifier } = google.start()
  const exchange = () => google.exchange({ code: 'example-code', nonce, codeVerifier })
  await assert.rejects(exchange(), { status: 502 })
  tokenReply = Response.json({ id_token: await signedToken('google', nonce) })
  await assert.rejects(exchange(), { status: 401 })
  assert.deepEqual(calls, [metadata.tokenEndpoint, metadata.tokenEndpoint, metadata.jwksUri])
  assert.deepEqual(deadlines, [5_000, 5_000, 5_000])
})
