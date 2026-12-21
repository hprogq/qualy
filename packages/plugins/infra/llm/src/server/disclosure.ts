import { createHash } from 'node:crypto'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { literal, render, text, type Text } from '@qualy/text'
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
  type ProviderRecord,
} from '../profiles.ts'
import type { LlmSettings, Operator } from './config.ts'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// What this deployment would tell a tenant before it turns models on, and
// the notice that says it.
//
// Everything a tenant confirms comes from here: the features the assembly
// declared and can serve, the providers and models they reach, what the
// provider records say about them, who runs the deployment. The material
// part of it is folded into one digest; the switch remembers the digest it
// was confirmed under, and the gateway sends only while this deployment
// still discloses the same.

/** the version of the notice text; a new wording is a new version */
export const TERMS_VERSION = '2026-12'

/** how long a draft nobody adopted is kept after its task ends */
export const DRAFT_RETENTION_DAYS = 30

/** the model a purpose is answered by here, if any may be used */
export const routeOf = (
  settings: LlmSettings,
  purpose: string,
  dataClass: DataClass,
): ModelProfile | 'unconfigured' | 'not-permitted' => {
  const profile = settings.purposeProfiles.get(purpose) ?? settings.defaultProfile
  const access = settings.providers.get(profile.provider)
  if (access === undefined || 'refusal' in access) return 'unconfigured'
  if (settings.environment === 'production' && !productionReady(profile)) return 'unconfigured'
  if (!permits(profile, settings.environment, dataClass)) return 'not-permitted'
  return profile
}

export type Blocker = 'no-features' | 'unconfigured' | 'operator-missing'

export interface Recipient {
  readonly provider: ProviderCode
  readonly record: ProviderRecord | null
  readonly profiles: readonly ModelProfile[]
}

