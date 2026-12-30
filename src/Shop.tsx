import { ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, Bell, CalendarDays, Check, Flower2, Gift, House, MapPin, Minus, Plus, ReceiptText, Search, ShoppingBag, Trash2, UserRound, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ShopAccount } from './ShopAccount'
import { ShopBouquet } from './ShopBouquet'
import { ShopCheckout } from './ShopCheckout'
import type { CheckoutDelivery, CheckoutDraft } from './ShopCheckout'
import { shopDelivery, shopPlans, shopProducts } from './shop-catalog'
import type { ShopProduct } from './shop-catalog'
import { shopCart, useShopCart } from './shop-cart'
import { euro, hostedShopDemo, photoUrl, shopApi, todayInParis } from './shop-client'
import type { Lines, ShopReminder } from './shop-client'

const noteKey = 'tige-v1-card'
const paymentKey = 'tige-v1-checkout:'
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
type CatalogResponse = { products: ShopProduct[]; modes: ('demo' | 'manual' | 'stripe')[]; cards: ShopCard[]; deliveryFee: number; photoReviewModes?: ('demo' | 'manual' | 'stripe')[] }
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
  if (hostedShopDemo) return ''
  try { return (sessionStorage.getItem(noteKey) ?? '').slice(0, 300) } catch { return '' }
}

const stockLimit = (product?: ShopProduct) => product?.active ? Math.min(20, product.available ?? 20) : 0
const family = (product: ShopProduct) => product.familyId ?? product.id
const productName = (product: ShopProduct) => product.sizeLabel && !product.familyId ? `${product.name} · ${product.sizeLabel}` : product.name

function Modal({ title, children, close, detail = false, back, busy = false }: {
  title: string; children: ReactNode; close: () => void; detail?: boolean; back?: () => void; busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => { dialog?.close() }
  }, [])
  return <dialog ref={ref} className={`tige-panel${detail ? ' tige-panel--bouquet' : ''}${back ? ' tige-panel--checkout' : ''}`} aria-labelledby="tige-panel-title" onCancel={(event) => {
    event.preventDefault()
    close()
  }} onClick={(event) => {
    if (event.target === event.currentTarget) close()
  }}>
    <div className="tige-panel-inner">
      <header className="tige-panel-head">
        {back && <button className="tige-icon" type="button" disabled={busy} aria-label="Retour au panier" onClick={back}><ArrowLeft size={20} /></button>}
        <h2 id="tige-panel-title">{title}</h2>
        <button className="tige-icon" type="button" disabled={busy} aria-label="Fermer" onClick={close}><X size={23} /></button>
      </header>
      {children}
    </div>
  </dialog>
}

function ProductCard({ product, variants, add, open, eager }: { product: ShopProduct; variants: ShopProduct[]; add: (id: string) => void; open: (p: ShopProduct) => void; eager?: boolean }) {
  const isBouquet = product.category !== 'market'
  const available = variants.filter((item) => stockLimit(item) > 0)
  const soldOut = available.length === 0
  const price = Math.min(...(available.length ? available : variants).map((item) => item.price))
  return <article className={`tige-card tige-card--${product.id}`}>
    <button className="tige-card-image" type="button" aria-label={`Voir ${product.name}`} onClick={() => open(product)}>
      <img src={photoUrl(product)} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" width="640" height="760" />
      {(soldOut || product.label) && <span className="tige-card-tag">{soldOut ? 'ÉPUISÉ' : product.label}</span>}
      <span className="tige-card-expand"><ArrowUpRight size={18} strokeWidth={1.6} /></span>
    </button>
    <div className="tige-card-info">
      <div>
        <h3><button type="button" onClick={() => open(product)}>{product.name}</button></h3>
        <p>{variants.length > 1 ? 'Dès ' : ''}{euro(price)}</p>
      </div>
      <button className="tige-add" type="button" aria-label={isBouquet ? `Composer ${product.name}` : `Ajouter ${product.name} au panier`} disabled={!isBouquet && soldOut} onClick={() => isBouquet ? open(product) : add(product.id)}><Plus size={21} strokeWidth={1.5} /></button>
    </div>
  </article>
}

