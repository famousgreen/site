import { isShopDeliveryWindow, shopProducts } from '../src/shop-catalog.js'
import { photoReviewView } from './shop-photo-review.js'
import { date, fail, integer, normalizedEmail, record, safeId, text } from './shop-security.js'
import type { Customer, Delivery, Ingredient, OrderStatus, ShopCard, ShopOrder, ShopProduct, ShopState, StockItem } from './shop-store.js'

export type CatalogProduct = ShopProduct & { bom: Ingredient[] }
const productBoms: Record<string, Ingredient[]> = {
  'rose-poudre': [{ sku: 'pivoine', quantity: 5 }, { sku: 'feuillage', quantity: 2 }],
  'rose-poudre-genereux': [{ sku: 'pivoine', quantity: 8 }, { sku: 'feuillage', quantity: 3 }],
  'plein-soleil': [{ sku: 'renoncule', quantity: 7 }, { sku: 'feuillage', quantity: 2 }],
  'blanc-matin': [{ sku: 'fleur-ivoire', quantity: 5 }, { sku: 'feuillage', quantity: 2 }],
  'hors-piste': [{ sku: 'anthurium', quantity: 3 }, { sku: 'feuillage', quantity: 4 }],
  minuit: [{ sku: 'orchidee', quantity: 3 }, { sku: 'feuillage', quantity: 4 }],
}

const defaultStock: StockItem[] = [
  { sku: 'pivoine', name: 'Pivoines', quantity: 90 },
  { sku: 'renoncule', name: 'Renoncules', quantity: 140 },
  { sku: 'fleur-ivoire', name: 'Fleurs ivoire', quantity: 100 },
  { sku: 'anthurium', name: 'Anthuriums', quantity: 45 },
  { sku: 'orchidee', name: 'Orchidées', quantity: 45 },
  { sku: 'feuillage', name: 'Feuillages', quantity: 120 },
]

const forProduct = (product: ShopProduct) => ({ sku: product.id, name: product.name, quantity: 20 })

export const seedCatalog = (products?: readonly ShopProduct[], initialStock?: readonly StockItem[]) => {
  const source = products ?? shopProducts
  const catalog = source.map((product) => ({
    ...product,
    active: product.active !== false,
    bom: (products ? undefined : productBoms[product.id]) ?? [{ sku: product.id, quantity: 1 }],
  }))
  const stock = [
    ...(products ? [] : defaultStock),
    ...source.filter((product) => products || !Object.hasOwn(productBoms, product.id)).map(forProduct),
  ]
  return {
    products: catalog,
    stock: new Map([...stock, ...(initialStock ?? [])].map((item) => [item.sku, { ...item }])),
  }
}

const sizeFields = (product?: ShopProduct) => {
  const { familyId, sizeLabel } = product ?? {}
  return {
    ...(familyId === undefined ? {} : { familyId }),
    ...(sizeLabel === undefined ? {} : { sizeLabel }),
  }
}

export const catalogProducts = (state: ShopState, seed: ReturnType<typeof seedCatalog>): CatalogProduct[] => {
  const products = new Map<string, CatalogProduct>(seed.products.map((product) => [product.id, product]))
  for (const product of state.products) {
    // Older product overrides predate size metadata; keep their other fields.
    products.set(product.id, { ...sizeFields(products.get(product.id)), ...product })
  }
  return [...products.values()]
}

export const catalogCards = (state: ShopState, seed: readonly ShopCard[]) =>
  [...new Map([...seed, ...state.cards].map((card) => [card.id, card])).values()]

export const inventory = (state: ShopState, seed: ReturnType<typeof seedCatalog>) =>
  new Map([...seed.stock.values(), ...state.stock].map((item) => [item.sku, item]))

export const avail = (product: CatalogProduct, stock: Map<string, StockItem>) =>
  Math.min(...product.bom.map(({ sku, quantity }) => Math.floor((stock.get(sku)?.quantity ?? 0) / quantity)))

export const availableProduct = (product: CatalogProduct, stock: Map<string, StockItem>, admin = false) => {
  const { bom, ...fields } = product
  const available = avail(product, stock)
  return { ...fields, available, ...(admin ? { bom } : {}) }
}

export const upsert = <T>(records: T[], id: (item: T) => string, value: T) => {
  const position = records.findIndex((item) => id(item) === id(value))
  if (position === -1) records.push(value)
  else records[position] = value
}

