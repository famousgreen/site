import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { createShopHandler } from '../server/shop.js'
import type { ShopHandlerOptions } from '../server/shop.js'
import type { orderView } from '../server/shop-domain.js'
import { photoReviewWindow, photoStoreLimit, setOrderPhoto } from '../server/shop-photo-review.js'
import { createShopStore } from '../server/shop-store.js'

const adminCredential = randomBytes(32).toString('base64url')
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAsTj2FAAAAABJRU5ErkJggg==', 'base64')
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYwLjMxLjEwMgD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABMAAEBAAAAAAAAAAAAAAAAAAAABgEBAQAAAAAAAAAAAAAAAAAABgcQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCAAQABADASIAAhEAAxEA/9oADAMBAAIRAxEAPwCLAFF/f//Z', 'base64')
const delivery = { recipient: 'Camille', address: '12 rue des Fleurs', postalCode: '75011' }

type ApiOrder = ReturnType<typeof orderView>
type Payload = { order: ApiOrder; orders: ApiOrder[]; error?: string; photoReviewEnabled: boolean; photoReviewModes: string[]; maxPhotoBytes: number }
type ApiResponse = Omit<Response, 'json'> & { json(): Promise<Payload> }

const testStore = async (t: TestContext) => {
  const directory = await mkdtemp(join(tmpdir(), 'tige-photo-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return join(directory, 'state.json')
}

const start = async (t: TestContext, options: ShopHandlerOptions) => {
  const handler = createShopHandler({ env: {}, checkoutModes: ['manual', 'demo'], adminCredential, ...options })
  const server = createServer((req, res) => {
    void handler(req, res).then((handled) => { if (!handled) res.writeHead(404).end() })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const request = (path: string, opt: {
    method?: string; cookie?: string; json?: object; bytes?: Buffer; type?: string; headers?: Record<string, string>
  } = {}): Promise<ApiResponse> => fetch(`${origin}${path.startsWith('/api/shop') ? path : `/api/shop${path}`}`, {
    method: opt.method ?? (opt.json ? 'POST' : 'GET'),
    headers: {
      origin: options.publicOrigin ?? origin,
      ...(opt.cookie ? { cookie: opt.cookie } : {}),
      ...(opt.json || opt.type ? { 'content-type': opt.type ?? 'application/json' } : {}),
      ...opt.headers,
    },
    body: opt.json ? JSON.stringify(opt.json) : opt.bytes ? Uint8Array.from(opt.bytes) : undefined,
  }) as Promise<ApiResponse>
  const signIn = async (email?: string) => {
    const response = email
      ? await request('/register', { json: { email, name: 'Camille', password: 'Synthetic account password' } })
      : await request('/admin/login', { json: { credential: adminCredential } })
    assert.equal(response.status, email ? 201 : 200)
    return response.headers.get('set-cookie')!.split(';')[0]
  }
  const order = (cookie: string, key: string, fields?: object, mode = 'manual') => request('/orders', { cookie, json: {
    mode, items: [{ productId: 'rose-poudre', quantity: 1 }],
    delivery: { ...delivery, ...fields }, idempotencyKey: key,
  } })
  const status = (cookie: string, id: string, status: string) => request(`/admin/orders/${id}`, { cookie, json: { status } })
  const upload = (cookie: string, id: string, bytes = png, type = 'image/png', headers?: Record<string, string>) =>
    request(`/admin/orders/${id}/photo`, { method: 'PUT', cookie, bytes, type, headers })
  const decide = (cookie: string, id: string, version: string, decision: string) =>
    request(`/orders/${id}/photo/decision`, { cookie, json: { version, decision } })
  const decline = (cookie: string, id: string) => request(`/admin/orders/${id}/photo/decline`, { cookie, method: 'POST' })
  return { request, signIn, order, status, upload, decide, decline }
}

test('only the owner can decide and only the owner or CRM can view the current photo', async (t) => {
  const storePath = await testStore(t)
  let now = Date.now()
  const options = { storePath, env: { SHOP_PHOTO_REVIEW_ENABLED: '1' }, now: () => now }
  const api = await start(t, options)
  const catalog = await (await api.request('/catalog')).json()
  assert.deepEqual(catalog.photoReviewModes, ['manual'])
  const owner = await api.signIn('owner@example.test')
  const stranger = await api.signIn('stranger@example.test')
  const admin = await api.signIn()
  const optedOut = await (await api.order(owner, 'photo-none', { photoRequested: false })).json()
  assert.equal(optedOut.order.photoReview, undefined)
  assert.equal((await api.status(admin, optedOut.order.id, 'confirmed')).status, 200)
  assert.equal((await api.upload(admin, optedOut.order.id)).status, 409)

  const placed = await api.order(owner, 'photo-opted-in', { photoRequested: true })
  assert.equal(placed.status, 201)
  const { order } = await placed.json()
  assert.equal(order.delivery.photoRequested, true)
  assert.equal(order.photoReview?.status, 'awaiting_photo')
  const { id } = order
  assert.equal((await api.upload(admin, id)).status, 409)
  assert.equal((await api.status(admin, id, 'confirmed')).status, 200)
  assert.equal((await api.upload(owner, id)).status, 401)
  assert.equal((await api.upload(admin, id, png, 'image/png', { origin: 'https://other.example.test' })).status, 403)
  assert.equal((await api.upload(admin, id, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/svg+xml')).status, 415)
  assert.equal((await api.upload(admin, id, png, 'image/jpeg')).status, 400)
  assert.equal((await api.upload(admin, id, png.subarray(0, -1))).status, 400)
  assert.equal((await api.upload(admin, id, Buffer.concat([png, Buffer.from('<html>')]))).status, 400)
  assert.equal((await api.upload(admin, id, Buffer.concat([jpeg, Buffer.from('<html>')]), 'image/jpeg')).status, 400)
  assert.equal((await api.upload(admin, id, Buffer.alloc(catalog.maxPhotoBytes + 1))).status, 413)

  const upload = await api.upload(admin, id)
  assert.equal(upload.status, 200, await upload.clone().text())
  const first = (await upload.json()).order.photoReview!
  const firstUrl = first.imageUrl!
  const firstVersion = first.version!
  assert.equal(first.status, 'pending')
  assert.equal(first.canRequestChanges, true)
  assert.equal(Date.parse(first.expiresAt!), now + photoReviewWindow)
  assert.equal((await api.upload(admin, id)).status, 409)
  assert.equal((await api.request(firstUrl)).status, 401)
  assert.equal((await api.request(firstUrl, { cookie: stranger })).status, 404)
  assert.equal((await api.request(firstUrl, { cookie: owner, headers: { 'sec-fetch-site': 'same-site' } })).status, 403)
  for (const cookie of [owner, admin]) {
    const image = await api.request(firstUrl, { cookie })
    assert.equal(image.status, 200)
    assert.equal(image.headers.get('content-type'), 'image/png')
    assert.equal(image.headers.get('cache-control'), 'private, no-store')
    assert.equal(image.headers.get('cross-origin-resource-policy'), 'same-origin')
    assert.equal(image.headers.get('x-content-type-options'), 'nosniff')
    assert.ok(Buffer.from(await image.arrayBuffer()).subarray(0, 8).equals(png.subarray(0, 8)))
  }
  assert.equal((await api.decide(stranger, id, firstVersion, 'approve')).status, 404)
  assert.equal((await api.decide(admin, id, firstVersion, 'approve')).status, 401)
  assert.equal((await api.status(admin, id, 'preparing')).status, 200)
  assert.equal((await api.status(admin, id, 'out_for_delivery')).status, 409)
  assert.equal((await api.status(admin, id, 'delivered')).status, 409)
  assert.equal((await api.decide(owner, id, firstVersion, 'request_changes')).status, 200)
  assert.equal((await api.decide(owner, id, firstVersion, 'approve')).status, 409)
  assert.equal((await api.status(admin, id, 'out_for_delivery')).status, 409)
  assert.equal((await api.decline(admin, id)).status, 409)
  assert.equal((await api.request(firstUrl, { cookie: owner })).status, 200)
  now += 1_000
  const replacement = await api.upload(admin, id, jpeg, 'image/jpeg')
  assert.equal(replacement.status, 200)
  const second = (await replacement.json()).order.photoReview!
  const secondUrl = second.imageUrl!
  const secondVersion = second.version!
  assert.notEqual(secondVersion, firstVersion)
  assert.equal(second.canRequestChanges, false)
  assert.equal(Date.parse(second.expiresAt!), now + photoReviewWindow)
  assert.equal((await api.request(firstUrl, { cookie: owner })).status, 404)
  assert.equal((await api.decide(owner, id, firstVersion, 'approve')).status, 409)
  assert.equal((await api.decide(owner, id, secondVersion, 'request_changes')).status, 409)
  assert.equal((await api.decide(owner, id, secondVersion, 'approve')).status, 200)
  assert.equal((await api.decide(owner, id, secondVersion, 'approve')).status, 200)

  const restarted = await start(t, options)
  const jpegResponse = await restarted.request(secondUrl, { cookie: owner })
  assert.equal(jpegResponse.status, 200)
  assert.equal(jpegResponse.headers.get('content-type'), 'image/jpeg')
  const sanitizedJpeg = Buffer.from(await jpegResponse.arrayBuffer())
  assert.deepEqual(sanitizedJpeg.subarray(0, 2), Buffer.from([0xff, 0xd8]))
  assert.ok(!sanitizedJpeg.includes('Lavc') && !sanitizedJpeg.includes('JFIF'))
  const persisted = await readFile(storePath, 'utf8')
  const blob = JSON.parse(persisted).orders.find((item: { id: string }) => item.id === id).photoReview.image.base64
  assert.ok(blob.length > 0)
  assert.equal((await stat(storePath)).mode & 0o777, 0o600)
  assert.deepEqual(await readdir(join(storePath, '..')), ['state.json'])
  for (const [path, cookie] of [['/account', owner], ['/admin/overview', admin], ['/orders', owner],
    [`/orders/${id}`, owner], ['/catalog', owner]]) {
    const body = await (await restarted.request(path, { cookie })).text()
    assert.ok(!body.includes(blob))
    assert.ok(!body.includes('"base64"'))
  }
  assert.equal((await restarted.status(admin, id, 'out_for_delivery')).status, 200)
  assert.equal((await restarted.request(secondUrl, { cookie: owner })).status, 404)
  assert.ok(!(await readFile(storePath, 'utf8')).includes(blob))
})

test('review timeout is not approval; dispatch and cancellation close access', async (t) => {
  let now = Date.now()
  const api = await start(t, { storePath: await testStore(t), photoReviewEnabled: true, now: () => now })
  const owner = await api.signIn('owner@example.test')
  const admin = await api.signIn()
  for (const action of ['timeout', 'changes-timeout', 'cancel', 'no-upload']) {
    const { order: { id } } = await (await api.order(owner, `photo-${action}`, { photoRequested: true })).json()
    assert.equal((await api.status(admin, id, 'confirmed')).status, 200)
    assert.equal((await api.status(admin, id, 'preparing')).status, 200)
    if (action === 'no-upload') {
      assert.equal((await api.status(admin, id, 'out_for_delivery')).status, 409)
      assert.equal((await api.status(admin, id, 'delivered')).status, 409)
      assert.equal((await api.decline(owner, id)).status, 401)
      const declined = await api.decline(admin, id)
      assert.equal(declined.status, 200)
      assert.deepEqual((await declined.json()).order.photoReview, { status: 'declined', canRequestChanges: false })
      assert.equal((await api.upload(admin, id)).status, 409)
      assert.equal((await api.status(admin, id, 'out_for_delivery')).status, 200)
      const fetched = await (await api.request(`/orders/${id}`, { cookie: owner })).json()
      assert.equal(fetched.order.photoReview?.status, 'declined')
      continue
    }
    const review = (await (await api.upload(admin, id)).json()).order.photoReview!
    const version = review.version!
    const imageUrl = review.imageUrl!
    if (action === 'changes-timeout') assert.equal((await api.decide(owner, id, version, 'request_changes')).status, 200)
    if (action === 'cancel') assert.equal((await api.status(admin, id, 'cancelled')).status, 200)
    else {
      now += photoReviewWindow - 1
      assert.equal((await api.status(admin, id, 'out_for_delivery')).status, 409)
      assert.equal((await api.request(imageUrl, { cookie: owner })).status, 200)
      now++
    }
    assert.equal((await api.decide(owner, id, version, 'approve')).status, 409)
    assert.equal((await api.upload(admin, id)).status, 409)
    assert.equal((await api.request(imageUrl, { cookie: owner })).status, 404)
    const fetched = await (await api.request(`/orders/${id}`, { cookie: owner })).json()
    assert.equal(fetched.order.photoReview?.status, 'expired')
    assert.equal(fetched.order.photoReview?.imageUrl, undefined)
    if (action !== 'cancel') {
      const { order } = await (await api.status(admin, id, 'out_for_delivery')).json()
      assert.equal(order.status, 'out_for_delivery')
      assert.equal(order.photoReview?.status, 'expired')
    }
  }
})

test('feature is disabled by default and demo requires its own isolation opt-in', async (t) => {
  const storePath = await testStore(t)
  const disabled = await start(t, { storePath })
  assert.equal((await (await disabled.request('/catalog')).json()).photoReviewEnabled, false)
  const owner = await disabled.signIn('owner@example.test')
  const admin = await disabled.signIn()
  const unavailable = await disabled.order(owner, 'photo-disabled', { photoRequested: true })
  assert.equal(unavailable.status, 409)
  assert.equal((await unavailable.json()).error, 'Photo review is unavailable')
  assert.deepEqual((await (await disabled.request('/orders', { cookie: owner })).json()).orders, [])
  const optOut = await disabled.order(owner, 'photo-disabled', {})
  assert.equal(optOut.status, 201)
  const requested = await optOut.json()
  assert.equal(requested.order.delivery.photoRequested, undefined)
  assert.equal(requested.order.photoReview, undefined)
  assert.equal((await disabled.upload(admin, requested.order.id)).status, 404)
  assert.equal((await disabled.order(owner, 'photo-disabled', {})).status, 200)

  const normalProduction = await start(t, {
    storePath, checkoutModes: ['demo'], publicOrigin: 'https://shop.example.test',
    env: { NODE_ENV: 'production', SHOP_PHOTO_REVIEW_ENABLED: '1', SHOP_DEMO_PHOTO_REVIEW_ENABLED: '1' },
  })
  assert.deepEqual((await (await normalProduction.request('/catalog')).json()).photoReviewModes, [])

  const isolatedStorePath = await testStore(t)
  const isolated = await start(t, {
    storePath: isolatedStorePath, checkoutModes: ['demo'], publicOrigin: 'http://127.0.0.2:4173', secureCookies: false,
    env: { NODE_ENV: 'production' }, photoReviewEnabled: true, demoPhotoReviewEnabled: true,
  })
  assert.deepEqual((await (await isolated.request('/catalog')).json()).photoReviewModes, ['demo'])
  const demoCustomer = await isolated.signIn('demo@example.test')
  const demoAdmin = await isolated.signIn()
  const demo = await (await isolated.order(demoCustomer, 'photo-demo', { photoRequested: true }, 'demo')).json()
  assert.equal(demo.order.delivery.photoRequested, true)
  assert.equal((await isolated.status(demoAdmin, demo.order.id, 'confirmed')).status, 200)
  assert.equal((await isolated.upload(demoAdmin, demo.order.id)).status, 200)

  const { order: awaiting } = await (await isolated.order(demoCustomer, 'photo-later-disabled', { photoRequested: true }, 'demo')).json()
  assert.equal((await isolated.status(demoAdmin, awaiting.id, 'confirmed')).status, 200)
  assert.equal((await isolated.status(demoAdmin, awaiting.id, 'preparing')).status, 200)
  const offAgain = await start(t, { storePath: isolatedStorePath, checkoutModes: ['demo'] })
  assert.equal((await (await offAgain.request('/catalog')).json()).photoReviewEnabled, false)
  assert.deepEqual((await (await offAgain.request('/admin/overview', { cookie: demoAdmin })).json()).photoReviewModes, [])
  const existing = await offAgain.order(demoCustomer, 'photo-demo', { photoRequested: true }, 'demo')
  assert.equal(existing.status, 200)
  assert.equal((await existing.json()).order.id, demo.order.id)
  assert.equal((await offAgain.order(demoCustomer, 'photo-demo', {}, 'demo')).status, 409)
  const fromOff = await (await offAgain.request(`/orders/${demo.order.id}`, { cookie: demoCustomer })).json()
  assert.equal(fromOff.order.photoReview?.status, 'pending')
  assert.equal(fromOff.order.photoReview?.imageUrl, undefined)
  assert.equal((await offAgain.status(demoAdmin, awaiting.id, 'out_for_delivery')).status, 409)
  assert.equal((await offAgain.decline(demoAdmin, awaiting.id)).status, 200)
  assert.equal((await offAgain.status(demoAdmin, awaiting.id, 'out_for_delivery')).status, 200)
})

test('only carts that contain a bouquet may request a photo', async (t) => {
  const api = await start(t, { storePath: await testStore(t), photoReviewEnabled: true })
  const owner = await api.signIn('owner@example.test')
  const place = (products: string[], photoRequested: boolean, idempotencyKey: string) => api.request('/orders', {
    cookie: owner,
    json: { mode: 'manual', delivery: { ...delivery, photoRequested }, idempotencyKey,
      items: products.map((productId) => ({ productId, quantity: 1 })) },
  })
  const marketOnly = await place(['vase'], true, 'market-photos')
  assert.equal(marketOnly.status, 409)
  assert.equal((await marketOnly.json()).error, 'Photo review is unavailable')
  assert.deepEqual((await (await api.request('/orders', { cookie: owner })).json()).orders, [])
  assert.equal((await place(['vase'], false, 'market-photos')).status, 201)
  const mixed = await place(['vase', 'hors-piste'], true, 'market-and-bouquet')
  assert.equal(mixed.status, 201)
  assert.equal((await mixed.json()).order.photoReview?.status, 'awaiting_photo')
})

test('only call opt-in stores a normalized phone and invalid opted-in phones are rejected', async (t) => {
  const storePath = await testStore(t)
  const notifications: string[] = []
  const api = await start(t, {
    storePath, telegram: { chatId: 'test', token: 'test' },
    fetch: async (_url, init) => {
      notifications.push(String(init?.body))
      return Response.json({ ok: true, result: { chat: { id: 'test' }, message_id: 1 } })
    },
  })
  const owner = await api.signIn('owner@example.test')
  const admin = await api.signIn()
  const other = await api.signIn('other@example.test')
  const withoutCall = await (await api.order(owner, 'call-opted-out', { callBeforeArrival: false, phone: '+447700900123' })).json()
  assert.equal(withoutCall.order.delivery.phone, undefined)
  assert.equal(withoutCall.order.delivery.callBeforeArrival, undefined)
  assert.ok(!(await readFile(storePath, 'utf8')).includes('+447700900123'))

  for (const phone of [undefined, '', '+33 06 12 34 56 70', '06000000', '06 12 34 56 70 ext 1', 612345670, '++33612345670']) {
    assert.equal((await api.order(owner, 'call-invalid', { callBeforeArrival: true, phone })).status, 400)
  }
  assert.equal((await api.order(owner, 'call-invalid', { callBeforeArrival: 'true', phone: '0612345670' })).status, 400)
  const initial = await api.order(owner, 'call-opted-in', { callBeforeArrival: true, phone: '06 12 34 56 70' })
  assert.equal(initial.status, 201)
  const { order } = await initial.json()
  assert.equal(order.delivery.callBeforeArrival, true)
  assert.equal(order.delivery.phone, '+33612345670')
  assert.equal((await api.order(owner, 'call-opted-in', { callBeforeArrival: true, phone: '0033 6 12 34 56 70' })).status, 200)
  assert.equal((await api.request(`/orders/${order.id}`, { cookie: other })).status, 404)
  const crm = await (await api.request('/admin/orders', { cookie: admin })).json()
  assert.equal(crm.orders.find((item) => item.id === order.id)?.delivery.phone, '+33612345670')
  assert.ok(notifications.length > 0)
  assert.ok(notifications.every((item) => !item.includes('612345670') && !item.includes('callBeforeArrival')))
})

test('a confirmed Stripe order still cannot receive a photo until payment is paid', async (t) => {
  const storePath = await testStore(t)
  const options = { storePath, photoReviewEnabled: true }
  const api = await start(t, options)
  const owner = await api.signIn('owner@example.test')
  const admin = await api.signIn()
  const { order: { id } } = await (await api.order(owner, 'photo-unpaid', { photoRequested: true })).json()
  const store = createShopStore(storePath)
  await store.change((state) => {
    Object.assign(state.orders[0], { mode: 'stripe', status: 'confirmed', paymentStatus: 'pending' })
  })
  const unpaid = await start(t, options)
  assert.equal((await unpaid.upload(admin, id)).status, 409)
  assert.equal((await unpaid.decline(admin, id)).status, 409)
  await store.change((state) => { state.orders[0].paymentStatus = 'paid' })
  const paid = await start(t, options)
  assert.equal((await paid.upload(admin, id)).status, 200)
})

test('the private snapshot has a strict store-wide photo cap and prunes elapsed images', async (t) => {
  const storePath = await testStore(t)
  const api = await start(t, { storePath, photoReviewEnabled: true })
  const owner = await api.signIn('owner@example.test')
  const admin = await api.signIn()
  const ids = await Promise.all(['photo-cap-one', 'photo-cap-two'].map(async (key) =>
    (await (await api.order(owner, key, { photoRequested: true })).json()).order.id as string))
  for (const id of ids) assert.equal((await api.status(admin, id, 'confirmed')).status, 200)
  // Use store-level image objects to exercise the exact aggregate threshold
  // without creating dozens of network uploads.
  const store = createShopStore(storePath)
  const now = Date.now()
  const image = { type: 'image/png' as const, base64: 'a'.repeat(photoStoreLimit) }
  await store.change((state) => setOrderPhoto(state, state.orders[0], image, now))
  const bytes = { type: 'image/png' as const, base64: png.toString('base64') }
  await assert.rejects(store.change((state) => setOrderPhoto(state, state.orders[1], bytes, now)), { status: 507 })
  assert.equal((await store.read()).orders[1].photoReview, undefined)
  await store.change((state) => setOrderPhoto(state, state.orders[1], bytes, now + photoReviewWindow))
  assert.equal((await store.read()).orders[0].photoReview?.image, undefined)
  assert.equal((await store.read()).orders[0].photoReview?.status, 'expired')
})
