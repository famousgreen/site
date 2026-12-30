import { useEffect, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { ArrowRight, ArrowUpRight, CalendarDays, Check, Menu, X } from 'lucide-react'
import posts from './blog-posts.json'
import { bookingToday, formatDateEntry, parseDateEntry, whatsappMaxDigits, whatsappPattern } from './booking'
import { LANGS, bookingFields, dictionary, detectLanguage, saveLanguage } from './i18n'
import type { Dict, Lang, ShootType } from './i18n'
import { About, Cases, StoryViewer } from './stories'
import type { StoryId } from './stories'
import { PhotoGallery } from './PhotoGallery'
import { useGallery } from './gallery'
import { CONTACT_EMAIL, mailtoHref, isFrenchContentPath, serviceByPath, servicePathByShoot, siteContent, siteOrigin } from './site'
import type { ServicePage as ServicePageData } from './site'
import './App.css'

const shootIds: ShootType[] = ['individual', 'couple', 'family', 'reportage']
const canonicalOrigin = siteOrigin
const siteHref = (path: string) => `${import.meta.env.BASE_URL}${path.slice(1)}`
const blogUi: Record<Lang, { journal: string; heading: string; all: string; languageNote: string }> = {
  fr: { journal: 'Journal', heading: 'Notes sur la lumière, les lieux et les personnes.', all: 'Tous les articles', languageNote: 'Articles publiés en français.' },
  en: { journal: 'Journal', heading: 'Notes on light, places and people.', all: 'All articles', languageNote: 'Articles are published in French.' },
  uk: { journal: 'Журнал', heading: 'Нотатки про світло, місця та людей.', all: 'Усі статті', languageNote: 'Статті опубліковані французькою.' },
  ru: { journal: 'Журнал', heading: 'Заметки о свете, местах и людях.', all: 'Все статьи', languageNote: 'Статьи опубликованы на французском.' },
}

const heroPhotos = [
  { name: 'hero-intimate', caption: 'Paris' },
  { name: 'hero-editorial', caption: 'Paris' },
  { name: 'hero-family', caption: 'Paris' },
  { name: 'hero-couple', caption: 'Paris' },
] as const
const contactMethods = ['whatsapp', 'telegram', 'email', 'instagram'] as const
type ContactMethod = (typeof contactMethods)[number]
const methodNames: Record<ContactMethod, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', email: 'Email', instagram: 'Instagram' }
const storyIds: StoryId[] = ['portrait', 'wedding', 'couple', 'family']
const shootPhotos: Record<ShootType, string[]> = {
  individual: ['individual-city', 'individual-noir', 'individual-red', 'individual-light', 'individual-fountain'],
  couple: ['couple-eiffel', 'couple-close', 'couple-bench', 'couple-distance', 'couple-hands'],
  family: ['family-walk', 'family-portrait', 'family-detail', 'family-street', 'family-shadow'],
  reportage: [],
}

const readStory = (): StoryId | null => {
  const match = window.location.hash.match(/^#case\/([a-z]+)(?:\/photo\/\d{3})?$/)
  return match && (storyIds as string[]).includes(match[1]) ? match[1] as StoryId : null
}

function Picture({ name, alt, className, loading = 'lazy' }: { name: string; alt: string; className?: string; loading?: 'lazy' | 'eager' }) {
  const image = `${import.meta.env.BASE_URL}images/hanna/${name}`
  return (
    <picture className={className}>
      <source srcSet={`${image}.avif`} type="image/avif" />
      <source srcSet={`${image}.webp`} type="image/webp" />
      <img src={`${image}.jpg`} alt={alt} loading={loading} decoding="async" />
    </picture>
  )
}

function Seo({ title, description, path, article }: { title: string; description: string; path: string; article?: Record<string, unknown> }) {
  useEffect(() => {
    document.title = title
    document.querySelector('meta[name="description"]')?.setAttribute('content', description)
    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (!canonical) {
      canonical = document.createElement('link')
      canonical.rel = 'canonical'
      document.head.append(canonical)
    }
    canonical.href = `${canonicalOrigin}${path}`
    document.querySelector('#page-jsonld')?.remove()
    if (article) {
      const script = document.createElement('script')
      script.id = 'page-jsonld'
      script.type = 'application/ld+json'
      script.textContent = JSON.stringify(article)
      document.head.append(script)
    }
  }, [article, description, path, title])
  return null
}

function LanguageSwitch({ lang, onChange, label }: { lang: Lang; onChange: (lang: Lang) => void; label: string }) {
  return (
    <div className="lang-switch" role="group" aria-label={label}>
      {LANGS.map((item) => (
        <button key={item.id} type="button" aria-label={item.name} aria-pressed={lang === item.id} className={lang === item.id ? 'active' : ''} onClick={() => onChange(item.id)}>
          {item.short}
        </button>
      ))}
    </div>
  )
}

function Header({ t, lang, onLang, onBook }: { t: Dict; lang: Lang; onLang: (lang: Lang) => void; onBook?: () => void }) {
  const [open, setOpen] = useState(false)
  const links = [
    { href: '/#work', label: t.nav.shoots },
    { href: '/#about', label: t.nav.about },
    { href: '/#cases', label: t.cases.label },
    { href: '/blog', label: t.nav.blog },
  ]
  return (
    <>
      <header className="site-header">
        <a className="wordmark" href={siteHref('/')} aria-label="Hanna Chauvat">H. Chauvat</a>
        <nav className="desktop-nav" aria-label="Main">
          {links.map((link) => <a href={siteHref(link.href)} key={link.href}>{link.label}</a>)}
          {onBook && <button className="book-button" type="button" onClick={onBook}>{t.nav.book}</button>}
        </nav>
        <div className="header-tools">
          <LanguageSwitch lang={lang} onChange={onLang} label={t.langLabel} />
          <button className="menu-toggle" type="button" aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? t.menu.close : t.menu.open} onClick={() => setOpen(!open)}>
            {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
        </div>
      </header>
      {open && (
        <nav className="mobile-menu" id="mobile-menu" aria-label="Main">
          {links.map((link) => <a href={siteHref(link.href)} key={link.href} onClick={() => setOpen(false)}>{link.label}</a>)}
          {onBook && <button type="button" onClick={() => { setOpen(false); onBook() }}>{t.nav.book}<ArrowRight aria-hidden="true" /></button>}
        </nav>
      )}
    </>
  )
}

function Footer({ t }: { t: Dict }) {
  return (
    <footer>
      <strong>HANNA CHAUVAT</strong>
      <nav aria-label="Legal">
        <a href={mailtoHref}>{CONTACT_EMAIL}</a>
        <a href="/blog">{t.nav.blog}</a>
        <a href="/mentions-legales">{t.footer.legal}</a>
        <a href="/politique-confidentialite">{t.footer.privacy}</a>
      </nav>
      <small>{t.footer.rights}</small>
    </footer>
  )
}

function ShootSection({ t, onBook }: { t: Dict; onBook: (shoot: ShootType) => void }) {
  return (
    <section className="work" id="work" aria-labelledby="work-title">
      <p className="label">{t.shootsLabel}</p>
      <h2 className="section-title" id="work-title">{t.shootsLabel}</h2>
      <div className="shoot-grid">
        {shootIds.map((id, index) => {
          const shoot = t.shoots[id]
          return (
            <article className={`shoot-card shoot-${id}`} key={id}>
              <header><span>0{index + 1}</span><h3>{shoot.name}</h3></header>
              <p>{shoot.desc}</p>
              {shootPhotos[id].length > 0 && (
                <div className="shoot-rail" aria-label={`${shoot.name} portfolio`}>
                  {shootPhotos[id].map((photo, photoIndex) => <Picture key={photo} name={photo} alt={`${shoot.name}, ${photoIndex + 1}`} />)}
                </div>
              )}
              <div className="package-block">
                <h4>{t.details}</h4>
                <div className="packages">
                  {shoot.packages.map((item) => (
                    <div className="package" key={`${item.duration}-${item.price}`}>
                      <strong>{item.price}</strong><span>{item.duration}</span><small>{item.photos}</small>
                    </div>
                  ))}
                </div>
                <div className="shoot-actions">
                  <button className="primary-cta" type="button" onClick={() => onBook(id)}>{shoot.cta}<ArrowUpRight aria-hidden="true" /></button>
                  <a className="shoot-page-link" href={siteHref(servicePathByShoot[id])}>{shoot.pageLink}</a>
                </div>
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}

function BookingModal({ t, lang, initialShoot, onClose }: { t: Dict; lang: Lang; initialShoot: ShootType; onClose: () => void }) {
  const [shootType, setShootType] = useState(initialShoot)
  const [method, setMethod] = useState<ContactMethod>('whatsapp')
  const [whatsapp, setWhatsApp] = useState('')
  const [dateEntry, setDateEntry] = useState('')
  const [showDateError, setShowDateError] = useState(false)
  const [status, setStatus] = useState<'idle' | 'sending' | 'success' | 'error'>('idle')
  const ref = useRef<HTMLElement>(null)
  const dateInput = useRef<HTMLInputElement>(null)
  const openedAt = useRef(0)
  const fields = bookingFields[lang]
  const minDate = bookingToday()
  const isoDate = parseDateEntry(dateEntry)
  const dateError = showDateError && (!isoDate || isoDate < minDate)
  useEffect(() => {
    openedAt.current = performance.now()
    const previous = document.activeElement as HTMLElement | null
    const root = document.documentElement
    const scrollY = window.scrollY
    document.body.classList.add('modal-open')
    root.style.overflow = 'hidden'
    document.body.style.position = 'fixed'
    document.body.style.inset = `-${scrollY}px 0 0`
    document.body.style.width = '100%'
    ref.current?.querySelector<HTMLInputElement>('input[name="name"]')?.focus()
    return () => {
      document.body.classList.remove('modal-open')
      root.style.overflow = ''
      document.body.style.position = ''
      document.body.style.inset = ''
      document.body.style.width = ''
      window.scrollTo(0, scrollY)
      previous?.focus()
    }
  }, [])
  useEffect(() => {
    if (status === 'success') ref.current?.querySelector('button')?.focus()
  }, [status])
  const trap = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') onClose()
    if (event.key !== 'Tab' || !ref.current) return
    const nodes = [...ref.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]):not([tabindex="-1"]), a[href]')]
    if (!nodes.length) return
    if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes.at(-1)?.focus() }
    if (!event.shiftKey && document.activeElement === nodes.at(-1)) { event.preventDefault(); nodes[0].focus() }
  }
  const openDatePicker = (event: { currentTarget: HTMLInputElement; preventDefault: () => void }) => {
    try {
      event.currentTarget.showPicker()
      event.preventDefault()
    } catch { /* Let the native input respond directly on older browsers. */ }
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!isoDate || isoDate < bookingToday()) {
      setShowDateError(true)
      dateInput.current?.focus()
      return
    }
    const data = new FormData(event.currentTarget)
    setStatus('sending')
    try {
      const response = await fetch('/api/booking', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: data.get('name'), shootType, contactMethod: method, contact: method === 'whatsapp' ? `+${whatsapp}` : data.get('contact'), date: isoDate, website: data.get('website'), elapsedMs: Math.round(performance.now() - openedAt.current) }) })
      if (!response.ok) throw new Error('failed')
      setStatus('success')
    } catch { setStatus('error') }
  }
  const methodLabel = methodNames[method]
  if (status === 'success') return (
    <div className="booking-overlay"><section ref={ref} className="booking-modal booking-success" role="dialog" aria-modal="true" aria-labelledby="booking-success-title" lang={lang} onKeyDown={trap}>
      <Check aria-hidden="true" /><p>{t.modal.successEyebrow}</p><h2 id="booking-success-title">{t.modal.successTitle}</h2><button type="button" onClick={onClose}>{t.modal.back}</button>
    </section></div>
  )
  return (
    <div className="booking-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section ref={ref} className="booking-modal" role="dialog" aria-modal="true" aria-labelledby="booking-title" lang={lang} onKeyDown={trap}>
        <header className="booking-shell">
          <button className="modal-close" type="button" onClick={onClose} aria-label={t.modal.close}><X aria-hidden="true" /></button>
          <div className="modal-heading"><p>{t.modal.eyebrow}</p><h2 id="booking-title">{t.modal.title}</h2><span>{t.modal.subtitle}</span></div>
        </header>
        <form className="booking-form" onSubmit={submit}>
          <div className="booking-body">
            <label><span>{t.modal.name} *</span><input name="name" required minLength={2} maxLength={80} autoComplete="name" placeholder={t.modal.namePh} /></label>
            <fieldset><legend>{t.modal.type}</legend><div className="shoot-options">{shootIds.map((id) => <button type="button" key={id} aria-pressed={shootType === id} className={shootType === id ? 'selected' : ''} onClick={() => setShootType(id)}>{t.shoots[id].name}</button>)}</div></fieldset>
            <fieldset><legend>{t.modal.reply}</legend><div className="method-options">{contactMethods.map((id) => <button type="button" key={id} aria-pressed={method === id} className={method === id ? 'selected' : ''} onClick={() => setMethod(id)}>{methodNames[id]}</button>)}</div></fieldset>
            <div className="booking-field">
              <label htmlFor="booking-contact">{methodLabel} *</label>
              {method === 'whatsapp' ? (
                <>
                  <div className="phone-input">
                    <span aria-hidden="true">+</span>
                    <input id="booking-contact" name="contact" type="tel" inputMode="numeric" autoComplete="tel" required
                      placeholder="33 6 00 00 00 00" aria-describedby="booking-phone-hint" pattern={whatsappPattern} value={whatsapp}
                      onChange={(event) => {
                        const digits = event.currentTarget.value.trim().replace(/^00/, '').replace(/\D/g, '')
                        if (digits.length <= whatsappMaxDigits) setWhatsApp(digits)
                      }}
                    />
                  </div>
                  <small id="booking-phone-hint">{fields.phoneHint}</small>
                </>
              ) : (
                <input key={method} id="booking-contact" name="contact" required maxLength={160} type={method === 'email' ? 'email' : 'text'} autoComplete={method === 'email' ? 'email' : 'off'} placeholder={t.modal.contactPh[method]} />
              )}
            </div>
            <div className="booking-field">
              <label htmlFor="booking-date">{t.modal.date} *</label>
              <div className="date-controls">
                <input ref={dateInput} id="booking-date" name="date" type="text" inputMode="numeric" required
                  autoComplete="off" placeholder={fields.dateFormat} value={dateEntry}
                  aria-invalid={dateError || undefined}
                  aria-describedby={`booking-date-hint${dateError ? ' booking-date-error' : ''}`}
                  onChange={(event) => setDateEntry(event.currentTarget.value)}
                  onBlur={() => {
                    if (isoDate) setDateEntry(formatDateEntry(isoDate, fields.dateSeparator))
                    if (dateEntry) setShowDateError(!isoDate || isoDate < minDate)
                  }}
                />
                <div className="date-picker">
                  <CalendarDays aria-hidden="true" />
                  <input type="date" aria-label={fields.datePicker} min={minDate} max="9999-12-31" value={isoDate && isoDate >= minDate ? isoDate : ''}
                    onClick={openDatePicker}
                    onKeyDown={(event) => { if (event.key === ' ' || event.key === 'Enter') openDatePicker(event) }}
                    onChange={(event) => {
                      const choice = event.currentTarget.value
                      setDateEntry(choice ? formatDateEntry(choice, fields.dateSeparator) : '')
                      setShowDateError(Boolean(choice && choice < minDate))
                    }}
                  />
                </div>
              </div>
              <small id="booking-date-hint">{fields.dateFormat} · {fields.dateHint}</small>
              {dateError && <p className="form-error" id="booking-date-error">{fields.dateError}</p>}
            </div>
            <div className="hp-field" aria-hidden="true"><label>Website<input name="website" type="text" tabIndex={-1} autoComplete="off" /></label></div>
            <label className="consent"><input name="consent" type="checkbox" required /><span>{t.modal.consent} <a href="/politique-confidentialite" target="_blank">{t.modal.privacy}</a></span></label>
            {status === 'error' && <p className="form-error" role="alert">{t.modal.error}</p>}
          </div>
          <div className="booking-footer">
            <button className="primary-cta submit-booking" type="submit" disabled={status === 'sending'}>{status === 'sending' ? t.modal.sending : t.modal.send}<ArrowRight aria-hidden="true" /></button>
          </div>
        </form>
      </section>
    </div>
  )
}

