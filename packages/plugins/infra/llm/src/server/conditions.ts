import { Effect, Schema } from 'effect'
import { render, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type * as M from '#messages'
import type { AiFeature } from '../plugin.ts'
import { PROVIDER_RECORDS, productionReady, permits } from '../profiles.ts'
import { db } from './db.ts'
import type { LlmSettings } from './config.ts'
import { routeOf, PROVIDER_NAMES } from './disclosure.ts'
const m = messageRefs<typeof M>(import.meta.url)
const id = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9._-]{0,126}$/i))
export const Condition = Schema.TaggedUnion({
  // Kept solely for decoding confirmations predating paired destinations.
  recipient: { id },
  region: { id },
  destination: { id, region: id },
  agreement: { id },
  operator: { id },
  purpose: { id },
  data: { id },
  retention: { id, duration: Schema.String.check(Schema.isPattern(/^P[1-9][0-9]*[DMY]$/)) },
})
export type Term = typeof Condition.Type
export const decode = Schema.decodeUnknownSync(Schema.Array(Condition))
export const keyOf = (term: Term) =>
  term._tag +
  ':' +
  term.id +
  (term._tag === 'retention'
    ? ':' + term.duration
    : term._tag === 'destination'
      ? ':' + term.region
      : '')
export const minus = (a: readonly Term[], b: readonly Term[]) => {
  const keys = new Set(b.map(keyOf))
  return a.map(keyOf).filter((k) => !keys.has(k))
}
export const covers = (accepted: readonly Term[], current: readonly Term[]) =>
  minus(current, accepted).length === 0

export const agreementVersion = '2026-12-22'
// Change this only when obligations or processing rules materially change.
export const agreementRevision = '2026-12-22'
export const derive = (settings: LlmSettings, feature: AiFeature) => {
  const profile = routeOf(settings, feature.service ?? feature.code, 'tenant_content')
  const operator =
    settings.operatorId ??
    (!settings.operator && settings.environment === 'development'
      ? 'development-example'
      : undefined)
  if (
    typeof profile === 'string' ||
    profile.kind !== 'chat' ||
    !operator ||
    !Schema.is(id)(operator) ||
    (!settings.operator && settings.environment === 'production')
  )
    return
  const profiles = feature.service ? (feature.models ?? []) : [profile]
  const pairs: [Term, Text][] = []
  const destinations = new Set<string>()
  for (const model of profiles) {
    const access = settings.providers.get(model.provider)
    if (
      !access ||
      'refusal' in access ||
      !permits(model, settings.environment, 'tenant_content') ||
      (settings.environment === 'production' && !productionReady(model))
    )
      return
    const record = PROVIDER_RECORDS[model.provider]
    const term: Term = { _tag: 'destination', id: model.recipientId, region: model.regionId }
    if (destinations.has(keyOf(term))) continue
    destinations.add(keyOf(term))
    pairs.push([
      term,
      text(m.feature_destination, {
        recipient:
          record?.recipient ?? text(m.feature_unverified, { name: PROVIDER_NAMES[model.provider] }),
        region:
          model.inference ??
          text(m.feature_region, { region: record?.accessRegion ?? model.region }),
      }),
    ])
  }
  if (!feature.service)
    pairs.push(
      [
        { _tag: 'agreement', id: agreementRevision },
        text(m.feature_agreement, { version: agreementVersion }),
      ],
      [
        { _tag: 'operator', id: operator },
        settings.operator
          ? text(m.notice_operatorValue, {
              name: settings.operator.name,
              contact: settings.operator.contact,
              role: text(
                settings.operator.role === 'same'
                  ? m.notice_operatorSame
                  : m.notice_operatorEntrusted,
              ),
            })
          : text(m.operator_sample),
      ],
    )
  pairs.push([{ _tag: 'purpose', id: feature.purpose.id }, feature.purpose.label])
  for (const item of feature.data) pairs.push([{ _tag: 'data', id: item.id }, item.label])
  for (const item of feature.retention)
    pairs.push([{ _tag: 'retention', id: item.id, duration: item.duration }, item.label])
  const terms = decode(pairs.map(([term]) => term))
  const explain = (locale: SupportedLocale) =>
    pairs.map(([term, label]) => ({ key: keyOf(term), label: render(label, { locale }) }))
  return { feature, profile, profiles, terms, explain }
}
export type Ready = NonNullable<ReturnType<typeof derive>>
export const load = (tenantId: string, feature: string, lock = false) =>
  db.query((k) => {
    const query = k
      .selectFrom('LlmFeature')
      .where('tenantId', '=', tenantId)
      .where('feature', '=', feature)
      .selectAll()
    return (lock ? query.forShare() : query).executeTakeFirst()
  })
export type Row = Effect.Success<ReturnType<typeof load>>
export const snapshot = (
  feature: AiFeature,
  current: Ready | undefined,
  row: Row,
  locale: SupportedLocale,
) => {
  const now = current?.terms ?? []
  const accepted = decode(row?.conditions ?? [])
  const state: 'off' | 'on' | 'paused' = !row?.enabled
    ? 'off'
    : current && covers(accepted, now)
      ? 'on'
      : 'paused'
  return {
    code: feature.code,
    name: render(feature.name, { locale }),
    state,
    available: !!current,
    conditions: current?.explain(locale) ?? [],
    added: minus(now, accepted),
    removed: minus(accepted, now),
  }
}
