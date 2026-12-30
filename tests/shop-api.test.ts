import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { createShopHandler } from '../server/shop.js'
import type { ShopHandlerOptions } from '../server/shop.js'
import { createShopStore } from '../server/shop-store.js'
import type { CheckoutMode, Customer, Ingredient, Reminder, ShopCard, ShopOrder, ShopProduct, StockItem, Subscription } from '../server/shop-store.js'

const adminCredential = randomBytes(32).toString('base64url')
const password = 'Synthetic example password 0234'
const delivery = { recipient: 'Camille', address: '12 rue des Fleurs', postalCode: '75011', email: 'contact@example.test', note: 'Bonjour !\nJoyeux anniversaire.' }

type ApiCustomer = Pick<Customer, 'id' | 'name' | 'email' | 'status' | 'createdAt' | 'loyaltyPoints'>
type ApiOrder = Omit<ShopOrder, 'ingredients' | 'fingerprint' | 'idempotencyKey' | 'checkout' | 'notification'> & {
  lines?: { id: string; name: string; quantity: number }[]
}
type ApiProduct = ShopProduct & { available: number; bom?: Ingredient[] }
type ApiBody = {
  error?: string
  customer: ApiCustomer | null
  checkoutMode: CheckoutMode | 'disabled'
  modes: CheckoutMode[]
  checkoutUrl: string | null
  points: number
  order: ApiOrder
  orders: ApiOrder[]
  product: ApiProduct
  products: ApiProduct[]
  stock: StockItem[]
  cards: ShopCard[]
  reminder: Reminder
  reminders: Reminder[]
  subscription: Subscription
  subscriptions: Subscription[]
  analytics: { stripePaidTotal: number; manualOrderTotal: number }
}

