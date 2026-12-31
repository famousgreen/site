import { expect, test } from '@playwright/test'

const url = 'http://127.0.0.1:4173'

test('homepage uses real optimized photos and required section order', async ({ page }) => {
  await page.goto(url)
  await expect(page.getByRole('heading', { level: 1, name: 'Hanna Chauvat' })).toBeVisible()
  await expect(page.locator('.photo-grid .photo')).toHaveCount(4)
  const sections = await page.locator('main > section').evaluateAll((nodes) => nodes.map((node) => node.id || node.className))
  expect(sections.slice(0, 3)).toEqual(['top', 'work', 'about'])
  const validImages = await page.locator('main img').evaluateAll((images) => images.every((image) => {
    const src = image.getAttribute('src') ?? ''
    return image.closest('.shoot-rail') ? /^\/images\/gallery\/[a-z]+\/\d+-640\.webp$/.test(src) : src.startsWith('/images/hanna/')
  }))
  expect(validImages).toBe(true)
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

test('booking honeypot is invisible and unreachable, and submit still succeeds with timing metadata', async ({ page }) => {
  let sent: Record<string, unknown> | null = null
  await page.route('**/api/booking', async (route) => {
    sent = route.request().postDataJSON()
    await route.fulfill({ status: 201, contentType: 'application/json', body: '{"ok":true}' })
  })
  await page.goto(url)
  await page.getByRole('button', { name: 'Book a shoot' }).first().click()
  const dialog = page.getByRole('dialog')
  const trap = dialog.locator('input[name="website"]')
  await expect(trap).toHaveAttribute('tabindex', '-1')
  await expect(trap).toHaveAttribute('autocomplete', 'off')
  expect(await trap.evaluate((node) => node.closest('[aria-hidden="true"]') !== null)).toBe(true)
  await page.waitForTimeout(1_000)
  await dialog.locator('input[name="name"]').fill('Anna Test')
  await dialog.getByRole('button', { name: 'Telegram', exact: true }).click()
  await dialog.locator('input[name="contact"]').fill('@anna_test')
  await dialog.locator('input[name="date"]').fill('01/06/2099')
  await dialog.locator('input[name="consent"]').check()
  await dialog.locator('button[type="submit"]').click()
  await expect(dialog.getByRole('button').last()).toBeVisible()
  expect(sent).toMatchObject({ website: '', name: 'Anna Test', contact: '@anna_test', date: '2099-06-01' })
  expect(Number((sent as unknown as { elapsedMs: number }).elapsedMs)).toBeGreaterThanOrEqual(800)
})

for (const width of [320, 390, 768, 1440]) {
  test(`Shoots precede About, directly followed, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(url)
    const order = await page.evaluate(() => {
      const top = (id: string) => document.getElementById(id)!.getBoundingClientRect().top + window.scrollY
      return { ids: [...document.querySelectorAll('main > section')].map((node) => node.id), work: top('work'), about: top('about'), cases: top('cases') }
    })
    expect(order.ids.slice(0, 4)).toEqual(['top', 'work', 'about', 'cases'])
    expect(order.work).toBeLessThan(order.about)
    expect(order.about).toBeLessThan(order.cases)
  })


  test(`portfolio and blog have no horizontal overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    for (const route of ['/', '/blog']) {
      await page.goto(`${url}${route}`)
      const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }))
      expect(sizes.scroll).toBeLessThanOrEqual(sizes.client)
      if (route === '/' && width < 700) {
        const gap = await page.evaluate(() => {
          const photos = document.querySelector('.photo-grid')!.getBoundingClientRect()
          const next = document.querySelector('#work')!.getBoundingClientRect()
          return next.top - photos.bottom
        })
        expect(gap).toBeLessThanOrEqual(80)
      }
    }
  })
}

