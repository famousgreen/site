import { ArrowRight, Check, Flower2, Gift, MapPin, PencilLine, Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import type { ShopProduct } from './shop-catalog'
import { euro, photoUrl } from './shop-client'

type Props = {
  product: ShopProduct
  variants: ShopProduct[]
  extras: ShopProduct[]
  remaining: (id: string) => number
  note: string
  saveNote: (note: string) => void
  add: (id: string, extras: string[], note?: string) => string | undefined
}

export function ShopBouquet({ product, variants, extras, remaining, note, saveNote, add }: Props) {
  const isBouquet = product.category !== 'market'
  const [size, setSize] = useState(() => (variants.find((item) => remaining(item.id) > 0) ?? product).id)
  const selected = variants.find((item) => item.id === size) ?? product
  const [choices, setChoices] = useState<string[]>([])
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(note)
  const [error, setError] = useState('')
  const [prompt, setPrompt] = useState<'tendre' | 'merci' | 'court'>('tendre')
  const messageInput = useRef<HTMLTextAreaElement>(null)
  const total = selected.price + extras.filter(({ id }) => choices.includes(id)).reduce((sum, item) => sum + item.price, 0)
  const ideas = {
    tendre: 'Rappelez un souvenir partagé, puis dites pourquoi cette personne compte pour vous.',
    merci: 'Nommez le geste qui vous a touché et dites simplement ce qu’il a changé.',
    court: 'Une pensée familière et votre signature suffisent. Deux lignes, c’est déjà beaucoup.',
  }

  return <>
    <figure className="tige-bouquet-photo"><img src={photoUrl(selected)} alt={product.name} width="640" height="760" /></figure>
    <div className="tige-bouquet-sheet">
      <p className="tige-eyebrow"><Flower2 size={15} />{product.category === 'classic' ? 'Collection classique' : product.category === 'exotic' ? 'Collection exotique' : 'Le petit marché'}</p>
      <div className="tige-bouquet-price">
        <p>{product.name}</p>
        <strong>{euro(selected.price)}</strong>
      </div>
      <p className="tige-bouquet-description">{selected.description}</p>
      {isBouquet && <div className="tige-bouquet-facts"><span>Composition de l’atelier</span><span>Selon les arrivages</span></div>}
      {variants.length > 1 && <fieldset className="tige-bouquet-sizes">
        <legend>Taille du bouquet</legend>
        <div>{variants.map((item) => <label key={item.id}>
          <input type="radio" name="bouquet-size" value={item.id} checked={selected.id === item.id} disabled={remaining(item.id) === 0} onChange={() => { setSize(item.id); setError('') }} />
          <span><strong>{item.sizeLabel}</strong><small>{remaining(item.id) > 0 ? euro(item.price) : 'Indisponible'}</small></span>
        </label>)}</div>
      </fieldset>}
      <p className="tige-bouquet-delivery"><MapPin size={17} /> Date de livraison à choisir pour Paris à l’étape suivante.</p>
      {isBouquet && extras.length > 0 && <fieldset className="tige-bouquet-extras">
        <legend>Un petit plus ?</legend>
        <p className="tige-note">Choisissez les extras à ajouter avec votre bouquet.</p>
        {extras.map((item) => <label key={item.id} data-selected={choices.includes(item.id)}>
          <img src={photoUrl(item)} alt="" width="44" height="44" loading="lazy" />
          <span><strong>{item.name}</strong>{remaining(item.id) === 0 && <small>{item.available === 0 ? 'Épuisé' : 'Maximum dans le panier'}</small>}</span>
          <strong>+ {euro(item.price)}</strong>
          <input type="checkbox" aria-label={`Ajouter ${item.name} au bouquet`} checked={choices.includes(item.id)} disabled={remaining(item.id) === 0 && !choices.includes(item.id)} onChange={(event) => {
            const checked = event.currentTarget.checked
            setChoices((previous) => checked ? [...previous, item.id] : previous.filter((id) => id !== item.id))
            setError('')
          }} />
        </label>)}
      </fieldset>}
      {isBouquet && note && !editing && <p className="tige-card-preview"><PencilLine size={16} aria-hidden="true" /><span><strong>Votre carte</strong>{note}</span></p>}
      {isBouquet && editing && <div className="tige-card-writer">
        <form className="tige-form" onSubmit={(event) => { event.preventDefault(); saveNote(draft.trim()); setEditing(false) }}>
          <div className="tige-filters" aria-label="Idées pour la carte">
            {([['tendre', 'Tendre'], ['merci', 'Merci'], ['court', 'Tout simple']] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={prompt === id} onClick={() => setPrompt(id)}>{label}</button>)}
          </div>
          <p className="tige-note">{ideas[prompt]}</p>
          <label>Votre message<textarea ref={messageInput} value={draft} maxLength={300} rows={3} onChange={(event) => setDraft(event.target.value)} placeholder="Pour toi, avec toute mon affection…" /></label>
          <button type="submit" className="tige-option-button">Enregistrer la carte <ArrowRight size={17} /></button>
        </form>
      </div>}
      {error && <p className="tige-error" role="alert">{error}</p>}
    </div>
    <div className="tige-bouquet-actions">
      {isBouquet && <button type="button" className="tige-option-button" aria-expanded={editing} aria-label={note ? 'Modifier la carte' : 'Écrire une carte'} onClick={() => {
        setDraft(note)
        setEditing(!editing)
        if (!editing) requestAnimationFrame(() => { messageInput.current?.scrollIntoView({ block: 'center' }); messageInput.current?.focus({ preventScroll: true }) })
      }}><PencilLine size={16} /> Carte {note && <Check size={15} aria-hidden="true" />}</button>}
      <button className="tige-button tige-wide" type="button" aria-label={remaining(selected.id) === 0 ? 'Indisponible' : 'Ajouter au panier'} disabled={remaining(selected.id) === 0} onClick={() => {
        setError(add(selected.id, choices, editing ? draft.trim() : undefined) ?? '')
      }}>
        <Gift size={17} aria-hidden="true" /> {remaining(selected.id) === 0 ? 'Indisponible' : `Ajouter · ${euro(total)}`}<Plus size={17} aria-hidden="true" />
      </button>
    </div>
  </>
}
