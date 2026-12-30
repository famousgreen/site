import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  ArrowRight, BarChart3, Boxes, ChevronDown, ChevronUp, CircleAlert, CircleCheck,
  Eye, EyeOff, Flower2, Leaf, LockKeyhole, LogOut, Package, Phone, RefreshCw, Search,
  ShoppingBag, UsersRound, Volume2, VolumeX, Plus, Trash2,
} from 'lucide-react'
import { AdminOrderPhoto } from './ShopOrderPhoto'
import type { OrderPhotoReviewView } from './ShopOrderPhoto'
import { isShopDeliveryWindow, shopDeliveryWindows } from './shop-catalog'
import type { ShopDeliveryWindow } from './shop-catalog'
import './shop-admin.css'

const ORDER_STATUSES = {
  pending: { label: 'En attente', tone: 'amber' },
  confirmed: { label: 'Confirmée', tone: 'lilac' },
  preparing: { label: 'En préparation', tone: 'lilac' },
  out_for_delivery: { label: 'En livraison', tone: 'lilac' },
  delivered: { label: 'Livrée', tone: 'sage' },
  cancelled: { label: 'Annulée', tone: 'rose' },
} as const
type OrderStatus = keyof typeof ORDER_STATUSES
const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'cancelled'],
  preparing: ['out_for_delivery', 'delivered', 'cancelled'],
  out_for_delivery: ['delivered'],
  delivered: [],
  cancelled: [],
}
type Tone = 'amber' | 'lilac' | 'sage' | 'rose'
const PAYMENT_LABELS: Record<string, string> = {
  demo: 'Simulation', manual: 'Paiement manuel', pending: 'Paiement en attente',
  paid: 'Payée', expired: 'Paiement expiré', failed: 'Paiement échoué',
}
const CUSTOMER_STATUSES = { active: 'Actif', vip: 'VIP', blocked: 'Bloqué' } as const
type CustomerStatus = keyof typeof CUSTOMER_STATUSES
const CATEGORY_LABELS = { classic: 'Bouquets classiques', exotic: 'Fleurs singulières', market: 'Le marché' } as const
type Category = keyof typeof CATEGORY_LABELS

type AdminOrder = {
  id: string
  customerId: string
  mode: 'demo' | 'manual' | 'stripe'
  status: OrderStatus
  paymentStatus: string
  total: number
  createdAt: string
  items: { productId: string; name: string; quantity: number; unitPrice: number }[]
  delivery: {
    recipient?: string; address?: string; postalCode?: string; city?: string; date?: string; note?: string
    deliveryWindow?: ShopDeliveryWindow; surprise?: true; callBeforeArrival?: true; phone?: string
  }
  history?: { status: OrderStatus; at: string }[]
  photoReview?: OrderPhotoReviewView
}
type AdminCustomer = { id: string; name: string; email: string; status: CustomerStatus; loyaltyPoints: number }
type StockItem = { sku: string; name: string; quantity: number }
type Product = {
  id: string; name: string; description: string; category: Category; price: number; image: string
  label: string; active?: boolean; bom: { sku: string; quantity: number }[]
}
type Card = { id: string; title: string; description: string; image: string; label?: string; href?: string; active?: boolean }
type AdminData = {
  orders: AdminOrder[]; customers: AdminCustomer[]; stock: StockItem[]; products: Product[]; cards: Card[]
  photoReviewModes?: AdminOrder['mode'][]
}
type Change = (path: string, fields: object, success: string) => Promise<boolean>
type ChangePhoto = (orderId: string, action: File | 'decline') => Promise<boolean>
type Session = 'checking' | 'sign-in' | 'signed-in' | 'sign-out-failed'
type Section = 'overview' | 'orders' | 'stock' | 'catalog'

