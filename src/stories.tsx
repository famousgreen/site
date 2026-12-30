import { useEffect, useRef } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, AtSign, X } from 'lucide-react'
import type { Lang } from './i18n'
import { PhotoGallery } from './PhotoGallery'
import { useGallery } from './gallery'

export type StoryId = 'portrait' | 'wedding' | 'couple' | 'family'

type StoryCopy = {
  category: string
  location: string
  brief: string
  realization: string
  deliverable: string
}

type LocalizedContent = {
  about: {
    label: string
    title: string
    lead: string
    paragraphs: [string, string]
    alt: string
    geoLabel: string
    geo: [{ place: string; text: string }, { place: string; text: string }]
    factsLabel: string
    factLabels: [string, string, string, string]
    cta: string
  }
  cases: {
    label: string
    title: string
    open: string
    brief: string
    realization: string
    category: string
    location: string
    year: string
    deliverable: string
  }
  viewer: {
    back: string
    close: string
    book: string
    prev: string
    next: string
    counter: (current: number, total: number) => string
  }
  stories: Record<StoryId, StoryCopy>
}

const storyMeta: Array<{ id: StoryId; title: string; year: string; images: string[] }> = [
  { id: 'portrait', title: 'Paris, en mouvement', year: '2026', images: ['individual-city', 'individual-noir', 'individual-red', 'individual-light', 'individual-fountain'] },
  { id: 'wedding', title: 'Étretat, un jour de vent', year: '2026', images: ['wedding-window', 'wedding-eiffel', 'wedding-kiss', 'wedding-portrait', 'wedding-wide'] },
  { id: 'couple', title: 'Deux, près de la Seine', year: '2026', images: ['couple-eiffel', 'couple-close', 'couple-bench', 'couple-distance', 'couple-hands'] },
  { id: 'family', title: 'Une promenade en famille', year: '2026', images: ['family-walk', 'family-portrait', 'family-detail', 'family-street', 'family-shadow'] },
]

