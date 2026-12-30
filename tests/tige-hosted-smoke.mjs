import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'

const origin = process.env.TIGE_HOST_TEST_ORIGIN ?? 'http://127.0.0.1:4186'
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const unexpected = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.origin !== origin || url.pathname.startsWith('/api/') || request.method() !== 'GET') unexpected.push(url.pathname)
  })
  page.on('pageerror', (error) => unexpected.push(error.message))
  assert.equal((await page.goto(origin)).status(), 200)
  await page.getByLabel('Mode de démonstration').waitFor()
  await page.getByRole('button', { name: 'Composer Rose poudré' }).click()
  await page.getByRole('radio', { name: /Généreux/ }).check()
  await page.getByRole('checkbox', { name: 'Ajouter Six macarons au bouquet' }).check()
  await page.getByRole('button', { name: 'Écrire une carte' }).click()
  await page.getByLabel('Votre message').fill('Ne pas conserver cette chaîne de test.')
  await page.getByRole('button', { name: 'Enregistrer la carte' }).click()
  await page.getByRole('button', { name: 'Ajouter au panier', exact: true }).click()
  await page.getByRole('button', { name: 'Continuer vers la livraison' }).click()
  await page.getByLabel('Nom du destinataire').fill('Destinataire fictif de vérification')
  await page.getByRole('button', { name: 'Enregistrer le destinataire' }).click()
  const pay = page.getByRole('button', { name: /Simuler la commande.*91\s*€/u })
  await pay.click()
  await page.getByText('Simulation enregistrée dans cet onglet.', { exact: false }).waitFor()
  await page.getByRole('button', { name: 'Retour aux fleurs' }).click()
  await page.reload()
  await page.getByRole('navigation', { name: 'Raccourcis boutique' }).getByRole('button', { name: 'Commandes' }).click()
  await page.getByRole('dialog').getByText(/Rose poudré — Généreux/).waitFor()
  const saved = await page.evaluate(() => JSON.stringify([Object.entries(sessionStorage), Object.entries(localStorage)]))
  assert.equal(saved.includes('Destinataire fictif de vérification'), false)
  assert.equal(saved.includes('Ne pas conserver cette chaîne de test.'), false)
  assert.equal((await page.request.get(`${origin}/adminsssss`)).status(), 404)
  assert.equal((await page.request.get(`${origin}/api/shop/catalog`)).status(), 404)
  assert.deepEqual(unexpected, [])
  console.log('Hosted snapshot: real mobile design, local order detail and totals, no shopper details saved or external requests.')
} finally {
  await browser.close()
}
