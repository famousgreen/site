import { createHmac, timingSafeEqual } from 'node:crypto'
import { fail, parse } from './shop-security.js'
import type { ShopOrder } from './shop-store.js'

export type ShopTelegramConfig = {
  token?: string
  chatId?: string
  webhookSecret?: string
  operatorIds?: readonly string[]
}

export type ShopStripeConfig = { secretKey?: string; webhookSecret?: string }
type Http = typeof fetch

const checkoutUrl = (value: unknown) => {
  if (typeof value !== 'string') return undefined
  try {
    const url = new URL(value)
    if (url.origin === 'https://checkout.stripe.com' && !url.username && !url.password) return url.href
  } catch {
    return undefined
  }
}

export const isStripeSession = (id: unknown): id is string =>
  typeof id === 'string' && /^cs_(test|live)_[A-Za-z0-9]+$/.test(id)

export const prepareStripeCheckout = async (order: ShopOrder, secret: string, fetcher: Http) => {
  if (!order.checkout) return fail(500, 'Checkout was not initialized')
  const { origin, expiresAt } = order.checkout
  const returnUrl = `${origin}/fleurs/?order=${encodeURIComponent(order.id)}&checkout=`
  const form = new URLSearchParams({
    mode: 'payment',
    client_reference_id: order.id,
    'payment_method_types[0]': 'card',
    'metadata[shop_order_id]': order.id,
    success_url: `${returnUrl}success`,
    cancel_url: `${returnUrl}cancelled`,
    expires_at: String(expiresAt),
  })
  const items = [...order.items, ...(order.deliveryFee ? [{ name: 'Livraison', unitPrice: order.deliveryFee, quantity: 1 }] : [])]
  items.forEach((item, index) => {
    const prefix = `line_items[${index}]`
    form.set(`${prefix}[quantity]`, String(item.quantity))
    form.set(`${prefix}[price_data][unit_amount]`, String(item.unitPrice))
    form.set(`${prefix}[price_data][currency]`, order.currency)
    form.set(`${prefix}[price_data][product_data][name]`, item.name)
  })

  try {
    const result = await fetcher('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': `flower-shop-${order.id}`,
      },
      body: form,
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    })
    if (!result.ok) return fail(502, 'Could not start hosted checkout; retry with the same order key')
    const payload = await result.json() as { id?: unknown; url?: unknown; amount_total?: unknown; currency?: unknown }
    const url = checkoutUrl(payload.url)
    if (!url || !isStripeSession(payload.id) || payload.amount_total !== order.total || payload.currency !== order.currency) {
      return fail(502, 'Could not verify hosted checkout details')
    }
    return { sessionId: payload.id, url }
  } catch {
    return fail(502, 'Could not start hosted checkout; retry with the same order key')
  }
}

export const verifiedStripeEvent = (raw: Buffer, signature: string, secret: string, now: number) => {
  const parts = signature.split(',')
  const timestamp = parts.find((value) => /^t=\d{1,15}$/.test(value))?.slice(2)
  if (!timestamp || Math.abs(Math.floor(now / 1000) - Number(timestamp)) > 300) {
    return fail(401, 'Invalid Stripe signature')
  }
  const expected = createHmac('sha256', secret).update(`${timestamp}.`).update(raw).digest()
  const signed = parts.some((value) => /^v1=[a-f0-9]{64}$/i.test(value) &&
    timingSafeEqual(expected, Buffer.from(value.slice(3), 'hex')))
  if (!signed) return fail(401, 'Invalid Stripe signature')
  return parse(raw)
}

export const telegramRequest = async (config: ShopTelegramConfig, fetcher: Http, method: string, body: object) => {
  if (!config.token || !/^[A-Za-z0-9:_-]+$/.test(config.token)) throw new Error('Telegram not configured')
  const response = await fetcher(`https://api.telegram.org/bot${config.token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(4_000),
  })
  if (!response.ok) throw new Error('Telegram request failed')
  const result = await response.json() as { ok?: boolean; result?: unknown }
  if (!result.ok) throw new Error('Telegram request failed')
  return result.result
}

export const orderButtons = {
  inline_keyboard: [[{ text: 'Supprimer le message', callback_data: 'shop-delete-ask' }]],
}
