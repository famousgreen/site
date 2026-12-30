import { ArrowDown, ArrowRight, ArrowUpRight, Bell, CalendarDays, Check, Flower2, Gift, House, MapPin, Minus, Plus, ReceiptText, Search, ShoppingBag, UserRound, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ShopAccount } from './ShopAccount'
import { ShopBouquet } from './ShopBouquet'
import { ShopCheckout } from './ShopCheckout'
import { shopDelivery, shopPlans, shopProducts } from './shop-catalog'
import type { ShopProduct } from './shop-catalog'
import { euro, photoUrl, shopApi, todayInParis } from './shop-client'
import type { Lines, ShopReminder } from './shop-client'

const storageKey = 'tige-v1-basket'
const noteKey = 'tige-v1-card'
const filterOptions = [
  { id: 'all', name: 'Tous' },
  { id: 'classic', name: 'Les classiques' },
  { id: 'exotic', name: 'Les exotiques' },
] as const
type Filter = (typeof filterOptions)[number]['id']
type Panel = 'basket' | 'account' | 'reminder' | 'subscription' | 'product' | 'notifications' | null
type AccountSection = 'overview' | 'orders' | 'calendar'
type CheckoutResult = { order: { id: string; paymentStatus: string }; checkoutUrl?: string }
type ShopCard = { id: string; title: string; description: string; image: string; label?: string; href?: string }
type CatalogResponse = { products: ShopProduct[]; modes: ('demo' | 'manual' | 'stripe')[]; cards: ShopCard[]; deliveryFee: number }
const occasionWords: Record<string, string> = {
  'rose-poudre': 'anniversaire amour romantique fête des mères merci',
  'plein-soleil': 'anniversaire merci félicitations fête',
  'blanc-matin': 'mariage merci félicitations',
  'hors-piste': 'anniversaire amour félicitations',
  minuit: 'amour anniversaire fête',
}
const searchable = (text: string) => text.toLocaleLowerCase('fr').normalize('NFD').replace(/\p{M}/gu, '')
const parisDate = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'medium' })
const dateLabel = (day: string) => parisDate.format(new Date(`${day}T12:00:00Z`))
const dayDistance = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

function storedNote() {
  try { return (sessionStorage.getItem(noteKey) ?? '').slice(0, 300) } catch { return '' }
}

function storedCart(): Lines {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((line) => typeof line?.id === 'string' && Number.isInteger(line.quantity) && line.quantity > 0 && line.quantity <= 20)
  } catch {
    return []
  }
}

function Modal({ title, children, close, detail = false }: { title: string; children: ReactNode; close: () => void; detail?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => { dialog?.close() }
  }, [])
  return <dialog ref={ref} className={`tige-panel${detail ? ' tige-panel--bouquet' : ''}`} aria-labelledby="tige-panel-title" onCancel={(event) => {
    event.preventDefault()
    close()
  }} onClick={(event) => {
    if (event.target === event.currentTarget) close()
  }}>
    <div className="tige-panel-inner">
      <header className="tige-panel-head">
        <h2 id="tige-panel-title">{title}</h2>
        <button className="tige-icon" type="button" aria-label="Fermer" onClick={close}><X size={23} /></button>
      </header>
      {children}
    </div>
  </dialog>
}

function ProductCard({ product, add, open }: { product: ShopProduct; add: (id: string) => void; open: (p: ShopProduct) => void }) {
  const soldOut = product.available === 0
  return <article className={`tige-card tige-card--${product.id}`}>
    <button className="tige-card-image" type="button" aria-label={`Voir ${product.name}`} onClick={() => open(product)}>
      <img src={photoUrl(product)} alt="" loading="lazy" decoding="async" width="640" height="760" />
      {(soldOut || product.label) && <span className="tige-card-tag">{soldOut ? 'ÉPUISÉ' : product.label}</span>}
      <span className="tige-card-expand"><ArrowUpRight size={18} strokeWidth={1.6} /></span>
    </button>
    <div className="tige-card-info">
      <div>
        <h3><button type="button" onClick={() => open(product)}>{product.name}</button></h3>
        <p>{euro(product.price)}</p>
      </div>
      <button className="tige-add" type="button" aria-label={`Ajouter ${product.name} au panier`} disabled={soldOut} onClick={() => add(product.id)}><Plus size={21} strokeWidth={1.5} /></button>
    </div>
  </article>
}

