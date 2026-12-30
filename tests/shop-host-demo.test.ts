import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shopDelivery, shopPlans, shopProducts } from '../src/shop-catalog.js'
import { createHostedShopRequest, HostedDemoError, hostedShopRequest } from '../src/shop-host-demo.js'

type Request = typeof hostedShopRequest
type OrderResult = {
  order: { id: string; total: number; delivery: { date: string; deliveryWindow: string } }
  checkoutUrl: null
}
type ReminderResult = { reminder: { id: string; label: string; date: string; email: boolean; emailStatus: string } }
const date = '2026-07-12'
const now = () => new Date('2026-07-11T22:30:00Z') // Already July 12 in Paris.
const memory = (clock = now) => createHostedShopRequest({ storage: () => undefined, now: clock })
const rejects = (promise: Promise<unknown>, status: number, message: string) =>
  assert.rejects(promise, { name: 'HostedDemoError', message, status })
const body = {
  mode: 'demo', idempotencyKey: 'checkout-1',
  items: [{ productId: 'vase', quantity: 1 }, { id: 'rose-poudre', quantity: 1 }, { productId: 'rose-poudre', quantity: 1 }],
  delivery: {
    date, deliveryWindow: 'morning', recipient: 'Private Recipient', address: 'Private Street 12', postalCode: '75011',
    phone: '+33123456789', callBeforeArrival: true, note: 'Private card message', email: 'private@example.test',
  },
  password: 'private-password', total: 1,
}
const price = (sku: string) => shopProducts.find(({ id }) => id === sku)!.price
const postOrder = (request: Request, fields: object = body) => request('/orders', 'POST', fields) as Promise<OrderResult>
const postReminder = (request: Request, label: string) =>
  request('/reminders', 'POST', { label, date, email: true }) as Promise<ReminderResult>

function tab() {
  let raw: string | null = null
  let storageKey: string | undefined
  const storage = {
    getItem: (key: string) => key === storageKey ? raw : null,
    setItem(key: string, value: string) { storageKey = key; raw = value },
  }
  return {
    open: () => createHostedShopRequest({ storage: () => storage, now }),
    replace: (value: string) => { raw = value },
    get raw() { return raw },
  }
}

test('exposes an available, seeded demo catalog and an always signed-in fictional session', async () => {
  const catalog = await hostedShopRequest('/catalog', 'GET') as {
    products: ((typeof shopProducts)[number] & { available: number })[]
    modes: string[]
    deliveryFee: number
    plans: typeof shopPlans
    photoReviewEnabled: boolean
    photoReviewModes: string[]
  }
  assert.deepEqual(catalog.products.map(({ id, price }) => ({ id, price })), shopProducts.filter(({ active }) => active).map(({ id, price }) => ({ id, price })))
  assert.ok(catalog.products.every(({ available }) => Number.isInteger(available) && available > 0 && available <= 20))
  assert.deepEqual(catalog.modes, ['demo'])
  assert.equal(catalog.deliveryFee, shopDelivery)
  assert.deepEqual(catalog.plans, shopPlans)
  assert.equal(catalog.photoReviewEnabled, false)
  assert.deepEqual(catalog.photoReviewModes, [])

  const request = memory()
  const session = await request('/session', 'GET') as {
    customer: { email: string; providers: string[]; hasPassword: boolean }
    admin: boolean; oauthProviders: string[]; reminderEmail: boolean
  }
  assert.match(session.customer.email, /@example\.invalid$/)
  assert.deepEqual(session.customer.providers, [])
  assert.deepEqual(session.oauthProviders, [])
  assert.equal(session.customer.hasPassword, false)
  assert.equal(session.admin, false)
  assert.equal(session.reminderEmail, false)
  assert.deepEqual(await request('/logout', 'POST', { email: 'ignored@example.test' }), { ok: true })
  assert.deepEqual(await request('/session', 'GET'), session)
})

