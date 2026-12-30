import { ArrowDownToLine, ArrowRight, CalendarDays, Check, Flower2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { shopPlans } from './shop-catalog'
import { euro, orderLabel, shopApi, ShopRequestError, todayInParis } from './shop-client'
import type { Lines, ShopAccountData, ShopOrder, ShopReminder, ShopUser } from './shop-client'

type Plan = (typeof shopPlans)[number]['id']
type Options = { mode: 'account' | 'reminder' | 'subscription'; plan: Plan; setPlan: (id: Plan) => void; reorder: (lines: Lines) => void; onAuthenticated?: () => void }

const localDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'medium' })
const escapeCalendar = (value: string) => value.replaceAll('\\', '\\\\').replace(/\r\n|\r|\n/g, '\\n').replaceAll(';', '\\;').replaceAll(',', '\\,')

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

async function loadAccount(mode: Options['mode']): Promise<ShopAccountData> {
  const { customer } = await shopApi<{ customer: ShopUser | null }>('/session')
  if (!customer || mode === 'subscription') return { customer }
  const [history, saved] = await Promise.all([
    mode === 'account' ? shopApi<{ orders: ShopOrder[] }>('/orders') : Promise.resolve({ orders: [] }),
    shopApi<{ reminders: ShopReminder[] }>('/reminders'),
  ])
  return { customer, orders: history.orders, reminders: saved.reminders }
}

