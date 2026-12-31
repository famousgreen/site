import { expect, test } from '@playwright/test'

const url = 'http://127.0.0.1:4173'

test('desktop hero follows the editorial reference proportions', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  let releasePhoto = () => {}
  const lazyHeroPhoto = new Promise<void>((resolve) => { releasePhoto = resolve })
  await page.route('**/images/hanna/hero-couple.*', async (route) => {
    await lazyHeroPhoto
    await route.continue()
  })
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: 'English', exact: true }).click()

    const hero = page.locator('.hero')
    const title = hero.getByRole('heading', { level: 1, name: 'Hanna Chauvat' })
    await expect(title).toBeVisible()
    await expect(hero.locator('.hero-meta span')).toHaveCount(3)
    await expect(hero.locator('.photo')).toHaveCount(4)
    await expect(hero.getByRole('button', { name: 'Book a shoot' })).toBeVisible()

    const typography = await title.evaluate((element) => {
      const style = getComputedStyle(element)
      return { family: style.fontFamily, weight: style.fontWeight, width: element.getBoundingClientRect().width }
    })
    expect(typography.family).toContain('Inter Variable')
    expect(typography.weight).toBe('850')
    expect(typography.width).toBeLessThan(1440)
    const nameBounds = await title.locator('span').evaluateAll((spans) => spans.map((span) => span.getBoundingClientRect()))
    expect(nameBounds[0].left).toBeLessThanOrEqual(45)
    expect(Math.max(...nameBounds.map((box) => box.right))).toBeLessThanOrEqual(1440)

    const photoWidths = await hero.locator('.photo').evaluateAll((photos) => photos.map((photo) => photo.getBoundingClientRect().width))
    expect(photoWidths[1]).toBeGreaterThan(photoWidths[0])
    expect(photoWidths[0]).toBeGreaterThan(photoWidths[2])
    expect(photoWidths[3]).toBeGreaterThan(photoWidths[2])
    expect(photoWidths[2] / photoWidths[1]).toBeCloseTo(0.6, 2)
  } finally {
    releasePhoto()
    await page.unrouteAll({ behavior: 'wait' })
  }
})

const languages = [['en', 'English'], ['fr', 'Français'], ['uk', 'Українська'], ['ru', 'Русский']] as const

