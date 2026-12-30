import { ArrowDownToLine, ArrowRight, CalendarDays, Check, ChevronLeft, ChevronRight, LogOut, Plus, ShoppingBag, Sparkles } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { CustomerOrderPhoto } from './ShopOrderPhoto'
import type { OrderPhotoReviewView, PhotoDecision } from './ShopOrderPhoto'
import { isShopDeliveryWindow, shopDeliveryWindows, shopPlans } from './shop-catalog'
import { euro, hostedShopDemo, orderLabel, shopApi, ShopRequestError, todayInParis } from './shop-client'
import type { Lines, ShopAccountData, ShopOrder, ShopProvider, ShopReminder, ShopUser } from './shop-client'
import './shop-account.css'

type Plan = (typeof shopPlans)[number]['id']
type AccountOrder = ShopOrder & { photoReview?: OrderPhotoReviewView }
type Options = {
  mode: 'account' | 'reminder' | 'subscription'
  plan: Plan
  setPlan: (id: Plan) => void
  reorder: (lines: Lines) => void
  onAuthenticated?: () => void
  onSignOut?: () => void
  section?: 'overview' | 'orders' | 'calendar'
  onReminderChange?: () => void
  onOpenReminder?: () => void
}

const paris = 'Europe/Paris'
const dayAtNoon = (date: string) => new Date(`${date}T12:00:00Z`)
const localDate = (date: string) => dayAtNoon(date).toLocaleDateString('fr-FR', { timeZone: paris, dateStyle: 'long' })
const longDay = new Intl.DateTimeFormat('fr-FR', { timeZone: paris, dateStyle: 'full' })
const monthFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', month: 'long', year: 'numeric' })
const orderDate = new Intl.DateTimeFormat('fr-FR', { timeZone: paris, dateStyle: 'medium' })
const orderDateTime = new Intl.DateTimeFormat('fr-FR', { timeZone: paris, dateStyle: 'medium', timeStyle: 'short' })
const weekdays = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche']
const noReminders: ShopReminder[] = []
const escapeCalendar = (value: string) => value.replaceAll('\\', '\\\\').replace(/\r\n|\r|\n/g, '\\n').replaceAll(';', '\\;').replaceAll(',', '\\,')

function recordedTime(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return
  const timestamp = new Date(value)
  return Number.isNaN(timestamp.getTime()) ? undefined : timestamp
}

function foldCalendar(line: string) {
  const encoder = new TextEncoder()
  let length = 0
  let result = ''
  for (const char of line) {
    const bytes = encoder.encode(char).length
    if (length + bytes > 75) { result += '\r\n '; length = 1 }
    result += char
    length += bytes
  }
  return result
}

