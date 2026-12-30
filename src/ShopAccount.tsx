import { ArrowDownToLine, ArrowRight, CalendarDays, Check, Flower2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { shopPlans } from './shop-catalog'
import { euro, orderLabel, shopApi, ShopRequestError, todayInParis } from './shop-client'
import type { Lines, ShopAccountData, ShopOrder, ShopProvider, ShopReminder } from './shop-client'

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
  const session = await shopApi<ShopAccountData>('/session')
  if (!session.customer || mode === 'subscription') return session
  const [history, saved] = await Promise.all([
    mode === 'account' ? shopApi<{ orders: ShopOrder[] }>('/orders') : Promise.resolve({ orders: [] }),
    shopApi<{ reminders: ShopReminder[] }>('/reminders'),
  ])
  return { ...session, orders: history.orders, reminders: saved.reminders }
}

const providerName: Record<ShopProvider, string> = { google: 'Google', apple: 'Apple' }
const providerOrigin: Record<ShopProvider, string> = { google: 'https://accounts.google.com', apple: 'https://appleid.apple.com' }
const deliveryLabel: Record<NonNullable<ShopReminder['emailStatus']>, string> = {
  scheduled: 'E-mail programmé', sent: 'E-mail envoyé', failed: 'E-mail non envoyé',
  waiting: 'E-mail en attente de confirmation de votre adresse', unavailable: 'Envoi d’e-mails indisponible', off: '',
}

export function ShopAccount({ mode, plan, setPlan, reorder, onAuthenticated }: Options) {
  const [data, setData] = useState<ShopAccountData>({ customer: null })
  const [auth, setAuth] = useState<'login' | 'register'>('login')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [verificationRequested, setVerificationRequested] = useState(false)
  const [linkProvider, setLinkProvider] = useState<ShopProvider>()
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
      setData((previous) => ({ customer: null, oauthProviders: previous.oauthProviders, reminderEmail: previous.reminderEmail }))
      setVerificationRequested(false)
      setLinkProvider(undefined)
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

  return <>
    {(mode === 'account' || loginForSubscription) && (loading ? <p role="status">Chargement du compte…</p> : loggedIn ? <>
      <div className="tige-member"><Flower2 size={26} strokeWidth={1.4} /><div><strong>{data.customer?.name ? `Bonjour ${data.customer.name}` : 'Club Tige'}</strong><p>{data.customer?.email} · {data.customer?.loyaltyPoints ?? 0} points fidélité</p></div></div>
      {emailVerification}
      <h3 className="tige-form-title">Mes commandes</h3>
      {data.orders?.length ? <ul className="tige-account-list">{data.orders.map((order) => <li key={order.id}>
        <div><strong>{new Date(order.createdAt).toLocaleDateString('fr-FR')} · {euro(order.total)}</strong><p>{orderLabel[order.status] ?? order.status}</p><p>{order.items.map((line) => `${line.quantity} × ${line.name}`).join(', ')}</p></div>
        {order.paymentStatus === 'pending'
          ? <button className="tige-text-button" type="button" onClick={() => void continuePayment(order.id)}>Reprendre le paiement <ArrowRight size={15} /></button>
          : <button className="tige-text-button" type="button" onClick={() => reorder(order.items.map(({ productId, quantity }) => ({ id: productId, quantity })))}>Recommander <ArrowRight size={15} /></button>}
      </li>)}</ul> : <p className="tige-note">Vous n’avez pas encore de commande sur ce compte.</p>}
      <h3 className="tige-form-title">Mes rappels</h3>
      {data.reminders?.length ? <ul className="tige-account-list">{data.reminders.map((item) => <li key={item.id}>
        <div><strong>{item.label}</strong><p>{localDate(item.date)}</p>{item.emailStatus && <p>{deliveryLabel[item.emailStatus]}</p>}</div>
        <div className="tige-reminder-actions">
          <button type="button" className="tige-text-button" aria-label={`Télécharger le rappel ${item.label}`} onClick={() => saveCalendar(item.label, item.date)}><ArrowDownToLine size={17} /></button>
          <button type="button" className="tige-text-button" onClick={() => void deleteReminder(item.id)}>Retirer</button>
        </div>
      </li>)}</ul> : <p className="tige-note">Aucun rappel enregistré.</p>}
      {data.customer?.hasPassword && data.oauthProviders?.some((provider) => !data.customer?.providers?.includes(provider)) && <section className="tige-providers" aria-label="Associer un compte">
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
      {Boolean(data.oauthProviders?.length) && <section className="tige-providers" aria-label="Connexion avec un autre compte">
        <p className="tige-note">Ou continuez avec</p><div>{data.oauthProviders?.map((provider) =>
          <button type="button" key={provider} disabled={sending} onClick={() => void openProvider(provider)}>{providerName[provider]}</button>)}</div>
      </section>}
    </>)}
    {mode === 'reminder' && <>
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
