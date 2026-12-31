import { useEffect, useId, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { galleries, photoAsset } from './gallery'
import type { Lang } from './i18n'
import { shootRailOrder } from './shoot-rail-order'

const copy = {
  fr: { photos: 'photos', previous: 'Photos précédentes', next: 'Photos suivantes' },
  en: { photos: 'photos', previous: 'Previous photos', next: 'Next photos' },
  uk: { photos: 'фото', previous: 'Попередні фото', next: 'Наступні фото' },
  ru: { photos: 'фото', previous: 'Предыдущие фото', next: 'Следующие фото' },
}

export function ShootRail({ group, name, lang }: { group: keyof typeof shootRailOrder; name: string; lang: Lang }) {
  const rail = useRef<HTMLDivElement>(null)
  const railId = useId()
  const [edges, setEdges] = useState({ start: true, end: false })
  const photos = shootRailOrder[group].map((id) => galleries[group][id - 1])
  const labels = copy[lang]
  const move = (direction: -1 | 1) => {
    const element = rail.current
    if (element) element.scrollBy({ left: direction * element.clientWidth * .85 })
  }

  useEffect(() => {
    const element = rail.current
    if (!element) return
    const sync = () => {
      const start = element.scrollLeft <= 1
      const end = element.scrollLeft >= element.scrollWidth - element.clientWidth - 1
      setEdges((old) => old.start === start && old.end === end ? old : { start, end })
    }
    const resize = new ResizeObserver(sync)
    resize.observe(element)
    element.addEventListener('scroll', sync, { passive: true })
    return () => {
      resize.disconnect()
      element.removeEventListener('scroll', sync)
    }
  }, [])

  return (
    <div className="shoot-gallery">
      <div className="shoot-rail-controls">
        <span>{photos.length} {labels.photos}</span>
        <button type="button" aria-controls={railId} aria-label={`${name}: ${labels.previous}`} aria-disabled={edges.start}
          onClick={() => { if (!edges.start) move(-1) }}><ArrowLeft aria-hidden="true" /></button>
        <button type="button" aria-controls={railId} aria-label={`${name}: ${labels.next}`} aria-disabled={edges.end}
          onClick={() => { if (!edges.end) move(1) }}><ArrowRight aria-hidden="true" /></button>
      </div>
      <div className="shoot-rail" id={railId} ref={rail} role="region" aria-label={`${name} — ${photos.length} ${labels.photos}`} tabIndex={0}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
          const element = event.currentTarget
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            move(event.key === 'ArrowLeft' ? -1 : 1)
          } else if (event.key === 'Home' || event.key === 'End') {
            element.scrollTo({ left: event.key === 'Home' ? 0 : element.scrollWidth })
          } else return
          event.preventDefault()
        }}>
        <ul className="shoot-rail-track" role="list">
          {photos.map((photo, index) => (
            <li key={photo.id}>
              <img src={photoAsset(group, photo, 640)} width={photo.thumb[0]} height={photo.thumb[1]}
                alt={`${name} — ${index + 1}/${photos.length}`} loading="lazy" decoding="async" draggable={false} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
