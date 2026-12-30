import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import { after, before, beforeEach, describe, test } from 'node:test'
import { POST as booking } from '../api/booking.js'
import { contactLink, createBooking } from '../server/core.js'
import { checkRate, clientIp, guardStats, resetGuards } from '../server/guard.js'
import { bookingToday, isCalendarDate } from '../src/booking.js'

const MOCK_PORT = 4296
const calls: string[] = []
let mock: Server
let failDelivery = false

const tomorrow = () => new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)
const payload = (overrides: Record<string, unknown> = {}) => ({
  name: 'Anna',
  shootType: 'couple',
  contactMethod: 'email',
  contact: 'anna@example.com',
  date: tomorrow(),
  ...overrides,
})
const request = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://photo.example.com/api/booking', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) })
const sent = () => calls.filter((method) => method === 'sendMessage').length

before(async () => {
  mock = createServer((req, res) => {
    req.resume()
    req.on('end', () => {
      const method = (req.url ?? '').split('/').pop() ?? ''
      calls.push(method)
      if (failDelivery && method === 'sendMessage') {
        res.writeHead(500)
        res.end('{}')
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true, result: true }))
    })
  })
  await new Promise<void>((resolve) => mock.listen(MOCK_PORT, '127.0.0.1', resolve))
  process.env.TELEGRAM_API_BASE = `http://127.0.0.1:${MOCK_PORT}`
  process.env.TELEGRAM_BOT_TOKEN = 'test-token-not-real'
  delete process.env.TELEGRAM_WEBHOOK_SECRET
  process.env.TELEGRAM_POLLING = 'off'
})

after(async () => {
  await new Promise((resolve) => mock.close(resolve))
})

beforeEach(() => {
  calls.length = 0
  failDelivery = false
  resetGuards()
  for (const name of ['BOOKING_RATE_LIMIT', 'BOOKING_RATE_LIMIT_UNKNOWN', 'BOOKING_RATE_WINDOW_MS', 'BOOKING_RATE_MAX_CLIENTS', 'BOOKING_DUPLICATE_TTL_MS', 'BOOKING_DUPLICATE_MAX', 'BOOKING_MIN_FILL_MS', 'TRUSTED_PROXY_HOPS']) {
    delete process.env[name]
  }
})

describe('booking field validation', () => {
  test('accepts international WhatsApp numbers and preserves legacy formatting', async () => {
    const cases = [
      ['+33 6 12 34 56 78', '33612345678'],
      ['0044 (7700) 900-123', '447700900123'],
      ['1.202.555.0123', '12025550123'],
      ['+8001234567', '8001234567'],
      ['+1234567', '1234567'],
      ['+123456789012345', '123456789012345'],
    ]
    for (const [contact, digits] of cases) {
      assert.equal((await booking(request(payload({ contactMethod: 'whatsapp', contact })))).status, 201)
      assert.equal(contactLink('whatsapp', contact), `https://wa.me/${digits}`)
    }
    assert.equal(sent(), cases.length)
  })

  test('rejects malformed WhatsApp contacts and impossible or past dates before delivery', async () => {
    for (const contact of ['+', '+123456', '+1234567890123456', '+33+612345678', '+1 202 555 0123 ext 4', '0612345678', '+0033612345678']) {
      assert.equal((await booking(request(payload({ contactMethod: 'whatsapp', contact })))).status, 400, contact)
    }
    for (const date of ['2099-02-29', '2099-04-31', '2099-00-15', '2099-12-00', '2099-13-01', '2000-01-01', '01/06/2099']) {
      assert.equal((await booking(request(payload({ date })))).status, 400, date)
    }
    assert.equal(sent(), 0)
  })

  test('allows today in Paris and real leap dates', async () => {
    assert.equal(bookingToday(new Date('2027-06-01T22:30:00Z')), '2027-06-02')
    assert.equal(isCalendarDate('2400-02-29'), true)
    assert.equal(isCalendarDate('2100-02-29'), false)
    assert.equal((await booking(request(payload({ date: bookingToday() })))).status, 201)
    assert.equal((await booking(request(payload({ date: '2096-02-29' })))).status, 201)
    assert.equal(sent(), 2)
  })
})