test('creates server-shaped demo orders, deduplicates normalized retries and only persists the demo selection', async () => {
  const fixture = tab()
  const request = fixture.open()
  const retry = {
    ...body, requestId: body.idempotencyKey, idempotencyKey: undefined,
    items: [{ id: 'rose-poudre', quantity: 2 }, { id: 'vase', quantity: 1 }],
    delivery: { ...body.delivery, address: 'Different private input' },
  }
  const [result, repeated] = await Promise.all([postOrder(request), postOrder(request, retry)])
  assert.deepEqual(repeated, result)
  const { order } = result
  const subtotal = price('rose-poudre') * 2 + price('vase')
  assert.deepEqual(result, {
    checkoutUrl: null,
    order: {
      id: order.id, mode: 'demo', status: 'pending', paymentStatus: 'demo', currency: 'eur', createdAt: now().toISOString(),
      items: [
        { productId: 'rose-poudre', name: 'Rose poudré', quantity: 2, unitPrice: price('rose-poudre') },
        { productId: 'vase', name: 'Le vase en grès', quantity: 1, unitPrice: price('vase') },
      ],
      subtotal, deliveryFee: shopDelivery, total: subtotal + shopDelivery, delivery: { date, deliveryWindow: 'morning' },
      history: [{ status: 'pending', at: now().toISOString() }],
    },
  })
  const reloaded = fixture.open()
  assert.deepEqual(await reloaded(`/orders/${order.id}`, 'GET'), result)
  assert.deepEqual(await postOrder(reloaded, retry), result)
  assert.deepEqual(await reloaded('/orders', 'GET'), { orders: [order] })
  const account = await reloaded('/account', 'GET') as { orders: unknown[]; reminders: unknown[] }
  assert.deepEqual(account.orders, [{
    ...order,
    lines: [{ id: 'rose-poudre', name: 'Rose poudré', quantity: 2 }, { id: 'vase', name: 'Le vase en grès', quantity: 1 }],
  }])
  assert.deepEqual(account.reminders, [])
  assert.deepEqual(await tab().open()('/orders', 'GET'), { orders: [] })
  assert.doesNotMatch(fixture.raw!, /Private|Different|75011|123456789|example\.test|password|recipient|phone|note|email|address/)
  order.delivery.date = 'modified by caller'
  assert.deepEqual((await reloaded(`/orders/${order.id}`, 'GET') as OrderResult).order.delivery, { date, deliveryWindow: 'morning' })
  await rejects(postOrder(reloaded, { ...retry, delivery: { ...retry.delivery, deliveryWindow: 'afternoon' } }), 409, 'This order key is already in use')
  await rejects(postOrder(reloaded, { ...retry, items: [{ id: 'vase', quantity: 1 }] }), 409, 'This order key is already in use')
})

test('rejects invalid quantities, unknown products, invalid Paris dates, non-demo modes and photo requests', async () => {
  const request = memory()
  assert.ok(new HostedDemoError('example', 409) instanceof Error)
  await rejects(postOrder(request, { ...body, mode: 'stripe' }), 503, 'This checkout mode is unavailable')
  await rejects(postOrder(request, { ...body, mode: 'manual' }), 503, 'This checkout mode is unavailable')
  await rejects(postOrder(request, { ...body, idempotencyKey: 'short' }), 400, 'Invalid order key')
  await rejects(postOrder(request, { ...body, items: [] }), 400, 'Invalid order items')
  await rejects(postOrder(request, { ...body, items: [{ id: 'unknown', quantity: 1 }] }), 409, 'An item is no longer available')
  await rejects(postOrder(request, { ...body, items: [{ id: 'vase', quantity: 1.5 }] }), 400, 'Invalid quantity')
  await rejects(postOrder(request, { ...body, items: [{ id: 'vase', quantity: 20 }, { id: 'vase', quantity: 1 }] }), 400, 'Too many of one item')
  await rejects(postOrder(request, { ...body, delivery: { ...body.delivery, date: '2026-07-11' } }), 400, 'Invalid delivery date')
  await rejects(postOrder(request, { ...body, delivery: { ...body.delivery, date: '2027-02-29' } }), 400, 'Invalid delivery date')
  await rejects(postOrder(request, { ...body, delivery: { ...body.delivery, deliveryWindow: 'overnight' } }), 400, 'Invalid delivery window')
  await rejects(postOrder(request, { ...body, delivery: { ...body.delivery, photoRequested: true } }), 409, 'Photo review is unavailable')
  await rejects(request('/orders/absent', 'GET'), 404, 'Order not found')
  assert.deepEqual(await request('/orders', 'GET'), { orders: [] })
})

test('caps history without losing accepted retry keys, even after the delivery date passes', async () => {
  let time = now()
  const request = memory(() => time)
  const first = await postOrder(request)
  for (let index = 2; index <= 30; index++) await postOrder(request, { ...body, idempotencyKey: `checkout-${index}` })
  await rejects(postOrder(request, { ...body, idempotencyKey: 'checkout-31' }), 409, 'Demo order limit reached')
  time = new Date('2026-07-14T12:00:00Z')
  assert.deepEqual(await postOrder(request), first)
  const { orders } = await request('/orders', 'GET') as { orders: OrderResult['order'][] }
  assert.equal(orders.length, 30)
  assert.equal(orders.at(-1)?.id, first.order.id)
})