for (const width of [320, 390, 768]) {
  test(`horizontal photo strips load lazy images after interaction at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(url)
    const strips = page.locator('.photo-grid, .shoot-rail')
    for (let index = 0; index < await strips.count(); index += 1) {
      const strip = strips.nth(index)
      await strip.scrollIntoViewIfNeeded()
      const images = strip.locator('img')
      const count = await images.count()
      // Check the start, middle and end at each width; the rail suite decodes the full catalog.
      for (const imageIndex of new Set([0, Math.floor(count / 2), count - 1])) {
        const image = images.nth(imageIndex)
        await image.scrollIntoViewIfNeeded()
        await expect.poll(() => image.evaluate((element) => element.complete && element.naturalWidth > 0)).toBe(true)
      }
    }
  })
}

test('blog index and all article routes expose canonical metadata and JSON-LD', async ({ page }) => {
  await page.goto(`${url}/blog`)
  await expect(page.locator('.blog-list article')).toHaveCount(4)
  await expect(page.locator('.blog-language-note')).toHaveText('Articles are published in French.')
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://paris-photographer.apps.grok.bot/blog')
  const slugs = ['ou-faire-seance-photo-paris', 'lumiere-normandie-portrait', 'seance-photo-couple-paris', 'mariage-intime-normandie']
  for (const slug of slugs) {
    await page.goto(`${url}/blog/${slug}`)
    await expect(page.locator('.blog-article h1')).not.toBeEmpty()
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /.+/)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://paris-photographer.apps.grok.bot/blog/${slug}`)
    const json = JSON.parse(await page.locator('#page-jsonld').textContent() ?? '{}')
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
  const privacyMail = page.locator('main a[href="mailto:hannachauvat@gmail.com"]')
  await expect(privacyMail).toHaveCount(1)
  await expect(privacyMail).toHaveText('hannachauvat@gmail.com')
  await expect(page.locator('footer a[href="mailto:hannachauvat@gmail.com"]')).toBeVisible()
})

for (const [width, height] of [[1920, 1080], [2560, 1440], [3840, 2160]] as const) {
  test(`2K/4K layout at ${width}px scales without overflow and keeps the booking dialog on screen`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto(url)
    const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }))
    expect(sizes.scroll).toBeLessThanOrEqual(sizes.client)
    const title = await page.locator('.hero h1').boundingBox()
    expect(title!.x + title!.width).toBeLessThanOrEqual(width)
    const textWidth = await page.locator('.hero h1 span').evaluateAll((spans) => Math.max(...spans.map((span) => span.getBoundingClientRect().width)))
    expect(textWidth).toBeGreaterThan(width * 0.12)
    expect(textWidth).toBeLessThan(width * 0.7)
    await page.getByRole('button', { name: 'Book a shoot' }).first().click()
    const dialog = await page.getByRole('dialog').boundingBox()
    expect(dialog!.y).toBeGreaterThanOrEqual(0)
    expect(dialog!.y + dialog!.height).toBeLessThanOrEqual(height)
  })
}

test('About uses the site CTA and shows the compact numbers block under geography', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(url)
  const cta = page.locator('#about .about-actions button')
  await expect(cta).toHaveClass(/primary-cta/)
  const style = await cta.evaluate((node) => { const s = getComputedStyle(node); return { bg: s.backgroundColor, color: s.color } })
  expect(style).toEqual({ bg: 'rgb(0, 0, 0)', color: 'rgb(255, 255, 255)' })
  const geo = await page.locator('#about .about-geo').boundingBox()
  const facts = await page.locator('#about .about-facts').boundingBox()
  expect(facts!.y).toBeGreaterThanOrEqual(geo!.y + geo!.height - 1)
  expect(Math.abs(facts!.x - geo!.x)).toBeLessThan(2)
  const number = await page.locator('#about .about-facts dt').first().evaluate((node) => parseFloat(getComputedStyle(node).fontSize))
  expect(number).toBeGreaterThan(44)
  expect(number).toBeLessThanOrEqual(56)
})

