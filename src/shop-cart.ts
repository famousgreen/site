import { useSyncExternalStore } from 'react'

export const shopCartStorageKey = 'tige-v1-basket'
const productId = /^[a-z0-9][a-z0-9_-]{0,63}$/
const maxQuantity = 20
const maxTypes = 30
const maxStoredLength = 8_192

type Lines = { id: string; quantity: number }[]
type CartSnapshot = Readonly<{ revision: string; lines: Lines }>
type CartStorage = Pick<Storage, 'getItem' | 'setItem'>
type CartSource = {
  storage: () => CartStorage | undefined
  watch?: (onChange: () => void) => () => void
}

function snapshot(revision: string, lines: Lines): CartSnapshot {
  for (const line of lines) Object.freeze(line)
  Object.freeze(lines)
  return Object.freeze({ revision, lines })
}

const emptyCart = snapshot('legacy:[]', [])

function sanitize(input: unknown, clamp = false): Lines {
  if (!Array.isArray(input)) return []
  const lines: Lines = []
  const seen = new Set<string>()
  for (const line of input) {
    if (line === null || typeof line !== 'object') continue
    const { id, quantity } = line
    if (typeof id !== 'string' || !productId.test(id) || seen.has(id)) continue
    if (!Number.isSafeInteger(quantity) || quantity < 1 || (!clamp && quantity > maxQuantity)) continue
    seen.add(id)
    lines.push({ id, quantity: Math.min(quantity, maxQuantity) })
    if (lines.length === maxTypes) break
  }
  return lines
}

function decode(raw: string | null): CartSnapshot {
  if (raw === null || raw.length > maxStoredLength) return emptyCart
  try {
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      const lines = sanitize(parsed)
      // Deterministic across tabs and reloads, without writing on mount.
      return lines.length ? snapshot(`legacy:${JSON.stringify(lines)}`, lines) : emptyCart
    }
    if (parsed && typeof parsed === 'object' && 'revision' in parsed && 'lines' in parsed) {
      const { revision, lines } = parsed
      if (typeof revision === 'string' && /^[a-z0-9_-]{1,128}$/i.test(revision) && Array.isArray(lines)) {
        return snapshot(revision, sanitize(lines))
      }
    }
  } catch { /* Invalid storage is an empty cart. */ }
  return emptyCart
}

function sameLines(a: Lines, b: Lines) {
  return a.length === b.length && a.every(({ id, quantity }, index) => id === b[index].id && quantity === b[index].quantity)
}

function newRevision() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

export function createShopCart({ storage, watch }: CartSource) {
  let current = emptyCart
  let notified = current
  let lastRaw: string | null | undefined
  let unwatch: (() => void) | undefined
  const listeners = new Set<() => void>()

  const read = () => {
    try {
      const area = storage()
      if (!area) return
      const raw = area.getItem(shopCartStorageKey)
      // Keep local edits after a denied write until storage actually changes.
      if (raw !== lastRaw && !(lastRaw === undefined && raw === null)) {
        const next = decode(raw)
        if (next.revision !== current.revision || !sameLines(next.lines, current.lines)) current = next
      }
      lastRaw = raw
      return area
    } catch { /* The cart remains usable in memory. */ }
  }

  const notify = () => {
    if (current === notified) return
    notified = current
    for (const listener of listeners) listener()
  }

  const getSnapshot = () => {
    read()
    return current
  }

  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    if (listeners.size === 1) {
      unwatch = watch?.(() => {
        read() // Queued storage events may describe an older state than the storage area.
        notify()
      })
      notified = getSnapshot()
    }
    return () => {
      listeners.delete(listener)
      if (!listeners.size) {
        unwatch?.()
        unwatch = undefined
      }
    }
  }

  const commit = (lines: Lines, area: CartStorage | undefined) => {
    if (!sameLines(lines, current.lines)) {
      current = snapshot(newRevision(), lines)
      if (area) {
        try {
          const raw = JSON.stringify(current)
          area.setItem(shopCartStorageKey, raw)
          lastRaw = raw
        } catch { /* Keep this update in memory. */ }
      }
    }
    const updated = current
    notify()
    return updated
  }

  const mutate = (transform: (lines: Lines) => Lines) => {
    const area = read()
    return commit(sanitize(transform(current.lines.map((line) => ({ ...line }))), true), area)
  }

  const clearIfRevision = (expected: string) => {
    // Check storage now, even if this tab hasn't received its storage event.
    const area = read()
    if (current.revision !== expected) {
      notify()
      return false
    }
    commit([], area)
    return true
  }

  return { getSnapshot, subscribe, mutate, clearIfRevision }
}

// Keep the factory importable by the Node tests without requiring DOM types.
type StorageListener = (event: { key: string | null }) => void
const browser = () => (globalThis as { window?: {
  localStorage: CartStorage
  addEventListener(type: 'storage', listener: StorageListener): void
  removeEventListener(type: 'storage', listener: StorageListener): void
} }).window

export const shopCart = createShopCart({
  storage: () => browser()?.localStorage,
  watch: (onChange) => {
    const window = browser()
    if (!window) return () => {}
    const onStorage: StorageListener = ({ key }) => {
      if (key === shopCartStorageKey || key === null) onChange()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  },
})

export function useShopCart() {
  return useSyncExternalStore(shopCart.subscribe, shopCart.getSnapshot, () => emptyCart)
}