describe('booking rate limiting', () => {
  test('allows requests under the limit and returns a generic 429 beyond it', async () => {
    process.env.BOOKING_RATE_LIMIT = '3'
    const headers = { 'x-forwarded-for': '203.0.113.7' }
    for (let i = 0; i < 3; i += 1) {
      assert.equal((await booking(request(payload({ contact: `a${i}@example.com` }), headers))).status, 201)
    }
    const limited = await booking(request(payload({ contact: 'a9@example.com' }), headers))
    assert.equal(limited.status, 429)
    assert.deepEqual(await limited.json(), { error: 'Too many requests. Please try again later.' })
    assert.equal(sent(), 3)
  })

  test('limits are per client: another address is unaffected', async () => {
    process.env.BOOKING_RATE_LIMIT = '1'
    assert.equal((await booking(request(payload(), { 'x-forwarded-for': '203.0.113.7' }))).status, 201)
    assert.equal((await booking(request(payload({ contact: 'b@example.com' }), { 'x-forwarded-for': '203.0.113.7' }))).status, 429)
    assert.equal((await booking(request(payload({ contact: 'b@example.com' }), { 'x-forwarded-for': '203.0.113.8' }))).status, 201)
  })

  test('the window expires and the client may book again', () => {
    process.env.BOOKING_RATE_LIMIT = '2'
    process.env.BOOKING_RATE_WINDOW_MS = '1000'
    assert.equal(checkRate('198.51.100.1', 10_000), true)
    assert.equal(checkRate('198.51.100.1', 10_100), true)
    assert.equal(checkRate('198.51.100.1', 10_200), false)
    assert.equal(checkRate('198.51.100.1', 11_001), true)
  })

  test('rejected and invalid requests still count, and 429 happens before any parsing', async () => {
    process.env.BOOKING_RATE_LIMIT = '2'
    const headers = { 'x-forwarded-for': '203.0.113.9' }
    assert.equal((await booking(request('not json', headers))).status, 400)
    assert.equal((await booking(request({ name: 'x' }, headers))).status, 400)
    assert.equal((await booking(request('not json', headers))).status, 429)
  })

  test('requests without a usable client address share a separate, larger bucket', async () => {
    process.env.BOOKING_RATE_LIMIT = '1'
    process.env.BOOKING_RATE_LIMIT_UNKNOWN = '3'
    for (let i = 0; i < 3; i += 1) {
      assert.equal((await booking(request(payload({ contact: `u${i}@example.com` })))).status, 201)
    }
    assert.equal((await booking(request(payload({ contact: 'u9@example.com' })))).status, 429)
  })

  test('evicts the oldest clients and never grows beyond the cap', () => {
    process.env.BOOKING_RATE_MAX_CLIENTS = '50'
    for (let i = 0; i < 500; i += 1) checkRate(`192.0.2.${i % 250}.${i}`.slice(0, 15), 1_000 + i)
    for (let i = 0; i < 500; i += 1) checkRate(`2001:db8::${i.toString(16)}`, 2_000 + i)
    assert.ok(guardStats().clients <= 50)
  })

  test('expired entries are swept without needing the cap', () => {
    process.env.BOOKING_RATE_WINDOW_MS = '1000'
    for (let i = 0; i < 20; i += 1) checkRate(`2001:db8::${i}`, 1_000)
    assert.equal(guardStats().clients, 20)
    checkRate('2001:db8::ffff', 1_000 + 61_000)
    assert.equal(guardStats().clients, 1)
  })
})