function Portfolio({ t, lang, onLang }: { t: Dict; lang: Lang; onLang: (lang: Lang) => void }) {
  const [booking, setBooking] = useState<ShootType | null>(null)
  const [activeStory, setActiveStory] = useState<StoryId | null>(readStory)
  const open = (shoot: ShootType = 'individual') => setBooking(shoot)
  useEffect(() => {
    const sync = () => setActiveStory(readStory())
    window.addEventListener('popstate', sync)
    window.addEventListener('hashchange', sync)
    return () => {
      window.removeEventListener('popstate', sync)
      window.removeEventListener('hashchange', sync)
    }
  }, [])
  const openStory = (id: StoryId) => {
    window.history.pushState({ viewer: true }, '', `#case/${id}`)
    setActiveStory(id)
  }
  const navigateStory = (id: StoryId) => {
    window.history.replaceState(window.history.state, '', `#case/${id}`)
    setActiveStory(id)
  }
  const closeStory = () => {
    setActiveStory(null)
    if (window.history.state?.viewer) window.history.back()
    else window.history.replaceState(null, '', '#cases')
  }
  return (
    <div className="portfolio">
      <Seo title={t.title} description={t.description} path="/" />
      <a className="skip-link" href="#main">{t.skip}</a>
      <Header t={t} lang={lang} onLang={onLang} onBook={() => open()} />
      <main id="main">
        <section className="hero" id="top">
          <div className="hero-meta"><span>{t.hero.role}</span><span>{t.hero.place}</span><span>Portfolio · 2027</span></div>
          <h1 aria-label="Hanna Chauvat"><span>HANNA</span><span>CHAUVAT</span></h1>
          <div className="hero-stage">
            <div className="hero-intro"><h2>{t.hero.manifest}</h2><button className="primary-cta" type="button" onClick={() => open()}>{t.hero.cta}<ArrowUpRight aria-hidden="true" /></button></div>
            <div className="photo-grid">{heroPhotos.map((photo, index) => <figure className={`photo photo-${index + 1}`} key={photo.name}><Picture name={photo.name} alt={t.hero.alts[index]} loading={index < 2 ? 'eager' : 'lazy'} /><figcaption><span className="photo-n">{String(index + 1).padStart(2, '0')} / 04</span> {photo.caption}</figcaption></figure>)}</div>
          </div>
        </section>
        <ShootSection t={t} onBook={open} />
        <About lang={lang} onBook={() => open()} />
        <Cases lang={lang} onOpen={openStory} />
        <section className="closing"><h2>{t.closing.title}</h2><button className="primary-cta light" type="button" onClick={() => open()}>{t.closing.cta}<ArrowUpRight aria-hidden="true" /></button></section>
      </main>
      <Footer t={t} />
      {activeStory && <StoryViewer lang={lang} activeId={activeStory} onClose={closeStory} onNavigate={navigateStory} onBook={() => { closeStory(); open() }} />}
      {booking && <BookingModal t={t} lang={lang} initialShoot={booking} onClose={() => setBooking(null)} />}
    </div>
  )
}

