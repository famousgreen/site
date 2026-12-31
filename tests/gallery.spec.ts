import { readdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'

const url = 'http://127.0.0.1:4173'
const groups = {
  individual: { story: 'portrait', service: '/portrait-individuel', total: 127 },
  couple: { story: 'couple', service: '/photographe-couple-paris', total: 39 },
  family: { story: 'family', service: '/photographe-famille', total: 6 },
  wedding: { story: 'wedding', service: null, total: 14 },
} as const

test('all catalog variants exist with their recorded dimensions and no embedded metadata', async () => {
  const catalog = JSON.parse(await readFile(new URL('../src/gallery-photos.json', import.meta.url), 'utf8')) as Record<string, number[][][]>
  for (const [group, rows] of Object.entries(catalog)) {
    const directory = new URL(`../public/images/gallery/${group}/`, import.meta.url)
    expect(await readdir(fileURLToPath(directory))).toHaveLength(rows.length * 2)
    for (const [index, [thumb, full]] of rows.entries()) {
      for (const [edge, dims] of [[640, thumb], [1600, full]] as const) {
        const name = `${String(index + 1).padStart(3, '0')}-${edge}.webp`
        const bytes = await readFile(new URL(name, directory))
        expect(bytes.toString('ascii', 8, 16)).toBe('WEBPVP8 ')
        const chunkLength = bytes.readUInt32LE(16)
        expect(bytes.length).toBe(20 + chunkLength + chunkLength % 2)
        expect([bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff]).toEqual(dims)
      }
    }
  }
})

async function collectLinks(gallery: Locator) {
  const links: (string | null)[] = []
  const pages = await gallery.locator('.gallery-pages button').all()
  for (const button of pages.length ? pages : [null]) {
    await button?.click()
    links.push(...await gallery.locator('.gallery-grid a').evaluateAll((anchors) => anchors.map((a) => a.getAttribute('href'))))
  }
  return links
}

for (const [group, { story, service, total }] of Object.entries(groups)) {
  test(`${group}: case gallery includes ${total} distinct photos and keeps editorial covers first`, async ({ page }) => {
    await page.goto(`${url}/#case/${story}`)
    const viewer = page.getByRole('dialog')
    const covers = viewer.locator('.collage .gallery-photo-link')
    await expect(covers).toHaveCount(5)
    const featured = await covers.evaluateAll((links) => links.map((a) => a.getAttribute('href')))
    const all = [...featured, ...await collectLinks(viewer.locator('.photo-gallery'))]
    expect(new Set(all).size).toBe(total)
    expect(all).toHaveLength(total)
    expect(all.every((href) => href?.startsWith(`#case/${story}/photo/`))).toBe(true)
  })

  if (service) {
    test(`${group}: service gallery includes exactly ${total} photos including the cover`, async ({ page }) => {
      await page.goto(url + service)
      const cover = page.locator('.service-photo .gallery-photo-link')
      await expect(cover).toBeVisible()
      const all = [await cover.getAttribute('href'), ...await collectLinks(page.locator('.photo-gallery'))]
      expect(new Set(all).size).toBe(total)
      expect(all).toHaveLength(total)
      expect(all.every((href) => href?.startsWith('#gallery/photo/'))).toBe(true)
    })
  }
}

test('case photo deep links stay within the case and support arrows, Tab, and Escape', async ({ page }) => {
  await page.goto(url)
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await page.goto(`${url}/#case/portrait/photo/127`)
  const viewer = page.getByRole('dialog')
  const preview = viewer.locator('.gallery-preview')
  const close = preview.getByRole('button', { name: 'Close photo' })
  await expect(close).toBeFocused()
  await expect(preview.getByRole('img')).toHaveAttribute('alt', 'Photo 127 of 127')
  await page.keyboard.press('ArrowRight')
  await expect(preview.getByRole('img')).toHaveAttribute('alt', 'Photo 1 of 127')
  await expect(page).toHaveURL(/#case\/portrait\/photo\/\d{3}$/)
  await page.keyboard.press('Tab')
  await expect(preview.getByRole('button', { name: 'Previous photo' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/#case\/portrait$/)
  await expect(viewer.locator('.collage a').first()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(close).toBeFocused()
  await close.click()
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(page).toHaveURL(/#cases$/)
})

test('mobile service previews only request a full image when opened and preserve booking links', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true })
  try {
    const page = await context.newPage()
    const fullRequests: string[] = []
    page.on('request', (request) => {
      if (request.url().includes('/images/gallery/') && request.url().endsWith('-1600.webp')) fullRequests.push(request.url())
    })
    const service = `${url}${groups.couple.service}`
    await page.goto(`${service}#reserver`)
    const booking = page.getByRole('dialog')
    await expect(booking).toBeVisible()
    await page.keyboard.press('Escape')
    const thumb = page.locator('.gallery-grid a').first()
    await thumb.scrollIntoViewIfNeeded()
    await expect(thumb.locator('img')).toHaveAttribute('loading', 'lazy')
    await expect(thumb.locator('img')).toHaveJSProperty('complete', true)
    expect(fullRequests).toEqual([])
    const deepLink = await thumb.getAttribute('href')
    await thumb.focus()
    await page.keyboard.press('Enter')
    const img = page.locator('.gallery-preview img')
    await expect(img).toBeVisible()
    await expect.poll(() => fullRequests.length).toBe(1)
    await expect(page).toHaveURL(service + deepLink)
    expect(await img.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(390)
    await page.reload()
    await expect(img).toBeVisible()
    await expect(page.locator('.gallery-preview button').first()).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(thumb).toBeFocused()
    await expect(page).toHaveURL(service)
  } finally {
    await context.close()
  }
})

test('reportage remains unchanged and invalid photo IDs leave the case usable', async ({ page }) => {
  await page.goto(`${url}/reportage-photo-evenementiel`)
  await expect(page.locator('.photo-gallery')).toHaveCount(0)
  await page.goto(`${url}/#case/family/photo/999`)
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.locator('.gallery-preview')).toHaveCount(0)
  await expect(page.locator('.gallery-grid a')).toHaveCount(1)
})