export function ShopAccount({ mode, plan, setPlan, reorder, onAuthenticated }: Options) {
  const [data, setData] = useState<ShopAccountData>({ customer: null })
  const [auth, setAuth] = useState<'login' | 'register'>('login')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const loggedIn = Boolean(data.customer)
  const loginForSubscription = mode === 'subscription' && !loggedIn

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
        await shopApi(`/${auth}`, 'POST', fields)
        if (onAuthenticated) onAuthenticated()
        else await refresh()
      } else if (mode === 'reminder') {
        const title = String(fields.title)
        const date = String(fields.date)
        if (loggedIn) {
          await shopApi('/reminders', 'POST', { label: title, date, email: fields.email === 'on' })
          await refresh()
        }
        saveCalendar(title, date)
        setMessage(loggedIn ? 'Rappel enregistré et fichier calendrier téléchargé.' : 'Fichier calendrier téléchargé. Ouvrez-le pour ajouter le rappel.')
        form.reset()
      } else {
        await shopApi('/subscriptions', 'POST', { email: fields.email, planId: plan })
        setMessage('Votre intérêt a été enregistré. Aucun prélèvement ni abonnement actif.')
        form.reset()
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Veuillez réessayer.')
    } finally { setSending(false) }
  }

  const logout = async () => {
    try {
      await shopApi('/logout', 'POST', {})
      setData({ customer: null })
      setError('')
    } catch {
      setError('Déconnexion impossible pour le moment.')
    }
  }

  const deleteReminder = async (id: string) => {
    try {
      await shopApi(`/reminders/${encodeURIComponent(id)}`, 'DELETE')
      await refresh()
    } catch {
      setError('Le rappel n’a pas pu être retiré.')
    }
  }

  const continuePayment = async (id: string) => {
    setError('')
    try {
      const { checkoutUrl } = await shopApi<{ checkoutUrl: string | null }>(`/orders/${encodeURIComponent(id)}`)
      const url = checkoutUrl ? new URL(checkoutUrl) : null
      if (!url || url.origin !== 'https://checkout.stripe.com') throw new Error('Ce paiement n’est plus disponible.')
      location.assign(url.href)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Ce paiement n’est plus disponible.')
    }
  }

  return <>
    {(mode === 'account' || loginForSubscription) && (loading ? <p role="status">Chargement du compte…</p> : loggedIn ? <>
      <div className="tige-member"><Flower2 size={26} strokeWidth={1.4} /><div><strong>{data.customer?.name ? `Bonjour ${data.customer.name}` : 'Club Tige'}</strong><p>{data.customer?.email} · {data.customer?.loyaltyPoints ?? 0} points fidélité</p></div></div>
      <h3 className="tige-form-title">Mes commandes</h3>
      {data.orders?.length ? <ul className="tige-account-list">{data.orders.map((order) => <li key={order.id}>
        <div><strong>{new Date(order.createdAt).toLocaleDateString('fr-FR')} · {euro(order.total)}</strong><p>{orderLabel[order.status] ?? order.status}</p><p>{order.items.map((line) => `${line.quantity} × ${line.name}`).join(', ')}</p></div>
        {order.paymentStatus === 'pending'
          ? <button className="tige-text-button" type="button" onClick={() => void continuePayment(order.id)}>Reprendre le paiement <ArrowRight size={15} /></button>
          : <button className="tige-text-button" type="button" onClick={() => reorder(order.items.map(({ productId, quantity }) => ({ id: productId, quantity })))}>Recommander <ArrowRight size={15} /></button>}
      </li>)}</ul> : <p className="tige-note">Vous n’avez pas encore de commande sur ce compte.</p>}
      <h3 className="tige-form-title">Mes rappels</h3>
      {data.reminders?.length ? <ul className="tige-account-list">{data.reminders.map((item) => <li key={item.id}>
        <div><strong>{item.label}</strong><p>{localDate(item.date)}</p></div>
        <div className="tige-reminder-actions">
          <button type="button" className="tige-text-button" aria-label={`Télécharger le rappel ${item.label}`} onClick={() => saveCalendar(item.label, item.date)}><ArrowDownToLine size={17} /></button>
          <button type="button" className="tige-text-button" onClick={() => void deleteReminder(item.id)}>Retirer</button>
        </div>
      </li>)}</ul> : <p className="tige-note">Aucun rappel enregistré.</p>}
      <button className="tige-text-button" type="button" onClick={() => void logout()}>Se déconnecter <ArrowRight size={15} /></button>
    </> : <>
      <div className="tige-filters tige-auth-toggle" aria-label="Accès au compte">
        <button type="button" aria-pressed={auth === 'login'} onClick={() => { setError(''); setAuth('login') }}>Connexion</button>
        <button type="button" aria-pressed={auth === 'register'} onClick={() => { setError(''); setAuth('register') }}>Créer un compte</button>
      </div>
      <p className="tige-note">{loginForSubscription ? 'Connectez-vous pour noter votre intérêt pour une formule.' : 'Retrouvez vos commandes, vos points et les dates auxquelles vous tenez.'}</p>
      <form className="tige-form" key={auth} onSubmit={submit}>
        {auth === 'register' && <label>Prénom<input name="name" autoComplete="given-name" maxLength={70} required /></label>}
        <label>E-mail<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
        <label>Mot de passe<input name="password" type="password" autoComplete={auth === 'register' ? 'new-password' : 'current-password'} minLength={auth === 'register' ? 12 : undefined} maxLength={128} required /></label>
        {auth === 'register' && <p className="tige-note">Au moins 12 caractères.</p>}
        <button type="submit" className="tige-button tige-wide" disabled={sending}>{sending ? 'Patientez…' : auth === 'login' ? 'Se connecter' : 'Créer mon compte'} <ArrowRight size={17} /></button>
      </form>
      <section className="tige-providers" aria-label="Connexions à venir"><p className="tige-note">Connexion avec un autre compte · à venir</p><div><button type="button" disabled>Google</button><button type="button" disabled>Apple</button></div></section>
    </>)}
    {mode === 'reminder' && <>
      <p>Une date à ne pas oublier ? Téléchargez un rappel compatible avec Apple Calendrier, Google Agenda et les autres calendriers.</p>
      <form className="tige-form" onSubmit={submit}>
        <label>Occasion<input name="title" placeholder="Anniversaire de Camille" maxLength={80} required /></label>
        <label>Date à retenir<input type="date" name="date" min={todayInParis()} required /></label>
        {loggedIn && <label className="tige-checkbox"><input type="checkbox" name="email" /> Enregistrer ma préférence pour un rappel par e-mail</label>}
        <p className="tige-note">{loggedIn ? 'Le fichier définit une alerte deux jours avant. Les envois par e-mail ne sont pas encore activés.' : 'Le fichier définit une alerte deux jours avant. Connectez-vous pour conserver vos dates dans votre compte.'}</p>
        <button type="submit" className="tige-button tige-wide" disabled={sending}><span>Télécharger le rappel</span><CalendarDays size={18} /></button>
      </form>
    </>}
    {mode === 'subscription' && loggedIn && <>
      <p>Un bouquet de saison livré à Paris, selon le rythme qui vous convient.</p>
      <form className="tige-form" onSubmit={submit}>
        <fieldset className="tige-plans"><legend>Choisissez votre rythme</legend>{shopPlans.map((item) => <label key={item.id}><input type="radio" name="plan" value={item.id} checked={plan === item.id} onChange={() => setPlan(item.id)} /><span>{item.name}</span><strong>{euro(item.price)} <small>/ bouquet</small></strong></label>)}</fieldset>
        <p className="tige-note">Liste d’intérêt uniquement. Aucun paiement demandé.</p>
        <button type="submit" className="tige-button tige-wide" disabled={sending}>Ça m’intéresse <ArrowRight size={17} /></button>
      </form>
    </>}
    {message && <p className="tige-form-success" role="status"><Check size={18} /> {message}</p>}
    {error && <p className="tige-error" role="alert">{error}</p>}
  </>
}
