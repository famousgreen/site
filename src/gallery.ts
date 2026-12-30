import { useSyncExternalStore } from 'react'
import type { MouseEvent } from 'react'
import catalog from './gallery-photos.json'

export type GalleryGroup = keyof typeof catalog
export type Photo = {
  id: string
  thumb: [width: number, height: number]
  full: [width: number, height: number]
  aliases: string[]
}

function dimensions(values: number[]): [number, number] {
  return [values[0], values[1]]
}

export const galleries = Object.fromEntries(Object.entries(catalog).map(([group, rows]) => [
  group,
  rows.map((row, index): Photo => ({
    id: String(index + 1).padStart(3, '0'),
    thumb: dimensions(row[0] as number[]),
    full: dimensions(row[1] as number[]),
    aliases: (row[2] ?? []) as string[],
  })),
])) as Record<GalleryGroup, Photo[]>

export const photoAsset = (group: GalleryGroup, photo: Photo, edge: 640 | 1600) =>
  `${import.meta.env.BASE_URL}images/gallery/${group}/${photo.id}-${edge}.webp`

const hashEvents = ['hashchange', 'popstate', 'gallerychange'] as const
const readHash = () => window.location.hash
function subscribeHash(sync: () => void) {
  for (const event of hashEvents) window.addEventListener(event, sync)
  return () => {
    for (const event of hashEvents) window.removeEventListener(event, sync)
  }
}

export function useGallery(group: GalleryGroup | null, baseHash: string, featuredAliases: string[]) {
  const hash = useSyncExternalStore(subscribeHash, readHash)
  const photos = group ? galleries[group] : []
  const featured = featuredAliases.flatMap((alias) => photos.find((photo) => photo.aliases.includes(alias)) ?? [])
  const more = photos.filter((photo) => !featured.includes(photo))
  const ordered = [...featured, ...more]
  const prefix = `${baseHash}/photo/`
  const active = hash.startsWith(prefix) ? photos.find((photo) => photo.id === hash.slice(prefix.length)) : undefined
  const writeHash = (next: string) => {
    // Keep the case's history entry intact while stepping through photos.
    window.history.replaceState(window.history.state, '', next || (window.location.pathname + window.location.search))
    window.dispatchEvent(new Event('gallerychange'))
  }
  const open = (photo: Photo) => writeHash(`${prefix}${photo.id}`)
  const close = () => writeHash(baseHash === '#gallery' ? '' : baseHash)
  const link = (photo: Photo) => ({
    href: `${prefix}${photo.id}`,
    className: 'gallery-photo-link',
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      open(photo)
    },
  })
  const featuredLink = (alias: string) => {
    const photo = featured.find((item) => item.aliases.includes(alias))
    return photo ? link(photo) : undefined
  }

  return { group, more, ordered, active, open, close, link, featuredLink }
}
