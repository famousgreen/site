import { useEffect, useId, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, X } from 'lucide-react'
import { photoAsset } from './gallery'
import type { Photo, useGallery } from './gallery'
import type { Lang } from './i18n'

const pageSize = 24
const text = {
  fr: { more: 'Autres photos', photo: 'Photo', of: 'sur', prev: 'Photo précédente', next: 'Photo suivante', close: 'Fermer la photo', pages: 'Pages de la galerie', page: 'Page' },
  en: { more: 'More photos', photo: 'Photo', of: 'of', prev: 'Previous photo', next: 'Next photo', close: 'Close photo', pages: 'Gallery pages', page: 'Page' },
  uk: { more: 'Більше фото', photo: 'Фото', of: 'з', prev: 'Попереднє фото', next: 'Наступне фото', close: 'Закрити фото', pages: 'Сторінки галереї', page: 'Сторінка' },
  ru: { more: 'Больше фото', photo: 'Фото', of: 'из', prev: 'Предыдущее фото', next: 'Следующее фото', close: 'Закрыть фото', pages: 'Страницы галереи', page: 'Страница' },
} satisfies Record<Lang, Record<string, string>>

export function PhotoGallery({ album, lang, headingLevel: Heading = 'h3' }: {
  album: ReturnType<typeof useGallery>
  lang: Lang
  headingLevel?: 'h2' | 'h3'
}) {
  const titleId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const preview = useRef<HTMLButtonElement>(null)
  const previous = useRef<Photo | undefined>(undefined)
  const [page, setPage] = useState(0)
  const { group, more, ordered, active, link, open, close } = album
  const enlarged = Boolean(active)
  const current = active ? ordered.indexOf(active) : -1
  const activeThumb = active ? more.indexOf(active) : -1
  const activePage = activeThumb < 0 ? page : Math.floor(activeThumb / pageSize)
  // Return to the selected photo's thumbnail page, including on a deep link.
  if (activePage !== page) setPage(activePage)
  const pageCount = Math.ceil(more.length / pageSize)
  const labels = text[lang]
  const photoLabel = (index: number) => `${labels.photo} ${index + 1} ${labels.of} ${ordered.length}`

  useEffect(() => {
    if (enlarged) preview.current?.focus()
  }, [enlarged])

  useEffect(() => {
    if (active) {
      previous.current = active
    } else if (previous.current) {
      const { href } = link(previous.current)
      const target = document.querySelector<HTMLElement>(`.gallery-photo-link[href="${href}"]`) ?? heading.current
      target?.focus()
      previous.current = undefined
    }
  }, [active, link])

  if (!group || !ordered.length) return null

  const move = (offset: number) => open(ordered[(current + offset + ordered.length) % ordered.length])

  return (
    <section className="photo-gallery" aria-labelledby={titleId}>
      <Heading id={titleId} ref={heading} tabIndex={-1}>{labels.more}</Heading>
      {active ? (
        <div className="gallery-preview" onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            close()
          } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault()
            move(event.key === 'ArrowLeft' ? -1 : 1)
          }
        }}>
          <div className="gallery-controls">
            <button type="button" ref={preview} onClick={close} aria-label={labels.close}><X aria-hidden="true" /></button>
            <p aria-live="polite">{photoLabel(current)}</p>
            <button type="button" onClick={() => move(-1)} aria-label={labels.prev}><ArrowLeft aria-hidden="true" /></button>
            <button type="button" onClick={() => move(1)} aria-label={labels.next}><ArrowRight aria-hidden="true" /></button>
          </div>
          <img
            src={photoAsset(group, active, 640)}
            srcSet={`${photoAsset(group, active, 640)} ${active.thumb[0]}w, ${photoAsset(group, active, 1600)} ${active.full[0]}w`}
            sizes="(max-width: 700px) calc(100vw - 32px), min(800px, 85vw)"
            width={active.full[0]} height={active.full[1]} alt={photoLabel(current)}
            decoding="async"
          />
        </div>
      ) : (
        <>
          <ul className="gallery-grid">
            {more.slice(page * pageSize, (page + 1) * pageSize).map((photo, index) => (
              <li key={photo.id}>
                <a {...link(photo)}>
                  <img src={photoAsset(group, photo, 640)} width={photo.thumb[0]} height={photo.thumb[1]}
                    alt={photoLabel(ordered.length - more.length + page * pageSize + index)} loading="lazy" decoding="async" />
                </a>
              </li>
            ))}
          </ul>
          {pageCount > 1 && <nav className="gallery-pages" aria-label={labels.pages}>
            {Array.from({ length: pageCount }, (_, index) => (
              <button key={index} type="button" aria-label={`${labels.page} ${index + 1}`}
                aria-current={index === page ? 'page' : undefined}
                onClick={() => { setPage(index); heading.current?.focus() }}>{index + 1}</button>
            ))}
          </nav>}
        </>
      )}
    </section>
  )
}
