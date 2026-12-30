import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const content = JSON.parse(await readFile(path.join(root, 'src', 'site-content.json'), 'utf8'))
const posts = JSON.parse(await readFile(path.join(root, 'src', 'blog-posts.json'), 'utf8'))
const origin = (process.env.SITE_ORIGIN || process.env.VITE_SITE_ORIGIN || content.defaultOrigin).replace(/\/$/, '')
const email = content.contactEmail
const template = await readFile(path.join(dist, 'index.html'), 'utf8')
const escape = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const mail = (text) => escape(text).replaceAll(email, `<a href="mailto:${email}">${email}</a>`)

const packages = {
  individual: [
    { duration: '30 min', photos: '15 photos retouchées', price: '115€' },
    { duration: '1 heure', photos: '30 photos retouchées', price: '210€' },
  ],
  couple: [
    { duration: '30 min', photos: '20 photos retouchées', price: '135€' },
    { duration: '1 heure', photos: '40 photos retouchées', price: '255€' },
  ],
  family: [{ duration: 'À partir de 1 heure', photos: '50 photos retouchées', price: '310€' }],
}

const footer = `<footer><strong>HANNA CHAUVAT</strong><nav aria-label="Legal"><a href="mailto:${email}">${email}</a><a href="/blog">Blog</a><a href="/mentions-legales">Mentions légales</a><a href="/politique-confidentialite">Politique de confidentialité</a></nav></footer>`

const render = async ({ route, title, description, body, jsonLd }) => {
  const canonical = `${origin}${route === '/' ? '/' : route}`
  const head = [
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}" />`,
    `<link rel="canonical" href="${canonical}" />`,
    `<meta property="og:title" content="${escape(title)}" />`,
    `<meta property="og:description" content="${escape(description)}" />`,
    `<meta property="og:url" content="${canonical}" />`,
    `<meta property="og:locale" content="fr_FR" />`,
    jsonLd ? `<script id="page-jsonld" type="application/ld+json">${JSON.stringify(jsonLd).replaceAll('<', '\\u003c')}</script>` : '',
  ].join('\n')
  let html = template
    .replace(/<html lang="[^"]*">/, '<html lang="fr">')
    .replace(/<title>.*?<\/title>/s, '')
    .replace(/<meta name="description"[^>]*>/s, '')
    .replace(/<link rel="canonical"[^>]*>/s, '')
    .replace('</head>', `${head}</head>`)
    .replace('<div id="root"></div>', `<div id="pre-rendered">${body}${footer}</div><div id="root"></div>`)
  const directory = route === '/' ? dist : path.join(dist, route.slice(1))
  await mkdir(directory, { recursive: true })
  await writeFile(path.join(directory, 'index.html'), html)
}

const serviceLinks = content.services.map((page) => `<a href="${page.path}">${escape(page.h1)}</a>`).join('')

await render({
  route: '/',
  title: content.home.title,
  description: content.home.description,
  body: `<main><h1>Hanna Chauvat</h1><p>${escape(content.home.lead)}</p><nav aria-label="Séances">${serviceLinks}</nav><section id="work">${content.services.map((page) => `<article><h2><a href="${page.path}">${escape(page.h1)}</a></h2></article>`).join('')}</section></main>`,
})

for (const page of content.services) {
  const offer = page.quoteOnly
    ? '<div class="packages"><div class="package"><strong>Sur devis</strong><span>Présence et usage à définir</span><small>Sans tarif minimum publié</small></div></div>'
    : `<div class="packages">${packages[page.id].map((item) => `<div class="package"><strong>${escape(item.price)}</strong><span>${escape(item.duration)}</span><small>${escape(item.photos)}</small></div>`).join('')}</div>`
  const photo = page.photo
    ? `<figure class="service-photo"><img src="/images/hanna/${page.photo}.jpg" alt="${escape(page.photoAlt)}" /><figcaption>${escape(page.photoAlt)}</figcaption></figure>`
    : ''
  await render({
    route: page.path,
    title: page.title,
    description: page.description,
    body: `<main><article class="service-page"><p class="label">Séance</p><h1>${escape(page.h1)}</h1>${photo}<p>${escape(page.intro)}</p><section><h2>${escape(page.sectionTitle)}</h2><p>${escape(page.sectionBody)}</p>${page.regionNote ? `<p>${escape(page.regionNote)}</p>` : ''}${offer}${page.quotePrep ? `<p>${escape(page.quotePrep)}</p>` : ''}<a href="${page.path}#reserver">${escape(page.cta)}</a></section><nav class="service-links"><a href="/#work">Voir toutes les séances</a>${page.links.map((link) => `<a href="${link.href}">${escape(link.label)}</a>`).join('')}</nav></article></main>`,
  })
}

