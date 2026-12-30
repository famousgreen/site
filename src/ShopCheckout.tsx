import { useId, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ArrowRight, Camera, Check, Clock3, EyeOff, LockKeyhole, MapPin, PencilLine, Phone, UserRound } from 'lucide-react'
import { ShopCardWriter } from './ShopCardWriter'
import { shopDeliveryWindows } from './shop-catalog'
import { euro, hostedShopDemo, todayInParis } from './shop-client'
import './shop-checkout.css'

type CheckoutMode = 'demo' | 'manual' | 'stripe' | 'disabled'
type Recipient = { recipient: string; address: string; postalCode: string; date: string }
export type CheckoutDraft = {
  recipient?: Recipient
  window?: string
  surprise?: boolean
  call?: boolean
  phone?: string
  photo?: boolean
}
export type CheckoutDelivery = Recipient & { note: string; deliveryWindow?: string; surprise?: true; callBeforeArrival?: true; phone?: string; photoRequested?: true }

type ShopCheckoutProps = {
  mode: CheckoutMode
  sending: boolean
  onSubmit: (delivery: CheckoutDelivery) => void
  draft: CheckoutDraft
  onDraft: (draft: CheckoutDraft) => void
  summary: ReactNode
  total: number
  photoAvailable: boolean
  note: string
  onNote: (note: string) => void
  error?: string
}

const paymentNotice: Record<CheckoutMode, string> = {
  demo: 'Mode démonstration : aucun paiement ni livraison.',
  manual: 'Aucun paiement en ligne. L’atelier vous confirmera les modalités.',
  stripe: 'Paiement sécurisé sur Stripe. Les moyens disponibles y seront affichés.',
  disabled: 'Les commandes ne sont pas ouvertes pour le moment.',
}

const deliveryOptions = [['', 'Sans préférence', 'Selon l’atelier'], ...Object.entries(shopDeliveryWindows).map(([id, name]) => [id, name, 'À confirmer'])]
const dateFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'long' })
const dayLabel = (date: string) => dateFormat.format(new Date(`${date}T12:00:00Z`))

function CheckoutToggle({ id, label, description, icon, checked, onChange, disabled }: {
  id: string; label: string; description: string; icon: ReactNode; checked: boolean; onChange: (checked: boolean) => void; disabled: boolean
}) {
  return <label className="tige-checkbox tige-checkout-preference" htmlFor={id}>
    <span className="tige-checkout-preference-icon" aria-hidden="true">{icon}</span>
    <span className="tige-checkout-preference-copy"><strong>{label}</strong><small id={`${id}-help`}>{description}</small></span>
    <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)}
      aria-label={label} aria-describedby={`${id}-help`} />
    <span className="tige-checkout-toggle" aria-hidden="true" />
  </label>
}

