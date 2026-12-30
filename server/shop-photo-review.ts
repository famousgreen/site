import { randomUUID } from 'node:crypto'
import { fail } from './shop-security.js'
import type { OrderPhotoReview, ShopOrder, ShopState } from './shop-store.js'

export const photoReviewWindow = 15 * 60_000
export const photoStoreLimit = 12 * 1024 * 1024 // Total bytes of base64 in the JSON snapshot.
export const photoVersionPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/

type PhotoImage = NonNullable<OrderPhotoReview['image']>
type PhotoReviewStatus = OrderPhotoReview['status'] | 'awaiting_photo' | 'declined'
type PhotoReviewView = {
  status: PhotoReviewStatus
  version?: string
  imageUrl?: string
  expiresAt?: string
  canRequestChanges: boolean
}

const isFinal = (order: ShopOrder) =>
  order.status === 'cancelled' || order.status === 'out_for_delivery' || order.status === 'delivered'

const canReview = (order: ShopOrder) =>
  order.delivery.photoRequested === true && (order.status === 'confirmed' || order.status === 'preparing')
  && (order.mode === 'stripe' ? order.paymentStatus === 'paid' : order.paymentStatus === order.mode)

const statusAt = (order: ShopOrder, review: OrderPhotoReview, now: number): OrderPhotoReview['status'] =>
  review.status !== 'approved' && (review.expiresAt <= now || isFinal(order)) ? 'expired' : review.status

const visibleImage = (order: ShopOrder, review: OrderPhotoReview, now: number) =>
  isFinal(order) || review.expiresAt <= now || review.status === 'expired' ? undefined : review.image

export const photoReviewView = (order: ShopOrder, now: number, imageEnabled: boolean): PhotoReviewView | undefined => {
  if (!order.delivery.photoRequested) return
  if (order.photoReviewDeclined) return { status: 'declined', canRequestChanges: false }
  const review = order.photoReview
  if (!review) return isFinal(order) ? undefined : { status: 'awaiting_photo', canRequestChanges: false }
  const status = statusAt(order, review, now)
  return {
    status, version: review.version, expiresAt: new Date(review.expiresAt).toISOString(),
    ...(imageEnabled && visibleImage(order, review, now) ? {
      imageUrl: `/api/shop/orders/${order.id}/photo/${review.version}`,
    } : {}),
    canRequestChanges: imageEnabled && status === 'pending' && review.revision === 1,
  }
}

export const photoImage = (order: ShopOrder, version: string, now: number) => {
  const review = order.photoReview
  if (order.delivery.photoRequested && review?.version === version) return visibleImage(order, review, now)
}

export const allowPhotoUpload = (order: ShopOrder, now: number) => {
  if (!canReview(order) || order.photoReviewDeclined) return fail(409, 'This order is not eligible for a review photo')
  const review = order.photoReview
  if (review && (review.revision !== 1 || statusAt(order, review, now) !== 'changes_requested')) {
    return fail(409, 'A replacement photo has not been requested or the review is closed')
  }
}

export const declineOrderPhoto = (order: ShopOrder) => {
  if (order.photoReviewDeclined) return // Safe retry.
  if (!canReview(order) || order.photoReview) return fail(409, 'Only an unfulfilled photo request can be declined')
  order.photoReviewDeclined = true
}

export const finishOrderPhoto = (order: ShopOrder, now: number) => {
  const { photoReview: review } = order
  if (!review) return
  review.status = statusAt(order, review, now)
  if (!visibleImage(order, review, now)) delete review.image
}

export const setOrderPhoto = (state: ShopState, order: ShopOrder, image: PhotoImage, now: number) => {
  allowPhotoUpload(order, now)
  let total = image.base64.length
  for (const other of state.orders) {
    if (other === order) continue
    finishOrderPhoto(other, now)
    total += other.photoReview?.image?.base64.length ?? 0
  }
  if (total > photoStoreLimit) return fail(507, 'Photo storage is temporarily full')
  order.photoReview = {
    status: 'pending', version: randomUUID(), revision: order.photoReview ? 2 : 1,
    expiresAt: now + photoReviewWindow, image,
  }
}

export const decideOrderPhoto = (order: ShopOrder, version: unknown, decision: unknown, now: number) => {
  if (typeof version !== 'string' || !photoVersionPattern.test(version)) return fail(400, 'Invalid photo version')
  if (decision !== 'approve' && decision !== 'request_changes') return fail(400, 'Invalid photo decision')
  const review = order.photoReview
  if (!canReview(order) || !review || review.version !== version) return fail(409, 'This photo is no longer available for review')
  const status = statusAt(order, review, now)
  const desired = decision === 'approve' ? 'approved' : 'changes_requested'
  if (status === desired) return // Safe retry of the decision on the same version.
  if (status !== 'pending') return fail(409, 'This photo is no longer available for review')
  if (desired === 'changes_requested' && review.revision !== 1) return fail(409, 'A modification has already been requested')
  review.status = desired
}

export const hasActivePhotoReview = (order: ShopOrder, now: number) => {
  if (!order.delivery.photoRequested || order.photoReviewDeclined) return false
  if (!order.photoReview) return true
  const status = statusAt(order, order.photoReview, now)
  return status === 'pending' || status === 'changes_requested'
}
