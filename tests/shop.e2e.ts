import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const future = () => new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)
const capture = async (page: Page, name: string) => {
  const directory = process.env.SHOP_ARTIFACTS_DIR
  if (!directory) return
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: join(directory, name), animations: 'disabled' })
}

test('mobile: filters, cart, sign-up, demo purchase, calendar and reorder', async ({ browser, baseURL }) => {
  const mobile = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  try {
    const page = await mobile.newPage()
    await page.goto('/fleurs')
    await expect(page.getByRole('heading', { name: /Les fleurs.*Sans occasion/ })).toBeVisible()
    await expect(page.locator('.tige-hero-photo img')).toHaveJSProperty('complete', true)
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    await capture(page, 'tige_mobile_storefront.png')
    await page.getByRole('button', { name: 'Les exotiques' }).click()
    await expect(page.getByRole('button', { name: 'Voir Hors-piste' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Voir Rose poudré' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Voir Hors-piste' }).click()
    await page.getByRole('button', { name: 'Ajouter au panier', exact: true }).click()
    await expect(page.getByRole('dialog')).toContainText('Hors-piste')
    await page.getByRole('button', { name: 'Fermer', exact: true }).click()
    await page.getByRole('button', { name: 'Ajouter Six macarons au panier' }).click()
    await page.reload()
    await page.getByRole('button', { name: 'Panier : 2 articles' }).click()
    await expect(page.getByRole('dialog')).toContainText('Six macarons')
    await expect(page.getByRole('dialog')).toContainText(/87\s*€/u)
    await page.getByRole('button', { name: 'Continuer vers la livraison' }).click()
    await expect(page.getByRole('dialog')).toContainText('connectez-vous', { ignoreCase: true })
    await page.getByRole('button', { name: 'Créer un compte' }).click()
    await page.getByLabel('Prénom').fill('Camille')
    await page.getByLabel('E-mail', { exact: true }).fill(`camille-${randomUUID()}@example.test`)
    await page.getByLabel('Mot de passe').fill('example-fixture-petals-only')
    await page.getByRole('button', { name: 'Créer mon compte' }).click()
    await expect(page.getByRole('heading', { name: 'Livraison et paiement' })).toBeVisible()
    await page.getByLabel('Nom du destinataire').fill('Camille Test')
    await page.getByLabel('Adresse à Paris').fill('12 rue des Fleurs')
    await page.getByLabel('Code postal').fill('75011')
    await page.getByLabel('Date de livraison').fill(future())
    await page.getByRole('button', { name: 'Envoyer la commande' }).click()
    await expect(page.getByRole('dialog')).toContainText('Commande de démonstration reçue')
    await page.getByRole('button', { name: 'Retour aux fleurs' }).click()
    await page.getByRole('button', { name: 'Ajouter un rappel' }).click()
    await page.getByLabel('Occasion', { exact: true }).fill('Anniversaire de Camille')
    await page.getByLabel('Date à retenir').fill(future())
    await page.getByRole('checkbox', { name: /rappel par e-mail/ }).check()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Télécharger le rappel', exact: true }).click(),
    ])
    const calendar = await readFile(await download.path(), 'utf8')
    expect(calendar).toContain('SUMMARY:Anniversaire de Camille')
    expect(calendar).toContain('TRIGGER:-P2D')
    await page.getByRole('button', { name: 'Fermer', exact: true }).click()
    await page.getByRole('button', { name: 'Découvrir les formules' }).click()
    await page.getByRole('radio', { name: /Tous les quinze jours/ }).check()
    await page.getByRole('button', { name: 'Ça m’intéresse' }).click()
    await expect(page.getByRole('dialog')).toContainText('Aucun prélèvement')
    await page.getByRole('button', { name: 'Fermer', exact: true }).click()
    await page.getByRole('button', { name: 'Mon compte', exact: true }).first().click()
    await expect(page.getByRole('dialog')).toContainText('Anniversaire de Camille')
    await expect(page.getByRole('dialog')).toContainText('0 points fidélité')
    await page.getByRole('button', { name: 'Recommander' }).click()
    await expect(page.getByRole('dialog')).toContainText('Hors-piste')
    await expect(page.getByRole('dialog')).toContainText('Six macarons')
  } finally { await mobile.close() }
})

