import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { shopDelivery, shopPlans } from '../src/shop-catalog.js'
import {
  adminCard, adminProduct, availableProduct, catalogCards, catalogProducts, customerView, deliveryFields,
  inventory, moveStock, orderLines, orderTransitions, orderView, placeItems, seedCatalog, upsert,
} from './shop-domain.js'
import {
  ShopError, cookie, createRateLimit, customerPassword, date, digest, equal, fail, header, integer, jsonBody,
  makePassword, mutationOrigin, normalizedEmail, originFrom, parse, readBody, record, safeId, send, sessionCookie,
  text, token, verifyPassword,
} from './shop-security.js'
import { isStripeSession, orderButtons, prepareStripeCheckout, telegramRequest, verifiedStripeEvent } from './shop-services.js'
import type { ShopStripeConfig, ShopTelegramConfig } from './shop-services.js'
import { createResendTransport } from './shop-mail.js'
import type { MailTransport } from './shop-mail.js'
import { createReminderEmailRunner, setReminderEmailPreference } from './shop-reminder-jobs.js'
import { loadShopOAuth } from './shop-oauth.js'
import type { ShopOAuthProviderMap } from './shop-oauth.js'
import {
  callbackValue, createOAuthAttempts, federatedCustomer, isOAuthName, oauthCallbackParams, oauthPurpose,
} from './shop-oauth-flow.js'
import { maxPhotoBytes, photoUploadType, readPhotoUpload } from './shop-photo-image.js'
import {
  allowPhotoUpload, decideOrderPhoto, declineOrderPhoto, finishOrderPhoto, hasActivePhotoReview, photoImage, photoVersionPattern, setOrderPhoto,
} from './shop-photo-review.js'
import { createShopStore } from './shop-store.js'
import type { CheckoutMode, Customer, OrderStatus, Reminder, ShopCard, ShopOrder, ShopProduct, ShopState, StockItem } from './shop-store.js'

export type ShopHandlerOptions = {
  storePath?: string
  publicOrigin?: string
  secureCookies?: boolean
  adminCredential?: string
  checkoutModes?: readonly CheckoutMode[]
  products?: readonly ShopProduct[]
  cards?: readonly ShopCard[]
  initialStock?: readonly StockItem[]
  stripe?: ShopStripeConfig
  telegram?: ShopTelegramConfig
  mail?: MailTransport
  oauth?: ShopOAuthProviderMap
  runReminderJobs?: boolean
  photoReviewEnabled?: boolean
  demoPhotoReviewEnabled?: boolean
  env?: NodeJS.ProcessEnv
  now?: () => number
  fetch?: typeof fetch
}

const modes = ['demo', 'manual', 'stripe'] as const
const currency = 'eur'
const day = 86_400_000
const isMode = (mode: unknown): mode is CheckoutMode => modes.some((entry) => entry === mode)
const routePrefix = '/api/shop'
const todayInParis = (now: number) => {
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now)
  return ['year', 'month', 'day'].map((type) => parts.find((part) => part.type === type)?.value).join('-')
}

const seededCards: ShopCard[] = [
  { id: 'selection', title: 'Fleurs de saison', description: 'Les bouquets du moment, composés à Paris.', image: '/images/fleurs/peonies.webp', href: '/fleurs/#boutique', active: true },
  { id: 'atelier', title: 'Les rendez-vous de Tige', description: 'Retrouvez nos formules florales à votre rythme.', image: '/images/fleurs/ranunculus.webp', href: '/fleurs/#abonnements', active: true },
]

const analytics = (state: ShopState) => {
  const counts = { demo: 0, manual: 0, stripe: 0 }
  for (const order of state.orders) counts[order.mode]++
  return {
    orderCount: state.orders.length,
    customerCount: state.customers.length,
    ordersByMode: counts,
    stripePaidTotal: state.orders.filter((order) => order.paymentStatus === 'paid').reduce((n, order) => n + order.total, 0),
    manualOrderTotal: state.orders.filter((order) => order.mode === 'manual' && order.status !== 'cancelled')
      .reduce((n, order) => n + order.total, 0),
    openOrders: state.orders.filter((order) => !['cancelled', 'delivered'].includes(order.status)).length,
    subscriptionCount: state.subscriptions.length,
    reminderCount: state.reminders.length,
    currency,
  }
}

