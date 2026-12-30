import { ArrowDown, ArrowDownRight, ArrowRight, ArrowUpRight, CalendarDays, Check, Flower2, Leaf, MapPin, Minus, Plus, ShoppingBag, Sprout, Truck, UserRound, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ShopAccount } from './ShopAccount'
import { shopDelivery, shopPlans, shopProducts } from './shop-catalog'
import type { ShopProduct } from './shop-catalog'
import { catalogImage, euro, photoUrl, shopApi, todayInParis } from './shop-client'
import type { Lines } from './shop-client'

const storageKey = 'tige-v1-basket'
const filterOptions = [
  { id: 'all', name: 'Tous les bouquets' },
  { id: 'classic', name: 'Les classiques' },
  { id: 'exotic', name: 'Les exotiques' },
] as const
type Filter = (typeof filterOptions)[number]['id']
type Panel = 'basket' | 'account' | 'reminder' | 'subscription' | 'product' | null
type CheckoutResult = { order: { id: string; paymentStatus: string }; checkoutUrl?: string }
type ShopCard = { id: string; title: string; description: string; image: string; label?: string; href?: string }
type CatalogResponse = { products: ShopProduct[]; modes: ('demo' | 'manual' | 'stripe')[]; cards: ShopCard[]; deliveryFee: number }

function storedCart(): Lines {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((line) => typeof line?.id === 'string' && Number.isInteger(line.quantity) && line.quantity > 0 && line.quantity <= 20)
  } catch {
    return []
  }
}