export interface Disclosure {
  readonly environment: LlmSettings['environment']
  readonly operator: Operator | undefined
  /** the declared purposes this deployment can serve, each with its model */
  readonly features: readonly {
    readonly purpose: RegisteredPurpose
    readonly profile: ModelProfile
  }[]
  readonly recipients: readonly Recipient[]
  /**
   * Whether any fact in the notice is an example rather than a fact: an
   * operator the deployment did not name, a provider record that is missing
   * or leaves something open, a model whose inference scope nobody confirmed.
   * Only a development server gets this far with one.
   */
  readonly sample: boolean
  /** why a tenant cannot turn models on here; empty when it can */
  readonly blockers: readonly Blocker[]
  readonly scopeDigest: string
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

export const discloseFor = (
  settings: LlmSettings,
  catalog: readonly RegisteredPurpose[],
): Disclosure => {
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
  const sample =
    settings.operator === undefined ||
    recipients.some(
      (recipient) =>
        recipient.record === null ||
        recipient.record.open.length > 0 ||
        recipient.profiles.some((profile) => profile.inference === null),
    )
  const blockers: Blocker[] = []
  if (features.length === 0) blockers.push(catalog.length === 0 ? 'no-features' : 'unconfigured')
  // a production server never discloses an example, whatever else is true
  if (settings.environment === 'production' && settings.operator === undefined) {
    blockers.push('operator-missing')
  }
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
  return {
    environment: settings.environment,
    operator: settings.operator,
    features,
    recipients,
    sample,
    blockers,
    scopeDigest,
  }
}

/** what the person turning models on writes into the notice */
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

/** the notice, every line already in the reader's language */
export interface RenderedNotice {
  readonly title: string
  readonly version: string
  readonly intro: string
  readonly sampleNote: string | null
  readonly facts: readonly { readonly label: string; readonly lines: readonly string[] }[]
  readonly sections: readonly { readonly heading: string; readonly paragraphs: readonly string[] }[]
  readonly declaration: string
}

export const PROVIDER_NAMES: Record<ProviderCode, Text> = {
  bailian: text(m.provider_name_bailian),
  tokenhub: text(m.provider_name_tokenhub),
  openai: text(m.provider_name_openai),
}

/**
 * The notice for this disclosure and these details, and the facts it was
 * rendered from, in one locale.
 */
export const renderNotice = (
  disclosure: Disclosure,
  details: TenantDetails,
  locale: SupportedLocale,
  featureRetention?: readonly string[],
): { readonly notice: RenderedNotice; readonly facts: Record<string, unknown> } => {
  const say = (said: Text) => render(said, { locale })
  const unverified = text(m.notice_unverified)
  /** a fact the deployment could not vouch for, marked as such */
  const fact = (said: Text | null): Text => said ?? unverified
  const operator: Operator = disclosure.operator ?? {
    name: say(text(m.operator_sample)),
    contact: say(text(m.operator_sampleContact)),
    role: 'entrusted',
  }
  const operatorName =
    disclosure.operator === undefined
      ? say(text(m.notice_sample, { value: operator.name }))
      : operator.name
  const recipients = disclosure.recipients.map((recipient) => {
    const record = recipient.record
    const name = say(PROVIDER_NAMES[recipient.provider])
    const settled = record !== null && record.open.length === 0
    const mark = (said: Text | undefined): string =>
      said === undefined
        ? say(fact(null))
        : settled
          ? say(said)
          : say(text(m.notice_sample, { value: said }))
    const inference = recipient.profiles.map((profile) =>
      say(profile.inference === null ? fact(null) : profile.inference),
    )
    return {
      provider: recipient.provider,
      recordVersion: record?.version ?? null,
      name,
      recipient: mark(record?.recipient),
      service: mark(record?.service),
      models: recipient.profiles.map((profile) => profile.model),
      access: mark(record?.accessRegion),
      storage: mark(record?.storageRegion),
      inference: [...new Set(inference)].join(say(text(m.notice_listSeparator))),
      training: mark(record?.training),
      retention: mark(record?.retention),
      cache: mark(record?.cache),
      deletion: mark(record?.deletion),
    }
  })
  const features = disclosure.features.map(({ purpose }) => ({
    code: purpose.code,
    dataClass: purpose.dataClass,
    label: say(purpose.label),
    description: say(purpose.description),
  }))
  const notice: RenderedNotice = {
    title: say(text(m.notice_title)),
    version: say(text(m.notice_version, { version: TERMS_VERSION })),
    intro: say(text(m.notice_intro)),
    sampleNote: disclosure.sample ? say(text(m.notice_sampleNote)) : null,
    facts: [
      { label: say(text(m.notice_factInstitution)), lines: [details.legalName] },
      {
        label: say(text(m.notice_factDepartment)),
        lines: [
          say(
            text(m.notice_departmentValue, {
              department: details.department,
              contact: details.contact,
            }),
          ),
        ],
      },
      {
        label: say(text(m.notice_factOperator)),
        lines: [
          say(
            text(m.notice_operatorValue, {
              name: operatorName,
              role: text(
                operator.role === 'same' ? m.notice_operatorSame : m.notice_operatorEntrusted,
              ),
              contact:
                disclosure.operator === undefined
                  ? text(m.notice_sample, { value: operator.contact })
                  : operator.contact,
            }),
          ),
        ],
      },
      {
        label: say(text(m.notice_factFeatures)),
        lines: features.map((feature) => feature.label),
      },
      {
        label: say(text(m.notice_factRecipient)),
        lines: recipients.map((recipient) =>
          say(
            text(m.notice_recipientValue, {
              name: recipient.name,
              recipient: recipient.recipient,
              service: recipient.service,
              models: recipient.models.join(', '),
            }),
          ),
        ),
      },
      {
        label: say(text(m.notice_factLocation)),
        lines: recipients.map((recipient) =>
          say(
            text(m.notice_locationValue, {
              name: recipient.name,
              access: recipient.access,
              storage: recipient.storage,
              inference: recipient.inference,
            }),
          ),
        ),
      },
      {
        label: say(text(m.notice_factRules)),
        lines: recipients.map((recipient) =>
          say(
            text(m.notice_rulesValue, {
              name: recipient.name,
              training: recipient.training,
              retention: recipient.retention,
              cache: recipient.cache,
              deletion: recipient.deletion,
            }),
          ),
        ),
      },
    ],
    sections: [
      {
        heading: say(text(m.notice_sendHeading)),
        paragraphs: [
          say(text(m.notice_sendBody)),
          ...features.map((feature) =>
            say(
              text(m.notice_featureItem, {
                label: literal(feature.label),
                description: literal(feature.description),
              }),
            ),
          ),
          say(text(m.notice_sendLimits)),
          say(text(m.notice_sendScope)),
        ],
      },
      {
        heading: say(text(m.notice_draftHeading)),
        paragraphs: [say(text(m.notice_draftBody)), say(text(m.notice_draftDecision))],
      },
      {
        heading: say(text(m.notice_retentionHeading)),
        paragraphs: [
          ...(featureRetention ?? [say(text(m.notice_retentionDrafts))]),
          say(text(m.notice_retentionCalls)),
          say(text(m.notice_retentionAdmin)),
          say(text(m.notice_retentionProvider)),
        ],
      },
      {
        heading: say(text(m.notice_stopHeading)),
        paragraphs: [say(text(featureRetention ? m.feature_stop : m.notice_stopBody))],
      },
      {
        heading: say(text(m.notice_contactHeading)),
        paragraphs: [say(text(m.notice_contactBody))],
      },
    ],
    declaration: say(text(m.notice_declaration)),
  }
  const facts = {
    environment: disclosure.environment,
    sample: disclosure.sample,
    institution: { legalName: details.legalName },
    department: details.department,
    contact: details.contact,
    operator: {
      name: operator.name,
      contact: operator.contact,
      role: operator.role,
      sample: disclosure.operator === undefined,
    },
    recipients,
    features,
    retention: {
      ...(featureRetention ? { featureRetention } : { draftDays: DRAFT_RETENTION_DAYS }),
      ledgerYears: 3,
      adminMinimumYears: 3,
    },
  }
  return { notice, facts }
}

/** the notice as one text, the way it is kept and digested */
export const noticeBody = (notice: RenderedNotice): string =>
  [
    notice.title,
    notice.version,
    '',
    notice.intro,
    ...(notice.sampleNote === null ? [] : ['', notice.sampleNote]),
    '',
    ...notice.facts.flatMap((one) => [`${one.label}:`, ...one.lines.map((line) => `  ${line}`)]),
    ...notice.sections.flatMap((section) => ['', section.heading, ...section.paragraphs]),
    '',
    notice.declaration,
    '',
  ].join('\n')

export const bodyDigest = (body: string) => sha256(body)