await render({
  route: '/blog',
  title: 'Journal photo à Paris et en Normandie | Hanna Chauvat',
  description: 'Conseils de terrain sur le portrait, les séances couple et le mariage à Paris et en Normandie.',
  body: `<main><header><p>Journal</p><h1>Notes sur la lumière, les lieux et les personnes.</h1></header>${posts.map((post) => `<article><time datetime="${post.date}">${post.date}</time><h2><a href="/blog/${post.slug}">${escape(post.title)}</a></h2><p>${escape(post.description)}</p></article>`).join('')}</main>`,
})

for (const post of posts) {
  const route = `/blog/${post.slug}`
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.description,
    datePublished: post.date,
    inLanguage: 'fr-FR',
    author: { '@type': 'Person', name: 'Hanna Chauvat' },
    mainEntityOfPage: `${origin}${route}`,
  }
  const related = post.links?.length
    ? `<nav class="service-links">${post.links.map((link) => `<a href="${link.href}">${escape(link.label)}</a>`).join('')}</nav>`
    : ''
  await render({
    route,
    title: `${post.title} | Hanna Chauvat`,
    description: post.description,
    jsonLd,
    body: `<main><article><p>${escape(post.keyword)}</p><h1>${escape(post.title)}</h1><time datetime="${post.date}">${post.date}</time><p>${escape(post.intro)}</p>${post.sections.map((section) => `<section><h2>${escape(section.heading)}</h2><p>${escape(section.body)}</p></section>`).join('')}${related}</article></main>`,
  })
}

for (const [route, copy] of [['/mentions-legales', content.legal.mentions], ['/politique-confidentialite', content.legal.privacy]]) {
  await render({
    route,
    title: copy.title,
    description: copy.description,
    body: `<main><article><h1>${escape(copy.h1)}</h1>${copy.sections.map((section) => `<section><h2>${escape(section.heading)}</h2><p>${mail(section.body)}</p></section>`).join('')}</article></main>`,
  })
}

const notFoundHead = [
  `<title>${escape(content.notFound.title)}</title>`,
  `<meta name="description" content="${escape(content.notFound.description)}" />`,
].join('\n')
const notFoundHtml = template
  .replace(/<html lang="[^"]*">/, '<html lang="fr">')
  .replace(/<title>.*?<\/title>/s, '')
  .replace(/<meta name="description"[^>]*>/s, '')
  .replace(/<link rel="canonical"[^>]*>/s, '')
  .replace('</head>', `${notFoundHead}</head>`)
  .replace('<div id="root"></div>', `<div id="pre-rendered"><main class="not-found"><h1>404</h1><p>Page introuvable.</p><a href="/">Retour à l’accueil</a></main>${footer}</div><div id="root"></div>`)
await writeFile(path.join(dist, '404.html'), notFoundHtml)

const urls = ['/', ...content.services.map((page) => page.path), '/blog', ...posts.map((post) => `/blog/${post.slug}`), '/mentions-legales', '/politique-confidentialite']
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((url) => `  <url><loc>${origin}${url === '/' ? '/' : url}</loc></url>`).join('\n')}\n</urlset>\n`
await writeFile(path.join(dist, 'sitemap.xml'), sitemap)
await writeFile(path.join(dist, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`)

console.log(`Prerendered ${urls.length} routes at ${origin}`)
