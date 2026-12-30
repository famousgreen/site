export const whatsappMaxDigits = 15
export const whatsappPattern = `[1-9][0-9]{6,${whatsappMaxDigits - 1}}`
const whatsappDigits = new RegExp(`^${whatsappPattern}$`)

export function normalizeWhatsApp(contact: string): string | null {
  // Keep accepting international numbers with a leading +, a 00 dialling
  // prefix or no prefix, and ordinary separators from legacy clients.
  const formatted = contact.trim()
  if (!/^(?:\+|00)?[0-9\s().-]+$/.test(formatted)) return null
  const digits = formatted.replace(/^(?:\+|00)|[\s().-]/g, '')
  return whatsappDigits.test(digits) ? digits : null
}

const parisDate = new Intl.DateTimeFormat('en', {
  timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
})

export function bookingToday(now = new Date()): string {
  const parts = parisDate.formatToParts(now)
  return ['year', 'month', 'day'].map((type) => parts.find((part) => part.type === type)?.value).join('-')
}

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function parseDateEntry(value: string): string | null {
  // The numeric keyboard can enter eight digits without typing punctuation.
  const match = /^(?<day>\d{2})(?<separator>[/.]?)(?<month>\d{2})\k<separator>(?<year>\d{4})$/.exec(value.trim())
  if (!match?.groups) return null
  const { day, month, year } = match.groups
  const iso = `${year}-${month}-${day}`
  return isCalendarDate(iso) ? iso : null
}

export function formatDateEntry(iso: string, separator: '/' | '.'): string {
  return iso.split('-').reverse().join(separator)
}