export const moveStock = (state: ShopState, seed: ReturnType<typeof seedCatalog>, lines: readonly Ingredient[], direction: -1 | 1) => {
  const stock = inventory(state, seed)
  for (const { sku, quantity } of lines) {
    const item = stock.get(sku)
    if (!item || item.quantity + direction * quantity < 0) return fail(409, 'Not enough stock for this order')
    upsert(state.stock, (entry) => entry.sku, { ...item, quantity: item.quantity + direction * quantity })
  }
}

const webPath = (value: unknown, min: number, field: string) => {
  const received = text(value, min, 700, field)
  if (!received) return received
  if (received.startsWith('/') && !received.startsWith('//') && !received.includes('\\')) return received
  try {
    const parsed = new URL(received)
    if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) return parsed.href
  } catch {
    return fail(400, `Invalid ${field}`)
  }
  return fail(400, `Invalid ${field}`)
}

export const adminProduct = (id: string, input: Record<string, unknown>, previous?: CatalogProduct): CatalogProduct => {
  const fields: Record<string, unknown> = { ...previous, ...input }
  const { category } = fields
  if (category !== 'classic' && category !== 'exotic' && category !== 'market') return fail(400, 'Invalid category')
  if (fields.active !== undefined && typeof fields.active !== 'boolean') return fail(400, 'Invalid active flag')
  const bom = fields.bom === undefined && !previous ? [{ sku: id, quantity: 1 }] : fields.bom
  if (!Array.isArray(bom) || bom.length < 1 || bom.length > 30) return fail(400, 'Invalid bill of materials')
  const ingredients = bom.map((line) => {
    const item = record(line)
    return { sku: safeId(item.sku, 'stock SKU'), quantity: integer(item.quantity, 1, 1000, 'ingredient quantity') }
  })
  if (new Set(ingredients.map(({ sku }) => sku)).size !== ingredients.length) return fail(400, 'Duplicate stock SKU')
  return {
    id,
    name: text(fields.name, 1, 100, 'product name'),
    description: text(fields.description, 0, 1000, 'description', true),
    category,
    price: integer(fields.price, 50, 100_000, 'price in cents'),
    image: webPath(fields.image, 1, 'image URL'),
    label: text(fields.label ?? '', 0, 80, 'label'),
    active: fields.active !== false,
    bom: ingredients,
    ...sizeFields(previous),
  }
}

export const adminCard = (id: string, input: Record<string, unknown>, previous?: ShopCard): ShopCard => {
  const fields: Record<string, unknown> = { ...previous, ...input }
  if (fields.active !== undefined && typeof fields.active !== 'boolean') return fail(400, 'Invalid active flag')
  return {
    id,
    title: text(fields.title, 1, 120, 'card title'),
    description: text(fields.description ?? '', 0, 1000, 'card description', true),
    image: webPath(fields.image ?? '', 0, 'card image URL'),
    label: text(fields.label ?? '', 0, 80, 'card label'),
    href: webPath(fields.href ?? '', 0, 'card link'),
    active: fields.active !== false,
  }
}

export const placeItems = (input: unknown) => {
  if (!Array.isArray(input) || input.length === 0 || input.length > 30) return fail(400, 'Invalid order items')
  const quantities = new Map<string, number>()
  for (const line of input) {
    const item = record(line)
    const id = safeId(item.productId ?? item.id, 'product ID')
    const quantity = (quantities.get(id) ?? 0) + integer(item.quantity, 1, 20, 'quantity')
    if (quantity > 20) return fail(400, 'Too many of one item')
    quantities.set(id, quantity)
  }
  return [...quantities].sort(([a], [b]) => a.localeCompare(b))
}

const deliveryPhone = (value: unknown) => {
  const formatted = text(value, 1, 40, 'delivery phone')
  if (!/^\+?\d[\d .\u00a0\u202f-]*\d$/.test(formatted)) return fail(400, 'Invalid delivery phone')
  const compact = formatted.replace(/[ .\u00a0\u202f-]/g, '')
  const normalized = compact.startsWith('00') ? `+${compact.slice(2)}`
    : /^0[1-9]\d{8}$/.test(compact) ? `+33${compact.slice(1)}` : compact
  const valid = normalized.startsWith('+33')
    ? /^\+33[1-9]\d{8}$/.test(normalized)
    : /^\+[1-9]\d{7,14}$/.test(normalized)
  return valid ? normalized : fail(400, 'Invalid delivery phone')
}

