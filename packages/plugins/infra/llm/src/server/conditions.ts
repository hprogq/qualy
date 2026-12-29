import { Effect, Schema } from 'effect'
import { literal, render, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type * as M from '#messages'
import {
  classesOf,
  retentionOf,
  serviceIn,
  stepsOf,
  type AiData,
  type AiFeature,
  type AiOperation,
} from '../plugin.ts'
import { PROVIDER_RECORDS, type ModelProfile } from '../profiles.ts'
import { db } from './db.ts'
import type { LlmSettings } from './config.ts'
import { routeOf, spareOf, PROVIDER_NAMES } from './disclosure.ts'
const m = messageRefs<typeof M>(import.meta.url)

/** a region as it is called, for a provider nobody has written the record of yet */
const REGIONS: Readonly<Record<string, Text>> = {
  'cn-beijing': text(m.provider_bailian_region),
  'ap-guangzhou': text(m.region_guangzhou),
}
export const regionName = (region: string): Text => REGIONS[region] ?? literal(region)
const id = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9._-]{0,126}$/i))
export const Condition = Schema.TaggedUnion({
  destination: { id, region: id },
  agreement: { id },
  operator: { id },
  purpose: { id },
  // Only what is about an identifiable person says so: a kind of data that
  // becomes personal is asked about again, and no older confirmation moves.
  data: { id, class: Schema.optional(Schema.Literal('personal')) },
  operation: { id, reach: Schema.Literals(['own', 'shared']), undo: Schema.Boolean },
  retention: { id, duration: Schema.String.check(Schema.isPattern(/^P[1-9][0-9]*[DMY]$/)) },
  basis: { id },
})
export type Term = typeof Condition.Type
export const decode = Schema.decodeUnknownSync(Schema.Array(Condition))
/** what makes two terms the same one: everything a reader would be told, and no wording */
const facts = (term: Term): readonly string[] => {
  switch (term._tag) {
    case 'retention':
      return [term.duration]
    case 'destination':
      return [term.region]
    case 'data':
      return term.class ? [term.class] : []
    case 'operation':
      return [term.reach, term.undo ? 'undo' : 'final']
    default:
      return []
  }
}
export const keyOf = (term: Term) => [term._tag, term.id, ...facts(term)].join(':')
export const minus = (a: readonly Term[], b: readonly Term[]) => {
  const keys = new Set(b.map(keyOf))
  return a.map(keyOf).filter((k) => !keys.has(k))
}
export const covers = (accepted: readonly Term[], current: readonly Term[]) =>
  minus(current, accepted).length === 0

/** a kind of data as the terms have it */
export const dataTerm = ({ id, class: kind }: AiData): Term => ({
  _tag: 'data',
  id,
  ...(kind === 'personal' ? { class: kind } : {}),
})
/** and something it may do */
export const operationTerm = ({ id, reach, undo }: AiOperation): Term => ({
  _tag: 'operation',
  id,
  reach,
  undo: undo !== null,
})

export const agreementVersion = '2026-12-23'
// Change this only when obligations or processing rules materially change.
export const agreementRevision = '2026-12-23'
export const derive = (
  settings: LlmSettings,
  catalog: readonly AiFeature[],
  feature: AiFeature,
) => {
  const steps = stepsOf(feature)
  // what a conversation reads travels in the same requests as the rest of it,
  // to the model that answers for the service
  const host = feature.kind === 'conversation' ? serviceIn(catalog) : feature
  if (!host) return
  const asked: ModelProfile[] = []
  // one with steps asks nothing besides them
  if (feature.kind !== 'background' || steps.length === 0) {
    const classes =
      host === feature ? classesOf(feature) : [host, feature].flatMap((x) => classesOf(x))
    const answers = routeOf(settings, host.code, classes)
    if (typeof answers === 'string') return
    asked.push(answers)
    const spare = host === feature ? spareOf(settings, feature.code, classes) : undefined
    if (spare) asked.push(spare)
  }
  for (const step of steps) {
    const classes = classesOf(feature, step)
    const answers = routeOf(settings, feature.code, classes, step)
    if (typeof answers === 'string') {
      if (step.optional) continue
      return
    }
    const spare = spareOf(settings, feature.code, classes, step)
    asked.push(answers, ...(spare ? [spare] : []))
  }
  const profile = asked[0]
  const operator =
    settings.operatorId ??
    (!settings.operator && settings.environment === 'development'
      ? 'development-example'
      : undefined)
  if (
    !profile ||
    !operator ||
    !Schema.is(id)(operator) ||
    (!settings.operator && settings.environment === 'production')
  )
    return
  // the models its own terms name: the service's names the one they share
  const profiles = host === feature ? asked : asked.slice(1)
  const pairs: [Term, Text][] = []
  const destinations = new Set<string>()
  for (const model of profiles) {
    const record = PROVIDER_RECORDS[model.provider]
    const term: Term = { _tag: 'destination', id: model.recipientId, region: model.regionId }
    if (destinations.has(keyOf(term))) continue
    destinations.add(keyOf(term))
    const name = PROVIDER_NAMES[model.provider]
    const region = model.inference ?? record?.accessRegion ?? regionName(model.region)
    pairs.push([
      term,
      record
        ? text(m.feature_destinationOf, { name, company: record.recipient, region })
        : text(m.feature_destination, { name, region }),
    ])
  }
  if (feature.kind === 'service')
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
          : text(m.operator_unnamed),
      ],
    )
  pairs.push([{ _tag: 'purpose', id: feature.purpose.id }, feature.purpose.label])
  for (const item of feature.data) pairs.push([dataTerm(item), item.label])
  if (feature.kind === 'conversation')
    for (const item of feature.operations) pairs.push([operationTerm(item), item.label])
  for (const { id, duration, label } of retentionOf(feature))
    pairs.push([{ _tag: 'retention', id, duration }, label])
  if (feature.kind === 'background' && feature.basis)
    pairs.push([{ _tag: 'basis', id: feature.basis.id }, feature.basis.label])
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