function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => { dialog?.close() }
  }, [])
  return <dialog ref={ref} className="tige-panel" aria-labelledby="tige-panel-title" onCancel={(event) => {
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
  const bouquets = products.filter((p) => p.active && p.category !== 'market' && (filter === 'all' || filter === p.category))
  const market = products.filter((p) => p.active && p.category === 'market')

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
    setError('')
    setSending(true)
    try {
      const result = await shopApi<CheckoutResult>('/orders', 'POST', {
        mode: checkoutMode,
        delivery: { recipient: fields.name, address: fields.address, postalCode: fields.postcode, date: fields.date, note: fields.note },
        items: currentLines.map(({ id, quantity }) => ({ productId: id, quantity })),
        idempotencyKey: checkoutKey,
      })
      const payment = result.checkoutUrl
      if (payment) {
        const url = new URL(payment)
        if (url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com') throw new Error('Lien de paiement indisponible.')
        location.assign(url.href)
        return
      }
      const orderId = result.order?.id
      if (!orderId) throw new Error('La commande n’a pas pu être confirmée.')
      setReceipt(orderId)
      setCart([])
      setCheckoutKey(crypto.randomUUID())
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'La commande n’a pas pu être envoyée.')
    } finally {
      setSending(false)
    }
  }

  const productCard = (product: ShopProduct) => <ProductCard key={product.id} product={product} add={add} open={(item) => { setChosen(item); view('product') }} />

  return <div className="tige">
    <a className="tige-skip" href="#boutique">Aller aux bouquets</a>
    <header className="tige-header">
      <div className="tige-wrap tige-head-layout">
        <a className="tige-logo" aria-label="Tige, accueil" href="#accueil"><Flower2 size={26} strokeWidth={1.5} aria-hidden="true" />tige<span>.</span></a>
        <nav className="tige-nav" aria-label="Boutique">
          <a href="#boutique">Bouquets</a><a href="#marche">Petit marché</a><a href="#abonnements">Abonnements</a>
        </nav>
        <div className="tige-actions">
          <button className="tige-icon" type="button" aria-label="Mon compte" onClick={() => view('account')}><UserRound size={20} strokeWidth={1.55} /></button>
          <button className="tige-icon tige-basket" type="button" aria-label={`Panier : ${count} article${count !== 1 ? 's' : ''}`} onClick={() => view('basket')}><ShoppingBag size={20} strokeWidth={1.55} /><span aria-hidden="true">{count}</span></button>
        </div>
      </div>
    </header>
    <main id="accueil">
      {paymentNotice && <div className="tige-payment-note" role="status">{paymentNotice === 'cancelled' ? 'Paiement interrompu. Retrouvez la commande en attente dans votre compte.' : paymentNotice === 'paid' ? 'Paiement confirmé par Stripe. Merci pour votre commande !' : 'Retour de Stripe : consultez votre compte pour suivre la confirmation du paiement.'} <button type="button" aria-label="Fermer le message" onClick={() => setPaymentNotice(null)}><X size={16} /></button></div>}
      <section className="tige-hero tige-wrap" aria-labelledby="hero-title">
        <div className="tige-hero-copy">
          <p className="tige-kicker"><MapPin size={14} strokeWidth={1.6} aria-hidden="true" /> ATELIER FLORAL À PARIS</p>
          <h1 id="hero-title">Le dire avec<br /><em>des fleurs.</em></h1>
          <p>Des bouquets de saison et des compositions singulières, préparés à la main et livrés à Paris.</p>
          <a className="tige-button" href="#boutique">Découvrir les bouquets <ArrowDownRight size={17} strokeWidth={1.6} /></a>
        </div>
        <figure className="tige-hero-photo">
          <div className="tige-hero-orbit" aria-hidden="true" />
          <img src={catalogImage('hero-cutout')} alt="Anthurium corail sur une tige diagonale" width="616" height="678" fetchPriority="high" />
          <figcaption className="tige-hero-caption">
            <div className="tige-hero-cap-icon"><Flower2 size={23} strokeWidth={1.4} aria-hidden="true" /></div>
            <div><p className="tige-kicker">LA FLEUR À DÉCOUVRIR</p><p>L’anthurium</p></div>
            <a href="#boutique" aria-label="Découvrir les fleurs de Tige"><ArrowUpRight size={18} strokeWidth={1.65} /></a>
          </figcaption>
        </figure>
      </section>
      <div className="tige-wrap tige-promises" aria-label="Les engagements de Tige">
        <span><Leaf size={17} strokeWidth={1.5} /> Fleurs de saison</span>
        <span><Sprout size={17} strokeWidth={1.5} /> Chaque bouquet est unique</span>
        <span><Truck size={18} strokeWidth={1.45} /> Livraison à Paris</span>
      </div>

      <section className="tige-wrap tige-section" id="boutique" aria-labelledby="bouquets-title">
        <div className="tige-section-head">
          <div><p className="tige-kicker"><span className="tige-kicker-dot" /> LA BOUTIQUE</p><h2 id="bouquets-title">Les bouquets du moment</h2></div>
          <div className="tige-filters" aria-label="Filtrer les bouquets">
            {filterOptions.map((option) => <button key={option.id} type="button" aria-pressed={option.id === filter} onClick={() => setFilter(option.id)}>{option.name}</button>)}
          </div>
        </div>
        {bouquets.length ? <div className="tige-grid">{bouquets.map(productCard)}</div> : <p>Aucun bouquet dans cette collection pour le moment.</p>}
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

      <section className="tige-wrap tige-workshop" aria-labelledby="atelier-title">
        <img src={catalogImage('studio')} alt="Fleurs, feuillages et outils sur une table de fleuriste" loading="lazy" decoding="async" width="860" height="640" />
        <div>
          <p className="tige-kicker"><span className="tige-kicker-dot" /> À LA TABLE DE L’ATELIER</p>
          <h2 id="atelier-title">Le bouquet suit<br />la saison.</h2>
          <p>Les arrivages décident de la palette. Nous gardons l’esprit de la composition et laissons les plus belles tiges du moment trouver leur place.</p>
        </div>
      </section>

      <section className="tige-wrap tige-section" id="abonnements" aria-labelledby="abonnement-title">
        <div className="tige-split">
          <div className="tige-club">
            <p className="tige-kicker"><span className="tige-kicker-dot" /> LE CLUB TIGE</p>
            <h2 id="abonnement-title">Des fleurs,<br /><em>plus souvent.</em></h2>
            <p>Douze fois par an ou tous les quinze jours : choisissez le rythme, l’atelier choisit les fleurs de saison.</p>
            <button type="button" className="tige-button" onClick={() => view('subscription')}>Découvrir les formules <ArrowRight size={18} strokeWidth={1.6} /></button>
          </div>
          <div className="tige-calendar" id="rappels">
            <CalendarDays size={41} strokeWidth={1.2} />
            <h2>Les dates qui comptent.</h2>
            <p>Retenez un anniversaire ou une date importante avec un rappel dans votre calendrier ou par e-mail.</p>
            <button type="button" className="tige-text-button" onClick={() => view('reminder')}>Ajouter un rappel <ArrowUpRight size={18} /></button>
          </div>
        </div>
      </section>
    </main>
    <nav className="tige-dock" aria-label="Raccourcis boutique">
      <a href="#boutique"><Flower2 size={21} strokeWidth={1.6} />Bouquets</a>
      <a href="#marche"><ShoppingBag size={21} strokeWidth={1.6} />Petit marché</a>
      <button type="button" onClick={() => view('reminder')}><CalendarDays size={21} strokeWidth={1.6} />Rappels</button>
    </nav>
    <footer className="tige-footer">
      <div className="tige-wrap">
        <div className="tige-footer-main">
          <div><a className="tige-logo" href="#accueil" aria-label="Tige, retour à l’accueil">tige<span>.</span></a><p>Un atelier floral à Paris.</p></div>
          <nav aria-label="Liens de pied de page"><a href="#boutique">Les bouquets</a><a href="#marche">Le petit marché</a><a href="#abonnements">Le Club Tige</a><button type="button" onClick={() => view('account')}>Mon compte</button></nav>
          <a className="tige-footer-top" href="#accueil" aria-label="Retour en haut"><ArrowDown size={20} /></a>
        </div>
        <p className="tige-footer-meta">TIGE · ATELIER FLORAL · PARIS</p>
      </div>
    </footer>
    <div className="tige-live" role="status">{notice && <span><Check size={17} /> {notice}</span>}</div>
    {panel === 'product' && chosen && <Modal key="product" title={chosen.name} close={() => view(null)}>
      <img className="tige-detail-img" src={photoUrl(chosen)} alt={chosen.name} />
      <p>{chosen.description}</p>
      <p className="tige-detail-price">{euro(chosen.price)}</p>
      <button className="tige-button tige-wide" type="button" disabled={chosen.available === 0} onClick={() => { add(chosen.id); view('basket') }}>
        {chosen.available === 0 ? 'Épuisé' : 'Ajouter au panier'} <Plus size={18} />
      </button>
    </Modal>}
    {panel === 'basket' && <Modal key="basket" title={receipt ? 'Merci !' : ordering ? 'Livraison et paiement' : 'Votre panier'} close={() => view(null)}>
      {receipt ? <div className="tige-empty"><Check size={35} strokeWidth={1.3} /><p>{checkoutMode === 'demo' ? 'Commande de démonstration reçue. Aucun paiement ni livraison.' : 'Commande reçue. Aucun paiement en ligne n’a été prélevé.'}</p><p className="tige-note">Référence : {receipt}</p><button className="tige-button" type="button" onClick={() => view(null)}>Retour aux fleurs <ArrowRight size={16} /></button></div>
        : currentLines.length === 0 ? <div className="tige-empty"><ShoppingBag size={35} strokeWidth={1.25} /><p>Il n’y a pas encore de fleurs dans votre panier.</p><button className="tige-button" type="button" onClick={() => { view(null); document.getElementById('boutique')?.scrollIntoView() }}>Voir les bouquets <ArrowRight size={16} /></button>{cart.length > 0 && <button className="tige-text-button" type="button" onClick={() => setCart([])}>Retirer les articles indisponibles</button>}</div>
          : <>
            <ul className="tige-lines">{currentLines.map(({ product, quantity, id }) => <li key={id}>
              <img src={photoUrl(product)} alt="" width="56" height="63" />
              <div><strong>{product.name}</strong><p>{euro(product.price * quantity)}</p></div>
              {!ordering && <div className="tige-qty">
                <button type="button" aria-label={`Retirer une unité de ${product.name}`} onClick={() => changeCart(id, -1)}><Minus size={15} /></button><span>{quantity}</span>
                <button type="button" aria-label={`Ajouter une unité de ${product.name}`} disabled={quantity >= Math.min(product.available ?? 20, 20)} onClick={() => changeCart(id, 1)}><Plus size={15} /></button>
              </div>}
            </li>)}</ul>
            {currentLines.length < cart.length && <p className="tige-note">Les articles devenus indisponibles ne seront pas commandés.</p>}
            <dl className="tige-totals"><div><dt>Sous-total</dt><dd>{euro(subtotal)}</dd></div><div><dt>Livraison Paris</dt><dd>{euro(deliveryFee)}</dd></div><div><dt>Total</dt><dd>{euro(subtotal + deliveryFee)}</dd></div></dl>
            {!ordering ? <button className="tige-button tige-wide" type="button" disabled={sending} onClick={() => void startCheckout()}>Continuer vers la livraison <ArrowRight size={18} /></button>
              : <form className="tige-form" onSubmit={placeOrder}>
                <label>Nom du destinataire<input required name="name" autoComplete="name" maxLength={100} /></label>
                <label>Adresse à Paris<input required name="address" autoComplete="street-address" maxLength={200} /></label>
                <div className="tige-form-row">
                  <label>Code postal<input required name="postcode" inputMode="numeric" autoComplete="postal-code" pattern="750(0[1-9]|1[0-9]|20)|75116" title="Un code postal de Paris" placeholder="75011" /></label>
                  <label>Date de livraison<input required type="date" name="date" min={todayInParis()} /></label>
                </div>
                <label>Un mot à glisser avec les fleurs <small>(facultatif)</small><textarea name="note" maxLength={300} rows={2} /></label>
                <p className="tige-note">{checkoutMode === 'stripe' ? 'Vous serez redirigé vers Stripe pour régler votre commande.' : checkoutMode === 'disabled' ? 'Les commandes ne sont pas ouvertes pour le moment.' : checkoutMode === 'demo' ? 'Mode démonstration : aucun paiement ni livraison.' : 'Commande sans paiement en ligne. L’atelier vous confirmera les modalités.'}</p>
                <button className="tige-button tige-wide" disabled={sending || checkoutMode === 'disabled'} type="submit">{sending ? 'Envoi en cours…' : checkoutMode === 'stripe' ? 'Payer avec Stripe' : 'Envoyer la commande'} <ArrowRight size={16} /></button>
                <button className="tige-text-button" type="button" disabled={sending} onClick={() => setOrdering(false)}>Modifier mon panier</button>
              </form>}
          </>}
      {error && <p className="tige-error" role="alert">{error}</p>}
    </Modal>}
    {(panel === 'account' || panel === 'reminder' || panel === 'subscription') && <Modal key={panel} title={panel === 'account' ? 'Mon compte' : panel === 'reminder' ? 'Ajouter un rappel' : 'Le Club Tige'} close={() => view(null)}>
      {returnToCheckout && <p>Connectez-vous ou créez un compte pour continuer votre commande.</p>}
      {panel === 'account' && accountReturn === 'associer' && <p>Ce compte n’a pas pu être associé. Si vous avez déjà un compte Tige, connectez-vous par mot de passe puis associez Google ou Apple dans votre compte.</p>}
      {panel === 'account' && accountReturn === 'erreur' && <p>La connexion n’a pas abouti. Réessayez ou utilisez votre mot de passe Tige.</p>}
      {panel === 'account' && accountReturn === 'annule' && <p>La connexion a été annulée.</p>}
      <ShopAccount mode={panel} plan={plan} setPlan={setPlan} reorder={reorder} onAuthenticated={returnToCheckout ? () => { setReturnToCheckout(false); setPanel('basket'); setOrdering(true) } : undefined} />
    </Modal>}
  </div>
}
