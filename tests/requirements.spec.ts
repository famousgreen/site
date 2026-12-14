import { expect, test } from '@playwright/test'

const url = 'http://127.0.0.1:4173'

test('homepage uses real optimized photos and required section order', async ({ page }) => {
  await page.goto(url)
  await expect(page.getByRole('heading', { level: 1, name: 'Hanna Chauvat' })).toBeVisible()
  await expect(page.locator('.photo-grid .photo')).toHaveCount(4)
  const sections = await page.locator('main > section').evaluateAll((nodes) => nodes.map((node) => node.id || node.className))
  expect(sections.slice(0, 3)).toEqual(['top', 'work', 'about'])
  const imageUrls = await page.locator('main img').evaluateAll((images) => images.map((image) => image.getAttribute('src')))
  expect(imageUrls.some((src) => src?.includes('/images/portfolio/'))).toBe(false)
  expect(imageUrls.every((src) => src?.includes('/images/hanna/'))).toBe(true)
})

test('Russian tariffs and reportage copy are exact', async ({ page }) => {
  await page.goto(url)
  await page.getByRole('button', { name: 'Русский', exact: true }).click()
  const cards = page.locator('.shoot-card')
  await expect(cards).toHaveCount(4)
  await expect(cards.nth(0)).toContainText('Индивидуальная')
  await expect(cards.nth(0)).toContainText('30 мин')
  await expect(cards.nth(0)).toContainText('15 фото в ретуши')
  await expect(cards.nth(0)).toContainText('115€')
  await expect(cards.nth(0)).toContainText('1 час')
  await expect(cards.nth(0)).toContainText('30 фото в ретуши')
  await expect(cards.nth(0)).toContainText('210€')
  await expect(cards.nth(1)).toContainText('20 фото в ретуши')
  await expect(cards.nth(1)).toContainText('135€')
  await expect(cards.nth(1)).toContainText('40 фото в ретуши')
  await expect(cards.nth(1)).toContainText('255€')
  await expect(cards.nth(2)).toContainText('От 1 часа')
  await expect(cards.nth(2)).toContainText('50 фото в ретуши')
  await expect(cards.nth(2)).toContainText('310€')
  await expect(cards.nth(3)).toContainText('Съёмка частных и корпоративных мероприятий, вечеринок, презентаций и особенных событий')
  await expect(cards.nth(3)).toContainText('Коммерческое предложение')
  await expect(cards.nth(3)).toContainText('150€')
})

test('booking requires privacy consent and keeps Telegram-compatible fields', async ({ page }) => {
  await page.goto(url)
  await page.getByRole('button', { name: 'Book a shoot' }).first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('input[name="consent"]')).toHaveAttribute('required', '')
  await expect(dialog.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/politique-confidentialite')
  await expect(dialog.getByRole('button', { name: 'Telegram', exact: true })).toBeVisible()
  await expect(dialog.locator('input[name="name"]')).toBeFocused()
})

for (const width of [320, 768, 1440]) {
  test(`portfolio and blog have no horizontal overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    for (const route of ['/', '/blog']) {
      await page.goto(`${url}${route}`)
      const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }))
      expect(sizes.scroll).toBeLessThanOrEqual(sizes.client)
    }
  })
}

test('blog index and all article routes expose canonical metadata and JSON-LD', async ({ page }) => {
  await page.goto(`${url}/blog`)
  await expect(page.locator('.blog-list article')).toHaveCount(4)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://hannachauvat.fr/blog')
  const slugs = ['ou-faire-seance-photo-paris', 'lumiere-normandie-portrait', 'seance-photo-couple-paris', 'mariage-intime-normandie']
  for (const slug of slugs) {
    await page.goto(`${url}/blog/${slug}`)
    await expect(page.locator('.blog-article h1')).not.toBeEmpty()
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /.+/)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://hannachauvat.fr/blog/${slug}`)
    const json = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent() ?? '{}')
    expect(json['@type']).toBe('BlogPosting')
  }
})

test('legal pages show verified data without raw placeholders', async ({ page }) => {
  await page.goto(`${url}/mentions-legales`)
  await expect(page.locator('main')).toContainText('Hanna KURAKOVA')
  await expect(page.locator('main')).toContainText('928 126 069 00014')
  await expect(page.locator('main')).toContainText('74.20Z')
  await expect(page.locator('main')).toContainText('Non inscrite au RCS')
  await expect(page.locator('main')).not.toContainText(/\[[A-ZÀ-Ÿ_ ]+\]/)
  await page.goto(`${url}/politique-confidentialite`)
  await expect(page.locator('main')).toContainText('Telegram')
  await expect(page.locator('main')).toContainText('localStorage')
})