const content: Record<Lang, LocalizedContent> = {
  fr: {
    about: {
      label: 'À propos',
      title: 'Photographe à Paris et en Normandie',
      lead: 'Je m’appelle Hanna, laissez-moi vous parler un peu de moi.',
      paragraphs: [
        'Mon parcours de photographe a commencé il y a neuf ans en Ukraine, avec le portrait, la famille et le couple. Il y a cinq ans, la vie m’a conduite à Paris, une ville devenue une source d’inspiration.',
        'Une séance est plus que de belles images. Je vous aide à choisir les tenues et les lieux, je vous guide avec douceur et je crée un espace où vous pouvez rester vous-même.',
      ],
      alt: 'Hanna Chauvat, photographe rousse tenant son appareil',
      geoLabel: 'Géographie',
      geo: [
        { place: 'Paris', text: 'Studios, rues et quais. Portraits, couples et familles.' },
        { place: 'Normandie', text: 'Étretat, Honfleur et la côte. Mariages et séances intimes.' },
      ],
      factsLabel: 'En chiffres',
      factLabels: ['ans derrière l’objectif', 'mariages et séances', 'bases : Paris et Normandie', 'projets de marque'],
      cta: 'Discuter de votre séance',
    },
    cases: { label: 'Séries', title: 'Histoires photographiques', open: 'Ouvrir la série', brief: 'Demande du client', realization: 'Comment je l’ai réalisée', category: 'Catégorie', location: 'Lieu', year: 'Année', deliverable: 'Livraison' },
    viewer: { back: 'Retour aux séries', close: 'Fermer la série', book: 'Réserver une séance similaire', prev: 'Série précédente', next: 'Série suivante', counter: (current, total) => `${current} sur ${total}` },
    stories: {
      portrait: { category: 'Portrait / éditorial', location: 'Paris', brief: 'Créer un portrait parisien naturel, sans studio ni poses figées.', realization: 'Nous avons marché entre façades claires et rues calmes, en alternant mouvement, détails et lumière graphique.', deliverable: '30 images retouchées' },
      wedding: { category: 'Mariage intime', location: 'Étretat, Normandie', brief: 'Raconter une journée à deux sur la côte, avec le vent et la lumière changeante.', realization: 'J’ai construit la série du matin aux falaises, en gardant les gestes spontanés et le paysage comme fil narratif.', deliverable: '320 images et album' },
      couple: { category: 'Couple', location: 'Paris, Seine', brief: 'Photographier la proximité sans mise en scène romantique conventionnelle.', realization: 'Une promenade lente, des pauses simples et une direction légère ont donné une histoire vivante et intime.', deliverable: '40 images retouchées' },
      family: { category: 'Famille', location: 'Paris', brief: 'Garder le rythme réel d’une promenade en famille, sans demander aux enfants de poser.', realization: 'J’ai suivi les jeux, les mains et les regards, puis composé une série où les petits gestes relient chaque image.', deliverable: '50 images retouchées' },
    },
  },
  en: {
    about: {
      label: 'About',
      title: 'Photographer in Paris and Normandy',
      lead: 'My name is Hanna. Let me tell you a little about myself.',
      paragraphs: [
        'My path in photography began nine years ago in Ukraine, with portrait, family and couple work. Five years ago life brought me to Paris, a city that became a source of inspiration.',
        'A shoot is more than beautiful pictures. I help with clothes and locations, offer gentle direction and create space for you to remain yourself.',
      ],
      alt: 'Hanna Chauvat, a red-haired photographer holding her camera',
      geoLabel: 'Geography',
      geo: [
        { place: 'Paris', text: 'Studios, streets and quays. Portraits, couples and families.' },
        { place: 'Normandy', text: 'Étretat, Honfleur and the coast. Weddings and intimate sessions.' },
      ],
      factsLabel: 'In numbers',
      factLabels: ['years behind the camera', 'weddings and sessions', 'bases: Paris and Normandy', 'brand projects'],
      cta: 'Discuss your shoot',
    },
    cases: { label: 'Series', title: 'Photographic stories', open: 'Open series', brief: 'Client brief', realization: 'How I realised it', category: 'Category', location: 'Location', year: 'Year', deliverable: 'Delivered' },
    viewer: { back: 'Back to series', close: 'Close series', book: 'Book a similar shoot', prev: 'Previous series', next: 'Next series', counter: (current, total) => `${current} of ${total}` },
    stories: {
      portrait: { category: 'Portrait / editorial', location: 'Paris', brief: 'Create a natural Paris portrait without a studio or fixed poses.', realization: 'We walked between pale façades and quiet streets, mixing movement, details and graphic light.', deliverable: '30 retouched images' },
      wedding: { category: 'Intimate wedding', location: 'Étretat, Normandy', brief: 'Tell the story of a day for two on the coast, with wind and changing light.', realization: 'I built the series from morning to the cliffs, keeping spontaneous gestures and the landscape as its thread.', deliverable: '320 images and album' },
      couple: { category: 'Couple', location: 'Paris, Seine', brief: 'Photograph closeness without conventional romantic staging.', realization: 'A slow walk, simple pauses and light direction made the story feel alive and intimate.', deliverable: '40 retouched images' },
      family: { category: 'Family', location: 'Paris', brief: 'Keep the real rhythm of a family walk without asking children to pose.', realization: 'I followed games, hands and glances, then shaped a series connected by small gestures.', deliverable: '50 retouched images' },
    },
  },
  uk: {
    about: {
      label: 'Про мене',
      title: 'Фотограф у Парижі та Нормандії',
      lead: 'Мене звати Hanna. Розповім трохи про себе.',
      paragraphs: [
        'Мій шлях у фотографії почався дев’ять років тому в Україні з портретних, сімейних і парних зйомок. П’ять років тому життя привело мене до Парижа — міста, що стало джерелом натхнення.',
        'Зйомка — це більше, ніж красиві кадри. Я допоможу з образами й локаціями, делікатно підкажу рухи та створю простір, де можна залишатися собою.',
      ],
      alt: 'Рудоволоса фотографка Hanna Chauvat з камерою',
      geoLabel: 'Географія',
      geo: [
        { place: 'Париж', text: 'Студії, вулиці та набережні. Портрети, пари й сім’ї.' },
        { place: 'Нормандія', text: 'Етрета, Онфлер і узбережжя. Весілля та камерні зйомки.' },
      ],
      factsLabel: 'У цифрах',
      factLabels: ['років за камерою', 'весіль і зйомок', 'бази: Париж і Нормандія', 'проєктів для брендів'],
      cta: 'Обговорити зйомку',
    },
    cases: { label: 'Серії', title: 'Фотографічні історії', open: 'Відкрити серію', brief: 'Запит клієнта', realization: 'Як я це реалізувала', category: 'Категорія', location: 'Локація', year: 'Рік', deliverable: 'Результат' },
    viewer: { back: 'Назад до серій', close: 'Закрити серію', book: 'Забронювати схожу зйомку', prev: 'Попередня серія', next: 'Наступна серія', counter: (current, total) => `${current} з ${total}` },
    stories: {
      portrait: { category: 'Портрет / editorial', location: 'Париж', brief: 'Створити природний паризький портрет без студії та застиглих поз.', realization: 'Ми гуляли світлими фасадами й тихими вулицями, поєднуючи рух, деталі та графічне світло.', deliverable: '30 фото в ретуші' },
      wedding: { category: 'Камерне весілля', location: 'Етрета, Нормандія', brief: 'Розповісти день для двох на узбережжі з вітром і мінливим світлом.', realization: 'Я побудувала серію від ранку до скель, зберігаючи спонтанні жести й пейзаж як наскрізну лінію.', deliverable: '320 фото й альбом' },
      couple: { category: 'Пара', location: 'Париж, Сена', brief: 'Показати близькість без звичних романтичних постановок.', realization: 'Повільна прогулянка, прості паузи й легка режисура створили живу та близьку історію.', deliverable: '40 фото в ретуші' },
      family: { category: 'Сім’я', location: 'Париж', brief: 'Зберегти справжній ритм сімейної прогулянки, не змушуючи дітей позувати.', realization: 'Я стежила за іграми, руками й поглядами, а потім зібрала серію, яку поєднують маленькі жести.', deliverable: '50 фото в ретуші' },
    },
  },
  ru: {
    about: {
      label: 'Обо мне',
      title: 'Фотограф в Париже и Нормандии',
      lead: 'Меня зовут Hanna, расскажу вам немного о себе.',
      paragraphs: [
        'Мой путь в фотографии начался девять лет назад в Украине с портретной, семейной и парной съёмки. Пять лет назад жизнь привела меня в Париж — город, который стал источником вдохновения.',
        'Для меня съёмка — это больше, чем красивые кадры. Я помогу с образами и локациями, подскажу, как двигаться, и создам атмосферу, в которой можно расслабиться и быть собой.',
      ],
      alt: 'Рыжеволосая фотограф Hanna Chauvat с камерой',
      geoLabel: 'География',
      geo: [
        { place: 'Париж', text: 'Студии, улицы и набережные. Портреты, пары и семьи.' },
        { place: 'Нормандия', text: 'Этрета, Онфлёр и побережье. Свадьбы и камерные съёмки.' },
      ],
      factsLabel: 'В цифрах',
      factLabels: ['лет за камерой', 'свадеб и съёмок', 'базы: Париж и Нормандия', 'проектов для брендов'],
      cta: 'Обсудить съёмку',
    },
    cases: { label: 'Серии', title: 'Фотографические истории', open: 'Открыть серию', brief: 'Запрос клиента', realization: 'Как я реализовала', category: 'Категория', location: 'Локация', year: 'Год', deliverable: 'Результат' },
    viewer: { back: 'Назад к сериям', close: 'Закрыть серию', book: 'Забронировать похожую съёмку', prev: 'Предыдущая серия', next: 'Следующая серия', counter: (current, total) => `${current} из ${total}` },
    stories: {
      portrait: { category: 'Портрет / editorial', location: 'Париж', brief: 'Создать естественный парижский портрет без студии и застывших поз.', realization: 'Мы гуляли между светлыми фасадами и тихими улицами, чередуя движение, детали и графичный свет.', deliverable: '30 фото в ретуши' },
      wedding: { category: 'Камерная свадьба', location: 'Этрета, Нормандия', brief: 'Рассказать день для двоих на побережье с ветром и меняющимся светом.', realization: 'Я выстроила серию от утра до скал, сохраняя спонтанные жесты и пейзаж как общую линию.', deliverable: '320 фото и альбом' },
      couple: { category: 'Пара', location: 'Париж, Сена', brief: 'Показать близость без привычной романтической постановки.', realization: 'Медленная прогулка, простые паузы и лёгкая режиссура создали живую и близкую историю.', deliverable: '40 фото в ретуши' },
      family: { category: 'Семья', location: 'Париж', brief: 'Сохранить реальный ритм семейной прогулки, не заставляя детей позировать.', realization: 'Я следовала за играми, руками и взглядами, а затем собрала серию, связанную маленькими жестами.', deliverable: '50 фото в ретуши' },
    },
  },
}

