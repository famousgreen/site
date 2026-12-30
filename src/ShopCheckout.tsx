import { useId } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ArrowRight, EyeOff } from 'lucide-react'
import { shopDeliveryWindows } from './shop-catalog'
import { todayInParis } from './shop-client'
import './shop-checkout.css'

type CheckoutMode = 'demo' | 'manual' | 'stripe' | 'disabled'

type ShopCheckoutProps = {
  mode: CheckoutMode
  sending: boolean
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onBack: () => void
  summary: ReactNode
  initialNote?: string
}

const paymentNotice: Record<CheckoutMode, string> = {
  demo: 'Mode démonstration : aucun paiement ni livraison.',
  manual: 'Commande sans paiement en ligne. L’atelier vous confirmera les modalités.',
  stripe: 'Vous serez redirigé vers Stripe pour régler votre commande.',
  disabled: 'Les commandes ne sont pas ouvertes pour le moment.',
}

const deliveryOptions = [['', 'Sans préférence'], ...Object.entries(shopDeliveryWindows)]

export function ShopCheckout({ mode, sending, onSubmit, onBack, summary, initialNote }: ShopCheckoutProps) {
  const id = useId()
  return <form className="tige-form tige-checkout" onSubmit={onSubmit}>
    <section className="tige-checkout-card tige-checkout-recipient" aria-labelledby={`${id}-recipient-title`}>
      <h3 id={`${id}-recipient-title`}>Coordonnées de livraison</h3>
      <label htmlFor={`${id}-name`}>Nom du destinataire<input id={`${id}-name`} required name="name" autoComplete="shipping name" maxLength={100} /></label>
      <label htmlFor={`${id}-address`}>Adresse à Paris<input id={`${id}-address`} required name="address" autoComplete="shipping street-address" maxLength={200} /></label>
      <div className="tige-form-row tige-checkout-address-row">
        <label htmlFor={`${id}-postcode`}>Code postal<input id={`${id}-postcode`} required name="postcode" inputMode="numeric" autoComplete="shipping postal-code" pattern="750(0[1-9]|1[0-9]|20)|75116" title="Un code postal de Paris" placeholder="75011" maxLength={5} /></label>
        <label htmlFor={`${id}-date`}>Date de livraison<input id={`${id}-date`} required type="date" name="date" min={todayInParis()} /></label>
      </div>
    </section>

    <fieldset className="tige-checkout-windows" aria-describedby={`${id}-window-help`}>
      <legend>Créneau souhaité</legend>
      <div className="tige-checkout-chips">
        {deliveryOptions.map(([value, label]) => <label className="tige-checkout-chip" key={value}>
          <input type="radio" name="deliveryWindow" value={value} defaultChecked={value === ''} />
          <span>{label}</span>
        </label>)}
      </div>
      <p className="tige-note" id={`${id}-window-help`}>À Paris, l’atelier vous confirmera le créneau de livraison. Ce choix est une préférence.</p>
    </fieldset>

    <div className="tige-checkout-card tige-checkout-preferences">
      <label className="tige-checkbox tige-checkout-surprise" htmlFor={`${id}-surprise`}>
        <span className="tige-checkout-preference-icon" aria-hidden="true"><EyeOff size={17} strokeWidth={1.7} /></span>
        <span className="tige-checkout-surprise-copy">
          <strong>Garder la surprise</strong>
          <small id={`${id}-surprise-help`}>Demander à l’atelier de ne pas joindre de prix au bouquet.</small>
        </span>
        <input id={`${id}-surprise`} type="checkbox" name="surprise" value="true" aria-label="Garder la surprise" aria-describedby={`${id}-surprise-help`} />
        <span className="tige-checkout-toggle" aria-hidden="true" />
      </label>
      <label htmlFor={`${id}-note`}>Un mot à glisser avec les fleurs <small>(facultatif)</small>
        <textarea id={`${id}-note`} name="note" maxLength={300} rows={2} defaultValue={initialNote} />
      </label>
    </div>

    <section className="tige-checkout-card tige-checkout-summary" aria-labelledby={`${id}-summary-title`}>
      <h3 id={`${id}-summary-title`}>Récapitulatif</h3>
      {summary}
    </section>

    <p className="tige-note" id={`${id}-payment`}>{paymentNotice[mode]}</p>
    <button className="tige-button tige-wide tige-checkout-submit" disabled={sending || mode === 'disabled'} type="submit" aria-describedby={`${id}-payment`}>
      {sending ? 'Envoi en cours…' : mode === 'stripe' ? 'Payer avec Stripe' : 'Envoyer la commande'} <ArrowRight size={16} aria-hidden="true" />
    </button>
    <button className="tige-text-button tige-checkout-back" type="button" disabled={sending} onClick={onBack}>Modifier mon panier</button>
  </form>
}
