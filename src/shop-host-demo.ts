import { isShopDeliveryWindow, shopDelivery, shopPlans, shopProducts } from './shop-catalog.js'
import type { ShopDeliveryWindow } from './shop-catalog.js'

export class HostedDemoError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'HostedDemoError'
    this.status = status
  }
}

const storageKey = 'tige-v1-hosted-demo'
const maxOrders = 30
const maxReminders = 40
const maxStoredLength = 65_536
const idPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/
const orderKeyPattern = /^[A-Za-z0-9_-]{8,128}$/
const parisDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
})
const products = new Map(shopProducts.filter(({ active }) => active).map((product) => [
  product.id, { ...product, available: Math.min(20, product.available ?? 20) },
]))
const cards = [
  { id: 'selection', title: 'Fleurs de saison', description: 'Les bouquets du moment, composés à Paris.', image: '/images/fleurs/peonies.webp', href: '#boutique', active: true },
  { id: 'atelier', title: 'Les rendez-vous de Tige', description: 'Retrouvez nos formules florales à votre rythme.', image: '/images/fleurs/ranunculus.webp', href: '#abonnements', active: true },
]

type JsonRecord = Record<string, unknown>
type Line = { productId: string; quantity: number; unitPrice: number }
type Delivery = { date: string; deliveryWindow?: ShopDeliveryWindow }
type Order = { id: string; key: string; createdAt: string; items: Line[]; deliveryFee: number; delivery: Delivery }
type Reminder = { id: string; label: string; date: string; createdAt: string }
type State = { orders: Order[]; reminders: Reminder[] }
type DemoStorage = { getItem(key: string): string | null; setItem(key: string, value: string): void }

const record = (input: unknown): JsonRecord | undefined =>
  input && typeof input === 'object' && !Array.isArray(input) ? input as JsonRecord : undefined
const id = (value: unknown) => typeof value === 'string' && idPattern.test(value) ? value : undefined
const key = (value: unknown) => typeof value === 'string' && orderKeyPattern.test(value) ? value : undefined
const int = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
const newId = () => `demo-${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`

function fail(status: number, message: string): never {
  throw new HostedDemoError(message, status)
}

function sessionView() {
  return {
    customer: { id: 'demo-customer', name: 'Camille Démo', email: 'camille@example.invalid', loyaltyPoints: 0,
      emailVerified: false, hasPassword: false, providers: [] },
    admin: false, oauthProviders: [], reminderEmail: false,
  }
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value
}

function timestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value.length !== 24) return false
  const parsed = new Date(value)
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString() === value
}

function deliveryView(input: JsonRecord): Delivery {
  const date = input.date === undefined ? '' : input.date
  const window = input.deliveryWindow
  if (window !== undefined && !isShopDeliveryWindow(window)) fail(400, 'Invalid delivery window')
  if (date === '') {
    if (window !== undefined) fail(400, 'Invalid delivery date')
    return { date }
  }
  if (!validDate(date)) fail(400, 'Invalid delivery date')
  return { date, ...(window === undefined ? {} : { deliveryWindow: window }) }
}

function reminderLabel(input: unknown) {
  if (typeof input !== 'string') return undefined
  const label = input.trim()
  if (!label || label.length > 120) return undefined
  for (const character of label) {
    const code = character.charCodeAt(0)
    if (code < 32 || code === 127) return undefined
  }
  return label
}

function publicOrder({ id, items, delivery, deliveryFee, createdAt }: Order) {
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
  return {
    id, mode: 'demo', status: 'pending', paymentStatus: 'demo', currency: 'eur', createdAt,
    items: items.map((item) => ({ ...item, name: products.get(item.productId)!.name })),
    delivery: { ...delivery }, subtotal, deliveryFee, total: subtotal + deliveryFee,
    history: [{ status: 'pending', at: createdAt }],
  }
}

const orderResult = (order: Order) => ({ order: publicOrder(order), checkoutUrl: null })
const reminderView = (reminder: Reminder) => ({ ...reminder, title: reminder.label, email: false, emailStatus: 'off' })

