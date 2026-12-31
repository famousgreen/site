import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'

const url = 'http://127.0.0.1:4173'
const groups = {
  individual: { count: 127, lead: 41 },
  couple: { count: 39, lead: 7 },
  family: { count: 6, lead: 1 },
}
const pathFor = (group: string, id: number) => `/images/gallery/${group}/${String(id).padStart(3, '0')}-640.webp`
const scrollLeft = (rail: Locator) => rail.evaluate((element) => element.scrollLeft)

for (const [group, { count, lead }] of Object.entries(groups)) {
  test(`${group} rail decodes all ${count} unique photos and retains its lead`, async ({ page }) => {
    await page.goto(url)
    const rail = page.locator(`.shoot-${group} .shoot-rail`)
    const photos = rail.locator('img')
    await expect(photos).toHaveCount(count)
    await expect(photos.first()).toHaveAttribute('src', pathFor(group, lead))
    const sources = await photos.evaluateAll((images) => images.map((image) => image.getAttribute('src')))
    expect(sources.toSorted()).toEqual(Array.from({ length: count }, (_, i) => pathFor(group, i + 1)))
    await expect(page.locator('.shoot-rail')).toHaveCount(3)
    await expect(page.locator('.shoot-reportage .shoot-rail, .shoot-wedding')).toHaveCount(0)

    await rail.scrollIntoViewIfNeeded()
    // Visit each window in batches; wait for its real lazy-loaded images to decode.
    for (let first = 0; first < count; first += 2) {
      await photos.nth(first).scrollIntoViewIfNeeded()
      await expect.poll(() => photos.evaluateAll((images, start) =>
        images.slice(start, start + 2).every((image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0),
      first)).toBe(true)
    }
  })
}

test('desktop controls and keyboard browse the rail without fetching its full photo set', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => localStorage.setItem('hc-lang', 'en'))
  const requested = new Set<string>()
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.includes('/images/gallery/')) requested.add(path)
  })
  await page.goto(url)
  const rail = page.getByRole('region', { name: 'Individual — 127 photos' })
  const prev = page.getByRole('button', { name: 'Individual: Previous photos' })
  const next = page.getByRole('button', { name: 'Individual: Next photos' })
  await next.scrollIntoViewIfNeeded()
  await expect.poll(() => requested.has(pathFor('individual', 41))).toBe(true)
  expect([...requested].filter((path) => path.includes('/individual/')).length).toBeLessThan(30)
  expect(requested.has(pathFor('individual', 40))).toBe(false)
  await expect(prev).toHaveAttribute('aria-disabled', 'true')

  await next.click()
  await expect.poll(() => scrollLeft(rail)).toBeGreaterThan(0)
  await expect(prev).toHaveAttribute('aria-disabled', 'false')
  await prev.click()
  await expect.poll(() => scrollLeft(rail)).toBe(0)

  await next.focus()
  await page.keyboard.press('Tab')
  await expect(rail).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => scrollLeft(rail)).toBeGreaterThan(0)
  await page.keyboard.press('End')
  await expect(next).toHaveAttribute('aria-disabled', 'true')
  await expect.poll(() => requested.has(pathFor('individual', 40))).toBe(true)
  expect([...requested].filter((path) => path.includes('/individual/')).length).toBeLessThan(45)
  expect([...requested].some((path) => path.endsWith('-1600.webp'))).toBe(false)
  await page.keyboard.press('Home')
  await expect(prev).toHaveAttribute('aria-disabled', 'true')
  await page.keyboard.press('Tab')
  await expect(page.locator('.shoot-individual .shoot-actions button')).toBeFocused()
})

test.describe('mobile home rails', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('touch controls work and the long rails stay inside the viewport', async ({ page }) => {
    await page.goto(url)
    const rail = page.locator('.shoot-family .shoot-rail')
    const next = page.locator('.shoot-family .shoot-rail-controls button').last()
    await next.tap()
    await expect.poll(() => scrollLeft(rail)).toBeGreaterThan(0)
    const viewport = await page.evaluate(() => [document.documentElement.clientWidth, document.documentElement.scrollWidth])
    expect(viewport).toEqual([390, 390])
  })

  test('a native horizontal touch swipe moves the photo rail', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'Native touch gesture injection uses Chromium CDP')
    await page.goto(url)
    const rail = page.locator('.shoot-individual .shoot-rail')
    await rail.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await expect(rail).toBeInViewport()
    const { x, y, width, height } = (await rail.boundingBox())!
    const client = await context.newCDPSession(page)
    const point = (fraction: number) => ({ x: Math.round(x + width * fraction), y: Math.round(y + height / 2) })
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(.85)] })
    for (const fraction of [.74, .60, .46, .32, .16]) {
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(fraction)] })
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect.poll(() => scrollLeft(rail)).toBeGreaterThan(120)
  })
})
