import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import type { ShopDeliveryWindow, ShopProduct as ShopCatalogProduct } from '../src/shop-catalog.js'
import type { ReminderEmailJob } from './shop-reminder-jobs.js'

export type ShopProduct = Omit<ShopCatalogProduct, 'active' | 'available'> & { active?: boolean }

export type StockItem = { sku: string; name: string; quantity: number }
export type Ingredient = { sku: string; quantity: number }
export type ShopCard = {
  id: string
  title: string
  description: string
  image: string
  label?: string
  href?: string
  active?: boolean
}

export type CustomerStatus = 'active' | 'vip' | 'blocked'
export type CheckoutMode = 'demo' | 'manual' | 'stripe'
export type OrderStatus = 'pending' | 'confirmed' | 'preparing' | 'out_for_delivery' | 'delivered' | 'cancelled'
export type PaymentStatus = 'demo' | 'manual' | 'pending' | 'paid' | 'expired' | 'failed'
export type Delivery = {
  recipient: string
  address: string
  postalCode: string
  city: string
  date?: string
  note?: string
  email?: string
  deliveryWindow?: ShopDeliveryWindow
  surprise?: true
  callBeforeArrival?: true
  phone?: string
  photoRequested?: true
}
type Session = { digest: string; customerId?: string; adminVersion?: string; expiresAt: number }

export type Customer = {
  id: string
  name: string
  email: string
  password?: string
  emailVerifiedAt?: string
  emailVerification?: { digest: string; expiresAt: number; requestedAt: number }
  identities?: { provider: 'google' | 'apple'; subject: string }[]
  createdAt: string
  status: CustomerStatus
  loyaltyPoints: number
}

export type ShopOrder = {
  id: string
  customerId: string
  idempotencyKey: string
  fingerprint: string
  mode: CheckoutMode
  status: OrderStatus
  paymentStatus: PaymentStatus
  currency: string
  items: { productId: string; name: string; quantity: number; unitPrice: number }[]
  subtotal: number
  deliveryFee: number
  total: number
  delivery: Delivery
  history: { status: OrderStatus; at: string }[]
  createdAt: string
  ingredients: Ingredient[]
  loyaltyPoints: number
  checkout?: { origin: string; expiresAt: number; sessionId?: string; url?: string }
  photoReviewDeclined?: true
  photoReview?: OrderPhotoReview
  notification: {
    status: 'disabled' | 'pending' | 'sent' | 'failed' | 'deleted'
    chatId?: string
    messageId?: number
    confirmation?: { token: string; operatorId: string; expiresAt: number }
  }
}

export type OrderPhotoReview = {
  status: 'pending' | 'changes_requested' | 'approved' | 'expired'
  version: string
  revision: 1 | 2
  expiresAt: number
  // Private, bounded and written atomically with the review version.
  image?: { type: 'image/jpeg' | 'image/png'; base64: string }
}

export type Reminder = { id: string; customerId: string; date: string; label: string; email: boolean; createdAt: string; emailJob?: ReminderEmailJob }
export type Subscription = {
  id: string
  customerId: string
  planId: string
  note: string
  email: string
  createdAt: string
  status: 'requested'
}

export type ShopState = {
  version: 1
  customers: Customer[]
  sessions: Session[]
  products: (ShopProduct & { bom: Ingredient[] })[]
  cards: ShopCard[]
  stock: StockItem[]
  orders: ShopOrder[]
  reminders: Reminder[]
  subscriptions: Subscription[]
}

const initialState = (): ShopState => ({
  version: 1, customers: [], sessions: [], products: [], cards: [], stock: [], orders: [],
  reminders: [], subscriptions: [],
})

const load = async (path: string): Promise<ShopState> => {
  let raw: string
  try {
    raw = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return initialState()
    throw error
  }
  const state = JSON.parse(raw) as ShopState
  if (!state || state.version !== 1 || Object.keys(initialState()).some(
    (key) => key !== 'version' && !Array.isArray(state[key as keyof ShopState]),
  )) throw new Error('Unsupported or invalid shop store')
  return state
}

// One handler owns this file. Serialize read-modify-write, then replace the file
// atomically so a crash cannot leave a partially written snapshot.
export const createShopStore = (file: string) => {
  const path = resolve(file)
  let queue = Promise.resolve()
  let state: ShopState | undefined
  let loading: Promise<ShopState> | undefined
  const getState = async () => state ?? (loading ??= load(path)
    .then((loaded) => state = loaded)
    .finally(() => { loading = undefined }))

  const write = async (next: ShopState) => {
    const directory = dirname(path)
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const temporary = `${path}.${randomUUID()}.tmp`
    try {
      const handle = await open(temporary, 'wx', 0o600)
      try {
        await handle.writeFile(JSON.stringify(next))
        await handle.sync()
      } finally {
        await handle.close()
      }
      await rename(temporary, path)
      // Re-read on the next operation if syncing the renamed entry fails.
      state = undefined
      const folder = await open(directory, 'r')
      try {
        await folder.sync()
      } finally {
        await folder.close()
      }
      state = next
    } finally {
      await unlink(temporary).catch(() => undefined)
    }
  }

  return {
    async read() {
      await queue
      return getState()
    },
    change<T>(update: (draft: ShopState) => T): Promise<T> {
      const result = queue.then(async () => {
        const draft = structuredClone(await getState())
        const value = update(draft)
        await write(draft)
        return value
      })
      queue = result.then(() => undefined, () => undefined)
      return result
    },
  }
}