function checkoutItems(input: unknown): Line[] {
  if (!Array.isArray(input) || !input.length || input.length > 30) fail(400, 'Invalid order items')
  const quantities = new Map<string, number>()
  for (const raw of input) {
    const line = record(raw)
    const productId = id(line?.productId ?? line?.id)
    const quantity = line?.quantity
    if (!productId) fail(400, 'Invalid product ID')
    if (!int(quantity, 1, 20)) fail(400, 'Invalid quantity')
    const total = quantity + (quantities.get(productId) ?? 0)
    if (total > 20) fail(400, 'Too many of one item')
    quantities.set(productId, total)
  }
  return [...quantities].sort(([a], [b]) => a.localeCompare(b)).map(([productId, quantity]) => {
    const product = products.get(productId) ?? fail(409, 'An item is no longer available')
    if (quantity > product.available) fail(409, 'Not enough stock for this order')
    return { productId, quantity, unitPrice: product.price }
  })
}

function readState(raw: string | null | undefined): State {
  const state: State = { orders: [], reminders: [] }
  if (!raw || raw.length > maxStoredLength) return state
  try {
    const data = record(JSON.parse(raw))
    for (const input of Array.isArray(data?.orders) ? data.orders.slice(-maxOrders) : []) {
      try {
        const order = record(input)
        const orderId = id(order?.id)
        const orderKey = key(order?.key)
        if (!order || !orderId || !orderKey || !timestamp(order.createdAt) || !int(order.deliveryFee, 0, 100_000)
          || !Array.isArray(order.items) || !order.items.length || order.items.length > products.size
          || state.orders.some(({ id, key }) => id === orderId || key === orderKey)) continue
        const items: Line[] = []
        for (const input of order.items) {
          const item = record(input)
          const productId = id(item?.productId)
          if (!item || !productId || !products.has(productId) || !int(item.quantity, 1, 20)
            || !int(item.unitPrice, 1, 100_000) || items.some((line) => line.productId === productId)) break
          items.push({ productId, quantity: item.quantity, unitPrice: item.unitPrice })
        }
        if (items.length !== order.items.length) continue
        const delivery = deliveryView(record(order.delivery) ?? fail(400, 'Invalid delivery'))
        state.orders.push({ id: orderId, key: orderKey, createdAt: order.createdAt, items, deliveryFee: order.deliveryFee, delivery })
      } catch { /* An invalid order doesn't erase the rest of the tab history. */ }
    }
    for (const input of Array.isArray(data?.reminders) ? data.reminders.slice(-maxReminders) : []) {
      const reminder = record(input)
      const reminderId = id(reminder?.id)
      const label = reminderLabel(reminder?.label)
      if (!reminder || !reminderId || !label || !validDate(reminder.date) || !timestamp(reminder.createdAt)
        || state.reminders.some(({ id }) => id === reminderId)) continue
      state.reminders.push({ id: reminderId, label, date: reminder.date, createdAt: reminder.createdAt })
    }
  } catch { /* Invalid storage is an empty demo. */ }
  return state
}

function sameOrder(previous: Order, items: Line[], delivery: Delivery) {
  return previous.delivery.date === delivery.date && previous.delivery.deliveryWindow === delivery.deliveryWindow
    && items.length === previous.items.length && items.every((item) => previous.items.some((old) =>
      old.productId === item.productId && old.quantity === item.quantity))
}