export default function Shop() {
  const [accountReturn] = useState(() => hostedShopDemo ? null : new URLSearchParams(location.search).get('compte'))
  const [products, setProducts] = useState(shopProducts)
  const [cards, setCards] = useState<ShopCard[]>([])
  const [deliveryFee, setDeliveryFee] = useState(shopDelivery)
  const [photoReviewModes, setPhotoReviewModes] = useState<NonNullable<CatalogResponse['photoReviewModes']>>([])
  const [catalogReady, setCatalogReady] = useState(false)
  const [checkoutMode, setCheckoutMode] = useState<CatalogResponse['modes'][number] | 'disabled'>('disabled')
  const { lines: cart, revision: cartRevision } = useShopCart()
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
  const [chosenId, setChosenId] = useState<string>()
  const [plan, setPlan] = useState<(typeof shopPlans)[number]['id']>('mensuel')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState<string>()
  const [ordering, setOrdering] = useState(accountReturn === 'commande')
  const [checkoutDraft, setCheckoutDraft] = useState<CheckoutDraft>({})
  const [returnToCheckout, setReturnToCheckout] = useState(false)
  const [sending, setSending] = useState(false)
  const checkoutRequest = useRef<{ payload: string; key: string } | undefined>(undefined)
  const [paymentNotice, setPaymentNotice] = useState(() => hostedShopDemo ? null : new URLSearchParams(location.search).get('checkout'))
  const count = cart.reduce((sum, line) => sum + line.quantity, 0)
  const findProduct = (id: string) => products.find((item) => item.id === id && item.active)
  const currentLines = cart.map((line) => ({ ...line, product: findProduct(line.id) }))
  const unavailable = catalogReady && currentLines.some(({ quantity, product }) => quantity > stockLimit(product))
  const subtotal = currentLines.reduce((sum, line) => sum + (line.product?.price ?? 0) * line.quantity, 0)
  const terms = searchable(query).trim().split(/\s+/).filter(Boolean)
  const families = new Map<string, ShopProduct[]>()
  for (const product of products.filter((item) => item.active)) {
    const key = family(product)
    if (!families.has(key)) families.set(key, [])
    families.get(key)!.push(product)
  }
  const getVariants = (product: ShopProduct) => families.get(family(product)) ?? [product]
  const bouquets = Array.from(families.entries()).map(([key, variants]) => variants.find((item) => item.id === key) ?? variants[0]).filter((p) => {
    if (p.category === 'market' || (filter !== 'all' && filter !== p.category)) return false
    const text = searchable([p.name, p.description, p.label, occasionWords[family(p)]].filter(Boolean).join(' '))
    return terms.every((term) => text.includes(term))
  })
  const chosen = chosenId ? findProduct(chosenId) ?? families.get(chosenId)?.[0] : undefined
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

  const applyCatalog = useCallback((data: CatalogResponse) => {
    setProducts(data.products)
    setCards(data.cards)
    setDeliveryFee(data.deliveryFee)
    setPhotoReviewModes(data.photoReviewModes ?? [])
    setCatalogReady(true)
    setCheckoutMode(data.modes.includes('stripe') ? 'stripe' : data.modes.includes('manual') ? 'manual' : data.modes.includes('demo') ? 'demo' : 'disabled')
  }, [])
  const refreshCatalog = useCallback(() => shopApi<CatalogResponse>('/catalog').then(applyCatalog), [applyCatalog])

  useEffect(() => {
    let active = true
    void shopApi<CatalogResponse>('/catalog').then((data) => { if (active) applyCatalog(data) }).catch(() => undefined)
    return () => { active = false }
  }, [applyCatalog])

  useEffect(() => {
    if (hostedShopDemo) return
    try { if (note) sessionStorage.setItem(noteKey, note); else sessionStorage.removeItem(noteKey) } catch { /* card remains usable */ }
  }, [note])

  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(''), 3400)
    return () => window.clearTimeout(timeout)
  }, [notice])

  useEffect(() => {
    if (hostedShopDemo) return
    const query = new URLSearchParams(location.search)
    const id = query.get('order')
    if (query.get('checkout') !== 'success' || !id || !/^[a-z0-9-]+$/i.test(id)) return
    let active = true
    const refresh = async () => {
      try {
        const result = await shopApi<CheckoutResult>(`/orders/${encodeURIComponent(id)}`)
        if (active && result.order.paymentStatus === 'paid') {
          setPaymentNotice('paid')
          try {
            const key = `${paymentKey}${id}`
            const revision = sessionStorage.getItem(key)
            if (revision && shopCart.clearIfRevision(revision)) setNote('')
            sessionStorage.removeItem(key)
          } catch { /* Leave a cart intact if its original revision is not accessible. */ }
          void refreshCatalog().catch(() => undefined)
          window.clearInterval(interval)
        }
      } catch {
        // A return URL is not a payment confirmation; leave the pending message in place.
      }
    }
    void refresh()
    const interval = window.setInterval(() => { void refresh() }, 5000)
    const timeout = window.setTimeout(() => window.clearInterval(interval), 30000)
    return () => { active = false; window.clearInterval(interval); window.clearTimeout(timeout) }
  }, [refreshCatalog])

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

  const remaining = (id: string) => catalogReady
    ? Math.max(0, stockLimit(findProduct(id)) - (cart.find((line) => line.id === id)?.quantity ?? 0)) : 0

  const addLines = (lines: Lines) => {
    if (!catalogReady) return 'Les disponibilités n’ont pas pu être vérifiées. Réessayez dans un instant.'
    let problem: string | undefined
    shopCart.mutate((old) => {
      const next = new Map(old.map(({ id, quantity }) => [id, quantity]))
      for (const { id, quantity } of lines) {
        const product = findProduct(id)
        const total = (next.get(id) ?? 0) + quantity
        if (!product || total > stockLimit(product)) {
          problem = product ? `Quantité indisponible : ${productName(product)}. Vérifiez votre panier.` : 'Un article n’est plus disponible.'
          return old
        }
        next.set(id, total)
      }
      if (next.size > 30) {
        problem = 'Le panier accepte au maximum 30 articles différents.'
        return old
      }
      return [...next].map(([id, quantity]) => ({ id, quantity }))
    })
    return problem
  }

  const changeCart = (id: string, delta: number) => {
    setError('')
    if (delta > 0) {
      setError(addLines([{ id, quantity: delta }]) ?? '')
      return
    }
    shopCart.mutate((old) => old.flatMap((line) => line.id !== id ? [line]
      : line.quantity + delta > 0 ? [{ id, quantity: line.quantity + delta }] : []))
  }

  const add = (id: string) => {
    const problem = addLines([{ id, quantity: 1 }])
    setNotice(problem ?? `${findProduct(id)?.name} ajouté au panier`)
    if (problem && !catalogReady) void refreshCatalog().catch(() => undefined)
  }

  const reorder = (lines: Lines) => {
    const problem = addLines(lines)
    view('basket')
    if (problem) setError(`La commande précédente n’a pas été ajoutée. ${problem}`)
  }

  const startCheckout = async () => {
    setError('')
    setSending(true)
    try {
      await refreshCatalog()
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

  const placeOrder = async (delivery: CheckoutDelivery) => {
    const submitted = shopCart.getSnapshot()
    if (sending || !submitted.lines.length || checkoutMode === 'disabled') return
    if (submitted.revision !== cartRevision) {
      setError('Le panier a changé dans un autre onglet. Vérifiez le récapitulatif.')
      return
    }
    if (submitted.lines.some(({ id, quantity }) => quantity > stockLimit(findProduct(id)))) {
      setError('Vérifiez les quantités disponibles dans votre panier.')
      return
    }
    setError('')
    setSending(true)
    const payload = {
      mode: checkoutMode,
      delivery,
      items: submitted.lines.map(({ id, quantity }) => ({ productId: id, quantity })),
    }
    const fingerprint = JSON.stringify([submitted.revision, payload])
    if (checkoutRequest.current?.payload !== fingerprint) checkoutRequest.current = { payload: fingerprint, key: crypto.randomUUID() }
    try {
      const result = await shopApi<CheckoutResult>('/orders', 'POST', { ...payload, idempotencyKey: checkoutRequest.current.key })
      const orderId = result.order?.id
      if (!orderId) throw new Error('La commande n’a pas pu être confirmée.')
      const payment = result.checkoutUrl
      if (payment) {
        const url = new URL(payment)
        if (url.origin !== 'https://checkout.stripe.com' || url.username || url.password) throw new Error('Lien de paiement indisponible.')
        try { sessionStorage.setItem(`${paymentKey}${orderId}`, submitted.revision) } catch { /* Keep cart intact on return. */ }
        location.assign(url.href)
        return
      }
      if (checkoutMode === 'stripe' && result.order.paymentStatus !== 'paid') throw new Error('Retrouvez votre commande et son statut dans votre compte.')
      setReceipt(orderId)
      if (shopCart.clearIfRevision(submitted.revision)) setNote('')
      setCheckoutDraft({})
      checkoutRequest.current = undefined
      void refreshCatalog().catch(() => undefined)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'La commande n’a pas pu être envoyée.')
      void refreshCatalog().catch(() => undefined)
    } finally {
      setSending(false)
    }
  }

  const productCard = (product: ShopProduct, index: number) => <ProductCard key={family(product)} product={product} variants={getVariants(product)} add={add} eager={product.category !== 'market' && index < 3} open={(item) => { setChosenId(family(item)); view('product') }} />
  const basketSummary = (editable: boolean) => <>
    <ul className="tige-lines">{currentLines.map(({ product, quantity, id }) => {
      const name = product ? productName(product) : `Article ${id}`
      const max = stockLimit(product)
      return <li key={id}>
        {product ? <img src={photoUrl(product)} alt="" width="47" height="51" /> : <span className="tige-unavailable-thumb"><ShoppingBag size={18} /></span>}
        <div><strong>{name}</strong>
          {catalogReady && quantity > max ? <p>{max ? `Stock restant : ${max}` : 'Indisponible'}</p>
            : product && <p>{editable ? euro(product.price * quantity) : `${quantity} × ${euro(product.price)}`}</p>}
          {editable && <button className="tige-line-remove" type="button" aria-label={`Supprimer ${name} du panier`} onClick={() => changeCart(id, -quantity)}><Trash2 size={12} /> Retirer</button>}
        </div>
        {editable && product ? <div className="tige-qty">
          <button type="button" aria-label={`Retirer une unité de ${name}`} onClick={() => changeCart(id, -1)}><Minus size={15} /></button><span>{quantity}</span>
          <button type="button" aria-label={`Ajouter une unité de ${name}`} disabled={!catalogReady || quantity >= max} onClick={() => changeCart(id, 1)}><Plus size={15} /></button>
        </div> : !editable && product && <strong>{euro(product.price * quantity)}</strong>}
      </li>
    })}</ul>
    <dl className="tige-totals">
      {!editable && note && <div><dt>Carte personnalisée</dt><dd>Offerte</dd></div>}
      <div><dt>Sous-total</dt><dd>{euro(subtotal)}</dd></div><div><dt>Livraison Paris</dt><dd>{euro(deliveryFee)}</dd></div><div><dt>Total</dt><dd>{euro(subtotal + deliveryFee)}</dd></div>
    </dl>
  </>
  const showingCheckout = ordering && catalogReady && !unavailable && checkoutMode !== 'disabled' && cart.length > 0 && !receipt
  const photoAvailable = checkoutMode !== 'disabled' && photoReviewModes.includes(checkoutMode)
    && currentLines.some(({ product }) => product && product.category !== 'market')
  const sendFlowers = () => cart.length ? view('basket') : explore()
  const deliveryNav = <>
    <a href="#accueil" onClick={home} aria-current={!exploring && !panel ? 'page' : undefined}><House size={20} /> <span>Accueil</span></a>
    <button type="button" onClick={() => explore(true)} aria-current={exploring && !panel ? 'page' : undefined}><Search size={20} /> <span>Explorer</span></button>
    <button type="button" className="tige-send-tab" onClick={() => view('basket')} aria-current={panel === 'basket' ? 'page' : undefined}><span className="tige-send-mark"><Gift size={21} /></span><span>Envoyer</span></button>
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
      {hostedShopDemo && <aside className="tige-wrap tige-hosted-disclosure" aria-label="Mode de démonstration">
        <strong>Vitrine de démonstration</strong>
        <span>Composez et simulez une commande dans cet onglet. Aucun paiement, aucun envoi : n’utilisez pas de vraies coordonnées.</span>
      </aside>}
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
          <nav aria-label="Liens de pied de page"><a href="#boutique">Les bouquets</a><a href="#marche">Le petit marché</a><a href="#abonnements">Le Club Tige</a><button type="button" onClick={() => openAccount()}>Mon compte</button>{hostedShopDemo && <a href="/credits.txt">Crédits photos</a>}</nav>
          <a className="tige-footer-top" href="#accueil" aria-label="Retour en haut"><ArrowDown size={20} /></a>
        </div>
        <p className="tige-footer-meta">TIGE · ATELIER FLORAL · PARIS</p>
      </div>
    </footer>
    <div className="tige-live" role="status">{notice && <span><Check size={17} /> {notice}</span>}</div>
    {panel === 'product' && <Modal key="product" detail title={chosen?.name ?? 'Bouquet indisponible'} close={() => view(null)}>
      {chosen ? <ShopBouquet product={chosen} variants={getVariants(chosen)} extras={market} remaining={remaining} note={note} saveNote={setNote} add={(id, selected, newNote) => {
        const problem = addLines([id, ...selected].map((id) => ({ id, quantity: 1 })))
        if (problem) return problem
        if (newNote !== undefined) setNote(newNote)
        view('basket')
      }} /> : <p className="tige-note">Ce bouquet n’est plus au catalogue.</p>}
    </Modal>}
    {panel === 'basket' && <Modal key={showingCheckout ? 'checkout' : 'basket'} title={receipt ? 'Merci !' : showingCheckout ? 'Livraison et paiement' : 'Votre panier'} close={() => view(null)}
      busy={sending} back={showingCheckout ? () => { setOrdering(false); setError('') } : undefined}>
      {receipt ? <div className="tige-empty"><Check size={35} strokeWidth={1.3} /><p>{hostedShopDemo ? 'Simulation enregistrée dans cet onglet. Aucun paiement ni livraison.' : checkoutMode === 'demo' ? 'Commande de démonstration reçue. Aucun paiement ni livraison.' : checkoutMode === 'stripe' ? 'Paiement confirmé par Stripe.' : 'Commande reçue. Aucun paiement en ligne n’a été prélevé.'}</p><p className="tige-note">Référence : {receipt}</p><button className="tige-button" type="button" onClick={() => view(null)}>Retour aux fleurs <ArrowRight size={16} /></button></div>
        : !cart.length ? <div className="tige-empty"><ShoppingBag size={35} strokeWidth={1.25} /><p>Il n’y a pas encore d’article dans votre panier.</p><button className="tige-button" type="button" onClick={() => explore()}>Voir les bouquets <ArrowRight size={16} /></button></div>
          : <>
            {unavailable && <p className="tige-error" role="status">Une quantité a changé. Modifiez le panier avant de commander.</p>}
            {showingCheckout ? <ShopCheckout mode={checkoutMode} sending={sending} onSubmit={(delivery) => void placeOrder(delivery)}
              draft={checkoutDraft} onDraft={setCheckoutDraft} summary={basketSummary(false)} total={subtotal + deliveryFee} note={note}
              onNote={setNote} error={error} photoAvailable={photoAvailable} /> : <>
              {basketSummary(true)}
              <details className="tige-basket-note">
                <summary>{note ? 'Modifier le message de la carte' : 'Ajouter un message à la carte'}</summary>
                <div className="tige-form"><label>Message de votre carte<textarea maxLength={300} rows={3} value={note} onChange={(event) => setNote(event.target.value)} /></label>
                  {note && <button type="button" className="tige-text-button" onClick={() => setNote('')}>Effacer le message</button>}
                </div>
              </details>
              <button className="tige-button tige-wide" type="button" disabled={sending || !catalogReady || unavailable || checkoutMode === 'disabled'} onClick={() => void startCheckout()}>Continuer vers la livraison <ArrowRight size={18} /></button>
              {checkoutMode === 'disabled' && <p className="tige-note">Les commandes ne sont pas ouvertes pour le moment.</p>}
            </>}
          </>}
      {error && !showingCheckout && <p className="tige-error" role="alert">{error}</p>}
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
      <ShopAccount mode={panel} section={accountSection} plan={plan} setPlan={setPlan} reorder={reorder} onReminderChange={refreshReminders} onOpenReminder={() => view('reminder')} onSignOut={() => { setNote(''); setCheckoutDraft({}) }} onAuthenticated={returnToCheckout ? () => { refreshReminders(); setReturnToCheckout(false); setPanel('basket'); setOrdering(true) } : undefined} />
    </Modal>}
  </div>
}