function MailText({ text }: { text: string }) {
  if (!text.includes(CONTACT_EMAIL)) return text
  const [before, after] = text.split(CONTACT_EMAIL)
  return <>{before}<a href={mailtoHref}>{CONTACT_EMAIL}</a>{after}</>
}

function ShootPackages({ shootId }: { shootId: ShootType }) {
  const shoot = dictionary.fr.shoots[shootId]
  return (
    <div className="packages">
      {shoot.packages.map((item) => (
        <div className="package" key={`${item.duration}-${item.price}`}>
          <strong>{item.price}</strong><span>{item.duration}</span><small>{item.photos}</small>
        </div>
      ))}
    </div>
  )
}

function ServicePage({ page, t, lang, onLang }: { page: ServicePageData; t: Dict; lang: Lang; onLang: (lang: Lang) => void }) {
  const [booking, setBooking] = useState(() => window.location.hash === '#reserver')
  const group = page.id === 'individual' || page.id === 'couple' || page.id === 'family' ? page.id : null
  const album = useGallery(group, '#gallery', page.photo ? [page.photo] : [])
  const coverLink = page.photo ? album.featuredLink(page.photo) : undefined
  return (
    <div className="portfolio subpage" lang="fr">
      <Header t={t} lang={lang} onLang={onLang} onBook={() => setBooking(true)} />
      <main>
        <Seo title={page.title} description={page.description} path={page.path} />
        <article className="service-page">
          <p className="label">Séance</p>
          <h1>{page.h1}</h1>
          {page.photo && <figure className="service-photo">
            {coverLink ? <a {...coverLink}><Picture name={page.photo} alt={page.photoAlt} /></a> : <Picture name={page.photo} alt={page.photoAlt} />}
            <figcaption>{page.photoAlt}</figcaption>
          </figure>}
          <p className="article-intro">{page.intro}</p>
          <section>
            <h2>{page.sectionTitle}</h2>
            <p>{page.sectionBody}</p>
            {page.regionNote && <p>{page.regionNote}</p>}
            <ShootPackages shootId={page.id as ShootType} />
            {page.quotePrep && <p>{page.quotePrep}</p>}
            <a className="primary-cta" href="#reserver" onClick={(event) => { event.preventDefault(); setBooking(true) }}>{page.cta}<ArrowUpRight aria-hidden="true" /></a>
          </section>
          <PhotoGallery album={album} lang="fr" headingLevel="h2" />
          <nav className="service-links" aria-label="À lire">
            <a href={siteHref('/#work')}>Voir toutes les séances</a>
            {page.links.map((link) => <a key={link.href} href={siteHref(link.href)}>{link.label}</a>)}
          </nav>
        </article>
      </main>
      <Footer t={t} />
      {booking && <BookingModal t={t} lang={lang} initialShoot={page.id as ShootType} onClose={() => setBooking(false)} />}
    </div>
  )
}

