import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const url = 'http://127.0.0.1:4173'

async function openBooking(page: Page, lang: 'en' | 'fr' | 'uk' | 'ru' = 'en') {
  await page.addInitScript((value) => localStorage.setItem('hc-lang', value), lang)
  await page.clock.setFixedTime(new Date('2027-06-01T22:30:00Z'))
  await page.goto(url)
  const cta = page.locator('.hero-intro .primary-cta')
  await cta.click()
  return page.getByRole('dialog')
}

async function interceptBooking(page: Page) {
  const requests: unknown[] = []
  await page.route('**/api/booking', async (route) => {
    requests.push(route.request().postDataJSON())
    await route.fulfill({ status: 201, json: { ok: true } })
  })
  return requests
}

test('desktop keyboard: in-bounds focus, permanent plus, date validation and ISO submit', async ({ page }) => {
  const requests = await interceptBooking(page)
  const dialog = await openBooking(page)
  const name = dialog.getByRole('textbox', { name: 'Your name *' })
  const contact = dialog.getByRole('textbox', { name: 'WhatsApp *' })
  const date = dialog.getByRole('textbox', { name: 'Preferred date *' })
  const native = dialog.getByLabel('Choose a date from the calendar')
  const submit = dialog.getByRole('button', { name: 'Send request' })

  await expect(name).toBeFocused()
  await expect(name).toHaveCSS('outline-style', 'none')
  await expect(name).toHaveCSS('border-top-color', 'rgb(122, 46, 40)')
  for (const field of [name, contact, date]) {
    await field.click()
    await expect(field).toBeFocused()
    await expect(field).toHaveCSS('outline-style', 'none')
    await expect(field).toHaveCSS('box-shadow', 'none')
    await expect(field).toHaveCSS('border-top-color', 'rgb(122, 46, 40)')
    await expect(field).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  }
  await expect(contact).toHaveAttribute('placeholder', '33 6 00 00 00 00')
  expect(await contact.evaluate((input) => {
    const placeholder = getComputedStyle(input, '::placeholder')
    return { color: placeholder.color, opacity: placeholder.opacity }
  })).toEqual({ color: 'rgb(107, 103, 96)', opacity: '1' })
  expect(await submit.evaluate((element) => getComputedStyle(element).borderRadius)).toBe(
    await page.locator('.hero-intro .primary-cta').evaluate((element) => getComputedStyle(element).borderRadius),
  )

  await name.pressSequentially('Anna Test')
  await contact.pressSequentially('+44x7700-900123')
  await expect(contact).toHaveValue('447700900123')
  await contact.press('ControlOrMeta+a')
  await contact.press('Backspace')
  await expect(contact).toHaveValue('')
  await expect(dialog.locator('.phone-input span')).toBeVisible()
  await contact.fill('0044 (7700) 900-123')
  await expect(contact).toHaveValue('447700900123')
  await contact.fill('123456789012345')
  await contact.press('6')
  await expect(contact).toHaveValue('123456789012345')
  await contact.fill('+81 90 1234 5678')
  await expect(contact).toHaveValue('819012345678')
  await contact.press('Tab')
  await expect(date).toBeFocused()
  await expect(date).toHaveCSS('outline-style', 'none')
  await expect(date).toHaveCSS('border-top-color', 'rgb(122, 46, 40)')
  await expect(native).toHaveAttribute('min', '2027-06-02')
  await date.press('Tab')
  await expect(native).toBeFocused()
  await expect(dialog.locator('.date-picker')).toHaveCSS('outline-style', 'none')
  await expect(dialog.locator('.date-picker')).toHaveCSS('border-top-color', 'rgb(122, 46, 40)')

  await dialog.locator('input[name="consent"]').check()
  for (const invalid of ['31/02/2028', '01/06/2027']) {
    await date.fill(invalid)
    await submit.click()
    await expect(date).toBeFocused()
    await expect(date).toHaveAttribute('aria-invalid', 'true')
    await expect(date).toHaveAccessibleDescription(/Enter a valid date, today or later/)
    expect(requests).toHaveLength(0)
  }
  await date.clear()
  await date.pressSequentially('29022028')
  await date.press('Tab')
  await expect(date).toHaveValue('29/02/2028')
  await expect(native).toHaveValue('2028-02-29')
  await expect(date).not.toHaveAttribute('aria-invalid', 'true')
  await submit.click()
  await expect(dialog.getByRole('button', { name: 'Back to the site' })).toBeFocused()
  expect(requests).toEqual([expect.objectContaining({ contact: '+819012345678', contactMethod: 'whatsapp', date: '2028-02-29' })])
})

test.describe('mobile touch and numeric entry', () => {
  test.use({ viewport: { width: 390, height: 640 }, hasTouch: true, isMobile: true })

  test('manual numeric entry and the native calendar stay in sync', async ({ page }) => {
    const requests = await interceptBooking(page)
    // Keep host picker UI from blocking emulated touch input. The native
    // input's value and change events still use the real browser control.
    await page.addInitScript(() => {
      HTMLInputElement.prototype.showPicker = function () {
        this.setAttribute('data-picker-opened', '')
      }
    })
    const dialog = await openBooking(page, 'uk')
    const phone = dialog.getByRole('textbox', { name: 'WhatsApp *' })
    const date = dialog.getByRole('textbox', { name: 'Бажана дата *' })
    const native = dialog.getByLabel('Вибрати дату в календарі')
    await expect(date).toHaveAttribute('inputmode', 'numeric')
    await expect(phone).toHaveAttribute('inputmode', 'numeric')
    await expect(date).toHaveAccessibleDescription(/ДД\.ММ\.РРРР/)
    await dialog.locator('input[name="name"]').fill('Anna Test')
    await phone.tap()
    await phone.pressSequentially('12025550123')
    await date.tap()
    await date.pressSequentially('02062027')
    await expect(native).toHaveValue('2027-06-02')
    await native.tap()
    await expect(native).toHaveAttribute('data-picker-opened', '')
    await expect(date).toHaveValue('02.06.2027')
    await native.fill('2027-06-05')
    await expect(date).toHaveValue('05.06.2027')
    await dialog.locator('input[name="consent"]').check()
    await dialog.getByRole('button', { name: 'Надіслати заявку' }).tap()
    await expect(dialog.getByRole('button', { name: 'Повернутися на сайт' })).toBeFocused()
    expect(requests).toEqual([expect.objectContaining({ contact: '+12025550123', date: '2027-06-05' })])
  })
})
