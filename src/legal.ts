import { CONTACT_EMAIL } from './site'

export type OptionalLegalField =
  | { status: 'confirmed'; value: string }
  | { status: 'pending'; internalKey: 'publisherAddress' | 'professionalEmail' | 'professionalPhone' | 'hostIdentity' | 'privacyEmail' }

export type LegalCompanyData = {
  legalName: string
  status: string
  siren: string
  siret: string
  ape: string
  registry: string
  rcs: string
  publicationDirector: string
  address: OptionalLegalField
  email: OptionalLegalField
  phone: OptionalLegalField
  host: OptionalLegalField
  privacyEmail: OptionalLegalField
}

/**
 * Single replacement point for facts awaiting confirmation.
 * Pending values are intentionally never rendered as raw placeholders.
 */
export const legalCompany: LegalCompanyData = {
  legalName: 'Hanna KURAKOVA',
  status: 'Entrepreneur individuel (EI), micro-entreprise',
  siren: '928 126 069',
  siret: '928 126 069 00014',
  ape: '74.20Z, activités photographiques',
  registry: 'Registre national des entreprises (RNE)',
  rcs: 'Non inscrite au RCS',
  publicationDirector: 'Hanna KURAKOVA',
  address: { status: 'pending', internalKey: 'publisherAddress' },
  email: { status: 'pending', internalKey: 'professionalEmail' },
  phone: { status: 'pending', internalKey: 'professionalPhone' },
  host: { status: 'pending', internalKey: 'hostIdentity' },
  privacyEmail: { status: 'confirmed', value: CONTACT_EMAIL },
}