function BlogShell({ children, t, lang, onLang }: { children: ReactNode; t: Dict; lang: Lang; onLang: (lang: Lang) => void }) {
  return <div className="portfolio subpage"><Header t={t} lang={lang} onLang={onLang} /><main>{children}</main><Footer t={t} /></div>
}

function BlogIndex({ t, lang, onLang }: { t: Dict; lang: Lang; onLang: (lang: Lang) => void }) {
  const ui = blogUi[lang]
  return (
    <BlogShell t={t} lang={lang} onLang={onLang}>
      <Seo title="Journal photo à Paris et en Normandie | Hanna Chauvat" description="Conseils de terrain sur le portrait, les séances couple et le mariage à Paris et en Normandie." path="/blog" />
      <header className="blog-hero"><p className="label">{ui.journal}</p><h1>{ui.heading}</h1><p className="blog-language-note">{ui.languageNote}</p></header>
      <div className="blog-list">
        {posts.map((post, index) => <article key={post.slug}><span>0{index + 1}</span><div><time dateTime={post.date}>{new Date(post.date).toLocaleDateString('fr-FR')}</time><h2><a href={`/blog/${post.slug}`}>{post.title}</a></h2><p>{post.description}</p></div></article>)}
      </div>
    </BlogShell>
  )
}