export default function Shop() {
  const [accountReturn] = useState(() => new URLSearchParams(location.search).get('compte'))
  const [products, setProducts] = useState(shopProducts)
  const [cards, setCards] = useState<ShopCard[]>([])
  const [deliveryFee, setDeliveryFee] = useState(shopDelivery)
  const [checkoutMode, setCheckoutMode] = useState<CatalogResponse['modes'][number] | 'disabled'>('disabled')
  const [cart, setCart] = useState<Lines>(storedCart)
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [exploring, setExploring] = useState(false)
  const [accountSection, setAccountSection] = useState<AccountSection>('overview')
  const [note, setNote] = useState(storedNote)
  const [reminders, setReminders] = useState<ShopReminder[]>([])
  const [reminderRevision, setReminderRevision] = useState(0)
  const [today, setToday] = useState(todayInParis)
  const searchInput = useRef<HTMLInputElement>(null)
  const [panel, setPanel] = useState<Panel>(accountReturn === 'commande' ? 'basket' : accountReturn === 'abonnement' ? 'subscription' : accountReturn ? 'account' : null)
  const [chosen, setChosen] = useState<ShopProduct | null>(null)
  const [plan, setPlan] = useState<(typeof shopPlans)[number]['id']>('mensuel')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState<string>()
  const [ordering, setOrdering] = useState(accountReturn === 'commande')
  const [returnToCheckout, setReturnToCheckout] = useState(false)
  const [sending, setSending] = useState(false)
  const [checkoutKey, setCheckoutKey] = useState(() => crypto.randomUUID())
  const [paymentNotice, setPaymentNotice] = useState(() => new URLSearchParams(location.search).get('checkout'))
  const count = cart.reduce((sum, line) => sum + line.quantity, 0)
  const currentLines = cart.flatMap((line) => {
    const product = products.find((p) => p.id === line.id && p.active)
    return product ? [{ ...line, product }] : []
  })
  const subtotal = currentLines.reduce((sum, line) => sum + line.product.price * line.quantity, 0)
  const terms = searchable(query).trim().split(/\s+/).filter(Boolean)
  const bouquets = products.filter((p) => {
    if (!p.active || p.category === 'market' || (filter !== 'all' && filter !== p.category)) return false
    const text = searchable([p.name, p.description, p.label, occasionWords[p.id]].filter(Boolean).join(' '))
    return terms.every((term) => text.includes(term))
  })
  const market = products.filter((p) => p.active && p.category === 'market')
  const upcoming = reminders.filter((item) => item.date >= today).sort((a, b) => a.date.localeCompare(b.date))
  const next = upcoming[0]
  const days = next && dayDistance(today, next.date)
  const refreshReminders = useCallback(() => setReminderRevision((previous) => previous + 1), [])

  useEffect(() => {
    let active = true
    shopApi<{ reminders: ShopReminder[] }>('/reminders').then((data) => {
      if (active) setReminders(data.reminders)
    }).catch(() => { if (active) setReminders([]) })
    return () => { active = false }
  }, [reminderRevision])

  useEffect(() => {
    const dateTimer = window.setInterval(() => setToday(todayInParis()), 60_000)
    return () => window.clearInterval(dateTimer)
  }, [])

  useEffect(() => {
    if (!accountReturn) return
    const url = new URL(location.href)
    url.searchParams.delete('compte')
    history.replaceState(history.state, '', url.pathname + url.search + url.hash)
  }, [accountReturn])

  useEffect(() => {
    let active = true
    shopApi<CatalogResponse>('/catalog').then((data) => {
      if (!active) return
      setProducts(data.products)
      setCards(data.cards)
      setDeliveryFee(data.deliveryFee)
      setCheckoutMode(data.modes.includes('stripe') ? 'stripe' : data.modes.includes('manual') ? 'manual' : data.modes.includes('demo') ? 'demo' : 'disabled')
    }).catch(() => undefined)
    return () => { active = false }
  }, [])

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(cart)) } catch { /* basket remains usable */ }
  }, [cart])

  useEffect(() => {
    try { if (note) sessionStorage.setItem(noteKey, note); else sessionStorage.removeItem(noteKey) } catch { /* card remains usable */ }
  }, [note])

  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(''), 3400)
    return () => window.clearTimeout(timeout)
  }, [notice])

  useEffect(() => {
    const query = new URLSearchParams(location.search)
    const id = query.get('order')
    if (query.get('checkout') !== 'success' || !id || !/^[a-z0-9-]+$/i.test(id)) return
    let active = true
    const refresh = async () => {
      try {
        const result = await shopApi<CheckoutResult>(`/orders/${encodeURIComponent(id)}`)
        if (active && result.order.paymentStatus === 'paid') setPaymentNotice('paid')
      } catch {
        // A return URL is not a payment confirmation; leave the pending message in place.
      }
    }
    void refresh()
    const interval = window.setInterval(() => { void refresh() }, 5000)
    const timeout = window.setTimeout(() => window.clearInterval(interval), 30000)
    return () => { active = false; window.clearInterval(interval); window.clearTimeout(timeout) }
  }, [])

  const view = (next: Panel) => {
    if (sending) return
    setError('')
    setReceipt(undefined)
    setOrdering(false)
    setReturnToCheckout(false)
    setPanel(next)
  }

  const openAccount = (section: AccountSection = 'overview') => {
    setAccountSection(section)
    view('account')
  }

  const home = () => {
    setFilter('all')
    setQuery('')
    setSearchOpen(false)
    setExploring(false)
    view(null)
  }

  const explore = (search = false) => {
    setExploring(true)
    view(null)
    if (search) setSearchOpen(true)
    requestAnimationFrame(() => {
      document.getElementById('boutique')?.scrollIntoView()
      if (search) searchInput.current?.focus({ preventScroll: true })
    })
  }

  const changeCart = (id: string, delta: number) => {
    setCheckoutKey(crypto.randomUUID())
    setCart((old) => {
      const previous = old.find((line) => line.id === id)?.quantity ?? 0
      const max = Math.min(20, products.find((item) => item.id === id)?.available ?? 20)
      const quantity = Math.min(max, previous + delta)
      return quantity < 1 ? old.filter((line) => line.id !== id)
        : previous === 0 ? [...old, { id, quantity }]
          : old.map((line) => line.id === id ? { id, quantity } : line)
    })
  }

  const add = (id: string) => {
    const product = products.find((p) => p.id === id)
    if (!product || product.available === 0) return
    if ((cart.find((line) => line.id === id)?.quantity ?? 0) >= Math.min(product.available ?? 20, 20)) {
      setNotice('Quantité maximale disponible dans votre panier.')
      return
    }
    changeCart(id, 1)
    setNotice(`${product.name} ajouté au panier`)
  }

  const reorder = (lines: Lines) => {
    const available = lines.filter((line) => products.some((p) => p.id === line.id && p.active && p.available !== 0))
    available.forEach((line) => changeCart(line.id, line.quantity))
    view('basket')
    if (available.length < lines.length) setError('Certaines fleurs de cette commande ne sont plus disponibles.')
  }

  const startCheckout = async () => {
    setError('')
    setSending(true)
    try {
      const { customer } = await shopApi<{ customer: unknown }>('/session')
      if (customer) setOrdering(true)
      else {
        setReturnToCheckout(true)
        setPanel('account')
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'La commande est indisponible.')
    } finally { setSending(false) }
  }

  const placeOrder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (sending || !currentLines.length || checkoutMode === 'disabled') return
    const fields = Object.fromEntries(new FormData(event.currentTarget).entries())
    setNote(String(fields.note ?? '').trim())
    setError('')
    setSending(true)
    try {
      const result = await shopApi<CheckoutResult>('/orders', 'POST', {
        mode: checkoutMode,
        delivery: {
          recipient: fields.name, address: fields.address, postalCode: fields.postcode, date: fields.date, note: fields.note,
          ...(fields.deliveryWindow ? { deliveryWindow: fields.deliveryWindow } : {}),
          ...(fields.surprise === 'true' ? { surprise: true } : {}),
        },
        items: currentLines.map(({ id, quantity }) => ({ productId: id, quantity })),
        idempotencyKey: checkoutKey,
      })
      const payment = result.checkoutUrl
      if (payment) {
        const url = new URL(payment)
        if (url.origin !== 'https://checkout.stripe.com' || url.username || url.password) throw new Error('Lien de paiement indisponible.')
        location.assign(url.href)
        return
      }
      const orderId = result.order?.id
      if (!orderId) throw new Error('La commande n’a pas pu être confirmée.')
      setReceipt(orderId)
      setCart([])
      setNote('')
      setCheckoutKey(crypto.randomUUID())
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'La commande n’a pas pu être envoyée.')
    } finally {
      setSending(false)
    }
  }

  const productCard = (product: ShopProduct) => <ProductCard key={product.id} product={product} add={add} open={(item) => { setChosen(item); view('product') }} />
  const basketSummary = (editable: boolean) => <>
    <ul className="tige-lines">{currentLines.map(({ product, quantity, id }) => <li key={id}>
      <img src={photoUrl(product)} alt="" width="47" height="51" />
      <div><strong>{product.name}</strong><p>{editable ? euro(product.price * quantity) : `${quantity} × ${euro(product.price)}`}</p></div>
      {editable ? <div className="tige-qty">
        <button type="button" aria-label={`Retirer une unité de ${product.name}`} onClick={() => changeCart(id, -1)}><Minus size={15} /></button><span>{quantity}</span>
        <button type="button" aria-label={`Ajouter une unité de ${product.name}`} disabled={quantity >= Math.min(product.available ?? 20, 20)} onClick={() => changeCart(id, 1)}><Plus size={15} /></button>
      </div> : <strong>{euro(product.price * quantity)}</strong>}
    </li>)}</ul>
    <dl className="tige-totals"><div><dt>Sous-total</dt><dd>{euro(subtotal)}</dd></div><div><dt>Livraison Paris</dt><dd>{euro(deliveryFee)}</dd></div><div><dt>Total</dt><dd>{euro(subtotal + deliveryFee)}</dd></div></dl>
  </>
  const sendFlowers = () => currentLines.length ? view('basket') : explore()
  const deliveryNav = <>
    <a href="#accueil" onClick={home} aria-current={!exploring && !panel ? 'page' : undefined}><House size={20} /> <span>Accueil</span></a>
    <button type="button" onClick={() => explore(true)} aria-current={exploring && !panel ? 'page' : undefined}><Search size={20} /> <span>Explorer</span></button>
    <button type="button" className="tige-send-tab" onClick={sendFlowers} aria-current={panel === 'basket' ? 'page' : undefined}><span className="tige-send-mark"><Gift size={21} /></span><span>Envoyer</span></button>
    <button type="button" onClick={() => openAccount('orders')} aria-current={panel === 'account' && accountSection === 'orders' ? 'page' : undefined}><ReceiptText size={20} /> <span>Commandes</span></button>
    <button type="button" onClick={() => openAccount()} aria-current={panel === 'account' && accountSection === 'overview' ? 'page' : undefined}><UserRound size={20} /> <span>Moi</span></button>
  </>

  return <div className="tige">
    <a className="tige-skip" href="#boutique">Aller aux bouquets</a>
    <header className="tige-header" id="accueil">
      <div className="tige-wrap tige-head-layout">
        <div className="tige-head-start">
          <a className="tige-logo" aria-label="Tige, accueil" href="#accueil" onClick={home}><Flower2 size={23} strokeWidth={1.7} aria-hidden="true" />tige<span>.</span></a>
          <div className="tige-location"><MapPin size={16} aria-hidden="true" /><div><span>Livraison à</span><strong>Paris, France</strong></div></div>
        </div>
        <nav className="tige-nav" aria-label="Boutique">{deliveryNav}</nav>
        <div className="tige-actions">
          <button className="tige-icon tige-notifications" type="button" aria-label="Notifications et rappels" onClick={() => view('notifications')}><Bell size={20} strokeWidth={1.7} />{upcoming.length > 0 && <span aria-hidden="true" />}</button>
          <button className="tige-icon tige-basket" type="button" aria-label={`Panier : ${count} article${count !== 1 ? 's' : ''}`} onClick={() => view('basket')}><ShoppingBag size={19} strokeWidth={1.7} /><span aria-hidden="true">{count}</span></button>
        </div>
      </div>
    </header>
    <main>
      {paymentNotice && <div className="tige-payment-note" role="status">{paymentNotice === 'cancelled' ? 'Paiement interrompu. Retrouvez la commande en attente dans votre compte.' : paymentNotice === 'paid' ? 'Paiement confirmé par Stripe. Merci pour votre commande !' : 'Retour de Stripe : consultez votre compte pour suivre la confirmation du paiement.'} <button type="button" aria-label="Fermer le message" onClick={() => setPaymentNotice(null)}><X size={16} /></button></div>}
      <section className="tige-home tige-wrap" aria-labelledby="home-title">
        <h1 id="home-title">À qui voulez-vous<br /><em>faire plaisir ?</em></h1>
        <div className="tige-next-date">
          <div className="tige-next-count" aria-hidden="true">{days === undefined ? <CalendarDays size={23} /> : days === 0 ? <strong>J</strong> : <><strong>{days}</strong><span> {days === 1 ? 'jour' : 'jours'}</span></>}</div>
          <div className="tige-next-copy">
            <p className="tige-eyebrow">{next ? days === 0 ? 'Aujourd’hui' : 'Prochaine date' : 'Les dates qui comptent'}</p>
            <h2>{next?.label ?? 'Une date à retenir ?'}</h2>
            <p>{next ? `${dateLabel(next.date)}${days ? ` · dans ${days} ${days === 1 ? 'jour' : 'jours'}` : ''}` : 'Anniversaire, fête ou juste pour penser à quelqu’un.'}</p>
          </div>
          {next
            ? <button className="tige-next-button" type="button" onClick={sendFlowers}>Envoyer <ArrowRight size={15} /></button>
            : <button className="tige-next-button" type="button" onClick={() => view('reminder')}>Ajouter<span className="tige-visually-hidden"> un rappel</span> <Plus size={16} /></button>}
        </div>
      </section>

      <section className="tige-wrap tige-section tige-bouquets" id="boutique" aria-labelledby="bouquets-title">
        <div className="tige-collections">
          <div className="tige-collections-head">
            <h2>Collections</h2>
            <button type="button" className="tige-icon" aria-label={searchOpen ? 'Fermer la recherche' : 'Rechercher une fleur ou une occasion'} aria-expanded={searchOpen} onClick={() => {
              if (searchOpen) { setSearchOpen(false); setQuery('') }
              else { setSearchOpen(true); requestAnimationFrame(() => searchInput.current?.focus()) }
            }}>{searchOpen ? <X size={19} /> : <Search size={19} />}</button>
          </div>
          <div className="tige-filters" aria-label="Filtrer les bouquets">
            {filterOptions.map((option) => <button key={option.id} type="button" aria-pressed={option.id === filter} onClick={() => setFilter(option.id)}>{option.name}</button>)}
          </div>
          {searchOpen && <label className="tige-search"><Search size={18} aria-hidden="true" /><span className="tige-visually-hidden">Rechercher une fleur ou une occasion</span>
            <input ref={searchInput} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Une fleur, un anniversaire…" />
          </label>}
        </div>
        <div className="tige-fresh-heading">
          <h2 id="bouquets-title">{terms.length ? 'Résultats de recherche' : 'Fraîcheur du jour'}</h2>
          <p><span /> {terms.length ? `${bouquets.length} ${bouquets.length === 1 ? 'bouquet' : 'bouquets'}` : 'Fleurs de saison'}</p>
        </div>
        {bouquets.length ? <div className="tige-grid tige-grid--bouquets">{bouquets.map(productCard)}</div> : <p className="tige-no-results">Aucun bouquet ne correspond. Essayez une autre collection ou une autre recherche.</p>}
        <p className="tige-catalog-note">Photos d’illustration. Les tiges peuvent changer selon les arrivages.</p>
      </section>

      {cards.length > 0 && <section className="tige-wrap tige-section" aria-label="Les nouvelles de l’atelier">
        <div className="tige-grid">
          {cards.map((card) => <article className="tige-editorial-card" key={card.id}>
            {card.image && <img src={photoUrl(card)} alt="" loading="lazy" decoding="async" />}
            <div>{card.label && <p className="tige-kicker">{card.label}</p>}<h3>{card.title}</h3>
              <p>{card.description}</p>
              {card.href && <a className="tige-text-button" href={card.href}>En savoir plus <ArrowUpRight size={16} /></a>}
            </div>
          </article>)}
        </div>
      </section>}

      <section className="tige-market" id="marche" aria-labelledby="marche-title">
        <div className="tige-wrap tige-section">
          <div className="tige-section-head">
            <div><p className="tige-kicker"><span className="tige-kicker-dot" /> À GLISSER DANS LE PANIER</p><h2 id="marche-title">Le petit marché</h2></div>
            <p>Un vase pour les tiges, des macarons pour la table. Le petit plus qui fait plaisir.</p>
          </div>
          <div className="tige-grid">{market.map(productCard)}</div>
        </div>
      </section>

      <section className="tige-wrap tige-section" id="abonnements" aria-labelledby="abonnement-title">
        <div className="tige-split">
          <div className="tige-club">
            <p className="tige-eyebrow"><Flower2 size={15} /> Club Tige</p>
            <h2 id="abonnement-title">Des fleurs, plus souvent.</h2>
            <p>Une sélection de saison tous les mois ou tous les quinze jours.</p>
            <button type="button" className="tige-button" onClick={() => view('subscription')}>Découvrir les formules <ArrowRight size={18} strokeWidth={1.6} /></button>
          </div>
          <div className="tige-calendar" id="rappels">
            <p className="tige-eyebrow"><CalendarDays size={15} /> Calendrier</p>
            <h2>Les dates qui comptent.</h2>
            <p>Retrouvez vos anniversaires et occasions dans un seul calendrier.</p>
            <button type="button" className="tige-text-button" onClick={() => openAccount('calendar')}>Ouvrir mon calendrier <ArrowUpRight size={18} /></button>
          </div>
        </div>
      </section>
    </main>
    <nav className="tige-dock" aria-label="Raccourcis boutique">{deliveryNav}</nav>
    <footer className="tige-footer">
      <div className="tige-wrap">
        <div className="tige-footer-main">
          <div><a className="tige-logo" href="#accueil" aria-label="Tige, retour à l’accueil">tige<span>.</span></a><p>Un atelier floral à Paris.</p></div>
          <nav aria-label="Liens de pied de page"><a href="#boutique">Les bouquets</a><a href="#marche">Le petit marché</a><a href="#abonnements">Le Club Tige</a><button type="button" onClick={() => openAccount()}>Mon compte</button></nav>
          <a className="tige-footer-top" href="#accueil" aria-label="Retour en haut"><ArrowDown size={20} /></a>
        </div>
        <p className="tige-footer-meta">TIGE · ATELIER FLORAL · PARIS</p>
      </div>
    </footer>
    <div className="tige-live" role="status">{notice && <span><Check size={17} /> {notice}</span>}</div>
    {panel === 'product' && chosen && <Modal key="product" detail title={chosen.name} close={() => view(null)}>
      <ShopBouquet product={chosen} extras={market.filter((item) => item.available !== 0)} note={note} saveNote={setNote} add={(id, selected) => {
        add(id)
        selected.forEach((extra) => changeCart(extra, 1))
        view('basket')
      }} />
    </Modal>}
    {panel === 'basket' && <Modal key="basket" title={receipt ? 'Merci !' : ordering ? 'Livraison et paiement' : 'Votre panier'} close={() => view(null)}>
      {receipt ? <div className="tige-empty"><Check size={35} strokeWidth={1.3} /><p>{checkoutMode === 'demo' ? 'Commande de démonstration reçue. Aucun paiement ni livraison.' : 'Commande reçue. Aucun paiement en ligne n’a été prélevé.'}</p><p className="tige-note">Référence : {receipt}</p><button className="tige-button" type="button" onClick={() => view(null)}>Retour aux fleurs <ArrowRight size={16} /></button></div>
        : currentLines.length === 0 ? <div className="tige-empty"><ShoppingBag size={35} strokeWidth={1.25} /><p>Il n’y a pas encore de fleurs dans votre panier.</p><button className="tige-button" type="button" onClick={() => explore()}>Voir les bouquets <ArrowRight size={16} /></button>{cart.length > 0 && <button className="tige-text-button" type="button" onClick={() => { setCart([]); setNote('') }}>Retirer les articles indisponibles</button>}</div>
          : <>
            {currentLines.length < cart.length && <p className="tige-note">Les articles devenus indisponibles ne seront pas commandés.</p>}
            {ordering ? <ShopCheckout mode={checkoutMode} sending={sending} onSubmit={placeOrder} onBack={() => setOrdering(false)} summary={basketSummary(false)} initialNote={note} /> : <>
              {basketSummary(true)}
              {note && <p className="tige-note">Une carte est jointe. Vous pouvez la relire à l’étape suivante.</p>}
              <button className="tige-button tige-wide" type="button" disabled={sending || checkoutMode === 'disabled'} onClick={() => void startCheckout()}>Continuer vers la livraison <ArrowRight size={18} /></button>
              {checkoutMode === 'disabled' && <p className="tige-note">Les commandes ne sont pas ouvertes pour le moment.</p>}
            </>}
          </>}
      {error && <p className="tige-error" role="alert">{error}</p>}
    </Modal>}
    {panel === 'notifications' && <Modal key="notifications" title="Notifications" close={() => view(null)}>
      <section className="tige-notification-list" aria-labelledby="upcoming-title">
        <h3 id="upcoming-title">Vos prochaines dates</h3>
        {upcoming.length ? <ul>
          {upcoming.slice(0, 5).map((item) => <li key={item.id}><CalendarDays size={20} /><div><strong>{item.label}</strong><p>{dateLabel(item.date)}</p></div></li>)}
        </ul> : <p>Aucune date à venir ici. Ajoutez un rappel ou connectez-vous pour retrouver les dates déjà enregistrées.</p>}
        <button type="button" className="tige-button" onClick={() => openAccount('calendar')}>Ouvrir mon calendrier <ArrowRight size={17} /></button>
      </section>
    </Modal>}
    {(panel === 'account' || panel === 'reminder' || panel === 'subscription') && <Modal key={`${panel}-${accountSection}`} title={panel === 'account' ? accountSection === 'orders' ? 'Mes commandes' : accountSection === 'calendar' ? 'Mon calendrier' : 'Mon compte' : panel === 'reminder' ? 'Ajouter un rappel' : 'Le Club Tige'} close={() => view(null)}>
      {returnToCheckout && <p>Connectez-vous ou créez un compte pour continuer votre commande.</p>}
      {panel === 'account' && accountReturn === 'associer' && <p>Ce compte n’a pas pu être associé. Si vous avez déjà un compte Tige, connectez-vous par mot de passe puis associez Google ou Apple dans votre compte.</p>}
      {panel === 'account' && accountReturn === 'erreur' && <p>La connexion n’a pas abouti. Réessayez ou utilisez votre mot de passe Tige.</p>}
      {panel === 'account' && accountReturn === 'annule' && <p>La connexion a été annulée.</p>}
      <ShopAccount mode={panel} section={accountSection} plan={plan} setPlan={setPlan} reorder={reorder} onReminderChange={refreshReminders} onOpenReminder={() => view('reminder')} onSignOut={() => setNote('')} onAuthenticated={returnToCheckout ? () => { refreshReminders(); setReturnToCheckout(false); setPanel('basket'); setOrdering(true) } : undefined} />
    </Modal>}
  </div>
}
