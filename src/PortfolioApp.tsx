import { useEffect, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { ArrowRight, ArrowUpRight, AtSign, Check, Menu, X } from 'lucide-react'
import posts from './blog-posts.json'
import { LANGS, dictionary, detectLanguage, saveLanguage } from './i18n'
import type { Dict, Lang, ShootType } from './i18n'
import { legalCompany } from './legal'
import './App.css'

const shootIds: ShootType[] = ['individual', 'couple', 'family', 'reportage']
const minDate = new Date().toISOString().slice(0, 10)
const canonicalOrigin = 'https://hannachauvat.fr'
const blogUi: Record<Lang, { journal: string; heading: string; all: string; languageNote: string }> = {
  fr: { journal: 'Journal', heading: 'Notes sur la lumière, les lieux et les personnes.', all: 'Tous les articles', languageNote: 'Articles publiés en français.' },
  en: { journal: 'Journal', heading: 'Notes on light, places and people.', all: 'All articles', languageNote: 'Articles are published in French.' },
  uk: { journal: 'Журнал', heading: 'Нотатки про світло, місця та людей.', all: 'Усі статті', languageNote: 'Статті опубліковані французькою.' },
  ru: { journal: 'Журнал', heading: 'Заметки о свете, местах и людях.', all: 'Все статьи', languageNote: 'Статьи опубликованы на французском.' },
}

const heroPhotos = ['hero-editorial', 'hero-intimate', 'hero-couple', 'hero-family']
const shootPhotos: Record<ShootType, string[]> = {
  individual: ['individual-city', 'individual-noir', 'individual-red', 'individual-light', 'individual-fountain'],
  couple: ['couple-eiffel', 'couple-close', 'couple-bench', 'couple-distance', 'couple-hands'],
  family: ['family-walk', 'family-portrait', 'family-detail', 'family-street', 'family-shadow'],
  reportage: [],
}

function Picture({ name, alt, className, loading = 'lazy' }: { name: string; alt: string; className?: string; loading?: 'lazy' | 'eager' }) {
  return (
    <picture className={className}>
      <source srcSet={`/images/hanna/${name}.avif`} type="image/avif" />
      <source srcSet={`/images/hanna/${name}.webp`} type="image/webp" />
      <img src={`/images/hanna/${name}.jpg`} alt={alt} loading={loading} decoding="async" />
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
    { href: '/blog', label: t.nav.blog },
  ]
  return (
    <>
      <header className="site-header">
        <a className="wordmark" href="/" aria-label="Hanna Chauvat">H. Chauvat</a>
        <nav className="desktop-nav" aria-label="Main">
          {links.map((link) => <a href={link.href} key={link.href}>{link.label}</a>)}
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
          {links.map((link) => <a href={link.href} key={link.href} onClick={() => setOpen(false)}>{link.label}</a>)}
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
                <button className="primary-cta" type="button" onClick={() => onBook(id)}>{shoot.cta}<ArrowUpRight aria-hidden="true" /></button>
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}

function About({ t, onBook }: { t: Dict; onBook: () => void }) {
  return (
    <section className="about" id="about" aria-labelledby="about-title">
      <div className="about-copy">
        <p className="label">{t.about.label}</p>
        <h2 id="about-title">{t.about.title}</h2>
        <p className="about-lead">{t.about.lead}</p>
        <p>{t.about.body}</p>
        <div className="about-actions">
          <button className="primary-cta" type="button" onClick={onBook}>{t.about.cta}<ArrowUpRight aria-hidden="true" /></button>
          <a className="social-icon" href="#" aria-label="Instagram, link pending confirmation" aria-disabled="true" onClick={(event) => event.preventDefault()}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r=".75" fill="currentColor" stroke="none" /></svg></a>
          <a className="social-icon" href="#" aria-label="Threads, link pending confirmation" aria-disabled="true" onClick={(event) => event.preventDefault()}><AtSign aria-hidden="true" /></a>
        </div>
      </div>
      <figure className="about-photo">
        <Picture name="about-hanna-camera" alt={t.about.alt} />
        <figcaption>Hanna · Paris / Normandie</figcaption>
      </figure>
    </section>
  )
}

function Cases({ t }: { t: Dict }) {
  const photos = ['wedding-window', 'couple-bench', 'family-street', 'individual-red']
  return (
    <section className="cases" id="stories">
      <p className="label">{t.cases.label}</p>
      <h2 className="section-title">{t.cases.title}</h2>
      <div className="case-collage">
        {photos.map((photo, index) => <Picture key={photo} name={photo} alt={`${t.cases.label}, ${index + 1}`} />)}
      </div>
      <a className="editorial-link" href="/blog">{t.nav.blog}<ArrowUpRight aria-hidden="true" /></a>
    </section>
  )
}

function BookingModal({ t, lang, initialShoot, onClose }: { t: Dict; lang: Lang; initialShoot: ShootType; onClose: () => void }) {
  const [shootType, setShootType] = useState(initialShoot)
  const [method, setMethod] = useState('instagram')
  const [status, setStatus] = useState<'idle' | 'sending' | 'success' | 'error'>('idle')
  const ref = useRef<HTMLElement>(null)
  const openedAt = useRef(0)
  useEffect(() => {
    openedAt.current = performance.now()
    const previous = document.activeElement as HTMLElement | null
    document.body.classList.add('modal-open')
    ref.current?.querySelector<HTMLInputElement>('input[name="name"]')?.focus()
    return () => { document.body.classList.remove('modal-open'); previous?.focus() }
  }, [])
  const trap = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') onClose()
    if (event.key !== 'Tab' || !ref.current) return
    const nodes = [...ref.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]):not([tabindex="-1"]), a[href]')]
    if (!nodes.length) return
    if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes.at(-1)?.focus() }
    if (!event.shiftKey && document.activeElement === nodes.at(-1)) { event.preventDefault(); nodes[0].focus() }
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setStatus('sending')
    try {
      const response = await fetch('/api/booking', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: data.get('name'), shootType, contactMethod: method, contact: data.get('contact'), date: data.get('date'), website: data.get('website'), elapsedMs: Math.round(performance.now() - openedAt.current) }) })
      if (!response.ok) throw new Error('failed')
      setStatus('success')
    } catch { setStatus('error') }
  }
  if (status === 'success') return (
    <div className="booking-overlay"><section ref={ref} className="booking-modal booking-success" role="dialog" aria-modal="true" lang={lang} onKeyDown={trap}>
      <Check aria-hidden="true" /><p>{t.modal.successEyebrow}</p><h2>{t.modal.successTitle}</h2><button type="button" onClick={onClose}>{t.modal.back}</button>
    </section></div>
  )
  return (
    <div className="booking-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section ref={ref} className="booking-modal" role="dialog" aria-modal="true" aria-labelledby="booking-title" lang={lang} onKeyDown={trap}>
        <button className="modal-close" type="button" onClick={onClose} aria-label={t.modal.close}><X aria-hidden="true" /></button>
        <div className="modal-heading"><p>{t.modal.eyebrow}</p><h2 id="booking-title">{t.modal.title}</h2><span>{t.modal.subtitle}</span></div>
        <form onSubmit={submit}>
          <label><span>{t.modal.name} *</span><input name="name" required minLength={2} maxLength={80} autoComplete="name" placeholder={t.modal.namePh} /></label>
          <fieldset><legend>{t.modal.type}</legend><div className="shoot-options">{shootIds.map((id) => <button type="button" key={id} aria-pressed={shootType === id} className={shootType === id ? 'selected' : ''} onClick={() => setShootType(id)}>{t.shoots[id].name}</button>)}</div></fieldset>
          <fieldset><legend>{t.modal.reply}</legend><div className="method-options">{['instagram', 'email', 'telegram', 'whatsapp'].map((id) => <button type="button" key={id} aria-pressed={method === id} className={method === id ? 'selected' : ''} onClick={() => setMethod(id)}>{id[0].toUpperCase() + id.slice(1)}</button>)}</div></fieldset>
          <label><span>{method[0].toUpperCase() + method.slice(1)} *</span><input name="contact" required maxLength={160} type={method === 'email' ? 'email' : 'text'} /></label>
          <label><span>{t.modal.date} *</span><input name="date" required type="date" min={minDate} /></label>
          <div className="hp-field" aria-hidden="true"><label>Website<input name="website" type="text" tabIndex={-1} autoComplete="off" /></label></div>
          <label className="consent"><input name="consent" type="checkbox" required /><span>{t.modal.consent} <a href="/politique-confidentialite" target="_blank">{t.modal.privacy}</a></span></label>
          {status === 'error' && <p className="form-error" role="alert">{t.modal.error}</p>}
          <button className="submit-booking" type="submit" disabled={status === 'sending'}>{status === 'sending' ? t.modal.sending : t.modal.send}<ArrowRight aria-hidden="true" /></button>
        </form>
      </section>
    </div>
  )
}

