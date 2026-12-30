import { Camera, Check, PencilLine, RefreshCw, Upload } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import './shop-order-photo.css'

export type PhotoPanelStatus = 'awaiting_photo' | 'pending' | 'changes_requested' | 'approved' | 'expired' | 'declined'
export type PhotoDecision = 'approve' | 'request_changes'

const labels: Record<PhotoPanelStatus, string> = {
  awaiting_photo: 'En attente de la photo',
  pending: 'En attente de validation',
  changes_requested: 'Retouche demandée',
  approved: 'Photo validée',
  expired: 'Délai de validation dépassé',
  declined: 'Photo non fournie',
}
const parisDateTime = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Paris',
})

export type OrderPhotoReviewView = {
  status: PhotoPanelStatus
  version?: string
  imageUrl?: string
  expiresAt?: string
  canRequestChanges: boolean
}

function privateOrderPhotoUrl(orderId: string, review: OrderPhotoReviewView) {
  if (!review.version || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(review.version)) return
  const expected = `/api/shop/orders/${encodeURIComponent(orderId)}/photo/${review.version}`
  return review.imageUrl === expected ? expected : undefined
}

function PhotoPanel({ status, expiresAt, admin, children }: OrderPhotoReviewView & { admin?: boolean; children?: ReactNode }) {
  const titleId = useId()
  const lastReply = expiresAt ? new Date(expiresAt) : undefined
  const deadlineLabel = lastReply && Number.isFinite(+lastReply) ? parisDateTime.format(lastReply) : undefined
  const Heading = admin ? 'h3' : 'h4'
  return <section className="tige-order-photo" aria-labelledby={titleId}>
    <div className="tige-order-photo__heading">
      <span className="tige-order-photo__icon"><Camera size={17} aria-hidden="true" /></span>
      <div>
        <Heading id={titleId}>Photo du bouquet</Heading>
        <p className="tige-order-photo__status" role="status">{labels[status]}</p>
      </div>
    </div>
    {status === 'awaiting_photo' && <p className="tige-order-photo__hint">
      {admin ? 'Le client a demandé une photo du bouquet préparé pour cette commande.' : 'La photo de votre bouquet apparaîtra ici dès qu’elle aura été ajoutée par l’atelier.'}
    </p>}
    {status === 'pending' && deadlineLabel && <p className="tige-order-photo__hint">
      {admin ? 'Réponse attendue avant le ' : 'Vous pouvez répondre jusqu’au '}
      <time dateTime={expiresAt}>{deadlineLabel}</time> (heure de Paris).
    </p>}
    {status === 'changes_requested' && <p className="tige-order-photo__hint">{admin
      ? <>Ajoutez une nouvelle photo{deadlineLabel && <> avant le <time dateTime={expiresAt}>{deadlineLabel}</time> (heure de Paris)</>}.</>
      : 'L’atelier a reçu votre demande. Une nouvelle photo pourra être ajoutée ici.'}</p>}
    {status === 'expired' && <p className="tige-order-photo__hint">La photo ne peut plus être validée en ligne.</p>}
    {status === 'declined' && <p className="tige-order-photo__hint">{admin
      ? 'La demande de photo est close.'
      : 'L’atelier a indiqué qu’il ne fournirait pas de photo pour cette commande.'}</p>}
    {children}
  </section>
}

function ReviewImage({ src, onReady, admin }: { src: string; onReady?: (ready: boolean) => void; admin?: boolean }) {
  const [failed, setFailed] = useState(false)
  return failed ? <div className="tige-order-photo__actions">
    <p className="tige-order-photo__hint" role="status">La photo n’a pas pu être chargée.</p>
    <button className={admin ? 'sa-button' : 'tige-text-button'} type="button" onClick={() => setFailed(false)}>
      <RefreshCw size={14} aria-hidden="true" /> Réessayer
    </button>
  </div> : <img className="tige-order-photo__image" src={src} alt="Photo du bouquet préparé par l’atelier"
    loading="lazy" decoding="async" referrerPolicy="no-referrer" onLoad={() => onReady?.(true)}
    onError={() => { onReady?.(false); setFailed(true) }} />
}

type CustomerPhotoProps = OrderPhotoReviewView & {
  orderId: string
  onDecision: (decision: PhotoDecision) => Promise<void>
}

export function CustomerOrderPhoto(props: CustomerPhotoProps) {
  return <CustomerPhotoReview key={props.version} {...props} />
}

