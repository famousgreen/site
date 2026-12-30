import type { ShootType } from './i18n'
import content from './site-content.json'

export const DEFAULT_SITE_ORIGIN = content.defaultOrigin
export const CONTACT_EMAIL = content.contactEmail
export const siteContent = content

export type ServicePage = (typeof content.services)[number]

const envOrigin = () => {
  const meta = import.meta as ImportMeta & { env?: Record<string, string | undefined> }
  return meta.env?.VITE_SITE_ORIGIN || meta.env?.SITE_ORIGIN || ''
}

const nodeOrigin = () => {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
  return env?.SITE_ORIGIN || env?.VITE_SITE_ORIGIN || ''
}

export const siteOrigin = (nodeOrigin() || envOrigin() || DEFAULT_SITE_ORIGIN).replace(/\/$/, '')

export const services = content.services
export const serviceByPath = Object.fromEntries(services.map((page) => [page.path, page])) as Record<string, ServicePage>
export const servicePathByShoot = Object.fromEntries(services.map((page) => [page.id, page.path])) as Record<ShootType, string>

export const isFrenchContentPath = (pathname: string) => {
  const path = pathname.replace(/\/+$/, '') || '/'
  return path !== '/'
}

export const mailtoHref = `mailto:${CONTACT_EMAIL}`