for (const width of [320, 390, 699, 700, 768, 900, 979, 980, 1440, 1920, 2200, 2560, 3000, 3440, 3840, 5000]) {
  test(`hero wordmark and real image gaps fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(url)
    await expect(page.locator('.hero .photo')).toHaveCount(4)
    await page.evaluate(() => document.fonts.ready)
    for (const image of await page.locator('.hero .photo img').all()) {
      await image.scrollIntoViewIfNeeded()
      await image.evaluate((img) => img.decode())
    }
    for (const [lang, language] of languages) {
      await page.getByRole('button', { name: language, exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('lang', lang)
      const dimensions = await page.locator('.hero').evaluate((hero) => {
        const words = [...hero.querySelectorAll('h1 span')]
        const title = words.map((span) => span.getBoundingClientRect())
        const header = document.querySelector('.site-header')!
        const headerCta = header.querySelector('.desktop-nav > button:last-child')!.getBoundingClientRect()
        const nav = header.querySelector('.desktop-nav')!.getBoundingClientRect()
        const tools = header.querySelector('.header-tools')!.getBoundingClientRect()
        const photos = [...hero.querySelectorAll('.photo img')].map((photo) => photo.getBoundingClientRect())
        const style = getComputedStyle(words[1])
        const canvas = document.createElement('canvas').getContext('2d')!
        canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
        canvas.letterSpacing = style.letterSpacing
        const ink = canvas.measureText(words[1].textContent!)
        const inkRight = title[1].left + ink.actualBoundingBoxRight * title[1].width / ink.width
        return {
          viewport: document.documentElement.clientWidth, document: document.documentElement.scrollWidth,
          title: title.map(({ left, right, top, width }) => ({ left, right, top, width })),
          inkRight, weight: style.fontWeight,
          headerCta: { left: headerCta.left, right: headerCta.right, width: headerCta.width },
          navRight: nav.right, navCenter: (nav.left + nav.right) / 2, toolsLeft: tools.left,
          gaps: photos.slice(1).map((photo, index) => photo.left - photos[index].right),
          thirdWidthRatio: photos[2].width / photos[1].width,
        }
      })
      expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport)
      const [first, last] = dimensions.title
      expect(dimensions.weight).toBe('850')
      expect(dimensions.inkRight).toBeLessThan(dimensions.viewport * .77)
      expect(first.left).toBeGreaterThanOrEqual(0)
      expect(last.left).toBeGreaterThanOrEqual(0)
      if (width >= 980) {
        expect(dimensions.headerCta.width).toBeGreaterThan(0)
        expect(Math.abs(dimensions.navCenter - dimensions.viewport / 2)).toBeLessThan(1)
        expect(Math.abs(dimensions.navRight - dimensions.headerCta.right)).toBeLessThan(1)
        expect(dimensions.navRight).toBeLessThan(dimensions.toolsLeft)
      } else {
        expect(dimensions.headerCta.width).toBe(0)
      }
      if (width >= 700) {
        expect(first.top).toBe(last.top)
        expect(first.right).toBeLessThan(last.left)
        expect(last.left - first.right).toBeLessThan(width * .07)
        expect(dimensions.thirdWidthRatio).toBeCloseTo(0.6, 2)
      } else {
        expect(first.top).toBeLessThan(last.top)
        expect(last.width).toBeGreaterThan(width * .47)
        expect(dimensions.thirdWidthRatio).toBeCloseTo(53 / 54, 2)
      }
      expect(Math.min(...dimensions.gaps)).toBeGreaterThan(0)
      expect(Math.max(...dimensions.gaps) - Math.min(...dimensions.gaps)).toBeLessThanOrEqual(.1)
    }
  })
}

test('mobile header booking stays at the end of the menu', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(url)
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await expect(page.locator('.site-header .book-button')).toBeHidden()
  await page.locator('.menu-toggle').click()
  const booking = page.locator('#mobile-menu > button:last-child')
  await expect(booking).toHaveText('Book a shoot')
  await booking.click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('About restores portrait, biography, geography and four statistics without publications', async ({ page }) => {
  await page.goto(url)
  await page.getByRole('button', { name: 'English', exact: true }).click()
  const about = page.locator('#about')
  await expect(about.getByRole('heading', { name: 'Photographer in Paris and Normandy' })).toBeVisible()
  await expect(about.getByRole('img', { name: /red-haired photographer/i })).toHaveAttribute('src', /about-hanna-camera\.jpg/)
  await expect(about.getByText('Paris', { exact: true })).toBeVisible()
  await expect(about.getByText('Normandy', { exact: true })).toBeVisible()
  await expect(about.locator('.about-facts dt')).toHaveText(['9', '140+', '2', '35'])
  await expect(about.locator('.about-press')).toHaveCount(0)
})

test('four session series show client brief and realization', async ({ page }) => {
  await page.goto(url)
  await page.getByRole('button', { name: 'English', exact: true }).click()
  const cards = page.locator('#cases .case-card')
  await expect(cards).toHaveCount(4)
  for (const card of await cards.all()) {
    await expect(card.getByText('Client brief', { exact: true })).toBeVisible()
    await expect(card.getByText('How I realised it', { exact: true })).toBeVisible()
    await expect(card.getByRole('button')).toHaveCount(2)
    await expect(card.getByRole('button', { name: 'Open series' })).toBeVisible()
  }
  await cards.first().getByRole('button', { name: 'Open series' }).click()
  await expect(page.getByRole('dialog', { name: 'Paris, en mouvement' })).toBeVisible()
  await page.keyboard.press('Escape')
})

test('series viewer supports deep links, focus, navigation and escape close', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('hc-lang', 'en'))
  await page.goto(`${url}/#case/wedding`)
  const viewer = page.getByRole('dialog', { name: 'Étretat, un jour de vent' })
  await expect(viewer).toBeVisible()
  await expect(viewer.locator('.collage img')).toHaveCount(5)
  await expect(viewer.getByText('Client brief', { exact: true })).toBeVisible()
  await expect(viewer.getByText('How I realised it', { exact: true })).toBeVisible()
  await expect(page.locator('.viewer-close')).toBeFocused()
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('hidden')

  await viewer.getByRole('button', { name: /Next series/ }).click()
  await expect(page).toHaveURL(/#case\/couple$/)
  await expect(page.getByRole('dialog', { name: 'Deux, près de la Seine' })).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(page.locator('.viewer')).toHaveCount(0)
  expect(page.url()).not.toContain('#case/')
})

for (const [lang, button] of [['fr', 'Français'], ['en', 'English'], ['uk', 'Українська'], ['ru', 'Русский']] as const) {
  test(`${lang}: section headings never break inside a word at 320px`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto(url)
    await page.getByRole('button', { name: button, exact: true }).click()
    for (const selector of ['#about-title', '#cases-title']) {
      const heading = page.locator(selector)
      await heading.scrollIntoViewIfNeeded()
      const broken = await heading.evaluate((element) => {
        const range = document.createRange()
        const words = element.textContent!.split(/\s+/).filter(Boolean)
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
        const node = walker.nextNode() as Text
        let offset = 0
        return words.some((word) => {
          const start = node.data.indexOf(word, offset)
          offset = start + word.length
          range.setStart(node, start)
          range.setEnd(node, offset)
          return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1
        })
      })
      expect(broken, `${selector} breaks a word in ${lang}`).toBe(false)
    }
  })
}

const localizedAbout = {
  fr: ['Français', 'Photographe à Paris et en Normandie'],
  en: ['English', 'Photographer in Paris and Normandy'],
  uk: ['Українська', 'Фотограф у Парижі та Нормандії'],
  ru: ['Русский', 'Фотограф в Париже и Нормандии'],
} as const

for (const [lang, [button, heading]] of Object.entries(localizedAbout)) {
  test(`${lang} keeps the complete About structure`, async ({ page }) => {
    await page.goto(url)
    await page.getByRole('button', { name: button, exact: true }).click()
    await expect(page.locator('#about').getByRole('heading', { name: heading })).toBeVisible()
    await expect(page.locator('#about .about-facts dt')).toHaveCount(4)
  })
}
