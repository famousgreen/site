import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const origin = 'https://paris-photographer.apps.grok.bot'
const port = 4188
const base = `http://127.0.0.1:${port}`

if (!existsSync(path.join(dist, 'index.html')) || !existsSync(path.join(dist, '404.html'))) {
  throw new Error('Run `npm run build` before tests/prerender.test.ts')
}

let server: ChildProcess | undefined

const waitForHealth = async () => {
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${base}/api/health`)
      if (response.ok) return
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
  }
  throw new Error('production server did not start')
}

before(async () => {
  server = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'server/index.ts'], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      TELEGRAM_AUTO_WEBHOOK: 'off',
      TELEGRAM_POLLING: 'off',
    },
    stdio: 'ignore',
  })
  await waitForHealth()
})

after(() => {
  server?.kill('SIGTERM')
})

const get = (url: string, redirect: 'manual' | 'follow' = 'manual') => fetch(`${base}${url}`, { redirect })

test('raw homepage is French, links the four services and shows the contact email', async () => {
  const response = await get('/')
  const html = await response.text()
  assert.equal(response.status, 200)
  assert.match(html, /lang="fr"/)
  assert.match(html, /<title>Hanna Chauvat, photographe à Paris et en Normandie<\/title>/)
  assert.match(html, /Portraits individuels, séances de couple et de famille/)
  assert.match(html, /href="\/portrait-individuel"/)
  assert.match(html, /href="\/photographe-couple-paris"/)
  assert.match(html, /href="\/photographe-famille"/)
  assert.match(html, /href="\/reportage-photo-evenementiel"/)
  assert.match(html, /mailto:hannachauvat@gmail.com/)
  assert.match(html, new RegExp(`rel="canonical" href="${origin}/"`))
})

test('service pages have unique French titles, packages and no locale overwrite in HTML', async () => {
  const portrait = await (await get('/portrait-individuel')).text()
  assert.match(portrait, /Photographe de portrait à Paris et en Normandie/)
  assert.match(portrait, /Séance photo de portrait individuel/)
  assert.match(portrait, /115€/)
  assert.match(portrait, /210€/)
  assert.match(portrait, /ou-faire-seance-photo-paris/)
  assert.doesNotMatch(portrait, /photographer, Paris and Normandy/)

  const couple = await (await get('/photographe-couple-paris')).text()
  assert.match(couple, /Photographe de couple à Paris \| Hanna Chauvat/)
  assert.match(couple, /135€/)
  assert.match(couple, /seance-photo-couple-paris/)
  assert.doesNotMatch(couple, /photographe-couple"/)

  const family = await (await get('/photographe-famille')).text()
  assert.match(family, /Photographe de famille/)
  assert.match(family, /310€/)

  const reportage = await (await get('/reportage-photo-evenementiel')).text()
  assert.match(reportage, /Reportage photo événementiel/)
  assert.match(reportage, /150€/)
  assert.match(reportage, /Sur devis selon l’événement/)
  assert.doesNotMatch(reportage, /Sans tarif minimum publié/)
})

test('existing blog, legal and couple-guide routes stay reachable', async () => {
  for (const route of ['/blog', '/blog/seance-photo-couple-paris', '/blog/ou-faire-seance-photo-paris', '/mentions-legales', '/politique-confidentialite']) {
    const response = await get(route)
    assert.equal(response.status, 200, route)
  }
  const guide = await (await get('/blog/seance-photo-couple-paris')).text()
  assert.match(guide, /Guide de préparation/)
  assert.match(guide, /href="\/photographe-couple-paris"/)
  const privacy = await (await get('/politique-confidentialite')).text()
  assert.match(privacy, /mailto:hannachauvat@gmail.com/)
  assert.match(privacy, /Vos droits/)
})

test('unknown routes and missing files are real HTTP 404s, not the homepage', async () => {
  const missing = await get('/this-route-does-not-exist')
  const html = await missing.text()
  assert.equal(missing.status, 404)
  assert.match(html, /Page introuvable/)
  assert.doesNotMatch(html, /<title>Hanna Chauvat, photographe à Paris et en Normandie<\/title>/)

  const asset = await get('/images/hanna/not-a-real-photo.jpg')
  assert.equal(asset.status, 404)

  const slash = await get('/blog/', 'manual')
  assert.equal(slash.status, 301)
  assert.equal(slash.headers.get('location'), '/blog')
})

test('sitemap and robots use the verified public origin', async () => {
  const sitemap = await (await get('/sitemap.xml')).text()
  const robots = await (await get('/robots.txt')).text()
  assert.match(sitemap, new RegExp(`${origin}/portrait-individuel`))
  assert.match(sitemap, new RegExp(`${origin}/photographe-couple-paris`))
  assert.match(sitemap, new RegExp(`${origin}/photographe-famille`))
  assert.match(sitemap, new RegExp(`${origin}/reportage-photo-evenementiel`))
  assert.match(sitemap, new RegExp(`${origin}/blog/seance-photo-couple-paris`))
  assert.doesNotMatch(sitemap, /hannachauvat\.fr/)
  assert.doesNotMatch(sitemap, /#case/)
  assert.match(robots, new RegExp(`Sitemap: ${origin}/sitemap.xml`))
})

test('built HTML files keep lang=fr on French routes', () => {
  const portrait = readFileSync(path.join(dist, 'portrait-individuel', 'index.html'), 'utf8')
  assert.match(portrait, /<html lang="fr">/)
  const home = readFileSync(path.join(dist, 'index.html'), 'utf8')
  assert.match(home, /<html lang="fr">/)
})
