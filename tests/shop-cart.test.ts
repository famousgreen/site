import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createShopCart, shopCartStorageKey } from '../src/shop-cart.js'

function fixture(initial: string | null = null) {
  let raw = initial
  let writes = 0
  const watchers = new Set<() => void>()
  const storage = {
    getItem(key: string) {
      assert.equal(key, shopCartStorageKey)
      return raw
    },
    setItem(key: string, value: string) {
      assert.equal(key, shopCartStorageKey)
      raw = value
      writes++
    },
  }
  const openTab = () => createShopCart({
    storage: () => storage,
    watch: (onChange) => {
      watchers.add(onChange)
      return () => { watchers.delete(onChange) }
    },
  })
  return {
    storage, openTab,
    get writes() { return writes },
    get watching() { return watchers.size },
    events: () => { for (const watcher of watchers) watcher() },
    replace: (value: string | null) => { raw = value },
  }
}

const rose = { id: 'rose-poudre', quantity: 1 }
const vase = { id: 'vase', quantity: 1 }
const chocolates = { id: 'chocolats', quantity: 1 }

test('reads legacy lines without rewriting and migrates on the first edit', () => {
  const initial = [{ ...rose, note: 'do not persist' }, vase]
  const f = fixture(JSON.stringify(initial))
  const tab = f.openTab()
  const legacy = tab.getSnapshot()
  assert.deepEqual(legacy.lines, [rose, vase])
  assert.strictEqual(tab.getSnapshot(), legacy)
  assert.equal(f.openTab().getSnapshot().revision, legacy.revision)
  assert.strictEqual(tab.mutate((lines) => lines), legacy)
  assert.equal(f.writes, 0)

  const updated = tab.mutate((lines) => [...lines, chocolates])
  assert.notEqual(updated.revision, legacy.revision)
  assert.deepEqual(JSON.parse(f.storage.getItem(shopCartStorageKey)!), updated)
  assert.deepEqual(updated.lines, [rose, vase, chocolates])
  assert.deepEqual(f.openTab().getSnapshot(), updated)
  assert.equal(f.writes, 1)
})

test('drops invalid and duplicate stored lines and bounds both quantities and unique items', () => {
  const f = fixture(JSON.stringify({
    revision: 'from-earlier',
    lines: [
      null, 'rose-poudre', {}, rose, { ...rose, quantity: 20 },
      { id: 'bad space', quantity: 1 }, { id: 'x'.repeat(65), quantity: 1 },
      { id: 'too-many', quantity: 21 }, { id: 'zero', quantity: 0 },
      { id: 'fraction', quantity: 1.5 }, { id: 'string', quantity: '2' },
      ...Array.from({ length: 34 }, (_, index) => ({ id: `flower-${index}`, quantity: 20 })),
    ],
  }))
  const tab = f.openTab()
  const stored = tab.getSnapshot()
  assert.equal(stored.revision, 'from-earlier')
  assert.equal(stored.lines.length, 30)
  assert.deepEqual(stored.lines[0], rose)
  assert.deepEqual(stored.lines.at(-1), { id: 'flower-28', quantity: 20 })

  const updated = tab.mutate((lines) => [
    { ...vase, quantity: 25 }, { ...vase, quantity: 3 }, ...lines,
  ])
  assert.deepEqual(updated.lines[0], { ...vase, quantity: 20 })
  assert.equal(updated.lines.length, 30)
  assert.deepEqual(stored.lines[0], rose)
  assert.equal(f.writes, 1)
})

test('invalid envelopes and oversized payloads are ignored without rewriting', () => {
  const f = fixture()
  const tab = f.openTab()
  for (const malformed of [
    '{', 'null', '{"revision":"from-earlier","lines":{}}',
    '{"revision":0,"lines":[{"id":"vase","quantity":1}]}',
    JSON.stringify([{ ...rose, unrelated: 'x'.repeat(9000) }]),
  ]) {
    f.replace(malformed)
    assert.deepEqual(tab.getSnapshot().lines, [])
  }
  assert.equal(f.writes, 0)
})

