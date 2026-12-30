import type { ShopDeliveryWindow, ShopProduct } from './shop-catalog'

export type Lines = { id: string; quantity: number }[]
export type ShopProvider = 'google' | 'apple'
export type ShopUser = { email: string; name?: string; loyaltyPoints?: number; emailVerified?: boolean; hasPassword?: boolean; providers?: ShopProvider[] }
export type ShopOrder = {
  id: string
  createdAt: string
  status: string
  paymentStatus?: string
  mode?: 'demo' | 'manual' | 'stripe'
  checkoutUrl?: string
  total: number
  delivery?: { date?: string; deliveryWindow?: ShopDeliveryWindow }
  history?: { status: string; at: string }[]
  items: { productId: string; name: string; quantity: number }[]
}
export type ShopReminder = { id: string; label: string; date: string; email?: boolean; emailStatus?: 'scheduled' | 'sent' | 'failed' | 'waiting' | 'unavailable' | 'off' }
export type ShopAccountData = {
  customer: ShopUser | null
  oauthProviders?: ShopProvider[]
  reminderEmail?: boolean
  orders?: ShopOrder[]
  reminders?: ShopReminder[]
}
export const hostedShopDemo = import.meta.env.TIGE_HOSTED_DEMO === true

export const euro = (cents: number) => new Intl.NumberFormat('fr-FR', {
  style: 'currency', currency: 'EUR', maximumFractionDigits: cents % 100 ? 2 : 0,
}).format(cents / 100)

export const todayInParis = () => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date())

export const photoUrl = (product: Pick<ShopProduct, 'image'>) =>
  product.image.startsWith('/') && !product.image.startsWith('//')
    ? `${import.meta.env.BASE_URL.replace(/\/$/, '')}${product.image}`
    : product.image

export class ShopRequestError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

const shopErrors: Record<string, string> = {
  'Please sign in': 'Connectez-vous pour continuer.',
  'Invalid email or password': 'E-mail ou mot de passe incorrect.',
  'Could not create an account with these details': 'Impossible de créer un compte avec ces informations.',
  'Not enough stock for this order': 'Les quantités demandées ne sont plus disponibles. Vérifiez votre panier.',
  'An item is no longer available': 'Un article n’est plus disponible.',
  'Invalid delivery date': 'Vérifiez la date de livraison.',
  'Too many authentication attempts': 'Trop de tentatives. Réessayez dans quelques minutes.',
  'Invalid delivery postcode': 'Choisissez un code postal de Paris.',
  'Invalid delivery phone': 'Vérifiez le numéro de téléphone du destinataire.',
  'Photo review is unavailable': 'La photo avant livraison n’est plus disponible pour ce panier. Vérifiez le récapitulatif avant de réessayer.',
  'Invalid or expired verification code': 'Ce code est incorrect ou expiré. Demandez un nouveau code si nécessaire.',
  'Verification code was recently sent': 'Un code vient d’être demandé. Attendez une minute avant de réessayer.',
  'Verification email could not be sent': 'Le code n’a pas pu être envoyé pour le moment. Réessayez bientôt.',
}

export async function shopApi<T>(path: string, method = 'GET', body?: object): Promise<T> {
  if (hostedShopDemo) {
    const { hostedShopRequest, HostedDemoError } = await import('./shop-host-demo')
    try { return await hostedShopRequest(path, method, body) as T } catch (reason) {
      if (reason instanceof HostedDemoError) throw new ShopRequestError(reason.message, reason.status)
      throw new ShopRequestError('La simulation est momentanément indisponible.', 0)
    }
  }
  let response: Response
  try {
    response = await fetch(`/api/shop${path}`, {
      method,
      credentials: 'same-origin',
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
  } catch {
    throw new ShopRequestError('L’atelier est momentanément indisponible. Réessayez dans un instant.', 0)
  }
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    const message = shopErrors[data?.error] ?? (response.status === 429 ? 'Trop de tentatives. Réessayez dans un instant.'
      : response.status === 400 ? 'Certaines informations sont incorrectes. Vérifiez le formulaire.'
        : 'Ce service est momentanément indisponible.')
    throw new ShopRequestError(message, response.status)
  }
  return data as T
}

export const orderLabel: Record<string, string> = {
  new: 'Nouvelle', pending: 'En attente', confirmed: 'Confirmée', preparing: 'En préparation',
  delivering: 'En livraison', out_for_delivery: 'En livraison', delivered: 'Livrée', completed: 'Terminée', cancelled: 'Annulée',
  pending_payment: 'Paiement en attente',
}