export function ShopCheckout({ mode, sending, onSubmit, draft, onDraft, summary, total, photoAvailable, note, onNote, error }: ShopCheckoutProps) {
  const id = useId()
  const [editing, setEditing] = useState(!draft.recipient)
  const [writing, setWriting] = useState(false)
  const [text, setText] = useState(note)
  const [validation, setValidation] = useState('')
  const recipientHeading = useRef<HTMLHeadingElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const cardInput = useRef<HTMLTextAreaElement>(null)
  const recipient = draft.recipient
  const update = (patch: Partial<CheckoutDraft>) => onDraft({ ...draft, ...patch })

  const saveRecipient = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const field = (name: string) => String(form.get(name) ?? '').trim()
    const next = { recipient: field('name'), address: field('address'), postalCode: field('postcode'), date: field('date') }
    if (!next.recipient || !next.address) { setValidation('Renseignez le nom et l’adresse du destinataire.'); return }
    update({ recipient: next })
    setValidation('')
    setEditing(false)
    requestAnimationFrame(() => recipientHeading.current?.focus())
  }

  const pay = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!recipient || editing || writing || sending) return
    onSubmit({
      ...recipient,
      note: note.trim(),
      ...(draft.window ? { deliveryWindow: draft.window } : {}),
      ...(draft.surprise ? { surprise: true } : {}),
      ...(draft.call ? { callBeforeArrival: true, phone: draft.phone?.trim() } : {}),
      ...(photoAvailable && draft.photo ? { photoRequested: true } : {}),
    })
  }

  return <div className="tige-checkout">
    <section className="tige-checkout-recipient" aria-labelledby={`${id}-recipient`}>
      <h3 id={`${id}-recipient`} ref={recipientHeading} tabIndex={-1}>Destinataire</h3>
      {editing ? <form className="tige-form tige-checkout-card tige-recipient-form" onSubmit={saveRecipient}>
        {hostedShopDemo && <p className="tige-note">Les coordonnées fictives sont préremplies pour essayer la livraison.</p>}
        <label>Nom du destinataire<input ref={nameInput} required name="name" autoComplete={hostedShopDemo ? 'off' : 'shipping name'} maxLength={100} defaultValue={recipient?.recipient ?? (hostedShopDemo ? 'Camille Démonstration' : '')} /></label>
        <label>Adresse à Paris<input required name="address" autoComplete={hostedShopDemo ? 'off' : 'shipping street-address'} maxLength={200} defaultValue={recipient?.address ?? (hostedShopDemo ? '12 rue des Fleurs' : '')} /></label>
        <div className="tige-form-row tige-checkout-address-row">
          <label>Code postal<input required name="postcode" inputMode="numeric" autoComplete={hostedShopDemo ? 'off' : 'shipping postal-code'} pattern="750(0[1-9]|1[0-9]|20)|75116" title="Un code postal de Paris" placeholder="75011" maxLength={5} defaultValue={recipient?.postalCode ?? (hostedShopDemo ? '75011' : '')} /></label>
          <label>Date de livraison<input required type="date" name="date" min={todayInParis()} defaultValue={recipient?.date ?? (hostedShopDemo ? todayInParis() : '')} /></label>
        </div>
        {validation && <p className="tige-error" role="alert">{validation}</p>}
        <div className="tige-recipient-actions">
          {recipient && <button className="tige-text-button" type="button" onClick={() => { setEditing(false); setValidation(''); requestAnimationFrame(() => recipientHeading.current?.focus()) }}>Annuler</button>}
          <button className="tige-option-button" type="submit">Enregistrer le destinataire <Check size={16} aria-hidden="true" /></button>
        </div>
      </form> : recipient && <div className="tige-checkout-card tige-recipient-summary">
        <span className="tige-checkout-preference-icon" aria-hidden="true"><UserRound size={19} /></span>
        <div><strong>{recipient.recipient}</strong><p>{recipient.address}, {recipient.postalCode} Paris</p><p><MapPin size={13} aria-hidden="true" /> {dayLabel(recipient.date)}</p></div>
        <button className="tige-icon" type="button" disabled={sending} aria-label="Modifier le destinataire" onClick={() => {
          setEditing(true)
          requestAnimationFrame(() => nameInput.current?.focus())
        }}><PencilLine size={17} /></button>
      </div>}
    </section>
    <form className="tige-form tige-checkout-flow" onSubmit={pay}>
      <div className="tige-checkout-plan">
        <fieldset className="tige-checkout-windows" disabled={sending} aria-describedby={`${id}-window-help`}>
          <legend><Clock3 size={16} aria-hidden="true" /> Créneau souhaité</legend>
          <div className="tige-checkout-chips">
            {deliveryOptions.map(([value, title, caption]) => <label className="tige-checkout-chip" key={value}>
              <input type="radio" name="deliveryWindow" value={value} checked={(draft.window ?? '') === value} onChange={() => update({ window: value })} aria-label={title} />
              <span><strong>{title}</strong><small>{caption}</small></span>
            </label>)}
          </div>
          <p className="tige-note" id={`${id}-window-help`}>Indiquez votre préférence. L’atelier confirmera le créneau : il n’est pas réservé à cette étape.</p>
        </fieldset>
        <section className="tige-checkout-card tige-checkout-preferences" aria-labelledby={`${id}-options`}>
          <h3 id={`${id}-options`}>Les petits détails</h3>
          <CheckoutToggle id={`${id}-surprise`} label="Garder la surprise" description="Pas de prix joint aux fleurs." icon={<EyeOff size={17} />}
            checked={Boolean(draft.surprise)} onChange={(surprise) => update({ surprise })} disabled={sending} />
          {photoAvailable && <CheckoutToggle id={`${id}-photo`} label="Photo avant livraison" description="L’atelier ajoute la photo dans vos commandes. Vous aurez 15 min pour répondre."
            icon={<Camera size={17} />} checked={Boolean(draft.photo)} onChange={(photo) => update({ photo })} disabled={sending} />}
          <CheckoutToggle id={`${id}-call`} label="Appeler avant l’arrivée" description={hostedShopDemo ? 'Option simulée : aucun appel ne sera passé.' : 'Transmettre une demande d’appel à l’atelier.'} icon={<Phone size={17} />}
            checked={Boolean(draft.call)} onChange={(call) => update(call ? { call, ...(hostedShopDemo ? { phone: '06 39 98 00 01' } : {}) } : { call, phone: undefined })} disabled={sending} />
          {draft.call && <label className="tige-checkout-phone">Téléphone du destinataire
            <input required type="tel" autoComplete={hostedShopDemo ? 'off' : 'shipping tel'} maxLength={24} placeholder="06 12 34 56 78"
              value={draft.phone ?? ''} disabled={sending} onChange={(event) => update({ phone: event.target.value })} />
          </label>}
        </section>
        <section className="tige-checkout-card tige-checkout-card-note" aria-labelledby={`${id}-card`}>
          <div className="tige-checkout-card-head"><h3 id={`${id}-card`}>La carte</h3>
            {!writing && <button className="tige-text-button" type="button" disabled={sending} onClick={() => {
              setText(note); setWriting(true); requestAnimationFrame(() => cardInput.current?.focus())
            }}>{note ? 'Modifier le message' : 'Écrire une carte'} <PencilLine size={16} aria-hidden="true" /></button>}
          </div>
          {writing ? <ShopCardWriter value={text} onChange={setText} inputRef={cardInput}
            onSave={() => { onNote(text.trim()); setWriting(false) }} onCancel={() => setWriting(false)} />
            : <p className={note ? 'tige-checkout-message' : 'tige-note'}>{note || 'Un mot à glisser avec les fleurs, si vous le souhaitez.'}</p>}
        </section>
      </div>
      <div className="tige-checkout-review">
        <section className="tige-checkout-card tige-checkout-summary" aria-labelledby={`${id}-summary`}>
          <h3 id={`${id}-summary`}>Récapitulatif</h3>
          {summary}
        </section>
        <div className="tige-checkout-pay" data-editing={editing || writing ? true : undefined}>
          {error && <p className="tige-error" role="alert">{error}</p>}
          <p className="tige-note" id={`${id}-payment`}><LockKeyhole size={13} aria-hidden="true" /> {paymentNotice[mode]}</p>
          {editing && <p className="tige-note">Enregistrez le destinataire pour continuer.</p>}
          {writing && <p className="tige-note">Enregistrez ou fermez la carte pour continuer.</p>}
          <button className="tige-button tige-wide tige-checkout-submit" disabled={sending || editing || !recipient || writing || mode === 'disabled'} type="submit" aria-describedby={`${id}-payment`}>
            <span>{sending ? 'Envoi en cours…' : hostedShopDemo ? 'Simuler la commande' : mode === 'stripe' ? 'Payer avec Stripe' : 'Envoyer la commande'}</span><strong>{euro(total)}</strong><ArrowRight size={17} aria-hidden="true" />
          </button>
        </div>
      </div>
    </form>
  </div>
}