function BlogArticle({ slug, t, lang, onLang }: { slug: string; t: Dict; lang: Lang; onLang: (lang: Lang) => void }) {
  const post = posts.find((item) => item.slug === slug)
  if (!post) return <NotFound t={t} lang={lang} onLang={onLang} />
  const jsonLd = { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: post.title, description: post.description, datePublished: post.date, inLanguage: 'fr-FR', author: { '@type': 'Person', name: 'Hanna Chauvat' }, mainEntityOfPage: `${canonicalOrigin}/blog/${post.slug}` }
  return (
    <BlogShell t={t} lang={lang} onLang={onLang}>
      <Seo title={`${post.title} | Hanna Chauvat`} description={post.description} path={`/blog/${post.slug}`} article={jsonLd} />
      <article className="blog-article" lang="fr">
        <a href="/blog">← {blogUi[lang].all}</a>
        <p className="label">{post.keyword}</p>
        <h1>{post.title}</h1>
        <time dateTime={post.date}>{new Date(post.date).toLocaleDateString('fr-FR')}</time>
        <p className="article-intro">{post.intro}</p>
        {post.sections.map((section) => <section key={section.heading}><h2>{section.heading}</h2><p>{section.body}</p></section>)}
        {post.links?.length ? (
          <nav className="service-links" aria-label="À lire">
            {post.links.map((link) => <a key={link.href} href={link.href}>{link.label}</a>)}
          </nav>
        ) : null}
      </article>
    </BlogShell>
  )
}