test('a bundled mutation uses current storage, not the last rendered cart', () => {
  const f = fixture()
  const tabA = f.openTab()
  const tabB = f.openTab()
  const observed: string[] = []
  const unsubscribe = tabB.subscribe(() => observed.push(tabB.getSnapshot().revision))
  assert.deepEqual(tabB.getSnapshot().lines, [])
  tabA.mutate(() => [rose])
  // Remote storage events are still queued when this tab adds a bouquet and extras.
  const next = tabB.mutate((lines) => {
    lines[0].quantity++
    return [...lines, vase, chocolates]
  })
  assert.deepEqual(next.lines, [{ ...rose, quantity: 2 }, vase, chocolates])
  assert.deepEqual(observed, [next.revision])
  assert.deepEqual(tabA.getSnapshot(), next)
  assert.equal(f.writes, 2)
  unsubscribe()
})

test('subscribers observe latest cross-tab snapshots without echoing or replaying writes', () => {
  const f = fixture()
  const tabA = f.openTab()
  const tabB = f.openTab()
  const seen: string[] = []
  const unsubscribe = tabB.subscribe(() => seen.push(tabB.getSnapshot().revision))
  assert.equal(f.watching, 1)
  tabA.mutate(() => [rose])
  const latest = tabA.mutate((lines) => [...lines, vase])
  assert.deepEqual(tabB.getSnapshot(), latest)
  f.events()
  f.events()
  assert.deepEqual(seen, [latest.revision])
  assert.equal(f.writes, 2)

  unsubscribe()
  assert.equal(f.watching, 0)
  f.replace(null)
  f.events()
  assert.deepEqual(seen, [latest.revision])
  const unsubscribeAgain = tabB.subscribe(() => seen.push(tabB.getSnapshot().revision))
  assert.deepEqual(tabB.getSnapshot().lines, [])
  assert.deepEqual(seen, [latest.revision])
  unsubscribeAgain()
})

test('confirmation clears only the submitted revision, including after reload', () => {
  const f = fixture(JSON.stringify([rose]))
  const cart = f.openTab()
  const other = f.openTab()
  const submitted = cart.getSnapshot().revision
  const withExtras = other.mutate((lines) => [...lines, vase])
  assert.equal(cart.clearIfRevision(submitted), false)
  assert.deepEqual(cart.getSnapshot(), withExtras)
  assert.equal(f.writes, 1)

  const editedBack = other.mutate(() => [rose])
  assert.notEqual(editedBack.revision, submitted)
  assert.equal(f.openTab().clearIfRevision(submitted), false)
  assert.equal(f.openTab().clearIfRevision(editedBack.revision), true)
  const cleared = other.getSnapshot()
  assert.deepEqual(cleared.lines, [])
  assert.notEqual(cleared.revision, editedBack.revision)
  assert.equal(f.writes, 3)
})

test('falling back to memory does not overwrite unknown or newer storage', () => {
  const f = fixture()
  let deniedRead = true
  let deniedWrite = false
  const tab = createShopCart({
    storage: () => ({
      getItem(key) {
        if (deniedRead) throw new Error('read denied')
        return f.storage.getItem(key)
      },
      setItem(key, value) {
        if (deniedWrite) throw new Error('quota exceeded')
        f.storage.setItem(key, value)
      },
    }),
  })
  const inMemory = tab.mutate(() => [rose])
  assert.strictEqual(tab.getSnapshot(), inMemory)
  assert.equal(f.writes, 0)
  deniedRead = false
  deniedWrite = true
  const withVase = tab.mutate((lines) => [...lines, vase])
  assert.deepEqual(withVase.lines, [rose, vase])
  assert.strictEqual(tab.getSnapshot(), withVase)
  assert.equal(f.writes, 0)

  const fresh = f.openTab().mutate(() => [chocolates])
  assert.equal(tab.clearIfRevision(withVase.revision), false)
  assert.deepEqual(tab.getSnapshot(), fresh)
  deniedWrite = false
  assert.deepEqual(tab.mutate((lines) => [...lines, rose]).lines, [chocolates, rose])
  assert.equal(f.writes, 2)
})