const SECTIONS = {
  overview: { label: 'Vue d’ensemble', short: 'Aperçu', description: 'Les chiffres clés et les dernières commandes en un coup d’œil.', icon: BarChart3 },
  orders: { label: 'Commandes', short: 'Commandes', description: 'Suivez les commandes et retrouvez les informations de vos clients.', icon: ShoppingBag },
  stock: { label: 'Stock', short: 'Stock', description: 'Ajustez les quantités de fleurs, de fournitures et d’articles à l’atelier.', icon: Boxes },
  catalog: { label: 'Catalogue', short: 'Catalogue', description: 'Modifiez les articles et les cartes présentés dans la boutique.', icon: Flower2 },
} satisfies Record<Section, { label: string; short: string; description: string; icon: typeof Flower2 }>
const SECTION_KEYS = Object.keys(SECTIONS) as Section[]
const STATUS_KEYS = Object.keys(ORDER_STATUSES) as OrderStatus[]
const POLL_MS = 15_000
const REQUEST_TIMEOUT_MS = 12_000
const PHOTO_TYPES = ['image/jpeg', 'image/png'] as const
const PHOTO_MAX_BYTES = 2 * 1024 * 1024
const PARIS = 'Europe/Paris'
const number = new Intl.NumberFormat('fr-FR')
const price = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' })
const dateTime = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: PARIS })
const dateOnly = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: PARIS })
const timeOnly = new Intl.DateTimeFormat('fr-FR', { timeStyle: 'short', timeZone: PARIS })
const dayKey = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: PARIS })
const dayName = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', timeZone: PARIS })
const euros = (cents: number) => price.format(cents / 100)
const formatDate = (value: string, withTime = false) => {
  const parsed = new Date(value)
  return Number.isNaN(+parsed) ? value : (withTime ? dateTime : dateOnly).format(parsed)
}
const sortedOrders = (orders: AdminOrder[]) => [...orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
const isOpen = (order: AdminOrder) => order.status !== 'delivered' && order.status !== 'cancelled'
const reference = (id: string) => `#${id.slice(0, 8).toUpperCase()}`
const apiPath = (collection: string, id: string) => `/${collection}/${encodeURIComponent(id)}`
const idPattern = '[a-z0-9][a-z0-9_\\-]*'

function isWebPath(value: string) {
  if (value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')) return true
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password
  } catch { return false }
}

class AdminRequestError extends Error {
  readonly status: number
  constructor(status: number) {
    super(`Admin request failed (${status})`)
    this.status = status
  }
}

async function adminRequest<T>(path = '', options: { method?: string; body?: object; signal?: AbortSignal } = {}): Promise<T> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  const file = options.body instanceof File ? options.body : undefined
  const response = await fetch(`/api/shop/admin${path}`, {
    method: options.method ?? 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
    ...(options.body === undefined ? {} : {
      headers: { 'Content-Type': file?.type ?? 'application/json' },
      body: file ?? JSON.stringify(options.body),
    }),
  })
  if (!response.ok) throw new AdminRequestError(response.status)
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

const httpStatus = (error: unknown) => error instanceof AdminRequestError ? error.status : 0
const unauthorised = (error: unknown) => httpStatus(error) === 401
const updateError = (error: unknown) => {
  switch (httpStatus(error)) {
    case 400: case 422: return 'Ces valeurs ne peuvent pas être enregistrées. Vérifiez les champs ou le statut choisi.'
    case 403: return 'Cette modification n’est pas autorisée depuis cette page.'
    case 404: return 'Cet élément n’existe plus. Actualisez le tableau de bord.'
    case 409: return 'Cette modification entre en conflit avec l’état actuel. Actualisez et vérifiez les données.'
    case 429: return 'Trop de requêtes. Réessayez dans un instant.'
    default: return 'Impossible de confirmer l’enregistrement. Actualisez les données avant de réessayer.'
  }
}

function playChime(context: AudioContext) {
  if (context.state !== 'running') return
  const now = context.currentTime
  for (const [index, frequency] of [587.33, 783.99].entries()) {
    const start = now + index * .12
    const oscillator = context.createOscillator()
    const volume = context.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.value = frequency
    volume.gain.setValueAtTime(0, start)
    volume.gain.linearRampToValueAtTime(.09, start + .035)
    volume.gain.exponentialRampToValueAtTime(.001, start + .37)
    oscillator.connect(volume)
    volume.connect(context.destination)
    oscillator.start(start)
    oscillator.stop(start + .38)
    oscillator.onended = () => { oscillator.disconnect(); volume.disconnect() }
  }
}

function Brand() {
  return <div className="sa-brand">
    <span className="sa-brand-icon"><Flower2 size={20} aria-hidden="true" /></span>
    <div><span className="sa-brand-name sa-type">Tige</span><span className="sa-eyebrow">Espace atelier</span></div>
  </div>
}

function Botanical() {
  return <svg className="sa-botanical" viewBox="0 0 360 440" fill="none" stroke="currentColor" strokeWidth="1.15" aria-hidden="true">
    <path d="M225 427c-37-64-79-177-74-290m74 290c12-90 34-156 62-234m-62 234c-45-83-108-115-165-142m165 142c25-41 64-74 113-94" />
    <path d="M172 270c-17-52-54-68-90-75 7 28 34 63 90 75Zm9 31c28-35 52-55 87-61-12 31-37 52-87 61Zm56 52c-9-47-21-66-45-84 0 28 14 66 45 84Zm32-107c20-29 46-36 72-36-14 23-38 36-72 36Zm-145 78c-26-32-53-43-90-42 20 24 48 40 90 42Zm37 33c-19-9-52-13-79 4 25 12 50 9 79-4Zm123 18c13-23 42-38 71-34-13 22-44 33-71 34Z" />
    <path d="M151 140c-17-21-19-51-3-74 16 17 20 53 3 74Zm0 0c-28-3-51-27-57-52 28 4 51 24 57 52Zm0 0c-10-25-43-35-70-27 21 21 49 34 70 27Zm0 0c21-3 44-27 46-55-27 4-46 30-46 55Zm0 0c17-17 43-19 64-10-26 16-49 14-64 10Zm0 0c-30 20-52 10-66-2 22-9 42-7 66 2Zm0 0c22 9 47 8 61-1-18 25-43 26-61 1Zm137 53c-16-16-20-42-10-59 13 14 19 39 10 59Zm0 0c7-23 24-37 46-44-4 23-23 41-46 44Zm0 0c22-14 44-12 59-4-21 17-44 18-59 4Zm0 0c-23 1-42-16-46-36 21 5 38 17 46 36Zm0 0c-24 13-38 4-50-8 17-5 34-3 50 8Z" />
    <path d="M60 285c-18-9-38-11-55-4 10 12 32 19 55 4Zm0 0c-24-11-33-29-31-48 18 11 31 26 31 48Zm0 0c-9-21-1-40 12-51 8 17 5 34-12 51Z" />
  </svg>
}

function Notice({ tone = 'error', children }: { tone?: 'error' | 'success' | 'info'; children: ReactNode }) {
  const Icon = tone === 'error' ? CircleAlert : CircleCheck
  return <div className={`sa-notice sa-notice--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
    <Icon size={15} aria-hidden="true" /><div>{children}</div>
  </div>
}

function Login({ session, busy, error, onLogin, onLogout }: {
  session: Exclude<Session, 'signed-in'>; busy: boolean; error: string
  onLogin: (password: string) => void; onLogout: () => void
}) {
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setPassword('')
    setVisible(false)
    onLogin(password)
  }
  return <main className="sa-login">
    <div className="sa-login-shell">
      <aside className="sa-login-aside">
        <Brand /><Botanical />
        <div><span className="sa-type">Les coulisses de Tige.</span><p>L’atelier floral, côté équipe.</p></div>
      </aside>
      <section className="sa-login-main" aria-labelledby="sa-login-title">
        <p className="sa-eyebrow">Administration</p>
        <h1 id="sa-login-title">{session === 'sign-out-failed' ? 'Déconnexion' : 'Connexion'}</h1>
        {error && <Notice>{error}</Notice>}
        {session === 'checking' ? <p className="sa-muted" role="status">Vérification de la session…</p>
          : session === 'sign-out-failed' ? <button className="sa-button sa-button--primary" disabled={busy} onClick={onLogout}>
              <LogOut size={15} aria-hidden="true" />{busy ? 'Déconnexion…' : 'Réessayer la déconnexion'}
            </button>
          : <>
            <p className="sa-muted">Connectez-vous pour gérer la boutique.</p>
            <form onSubmit={submit}>
              <label className="sa-field" htmlFor="sa-password">Mot de passe</label>
              <div className="sa-password">
                <input className="sa-control" id="sa-password" type={visible ? 'text' : 'password'} required
                  autoComplete="current-password" value={password} onChange={(event) => setPassword(event.currentTarget.value)} />
                <button className="sa-button sa-button--quiet" type="button" onClick={() => setVisible(!visible)}
                  aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}>
                  {visible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                </button>
              </div>
              <button className="sa-button sa-button--primary" disabled={busy} type="submit">
                {busy ? 'Connexion…' : 'Se connecter'} <ArrowRight size={15} aria-hidden="true" />
              </button>
            </form>
            <p className="sa-login-meta"><LockKeyhole size={13} aria-hidden="true" /> Accès réservé à l’équipe Tige</p>
          </>}
      </section>
    </div>
  </main>
}

function Chip({ tone, children }: { tone?: Tone; children: ReactNode }) {
  return <span className={tone ? `sa-chip sa-chip--${tone}` : 'sa-chip'}>{children}</span>
}

function Status({ status }: { status: OrderStatus }) {
  const entry = ORDER_STATUSES[status]
  return <Chip tone={entry?.tone}>{entry?.label ?? status}</Chip>
}

function Empty({ children }: { children: ReactNode }) { return <p className="sa-empty">{children}</p> }

function Overview({ data, onOrders, onStock }: { data: AdminData; onOrders: () => void; onStock: () => void }) {
  const orders = sortedOrders(data.orders)
  const openCount = orders.filter(isOpen).length
  const paid = orders.filter((order) => order.paymentStatus === 'paid' && order.status !== 'cancelled')
  const turnover = paid.reduce((sum, order) => sum + order.total, 0)
  const manualTotal = orders.reduce((sum, order) =>
    order.mode === 'manual' && order.status !== 'cancelled' ? sum + order.total : sum, 0)
  const customers = new Map(data.customers.map((customer) => [customer.id, customer]))
  const stockAlerts = data.stock.filter((item) => item.quantity <= 5).toSorted((a, b) => a.quantity - b.quantity)
  const today = dayKey.format(new Date())
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(`${today}T12:00:00Z`)
    date.setUTCDate(date.getUTCDate() + index - 6)
    return { key: dayKey.format(date), label: dayName.format(date), date, count: 0 }
  })
  const dayCounts = new Map(days.map((day) => [day.key, day]))
  for (const order of orders) {
    const created = new Date(order.createdAt)
    if (Number.isNaN(+created)) continue
    const day = dayCounts.get(dayKey.format(created))
    if (day) day.count += 1
  }
  const chartMax = Math.max(1, ...days.map(({ count }) => count))
  const metrics = [
    { label: 'Commandes', value: number.format(orders.length), note: 'Depuis l’ouverture', icon: ShoppingBag, tone: '' },
    { label: 'Commandes en cours', value: number.format(openCount), note: 'Du traitement à la livraison', icon: Package, tone: 'amber' },
    { label: 'Total des commandes payées', value: euros(turnover), note: manualTotal
      ? `${euros(manualTotal)} en commandes manuelles` : 'Hors commandes annulées', icon: BarChart3, tone: 'lilac' },
    { label: 'Clients inscrits', value: number.format(data.customers.length), note: 'Comptes boutique', icon: UsersRound, tone: '' },
  ]
  return <div className="sa-stack">
    <dl className="sa-metrics">
      {metrics.map(({ label, value, note, icon: Icon, tone }) => <div key={label} className={`sa-panel sa-metric${tone ? ` sa-metric--${tone}` : ''}`}>
        <dt><Icon size={15} aria-hidden="true" />{label}</dt>
        <dd className="sa-type">{value}</dd><dd className="sa-muted sa-small">{note}</dd>
      </div>)}
    </dl>
    <div className="sa-columns">
      <section className="sa-panel" aria-labelledby="sa-activity-title">
        <div className="sa-panel-head"><div><p className="sa-eyebrow">7 derniers jours · Heure de Paris</p><h2 id="sa-activity-title">Activité des commandes</h2></div></div>
        <div className="sa-bars">{days.map((day) => <div className="sa-bar" key={day.key}>
          <div className="sa-bar-track" aria-hidden="true">
            {day.count > 0 && <span className="sa-bar-fill" style={{ height: `${Math.max(14, day.count / chartMax * 100)}%` }}>{day.count}</span>}
          </div>
          <span className="sa-sr-only">{formatDate(day.date.toISOString())} : {day.count} {day.count === 1 ? 'commande' : 'commandes'}</span>
          <time className="sa-bar-time" dateTime={day.key} aria-hidden="true">{day.label}</time>
        </div>)}</div>
      </section>
      <section className="sa-panel" aria-labelledby="sa-recent-title">
        <div className="sa-panel-head"><div><p className="sa-eyebrow">Journal de l’atelier</p><h2 id="sa-recent-title">Dernières commandes</h2></div>
          <button type="button" className="sa-button sa-button--quiet" onClick={onOrders} aria-label="Voir toutes les commandes">
            Voir tout <ArrowRight size={15} aria-hidden="true" />
          </button>
        </div>
        {orders.length ? <ul className="sa-rows">{orders.slice(0, 4).map((order) => <li key={order.id}>
          <div><strong>{customers.get(order.customerId)?.name || reference(order.id)}</strong><small>{formatDate(order.createdAt, true)} · {euros(order.total)}</small></div>
          <Status status={order.status} />
        </li>)}</ul> : <Empty>Aucune commande pour le moment.</Empty>}
      </section>
    </div>
    {stockAlerts.length > 0 && <section className="sa-panel" aria-labelledby="sa-inventory-title">
      <div className="sa-panel-head"><div><p className="sa-eyebrow">Inventaire · 5 unités ou moins</p><h2 id="sa-inventory-title">Stocks à surveiller</h2></div>
        <button type="button" className="sa-button sa-button--quiet" onClick={onStock}>Voir le stock <ArrowRight size={15} aria-hidden="true" /></button>
      </div>
      <ul className="sa-rows">{stockAlerts.slice(0, 5).map((item) => <li key={item.sku}>
        <strong>{item.name}</strong><Chip tone={item.quantity ? 'amber' : 'rose'}>{item.quantity ? `${number.format(item.quantity)} en stock` : 'Rupture'}</Chip>
      </li>)}</ul>
    </section>}
  </div>
}

function OrderDetail({ order, customer }: { order: AdminOrder; customer?: AdminCustomer }) {
  const phone = order.delivery.callBeforeArrival === true ? order.delivery.phone : undefined
  return <div className="sa-order-detail">
    <div><h3>Articles</h3><ul>{order.items.map((item) => <li key={item.productId}>{item.quantity} × {item.name} · {euros(item.unitPrice)} l’unité</li>)}</ul>
      <p>{PAYMENT_LABELS[order.paymentStatus] ?? order.paymentStatus}</p>
      {!!order.history?.length && <><h3>Historique</h3><ul>{order.history.map((entry, index) => <li key={`${entry.at}-${index}`}>
        {ORDER_STATUSES[entry.status]?.label ?? entry.status} · {formatDate(entry.at, true)}
      </li>)}</ul></>}
    </div>
    <div><h3>Livraison</h3>
      {order.delivery.recipient && <p>{order.delivery.recipient}</p>}
      <p className="sa-prose">{order.delivery.address || 'Adresse non renseignée'}</p>
      {(order.delivery.postalCode || order.delivery.city) && <p>{[order.delivery.postalCode, order.delivery.city].filter(Boolean).join(' ')}</p>}
      {order.delivery.date && <p>{formatDate(order.delivery.date)}</p>}
      {isShopDeliveryWindow(order.delivery.deliveryWindow) && <p><strong>Créneau souhaité :</strong> {shopDeliveryWindows[order.delivery.deliveryWindow]} (à confirmer par l’atelier)</p>}
      {order.delivery.surprise === true && <p><strong>Consigne surprise :</strong> ne pas joindre de prix au bouquet.</p>}
      {phone && <p className="sa-delivery-call">
        <Phone size={15} aria-hidden="true" />
        <span><strong>Appeler avant l’arrivée</strong>
          {/^\+[1-9]\d{7,14}$/.test(phone) ? <a href={`tel:${phone}`}>{phone}</a> : <span>{phone}</span>}
        </span>
      </p>}
      {order.delivery.note && <p className="sa-prose">{order.delivery.note}</p>}
    </div>
    <div><h3>Client</h3>
      {customer ? <><p>{customer.name}</p><p>{customer.email}</p><p>{number.format(customer.loyaltyPoints)} points de fidélité</p></> : <p>Compte non renseigné</p>}
      <p className="sa-muted">Réf. {order.id}</p>
    </div>
  </div>
}

function OrderRows({ order, customer, busy, change, changePhoto, photoEnabled }: {
  order: AdminOrder; customer?: AdminCustomer; busy: boolean; change: Change; changePhoto: ChangePhoto; photoEnabled: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const [draft, setDraft] = useState<{ from: OrderStatus; next: OrderStatus } | null>(null)
  const photo = order.photoReview
  const photoHold = photo?.status === 'awaiting_photo' || photo?.status === 'pending' || photo?.status === 'changes_requested'
  const readyForPhoto = (order.status === 'confirmed' || order.status === 'preparing')
    && (order.mode === 'stripe' ? order.paymentStatus === 'paid' : order.paymentStatus === order.mode)
  const baseAllowed = (ORDER_TRANSITIONS[order.status] ?? []).filter((status) =>
    order.mode !== 'stripe' || (order.paymentStatus === 'paid' && status !== 'cancelled'))
  const allowed = baseAllowed.filter((status) => !photoHold || (status !== 'out_for_delivery' && status !== 'delivered'))
  const deliveryOnHold = photoHold && allowed.length !== baseAllowed.length
  const next = draft?.from === order.status && allowed.includes(draft.next) ? draft.next : order.status
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (next === order.status) return
    if (await change(apiPath('orders', order.id), { status: next }, 'Statut de la commande mis à jour.')) setDraft(null)
  }
  return <>
    <tr>
      <th scope="row">{reference(order.id)}<div className="sa-muted sa-small">{formatDate(order.createdAt, true)}</div></th>
      <td>{customer?.name || '—'}{customer?.status === 'vip' && <div><Chip tone="lilac">VIP</Chip></div>}</td>
      <td>{euros(order.total)}</td>
      <td><Status status={order.status} /></td>
      <td className="sa-cell-action"><button type="button" className="sa-button sa-button--quiet" aria-expanded={expanded}
        aria-label={`${expanded ? 'Masquer' : 'Afficher'} les détails de ${reference(order.id)}`} onClick={() => setExpanded(!expanded)}>
        Détails {expanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
      </button></td>
    </tr>
    {expanded && <tr><td className="sa-detail-cell" colSpan={5}>
      <OrderDetail order={order} customer={customer} />
      {photo && <AdminOrderPhoto {...photo} orderId={order.id} busy={busy}
        canUpload={photoEnabled && readyForPhoto && (photo.status === 'awaiting_photo' || photo.status === 'changes_requested')}
        canDecline={readyForPhoto && photo.status === 'awaiting_photo'} onDecline={() => changePhoto(order.id, 'decline')}
        acceptedTypes={PHOTO_TYPES} maxBytes={PHOTO_MAX_BYTES} onUpload={(file) => changePhoto(order.id, file)} />}
      {allowed.length ? <form className="sa-inline-form sa-detail-form" onSubmit={(event) => void submit(event)}>
        <label className="sa-field">Nouveau statut
          <select className="sa-control" value={next} onChange={(event) => setDraft({ from: order.status, next: event.currentTarget.value as OrderStatus })}>
            {[order.status, ...allowed].map((status) => <option value={status} key={status}>{ORDER_STATUSES[status].label}</option>)}
          </select>
        </label>
        <button className="sa-button" type="submit" disabled={busy || next === order.status}>Mettre à jour</button>
      </form> : !deliveryOnHold && <p className="sa-muted sa-small sa-detail-form">
        {order.mode === 'stripe' && order.paymentStatus === 'pending'
          ? 'En attente de la confirmation du paiement Stripe.' : 'Aucun changement de statut disponible.'}
      </p>}
      {deliveryOnHold && <p className="sa-muted sa-small sa-detail-form">{photo?.status === 'awaiting_photo'
        ? 'Ajoutez une photo ou confirmez que la livraison se fera sans photo.'
        : 'Attendez la validation de la photo ou la fin du délai avant de passer en livraison.'}</p>}
    </td></tr>}
  </>
}

function CustomerRow({ customer, busy, change }: { customer: AdminCustomer; busy: boolean; change: Change }) {
  const [draft, setDraft] = useState<{ from: CustomerStatus; next: CustomerStatus } | null>(null)
  const next = draft?.from === customer.status ? draft.next : customer.status
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (next === customer.status) return
    if (await change(apiPath('customers', customer.id), { status: next }, 'Statut du client mis à jour.')) setDraft(null)
  }
  return <tr>
    <th scope="row">{customer.name || customer.email}<div className="sa-muted sa-small">{customer.email}</div></th>
    <td>{number.format(customer.loyaltyPoints)}</td>
    <td><Chip tone={customer.status === 'vip' ? 'lilac' : customer.status === 'blocked' ? 'rose' : 'sage'}>
      {CUSTOMER_STATUSES[customer.status] ?? customer.status}
    </Chip></td>
    <td><form className="sa-inline-form" onSubmit={(event) => void submit(event)}>
      <select className="sa-control" value={next} aria-label={`Statut CRM : ${customer.name || customer.email}`}
        onChange={(event) => setDraft({ from: customer.status, next: event.currentTarget.value as CustomerStatus })}>
        {Object.entries(CUSTOMER_STATUSES).map(([status, label]) => <option value={status} key={status}>{label}</option>)}
      </select>
      <button className="sa-button" type="submit" disabled={busy || next === customer.status}>Enregistrer</button>
    </form></td>
  </tr>
}

function Orders({ data, busy, change, changePhoto }: { data: AdminData; busy: boolean; change: Change; changePhoto: ChangePhoto }) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const needle = search.trim().toLocaleLowerCase('fr')
  const customers = new Map(data.customers.map((customer) => [customer.id, customer]))
  const matches = (value: string) => value.toLocaleLowerCase('fr').includes(needle)
  const orders = sortedOrders(data.orders).filter((order) => {
    const customer = customers.get(order.customerId)
    return (!filter || filter === order.status) && (!needle || [order.id, reference(order.id), customer?.name ?? '', customer?.email ?? ''].some(matches))
  })
  const visibleCustomers = data.customers.filter((customer) => !needle || [customer.name, customer.email].some(matches))
  return <div className="sa-stack">
    <section className="sa-panel" aria-labelledby="sa-orders-title">
      <div className="sa-panel-head"><div><p className="sa-eyebrow">Suivi des ventes</p><h2 id="sa-orders-title">Commandes clients</h2></div>
        <Chip>{orders.length} {orders.length === 1 ? 'commande' : 'commandes'}</Chip>
      </div>
      <div className="sa-filters">
        <label className="sa-field">Rechercher
          <span className="sa-search"><Search size={15} aria-hidden="true" /><input className="sa-control" type="search" value={search}
            placeholder="Référence, nom ou e-mail" onChange={(event) => setSearch(event.currentTarget.value)} /></span>
        </label>
        <label className="sa-field">Statut de la commande
          <select className="sa-control" value={filter} onChange={(event) => setFilter(event.currentTarget.value)}>
            <option value="">Tous les statuts</option>
            {STATUS_KEYS.map((status) => <option key={status} value={status}>{ORDER_STATUSES[status].label}</option>)}
          </select>
        </label>
      </div>
      {orders.length ? <div className="sa-table-wrap"><table className="sa-table sa-table--orders">
        <thead><tr><th scope="col">Commande</th><th scope="col">Client</th><th scope="col">Total</th><th scope="col">Statut</th><th scope="col"><span className="sa-sr-only">Détails</span></th></tr></thead>
        <tbody>{orders.map((order) => <OrderRows key={order.id} order={order} customer={customers.get(order.customerId)} busy={busy}
          change={change} changePhoto={changePhoto} photoEnabled={data.photoReviewModes?.includes(order.mode) ?? true} />)}</tbody>
      </table></div> : <Empty>{data.orders.length ? 'Aucune commande ne correspond aux filtres.' : 'Aucune commande pour le moment.'}</Empty>}
    </section>
    <section className="sa-panel" aria-labelledby="sa-crm-title">
      <div className="sa-panel-head"><div><p className="sa-eyebrow">CRM</p><h2 id="sa-crm-title">Comptes clients</h2></div></div>
      {visibleCustomers.length ? <div className="sa-table-wrap"><table className="sa-table sa-table--orders">
        <thead><tr><th scope="col">Client</th><th scope="col">Points</th><th scope="col">Statut</th><th scope="col">Modifier le statut</th></tr></thead>
        <tbody>{visibleCustomers.map((customer) => <CustomerRow key={customer.id} customer={customer} busy={busy} change={change} />)}</tbody>
      </table></div> : <Empty>{data.customers.length ? 'Aucun client ne correspond à la recherche.' : 'Aucun compte client pour le moment.'}</Empty>}
    </section>
  </div>
}

function StockRow({ item, busy, change }: { item: StockItem; busy: boolean; change: Change }) {
  const [draft, setDraft] = useState('')
  const delta = Number(draft)
  const valid = draft !== '' && Number.isSafeInteger(delta) && delta !== 0 && Math.abs(delta) <= 10_000
    && item.quantity + delta >= 0 && item.quantity + delta <= 1_000_000
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!valid) return
    if (await change(apiPath('stock', item.sku), { delta }, 'Quantité de stock mise à jour.')) setDraft('')
  }
  return <tr>
    <th scope="row">{item.name}<div className="sa-muted sa-small">{item.sku}</div></th>
    <td>{number.format(item.quantity)}</td>
    <td><Chip tone={item.quantity === 0 ? 'rose' : item.quantity <= 5 ? 'amber' : 'sage'}>
      {item.quantity === 0 ? 'Rupture' : item.quantity <= 5 ? 'Stock bas' : 'Disponible'}
    </Chip></td>
    <td><form className="sa-inline-form sa-stock-controls" onSubmit={(event) => void submit(event)}>
      <input className="sa-control" aria-label={`Ajustement : ${item.name}`} type="number" step={1}
        min={-Math.min(item.quantity, 10_000)} max={Math.min(1_000_000 - item.quantity, 10_000)} required
        placeholder="0" value={draft} onChange={(event) => setDraft(event.currentTarget.value)} />
      <button className="sa-button" type="submit" disabled={busy || !valid}>Ajuster</button>
    </form></td>
  </tr>
}

function Stock({ data, busy, change }: { data: AdminData; busy: boolean; change: Change }) {
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState('')
  const needle = search.trim().toLocaleLowerCase('fr')
  const items = data.stock.filter((item) => `${item.name} ${item.sku}`.toLocaleLowerCase('fr').includes(needle))
  const create = async (event: FormEvent<HTMLFormElement>) => {
    const { text } = readForm(event)
    const sku = text('sku')
    const name = text('name')
    if (!name || data.stock.some((item) => item.sku === sku)) {
      setFormError(!name ? 'Renseignez le nom du composant.' : 'Cette référence de stock existe déjà.')
      return
    }
    setFormError('')
    if (await change(apiPath('stock', sku), { name, quantity: Number(text('quantity')) }, 'Composant ajouté au stock.')) setCreating(false)
  }
  return <section className="sa-panel" aria-labelledby="sa-stock-title">
    <div className="sa-panel-head"><div><p className="sa-eyebrow">Composants et fournitures</p><h2 id="sa-stock-title">Inventaire de l’atelier</h2></div>
      <button type="button" className="sa-button" aria-expanded={creating} onClick={() => { setCreating(!creating); setFormError('') }}>
        <Plus size={14} aria-hidden="true" /> Ajouter un composant
      </button>
    </div>
    <p className="sa-muted sa-small">Saisissez l’écart à appliquer : 5 pour ajouter cinq unités, −5 pour en retirer cinq. Les articles utilisent ce stock selon leur composition.</p>
    {creating && <form className="sa-product-form sa-stock-create" onSubmit={(event) => void create(event)}>
      <div className="sa-product-grid">
        <label className="sa-field">Nom<input className="sa-control" name="name" required maxLength={120} /></label>
        <label className="sa-field">Référence<input className="sa-control" name="sku" required maxLength={64} pattern={idPattern} placeholder="ex. pivoine-rose" /></label>
      </div>
      <label className="sa-field">Quantité de départ<input className="sa-control" name="quantity" type="number" min={0} max={1_000_000} step={1} defaultValue={0} required /></label>
      {formError && <Notice>{formError}</Notice>}
      <button className="sa-button sa-button--primary" type="submit" disabled={busy}>Enregistrer le composant</button>
    </form>}
    <div className="sa-filters sa-stock-filter"><label className="sa-field">Rechercher
      <span className="sa-search"><Search size={15} aria-hidden="true" /><input className="sa-control" type="search" value={search}
        placeholder="Nom ou référence du composant" onChange={(event) => setSearch(event.currentTarget.value)} /></span>
    </label></div>
    {items.length ? <div className="sa-table-wrap"><table className="sa-table sa-table--stock">
      <thead><tr><th scope="col">Composant</th><th scope="col">Unités</th><th scope="col">Disponibilité</th><th scope="col">Ajustement (+/−)</th></tr></thead>
      <tbody>{items.map((item) => <StockRow key={item.sku} item={item} busy={busy} change={change} />)}</tbody>
    </table></div> : <Empty>{data.stock.length ? 'Aucun composant ne correspond à la recherche.' : 'Aucun composant enregistré.'}</Empty>}
  </section>
}

function ProductArt({ image }: { image: string }) {
  const [failed, setFailed] = useState('')
  return <span className="sa-product-art">
    {image.startsWith('/') && isWebPath(image) && failed !== image
      ? <img src={image} alt="" loading="lazy" onError={() => setFailed(image)} />
      : <Leaf size={19} aria-hidden="true" />}
  </span>
}

function readForm(event: FormEvent<HTMLFormElement>) {
  event.preventDefault()
  const fields = new FormData(event.currentTarget)
  const text = (name: string) => String(fields.get(name) ?? '').trim()
  return { fields, text, active: fields.has('active') }
}

function CompositionFields({ bom, stock }: { bom: Product['bom']; stock: StockItem[] }) {
  const [lines, setLines] = useState(bom.length ? bom : [{ sku: '', quantity: 1 }])
  const update = (index: number, patch: Partial<Product['bom'][number]>) =>
    setLines((current) => current.map((line, position) => position === index ? { ...line, ...patch } : line))
  return <fieldset className="sa-composition">
    <legend>Composition de l’article</legend>
    <p className="sa-muted sa-small">Quantités nécessaires pour réaliser une unité.</p>
    {lines.map((line, index) => <div className="sa-component" key={index}>
      <select className="sa-control" name="bom-sku" aria-label={`Composant ${index + 1}`} required value={line.sku}
        onChange={(event) => update(index, { sku: event.currentTarget.value })}>
        <option value="">Choisir un composant</option>
        {line.sku && !stock.some((item) => item.sku === line.sku) && <option value={line.sku}>{line.sku}</option>}
        {stock.map((item) => <option key={item.sku} value={item.sku}>{item.name}</option>)}
      </select>
      <input className="sa-control" name="bom-quantity" aria-label={`Quantité du composant ${index + 1}`} type="number" step={1} min={1} max={1000}
        required value={line.quantity || ''} onChange={(event) => update(index, { quantity: Number(event.currentTarget.value) })} />
      <button className="sa-button sa-button--quiet" type="button" aria-label={`Retirer le composant ${index + 1}`} disabled={lines.length <= 1}
        onClick={() => setLines((current) => current.filter((_, position) => position !== index))}><Trash2 size={15} aria-hidden="true" /></button>
    </div>)}
    <button className="sa-button sa-button--quiet" type="button" disabled={lines.length >= 30 || stock.length === 0}
      onClick={() => setLines((current) => [...current, { sku: '', quantity: 1 }])}><Plus size={14} aria-hidden="true" /> Ajouter une ligne</button>
    {!stock.length && <p className="sa-muted sa-small">Ajoutez d’abord un composant dans l’onglet Stock.</p>}
  </fieldset>
}

function ProductEditor({ product, stock, ids, busy, change, onClose }: {
  product?: Product; stock: StockItem[]; ids: string[]; busy: boolean; change: Change; onClose?: () => void
}) {
  const [editing, setEditing] = useState(!product)
  const [formError, setFormError] = useState('')
  const items = new Map(stock.map((item) => [item.sku, item]))
  const onlyBom = product?.bom ?? []
  const availability = onlyBom.length ? Math.min(...onlyBom.map((entry) => Math.floor((items.get(entry.sku)?.quantity ?? 0) / entry.quantity))) : null
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    const { fields, text, active } = readForm(event)
    const id = product?.id ?? text('id')
    const amount = Math.round(Number(text('price')) * 100)
    const quantities = fields.getAll('bom-quantity').map(Number)
    const bom = fields.getAll('bom-sku').map((sku, index) => ({ sku: String(sku), quantity: quantities[index] }))
    if (!product && ids.includes(id)) { setFormError('Cette référence d’article existe déjà.'); return }
    if (!text('name') || !Number.isSafeInteger(amount) || amount < 50 || amount > 100_000) {
      setFormError('Renseignez un nom et un prix compris entre 0,50 € et 1 000 €.'); return
    }
    if (!isWebPath(text('image'))) { setFormError('Indiquez un chemin local ou une adresse d’image commençant par https://.'); return }
    if (!bom.length || new Set(bom.map(({ sku }) => sku)).size !== bom.length) { setFormError('Choisissez des composants distincts.'); return }
    setFormError('')
    if (await change(apiPath('products', id), {
      name: text('name'), description: text('description'), category: text('category'), price: amount,
      image: text('image'), label: text('label'), active, bom,
    }, product ? 'Article mis à jour.' : 'Article ajouté au catalogue.')) {
      setEditing(false)
      onClose?.()
    }
  }
  return <article className="sa-panel sa-product">
    {product ? <><div className="sa-product-heading"><ProductArt image={product.image} /><div>
      <p className="sa-eyebrow">{CATEGORY_LABELS[product.category] ?? product.category}</p><h3>{product.name}</h3>
      <p className="sa-muted sa-small">{euros(product.price)}{product.label && ` · ${product.label}`}</p>
    </div></div>
    <p className="sa-muted sa-small sa-prose">{product.description}</p>
    <div className="sa-product-labels"><Chip tone={product.active !== false ? 'sage' : undefined}>{product.active !== false ? 'Visible' : 'Masqué'}</Chip>
      {availability !== null && <Chip tone={availability > 0 ? 'lilac' : 'rose'}>{availability > 0 ? `${number.format(availability)} réalisables` : 'Rupture'}</Chip>}
    </div>
    {onlyBom.length > 0 && <p className="sa-muted sa-small"><strong>Composition : </strong>
      {onlyBom.map((entry) => `${items.get(entry.sku)?.name ?? entry.sku} × ${entry.quantity}`).join(' · ')}
    </p>}
    <button className="sa-button sa-product-toggle" type="button" aria-expanded={editing}
      aria-label={`${editing ? 'Fermer la modification' : 'Modifier'} : ${product.name}`} onClick={() => { setEditing(!editing); setFormError('') }}>
      {editing ? 'Fermer la modification' : 'Modifier l’article'} {editing ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
    </button></> : <h3>Nouvel article</h3>}
    {editing && <form className="sa-product-form" onSubmit={(event) => void submit(event)}>
      {!product && <label className="sa-field">Référence<input className="sa-control" name="id" required maxLength={64} pattern={idPattern} placeholder="ex. bouquet-clair" /></label>}
      <label className="sa-field">Nom<input className="sa-control" name="name" defaultValue={product?.name} required maxLength={100} /></label>
      <label className="sa-field">Description<textarea className="sa-control" name="description" defaultValue={product?.description} maxLength={1000} /></label>
      <div className="sa-product-grid">
        <label className="sa-field">Prix (€)<input className="sa-control" name="price" type="number" step=".01" min=".5" max="1000" defaultValue={product ? product.price / 100 : undefined} required /></label>
        <label className="sa-field">Catégorie<select className="sa-control" name="category" defaultValue={product?.category ?? 'classic'}>
          {Object.entries(CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
      </div>
      <label className="sa-field">Adresse de l’image<input className="sa-control" name="image" defaultValue={product?.image} maxLength={700} required placeholder="/images/fleurs/…" /></label>
      <label className="sa-field">Étiquette<input className="sa-control" name="label" defaultValue={product?.label} maxLength={80} /></label>
      <CompositionFields bom={onlyBom} stock={stock} />
      <label className="sa-check"><input name="active" type="checkbox" defaultChecked={product ? product.active !== false : false} /> Visible dans la boutique</label>
      {formError && <Notice>{formError}</Notice>}
      <button className="sa-button sa-button--primary" type="submit" disabled={busy || (!stock.length && !onlyBom.length)}>Enregistrer l’article</button>
    </form>}
  </article>
}

function CardEditor({ card, ids, busy, change, onClose }: {
  card?: Card; ids: string[]; busy: boolean; change: Change; onClose?: () => void
}) {
  const [editing, setEditing] = useState(!card)
  const [formError, setFormError] = useState('')
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    const { text, active } = readForm(event)
    const id = card?.id ?? text('id')
    if (!card && ids.includes(id)) { setFormError('Cette référence de carte existe déjà.'); return }
    if (!text('title')) { setFormError('Renseignez le titre de la carte.'); return }
    if ([text('image'), text('href')].some((value) => value && !isWebPath(value))) {
      setFormError('Pour l’image et le lien, utilisez un chemin local ou une adresse commençant par https://.')
      return
    }
    setFormError('')
    if (await change(apiPath('cards', id), {
      title: text('title'), description: text('description'), image: text('image'), label: text('label'), href: text('href'), active,
    }, card ? 'Carte mise à jour.' : 'Carte ajoutée au catalogue.')) {
      setEditing(false)
      onClose?.()
    }
  }
  return <article className="sa-panel sa-product">
    {card ? <><div className="sa-product-heading"><ProductArt image={card.image} /><div>
      <p className="sa-eyebrow">Carte éditoriale</p><h3>{card.title}</h3>
    </div></div>
    <p className="sa-muted sa-small sa-prose">{card.description}</p>
    <Chip tone={card.active !== false ? 'sage' : undefined}>{card.active !== false ? 'Visible' : 'Masquée'}</Chip>
    <button className="sa-button sa-product-toggle" type="button" aria-expanded={editing}
      aria-label={`${editing ? 'Fermer la modification' : 'Modifier'} : ${card.title}`} onClick={() => { setEditing(!editing); setFormError('') }}>
      {editing ? 'Fermer la modification' : 'Modifier la carte'} {editing ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
    </button></> : <h3>Nouvelle carte</h3>}
    {editing && <form className="sa-product-form" onSubmit={(event) => void submit(event)}>
      {!card && <label className="sa-field">Référence<input className="sa-control" name="id" required maxLength={64} pattern={idPattern} placeholder="ex. fleurs-du-mois" /></label>}
      <label className="sa-field">Titre<input className="sa-control" name="title" defaultValue={card?.title} required maxLength={120} /></label>
      <label className="sa-field">Description<textarea className="sa-control" name="description" defaultValue={card?.description} maxLength={1000} /></label>
      <label className="sa-field">Adresse de l’image<input className="sa-control" name="image" defaultValue={card?.image} maxLength={700} placeholder="/images/fleurs/…" /></label>
      <label className="sa-field">Étiquette<input className="sa-control" name="label" defaultValue={card?.label} maxLength={80} /></label>
      <label className="sa-field">Lien<input className="sa-control" name="href" defaultValue={card?.href} maxLength={700} placeholder="/fleurs/" /></label>
      <label className="sa-check"><input name="active" type="checkbox" defaultChecked={card ? card.active !== false : false} /> Visible dans la boutique</label>
      {formError && <Notice>{formError}</Notice>}
      <button className="sa-button sa-button--primary" type="submit" disabled={busy}>Enregistrer la carte</button>
    </form>}
  </article>
}

function Catalog({ data, busy, change }: { data: AdminData; busy: boolean; change: Change }) {
  const [creatingProduct, setCreatingProduct] = useState(false)
  const [creatingCard, setCreatingCard] = useState(false)
  const productIds = data.products.map(({ id }) => id)
  const cardIds = data.cards.map(({ id }) => id)
  return <div className="sa-stack">
    <section aria-labelledby="sa-products-title">
      <div className="sa-panel-head"><div><p className="sa-eyebrow">La boutique</p><h2 id="sa-products-title">Articles du catalogue</h2></div>
        <button type="button" className="sa-button" aria-expanded={creatingProduct} onClick={() => setCreatingProduct(!creatingProduct)}>
          <Plus size={14} aria-hidden="true" /> {creatingProduct ? 'Fermer le formulaire' : 'Ajouter un article'}
        </button></div>
      {(data.products.length > 0 || creatingProduct) ? <div className="sa-products">
        {creatingProduct && <ProductEditor stock={data.stock} ids={productIds} busy={busy} change={change} onClose={() => setCreatingProduct(false)} />}
        {data.products.map((product) => <ProductEditor key={product.id} product={product} stock={data.stock}
          ids={productIds} busy={busy} change={change} />)}
      </div> : <Empty>Aucun article dans le catalogue.</Empty>}
    </section>
    <section aria-labelledby="sa-cards-title">
      <div className="sa-panel-head"><div><p className="sa-eyebrow">Mises en avant</p><h2 id="sa-cards-title">Cartes éditoriales</h2></div>
        <button type="button" className="sa-button" aria-expanded={creatingCard} onClick={() => setCreatingCard(!creatingCard)}>
          <Plus size={14} aria-hidden="true" /> {creatingCard ? 'Fermer le formulaire' : 'Ajouter une carte'}
        </button></div>
      {(data.cards.length > 0 || creatingCard) ? <div className="sa-products">
        {creatingCard && <CardEditor ids={cardIds} busy={busy} change={change} onClose={() => setCreatingCard(false)} />}
        {data.cards.map((card) => <CardEditor key={card.id} card={card} ids={cardIds} busy={busy} change={change} />)}
      </div> : <Empty>Aucune carte enregistrée.</Empty>}
    </section>
  </div>
}

export default function ShopAdmin() {
  const [session, setSession] = useState<Session>('checking')
  const [data, setData] = useState<AdminData | null>(null)
  const [section, setSection] = useState<Section>('overview')
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [syncError, setSyncError] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [updatedAt, setUpdatedAt] = useState('')
  const [sound, setSound] = useState(false)
  const [newCount, setNewCount] = useState(0)
  const audio = useRef<AudioContext | null>(null)
  const read = useRef<AbortController | null>(null)
  const action = useRef<AbortController | null>(null)
  const known = useRef<Set<string> | null>(null)

  const stopSound = useCallback(() => {
    const context = audio.current
    audio.current = null
    if (context) void context.close().catch(() => undefined)
    setSound(false)
  }, [])

  const lock = useCallback((next: Session, message = '') => {
    setSession(next)
    setData(null)
    setSection('overview')
    setError(message)
    setSyncError('')
    setSuccess('')
    setUpdatedAt('')
    setNewCount(0)
    known.current = null
    stopSound()
  }, [stopSound])

  const load = useCallback(async (mode: 'initial' | 'manual' | 'poll' | 'mutation') => {
    if (read.current || (action.current && mode !== 'mutation')) return
    const controller = new AbortController()
    read.current = controller
    try {
      const current = await adminRequest<AdminData>('', { signal: controller.signal })
      if (controller.signal.aborted) return
      if (![current?.orders, current?.customers, current?.stock, current?.products, current?.cards].every(Array.isArray)) {
        throw new AdminRequestError(502)
      }
      const ids = new Set(current.orders.map((order) => order.id))
      const previouslyKnown = known.current
      if (previouslyKnown) {
        const newOrders = [...ids].filter((id) => !previouslyKnown.has(id)).length
        if (newOrders) {
          setNewCount((count) => count + newOrders)
          if (audio.current) playChime(audio.current)
        }
        ids.forEach((id) => previouslyKnown.add(id))
      } else {
        known.current = ids
      }
      setData(current)
      setUpdatedAt(new Date().toISOString())
      setSyncError('')
      setSession('signed-in')
    } catch (problem) {
      if (controller.signal.aborted) return
      if (unauthorised(problem) || httpStatus(problem) === 403) {
        lock('sign-in', known.current || mode === 'mutation' ? 'Votre session a expiré. Reconnectez-vous.' : '')
      } else if (mode === 'initial') {
        lock('sign-in', 'La session n’a pas pu être vérifiée. Réessayez dans un instant.')
      } else {
        setSyncError('L’actualisation a échoué. Les données affichées peuvent ne plus être à jour.')
      }
    } finally {
      if (read.current === controller) read.current = null
      if (!controller.signal.aborted && mode === 'manual') setRefreshing(false)
    }
  }, [lock])

  useEffect(() => {
    void load('initial')
    return () => {
      read.current?.abort()
      read.current = null
      action.current?.abort()
      action.current = null
      if (audio.current) void audio.current.close().catch(() => undefined)
      audio.current = null
    }
  }, [load])

  useEffect(() => {
    if (session !== 'signed-in') return
    const poll = window.setInterval(() => { void load('poll') }, POLL_MS)
    const visible = () => { if (!document.hidden) void load('poll') }
    document.addEventListener('visibilitychange', visible)
    return () => { window.clearInterval(poll); document.removeEventListener('visibilitychange', visible) }
  }, [session, load])

  const begin = () => {
    if (action.current) return null
    const controller = new AbortController()
    action.current = controller
    read.current?.abort()
    read.current = null
    setRefreshing(false)
    setBusy(true)
    setError('')
    setSuccess('')
    return controller
  }

  const finish = (controller: AbortController) => {
    if (action.current === controller) {
      action.current = null
      setBusy(false)
    }
  }

  const signIn = async (password: string) => {
    const controller = begin()
    if (!controller) return
    try {
      await adminRequest('/login', { method: 'POST', body: { credential: password }, signal: controller.signal })
    } catch (problem) {
      if (!controller.signal.aborted) {
        const status = httpStatus(problem)
        setError(unauthorised(problem) ? 'Mot de passe incorrect.'
          : status === 403 ? 'La connexion n’est pas autorisée depuis cette page.'
          : status === 429 ? 'Trop de tentatives. Réessayez dans un instant.'
          : 'La connexion est momentanément indisponible. Réessayez dans un instant.')
      }
      return
    } finally {
      finish(controller)
    }
    if (!controller.signal.aborted) {
      setSession('checking')
      await load('initial')
    }
  }

  const signOut = async () => {
    const controller = begin()
    if (!controller) return
    lock('checking')
    try {
      await adminRequest('/logout', { method: 'POST', signal: controller.signal })
      if (!controller.signal.aborted) lock('sign-in')
    } catch (problem) {
      if (!controller.signal.aborted) {
        if (unauthorised(problem)) lock('sign-in')
        else lock('sign-out-failed', 'Les données ont été masquées, mais la fermeture de la session n’a pas été confirmée.')
      }
    } finally {
      finish(controller)
    }
  }

  const change: Change = async (path, fields, message) => {
    const controller = begin()
    if (!controller) return false
    try {
      await adminRequest(path, { method: 'PATCH', body: fields, signal: controller.signal })
      if (controller.signal.aborted) return false
      setSuccess(message)
      await load('mutation')
      return true
    } catch (problem) {
      if (!controller.signal.aborted) {
        if (unauthorised(problem)) lock('sign-in', 'Votre session a expiré. Reconnectez-vous.')
        else setError(updateError(problem))
      }
      return false
    } finally {
      finish(controller)
    }
  }

  const changePhoto: ChangePhoto = async (orderId, action) => {
    const controller = begin()
    if (!controller) return false
    const decline = action === 'decline'
    try {
      const { order } = await adminRequest<{ order: Partial<AdminOrder> }>(`${apiPath('orders', orderId)}/photo${decline ? '/decline' : ''}`, {
        method: decline ? 'POST' : 'PUT', body: decline ? undefined : action, signal: controller.signal,
      })
      if (controller.signal.aborted) return false
      setData((current) => current && {
        ...current, orders: current.orders.map((item) => item.id === orderId ? { ...item, ...order } : item),
      })
      setSuccess(decline ? 'La demande de photo est close.' : 'La photo du bouquet est disponible dans le compte du client.')
      await load('mutation')
      return true
    } catch (problem) {
      if (controller.signal.aborted) return false
      const status = httpStatus(problem)
      if (status === 401) lock('sign-in', 'Votre session a expiré. Reconnectez-vous.')
      else if (!decline && (status === 400 || status === 415 || status === 422)) setError('Impossible de lire ce fichier. Choisissez une photo dans un format accepté.')
      else if (status === 413) setError('Ce fichier dépasse la taille maximale. Choisissez une photo plus légère.')
      else if (status === 507) setError('Le stockage des photos est momentanément plein. Réessayez plus tard.')
      else {
        setError(updateError(problem))
        if (status === 404 || status === 409) await load('mutation')
      }
      return false
    } finally { finish(controller) }
  }

  const toggleSound = async () => {
    if (audio.current) { stopSound(); return }
    let context: AudioContext | undefined
    try {
      if (!window.AudioContext) throw new Error('Audio unavailable')
      context = new window.AudioContext()
      audio.current = context
      await context.resume()
      if (audio.current !== context) return
      setSound(true)
      playChime(context)
    } catch {
      if (context && audio.current !== context) return
      stopSound()
      setError('Les notifications sonores ne sont pas disponibles sur cet appareil.')
    }
  }

  const navigate = (next: Section) => {
    setSection(next)
    setError('')
    setSuccess('')
    if (next === 'orders') setNewCount(0)
  }

  if (session !== 'signed-in' || !data) return <div className="shop-admin" lang="fr">
    <Login session={session === 'signed-in' ? 'checking' : session} busy={busy} error={error}
      onLogin={(password) => { void signIn(password) }} onLogout={() => { void signOut() }} />
  </div>

  return <div className="shop-admin" lang="fr">
    <header className="sa-top">
      <Brand />
      <div className="sa-top-actions">
        <button type="button" className="sa-button" onClick={() => void toggleSound()} aria-label="Notifications sonores" aria-pressed={sound}>
          {sound ? <Volume2 size={17} aria-hidden="true" /> : <VolumeX size={17} aria-hidden="true" />}
          <span className="sa-top-action-label">{sound ? 'Son activé' : 'Activer le son'}</span>
        </button>
        <button type="button" className="sa-button sa-button--quiet" onClick={() => void signOut()} disabled={busy} aria-label="Se déconnecter">
          <LogOut size={17} aria-hidden="true" /><span className="sa-top-action-label">Déconnexion</span>
        </button>
      </div>
    </header>
    <div className="sa-layout">
      <aside className="sa-side">
        <p className="sa-eyebrow">Gestion de la boutique</p>
        <nav className="sa-nav" aria-label="Navigation de l’atelier">
          {SECTION_KEYS.map((key) => {
            const { icon: Icon, short } = SECTIONS[key]
            return <button key={key} type="button" className="sa-nav-button" aria-current={section === key ? 'page' : undefined} onClick={() => navigate(key)}>
              <Icon size={16} aria-hidden="true" /><span>{short}</span>
              {key === 'orders' && newCount > 0 && <span className="sa-nav-count">{number.format(newCount)}</span>}
            </button>
          })}
        </nav>
        <div className="sa-side-foot"><span className="sa-eyebrow">Tige · Paris</span><p className="sa-small sa-muted">Atelier floral</p></div>
      </aside>
      <main className="sa-main">
        <div className="sa-page-head">
          <div><p className="sa-eyebrow">L’atelier / Administration</p><h1>{SECTIONS[section].label}</h1>
            <p className="sa-muted">{SECTIONS[section].description}</p></div>
          <div className="sa-page-meta">
            <button type="button" className="sa-button" onClick={() => {
              if (!read.current && !action.current) { setRefreshing(true); void load('manual') }
            }} disabled={busy || refreshing}>
              <RefreshCw size={14} aria-hidden="true" />{refreshing ? 'Actualisation…' : 'Actualiser'}
            </button>
            {updatedAt && <p className="sa-muted">Mis à jour · {timeOnly.format(new Date(updatedAt))}</p>}
          </div>
        </div>
        <div className="sa-page-notices">
          {syncError && <Notice>{syncError}</Notice>}
          {error && <Notice>{error}</Notice>}
          {success && <Notice tone="success">{success}</Notice>}
          {newCount > 0 && <Notice tone="info">{number.format(newCount)} {newCount === 1 ? 'nouvelle commande reçue' : 'nouvelles commandes reçues'}.{' '}
            <button className="sa-button sa-button--quiet sa-notice-action" type="button" onClick={() => navigate('orders')}>Voir les commandes</button>
          </Notice>}
        </div>
        {section === 'overview' && <Overview data={data} onOrders={() => navigate('orders')} onStock={() => navigate('stock')} />}
        {section === 'orders' && <Orders data={data} busy={busy} change={change} changePhoto={changePhoto} />}
        {section === 'stock' && <Stock data={data} busy={busy} change={change} />}
        {section === 'catalog' && <Catalog data={data} busy={busy} change={change} />}
      </main>
    </div>
  </div>
}