function Picture({ name, alt, loading = 'lazy' }: { name: string; alt: string; loading?: 'lazy' | 'eager' }) {
  const image = `${import.meta.env.BASE_URL}images/hanna/${name}`
  return <picture><source srcSet={`${image}.avif`} type="image/avif" /><source srcSet={`${image}.webp`} type="image/webp" /><img src={`${image}.jpg`} alt={alt} loading={loading} decoding="async" /></picture>
}

export function About({ lang, onBook }: { lang: Lang; onBook: () => void }) {
  const copy = content[lang].about
  const facts = ['9', '140+', '2', '35']
  return (
    <section className="about about-full" id="about" aria-labelledby="about-title">
      <header className="about-head">
        <p className="label">{copy.label}</p>
        <h2 className="about-title" id="about-title">{copy.title}</h2>
      </header>
      <div className="about-body">
        <figure className="about-portrait">
          <Picture name="about-hanna-camera" alt={copy.alt} />
          <figcaption>Hanna Chauvat — Paris / Normandie</figcaption>
        </figure>
        <div className="about-text">
          <h3>{copy.lead}</h3>
          {copy.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          <div className="about-actions">
            <button className="primary-cta" type="button" onClick={onBook}>{copy.cta}<ArrowUpRight aria-hidden="true" /></button>
            <a className="social-icon" href="#" aria-label="Instagram, link pending confirmation" aria-disabled="true" onClick={(event) => event.preventDefault()}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r=".75" fill="currentColor" stroke="none" /></svg></a>
            <a className="social-icon" href="#" aria-label="Threads, link pending confirmation" aria-disabled="true" onClick={(event) => event.preventDefault()}><AtSign aria-hidden="true" /></a>
          </div>
        </div>
        <div className="about-geo">
          <h3 className="label">{copy.geoLabel}</h3>
          <ul>{copy.geo.map((item) => <li key={item.place}><strong>{item.place}</strong><span>{item.text}</span></li>)}</ul>
        </div>
        <div className="about-facts">
          <h3 className="label">{copy.factsLabel}</h3>
          <dl>{facts.map((value, index) => <div key={copy.factLabels[index]}><dt>{value}</dt><dd>{copy.factLabels[index]}</dd></div>)}</dl>
        </div>
      </div>
    </section>
  )
}

export function Cases({ lang, onOpen }: { lang: Lang; onOpen: (id: StoryId) => void }) {
  const copy = content[lang]
  return (
    <section className="cases cases-full" id="cases" aria-labelledby="cases-title">
      <p className="label">{copy.cases.label}</p>
      <h2 className="section-title" id="cases-title">{copy.cases.title}</h2>
      <ul className="case-list">
        {storyMeta.map((story, index) => {
          const item = copy.stories[story.id]
          return (
            <li className={`case-card case-${index + 1}`} key={story.id}>
              <article>
                <a className="case-cover" href={`#case/${story.id}`} onClick={(event) => { event.preventDefault(); onOpen(story.id) }}>
                  <figure><Picture name={story.images[0]} alt={story.title} /></figure>
                </a>
                <p className="case-meta"><span>{String(index + 1).padStart(2, '0')}</span><span>{item.category}</span><span>{item.location}</span></p>
                <h3><button className="case-open" type="button" aria-haspopup="dialog" onClick={() => onOpen(story.id)}>{story.title}</button></h3>
                <div className="case-summary"><div><strong>{copy.cases.brief}</strong><p>{item.brief}</p></div><div><strong>{copy.cases.realization}</strong><p>{item.realization}</p></div></div>
                <button className="case-more" type="button" onClick={() => onOpen(story.id)}>{copy.cases.open}<ArrowUpRight aria-hidden="true" /></button>
              </article>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function StoryViewer({ lang, activeId, onClose, onNavigate, onBook }: { lang: Lang; activeId: StoryId; onClose: () => void; onNavigate: (id: StoryId) => void; onBook: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const index = storyMeta.findIndex(({ id }) => id === activeId)
  const story = storyMeta[index]
  const copy = content[lang]
  const item = copy.stories[activeId]
  const previous = storyMeta[(index + storyMeta.length - 1) % storyMeta.length]
  const next = storyMeta[(index + 1) % storyMeta.length]
  const album = useGallery(activeId === 'portrait' ? 'individual' : activeId, `#case/${activeId}`, story.images)

  useEffect(() => {
    const focused = document.activeElement as HTMLElement | null
    document.body.classList.add('modal-open')
    if (!ref.current?.querySelector('.gallery-preview')) ref.current?.querySelector<HTMLElement>('.viewer-close')?.focus()
    return () => { document.body.classList.remove('modal-open'); focused?.focus?.() }
  }, [])

  useEffect(() => {
    if (!ref.current?.querySelector('.gallery-preview')) ref.current?.scrollTo({ top: 0 })
  }, [activeId])

  const trap = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') { event.stopPropagation(); if (album.active) album.close(); else onClose(); return }
    if (event.key !== 'Tab' || !ref.current) return
    const nodes = [...ref.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')]
    if (!nodes.length) return
    if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes.at(-1)?.focus() }
    if (!event.shiftKey && document.activeElement === nodes.at(-1)) { event.preventDefault(); nodes[0].focus() }
  }

  return (
    <div ref={ref} className="viewer" role="dialog" aria-modal="true" aria-label={story.title} onKeyDown={trap}>
      <header className="viewer-bar">
        <button className="viewer-back" type="button" onClick={onClose}><ArrowLeft aria-hidden="true" />{copy.viewer.back}</button>
        <span className="viewer-count" aria-live="polite">{copy.viewer.counter(index + 1, storyMeta.length)}</span>
        <button className="viewer-close" type="button" onClick={onClose} aria-label={copy.viewer.close}><X aria-hidden="true" /></button>
      </header>
      <article className="viewer-body" key={activeId}>
        <p className="viewer-meta"><span>{item.category}</span><span>{item.location}</span><span>{story.year}</span></p>
        <h2 className="viewer-title">{story.title}</h2>
        <div className={`collage collage-${index % 2 === 0 ? 'a' : 'b'}`} role="group" aria-label={story.title}>
          {story.images.map((image, imageIndex) => {
            const link = album.featuredLink(image)
            const picture = <Picture name={image} alt={`${story.title}, ${imageIndex + 1}`} />
            return <figure className={`c-${imageIndex + 1}`} key={image}>{link ? <a {...link}>{picture}</a> : picture}</figure>
          })}
        </div>
        <div className="viewer-info">
          <div><h3 className="label">{copy.cases.brief}</h3><p>{item.brief}</p></div>
          <div><h3 className="label">{copy.cases.realization}</h3><p>{item.realization}</p></div>
          <dl>
            <div><dt>{copy.cases.category}</dt><dd>{item.category}</dd></div>
            <div><dt>{copy.cases.location}</dt><dd>{item.location}</dd></div>
            <div><dt>{copy.cases.year}</dt><dd>{story.year}</dd></div>
            <div><dt>{copy.cases.deliverable}</dt><dd>{item.deliverable}</dd></div>
          </dl>
        </div>
        <button className="text-cta viewer-book" type="button" onClick={onBook}>{copy.viewer.book}<ArrowUpRight aria-hidden="true" /></button>
        <PhotoGallery album={album} lang={lang} />
      </article>
      <nav className="viewer-nav" aria-label={copy.cases.label}>
        <button type="button" onClick={() => onNavigate(previous.id)} aria-label={`${copy.viewer.prev}: ${previous.title}`}><ArrowLeft aria-hidden="true" /><span><small>{copy.viewer.prev}</small>{previous.title}</span></button>
        <button type="button" onClick={() => onNavigate(next.id)} aria-label={`${copy.viewer.next}: ${next.title}`}><span><small>{copy.viewer.next}</small>{next.title}</span><ArrowRight aria-hidden="true" /></button>
      </nav>
    </div>
  )
}
