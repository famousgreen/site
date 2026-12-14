import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const origin = 'https://hannachauvat.fr'
const posts = JSON.parse(await readFile(path.join(root, 'src', 'blog-posts.json'), 'utf8'))
const template = await readFile(path.join(dist, 'index.html'), 'utf8')
const escape = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

const render = async ({ route, title, description, body, jsonLd }) => {
  const head = [
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}" />`,
    `<link rel="canonical" href="${origin}${route}" />`,
    `<meta property="og:title" content="${escape(title)}" />`,
    `<meta property="og:description" content="${escape(description)}" />`,
    `<meta property="og:url" content="${origin}${route}" />`,
    jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replaceAll('<', '\\u003c')}</script>` : '',
  ].join('\n')
  let html = template
    .replace(/<title>.*?<\/title>/s, '')
    .replace(/<meta name="description"[^>]*>/s, '')
    .replace(/<link rel="canonical"[^>]*>/s, '')
    .replace('</head>', `${head}</head>`)
    .replace('<div id="root"></div>', `<div id="pre-rendered">${body}</div><div id="root"></div>`)
  const directory = route === '/' ? dist : path.join(dist, route.slice(1))
  await mkdir(directory, { recursive: true })
  await writeFile(path.join(directory, 'index.html'), html)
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
  await render({
    route,
    title: `${post.title} | Hanna Chauvat`,
    description: post.description,
    jsonLd,
    body: `<main><article><p>${escape(post.keyword)}</p><h1>${escape(post.title)}</h1><time datetime="${post.date}">${post.date}</time><p>${escape(post.intro)}</p>${post.sections.map((section) => `<section><h2>${escape(section.heading)}</h2><p>${escape(section.body)}</p></section>`).join('')}</article></main>`,
  })
}

await render({
  route: '/mentions-legales',
  title: 'Mentions légales | Hanna Chauvat',
  description: 'Mentions légales du site photographique Hanna Chauvat.',
  body: '<main><article><h1>Mentions légales</h1><h2>Données d’entreprise vérifiées</h2><p>Hanna KURAKOVA, entrepreneur individuel (EI), micro-entreprise. SIREN 928 126 069. SIRET 928 126 069 00014. Activités photographiques, APE 74.20Z. Immatriculée au Registre national des entreprises. Non inscrite au RCS.</p><h2>Attribution au site</h2><p>Le lien juridique entre le nom éditorial « Hanna Chauvat » et Hanna KURAKOVA n’est pas encore confirmé. Ces données ne sont donc pas présentées comme l’identité définitive de l’éditeur de ce site.</p><h2>Informations en cours de confirmation</h2><p>Les coordonnées complètes autorisées, la directrice de publication et l’identité de l’hébergeur seront ajoutées après validation.</p></article></main>',
})

await render({
  route: '/politique-confidentialite',
  title: 'Politique de confidentialité | Hanna Chauvat',
  description: 'Politique de confidentialité du formulaire de séance Hanna Chauvat.',
  body: '<main><article><h1>Politique de confidentialité</h1><h2>Demandes de séance</h2><p>Hanna KURAKOVA EI traite le nom, le moyen de contact, le type de séance et la date afin de répondre, vérifier les disponibilités et préparer un devis.</p><h2>Destinataires</h2><p>Les données sont accessibles à Hanna KURAKOVA et transmises à Telegram, destinataire technique du formulaire.</p><h2>Conservation</h2><p>Sans contrat, les données sont supprimées au plus tard un an après le dernier échange.</p><h2>Stockage local</h2><p>Le choix de langue est conservé dans localStorage. Aucun cookie publicitaire ni outil de mesure d’audience n’est utilisé.</p></article></main>',
})

console.log(`Prerendered ${posts.length + 3} routes`)