const start = async (testContext: TestContext, options: ShopHandlerOptions = {}) => {
  const handler = createShopHandler({ env: {}, ...options })
  const server = createServer(async (req, res) => {
    if (!await handler(req, res)) {
      res.writeHead(418)
      res.end('Portfolio route not taken by shop')
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  testContext.after(() => new Promise((resolve) => server.close(resolve)))
  return async (path: string, opt: { method?: string; data?: unknown; raw?: string; cookie?: string; origin?: string; headers?: Record<string, string> } = {}) => {
    const url = path.startsWith('!') ? path.slice(1) : `/api/shop${path}`
    const headers: Record<string, string> = { origin: opt.origin ?? origin, ...opt.headers }
    if (opt.cookie) headers.cookie = opt.cookie
    const hasBody = opt.data !== undefined || opt.raw !== undefined
    if (hasBody) headers['content-type'] = 'application/json'
    const result = await fetch(`${origin}${url}`, {
      method: opt.method ?? (hasBody ? 'POST' : 'GET'),
      headers,
      body: opt.raw ?? (opt.data !== undefined ? JSON.stringify(opt.data) : undefined),
    })
    const cookieHeader = result.headers.get('set-cookie') ?? ''
    const raw = await result.text()
    return {
      status: result.status, headers: result.headers, cookieHeader, cookie: cookieHeader.split(';')[0],
      body: (result.headers.get('content-type')?.includes('json') ? JSON.parse(raw) : {}) as ApiBody,
      raw,
    }
  }
}

const storePath = async (t: TestContext) => {
  const path = await mkdtemp(join(tmpdir(), 'tige-test-'))
  t.after(() => rm(path, { recursive: true, force: true }))
  return join(path, 'state.json')
}

const registration = (email = ' Client@Example.Test '): object => ({ name: 'Camille', email, password })

test('preserves portfolio routing, protects account data, and persists hashed credentials and sessions', async (t) => {
  const path = await storePath(t)
  const request = await start(t, { storePath: path, adminCredential })
  assert.equal((await request('!/api/booking')).status, 418)
  assert.equal((await request('/admin')).status, 401)
  assert.equal((await request('/register', { data: registration(), origin: 'https://other.example.test' })).status, 403)
  const registered = await request('/register', { data: registration() })
  assert.equal(registered.status, 201)
  assert.match(registered.cookieHeader, /HttpOnly; SameSite=Lax/)
  assert.ok(registered.body.customer)
  assert.equal(registered.body.customer.email, 'client@example.test')
  assert.ok(!JSON.stringify(registered.body).includes('password'))
  assert.equal((await request('/register', { data: registration('client@example.test') })).status, 409)
  assert.equal((await request('/login', { data: { email: 'client@example.test', password: 'bad-password' } })).status, 401)
  assert.equal((await request('/login', { data: { email: 'missing@example.test', password: 'bad-password' } })).body.error,
    'Invalid email or password')
  const persisted = await readFile(path, 'utf8')
  assert.ok(persisted.includes('scrypt-v1:'))
  assert.ok(!persisted.includes(password))
  assert.ok(!persisted.includes(registered.cookie.split('=')[1]))
  assert.equal((await stat(path)).mode & 0o777, 0o600)
  const restarted = await start(t, { storePath: path, adminCredential })
  assert.equal((await restarted('/session', { cookie: registered.cookie })).body.customer?.id, registered.body.customer.id)
  const admin = await restarted('/admin/login', { data: { password: adminCredential } })
  assert.equal(admin.status, 200)
  assert.ok(!JSON.stringify((await restarted('/admin', { cookie: admin.cookie })).body).includes('scrypt-v1'))
  assert.equal((await restarted('/logout', { method: 'POST', cookie: registered.cookie })).status, 200)
  assert.equal((await restarted('/session', { cookie: registered.cookie })).body.customer, null)
  for (let attempt = 0; attempt < 7; attempt++) {
    assert.equal((await restarted('/admin/login', { data: { credential: 'invalid' } })).status, 401)
  }
  assert.equal((await restarted('/admin/login', { data: { credential: adminCredential } })).status, 429)
})

test('production is disabled by default and emits secure cookies only on the configured production origin', async (t) => {
  const publicOrigin = 'https://flowers.example.test'
  const request = await start(t, { storePath: await storePath(t), env: { NODE_ENV: 'production' }, publicOrigin })
  const catalog = await request('/catalog')
  assert.equal(catalog.body.checkoutMode, 'disabled')
  assert.deepEqual(catalog.body.modes, [])
  assert.equal((await request('/register', { data: registration() })).status, 403)
  const registered = await request('/register', { data: registration(), origin: publicOrigin })
  assert.equal(registered.status, 201)
  assert.match(registered.cookieHeader, /; Secure$/)
  assert.equal((await request('/orders', { cookie: registered.cookie, origin: publicOrigin, data: {
    items: [{ productId: 'rose-poudre', quantity: 1 }], mode: 'demo', delivery, idempotencyKey: 'production-demo',
  } })).status, 503)
})

test('prices server-side, rejects invalid Paris delivery and overselling, and applies idempotent fulfillment', async (t) => {
  const request = await start(t, {
    storePath: await storePath(t), adminCredential, checkoutModes: ['demo', 'manual'],
    initialStock: [{ sku: 'feuillage', name: 'Feuillages', quantity: 3 }],
  })
  const a = await request('/register', { data: registration() })
  const b = await request('/register', { data: registration('other@example.test') })
  const admin = await request('/admin/login', { data: { credential: adminCredential } })
  const input = {
    items: [{ productId: 'rose-poudre', quantity: 1, unitPrice: 1 }], mode: 'manual', delivery,
    idempotencyKey: 'order-key-one', total: 1,
  }
  assert.equal((await request('/orders', { data: input })).status, 401)
  assert.equal((await request('/orders', { data: { ...input, delivery: { ...delivery, postalCode: '13001' } }, cookie: a.cookie })).status, 400)
  assert.equal((await request('/orders', { data: {
    ...input, items: [{ productId: 'rose-poudre', quantity: 1 }, { productId: 'plein-soleil', quantity: 1 }],
  }, cookie: a.cookie })).status, 409)

  const placed = await request('/orders', { data: input, cookie: a.cookie })
  assert.equal(placed.status, 201)
  assert.equal(placed.body.order.total, 5500)
  assert.equal(placed.body.order.paymentStatus, 'manual')
  assert.deepEqual(placed.body.order.delivery, { ...delivery, city: 'Paris', date: '' })
  const id = placed.body.order.id
  assert.equal((await request('/orders', { data: input, cookie: a.cookie })).body.order.id, id)
  assert.equal((await request('/orders', { data: { ...input, delivery: { ...delivery, surprise: false } }, cookie: a.cookie })).body.order.id, id)
  assert.equal((await request('/orders', { data: { ...input, mode: 'demo' }, cookie: a.cookie })).status, 409)
  assert.equal((await request('/orders', { data: { ...input, idempotencyKey: 'order-key-two' }, cookie: b.cookie })).status, 409)
  assert.equal((await request(`/orders/${id}`, { cookie: b.cookie })).status, 404)
  assert.deepEqual((await request('/account', { cookie: b.cookie })).body.orders, [])
  assert.equal((await request('/catalog')).body.products.find((item) => item.id === 'rose-poudre')?.available, 0)

  for (const status of ['confirmed', 'preparing', 'delivered', 'delivered']) {
    const response = await request(`/admin/orders/${id}`, { method: 'PATCH', data: { status }, cookie: admin.cookie })
    assert.equal(response.status, 200)
  }
  const account = (await request('/account', { cookie: a.cookie })).body
  assert.equal(account.orders[0].history.length, 4)
  assert.equal(account.points, 48)
  const overview = (await request('/admin/overview', { cookie: admin.cookie })).body
  assert.equal(overview.analytics.stripePaidTotal, 0)
  assert.equal(overview.analytics.manualOrderTotal, 5500)
  assert.ok(a.body.customer)
  assert.equal((await request(`/admin/customers/${a.body.customer.id}`, { method: 'PATCH', data: { status: 'blocked' }, cookie: admin.cookie })).status, 200)
  assert.equal((await request('/session', { cookie: a.cookie })).body.customer, null)
  assert.equal((await request('/login', { data: registration('client@example.test') })).status, 401)
})

test('orders bouquet sizes as separate priced products drawing from the same component stock', async (t) => {
  const request = await start(t, {
    storePath: await storePath(t), adminCredential, checkoutModes: ['manual'],
    initialStock: [
      { sku: 'pivoine', name: 'Pivoines', quantity: 25 },
      { sku: 'feuillage', name: 'Feuillages', quantity: 6 },
    ],
  })
  const { cookie } = await request('/register', { data: registration() })
  const admin = await request('/admin/login', { data: { credential: adminCredential } })
  const baseId = 'rose-poudre'
  const largeId = 'rose-poudre-genereux'
  const isRose = ({ id }: ShopProduct) => id === baseId || id === largeId
  const catalog = async () => (await request('/catalog')).body.products.filter(isRose)
  const balances = async () => (await request('/admin/stock', { cookie: admin.cookie })).body.stock
    .filter(({ sku }) => sku === 'pivoine' || sku === 'feuillage').map(({ quantity }) => quantity)
  const roses = await catalog()
  assert.deepEqual(roses.map(({ id, price, available, familyId, sizeLabel }) => [id, price, available, familyId, sizeLabel]), [
    [baseId, 4800, 3, undefined, 'Classique'],
    [largeId, 6800, 2, baseId, 'Généreux'],
  ])
  assert.ok(roses.every((product) => !Object.hasOwn(product, 'bom')))
  const { products } = (await request('/admin/products', { cookie: admin.cookie })).body
  assert.deepEqual(products.filter(isRose).map(({ name, bom }) => ({ name, bom })), [
    { name: 'Rose poudré', bom: [{ sku: 'pivoine', quantity: 5 }, { sku: 'feuillage', quantity: 2 }] },
    { name: 'Rose poudré — Généreux', bom: [{ sku: 'pivoine', quantity: 8 }, { sku: 'feuillage', quantity: 3 }] },
  ])

  const input = {
    mode: 'manual', delivery, idempotencyKey: 'rose-poudre-mixed-sizes', total: 1,
    items: [{ productId: baseId, quantity: 1, unitPrice: 1 }, { productId: largeId, quantity: 1, unitPrice: 1 }],
  }
  // Both sizes are individually available at these quantities, but not together.
  const oversold = await request('/orders', { cookie, data: {
    ...input, items: [input.items[0], { ...input.items[1], quantity: 2 }],
  } })
  assert.equal(oversold.status, 409)
  assert.deepEqual(await balances(), [25, 6])

  const placed = await request('/orders', { cookie, data: input })
  assert.equal(placed.status, 201)
  const { order } = placed.body
  assert.equal(order.subtotal, 11600)
  assert.equal(order.total, 12300)
  assert.deepEqual(order.items, [
    { productId: baseId, name: 'Rose poudré', quantity: 1, unitPrice: 4800 },
    { productId: largeId, name: 'Rose poudré — Généreux', quantity: 1, unitPrice: 6800 },
  ])
  assert.deepEqual((await request('/account', { cookie })).body.orders[0].lines, [
    { id: baseId, name: 'Rose poudré', quantity: 1 },
    { id: largeId, name: 'Rose poudré — Généreux', quantity: 1 },
  ])
  assert.deepEqual(await balances(), [12, 1])
  assert.deepEqual((await catalog()).map(({ available }) => available), [0, 0])

  const cancelled = await request(`/admin/orders/${order.id}`, { method: 'PATCH', cookie: admin.cookie, data: { status: 'cancelled' } })
  assert.equal(cancelled.status, 200)
  assert.deepEqual(await balances(), [25, 6])
  assert.deepEqual((await catalog()).map(({ available }) => available), [3, 2])
})

test('keeps size metadata through admin updates and allows orders without size metadata', async (t) => {
  const path = await storePath(t)
  await createShopStore(path).change((state) => {
    // Product overrides in stores written before size metadata was added.
    state.products.push({
      id: 'rose-poudre', name: 'Rose poudré de l’atelier', description: 'Une brassée de pivoines.', category: 'classic',
      price: 5100, image: '/rose.webp', label: '', active: true,
      bom: [{ sku: 'pivoine', quantity: 5 }, { sku: 'feuillage', quantity: 2 }],
    })
  })
  const config = { storePath: path, adminCredential }
  const request = await start(t, config)
  const { cookie } = await request('/register', { data: registration() })
  const admin = await request('/admin/login', { data: { credential: adminCredential } })
  const catalog = (await request('/catalog')).body.products
  const base = catalog.find(({ id }) => id === 'rose-poudre')
  assert.equal(base?.name, 'Rose poudré de l’atelier')
  assert.equal(base?.price, 5100)
  assert.equal(base?.sizeLabel, 'Classique')

  const metadataInput = { familyId: 'other-family', sizeLabel: 'other-size' }
  const patch = (id: string, fields: object) => request(`/admin/products/${id}`, {
    method: 'PATCH', cookie: admin.cookie, data: { ...fields, ...metadataInput },
  })
  assert.equal((await patch('rose-poudre', { label: 'DE L’ATELIER' })).status, 200)
  assert.equal((await patch('rose-poudre-genereux', { price: 6900, active: false })).status, 200)
  assert.equal((await patch('plein-soleil', { label: 'DE SAISON' })).status, 200)

  const restarted = await start(t, config)
  const { products } = (await restarted('/admin/products', { cookie: admin.cookie })).body
  const updatedBase = products.find(({ id }) => id === 'rose-poudre')
  assert.equal(updatedBase?.label, 'DE L’ATELIER')
  assert.equal(updatedBase?.familyId, undefined)
  assert.equal(updatedBase?.sizeLabel, 'Classique')
  const updatedLarge = products.find(({ id }) => id === 'rose-poudre-genereux')
  assert.equal(updatedLarge?.price, 6900)
  assert.equal(updatedLarge?.familyId, 'rose-poudre')
  assert.equal(updatedLarge?.sizeLabel, 'Généreux')
  const publicProducts = (await restarted('/catalog')).body.products
  assert.ok(!publicProducts.some(({ familyId }) => familyId === 'rose-poudre'))
  const plain = publicProducts.find(({ id }) => id === 'plein-soleil')
  assert.ok(plain && !Object.hasOwn(plain, 'familyId') && !Object.hasOwn(plain, 'sizeLabel'))

  const placed = await restarted('/orders', { cookie, data: {
    mode: 'demo', delivery, idempotencyKey: 'without-size-choice',
    items: [{ productId: 'rose-poudre', quantity: 1 }, { productId: 'plein-soleil', quantity: 1 }],
  } })
  assert.equal(placed.status, 201)
  assert.equal(placed.body.order.subtotal, 9300)
})

test('validates, saves and exposes only canonical delivery preferences at no extra cost', async (t) => {
  const path = await storePath(t)
  let now = Date.parse('2026-02-02T22:00:00Z')
  const config = { storePath: path, adminCredential, checkoutModes: ['demo', 'manual'] as const, now: () => now }
  const request = await start(t, config)
  const { cookie } = await request('/register', { data: registration() })
  const admin = await request('/admin/login', { data: { credential: adminCredential } })
  const date = '2026-02-02'
  const preferred = { ...delivery, date, deliveryWindow: 'afternoon', surprise: true }
  const input = {
    items: [{ productId: 'rose-poudre', quantity: 1 }], mode: 'manual',
    idempotencyKey: 'manual-preferences', delivery: preferred,
  }
  for (const [invalid, error] of [
    [{ deliveryWindow: '14–15' }, 'Invalid delivery window'],
    [{ deliveryWindow: 'Matin' }, 'Invalid delivery window'],
    [{ deliveryWindow: '__proto__' }, 'Invalid delivery window'],
    [{ deliveryWindow: null }, 'Invalid delivery window'],
    [{ date: '' }, 'Invalid delivery date'],
    [{ date: '2026-01-31' }, 'Invalid delivery date'],
    [{ surprise: 'true' }, 'Invalid surprise preference'],
    [{ surprise: 1 }, 'Invalid surprise preference'],
  ] as const) {
    const invalidOrder = await request('/orders', { cookie, data: { ...input, delivery: { ...preferred, ...invalid } } })
    assert.equal(invalidOrder.status, 400)
    assert.equal(invalidOrder.body.error, error)
  }
  assert.deepEqual((await request('/orders', { cookie })).body.orders, [])

  const placed = await request('/orders', { cookie, data: input })
  assert.equal(placed.status, 201)
  assert.equal(placed.body.order.total, 5500)
  assert.equal(placed.body.order.paymentStatus, 'manual')
  assert.equal(placed.body.checkoutUrl, null)
  assert.deepEqual(placed.body.order.delivery, { ...preferred, city: 'Paris' })
  const id = placed.body.order.id
  for (const change of [{ deliveryWindow: 'morning' }, { surprise: false }]) {
    assert.equal((await request('/orders', { cookie, data: { ...input, delivery: { ...preferred, ...change } } })).status, 409)
  }

  // The documented flat input overload works as well; false is stored as no instruction.
  const demo = await request('/checkout', { cookie, data: {
    items: input.items, mode: 'demo', idempotencyKey: 'demo-preferences',
    ...delivery, date, deliveryWindow: 'morning', surprise: false,
  } })
  assert.equal(demo.status, 201)
  assert.equal(demo.body.order.paymentStatus, 'demo')
  assert.deepEqual(demo.body.order.delivery, { ...delivery, city: 'Paris', date, deliveryWindow: 'morning' })

  now = Date.parse('2026-02-02T23:10:00Z')
  const restarted = await start(t, config)
  const retry = await restarted('/orders', { cookie, data: input })
  assert.equal(retry.status, 200)
  assert.equal(retry.body.order.id, id)
  assert.equal((await restarted('/admin/orders', { cookie })).status, 401)
  const inbox = await restarted('/admin/orders', { cookie: admin.cookie })
  assert.equal(inbox.status, 200)
  const { orders } = inbox.body
  assert.equal(orders.length, 2)
  assert.deepEqual(orders.find((order) => order.id === id)?.delivery, placed.body.order.delivery)
  assert.deepEqual((await restarted(`/orders/${id}`, { cookie })).body.order.delivery, placed.body.order.delivery)
})

test('persists reminder choices, subscription intent, and catalog edits without exposing private data', async (t) => {
  const request = await start(t, { storePath: await storePath(t), adminCredential })
  const a = await request('/register', { data: registration() })
  const b = await request('/register', { data: registration('other@example.test') })
  const admin = await request('/admin/login', { data: { credential: adminCredential } })
  assert.equal((await request('/reminders', { data: { label: 'Date', date: '2099-02-29' }, cookie: a.cookie })).status, 400)
  const reminder = await request('/reminders', { data: { label: 'Anniversaire', date: '2099-02-28', email: true }, cookie: a.cookie })
  assert.equal(reminder.status, 201)
  assert.equal(reminder.body.reminder.email, true)
  await request(`/reminders/${reminder.body.reminder.id}`, { method: 'DELETE', cookie: b.cookie })
  assert.equal((await request('/reminders', { cookie: a.cookie })).body.reminders.length, 1)
  await request(`/reminders/${reminder.body.reminder.id}`, { method: 'DELETE', cookie: a.cookie })
  assert.equal((await request('/reminders', { cookie: a.cookie })).body.reminders.length, 0)
  assert.equal((await request('/subscriptions', { data: { planId: 'quinzaine' } })).status, 401)
  const subscription = await request('/subscriptions', { data: { planId: 'quinzaine', email: 'Other+Contact@Example.test' }, cookie: a.cookie })
  assert.equal(subscription.status, 201)
  assert.equal(subscription.body.subscription.status, 'requested')
  assert.equal(subscription.body.subscription.email, 'other+contact@example.test')
  assert.equal((await request('/subscriptions', { cookie: b.cookie })).body.subscriptions.length, 0)

  const product = await request('/admin/products/rose-poudre', {
    method: 'PATCH', data: { active: false, price: 6000 }, cookie: admin.cookie,
  })
  assert.equal(product.body.product.price, 6000)
  const card = await request('/admin/cards/test-card', {
    method: 'PUT', data: { title: 'Carte', image: '/example.webp', href: '/fleurs/' }, cookie: admin.cookie,
  })
  assert.equal(card.status, 200)
  const catalog = (await request('/catalog')).body
  assert.equal(catalog.checkoutMode, 'demo')
  assert.ok(!catalog.products.some((item: { id: string }) => item.id === 'rose-poudre'))
  assert.ok(catalog.cards.some((item: { id: string }) => item.id === 'test-card'))
  assert.ok(!JSON.stringify(catalog).includes('other+contact@example.test'))
})

test('Stripe uses one hosted checkout and fulfills only a signed, matching payment; expiry releases stock', async (t) => {
  const webhookSecret = 'test-fixture-stripe-secret'
  const checkoutCalls: { key: string | null; params: URLSearchParams; sessionId: string }[] = []
  const mock: typeof fetch = async (url, opts) => {
    assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions')
    const params = opts?.body as URLSearchParams
    const index = checkoutCalls.length + 1
    const sessionId = `cs_test_checkout${index}`
    checkoutCalls.push({ key: new Headers(opts?.headers).get('idempotency-key'), params, sessionId })
    return Response.json({ id: sessionId, url: `https://checkout.stripe.com/c/pay/${sessionId}`, currency: 'eur', amount_total: 5500 })
  }
  const request = await start(t, {
    storePath: await storePath(t), adminCredential,
    stripe: { secretKey: 'test-fixture-only-unused-by-network', webhookSecret }, fetch: mock,
  })
  const auth = await request('/register', { data: registration() })
  const input = { items: [{ productId: 'rose-poudre', quantity: 1 }], mode: 'stripe',
    delivery: { ...delivery, date: '2099-12-01', deliveryWindow: 'morning', surprise: true } }
  const action = { data: input, headers: { 'idempotency-key': 'same-stripe-key' }, cookie: auth.cookie }
  const [first, second] = await Promise.all([request('/orders', action), request('/orders', action)])
  assert.deepEqual([first.status, second.status].sort(), [200, 201])
  assert.equal(first.body.order.id, second.body.order.id)
  assert.equal(first.body.order.paymentStatus, 'pending')
  assert.equal(checkoutCalls.length, 1)
  const [{ key, params, sessionId }] = checkoutCalls
  const orderId = first.body.order.id
  assert.equal(key, `flower-shop-${orderId}`)
  assert.match(String(params.get('success_url')), /\/fleurs\/\?order=[a-f0-9-]+&checkout=success$/)
  assert.equal(params.get('line_items[1][price_data][unit_amount]'), '700')
  assert.equal((await request('/orders', { ...action, headers: { 'idempotency-key': 'different-key' } })).status, 409)
  const event = (id: string, session: string, values: object = {}, type = 'checkout.session.completed') => ({
    type, data: { object: {
      id: session, mode: 'payment', client_reference_id: id, metadata: { shop_order_id: id },
      amount_total: 5500, currency: 'eur', payment_status: 'paid', status: 'complete', ...values,
    } },
  })
  const webhook = (payload: object, secret = webhookSecret) => {
    const raw = JSON.stringify(payload)
    const timestamp = Math.floor(Date.now() / 1000)
    const signature = createHmac('sha256', secret).update(`${timestamp}.${raw}`).digest('hex')
    return request('/stripe/webhook', { method: 'POST', raw, headers: { 'stripe-signature': `t=${timestamp},v1=${signature}` } })
  }
  assert.equal((await webhook(event(orderId, sessionId), 'wrong-secret')).status, 401)
  assert.equal((await webhook(event(orderId, sessionId, { amount_total: 50 }))).status, 409)
  assert.equal((await request(`/orders/${orderId}`, { cookie: auth.cookie })).body.order.paymentStatus, 'pending')
  assert.equal((await webhook(event(orderId, sessionId))).status, 200)
  assert.equal((await webhook(event(orderId, sessionId))).status, 200)
  const paid = (await request(`/orders/${orderId}`, { cookie: auth.cookie })).body
  assert.equal(paid.checkoutUrl, null)
  assert.equal(paid.order.paymentStatus, 'paid')
  assert.deepEqual(paid.order.delivery, { ...input.delivery, city: 'Paris' })
  assert.deepEqual(paid.order.history.map((entry: { status: string }) => entry.status), ['pending', 'confirmed'])
  const available = async () => {
    const product = (await request('/catalog')).body.products.find((item) => item.id === 'rose-poudre')
    assert.ok(product)
    return product.available
  }
  const originalStock = await available()
  const next = await request('/orders', { ...action, headers: { 'idempotency-key': 'next-stripe-key' } })
  assert.equal(await available(), originalStock - 1)
  const expiry = event(next.body.order.id, checkoutCalls[1].sessionId,
    { status: 'expired', payment_status: 'unpaid' }, 'checkout.session.expired')
  assert.equal((await webhook(expiry)).status, 200)
  assert.equal((await webhook(expiry)).status, 200)
  assert.equal(await available(), originalStock)
  assert.equal((await request(`/orders/${next.body.order.id}`, { cookie: auth.cookie })).body.order.status, 'cancelled')
})

test('ambiguous Stripe failures resume the same order and the same provider idempotency key', async (t) => {
  const path = await storePath(t)
  const keys: (string | null)[] = []
  const mock: typeof fetch = async (_url, opts) => {
    keys.push(new Headers(opts?.headers).get('idempotency-key'))
    if (keys.length === 1) return new Response(null, { status: 502 })
    return Response.json({
      id: 'cs_test_recovery', url: 'https://checkout.stripe.com/c/pay/cs_test_recovery', currency: 'eur', amount_total: 5500,
    })
  }
  const config = {
    storePath: path, stripe: { secretKey: 'test-fixture-unused-by-network', webhookSecret: 'test-fixture-stripe-secret' },
    fetch: mock,
  }
  const request = await start(t, config)
  const a = await request('/register', { data: registration() })
  const b = await request('/register', { data: registration('other@example.test') })
  const placed = await request('/orders', { cookie: a.cookie, data: {
    delivery, idempotencyKey: 'stripe-recover', mode: 'stripe', items: [{ productId: 'rose-poudre', quantity: 1 }],
  } })
  assert.equal(placed.status, 502)
  const restarted = await start(t, config)
  const orders = (await restarted('/orders', { cookie: a.cookie })).body.orders
  assert.equal(orders.length, 1)
  const pathToResume = `/orders/${orders[0].id}/checkout`
  assert.equal((await restarted(pathToResume, { method: 'POST', cookie: b.cookie })).status, 404)
  const resumed = await restarted(pathToResume, { method: 'POST', cookie: a.cookie })
  assert.equal(resumed.status, 200)
  assert.equal(resumed.body.order.id, orders[0].id)
  assert.equal(resumed.body.order.paymentStatus, 'pending')
  assert.equal(keys.length, 2)
  assert.equal(keys[0], keys[1])
})

test('Telegram message deletion requires the webhook secret, matching chat, operator and a one-time confirmation', async (t) => {
  const secret = randomBytes(32).toString('hex')
  const calls: { method: string; payload: Record<string, any> }[] = []
  const mock: typeof fetch = async (url, opts) => {
    const method = String(url).split('/').pop() ?? ''
    calls.push({ method, payload: JSON.parse(String(opts?.body)) })
    return Response.json({ ok: true, result: method === 'sendMessage'
      ? { message_id: 10, chat: { id: -1001 } } : true })
  }
  const request = await start(t, {
    storePath: await storePath(t), telegram: {
      token: 'test-fixture-not-a-bot-credential', chatId: '-1001', webhookSecret: secret, operatorIds: ['123', '345'],
    }, fetch: mock,
  })
  const auth = await request('/register', { data: registration() })
  const placed = await request('/orders', {
    cookie: auth.cookie, data: { delivery, idempotencyKey: 'telegram-demo-order', mode: 'demo', items: [{ productId: 'rose-poudre', quantity: 1 }] },
  })
  assert.equal(placed.status, 201)
  assert.equal(calls[0].method, 'sendMessage')
  assert.doesNotMatch(calls[0].payload.text, /Camille|@example\.test|rue des Fleurs/)
  const command = (data: string, sender = 123, chat = -1001, providedSecret = secret) => request('/telegram/webhook', {
    data: { callback_query: { id: 'query1', data, from: { id: sender }, message: { message_id: 10, chat: { id: chat } } } },
    headers: { 'x-telegram-bot-api-secret-token': providedSecret },
  })
  assert.equal((await command('shop-delete-ask', 123, -1001, 'incorrect')).status, 401)
  assert.equal((await command('shop-delete-ask', 123, -2)).status, 403)
  assert.equal((await command('shop-delete-ask', 0)).status, 403)
  await command('shop-delete-ask')
  const created = calls.find(({ method }) => method === 'editMessageReplyMarkup')
  const confirm = created?.payload.reply_markup.inline_keyboard[0][0].callback_data
  await command(confirm, 345)
  assert.equal(calls.some(({ method }) => method === 'deleteMessage'), false)
  assert.equal((await command(confirm)).status, 200)
  assert.equal((await command(confirm)).status, 200)
  assert.equal(calls.filter(({ method }) => method === 'deleteMessage').length, 1)
  assert.equal((await request('/orders', { cookie: auth.cookie })).body.orders.length, 1)
})
