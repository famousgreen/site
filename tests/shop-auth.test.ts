import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { createShopHandler } from '../server/shop.js'
import type { ShopHandlerOptions } from '../server/shop.js'
import type { MailMessage } from '../server/shop-mail.js'
import type { ShopOAuth, ShopOAuthIdentity } from '../server/shop-oauth.js'
import { token } from '../server/shop-security.js'

const publicOrigin = 'https://tige.example'
const password = 'fictional-test-flowers-only'
const originHeader = { Origin: publicOrigin }

async function fixture(t: TestContext, options: ShopHandlerOptions = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'tige-auth-'))
  const storePath = join(dir, 'shop.json')
  const handler = createShopHandler({ env: {}, ...options, publicOrigin, storePath })
  const server = createServer((req, res) => void handler(req, res))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await rm(dir, { recursive: true, force: true })
  })
  const address = server.address()
  assert(address && typeof address !== 'string')
  const prefix = `http://127.0.0.1:${address.port}/api/shop`
  const get = (path: string, cookie = '') => fetch(prefix + path, { headers: { Cookie: cookie }, redirect: 'manual' })
  const post = (path: string, data: object, cookie = '', origin = originHeader) => fetch(prefix + path, {
    method: 'POST', headers: { ...origin, Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(data), redirect: 'manual',
  })
  const formPost = (path: string, data: URLSearchParams, cookie: string) => fetch(prefix + path, {
    method: 'POST', headers: { Origin: 'https://appleid.apple.com', Cookie: cookie, 'Sec-Fetch-Site': 'cross-site' },
    body: data, redirect: 'manual',
  })
  return { get, post, formPost, storePath, runReminderEmails: handler.runReminderEmails }
}

function cookie(response: Response, prefix = 'shop_customer=') {
  const header = response.headers.getSetCookie().find((line) => line.startsWith(prefix))
  assert(header)
  return header.split(';')[0]
}

function fakeOAuthProvider(provider: 'google' | 'apple', identity: ShopOAuthIdentity) {
  let latest: { url: string; state: string; nonce: string; codeVerifier?: string }
  let exchanges = 0
  const adapter: ShopOAuth = {
    start() {
      latest = { state: token(), nonce: token(), codeVerifier: provider === 'google' ? token() : undefined, url: '' }
      latest.url = `https://${provider}.example/authorize?state=${latest.state}`
      return latest
    },
    async exchange({ code, nonce, codeVerifier }) {
      assert.equal(code, 'fake-authorization-code')
      assert.equal(nonce, latest.nonce)
      assert.equal(codeVerifier, latest.codeVerifier)
      exchanges++
      return identity
    },
  }
  return { adapter, exchanges: () => exchanges }
}

const returnedState = async (response: Response) => {
  assert.equal(response.status, 200)
  return new URL((await response.json() as { url: string }).url).searchParams.get('state')!
}

test('email verification is opt-in, addresses are bound to accounts, and codes expire and cannot be replayed', async (t) => {
  let now = Date.parse('2026-04-04T10:00:00Z')
  const mail: MailMessage[] = []
  const site = await fixture(t, { now: () => now, mail: { async send(message) { mail.push(message); return { id: 'fake' } } } })
  const registration = await site.post('/register', { name: 'Lou', email: 'lou@example.test', password })
  const otherRegistration = await site.post('/register', { name: 'Camille', email: 'camille@example.test', password })
  assert.equal(registration.status, 201)
  assert.equal(otherRegistration.status, 201)
  const lou = cookie(registration)
  const camille = cookie(otherRegistration)
  assert.equal(mail.length, 0)
  const reminder = await site.post('/reminders', { label: 'Anniversaire', date: '2026-04-04', email: true }, lou)
  assert.equal(reminder.status, 201)
  assert.equal((await reminder.json() as { reminder: { emailStatus: string } }).reminder.emailStatus, 'waiting')
  assert(site.runReminderEmails)
  await site.runReminderEmails()
  assert.equal(mail.length, 0)
  assert.equal((await site.post('/email/verification/start', {}, '')).status, 401)
  assert.equal((await site.post('/email/verification/start', {}, lou, { Origin: 'https://incorrect.example' })).status, 403)
  assert.equal((await site.post('/email/verification/start', {}, lou)).status, 202)
  assert.equal((await site.post('/email/verification/start', {}, lou)).status, 429)
  assert.equal(mail.length, 1)
  assert.equal(mail[0].to, 'lou@example.test')
  const code = /\n\n([A-Za-z0-9_-]{43})\n\n/.exec(mail[0].text)![1]
  assert.equal((await readFile(site.storePath, 'utf8')).includes(code), false)
  assert.equal((await site.post('/email/verification/confirm', { code }, camille)).status, 400)
  now += 31 * 60_000
  assert.equal((await site.post('/email/verification/confirm', { code }, lou)).status, 400)
  assert.equal((await site.post('/email/verification/start', {}, lou)).status, 202)
  const currentCode = /\n\n([A-Za-z0-9_-]{43})\n\n/.exec(mail[1].text)![1]
  assert.equal((await site.post('/email/verification/confirm', { code: currentCode }, lou)).status, 200)
  assert.equal((await site.post('/email/verification/confirm', { code: currentCode }, lou)).status, 400)
  assert.equal((await (await site.get('/session', lou)).json() as { customer: { emailVerified: boolean } }).customer.emailVerified, true)
  await site.runReminderEmails()
  await site.runReminderEmails()
  assert.equal(mail.length, 3)
  assert.equal(mail[2].to, 'lou@example.test')
  assert.match(mail[2].text, /Anniversaire/)
  const saved = await (await site.get('/reminders', lou)).json() as { reminders: object[] }
  assert.equal(Object.hasOwn(saved.reminders[0], 'emailJob'), false)
  assert.equal((saved.reminders[0] as { emailStatus: string }).emailStatus, 'sent')
})