test('desktop: private admin changes CRM order status and publishes a shelf card', async ({ page, request, baseURL }, testInfo) => {
  const blocked = await request.get('/api/shop/admin/overview')
  expect(blocked.status()).toBe(401)
  const headers = { origin: baseURL! }
  const register = await request.post('/api/shop/register', { headers, data: {
    name: 'Lou Test', email: `lou-${randomUUID()}@example.test`, password: 'order-fixture-petals-only',
  } })
  expect(register.status()).toBe(201)
  const order = await request.post('/api/shop/orders', { headers, data: {
    mode: 'demo', items: [{ productId: 'rose-poudre', quantity: 1 }], idempotencyKey: randomUUID(),
    delivery: { recipient: 'Lou Test', address: '12 rue des Fleurs', postalCode: '75011', date: future() },
  } })
  expect(order.status()).toBe(201)
  const privateStore = await request.get(`/@fs${testInfo.config.metadata.storePath}`)
  expect(privateStore.status()).toBe(403)
  expect(await privateStore.text()).not.toContain('Lou Test')
  await page.setViewportSize({ width: 1440, height: 1050 })
  const home = await page.goto('/adminsssss')
  expect(home?.headers()['x-robots-tag']).toContain('noindex')
  await expect(page.getByRole('heading', { name: 'Connexion' })).toBeVisible()
  await page.getByLabel('Mot de passe', { exact: true }).fill(String(testInfo.config.metadata.adminCredential))
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page.getByRole('heading', { name: 'Vue d’ensemble' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Activité des commandes' })).toBeVisible()
  await capture(page, 'tige_admin_dashboard.png')
  const nav = page.getByRole('navigation', { name: 'Navigation de l’atelier' })
  await nav.getByRole('button', { name: 'Commandes' }).click()
  await page.getByRole('row', { name: /Lou Test/ }).getByRole('button', { name: /Afficher les détails/ }).click()
  await expect(page.getByText('12 rue des Fleurs')).toBeVisible()
  await page.getByLabel('Nouveau statut').selectOption('confirmed')
  await page.getByRole('button', { name: 'Mettre à jour', exact: true }).click()
  await expect(page.getByText('Statut de la commande mis à jour.')).toBeVisible()
  await nav.getByRole('button', { name: 'Catalogue' }).click()
  await page.getByRole('button', { name: 'Ajouter une carte' }).click()
  const form = page.getByRole('heading', { name: 'Nouvelle carte' }).locator('..')
  await form.getByLabel('Référence').fill(`selection-${randomUUID()}`)
  await form.getByLabel('Titre').fill('Une sélection de l’atelier')
  await form.getByLabel('Description').fill('Les fleurs du mois.')
  await form.getByLabel('Visible dans la boutique').check()
  await form.getByRole('button', { name: 'Enregistrer la carte' }).click()
  await expect(page.getByRole('heading', { name: 'Une sélection de l’atelier' })).toBeVisible()
  await page.getByRole('button', { name: 'Se déconnecter' }).click()
  await expect(page.getByRole('heading', { name: 'Connexion' })).toBeVisible()
  expect((await page.request.get('/api/shop/admin/overview')).status()).toBe(401)
  await page.goto('/fleurs')
  await expect(page.getByRole('heading', { name: 'Une sélection de l’atelier' })).toBeVisible()
})

test('desktop: editorial home and large catalog images render', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1020 })
  await page.goto('/fleurs')
  await expect(page.getByRole('heading', { name: 'Les bouquets du moment' })).toBeVisible()
  await page.locator('.tige-hero-photo img').evaluate((image: HTMLImageElement) => image.decode())
  await capture(page, 'tige_desktop_storefront.png')
  await page.getByRole('link', { name: 'Découvrir les bouquets' }).click()
  await page.locator('#boutique .tige-card img').first().evaluate((image: HTMLImageElement) => image.decode())
  const card = await page.locator('#boutique .tige-card-image').first().boundingBox()
  expect(card?.width).toBeGreaterThan(350)
  await page.locator('#boutique').scrollIntoViewIfNeeded()
  await capture(page, 'tige_large_catalog_cards.png')
})
