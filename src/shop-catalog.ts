export type ShopCategory = 'classic' | 'exotic' | 'market'
export type ShopProduct = {
  id: string
  name: string
  description: string
  category: ShopCategory
  price: number
  image: string
  label: string
  active: boolean
  available?: number
  readonly familyId?: string
  readonly sizeLabel?: string
}

const rosePoudre = {
  id: 'rose-poudre', name: 'Rose poudré', description: 'Des pivoines roses et des feuillages légers, comme une brassée cueillie au jardin.',
  category: 'classic', price: 4800, image: '/images/fleurs/peonies.webp', label: 'LE PLUS OFFERT', active: true, sizeLabel: 'Classique',
} as const satisfies ShopProduct

export const shopProducts: ShopProduct[] = [
  rosePoudre,
  { id: 'plein-soleil', name: 'Plein soleil', description: 'Une brassée de renoncules aux nuances d’orange et de miel.', category: 'classic', price: 4200, image: '/images/fleurs/ranunculus.webp', label: 'DE SAISON', active: true },
  { id: 'blanc-matin', name: 'Blanc matin', description: 'Des fleurs ivoire, quelques tiges souples, et rien de trop.', category: 'classic', price: 5200, image: '/images/fleurs/white.webp', label: '', active: true },
  { id: 'hors-piste', name: 'Hors-piste', description: 'L’anthurium donne le ton dans une composition aux lignes franches.', category: 'exotic', price: 6400, image: '/images/fleurs/anthurium.webp', label: 'SIGNATURE', active: true },
  { id: 'minuit', name: 'Minuit à Java', description: 'Orchidées et feuillages contrastés, pour changer des fleurs sages.', category: 'exotic', price: 7200, image: '/images/fleurs/orchid.webp', label: '', active: true },
  { id: 'vase', name: 'Le vase en grès', description: 'Des lignes simples et un émail crème qui laisse les fleurs prendre la place.', category: 'market', price: 2400, image: '/images/fleurs/vase.webp', label: '', active: true },
  { id: 'macarons', name: 'Six macarons', description: 'Une petite boîte de macarons assortis. Contient notamment œufs, lait et fruits à coque.', category: 'market', price: 1600, image: '/images/fleurs/macarons.webp', label: '', active: true },
  { id: 'bougie', name: 'La bougie du soir', description: 'Une bougie aux notes douces à allumer quand la lumière baisse.', category: 'market', price: 2200, image: '/images/fleurs/candle.webp', label: '', active: true },
  { ...rosePoudre, id: 'rose-poudre-genereux', name: 'Rose poudré — Généreux', price: 6800, familyId: rosePoudre.id, sizeLabel: 'Généreux' },
]

export const shopPlans = [
  { id: 'mensuel', name: 'Tous les mois', price: 4400 },
  { id: 'quinzaine', name: 'Tous les quinze jours', price: 3900 },
] as const

export const shopDelivery = 700

export const shopDeliveryWindows = {
  morning: 'Matin',
  afternoon: 'Après-midi',
} as const
export type ShopDeliveryWindow = keyof typeof shopDeliveryWindows

export const isShopDeliveryWindow = (value: unknown): value is ShopDeliveryWindow =>
  typeof value === 'string' && Object.hasOwn(shopDeliveryWindows, value)