export function createHostedShopRequest({
  storage = () => (globalThis as { window?: { sessionStorage: DemoStorage } }).window?.sessionStorage,
  now = () => new Date(),
}: { storage?: () => DemoStorage | undefined; now?: () => Date } = {}) {
  let state: State | undefined
  function getState() {
    if (!state) {
      try { state = readState(storage()?.getItem(storageKey)) }
      catch { state = { orders: [], reminders: [] } }
    }
    return state
  }
  function save() {
    try { storage()?.setItem(storageKey, JSON.stringify(state)) }
    catch { /* The same tab can still use its in-memory state. */ }
  }

  return async function hostedShopRequest(path: string, method: string, body?: object): Promise<unknown> {
    if (method === 'GET') {
      if (path === '/catalog') return {
        products: Array.from(products.values(), (product) => ({ ...product })),
        cards: cards.map((card) => ({ ...card })), plans: shopPlans.map((plan) => ({ ...plan })),
        modes: ['demo'], checkoutMode: 'demo', deliveryFee: shopDelivery, currency: 'eur',
        photoReviewEnabled: false, photoReviewModes: [], maxPhotoBytes: 0,
      }
      if (path === '/session') return sessionView()
      if (path === '/account') {
        const { orders, reminders } = getState()
        const session = sessionView()
        return {
          ...session, user: { ...session.customer, points: 0 }, points: 0,
          orders: orders.slice().reverse().map(publicOrder).map((order) => ({
            ...order, lines: order.items.map(({ productId, name, quantity }) => ({ id: productId, name, quantity })),
          })),
          reminders: reminders.map(reminderView),
        }
      }
      if (path === '/reminders') return { reminders: getState().reminders.map(reminderView) }
      if (path === '/orders') return { orders: getState().orders.slice().reverse().map(publicOrder) }
      const orderId = /^\/orders\/([a-z0-9][a-z0-9_-]{0,63})$/.exec(path)?.[1]
      if (orderId) return orderResult(getState().orders.find(({ id }) => id === orderId) ?? fail(404, 'Order not found'))
    }

    if (method === 'POST') {
      if (path === '/logout') return { ok: true }
      if (path === '/orders') {
        const input = record(body) ?? fail(400, 'Expected a JSON object')
        if (input.mode === 'manual' || input.mode === 'stripe') fail(503, 'This checkout mode is unavailable')
        if (input.mode !== 'demo') fail(400, 'Choose a checkout mode')
        const orderKey = key(input.idempotencyKey ?? input.requestId) ?? fail(400, 'Invalid order key')
        const fields = record(input.delivery ?? input) ?? fail(400, 'Invalid delivery')
        if (fields.photoRequested === true) fail(409, 'Photo review is unavailable')
        // Only the demo selection is retained and compared on retries, never recipient or card fields.
        const delivery = deliveryView(fields)
        const items = checkoutItems(input.items)
        const { orders } = getState()
        const previous = orders.find(({ key }) => key === orderKey)
        if (previous) {
          if (!sameOrder(previous, items, delivery)) fail(409, 'This order key is already in use')
          return orderResult(previous)
        }
        const time = now()
        if (delivery.date && delivery.date < parisDate.format(time)) fail(400, 'Invalid delivery date')
        if (orders.length >= maxOrders) fail(409, 'Demo order limit reached')
        const order: Order = { id: newId(), key: orderKey, createdAt: time.toISOString(), items, deliveryFee: shopDelivery, delivery }
        orders.push(order)
        save()
        return orderResult(order)
      }
      if (path === '/reminders') {
        const input = record(body) ?? fail(400, 'Expected a JSON object')
        const label = reminderLabel(input.label ?? input.title) ?? fail(400, 'Invalid reminder label')
        const { date } = input
        const time = now()
        if (!validDate(date) || date < parisDate.format(time)) fail(400, 'Invalid reminder date')
        const { reminders } = getState()
        const previous = reminders.find((entry) => entry.label === label && entry.date === date)
        if (previous) return { reminder: reminderView(previous) }
        if (reminders.length >= maxReminders) fail(409, 'Demo reminder limit reached')
        const reminder = { id: newId(), label, date, createdAt: time.toISOString() }
        reminders.push(reminder)
        save()
        return { reminder: reminderView(reminder) }
      }
      if (path === '/subscriptions') {
        const input = record(body) ?? fail(400, 'Expected a JSON object')
        const plan = shopPlans.find(({ id }) => id === (input.planId ?? input.plan)) ?? fail(400, 'Invalid subscription plan')
        return { ok: true, subscription: { planId: plan.id, status: 'requested' } }
      }
    }

    if (method === 'DELETE') {
      const reminderId = /^\/reminders\/([a-z0-9][a-z0-9_-]{0,63})$/.exec(path)?.[1]
      if (reminderId) {
        const { reminders } = getState()
        const index = reminders.findIndex(({ id }) => id === reminderId)
        if (index !== -1) {
          reminders.splice(index, 1)
          save()
        }
        return { ok: true }
      }
    }
    return fail(404, 'Shop route not found')
  }
}

export const hostedShopRequest = createHostedShopRequest()