test('language switcher shows UA and RU while keeping uk/ru semantics', async ({ page }) => {
  await page.goto(url)
  await expect(page.getByRole('button', { name: 'Українська' }).first()).toHaveText('UA')
  await expect(page.getByRole('button', { name: 'Русский' }).first()).toHaveText('RU')
  await page.getByRole('button', { name: 'Українська' }).first().click()
  await expect(page.locator('#work-title')).toHaveText('Зйомки')
})

test('hero captions stay above the Shoots label and About follows reportage tightly', async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(url)
    const captions = page.locator('.hero .photo figcaption')
    const shoots = page.locator('#work > .label')
    const captionBottom = await captions.evaluateAll((nodes) => Math.max(...nodes.map((node) => node.getBoundingClientRect().bottom)))
    const shootsTop = await shoots.evaluate((node) => node.getBoundingClientRect().top)
    expect(captionBottom).toBeLessThanOrEqual(shootsTop + 1)
    const gap = await page.evaluate(() => {
      const reportage = document.querySelector('.shoot-reportage') ?? document.querySelector('.shoot-card:last-child')
      const about = document.getElementById('about')
      return about!.getBoundingClientRect().top - reportage!.getBoundingClientRect().bottom
    })
    expect(gap).toBeGreaterThanOrEqual(0)
    expect(gap).toBeLessThan(120)
  }
})

test('desktop series covers are accessible links into the viewer', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(url)
  const cover = page.locator('.case-cover').first()
  await expect(cover).toHaveAttribute('href', '#case/portrait')
  await cover.click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('booking uses WhatsApp first and keeps contact hints', async ({ page }) => {
  await page.goto(url)
  await page.getByRole('button', { name: 'Book a shoot' }).first().click()
  const dialog = page.getByRole('dialog')
  const methods = dialog.locator('.method-options button')
  await expect(methods).toHaveText(['WhatsApp', 'Telegram', 'Email', 'Instagram'])
  await expect(methods.first()).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.locator('.phone-input span')).toHaveText('+')
  await expect(dialog.getByRole('textbox', { name: 'WhatsApp *' })).toHaveAccessibleDescription(/Country code/)
  await dialog.getByRole('button', { name: 'Telegram', exact: true }).click()
  await expect(dialog.locator('input[name="contact"]')).toHaveAttribute('placeholder', '@username')
  await expect(page.locator('footer a[href="mailto:hannachauvat@gmail.com"]')).toHaveCount(1)
})

