import { ArrowRight, Check, Flower2, Gift, MapPin, PencilLine, Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import type { ShopProduct } from './shop-catalog'
import { euro, photoUrl } from './shop-client'

type Props = {
  product: ShopProduct
  extras: ShopProduct[]
  note: string
  saveNote: (note: string) => void
  add: (id: string, extras: string[]) => void
}

export function ShopBouquet({ product, extras, note, saveNote, add }: Props) {
  const isBouquet = product.category !== 'market'
  const [choices, setChoices] = useState<string[]>([])
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(note)
  const [prompt, setPrompt] = useState<'tendre' | 'merci' | 'court'>('tendre')
  const messageInput = useRef<HTMLTextAreaElement>(null)
  const total = product.price + extras.filter(({ id }) => choices.includes(id)).reduce((sum, item) => sum + item.price, 0)
  const ideas = {
    tendre: 'Rappelez un souvenir partagé, puis dites pourquoi cette personne compte pour vous.',
    merci: 'Nommez le geste qui vous a touché et dites simplement ce qu’il a changé.',
    court: 'Une pensée familière et votre signature suffisent. Deux lignes, c’est déjà beaucoup.',
  }

  return <>
    <figure className="tige-bouquet-photo"><img src={photoUrl(product)} alt={product.name} width="640" height="760" /></figure>
    <div className="tige-bouquet-sheet">
      <p className="tige-eyebrow"><Flower2 size={15} />{product.category === 'classic' ? 'Collection classique' : product.category === 'exotic' ? 'Collection exotique' : 'Le petit marché'}</p>
      <div className="tige-bouquet-price">
        <p>{product.name}</p>
        <strong>{euro(product.price)}</strong>
      </div>
      <p className="tige-bouquet-description">{product.description}</p>
      {isBouquet && <div className="tige-bouquet-facts"><span>Composition de l’atelier</span><span>Selon les arrivages</span></div>}
      <p className="tige-bouquet-delivery"><MapPin size={17} /> Date de livraison à choisir pour Paris à l’étape suivante.</p>
      {isBouquet && extras.length > 0 && <fieldset className="tige-bouquet-extras">
        <legend>Un petit plus ?</legend>
        {extras.map((item) => <label key={item.id}>
          <img src={photoUrl(item)} alt="" width="44" height="44" loading="lazy" />
          <span>{item.name}</span>
          <strong>{euro(item.price)}</strong>
          <input type="checkbox" aria-label={`Ajouter ${item.name} au bouquet`} checked={choices.includes(item.id)} disabled={item.available === 0} onChange={(event) => {
            const checked = event.currentTarget.checked
            setChoices((previous) => checked ? [...previous, item.id] : previous.filter((id) => id !== item.id))
          }} />
        </label>)}
      </fieldset>}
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
    </div>
    <div className="tige-bouquet-actions">
      {isBouquet && <button type="button" className="tige-option-button" aria-expanded={editing} aria-label={note ? 'Modifier la carte' : 'Écrire une carte'} onClick={() => {
        setDraft(note)
        setEditing(!editing)
        if (!editing) requestAnimationFrame(() => { messageInput.current?.scrollIntoView({ block: 'center' }); messageInput.current?.focus({ preventScroll: true }) })
      }}><PencilLine size={16} /> Carte {note && <Check size={15} aria-hidden="true" />}</button>}
      <button className="tige-button tige-wide" type="button" aria-label={product.available === 0 ? 'Épuisé' : 'Ajouter au panier'} disabled={product.available === 0} onClick={() => {
        if (editing) saveNote(draft.trim())
        add(product.id, choices)
      }}>
        <Gift size={17} aria-hidden="true" /> {product.available === 0 ? 'Épuisé' : `Ajouter · ${euro(total)}`}<Plus size={17} aria-hidden="true" />
      </button>
    </div>
  </>
}