function LegalPage({ privacy, t, lang, onLang }: { privacy: boolean; t: Dict; lang: Lang; onLang: (lang: Lang) => void }) {
  const copy = privacy ? siteContent.legal.privacy : siteContent.legal.mentions
  const path = privacy ? '/politique-confidentialite' : '/mentions-legales'
  return (
    <BlogShell t={t} lang={lang} onLang={onLang}>
      <Seo title={copy.title} description={copy.description} path={path} />
      <article className="legal-page" lang="fr">
        <p className="label">Informations vérifiées</p>
        <h1>{copy.h1}</h1>
        {copy.sections.map((section) => (
          <section key={section.heading}>
            <h2>{section.heading}</h2>
            <p><MailText text={section.body} /></p>
          </section>
        ))}
      </article>
    </BlogShell>
  )
}

function NotFound({ t, lang, onLang }: { t: Dict; lang: Lang; onLang: (lang: Lang) => void }) {
  return <BlogShell t={t} lang={lang} onLang={onLang}><Seo title="Page introuvable | Hanna Chauvat" description="Page introuvable." path="/404" /><div className="not-found"><h1>404</h1><a href="/">Retour à l’accueil</a></div></BlogShell>
}

export default function PortfolioApp() {
  const [lang, setLang] = useState<Lang>(detectLanguage)
  const t = dictionary[lang]
  const onLang = (next: Lang) => { saveLanguage(next); setLang(next) }
  const pathname = window.location.pathname
  const base = import.meta.env.BASE_URL.replace(/\/$/, '')
  const path = (pathname === base || pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname).replace(/\/+$/, '') || '/'
  useEffect(() => {
    if (!isFrenchContentPath(path)) document.documentElement.lang = lang
  }, [lang, path])
  if (path === '/blog') return <BlogIndex t={t} lang={lang} onLang={onLang} />
  if (path.startsWith('/blog/')) return <BlogArticle slug={path.slice('/blog/'.length)} t={t} lang={lang} onLang={onLang} />
  if (path === '/mentions-legales') return <LegalPage privacy={false} t={t} lang={lang} onLang={onLang} />
  if (path === '/politique-confidentialite') return <LegalPage privacy t={t} lang={lang} onLang={onLang} />
  const service = serviceByPath[path]
  if (service) return <ServicePage page={service} t={t} lang={lang} onLang={onLang} />
  if (path !== '/') return <NotFound t={t} lang={lang} onLang={onLang} />
  return <Portfolio t={t} lang={lang} onLang={onLang} />
}
