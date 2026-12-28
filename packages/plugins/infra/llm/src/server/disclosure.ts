import { createHash } from 'node:crypto'
import { text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import {
  permits,
  productionReady,
  type DataClass,
  type ModelProfile,
  type ProviderCode,
} from '../profiles.ts'
import type { AiStep } from '../plugin.ts'
import type { LlmSettings } from './config.ts'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

export type Unrouted = 'unconfigured' | 'not-permitted'

/** why a model may not be sent all of this data here, or null when it may */
const unsuited = (
  settings: LlmSettings,
  profile: ModelProfile,
  classes: readonly DataClass[],
): Unrouted | null => {
  const access = settings.providers.get(profile.provider)
  if (access === undefined || 'refusal' in access) return 'unconfigured'
  if (settings.environment === 'production' && !productionReady(profile)) return 'unconfigured'
  return classes.every((one) => permits(profile, settings.environment, one, settings.madeUp))
    ? null
    : 'not-permitted'
}

/** what configuration calls a step of an ability */
export const stepCode = (code: string, step: string) => `${code}:${step}`

/**
 * The model that answers for a service, an ability or one of its steps here,
 * if one may have all of this data.
 *
 * Named for the step, or for the ability where the step is one more question
 * in words, or the deployment's own for that kind.
 */
export const routeOf = (
  settings: LlmSettings,
  code: string,
  classes: readonly DataClass[],
  step?: AiStep,
): ModelProfile | Unrouted => {
  const kind = step?.kind ?? 'chat'
  const profile =
    (step && settings.featureProfiles.get(stepCode(code, step.id))) ??
    (kind === 'chat'
      ? (settings.featureProfiles.get(code) ?? settings.defaultProfile)
      : settings.kindProfiles[kind])
  return unsuited(settings, profile, classes) ?? profile
}

/**
 * The second model named for it, where one is and may have the data: asked
 * when the first was tried and gave no answer. A step with a model of its own
 * needs what that one can do, so the ability's second is no second to it.
 */
export const spareOf = (
  settings: LlmSettings,
  code: string,
  classes: readonly DataClass[],
  step?: AiStep,
): ModelProfile | undefined => {
  const own = step && stepCode(code, step.id)
  const profile =
    (own && settings.spareProfiles.get(own)) ||
    ((step?.kind ?? 'chat') === 'chat' && !(own && settings.featureProfiles.has(own))
      ? settings.spareProfiles.get(code)
      : undefined)
  return profile && unsuited(settings, profile, classes) === null ? profile : undefined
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

export const bodyDigest = (body: string) => createHash('sha256').update(body).digest('hex')