test('Google OAuth is bound to the browser and purpose, rejects replay, and never auto-links by email', async (t) => {
  const google = fakeOAuthProvider('google', { provider: 'google', subject: 'google-lou', email: 'lou@example.test', emailAuthoritative: false })
  const site = await fixture(t, { oauth: { google: google.adapter } })
  const registration = await site.post('/register', { name: 'Lou', email: 'lou@example.test', password })
  const lou = cookie(registration)
  assert.equal((await site.post('/oauth/google/start', {}, '', { Origin: 'https://incorrect.example' })).status, 403)
  const start = await site.post('/oauth/google/start', { purpose: 'checkout' })
  const bind = cookie(start, 'shop_oauth_google=')
  assert.match(start.headers.getSetCookie()[0], /HttpOnly; SameSite=Lax; Max-Age=480; Secure/)
  const state = await returnedState(start)
  const callback = `/oauth/google/callback?state=${state}&code=fake-authorization-code`
  assert.match((await site.get(callback)).headers.get('location') ?? '', /compte=erreur/)
  assert.match((await site.get(`${callback}&state=${state}`, bind)).headers.get('location') ?? '', /compte=erreur/)
  assert.equal(google.exchanges(), 0)
  const collision = await site.get(callback, bind)
  assert.match(collision.headers.get('location') ?? '', /compte=associer/)
  assert.doesNotMatch(collision.headers.getSetCookie().join(';'), /shop_customer=/)
  assert.match((await site.get(callback, bind)).headers.get('location') ?? '', /compte=erreur/)
  assert.equal(google.exchanges(), 1)
  assert.equal((await site.post('/oauth/google/start', { intent: 'link', password: 'not-my-password' }, lou)).status, 401)
  const linkStart = await site.post('/oauth/google/start', { intent: 'link', password }, lou)
  const link = cookie(linkStart, 'shop_oauth_google=')
  const approved = await site.get(`/oauth/google/callback?state=${await returnedState(linkStart)}&code=fake-authorization-code`, link)
  assert.equal(approved.headers.get('location'), '/fleurs?compte=lie')
  assert.equal(approved.headers.get('referrer-policy'), 'no-referrer')
  const linked = await (await site.get('/session', cookie(approved))).json() as { customer: { name: string; emailVerified: boolean; providers: string[] } }
  assert.equal(linked.customer.name, 'Lou')
  assert.equal(linked.customer.emailVerified, false)
  assert.deepEqual(linked.customer.providers, ['google'])
  const signIn = await site.post('/oauth/google/start', { purpose: 'checkout' })
  const signedIn = await site.get(`/oauth/google/callback?state=${await returnedState(signIn)}&code=fake-authorization-code`, cookie(signIn, 'shop_oauth_google='))
  assert.equal(signedIn.headers.get('location'), '/fleurs?compte=commande')
  cookie(signedIn)
})

test('Apple cross-site form callback requires a matching one-time browser cookie; returning identities may omit email', async (t) => {
  const identity: ShopOAuthIdentity = { provider: 'apple', subject: 'apple-alex', email: 'private@example.test', emailAuthoritative: true, name: 'Alex' }
  const apple = fakeOAuthProvider('apple', identity)
  const site = await fixture(t, { oauth: { apple: apple.adapter } })
  const start = await site.post('/oauth/apple/start', { purpose: 'subscription' })
  assert.match(start.headers.getSetCookie()[0], /HttpOnly; SameSite=None; Max-Age=480; Secure/)
  const state = await returnedState(start)
  const query = new URLSearchParams({ state, code: 'fake-authorization-code' })
  const bind = cookie(start, 'shop_oauth_apple=')
  assert.match((await site.formPost('/oauth/apple/callback', query, '')).headers.get('location') ?? '', /compte=erreur/)
  const response = await site.formPost('/oauth/apple/callback', query, bind)
  assert.equal(response.status, 303)
  assert.equal(response.headers.get('location'), '/fleurs?compte=abonnement')
  const session = await (await site.get('/session', cookie(response))).json() as { customer: { email: string; emailVerified: boolean; hasPassword: boolean } }
  assert.equal(session.customer.email, 'private@example.test')
  assert.equal(session.customer.emailVerified, true)
  assert.equal(session.customer.hasPassword, false)
  assert.match((await site.formPost('/oauth/apple/callback', query, bind)).headers.get('location') ?? '', /compte=erreur/)
  assert.equal(apple.exchanges(), 1)
  identity.email = undefined
  const next = await site.post('/oauth/apple/start', {})
  const resumed = await site.formPost('/oauth/apple/callback', new URLSearchParams({ state: await returnedState(next), code: 'fake-authorization-code' }), cookie(next, 'shop_oauth_apple='))
  assert.equal((await (await site.get('/session', cookie(resumed))).json() as typeof session).customer.email, 'private@example.test')
})