test('shoot cards link to French service pages independently from booking', async ({ page }) => {
  await page.goto(url)
  const cards = page.locator('.shoot-card')
  await expect(cards.nth(0).locator('a.shoot-page-link')).toHaveAttribute('href', '/portrait-individuel')
  await expect(cards.nth(1).locator('a.shoot-page-link')).toHaveAttribute('href', '/photographe-couple-paris')
  await expect(cards.nth(2).locator('a.shoot-page-link')).toHaveAttribute('href', '/photographe-famille')
  await expect(cards.nth(3).locator('a.shoot-page-link')).toHaveAttribute('href', '/reportage-photo-evenementiel')
  await cards.nth(0).locator('a.shoot-page-link').click()
  await expect(page).toHaveURL(/\/portrait-individuel$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Séance photo de portrait individuel')
})

for (const width of [320, 390, 700, 1440]) {
  test(`Shoot booking actions align with Details and service links stay right at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(url)
    for (const language of ['English', 'Français', 'Українська', 'Русский']) {
      await page.getByRole('button', { name: language, exact: true }).click()
      const actions = await page.locator('.shoot-actions').evaluateAll((rows) => rows.map((row) => {
        const cta = row.querySelector('button')!
        const link = row.querySelector('a')!
        const rowBox = row.getBoundingClientRect()
        const ctaBox = cta.getBoundingClientRect()
        const linkBox = link.getBoundingClientRect()
        const details = row.parentElement!.querySelector('h4')!.getBoundingClientRect()
        const firstPrice = row.parentElement!.querySelector('.package strong')!.getBoundingClientRect()
        const packages = row.parentElement!.querySelector('.packages')!.getBoundingClientRect()
        const luminance = (color: string) => {
          const channels = color.match(/\d+/g)!.slice(0, 3).map(Number).map((value) => value / 255)
          return channels.map((value) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
            .reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0)
        }
        const surface = row.closest('.shoot-reportage') ?? row.closest('.portfolio')!
        const surfaceLightness = luminance(getComputedStyle(surface).backgroundColor)
        const linkLightness = luminance(getComputedStyle(link).color)
        return {
          detailsAlignment: ctaBox.left - details.left, priceAlignment: ctaBox.left - firstPrice.left,
          positionBelow: ctaBox.top - packages.bottom, right: rowBox.right - linkBox.right,
          overlap: ctaBox.right > linkBox.left && ctaBox.bottom > linkBox.top,
          contrast: (surfaceLightness + .05) / (linkLightness + .05),
        }
      }))
      expect(actions).toHaveLength(4)
      for (const action of actions) {
        expect(Math.abs(action.detailsAlignment)).toBeLessThan(1)
        expect(Math.abs(action.priceAlignment)).toBeLessThan(1)
        expect(action.positionBelow).toBeGreaterThan(0)
        expect(Math.abs(action.right)).toBeLessThan(1)
        expect(action.overlap).toBe(false)
        expect(action.contrast).toBeGreaterThan(4.5)
      }
    }
  })
}

test('French service pages keep French titles when the UI language is English', async ({ page }) => {
  await page.goto(`${url}/photographe-couple-paris`)
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  await expect(page).toHaveTitle('Photographe de couple à Paris | Hanna Chauvat')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Séance photo de couple à Paris')
  await expect(page.getByRole('link', { name: 'Voir toutes les séances' })).toHaveAttribute('href', '/#work')
})

test('reportage keeps 150€ with event scope by quote on home and the service page', async ({ page }) => {
  await page.goto(url)
  const homeCard = page.locator('.shoot-reportage')
  await expect(homeCard).toContainText('150€')
  await expect(homeCard).toContainText('Scope defined for the event')
  await page.getByRole('button', { name: 'Français', exact: true }).click()
  await expect(homeCard).toContainText('Sur devis selon l’événement')
  await page.goto(`${url}/reportage-photo-evenementiel`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Reportage photo pour vos événements')
  await expect(page.locator('.service-page .package')).toContainText('150€')
  await expect(page.locator('.service-page .package')).toContainText('Offre commerciale')
  await expect(page.locator('.service-page .package')).toContainText('Sur devis selon l’événement')
  await page.goto(`${url}/blog/seance-photo-couple-paris`)
  await expect(page.locator('.blog-article .label')).toHaveText('Guide de préparation')
  await expect(page.getByRole('link', { name: 'Découvrir les formules et demander une séance de couple' })).toHaveAttribute('href', '/photographe-couple-paris')
})

test('service pages stay inside the viewport at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const route of ['/portrait-individuel', '/photographe-couple-paris', '/photographe-famille', '/reportage-photo-evenementiel']) {
    await page.goto(`${url}${route}`)
    const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }))
    expect(sizes.scroll).toBeLessThanOrEqual(sizes.client)
  }
})

test('Shoot cards share one left edge for heading, copy and prices', async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(url)
    const card = page.locator('.shoot-card').first()
    const heading = (await card.locator('h3').boundingBox())!.x
    const copy = (await card.locator(':scope > p').boundingBox())!.x
    const prices = (await card.locator('.package-block').boundingBox())!.x
    expect(Math.abs(heading - copy)).toBeLessThanOrEqual(5)
    expect(Math.abs(prices - copy)).toBeLessThanOrEqual(1)
  }
})
