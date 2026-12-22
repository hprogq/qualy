import { createHash } from 'node:crypto'
import { text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import type { RegisteredPurpose } from '../plugin.ts'
import {
  PROVIDER_RECORDS,
  permits,
  productionReady,
  type DataClass,
  type ModelProfile,
  type ProviderCode,
} from '../profiles.ts'
import type { LlmSettings } from './config.ts'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// Frozen inputs to the legacy switch digest.
export const TERMS_VERSION = '2026-12'

/** how long a draft nobody adopted is kept after its task ends */
export const DRAFT_RETENTION_DAYS = 30

/** the model that answers for a purpose here, if one may have all of this data */
export const routeOf = (
  settings: LlmSettings,
  purpose: string,
  ...classes: readonly DataClass[]
): ModelProfile | 'unconfigured' | 'not-permitted' => {
  const profile = settings.purposeProfiles.get(purpose) ?? settings.defaultProfile
  const access = settings.providers.get(profile.provider)
  if (access === undefined || 'refusal' in access) return 'unconfigured'
  if (settings.environment === 'production' && !productionReady(profile)) return 'unconfigured'
  if (!classes.every((one) => permits(profile, settings.environment, one))) return 'not-permitted'
  return profile
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

export const discloseFor = (settings: LlmSettings, catalog: readonly RegisteredPurpose[]) => {
  const features: { purpose: RegisteredPurpose; profile: ModelProfile }[] = []
  for (const purpose of catalog) {
    const routed = routeOf(settings, purpose.code, purpose.dataClass)
    if (typeof routed !== 'string') features.push({ purpose, profile: routed })
  }
  const byProvider = new Map<ProviderCode, ModelProfile[]>()
  for (const { profile } of features) {
    const known = byProvider.get(profile.provider) ?? []
    if (!known.includes(profile)) known.push(profile)
    byProvider.set(profile.provider, known)
  }
  const recipients = [...byProvider].map(([provider, profiles]) => ({
    provider,
    record: PROVIDER_RECORDS[provider],
    profiles,
  }))
  const scopeDigest = sha256(
    JSON.stringify({
      terms: TERMS_VERSION,
      environment: settings.environment,
      operator:
        settings.operator === undefined
          ? null
          : { name: settings.operator.name, role: settings.operator.role },
      features: features.map(({ purpose, profile }) => ({
        code: purpose.code,
        dataClass: purpose.dataClass,
        profile: profile.code,
      })),
      recipients: recipients.map((recipient) => ({
        provider: recipient.provider,
        record: recipient.record?.version ?? null,
        profiles: recipient.profiles.map((profile) => ({
          code: profile.code,
          inference: profile.inference !== null,
          production: profile.production?.approvedAt ?? null,
        })),
      })),
      retention: { draftDays: DRAFT_RETENTION_DAYS, ledgerYears: 3, adminYears: 3 },
    }),
  )
  return { scopeDigest }
}

export interface TenantDetails {
  readonly legalName: string
  readonly department: string
  readonly contact: string
}

export type DetailsField = 'legalName' | 'department' | 'contact'

/** names a default install or a demo gives a tenant; never a registered name */
const PLACEHOLDER_NAMES = new Set([
  'qualy',
  'default',
  'demo',
  'test',
  'example',
  '示例',
  '演示',
  '测试',
  '默认',
])
const BRACKETS = /[[\]【】]/u

/** the details trimmed, or the first field that will not do */
export const checkDetails = (
  input: TenantDetails,
):
  | { readonly ok: true; readonly value: TenantDetails }
  | { readonly ok: false; readonly field: DetailsField } => {
  const value = {
    legalName: input.legalName.trim(),
    department: input.department.trim(),
    contact: input.contact.trim(),
  }
  if (
    value.legalName.length < 2 ||
    value.legalName.length > 120 ||
    BRACKETS.test(value.legalName) ||
    PLACEHOLDER_NAMES.has(value.legalName.toLowerCase())
  ) {
    return { ok: false, field: 'legalName' }
  }
  if (
    value.department.length < 1 ||
    value.department.length > 60 ||
    BRACKETS.test(value.department)
  ) {
    return { ok: false, field: 'department' }
  }
  if (value.contact.length < 3 || value.contact.length > 120 || BRACKETS.test(value.contact)) {
    return { ok: false, field: 'contact' }
  }
  return { ok: true, value }
}

export const PROVIDER_NAMES: Record<ProviderCode, Text> = {
  bailian: text(m.provider_name_bailian),
  tokenhub: text(m.provider_name_tokenhub),
  openai: text(m.provider_name_openai),
}

export const bodyDigest = (body: string) => sha256(body)