describe('trusted client address', () => {
  test('ignores spoofable single-value address headers', () => {
    assert.equal(clientIp(new Headers({ 'x-real-ip': '203.0.113.5' })), null)
    assert.equal(clientIp(new Headers({ 'cf-connecting-ip': '203.0.113.5' })), null)
    assert.equal(clientIp(new Headers({ 'x-vercel-forwarded-for': '203.0.113.5' })), null)
    assert.equal(clientIp(new Headers()), null)
  })

  test('takes x-forwarded-for from the right so client-supplied prefixes cannot spoof it', () => {
    const headers = new Headers({ 'x-forwarded-for': '1.2.3.4, 9.9.9.9, 203.0.113.50' })
    assert.equal(clientIp(headers), '203.0.113.50')
    process.env.TRUSTED_PROXY_HOPS = '2'
    assert.equal(clientIp(headers), '9.9.9.9')
  })

  test('rotating the spoofable left-most entry does not dodge the limit', async () => {
    process.env.BOOKING_RATE_LIMIT = '1'
    const send = (spoof: string, contact: string) =>
      booking(request(payload({ contact }), { 'x-forwarded-for': `${spoof}, 203.0.113.77` }))
    assert.equal((await send('1.1.1.1', 'a@example.com')).status, 201)
    assert.equal((await send('2.2.2.2', 'b@example.com')).status, 429)
  })
})

describe('duplicate suppression', () => {
  test('an identical booking is acknowledged once and sent once', async () => {
    const first = await booking(request(payload(), { 'x-forwarded-for': '203.0.113.20' }))
    const second = await booking(request(payload({ name: ' ANNA ', contact: 'Anna@Example.com' }), { 'x-forwarded-for': '203.0.113.21' }))
    assert.equal(first.status, 201)
    assert.equal(second.status, 201)
    const firstBody = (await first.json()) as { bookingId: string }
    const secondBody = (await second.json()) as { bookingId: string }
    assert.equal(secondBody.bookingId, firstBody.bookingId)
    assert.equal(sent(), 1)
  })

  test('a different booking is sent', async () => {
    await createBooking(JSON.stringify(payload()))
    await createBooking(JSON.stringify(payload({ date: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10) })))
    assert.equal(sent(), 2)
  })

  test('the duplicate window expires', async () => {
    process.env.BOOKING_DUPLICATE_TTL_MS = '30'
    await createBooking(JSON.stringify(payload()))
    await new Promise((resolve) => setTimeout(resolve, 60))
    await createBooking(JSON.stringify(payload()))
    assert.equal(sent(), 2)
  })

  test('a failed delivery does not block a retry', async () => {
    failDelivery = true
    assert.equal((await createBooking(JSON.stringify(payload()))).status, 502)
    failDelivery = false
    assert.equal((await createBooking(JSON.stringify(payload()))).status, 201)
    assert.equal(sent(), 2)
  })

  test('the duplicate cache is bounded and evicts the oldest entry', async () => {
    process.env.BOOKING_DUPLICATE_MAX = '3'
    for (let i = 0; i < 6; i += 1) await createBooking(JSON.stringify(payload({ contact: `d${i}@example.com` })))
    assert.ok(guardStats().duplicates <= 3)
    calls.length = 0
    await createBooking(JSON.stringify(payload({ contact: 'd0@example.com' })))
    assert.equal(sent(), 1, 'the evicted entry is accepted again')
    await createBooking(JSON.stringify(payload({ contact: 'd5@example.com' })))
    assert.equal(sent(), 1, 'a recent entry is still suppressed')
  })
})

describe('honeypot and minimum fill time', () => {
  test('a filled honeypot is acknowledged silently and never sent', async () => {
    const response = await booking(request(payload({ website: 'http://spam.example' })))
    assert.equal(response.status, 201)
    assert.equal(sent(), 0)
  })

  test('an implausibly fast submission is dropped; a human-speed one and clients without the field pass', async () => {
    assert.equal((await booking(request(payload({ elapsedMs: 50 })))).status, 201)
    assert.equal(sent(), 0)
    assert.equal((await booking(request(payload({ elapsedMs: 4_000, website: '' })))).status, 201)
    assert.equal(sent(), 1)
    assert.equal((await booking(request(payload({ contact: 'legacy@example.com' })))).status, 201)
    assert.equal(sent(), 2)
  })
})