test('reminders deduplicate, reload and delete within the tab without email delivery or storage', async () => {
  const fixture = tab()
  const request = fixture.open()
  const { reminder } = await postReminder(request, '  Anniversaire  ')
  assert.equal(reminder.label, 'Anniversaire')
  assert.equal(reminder.date, date)
  assert.equal(reminder.email, false)
  assert.equal(reminder.emailStatus, 'off')
  assert.deepEqual(await request('/reminders', 'POST', { title: 'Anniversaire', date, email: 'private@example.test' }), { reminder })
  assert.doesNotMatch(fixture.raw!, /email|example\.test/)
  assert.deepEqual(await fixture.open()('/reminders', 'GET'), { reminders: [reminder] })
  assert.deepEqual(await tab().open()('/reminders', 'GET'), { reminders: [] })
  const account = await request('/account', 'GET') as { reminders: unknown[] }
  assert.deepEqual(account.reminders, [reminder])
  await rejects(request('/reminders', 'POST', { label: 'Event', date: '2026-07-11' }), 400, 'Invalid reminder date')
  await rejects(postReminder(request, 'Rendez-vous\nle midi'), 400, 'Invalid reminder label')
  for (let index = 1; index < 40; index++) await postReminder(request, `Rendez-vous ${index}`)
  await rejects(postReminder(request, 'Nouveau rendez-vous'), 409, 'Demo reminder limit reached')
  assert.deepEqual(await postReminder(request, 'Anniversaire'), { reminder })
  assert.deepEqual(await request(`/reminders/${reminder.id}`, 'DELETE'), { ok: true })
  assert.deepEqual(await request(`/reminders/${reminder.id}`, 'DELETE'), { ok: true })
  await postReminder(request, 'Nouveau rendez-vous')
  const { reminders } = await fixture.open()('/reminders', 'GET') as { reminders: ReminderResult['reminder'][] }
  assert.equal(reminders.length, 40)
  assert.ok(reminders.every(({ id }) => id !== reminder.id))
})

test('only acknowledges a demo subscription and rejects private, provider and photo endpoints', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('Demo must not call fetch'))
  const fixture = tab()
  const request = fixture.open()
  assert.deepEqual(await request('/subscriptions', 'POST', { planId: 'mensuel', email: 'private@example.test', note: 'private' }), {
    ok: true, subscription: { planId: 'mensuel', status: 'requested' },
  })
  await rejects(request('/subscriptions', 'POST', { planId: 'unknown' }), 400, 'Invalid subscription plan')
  for (const [path, method] of [
    ['/admin', 'GET'], ['/admin/login', 'POST'], ['/login', 'POST'], ['/register', 'POST'],
    ['/oauth/google/start', 'POST'], ['/email/verification/start', 'POST'], ['/orders/demo-order/checkout', 'POST'],
    ['/orders/demo-order/photo/photo-id', 'GET'], ['/orders/demo-order/photo/decision', 'POST'], ['/subscriptions', 'GET'],
  ]) await rejects(request(path, method, { password: 'too-private' }), 404, 'Shop route not found')
  assert.equal(fixture.raw, null)
  assert.equal(fetch.mock.callCount(), 0)
})

test('storage denial uses memory and malformed or oversized stored data is ignored', async () => {
  const blocked = createHostedShopRequest({ storage: () => { throw new Error('Storage denied') }, now })
  const writeBlocked = createHostedShopRequest({
    storage: () => ({ getItem: () => null, setItem: () => { throw new Error('Quota exceeded') } }), now,
  })
  for (const request of [blocked, writeBlocked]) {
    const placed = await postOrder(request)
    const { reminder } = await postReminder(request, 'Rendez-vous')
    assert.deepEqual(await request(`/orders/${placed.order.id}`, 'GET'), placed)
    assert.deepEqual(await request('/reminders', 'GET'), { reminders: [reminder] })
  }

  const fixture = tab()
  const order = await postOrder(fixture.open())
  const data = JSON.parse(fixture.raw!)
  data.orders[0].delivery.address = 'Injected private address'
  data.orders[0].items[0].name = 'Injected name'
  data.orders.push({ ...data.orders[0], id: 'bad-date', key: 'a-different-key', delivery: { date: 'bad' } })
  fixture.replace(JSON.stringify(data))
  assert.deepEqual(await fixture.open()('/orders', 'GET'), { orders: [order.order] })
  for (const raw of ['{invalid', JSON.stringify(data) + ' '.repeat(65_536)]) {
    fixture.replace(raw)
    assert.deepEqual(await fixture.open()('/orders', 'GET'), { orders: [] })
  }
})