function Portfolio({ t, lang, onLang }: { t: Dict; lang: Lang; onLang: (lang: Lang) => void }) {
  const [booking, setBooking] = useState<ShootType | null>(null)
  const open = (shoot: ShootType = 'individual') => setBooking(shoot)
  return (
    <div className="portfolio">
      <Seo title={t.title} description={t.description} path="/" />
      <a className="skip-link" href="#main">{t.skip}</a>
      <Header t={t} lang={lang} onLang={onLang} onBook={() => open()} />
      <main id="main">
        <section className="hero" id="top">
          <div className="hero-meta"><span>{t.hero.role}</span><span>{t.hero.place}</span></div>
          <h1 aria-label="Hanna Chauvat"><span>HANNA</span><span>CHAUVAT</span></h1>
          <div className="hero-intro"><h2>{t.hero.manifest}</h2><button className="primary-cta" type="button" onClick={() => open()}>{t.hero.cta}<ArrowUpRight aria-hidden="true" /></button></div>
          <div className="photo-grid">{heroPhotos.map((name, index) => <figure className={`photo photo-${index + 1}`} key={name}><Picture name={name} alt={t.hero.alts[index]} loading={index < 2 ? 'eager' : 'lazy'} /><figcaption>0{index + 1} / 04</figcaption></figure>)}</div>
        </section>
        <ShootSection t={t} onBook={open} />
        <About t={t} onBook={() => open()} />
        <Cases t={t} />
        <section className="closing"><h2>{t.closing.title}</h2><button className="primary-cta light" type="button" onClick={() => open()}>{t.closing.cta}<ArrowUpRight aria-hidden="true" /></button></section>
      </main>
      <Footer t={t} />
      {booking && <BookingModal t={t} lang={lang} initialShoot={booking} onClose={() => setBooking(null)} />}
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
      <article className="blog-article"><a href="/blog">← {blogUi[lang].all}</a><p className="label">{post.keyword}</p><h1>{post.title}</h1><time dateTime={post.date}>{new Date(post.date).toLocaleDateString('fr-FR')}</time><p className="article-intro">{post.intro}</p>{post.sections.map((section) => <section key={section.heading}><h2>{section.heading}</h2><p>{section.body}</p></section>)}</article>
    </BlogShell>
  )
}