export const createShopHandler = (options: ShopHandlerOptions = {}) => {
  const env = options.env ?? process.env
  const store = createShopStore(options.storePath ?? env.SHOP_STORE_PATH ?? '.shop-data.local/shop.json')
  const now = options.now ?? Date.now
  const fetcher = options.fetch ?? globalThis.fetch
  const local = env.NODE_ENV !== 'production'
  const publicOriginValue = options.publicOrigin ?? env.SHOP_PUBLIC_ORIGIN ?? env.APP_PUBLIC_URL
  const publicOrigin = publicOriginValue ? originFrom(publicOriginValue) : undefined
  const secure = options.secureCookies ?? (!local || publicOrigin?.startsWith('https:') === true)
  const mail = options.mail ?? (env.SHOP_RESEND_API_KEY?.trim() && env.SHOP_MAIL_FROM?.trim()
    ? createResendTransport({ apiKey: env.SHOP_RESEND_API_KEY.trim(), from: env.SHOP_MAIL_FROM.trim(), fetcher, now }) : undefined)
  const providers = options.oauth ?? loadShopOAuth({ env, publicOrigin: options.publicOrigin ?? env.SHOP_PUBLIC_ORIGIN, fetch: fetcher, now })
  const attempts = createOAuthAttempts(now, secure)
  const authOptions = {
    oauthProviders: Object.keys(providers),
    reminderEmail: Boolean(mail),
  }
  const runner = mail ? createReminderEmailRunner({ store, transport: mail, now }) : undefined
  if (runner && options.runReminderJobs) {
    const tick = () => void runner.runDue().catch(() => { console.warn('Tige reminder worker could not complete its scan') })
    setInterval(tick, 30_000).unref()
    tick()
  }
  const stripe = options.stripe ?? {
    secretKey: env.SHOP_STRIPE_SECRET_KEY,
    webhookSecret: env.SHOP_STRIPE_WEBHOOK_SECRET,
  }
  const telegram = options.telegram ?? {
    token: env.SHOP_TELEGRAM_BOT_TOKEN,
    chatId: env.SHOP_TELEGRAM_CHAT_ID,
    webhookSecret: env.SHOP_TELEGRAM_WEBHOOK_SECRET,
    operatorIds: env.SHOP_TELEGRAM_OPERATOR_IDS?.split(',').map((id) => id.trim()).filter(Boolean),
  }
  const adminCredential = options.adminCredential ?? env.SHOP_ADMIN_CREDENTIAL
  const adminVersion = adminCredential && adminCredential.length >= 32 ? digest(`shop-admin-v1:${adminCredential}`) : undefined
  const telegramEnabled = Boolean(telegram.token && telegram.chatId)
  const telegramCallbacksEnabled = telegramEnabled && (telegram.webhookSecret?.length ?? 0) >= 24
    && Boolean(telegram.operatorIds?.length)
  const allowedModes = [...new Set((options.checkoutModes ?? env.SHOP_CHECKOUT_MODES?.split(',').map((entry) => entry.trim())
    ?? [...(local ? ['demo'] : []), ...(stripe.secretKey && stripe.webhookSecret ? ['stripe'] : [])]).filter(isMode))]
    .filter((mode) => mode !== 'stripe' || Boolean(stripe.secretKey && stripe.webhookSecret && (local || publicOrigin?.startsWith('https:'))))
  const checkoutMode = (['stripe', 'manual', 'demo'] as const).find((mode) => allowedModes.includes(mode)) ?? 'disabled'
  const photoReviewEnabled = options.photoReviewEnabled ?? env.SHOP_PHOTO_REVIEW_ENABLED === '1'
  // The isolated demo deliberately runs a production build on its dedicated loopback address.
  const isolatedPhotoDemo = options.demoPhotoReviewEnabled === true && options.secureCookies === false
    && Boolean(options.storePath) && /^http:\/\/127\.0\.0\.2:\d+$/.test(options.publicOrigin ?? '')
    && allowedModes.length === 1 && allowedModes[0] === 'demo'
  const demoPhotoReviewEnabled = (local || isolatedPhotoDemo)
    && (options.demoPhotoReviewEnabled ?? env.SHOP_DEMO_PHOTO_REVIEW_ENABLED === '1')
  const photoEnabledFor = (mode: CheckoutMode) =>
    Boolean(adminVersion && photoReviewEnabled && (mode !== 'demo' || demoPhotoReviewEnabled))
  const photoReviewModes = allowedModes.filter(photoEnabledFor)
  const viewOrder = (order: ShopOrder) => orderView(order, photoEnabledFor(order.mode), now())
  const catalogSeed = seedCatalog(options.products, options.initialStock)
  const cardSeed = options.cards ?? seededCards
  const rate = createRateLimit(now)
  let authFlights = 0
  let photoUploadInProgress = false
  const checkoutFlights = new Map<string, Promise<ShopOrder>>()
  const telegramDeleteFlights = new Set<string>()
  const isoNow = () => new Date(now()).toISOString()
  const reminderView = ({ id, label, date, createdAt, email, emailJob, customerId }: Reminder, customer?: Customer) => ({
    id, label, title: label, date, createdAt, email, customerId,
    emailStatus: !email ? 'off' : emailJob?.status === 'sent' ? 'sent'
      : emailJob?.status === 'failed' || emailJob?.status === 'cancelled' || emailJob?.status === 'expired' ? 'failed'
        : !customer?.emailVerifiedAt ? 'waiting' : !mail ? 'unavailable' : 'scheduled',
  })

  const session = (state: ShopState, req: IncomingMessage) => {
    const customerToken = cookie(req, 'shop_customer')
    const adminToken = cookie(req, 'shop_admin')
    const customerSession = customerToken && state.sessions.find((item) => item.digest === customerToken
      && item.expiresAt > now() && item.customerId)
    const customer = customerSession
      ? state.customers.find((item) => item.id === customerSession.customerId && item.status !== 'blocked')
      : undefined
    const admin = Boolean(adminVersion && adminToken && state.sessions.some((item) => item.digest === adminToken
      && item.expiresAt > now() && !item.customerId && item.adminVersion === adminVersion))
    return { customer, admin }
  }

  const sessionView = (customer?: Customer, admin = false) => ({ customer: customer ? customerView(customer) : null, admin, ...authOptions })
  const requireCustomer = (state: ShopState, req: IncomingMessage) => session(state, req).customer ?? fail(401, 'Please sign in')
  const requireAdmin = (state: ShopState, req: IncomingMessage) => {
    if (!session(state, req).admin) return fail(401, 'Admin sign-in required')
  }
  const newSession = (state: ShopState, previous: string | undefined, customerId?: string) => {
    const secret = token()
    const lifetime = customerId ? 30 * day : 8 * 60 * 60_000
    state.sessions = state.sessions.filter((item) => item.expiresAt > now() && item.digest !== previous)
    state.sessions.push({ digest: digest(secret), expiresAt: now() + lifetime, customerId,
      ...(customerId ? {} : { adminVersion }) })
    return sessionCookie(customerId ? 'shop_customer' : 'shop_admin', secret, lifetime / 1000, secure)
  }
  const authWork = async <T>(work: () => Promise<T>) => {
    if (authFlights >= 2) return fail(429, 'Too many authentication attempts')
    authFlights++
    try { return await work() } finally { authFlights-- }
  }

  const oauthCallback = async (req: IncomingMessage, res: ServerResponse, provider: 'google' | 'apple') => {
    let result = 'erreur'
    try {
      const adapter = providers[provider]
      if (!adapter) return fail(503, 'Sign-in provider is not configured')
      const params = await oauthCallbackParams(req, provider)
      const attempt = attempts.consume(req, res, provider, callbackValue(params, 'state', 80))
      if (params.has('error')) {
        result = 'annule'
      } else {
        const identity = await adapter.exchange({
          code: callbackValue(params, 'code', 4096), nonce: attempt.nonce, codeVerifier: attempt.codeVerifier,
          user: params.getAll('user').length === 1 ? params.get('user') ?? undefined : undefined,
        })
        if (identity.provider !== provider) return fail(401, 'Invalid sign-in callback')
        const cookieValue = await store.change((state) => {
          const customer = federatedCustomer(state, provider, identity, now(), attempt.link)
          return newSession(state, attempt.link?.sessionDigest ?? cookie(req, 'shop_customer'), customer.id)
        })
        const clear = res.getHeader('Set-Cookie')
        res.setHeader('Set-Cookie', typeof clear === 'string' ? [clear, cookieValue] : cookieValue)
        result = attempt.link ? 'lie' : attempt.purpose === 'checkout' ? 'commande' : attempt.purpose === 'subscription' ? 'abonnement' : 'connexion'
      }
    } catch (error) {
      if (error instanceof ShopError && error.status === 409) result = 'associer'
    } finally {
      res.writeHead(303, {
        'Location': `/fleurs?compte=${result}`,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      })
      res.end()
    }
  }

  const requestEmailVerification = async (req: IncomingMessage) => {
    if (!mail) return fail(503, 'Reminder email is not configured')
    const account = requireCustomer(await store.read(), req)
    if (account.emailVerifiedAt) return
    rate(`verification-send:${account.id}`, 4, 60 * 60_000)
    const code = token()
    const stamp = now()
    const challenge = await store.change((state) => {
      const current = requireCustomer(state, req)
      if (current.emailVerifiedAt) return
      if (current.emailVerification && current.emailVerification.requestedAt + 60_000 > stamp) {
        return fail(429, 'Verification code was recently sent')
      }
      current.emailVerification = { digest: digest(code), requestedAt: stamp, expiresAt: stamp + 30 * 60_000 }
      return { email: current.email, id: current.id }
    })
    if (!challenge) return
    try {
      await mail.send({
        to: challenge.email,
        subject: 'Tige — Confirmez votre adresse e-mail',
        text: `Pour recevoir les rappels de Tige, collez ce code dans votre compte boutique :\n\n${code}\n\nCe code est valable 30 minutes. Ne le communiquez à personne. Si vous n’avez pas demandé ce code, ignorez ce message.`,
        idempotencyKey: `tige-verify-${challenge.id}-${digest(code)}`,
      })
    } catch {
      return fail(502, 'Verification email could not be sent')
    }
  }

  const confirmEmailVerification = async (req: IncomingMessage) => {
    const { code } = await jsonBody(req)
    const account = requireCustomer(await store.read(), req)
    rate(`verification-confirm:${account.id}`, 8, 30 * 60_000)
    if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(code.trim())) return fail(400, 'Invalid or expired verification code')
    await store.change((state) => {
      const current = requireCustomer(state, req)
      if (!current.emailVerification || current.emailVerification.expiresAt <= now()
        || !equal(digest(code.trim()), current.emailVerification.digest)) return fail(400, 'Invalid or expired verification code')
      current.emailVerifiedAt ??= isoNow()
      delete current.emailVerification
    })
  }

  const submitNotification = async (order: ShopOrder) => {
    if (!telegram.chatId || order.notification.status !== 'pending') return
    let result: unknown
    try {
      result = await telegramRequest(telegram, fetcher, 'sendMessage', {
        chat_id: telegram.chatId,
        text: `Fleurs · Commande ${order.id}\nMode : ${order.mode}\nTotal : ${(order.total / 100).toFixed(2)} EUR`,
        ...(telegramCallbacksEnabled ? { reply_markup: orderButtons } : {}),
      })
    } catch { result = undefined }
    const message = result as { message_id?: number; chat?: { id?: number | string } } | undefined
    const messageId = message?.message_id
    const chatId = String(message?.chat?.id ?? '')
    await store.change((state) => {
      const current = state.orders.find((candidate) => candidate.id === order.id)
      if (current?.notification.status !== 'pending') return
      current.notification = messageId && chatId === telegram.chatId
        ? { status: 'sent', messageId, chatId }
        : { status: 'failed' }
    })
  }

  const stripeCheckout = (order: ShopOrder) => {
    if (order.checkout?.sessionId || order.paymentStatus !== 'pending') return Promise.resolve(order)
    const current = checkoutFlights.get(order.id)
    if (current) return current
    const flight = (async () => {
      if (!stripe.secretKey || !stripe.webhookSecret) return fail(503, 'Hosted checkout is unavailable')
      // Do not create a new provider session after Stripe's idempotency window.
      if (!order.checkout || order.checkout.expiresAt * 1000 <= now()) return fail(409, 'Checkout has expired')
      const created = await prepareStripeCheckout(order, stripe.secretKey, fetcher)
      return store.change((state) => {
        const latest = state.orders.find((candidate) => candidate.id === order.id)
        if (!latest?.checkout) return fail(409, 'Checkout is unavailable')
        if (latest.checkout.sessionId && latest.checkout.sessionId !== created.sessionId) {
          return fail(409, 'Conflicting hosted checkout')
        }
        Object.assign(latest.checkout, created)
        return latest
      })
    })().finally(() => checkoutFlights.delete(order.id))
    checkoutFlights.set(order.id, flight)
    return flight
  }

  const placeOrder = async (req: IncomingMessage, origin: string, input: Record<string, unknown>) => {
    const mode = isMode(input.mode) ? input.mode : fail(400, 'Choose a checkout mode')
    const quantities = placeItems(input.items)
    const delivery = deliveryFields(input.delivery ?? {
      recipient: input.recipient ?? input.name, address: input.address, postalCode: input.postalCode ?? input.postcode,
      city: input.city, date: input.date, note: input.note, email: input.email,
      deliveryWindow: input.deliveryWindow, surprise: input.surprise, callBeforeArrival: input.callBeforeArrival,
      phone: input.phone, photoRequested: input.photoRequested,
    })
    const { photoRequested } = delivery
    const headerKey = header(req, 'idempotency-key')
    const suppliedKey = input.idempotencyKey ?? input.requestId
    if (headerKey && suppliedKey !== undefined && suppliedKey !== headerKey) return fail(400, 'Conflicting order keys')
    const key = text(suppliedKey ?? headerKey, 8, 128, 'order key')
    if (!/^[A-Za-z0-9_-]+$/.test(key)) return fail(400, 'Invalid order key')
    const fingerprint = digest(JSON.stringify({ mode, quantities, delivery }))
    const placement = await store.change((state) => {
      const customer = requireCustomer(state, req)
      const duplicate = state.orders.find((item) => item.customerId === customer.id && item.idempotencyKey === key)
      if (duplicate) {
        if (duplicate.fingerprint !== fingerprint) return fail(409, 'This order key is already in use')
        return { order: duplicate, created: false }
      }
      if (photoRequested && (!photoEnabledFor(mode) || !allowedModes.includes(mode))) {
        return fail(409, 'Photo review is unavailable')
      }
      if (!allowedModes.includes(mode)) return fail(503, 'This checkout mode is unavailable')
      if (mode === 'stripe' && state.orders.some((item) => item.customerId === customer.id && item.mode === 'stripe'
        && item.paymentStatus === 'pending' && item.fingerprint === fingerprint)) {
        return fail(409, 'You already have a pending checkout for these items')
      }
      if (delivery.date && delivery.date < todayInParis(now())) return fail(400, 'Invalid delivery date')
      const { items, ingredients, hasBouquet } = orderLines(state, catalogSeed, quantities)
      if (photoRequested && !hasBouquet) return fail(409, 'Photo review is unavailable')
      moveStock(state, catalogSeed, ingredients, -1)
      const subtotal = items.reduce((total, item) => total + item.unitPrice * item.quantity, 0)
      const createdAt = isoNow()
      const order: ShopOrder = {
        id: randomUUID(), customerId: customer.id, idempotencyKey: key, fingerprint, mode,
        status: 'pending', paymentStatus: mode === 'stripe' ? 'pending' : mode,
        items, currency, subtotal, deliveryFee: shopDelivery, total: subtotal + shopDelivery, delivery, ingredients,
        history: [{ status: 'pending', at: createdAt }], createdAt, loyaltyPoints: 0,
        notification: { status: telegramEnabled ? 'pending' : 'disabled' },
        ...(mode === 'stripe' ? { checkout: { origin: publicOrigin ?? origin, expiresAt: Math.floor(now() / 1000) + 3600 } } : {}),
      }
      state.orders.push(order)
      return { order, created: true }
    })
    let { order } = placement
    if (mode === 'stripe') order = await stripeCheckout(order)
    else if (placement.created) await submitNotification(order)
    return {
      status: placement.created ? 201 : 200,
      body: { order: viewOrder(order), checkoutUrl: order.paymentStatus === 'pending'
        ? order.checkout?.url ?? null : null },
    }
  }

  const stripeWebhook = async (req: IncomingMessage) => {
    if (!stripe.webhookSecret) return fail(503, 'Stripe webhooks are unavailable')
    const event = verifiedStripeEvent(await readBody(req, 256 * 1024), header(req, 'stripe-signature'), stripe.webhookSecret, now())
    const paid = event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded'
    const expired = event.type === 'checkout.session.expired'
    const failed = event.type === 'checkout.session.async_payment_failed'
    if (!paid && !expired && !failed) return
    const payload = record(record(event.data).object)
    const metadata = payload.metadata
    if (!metadata || !record(metadata).shop_order_id) return // an unrelated Checkout session
    const orderId = safeId(record(metadata).shop_order_id)
    if (paid && payload.payment_status !== 'paid') return
    if (!isStripeSession(payload.id) || payload.mode !== 'payment'
      || payload.client_reference_id !== orderId || (paid && payload.status !== 'complete')
      || (expired && payload.status !== 'expired') || (!paid && payload.payment_status !== 'unpaid')) {
      return fail(409, 'Invalid Stripe fulfillment details')
    }
    const sessionId = payload.id
    const order = await store.change((state) => {
      const current = state.orders.find((candidate) => candidate.id === orderId)
      if (!current?.checkout || current.mode !== 'stripe') return
      if (current.total !== payload.amount_total || current.currency !== payload.currency
        || (current.checkout.sessionId && current.checkout.sessionId !== sessionId)
        || state.orders.some((candidate) => candidate.id !== orderId && candidate.checkout?.sessionId === sessionId)) {
        return fail(409, 'Stripe fulfillment does not match the order')
      }
      if (current.paymentStatus !== 'pending') return
      current.checkout.sessionId = sessionId
      current.paymentStatus = paid ? 'paid' : expired ? 'expired' : 'failed'
      current.status = paid ? 'confirmed' : 'cancelled'
      current.history.push({ status: current.status, at: isoNow() })
      if (!paid) moveStock(state, catalogSeed, current.ingredients, 1)
      return paid ? current : undefined
    })
    if (order) await submitNotification(order)
  }

  const telegramWebhook = async (req: IncomingMessage) => {
    const { webhookSecret, chatId, operatorIds } = telegram
    if (!telegramCallbacksEnabled || !webhookSecret || !operatorIds?.length) {
      return fail(503, 'Telegram callbacks are unavailable')
    }
    if (!equal(header(req, 'x-telegram-bot-api-secret-token'), webhookSecret)) return fail(401, 'Invalid Telegram secret')
    const update = parse(await readBody(req))
    if (!update.callback_query) return
    const callback = record(update.callback_query)
    const from = record(callback.from)
    const message = record(callback.message)
    const operatorId = String(from.id ?? '')
    if (!operatorIds.includes(operatorId) || String(record(message.chat).id ?? '') !== chatId) return fail(403, 'Telegram action denied')
    if (typeof callback.data !== 'string' || typeof callback.id !== 'string' || !Number.isSafeInteger(message.message_id)) return
    const current = (await store.read()).orders.find((order) =>
      order.notification.status === 'sent' && order.notification.chatId === chatId && order.notification.messageId === message.message_id)
    if (!current) return
    const callbackId = callback.id
    const telegramCall = (method: string, payload: object) => telegramRequest(telegram, fetcher, method, payload)
    const acknowledge = (message?: string) => telegramCall('answerCallbackQuery', { callback_query_id: callbackId, text: message })
      .catch(() => undefined)
    const target = { chat_id: chatId, message_id: message.message_id }
    if (telegramDeleteFlights.has(current.id)) return
    telegramDeleteFlights.add(current.id)
    try {
      if (callback.data === 'shop-delete-ask') {
        const proof = token()
        await store.change((state) => {
          const item = state.orders.find((order) => order.id === current.id)
          if (item?.notification.status === 'sent') {
            item.notification.confirmation = { token: digest(proof), operatorId, expiresAt: now() + 120_000 }
          }
        })
        await telegramCall('editMessageReplyMarkup', {
          ...target, reply_markup: { inline_keyboard: [[
            { text: 'Confirmer', callback_data: `shop-dc:${proof}` },
            { text: 'Annuler', callback_data: `shop-dx:${proof}` },
          ]] },
        })
        await acknowledge('Confirmez la suppression')
        return
      }
      const action = /^(shop-dc|shop-dx):([A-Za-z0-9_-]{43})$/.exec(callback.data)
      const confirmation = current.notification.confirmation
      if (!action || !confirmation || confirmation.operatorId !== operatorId || !equal(digest(action[2]), confirmation.token)) {
        await acknowledge('Action non autorisée')
        return
      }
      const cancel = action[1] === 'shop-dx' || confirmation.expiresAt <= now()
      if (cancel) await telegramCall('editMessageReplyMarkup', { ...target, reply_markup: orderButtons })
      else await telegramCall('deleteMessage', target)
      await store.change((state) => {
        const order = state.orders.find((candidate) => candidate.id === current.id)
        if (order && order.notification.confirmation?.token === confirmation.token) {
          delete order.notification.confirmation
          if (!cancel) order.notification.status = 'deleted'
        }
      })
      await acknowledge(cancel ? 'Suppression annulée' : 'Message supprimé')
    } finally {
      telegramDeleteFlights.delete(current.id)
    }
  }

  const adminPhotoUpload = async (req: IncomingMessage, res: ServerResponse, id: string, ip: string) => {
    const state = await store.read()
    requireAdmin(state, req)
    const order = state.orders.find((candidate) => candidate.id === id && photoEnabledFor(candidate.mode))
    if (!order) return fail(404, 'Order not found')
    allowPhotoUpload(order, now())
    rate(`photo-upload:${ip}`, 12, 15 * 60_000)
    const type = photoUploadType(req)
    if (photoUploadInProgress) return fail(429, 'A photo upload is already in progress')
    photoUploadInProgress = true
    try {
      const image = await readPhotoUpload(req, type)
      const body = await store.change((draft) => {
        requireAdmin(draft, req)
        const order = draft.orders.find((candidate) => candidate.id === id && photoEnabledFor(candidate.mode))
        if (!order) return fail(404, 'Order not found')
        setOrderPhoto(draft, order, image, now())
        return { order: viewOrder(order) }
      })
      return send(res, 200, body)
    } finally {
      photoUploadInProgress = false
    }
  }

  const privatePhotoRead = async (req: IncomingMessage, res: ServerResponse, id: string, version: string) => {
    if (!photoVersionPattern.test(version)) return fail(404, 'Photo not found')
    const fetchSite = header(req, 'sec-fetch-site')
    if (fetchSite === 'same-site' || fetchSite === 'cross-site') return fail(403, 'Untrusted origin')
    if (header(req, 'origin')) mutationOrigin(req, publicOrigin, local && !publicOriginValue)
    const state = await store.read()
    const { customer, admin } = session(state, req)
    if (!customer && !admin) return fail(401, 'Please sign in')
    const order = state.orders.find((candidate) => candidate.id === id && (admin || candidate.customerId === customer?.id)
      && photoEnabledFor(candidate.mode))
    const photo = order && photoImage(order, version, now())
    if (!photo) return fail(404, 'Photo not found')
    const bytes = Buffer.from(photo.base64, 'base64')
    res.writeHead(200, {
      'Content-Type': photo.type,
      'Content-Length': bytes.length,
      'Cache-Control': 'private, no-store',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(bytes)
  }

  const customerPhotoDecision = async (req: IncomingMessage, res: ServerResponse, id: string) => {
    const owner = requireCustomer(await store.read(), req)
    const { version, decision } = await jsonBody(req)
    rate(`photo-decision:${owner.id}`, 12, 15 * 60_000)
    const body = await store.change((draft) => {
      const { id: customerId } = requireCustomer(draft, req)
      const order = draft.orders.find((candidate) => candidate.id === id && candidate.customerId === customerId
        && photoEnabledFor(candidate.mode))
      if (!order) return fail(404, 'Order not found')
      decideOrderPhoto(order, version, decision, now())
      return { order: viewOrder(order) }
    })
    return send(res, 200, body)
  }

  const adminRoutes = async (req: IncomingMessage, res: ServerResponse, route: string, method: string) => {
    const state = await store.read()
    requireAdmin(state, req)
    const decline = method === 'POST' && /^\/admin\/orders\/([^/]+)\/photo\/decline$/.exec(route)
    if (decline) {
      const id = safeId(decline[1])
      await readBody(req) // The action has no input; retain the normal mutation body limit.
      const body = await store.change((draft) => {
        requireAdmin(draft, req)
        const order = draft.orders.find((candidate) => candidate.id === id)
        if (!order) return fail(404, 'Order not found')
        declineOrderPhoto(order)
        return { order: viewOrder(order) }
      })
      return send(res, 200, body)
    }
    if (method === 'GET') {
      const stock = inventory(state, catalogSeed)
      const result = () => ({
        analytics: analytics(state),
        photoReviewModes: modes.filter(photoEnabledFor),
        products: catalogProducts(state, catalogSeed).map((product) => availableProduct(product, stock, true)),
        cards: catalogCards(state, cardSeed),
        stock: [...stock.values()],
        orders: state.orders.slice().reverse().map((order) => ({
          ...viewOrder(order), customerId: order.customerId, notificationStatus: order.notification.status,
        })),
        customers: state.customers.map(customerView),
        reminders: state.reminders.map((item) => reminderView(item, state.customers.find(({ id }) => id === item.customerId))),
        subscriptions: state.subscriptions,
        dueReminders: state.reminders.filter((reminder) => reminder.date <= todayInParis(now()))
          .map((item) => reminderView(item, state.customers.find(({ id }) => id === item.customerId))),
      })
      const view = result()
      if (route === '/admin/overview' || route === '/admin') return send(res, 200, view)
      const key = route.slice('/admin/'.length)
      if (Object.hasOwn(view, key)) return send(res, 200, { [key]: view[key as keyof typeof view] })
      return fail(404, 'Shop route not found')
    }
    const input = await jsonBody(req)
    const product = /^\/admin\/products\/([^/]+)$/.exec(route)
    const card = /^\/admin\/cards\/([^/]+)$/.exec(route)
    const order = /^\/admin\/orders\/([^/]+)(?:\/status)?$/.exec(route)
    const customer = /^\/admin\/customers\/([^/]+)(?:\/status)?$/.exec(route)
    const stockItem = /^\/admin\/stock\/([^/]+)$/.exec(route)
    const body = await store.change((draft) => {
      requireAdmin(draft, req)
      if ((method === 'PUT' || method === 'PATCH') && product) {
        const id = safeId(product[1])
        const value = adminProduct(id, input, catalogProducts(draft, catalogSeed).find((item) => item.id === id))
        upsert(draft.products, (item) => item.id, value)
        return { product: availableProduct(value, inventory(draft, catalogSeed), true) }
      }
      if ((method === 'PUT' || method === 'PATCH') && card) {
        const id = safeId(card[1])
        const value = adminCard(id, input, catalogCards(draft, cardSeed).find((item) => item.id === id))
        upsert(draft.cards, (item) => item.id, value)
        return { card: value }
      }
      if ((method === 'POST' && route === '/admin/stock') || (method === 'PATCH' && stockItem)) {
        const sku = safeId(stockItem?.[1] ?? input.sku, 'stock SKU')
        const previous = inventory(draft, catalogSeed).get(sku)
        const quantity = input.delta !== undefined
          ? (previous?.quantity ?? 0) + integer(input.delta, -10_000, 10_000, 'stock adjustment')
          : integer(input.quantity, 0, 1_000_000, 'stock quantity')
        if (quantity < 0 || quantity > 1_000_000) return fail(409, 'Invalid resulting stock')
        const value = { sku, name: text(input.name ?? previous?.name ?? sku, 1, 120, 'stock name'), quantity }
        upsert(draft.stock, (item) => item.sku, value)
        return { stock: value }
      }
      if ((method === 'POST' || method === 'PATCH') && order) {
        const value = draft.orders.find(({ id }) => id === safeId(order[1]))
        if (!value) return fail(404, 'Order not found')
        const status = input.status as OrderStatus
        if (status === value.status) return { order: viewOrder(value) }
        if (!orderTransitions[value.status].includes(status)) return fail(409, 'Invalid order status transition')
        if (value.mode === 'stripe' && (value.paymentStatus !== 'paid' || status === 'cancelled')) {
          return fail(409, 'Stripe orders require provider confirmation or refund before this action')
        }
        if ((status === 'out_for_delivery' || status === 'delivered') && hasActivePhotoReview(value, now())) {
          return fail(409, 'The order photo request is still open')
        }
        if (status === 'cancelled') moveStock(draft, catalogSeed, value.ingredients, 1)
        if (status === 'delivered' && value.mode !== 'demo') {
          const owner = draft.customers.find(({ id }) => id === value.customerId)
          value.loyaltyPoints = Math.floor(value.subtotal / 100)
          if (owner) owner.loyaltyPoints += value.loyaltyPoints
        }
        value.status = status
        value.history.push({ status, at: isoNow() })
        finishOrderPhoto(value, now())
        return { order: viewOrder(value) }
      }
      if ((method === 'POST' || method === 'PATCH') && customer) {
        const value = draft.customers.find(({ id }) => id === safeId(customer[1]))
        if (!value) return fail(404, 'Customer not found')
        const status = input.status
        if (status !== 'active' && status !== 'vip' && status !== 'blocked') return fail(400, 'Invalid customer status')
        value.status = status
        if (status === 'blocked') draft.sessions = draft.sessions.filter((item) => item.customerId !== value.id)
        return { customer: customerView(value) }
      }
      return fail(404, 'Shop route not found')
    })
    return send(res, 200, body)
  }

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    const pathname = (req.url ?? '').split('?')[0].replace(/\/$/, '')
    if (pathname !== routePrefix && !pathname.startsWith(`${routePrefix}/`)) return false
    const route = pathname.slice(routePrefix.length)
    const method = req.method ?? 'GET'
    const ip = req.socket?.remoteAddress ?? 'unknown'
    try {
      const callback = /^\/oauth\/(google|apple)\/callback$/.exec(route)
      if (callback && isOAuthName(callback[1])) {
        rate(`oauth-callback:${ip}`, 40, 15 * 60_000)
        await oauthCallback(req, res, callback[1])
        return true
      }
      if (method === 'POST' && route === '/stripe/webhook') {
        await stripeWebhook(req)
        send(res, 200, { ok: true })
        return true
      }
      if (method === 'POST' && route === '/telegram/webhook') {
        await telegramWebhook(req)
        send(res, 200, { ok: true })
        return true
      }
      const origin = method === 'GET' ? undefined : mutationOrigin(req, publicOrigin, local && !publicOriginValue)
      rate(`${method === 'GET' ? 'read' : 'mutate'}:${ip}`, method === 'GET' ? 240 : 70)
      const upload = method === 'PUT' && /^\/admin\/orders\/([^/]+)\/photo$/.exec(route)
      const image = method === 'GET' && /^\/orders\/([^/]+)\/photo\/([^/]+)$/.exec(route)
      const decision = method === 'POST' && /^\/orders\/([^/]+)\/photo\/decision$/.exec(route)
      if (upload || image || decision) {
        if (!photoReviewEnabled) return fail(404, 'Shop route not found')
        if (upload) await adminPhotoUpload(req, res, safeId(upload[1]), ip)
        else if (image) await privatePhotoRead(req, res, safeId(image[1]), image[2])
        else if (decision) await customerPhotoDecision(req, res, safeId(decision[1]))
      } else if (method === 'GET' && route === '/catalog') {
        const state = await store.read()
        const stock = inventory(state, catalogSeed)
        send(res, 200, {
          products: catalogProducts(state, catalogSeed).filter((product) => product.active !== false)
            .map((product) => availableProduct(product, stock)),
          cards: catalogCards(state, cardSeed).filter((card) => card.active !== false),
          modes: allowedModes, checkoutMode, deliveryFee: shopDelivery, currency, plans: shopPlans,
          photoReviewEnabled: photoReviewModes.length > 0, photoReviewModes, maxPhotoBytes,
        })
      } else if (method === 'GET' && route === '/session') {
        const { customer, admin } = session(await store.read(), req)
        send(res, 200, sessionView(customer, admin))
      } else if (method === 'POST' && /^\/oauth\/(google|apple)\/start$/.test(route)) {
        const provider = route.split('/')[2]
        if (!isOAuthName(provider)) return fail(404, 'Unknown sign-in provider')
        const adapter = providers[provider]
        if (!adapter) return fail(503, 'Sign-in provider is not configured')
        rate(`oauth-start:${ip}`, 25, 15 * 60_000)
        const input = await jsonBody(req)
        const state = await store.read()
        const { customer } = session(state, req)
        let link: { customerId: string; sessionDigest: string } | undefined
        if (input.intent === 'link') {
          const sessionDigest = cookie(req, 'shop_customer')
          if (!customer?.password || !sessionDigest) return fail(401, 'Please sign in')
          rate(`oauth-link:${customer.id}`, 6, 15 * 60_000)
          const password = customerPassword(input.password)
          if (!await authWork(() => verifyPassword(password, customer.password))) return fail(401, 'Invalid email or password')
          link = { customerId: customer.id, sessionDigest }
        } else if (customer) return fail(409, 'Sign out before switching accounts')
        const flow = adapter.start()
        attempts.start(res, provider, oauthPurpose(input.purpose), flow, link)
        send(res, 200, { url: flow.url })
      } else if (method === 'POST' && route === '/email/verification/start') {
        await requestEmailVerification(req)
        send(res, 202, { ok: true })
      } else if (method === 'POST' && route === '/email/verification/confirm') {
        await confirmEmailVerification(req)
        send(res, 200, { ok: true })
      } else if (method === 'POST' && route === '/admin/login') {
        rate(`admin:${ip}`, 8, 15 * 60_000)
        if (!adminCredential || !adminVersion) return fail(503, 'Admin sign-in is unavailable')
        const input = await jsonBody(req)
        const credential = input.credential ?? input.password
        if (typeof credential !== 'string' || !equal(credential, adminCredential)) return fail(401, 'Invalid credential')
        const value = await store.change((state) => ({
          cookieValue: newSession(state, cookie(req, 'shop_admin')),
          session: sessionView(session(state, req).customer, true),
        }))
        res.setHeader('Set-Cookie', value.cookieValue)
        send(res, 200, value.session)
      } else if (method === 'POST' && (route === '/logout' || route === '/admin/logout')) {
        const keys = route === '/admin/logout' ? ['shop_admin'] as const : ['shop_customer', 'shop_admin'] as const
        const sessionDigests = keys.map((key) => cookie(req, key))
        if (sessionDigests.some(Boolean)) await store.change((state) => {
          state.sessions = state.sessions.filter((item) => !sessionDigests.includes(item.digest))
        })
        res.setHeader('Set-Cookie', keys.map((key) => sessionCookie(key, '', 0, secure)))
        send(res, 200, { ok: true })
      } else if (method === 'POST' && (route === '/register' || route === '/login')) {
        rate(`auth:${ip}`, 20, 15 * 60_000)
        const input = await jsonBody(req)
        const email = normalizedEmail(input.email)
        rate(`account:${digest(email)}`, 8, 15 * 60_000)
        const registering = route === '/register'
        const password = customerPassword(input.password, registering ? 12 : 1)
        const { customer, admin, cookieValue } = await authWork(async () => {
          let found: Customer | undefined
          let registered: Customer | undefined
          if (registering) {
            const name = text(input.name, 1, 100, 'name')
            registered = { id: randomUUID(), name, email, password: await makePassword(password),
              createdAt: isoNow(), loyaltyPoints: 0, status: 'active' }
          } else {
            found = (await store.read()).customers.find((item) => item.email === email)
            if (!await verifyPassword(password, found?.password)) return fail(401, 'Invalid email or password')
          }
          return store.change((state) => {
            const existing = state.customers.find((item) => item.email === email)
            if (registered) {
              if (existing) return fail(409, 'Could not create an account with these details')
              state.customers.push(registered)
            } else if (!existing || existing.status === 'blocked' || existing.password !== found?.password) {
              return fail(401, 'Invalid email or password')
            }
            const customer = registered ?? existing!
            return { customer, admin: session(state, req).admin, cookieValue: newSession(state, cookie(req, 'shop_customer'), customer.id) }
          })
        })
        res.setHeader('Set-Cookie', cookieValue)
        send(res, registering ? 201 : 200, sessionView(customer, admin))
      } else if (route === '/admin' || route.startsWith('/admin/')) {
        await adminRoutes(req, res, route, method)
      } else if (method === 'POST' && (route === '/orders' || route === '/checkout')) {
        const result = await placeOrder(req, origin!, await jsonBody(req))
        send(res, result.status, result.body)
      } else if (method === 'POST' && /^\/orders\/[^/]+\/checkout$/.test(route)) {
        const state = await store.read()
        const customer = requireCustomer(state, req)
        const order = state.orders.find((item) => item.id === route.split('/')[2] && item.customerId === customer.id)
        if (!order) return fail(404, 'Order not found')
        if (order.mode !== 'stripe' || order.paymentStatus !== 'pending'
          || !order.checkout || order.checkout.expiresAt * 1000 <= now()) return fail(409, 'Checkout is unavailable')
        const checkout = await stripeCheckout(order)
        send(res, 200, { order: viewOrder(checkout), checkoutUrl: checkout.paymentStatus === 'pending'
          ? checkout.checkout?.url ?? null : null })
      } else if (method === 'GET' && route === '/account') {
        const state = await store.read()
        const { customer, admin } = session(state, req)
        const user = customer ? { ...customerView(customer), points: customer.loyaltyPoints } : null
        const orders = customer ? state.orders.filter((order) => order.customerId === customer.id).reverse().map((order) => ({
          ...viewOrder(order), lines: order.items.map((item) => ({ id: item.productId, name: item.name, quantity: item.quantity })),
        })) : []
        const reminders = customer ? state.reminders.filter((item) => item.customerId === customer.id)
          .map((item) => reminderView(item, customer)) : []
        send(res, 200, { ...sessionView(customer, admin), user, orders, reminders, points: customer?.loyaltyPoints ?? 0 })
      } else if (method === 'GET' && (route === '/orders' || route.startsWith('/orders/'))) {
        const state = await store.read()
        const customer = requireCustomer(state, req)
        const orders = state.orders.filter((order) => order.customerId === customer.id).reverse()
        if (route === '/orders') send(res, 200, { orders: orders.map(viewOrder) })
        else {
          const order = orders.find(({ id }) => id === route.slice('/orders/'.length))
          if (!order) return fail(404, 'Order not found')
          send(res, 200, { order: viewOrder(order), checkoutUrl: order.paymentStatus === 'pending' ? order.checkout?.url ?? null : null })
        }
      } else if (method === 'DELETE' && route.startsWith('/reminders/')) {
        const reminderId = safeId(route.slice('/reminders/'.length))
        await store.change((state) => {
          const { id } = requireCustomer(state, req)
          const index = state.reminders.findIndex((item) => item.id === reminderId && item.customerId === id)
          if (index >= 0) state.reminders.splice(index, 1)
        })
        send(res, 200, { ok: true })
      } else if ((method === 'GET' || method === 'POST') && (route === '/reminders' || route === '/subscriptions')) {
        const isReminder = route === '/reminders'
        if (method === 'GET') {
          const state = await store.read()
          const customer = requireCustomer(state, req)
          if (isReminder) send(res, 200, {
            reminders: state.reminders.filter((item) => item.customerId === customer.id).map((item) => reminderView(item, customer)),
          })
          else send(res, 200, { subscriptions: state.subscriptions.filter((item) => item.customerId === customer.id) })
        } else {
          const input = await jsonBody(req)
          const result = await store.change((state) => {
            const customer = requireCustomer(state, req)
            const { id: customerId, email: accountEmail } = customer
            const common = { id: randomUUID(), customerId, createdAt: isoNow() }
            if (isReminder) {
              const label = text(input.label ?? input.title, 1, 120, 'reminder label')
              const day = date(input.date, todayInParis(now()))
              if (input.email !== undefined && typeof input.email !== 'boolean') return fail(400, 'Invalid email preference')
              const email = input.email === true
              const existing = state.reminders.find((item) => item.customerId === customerId && item.date === day && item.label === label)
              if (existing) {
                setReminderEmailPreference(existing, email, now())
                return { status: 200, body: { reminder: reminderView(existing, customer) } }
              }
              const reminder = { ...common, label, date: day, email: false }
              setReminderEmailPreference(reminder, email, now())
              state.reminders.push(reminder)
              return { status: 201, body: { reminder: reminderView(reminder, customer) } }
            }
            const planId = safeId(input.planId ?? input.plan, 'plan ID')
            if (!shopPlans.some((plan) => plan.id === planId)) return fail(400, 'Invalid subscription plan')
            const note = text(input.note ?? '', 0, 500, 'subscription note', true)
            const email = input.email === undefined ? accountEmail : normalizedEmail(input.email)
            const existing = state.subscriptions.find((item) => item.customerId === customerId && item.planId === planId)
            if (existing) {
              Object.assign(existing, { email, note })
              return { status: 200, body: { subscription: existing } }
            }
            const subscription = { ...common, planId, note, email, status: 'requested' as const }
            state.subscriptions.push(subscription)
            return { status: 201, body: { subscription } }
          })
          send(res, result.status, result.body)
        }
      } else return fail(404, 'Shop route not found')
    } catch (error) {
      if (error instanceof ShopError) send(res, error.status, { error: error.message })
      else send(res, 500, { error: 'Shop service unavailable' })
    }
    return true
  }
  return Object.assign(handle, { runReminderEmails: runner?.runDue })
}