function saveCalendar(title: string, date: string) {
  const calendar = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tige//Rappels//FR', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:${crypto.randomUUID()}@tige`, `DTSTAMP:${new Date().toISOString().replaceAll(/[-:]|\.\d+/g, '')}`,
    `DTSTART;VALUE=DATE:${date.replaceAll('-', '')}`, `SUMMARY:${escapeCalendar(title)}`,
    'BEGIN:VALARM', 'TRIGGER:-P2D', 'ACTION:DISPLAY', 'DESCRIPTION:Rappel Tige', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].map(foldCalendar).join('\r\n')
  const url = URL.createObjectURL(new Blob([calendar], { type: 'text/calendar;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'rappel-tige.ics'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const loadAccount = (mode: Options['mode']) => shopApi<ShopAccountData>(mode === 'account' ? '/account' : '/session')

const providerName: Record<ShopProvider, string> = { google: 'Google', apple: 'Apple' }
const providerOrigin: Record<ShopProvider, string> = { google: 'https://accounts.google.com', apple: 'https://appleid.apple.com' }
const deliveryLabel: Record<NonNullable<ShopReminder['emailStatus']>, string> = {
  scheduled: 'E-mail programmé', sent: 'E-mail envoyé', failed: 'E-mail non envoyé',
  waiting: 'E-mail en attente de confirmation de votre adresse', unavailable: 'Envoi d’e-mails indisponible', off: '',
}

const paymentLabel: Record<string, string> = {
  pending: 'Paiement en attente', paid: 'Paiement reçu', expired: 'Session de paiement expirée',
  failed: 'Paiement non abouti', demo: 'Démonstration · sans paiement ni livraison',
  manual: 'Sans paiement en ligne',
}

const statusLabel = (status: string) => Object.hasOwn(orderLabel, status) ? orderLabel[status] : 'Statut non reconnu'

function AccountSummary({ customer }: { customer: ShopUser }) {
  const points = customer.loyaltyPoints ?? 0
  return <section className="tige-account-summary" aria-label="Profil et fidélité">
    <div className="tige-account-profile">
      <span className="tige-account-icon" aria-hidden="true"><Sparkles size={21} strokeWidth={1.6} /></span>
      <div>
        <p className="tige-account-eyebrow">Club Tige</p>
        <p className="tige-account-greeting">{customer.name ? `Bonjour ${customer.name}` : 'Bienvenue chez Tige'}</p>
        <p className="tige-account-email">{customer.email}</p>
      </div>
    </div>
    <p className="tige-account-points"><strong>{points.toLocaleString('fr-FR')}</strong> {points === 1 ? 'point fidélité' : 'points fidélité'}</p>
  </section>
}

function ReminderCalendar({ reminders, loggedIn, removing, onRemove, onOpenReminder }: {
  reminders: ShopReminder[]
  loggedIn: boolean
  removing?: string
  onRemove: (id: string) => void
  onOpenReminder?: () => void
}) {
  const today = todayInParis()
  const currentMonth = today.slice(0, 7)
  const [month, setMonth] = useState(currentMonth)
  const [selected, setSelected] = useState<string>()
  const titleId = useId()
  const monthId = useId()
  const countId = useId()
  const firstDay = dayAtNoon(`${month}-01`)
  const weeks: (string | null)[][] = []
  const leading = (firstDay.getUTCDay() + 6) % 7
  const nextMonth = new Date(firstDay)
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1, 0)
  const days = nextMonth.getUTCDate()
  for (let row = 0; row < Math.ceil((leading + days) / 7); row++) {
    weeks.push(Array.from({ length: 7 }, (_, column) => {
      const day = row * 7 + column - leading + 1
      return day >= 1 && day <= days ? `${month}-${String(day).padStart(2, '0')}` : null
    }))
  }
  const sorted = [...reminders].sort((a, b) => a.date.localeCompare(b.date))
  const monthReminders = sorted.filter((item) => item.date.startsWith(`${month}-`))
  const closest = sorted.find((item) => item.date >= today)
  const byDay = new Map<string, number>()
  for (const reminder of monthReminders) byDay.set(reminder.date, (byDay.get(reminder.date) ?? 0) + 1)
  const showingDay = selected && byDay.has(selected) ? selected : undefined
  const visibleReminders = showingDay ? monthReminders.filter((item) => item.date === showingDay) : monthReminders
  const upcoming = closest && closest.date.slice(0, 7) !== month ? closest : undefined
  const daysUntil = upcoming ? Math.round((dayAtNoon(upcoming.date).getTime() - dayAtNoon(today).getTime()) / 86_400_000) : 0

  const moveMonth = (amount: number) => {
    const date = new Date(firstDay)
    date.setUTCMonth(date.getUTCMonth() + amount)
    setMonth(date.toISOString().slice(0, 7))
    setSelected(undefined)
  }

  return <section className="tige-account-section" aria-labelledby={titleId}>
    <div className="tige-account-heading">
      <div><p className="tige-account-eyebrow">À ne pas oublier</p><h3 id={titleId}>Mes dates importantes</h3></div>
      {onOpenReminder && <button className="tige-account-round" type="button" aria-label="Ajouter un rappel" onClick={onOpenReminder}><Plus size={19} aria-hidden="true" /></button>}
    </div>
    <div className="tige-account-calendar">
      <div className="tige-account-calendar-head">
        <button className="tige-account-round" type="button" aria-label="Mois précédent" onClick={() => moveMonth(-1)}><ChevronLeft size={17} aria-hidden="true" /></button>
        <div>
          <p id={monthId} aria-live="polite">{monthFormat.format(firstDay)}</p>
          <small id={countId}>{monthReminders.length} {monthReminders.length === 1 ? 'rappel' : 'rappels'}</small>
        </div>
        <button className="tige-account-round" type="button" aria-label="Mois suivant" onClick={() => moveMonth(1)}><ChevronRight size={17} aria-hidden="true" /></button>
      </div>
      <table className="tige-account-month" aria-labelledby={monthId} aria-describedby={countId}>
        <thead><tr>{weekdays.map((day) => <th key={day} scope="col" aria-label={day}>{day.slice(0, 2)}</th>)}</tr></thead>
        <tbody>{weeks.map((week, index) => <tr key={index}>{week.map((date, column) => {
          if (!date) return <td key={column} />
          const number = Number(date.slice(-2))
          const count = byDay.get(date)
          const tone = closest?.date === date ? 'next' : date >= today ? 'future' : 'past'
          return <td key={column}>
            {count ? <button className="tige-account-day" type="button" data-tone={tone} aria-current={date === today ? 'date' : undefined}
              aria-pressed={showingDay === date} aria-label={`${longDay.format(dayAtNoon(date))} · ${count} ${count === 1 ? 'rappel' : 'rappels'}${tone === 'next' ? ' · prochain rappel' : ''}`}
              onClick={() => setSelected(showingDay === date ? undefined : date)}>{number}</button>
              : <time className="tige-account-day" dateTime={date} aria-current={date === today ? 'date' : undefined}>{number}</time>}
          </td>
        })}</tr>)}</tbody>
      </table>
      {month !== currentMonth && <button className="tige-text-button tige-account-today" type="button" onClick={() => { setMonth(currentMonth); setSelected(undefined) }}>Revenir à aujourd’hui</button>}
    </div>
    {!loggedIn ? <p className="tige-account-empty"><CalendarDays size={18} aria-hidden="true" /> Connectez-vous pour retrouver les rappels enregistrés sur votre compte.</p> : <>
      {upcoming && <button className="tige-account-next" type="button" onClick={() => { setMonth(upcoming.date.slice(0, 7)); setSelected(upcoming.date) }}>
        <span className="tige-account-icon" aria-hidden="true"><CalendarDays size={17} /></span>
        <span><small>Prochain rappel · {daysUntil === 0 ? 'Aujourd’hui' : daysUntil === 1 ? 'Demain' : `Dans ${daysUntil} jours`}</small><strong>{upcoming.label}</strong><time dateTime={upcoming.date}>{localDate(upcoming.date)}</time></span>
        <ArrowRight size={16} aria-hidden="true" />
      </button>}
      {showingDay && <p className="tige-account-agenda-label"><time dateTime={showingDay}>{longDay.format(dayAtNoon(showingDay))}</time>
        <button className="tige-text-button" type="button" onClick={() => setSelected(undefined)}>Voir tout le mois</button></p>}
      {visibleReminders.length ? <ul className="tige-account-reminders">
        {visibleReminders.map((item) => <li key={item.id}>
          <span className="tige-account-icon" data-tone={closest?.date === item.date ? 'next' : item.date >= today ? 'future' : 'past'} aria-hidden="true"><CalendarDays size={17} /></span>
          <div className="tige-account-reminder-copy">
            <strong>{item.label}</strong>
            <time dateTime={item.date}>{localDate(item.date)}</time>
            {closest?.date === item.date && <span className="tige-account-chip">À suivre</span>}
            {item.emailStatus && deliveryLabel[item.emailStatus] && <small>{deliveryLabel[item.emailStatus]}</small>}
          </div>
          <div className="tige-account-reminder-actions">
            <button type="button" className="tige-account-round" aria-label={`Télécharger le rappel ${item.label}`} onClick={() => saveCalendar(item.label, item.date)}><ArrowDownToLine size={16} aria-hidden="true" /></button>
            <button type="button" className="tige-text-button" aria-label={`Retirer le rappel ${item.label}`} disabled={Boolean(removing)} onClick={() => onRemove(item.id)}>{removing === item.id ? 'Retrait…' : 'Retirer'}</button>
          </div>
        </li>)}
      </ul> : <p className="tige-account-empty"><CalendarDays size={18} aria-hidden="true" /> {reminders.length ? 'Aucun rappel ce mois-ci.' : 'Vous n’avez pas encore enregistré de rappel.'}</p>}
    </>}
  </section>
}

function AccountOrders({ orders, paying, onPay, onPhotoDecision, reorder, overview }: {
  orders: AccountOrder[]
  paying?: string
  onPay: (id: string) => void
  onPhotoDecision: (id: string, version: string, decision: PhotoDecision) => Promise<void>
  reorder: Options['reorder']
  overview: boolean
}) {
  const titleId = useId()
  return <section className="tige-account-section" aria-labelledby={titleId}>
    <div className="tige-account-heading"><div><p className="tige-account-eyebrow">De l’atelier à la porte</p><h3 id={titleId}>{overview ? 'Mes commandes' : 'Historique et suivi'}</h3></div></div>
    {orders.length ? <ul className="tige-account-orders">{orders.map((order) => {
      const history = order.history ?? []
      const created = recordedTime(order.createdAt)
      const pendingPayment = order.paymentStatus === 'pending'
      const payment = order.paymentStatus && Object.hasOwn(paymentLabel, order.paymentStatus) ? paymentLabel[order.paymentStatus] : undefined
      const requestedWindow = isShopDeliveryWindow(order.delivery?.deliveryWindow) ? shopDeliveryWindows[order.delivery.deliveryWindow] : undefined
      const photo = order.photoReview
      return <li key={order.id} className="tige-account-order">
        <div className="tige-account-order-head">
          <span className="tige-account-icon" aria-hidden="true"><ShoppingBag size={18} /></span>
          <div><p><strong>{euro(order.total)}</strong>{created && <time dateTime={order.createdAt}>{orderDate.format(created)}</time>}</p>
            <p className="tige-account-order-items">{order.items.map((line) => `${line.quantity} × ${line.name}`).join(', ')}</p>
          </div>
          <span className="tige-account-chip" data-tone={order.status === 'cancelled' ? 'cancelled' : 'active'}>{statusLabel(order.status)}</span>
        </div>
        {(payment || (order.mode !== 'demo' && order.delivery?.date)) && <div className="tige-account-order-meta">
          {payment && <p>{payment}</p>}
          {order.mode !== 'demo' && order.delivery?.date && <p>Date de livraison demandée : <time dateTime={order.delivery.date}>{localDate(order.delivery.date)}</time></p>}
          {order.mode !== 'demo' && requestedWindow && <p>Créneau souhaité : {requestedWindow} (à confirmer)</p>}
        </div>}
        <div className="tige-account-tracking">
          <h4>Suivi de la commande</h4>
          {history.length ? <ol className="tige-account-timeline" aria-label="Historique des statuts">
            {history.map(({ status, at }, index) => {
              const time = recordedTime(at)
              return <li key={`${status}-${at}-${index}`} data-cancelled={status === 'cancelled' || undefined} aria-current={index === history.length - 1 && status === order.status ? 'step' : undefined}>
                <span>{statusLabel(status)}</span>
                {time && <time dateTime={at}>{orderDateTime.format(time)}</time>}
              </li>
            })}
          </ol> : <p className="tige-note">Aucune étape horodatée n’est disponible pour cette commande.</p>}
        </div>
        {photo && <CustomerOrderPhoto {...photo} orderId={order.id} onDecision={(decision) => {
          if (!photo.version) return Promise.reject(new Error('Cette photo n’est plus disponible à la validation.'))
          return onPhotoDecision(order.id, photo.version, decision)
        }} />}
        {pendingPayment
          ? <button className="tige-button tige-account-pay" type="button" disabled={Boolean(paying)} onClick={() => onPay(order.id)}>{paying === order.id ? 'Ouverture de Stripe…' : 'Reprendre le paiement'} <ArrowRight size={15} aria-hidden="true" /></button>
          : <button className="tige-text-button" type="button" onClick={() => reorder(order.items.map(({ productId, quantity }) => ({ id: productId, quantity })))}>Recommander <ArrowRight size={15} aria-hidden="true" /></button>}
      </li>
    })}</ul> : <p className="tige-account-empty"><ShoppingBag size={18} aria-hidden="true" /> Vous n’avez pas encore de commande sur ce compte.</p>}
  </section>
}

export function ShopAccount({ mode, plan, setPlan, reorder, onAuthenticated, onSignOut, section = 'overview', onReminderChange, onOpenReminder }: Options) {
  const [data, setData] = useState<ShopAccountData>({ customer: null })
  const [auth, setAuth] = useState<'login' | 'register'>('login')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [removing, setRemoving] = useState<string>()
  const [paying, setPaying] = useState<string>()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [verificationRequested, setVerificationRequested] = useState(false)
  const [linkProvider, setLinkProvider] = useState<ShopProvider>()
  const photoActions = useRef(0)
  const photoReadVersion = useRef(0)
  const loggedIn = Boolean(data.customer)
  const loginForSubscription = mode === 'subscription' && !loggedIn
  const showOrders = section !== 'calendar'
  const showCalendar = section !== 'orders'
  const accountOrders: AccountOrder[] | undefined = data.orders
  const photoOwner = mode === 'account' && showOrders ? data.customer?.email : undefined
  const watchPhoto = accountOrders?.some(({ photoReview }) => photoReview && (photoReview.status === 'awaiting_photo'
    || photoReview.status === 'pending' || photoReview.status === 'changes_requested' || Boolean(photoReview.imageUrl)))
  const nextPhotoExpiry = (accountOrders ?? []).reduce((earliest, { photoReview }) => {
    if (!photoReview?.imageUrl || !photoReview.expiresAt) return earliest
    const expires = Date.parse(photoReview.expiresAt)
    return Number.isFinite(expires) ? Math.min(earliest, expires) : earliest
  }, Infinity)

  const refresh = async () => {
    try { setData(await loadAccount(mode)) } catch (reason) {
      if (reason instanceof ShopRequestError && reason.status === 401) setData({ customer: null })
      else throw reason
    }
  }

  useEffect(() => {
    let active = true
    loadAccount(mode).then((result) => {
      if (active) setData(result)
    }).catch((reason) => {
      if (active && mode === 'account' && !(reason instanceof ShopRequestError && reason.status === 401)) setError('Le compte est momentanément indisponible.')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [mode])

  useEffect(() => {
    if (!photoOwner || !watchPhoto) return
    let active = true
    let reading = false
    const sync = async () => {
      if (document.hidden || reading || photoActions.current) return
      reading = true
      const version = photoReadVersion.current
      try {
        const { orders } = await shopApi<{ orders: AccountOrder[] }>('/orders')
        if (active && version === photoReadVersion.current) {
          setData((previous) => previous.customer?.email === photoOwner ? { ...previous, orders } : previous)
        }
      } catch (reason) {
        if (active && version === photoReadVersion.current && reason instanceof ShopRequestError && reason.status === 401) {
          setData((previous) => previous.customer?.email === photoOwner ? { ...previous, customer: null, orders: undefined, reminders: undefined } : previous)
        }
      } finally { reading = false }
    }
    const interval = window.setInterval(() => { void sync() }, 15_000)
    const expiry = Number.isFinite(nextPhotoExpiry) ? window.setTimeout(
      () => { void sync() }, Math.min(2_147_483_647, Math.max(0, nextPhotoExpiry - Date.now() + 100)),
    ) : undefined
    const visible = () => { void sync() }
    document.addEventListener('visibilitychange', visible)
    return () => {
      active = false
      window.clearInterval(interval)
      window.clearTimeout(expiry)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [photoOwner, watchPhoto, nextPhotoExpiry])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (sending) return
    const form = event.currentTarget
    const fields = Object.fromEntries(new FormData(form).entries())
    setError('')
    setMessage('')
    setSending(true)
    try {
      if (mode === 'account' || loginForSubscription) {
        const session = await shopApi<ShopAccountData>(`/${auth}`, 'POST', fields)
        onReminderChange?.()
        if (onAuthenticated) onAuthenticated()
        else {
          setData(session)
          await refresh()
        }
      } else if (mode === 'reminder') {
        const title = String(fields.title)
        const date = String(fields.date)
        if (loggedIn) {
          await shopApi('/reminders', 'POST', { label: title, date, email: fields.email === 'on' })
          onReminderChange?.()
        }
        saveCalendar(title, date)
        setMessage(loggedIn ? 'Rappel enregistré et fichier calendrier téléchargé.' : 'Fichier calendrier téléchargé. Ouvrez-le pour ajouter le rappel.')
        form.reset()
      } else {
        await shopApi('/subscriptions', 'POST', { email: fields.email, planId: plan })
        setMessage(hostedShopDemo ? 'Formule simulée. Aucune inscription et aucun prélèvement.' : 'Votre intérêt a été enregistré. Aucun prélèvement ni abonnement actif.')
        form.reset()
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Veuillez réessayer.')
    } finally { setSending(false) }
  }

  const logout = async () => {
    if (sending) return
    setSending(true)
    try {
      await shopApi('/logout', 'POST', {})
    } catch {
      setError('Déconnexion impossible pour le moment.')
      return
    } finally { setSending(false) }
    setData((previous) => ({ customer: null, oauthProviders: previous.oauthProviders, reminderEmail: previous.reminderEmail }))
    setVerificationRequested(false)
    setLinkProvider(undefined)
    setAuth('login')
    setMessage('')
    setError('')
    onSignOut?.()
    onReminderChange?.()
  }

  const deleteReminder = async (id: string) => {
    if (removing) return
    setRemoving(id)
    setError('')
    setMessage('')
    try {
      await shopApi(`/reminders/${encodeURIComponent(id)}`, 'DELETE')
      setData((previous) => ({ ...previous, reminders: previous.reminders?.filter((item) => item.id !== id) }))
      setMessage('Rappel retiré.')
      onReminderChange?.()
    } catch {
      setError('Le rappel n’a pas pu être retiré.')
    } finally { setRemoving(undefined) }
  }

  const continuePayment = async (id: string) => {
    if (paying) return
    setPaying(id)
    setError('')
    try {
      const path = `/orders/${encodeURIComponent(id)}`
      const existing = await shopApi<{ checkoutUrl: string | null }>(path)
      const checkoutUrl = existing.checkoutUrl ?? (await shopApi<{ checkoutUrl: string | null }>(`${path}/checkout`, 'POST', {})).checkoutUrl
      const url = checkoutUrl ? new URL(checkoutUrl) : null
      if (!url || url.origin !== 'https://checkout.stripe.com') throw new Error('Ce paiement n’est plus disponible.')
      location.assign(url.href)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Ce paiement n’est plus disponible.')
    } finally { setPaying(undefined) }
  }

  const reviewPhoto = async (id: string, version: string, decision: PhotoDecision) => {
    if (!photoOwner) return
    const path = `/orders/${encodeURIComponent(id)}`
    const updateOrder = (order: AccountOrder) => {
      setData((previous) => previous.customer?.email === photoOwner
        ? { ...previous, orders: previous.orders?.map((item) => item.id === id ? order : item) }
        : previous)
    }
    photoReadVersion.current += 1
    photoActions.current += 1
    try {
      const { order } = await shopApi<{ order: AccountOrder }>(`${path}/photo/decision`, 'POST', { version, decision })
      updateOrder(order)
    } catch (reason) {
      const status = reason instanceof ShopRequestError ? reason.status : 0
      if (status === 401) {
        setData((previous) => previous.customer?.email === photoOwner ? { ...previous, customer: null, orders: undefined, reminders: undefined } : previous)
        setError('Votre session a expiré. Reconnectez-vous pour retrouver votre commande.')
      } else if (status === 404 || status === 409) {
        const latest = await shopApi<{ order: AccountOrder }>(path).catch(() => undefined)
        if (latest) updateOrder(latest.order)
        throw new Error('Cette photo n’est plus disponible pour cette action. Vérifiez le statut de la commande.')
      } else if (status === 429) {
        throw new Error('Trop de tentatives. Réessayez dans un instant.')
      } else {
        throw new Error('Impossible de confirmer votre réponse. Réessayez dans un instant.')
      }
    } finally { photoActions.current -= 1 }
  }

  const verification = async (kind: 'start' | 'confirm', code?: string) => {
    if (sending) return
    setError('')
    setMessage('')
    setSending(true)
    if (kind === 'start') setVerificationRequested(true)
    try {
      await shopApi(`/email/verification/${kind}`, 'POST', kind === 'confirm' ? { code } : {})
      if (kind === 'confirm') {
        await refresh()
        setVerificationRequested(false)
        setMessage('Adresse confirmée. Vos rappels par e-mail peuvent être envoyés.')
      } else setMessage('Un code vous a été envoyé. Il est valable 30 minutes.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'La vérification est indisponible.')
    } finally { setSending(false) }
  }

  const openProvider = async (provider: ShopProvider, password?: string) => {
    if (sending) return
    setError('')
    setSending(true)
    try {
      const { url } = await shopApi<{ url: string }>(`/oauth/${provider}/start`, 'POST', {
        purpose: onAuthenticated ? 'checkout' : mode === 'subscription' ? 'subscription' : 'account',
        ...(password !== undefined ? { intent: 'link', password } : {}),
      })
      if (new URL(url).origin !== providerOrigin[provider]) throw new Error('Ce service de connexion est indisponible.')
      location.assign(url)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Ce service de connexion est indisponible.')
      setSending(false)
    }
  }

  const emailVerification = data.reminderEmail && loggedIn && !data.customer?.emailVerified && <section className="tige-verification" aria-label="Vérification de l’adresse e-mail">
    <p className="tige-note">Confirmez votre adresse avant de recevoir vos rappels par e-mail.</p>
    <button className="tige-text-button" type="button" disabled={sending} onClick={() => void verification('start')}>Envoyer un code de vérification</button>
    {verificationRequested && <form className="tige-form" onSubmit={(event) => {
      event.preventDefault()
      const code = String(new FormData(event.currentTarget).get('code') ?? '')
      void verification('confirm', code)
    }}>
      <label>Code reçu par e-mail<input name="code" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} required maxLength={70} /></label>
      <button className="tige-button tige-wide" type="submit" disabled={sending}>Confirmer l’adresse <Check size={16} /></button>
    </form>}
    {!verificationRequested && <button className="tige-text-button" type="button" onClick={() => setVerificationRequested(true)}>J’ai déjà un code</button>}
  </section>

  const calendar = <ReminderCalendar reminders={data.reminders ?? noReminders} loggedIn={loggedIn} removing={removing}
    onRemove={(id) => void deleteReminder(id)} onOpenReminder={onOpenReminder} />
  const authentication = <div className="tige-account-auth">
    <div className="tige-filters tige-auth-toggle" aria-label="Accès au compte">
      <button type="button" aria-pressed={auth === 'login'} disabled={sending} onClick={() => { setError(''); setAuth('login') }}>Connexion</button>
      <button type="button" aria-pressed={auth === 'register'} disabled={sending} onClick={() => { setError(''); setAuth('register') }}>Créer un compte</button>
    </div>
    <p className="tige-note">{loginForSubscription ? 'Connectez-vous pour noter votre intérêt pour une formule.' : 'Retrouvez vos commandes, vos points et les dates auxquelles vous tenez.'}</p>
    <form className="tige-form" key={auth} onSubmit={submit}>
      {auth === 'register' && <label>Prénom<input name="name" autoComplete="given-name" maxLength={70} required /></label>}
      <label>E-mail<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
      <label>Mot de passe<input name="password" type="password" autoComplete={auth === 'register' ? 'new-password' : 'current-password'} minLength={auth === 'register' ? 12 : undefined} maxLength={128} required /></label>
      {auth === 'register' && <p className="tige-note">Au moins 12 caractères.</p>}
      <button type="submit" className="tige-button tige-wide" disabled={sending}>{sending ? 'Patientez…' : auth === 'login' ? 'Se connecter' : 'Créer mon compte'} <ArrowRight size={17} /></button>
    </form>
    {Boolean(data.oauthProviders?.length) && <section className="tige-providers" aria-label="Connexion avec un autre compte">
      <p className="tige-note">Ou continuez avec</p><div>{data.oauthProviders?.map((provider) =>
        <button type="button" key={provider} disabled={sending} onClick={() => void openProvider(provider)}>{providerName[provider]}</button>)}</div>
    </section>}
  </div>

  return <>
    {loading && <p role="status">Chargement du compte…</p>}
    {!loading && mode === 'account' && (data.customer ? <div className="tige-account">
      <AccountSummary customer={data.customer} />
      {emailVerification}
      {showOrders && accountOrders && <AccountOrders orders={accountOrders} overview={section === 'overview'} paying={paying}
        onPay={(id) => void continuePayment(id)} onPhotoDecision={reviewPhoto} reorder={reorder} />}
      {showCalendar && data.reminders && calendar}
      {section === 'overview' && data.customer.hasPassword && data.oauthProviders?.some((provider) => !data.customer?.providers?.includes(provider)) && <section className="tige-providers" aria-label="Associer un compte">
        <p className="tige-note">Associez un compte utilisant la même adresse e-mail.</p>
        <div>{data.oauthProviders.filter((provider) => !data.customer?.providers?.includes(provider)).map((provider) =>
          <button type="button" key={provider} disabled={sending} onClick={() => setLinkProvider(provider)}>Associer {providerName[provider]}</button>)}</div>
        {linkProvider && <form className="tige-form" key={linkProvider} onSubmit={(event) => {
          event.preventDefault()
          const password = String(new FormData(event.currentTarget).get('password') ?? '')
          event.currentTarget.reset()
          void openProvider(linkProvider, password)
        }}>
          <label>Mot de passe Tige<input name="password" type="password" autoComplete="current-password" maxLength={128} required /></label>
          <button type="submit" className="tige-button tige-wide" disabled={sending}>Continuer avec {providerName[linkProvider]} <ArrowRight size={17} /></button>
        </form>}
      </section>}
      {hostedShopDemo ? <p className="tige-note">Compte fictif : les simulations restent dans cet onglet et ne sont pas envoyées à Tige.</p>
        : <button className="tige-text-button tige-account-logout" type="button" disabled={sending} onClick={() => void logout()}><LogOut size={15} aria-hidden="true" /> Se déconnecter</button>}
    </div> : <div className="tige-account">
      {!onAuthenticated && section === 'calendar' && calendar}
      {authentication}
      {!onAuthenticated && section === 'overview' && calendar}
    </div>)}
    {!loading && loginForSubscription && authentication}
    {!loading && mode === 'reminder' && <>
      <p>Une date à ne pas oublier ? Téléchargez un rappel compatible avec Apple Calendrier, Google Agenda et les autres calendriers.</p>
      <form className="tige-form" onSubmit={submit}>
        <label>Occasion<input name="title" placeholder="Anniversaire de Camille" maxLength={80} required /></label>
        <label>Date à retenir<input type="date" name="date" min={todayInParis()} required /></label>
        {loggedIn && data.reminderEmail && <label className="tige-checkbox"><input type="checkbox" name="email" /> Recevoir aussi un rappel par e-mail</label>}
        <p className="tige-note">{loggedIn && data.reminderEmail ? 'Rappel par e-mail deux jours avant, ou dès que possible si la date est proche. Votre adresse doit être confirmée.' : 'Le fichier définit une alerte deux jours avant.'}{!loggedIn && ' Connectez-vous pour conserver vos dates dans votre compte.'}</p>
        <button type="submit" className="tige-button tige-wide" disabled={sending}><span>Télécharger le rappel</span><CalendarDays size={18} /></button>
      </form>
      {emailVerification}
    </>}
    {!loading && mode === 'subscription' && loggedIn && <>
      <p>Un bouquet de saison livré à Paris, selon le rythme qui vous convient.</p>
      <form className="tige-form" onSubmit={submit}>
        <fieldset className="tige-plans"><legend>Choisissez votre rythme</legend>{shopPlans.map((item) => <label key={item.id}><input type="radio" name="plan" value={item.id} checked={plan === item.id} onChange={() => setPlan(item.id)} /><span>{item.name}</span><strong>{euro(item.price)} <small>/ bouquet</small></strong></label>)}</fieldset>
        <p className="tige-note">{hostedShopDemo ? 'Essayez le choix d’une formule. Cette vitrine n’envoie aucune inscription.' : 'Liste d’intérêt uniquement. Aucun paiement demandé.'}</p>
        <button type="submit" className="tige-button tige-wide" disabled={sending}>Ça m’intéresse <ArrowRight size={17} /></button>
      </form>
    </>}
    {message && <p className="tige-form-success" role="status"><Check size={18} /> {message}</p>}
    {error && <p className="tige-error" role="alert">{error}</p>}
  </>
}