function LegalPage({ privacy, t, lang, onLang }: { privacy: boolean; t: Dict; lang: Lang; onLang: (lang: Lang) => void }) {
  const title = privacy ? 'Politique de confidentialité' : 'Mentions légales'
  return (
    <BlogShell t={t} lang={lang} onLang={onLang}>
      <Seo title={`${title} | Hanna Chauvat`} description={`${title} du site photographique Hanna Chauvat.`} path={privacy ? '/politique-confidentialite' : '/mentions-legales'} />
      <article className="legal-page">
        <p className="label">Informations vérifiées</p><h1>{title}</h1>
        {privacy ? (
          <>
            <section><h2>Responsable du traitement</h2><p>{legalCompany.legalName}, {legalCompany.status}. Les coordonnées complètes de contact seront ajoutées après confirmation. Aucune donnée non vérifiée n’est publiée.</p></section>
            <section><h2>Demandes de séance</h2><p>Le formulaire traite le nom, le moyen de contact, le type de séance et la date souhaitée afin de répondre à la demande, vérifier les disponibilités et préparer un devis. La base légale est l’exécution de mesures précontractuelles prises à votre demande.</p></section>
            <section><h2>Destinataires et Telegram</h2><p>Les données saisies sont accessibles à Hanna KURAKOVA. Le formulaire transmet aussi ces informations à Telegram, utilisé comme destinataire technique des demandes. Telegram applique sa propre politique de confidentialité et peut impliquer des traitements hors de l’Espace économique européen.</p></section>
            <section><h2>Durée et droits</h2><p>Sans contrat, les données sont supprimées au plus tard un an après le dernier échange. Vous pouvez demander l’accès, la rectification, l’effacement ou la limitation de vos données. Les coordonnées d’exercice des droits seront publiées après confirmation. Une réclamation peut être adressée à la CNIL.</p></section>
            <section><h2>Stockage local</h2><p>Le site n’utilise aucun cookie publicitaire ni outil de mesure d’audience. Le choix de langue est mémorisé dans localStorage. Ce stockage est nécessaire pour conserver la préférence demandée et ne suit pas la navigation sur d’autres sites.</p></section>
          </>
        ) : (
          <>
            <section><h2>Données d’entreprise vérifiées</h2><p>{legalCompany.legalName}, {legalCompany.status}. SIREN {legalCompany.siren}. SIRET {legalCompany.siret}. {legalCompany.ape}. Immatriculée au {legalCompany.registry}. {legalCompany.rcs}.</p></section>
            <section><h2>Attribution au site</h2><p>Le lien juridique entre le nom éditorial « Hanna Chauvat » et Hanna KURAKOVA n’est pas encore confirmé. Ces données ne sont donc pas présentées comme l’identité définitive de l’éditeur ou de la directrice de publication de ce site.</p></section>
            <section><h2>Coordonnées et hébergement</h2><p>L’adresse complète autorisée, les contacts professionnels, la directrice de publication et l’identité complète de l’hébergeur sont en cours de confirmation. Ils ne sont pas affichés tant que leur exactitude et leur publication ne sont pas validées.</p></section>
          </>
        )}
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
  useEffect(() => { document.documentElement.lang = lang }, [lang])
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  if (path === '/blog') return <BlogIndex t={t} lang={lang} onLang={onLang} />
  if (path.startsWith('/blog/')) return <BlogArticle slug={path.slice('/blog/'.length)} t={t} lang={lang} onLang={onLang} />
  if (path === '/mentions-legales') return <LegalPage privacy={false} t={t} lang={lang} onLang={onLang} />
  if (path === '/politique-confidentialite') return <LegalPage privacy t={t} lang={lang} onLang={onLang} />
  if (path !== '/') return <NotFound t={t} lang={lang} onLang={onLang} />
  return <Portfolio t={t} lang={lang} onLang={onLang} />
}
