import { ArrowRight, Sparkles } from 'lucide-react'
import { useId, useState } from 'react'
import type { Ref } from 'react'

const tones = {
  Tendre: ['Évoquez un souvenir que vous avez en commun.', 'Dites ce que vous aimez chez cette personne.', 'Signez comme vous le faites d’habitude.'],
  Léger: ['Commencez par un surnom ou une blague que vous partagez.', 'Associez le bouquet à un petit clin d’œil.', 'Terminez sur ce que vous ferez ensemble la prochaine fois.'],
  Court: ['Une phrase suffit : dites pourquoi vous pensez à cette personne.', 'Ajoutez un souhait simple.', 'Gardez une ligne pour votre signature.'],
  Merci: ['Nommez le geste qui vous a touché.', 'Dites ce qu’il a changé pour vous.', 'Terminez par un merci qui vous ressemble.'],
} as const

export function ShopCardWriter({ value, onChange, onSave, onCancel, inputRef }: {
  value: string
  onChange: (value: string) => void
  onSave: () => void
  onCancel?: () => void
  inputRef?: Ref<HTMLTextAreaElement>
}) {
  const [tone, setTone] = useState<keyof typeof tones>('Tendre')
  const id = useId()
  return <div className="tige-card-writer">
    <div className="tige-card-paper">
      <label htmlFor={id}>Votre message</label>
      <textarea id={id} ref={inputRef} value={value} onChange={(event) => onChange(event.target.value)} maxLength={300} rows={3}
        placeholder="Quelques mots qui vous ressemblent…" aria-describedby={`${id}-count`} />
      <p id={`${id}-count`}>{value.length} / 300</p>
    </div>
    <div className="tige-card-tones">
      <p id={`${id}-tone`}>Choisissez un ton</p>
      <div className="tige-filters" role="group" aria-labelledby={`${id}-tone`}>
        {(Object.keys(tones) as (keyof typeof tones)[]).map((label) => <button key={label} type="button" aria-pressed={tone === label} onClick={() => setTone(label)}>{label}</button>)}
      </div>
    </div>
    <div className="tige-card-ideas">
      <strong><Sparkles size={16} aria-hidden="true" /> Un peu d’inspiration</strong>
      <ul>{tones[tone].map((idea) => <li key={idea}>{idea}</li>)}</ul>
    </div>
    <div className="tige-card-editor-actions">
      {onCancel && <button className="tige-text-button" type="button" onClick={onCancel}>Annuler</button>}
      <button className="tige-button" type="button" onClick={onSave}>Enregistrer la carte <ArrowRight size={17} aria-hidden="true" /></button>
    </div>
  </div>
}