export const deliveryFields = (input: unknown): Delivery => {
  const delivery = record(input)
  const { address, city, date: day, note, email, deliveryWindow, surprise, callBeforeArrival, phone, photoRequested } = delivery
  const recipient = delivery.recipient ?? delivery.name
  const postalCode = delivery.postalCode ?? delivery.postcode
  const postcode = text(postalCode, 5, 5, 'Paris postal code')
  if (!/^(750(?:0[1-9]|1[0-9]|20)|75116)$/.test(postcode)) return fail(400, 'Delivery is only available in Paris')
  if (city !== undefined && text(city, 1, 50, 'delivery city').toLowerCase() !== 'paris') return fail(400, 'Delivery is only available in Paris')
  if (deliveryWindow !== undefined && !isShopDeliveryWindow(deliveryWindow)) return fail(400, 'Invalid delivery window')
  if (surprise !== undefined && typeof surprise !== 'boolean') return fail(400, 'Invalid surprise preference')
  if (callBeforeArrival !== undefined && typeof callBeforeArrival !== 'boolean') return fail(400, 'Invalid call preference')
  if (photoRequested !== undefined && typeof photoRequested !== 'boolean') return fail(400, 'Invalid photo preference')
  // A retry can legitimately happen after the original delivery date; validate
  // that it's not in the past only when first creating the order.
  const deliveryDate = day === undefined || day === '' ? '' : date(day, '0001-01-01')
  if (deliveryWindow && !deliveryDate) return fail(400, 'Invalid delivery date')
  // Keep the fingerprint for existing orders unchanged when no preference is set.
  return {
    recipient: text(recipient, 1, 100, 'recipient'),
    address: text(address, 2, 300, 'delivery address', true),
    postalCode: postcode,
    city: 'Paris',
    date: deliveryDate,
    note: note === undefined ? '' : text(note, 0, 500, 'delivery note', true),
    ...(email === undefined ? {} : { email: normalizedEmail(email) }),
    ...(deliveryWindow === undefined ? {} : { deliveryWindow }),
    ...(surprise === true ? { surprise: true } : {}),
    ...(callBeforeArrival === true ? { callBeforeArrival: true, phone: deliveryPhone(phone) } : {}),
    ...(photoRequested === true ? { photoRequested: true } : {}),
  }
}

export const orderLines = (state: ShopState, seed: ReturnType<typeof seedCatalog>, quantities: [string, number][]) => {
  const products = catalogProducts(state, seed)
  const ingredients = new Map<string, number>()
  let hasBouquet = false
  const items = quantities.map(([productId, quantity]) => {
    const product = products.find((candidate) => candidate.id === productId && candidate.active !== false)
    if (!product) return fail(409, 'An item is no longer available')
    if (product.category === 'classic' || product.category === 'exotic') hasBouquet = true
    for (const ingredient of product.bom) {
      ingredients.set(ingredient.sku, (ingredients.get(ingredient.sku) ?? 0) + ingredient.quantity * quantity)
    }
    return { productId, name: product.name, quantity, unitPrice: product.price }
  })
  return { items, ingredients: [...ingredients].map(([sku, quantity]) => ({ sku, quantity })), hasBouquet }
}

export const customerView = ({ id, name, email, status, createdAt, loyaltyPoints, emailVerifiedAt, password, identities }: Customer) =>
  ({ id, name, email, status, createdAt, loyaltyPoints, emailVerified: Boolean(emailVerifiedAt), hasPassword: Boolean(password),
    providers: identities?.map(({ provider }) => provider) ?? [] })

export const orderView = (order: ShopOrder, photoEnabled = false, now = 0) => {
  const { id, mode, status, paymentStatus, items, subtotal, deliveryFee, total, currency, history, loyaltyPoints, createdAt } = order
  const { phone, callBeforeArrival, photoRequested, ...delivery } = order.delivery
  const photoReview = photoReviewView(order, now, photoEnabled)
  return {
    id, mode, status, paymentStatus, items, subtotal, deliveryFee, total, currency, history, loyaltyPoints, createdAt,
    delivery: {
      ...delivery,
      ...(callBeforeArrival === true && phone ? { callBeforeArrival, phone } : {}),
      ...(photoRequested === true ? { photoRequested } : {}),
    },
    ...(photoReview ? { photoReview } : {}),
  }
}

export const orderTransitions: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'cancelled'],
  preparing: ['out_for_delivery', 'delivered', 'cancelled'],
  out_for_delivery: ['delivered'],
  delivered: [],
  cancelled: [],
}