function CustomerPhotoReview({ orderId, onDecision, ...details }: CustomerPhotoProps) {
  const { status, canRequestChanges } = details
  const imageUrl = privateOrderPhotoUrl(orderId, details)
  const revisionButton = useRef<HTMLButtonElement>(null)
  const confirmButton = useRef<HTMLButtonElement>(null)
  const inFlight = useRef(false)
  const [ready, setReady] = useState(false)
  const [revisionOpen, setRevisionOpen] = useState(false)
  const [pending, setPending] = useState<PhotoDecision>()
  const [error, setError] = useState('')
  const decide = async (decision: PhotoDecision) => {
    if (!ready || status !== 'pending' || (decision === 'request_changes' && !canRequestChanges) || inFlight.current) return
    inFlight.current = true
    setPending(decision)
    setError('')
    try {
      await onDecision(decision)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Votre réponse n’a pas pu être enregistrée. Réessayez.')
    } finally {
      inFlight.current = false
      setPending(undefined)
    }
  }
  return <PhotoPanel {...details}>
    {imageUrl && <ReviewImage src={imageUrl} onReady={setReady} />}
    {status === 'pending' && imageUrl && (revisionOpen && canRequestChanges ? <>
      <p className="tige-order-photo__hint">Souhaitez-vous demander une nouvelle photo à l’atelier ? Une seule retouche est possible.</p>
      <div className="tige-order-photo__actions">
        <button className="tige-button" type="button" ref={confirmButton} disabled={!ready || Boolean(pending)}
          onClick={() => void decide('request_changes')}>
          {pending === 'request_changes' ? 'Envoi…' : 'Confirmer la demande'}
        </button>
        <button className="tige-text-button" type="button" disabled={Boolean(pending)} onClick={() => {
          setRevisionOpen(false)
          requestAnimationFrame(() => revisionButton.current?.focus())
        }}>Annuler</button>
      </div>
    </> : <div className="tige-order-photo__actions">
      <button className="tige-button" type="button" disabled={!ready || Boolean(pending)} onClick={() => void decide('approve')}>
        <Check size={15} aria-hidden="true" /> {pending === 'approve' ? 'Validation…' : 'Valider la photo'}
      </button>
      {canRequestChanges && <button className="tige-text-button" type="button" ref={revisionButton} disabled={!ready || Boolean(pending)} onClick={() => {
        setError('')
        setRevisionOpen(true)
        requestAnimationFrame(() => confirmButton.current?.focus())
      }}>
        <PencilLine size={14} aria-hidden="true" /> Demander une retouche
      </button>}
    </div>)}
    {error && <p className="tige-order-photo__error" role="alert">{error}</p>}
  </PhotoPanel>
}

type AdminPhotoProps = OrderPhotoReviewView & {
  orderId: string
  canUpload: boolean
  canDecline: boolean
  busy: boolean
  acceptedTypes: readonly string[]
  maxBytes: number
  onUpload: (file: File) => Promise<boolean>
  onDecline: () => Promise<boolean>
}

export function AdminOrderPhoto({ orderId, canUpload, canDecline, busy, acceptedTypes, maxBytes, onUpload, onDecline, ...details }: AdminPhotoProps) {
  const [file, setFile] = useState<File>()
  const [error, setError] = useState('')
  const [declineOpen, setDeclineOpen] = useState(false)
  const declineButton = useRef<HTMLButtonElement>(null)
  const confirmButton = useRef<HTMLButtonElement>(null)
  const ruleId = useId()
  const imageUrl = privateOrderPhotoUrl(orderId, details)
  const limit = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(maxBytes / (1024 * 1024))
  const confirming = canDecline && declineOpen
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!file || busy || !canUpload || confirming) return
    const form = event.currentTarget
    if (await onUpload(file)) {
      form.reset()
      setFile(undefined)
    }
  }
  return <PhotoPanel {...details} admin>
    {imageUrl && <ReviewImage key={imageUrl} src={imageUrl} admin />}
    {!canUpload && (details.status === 'awaiting_photo' || details.status === 'changes_requested') && <p className="tige-order-photo__hint">
      {canDecline ? 'L’envoi de photos est indisponible pour cette commande.' : 'L’envoi dépend du statut de la commande et de la disponibilité du service photo.'}
    </p>}
    {canUpload && <form className="tige-order-photo__form" onSubmit={(event) => void submit(event)}>
      <label className="sa-field">{imageUrl ? 'Choisir une nouvelle photo' : 'Choisir une photo'}
        <input className="sa-control" type="file" accept={acceptedTypes.join(',')} required disabled={busy || confirming}
          aria-describedby={ruleId} onChange={(event) => {
            const selected = event.currentTarget.files?.[0]
            const problem = selected && (!acceptedTypes.includes(selected.type) ? 'Ce format de photo n’est pas accepté.'
              : selected.size === 0 || selected.size > maxBytes ? `Choisissez une photo non vide de ${limit} Mo au maximum.` : '')
            setError(problem || '')
            setFile(problem ? undefined : selected)
          }} />
      </label>
      <p className="tige-order-photo__hint" id={ruleId}>
        {acceptedTypes.map((type) => type.split('/').at(-1)?.toUpperCase()).join(', ')} · {limit} Mo maximum.
      </p>
      {error && <p className="tige-order-photo__error" role="alert">{error}</p>}
      <button className="sa-button sa-button--primary" type="submit" disabled={busy || !file || confirming}>
        <Upload size={15} aria-hidden="true" /> Envoyer la photo au client
      </button>
    </form>}
    {canDecline && (confirming ? <>
      <p className="tige-order-photo__hint">Le client verra qu’aucune photo ne sera fournie. Vous ne pourrez plus ajouter de photo à cette commande.</p>
      <div className="tige-order-photo__actions">
        <button className="sa-button sa-button--primary" type="button" ref={confirmButton} disabled={busy} onClick={() => {
          void onDecline().then((changed) => { if (changed) setDeclineOpen(false) })
        }}>Confirmer sans photo</button>
        <button className="sa-button" type="button" disabled={busy} onClick={() => {
          setDeclineOpen(false)
          requestAnimationFrame(() => declineButton.current?.focus())
        }}>Annuler</button>
      </div>
    </> : <button className="sa-button" type="button" ref={declineButton} disabled={busy} onClick={() => {
      setDeclineOpen(true)
      requestAnimationFrame(() => confirmButton.current?.focus())
    }}>Continuer sans photo</button>)}
  </PhotoPanel>
}
