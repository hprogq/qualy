import { Effect, Schema } from 'effect'
import { effectiveDay, literal, render, text, type Text } from '@qualy/text'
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
  type AiStep,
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
/** and whoever answers for it, where they do */
const destinationTerm = ({ recipientId, regionId }: ModelProfile): Term => ({
  _tag: 'destination',
  id: recipientId,
  region: regionId,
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
const restsOn = (settings: LlmSettings, catalog: readonly AiFeature[], feature: AiFeature) => {
  const steps = stepsOf(feature)
  // what a conversation reads travels in the same requests as the rest of it,
  // to the model that answers for the service
  const host = feature.kind === 'conversation' ? serviceIn(catalog) : feature
  if (!host) return
  const asked: ModelProfile[] = []
  const sent = (models: readonly ModelProfile[], step?: AiStep): readonly Term[] => [
    ...models.map(destinationTerm),
    ...feature.data
      .filter(({ id }) => step?.data === undefined || step.data.includes(id))
      .map(dataTerm),
  ]
  /** what each step is sent, and to whom */
  const own = new Map<string, readonly Term[]>()
  /** and as much of that as the ability cannot do without */
  const base: Term[] = []
  // one with steps asks nothing besides them
  if (feature.kind !== 'background' || steps.length === 0) {
    const classes =
      host === feature ? classesOf(feature) : [host, feature].flatMap((x) => classesOf(x))
    const answers = routeOf(settings, host.code, classes)
    if (typeof answers === 'string') return
    asked.push(answers)
    const spare = host === feature ? spareOf(settings, feature.code, classes) : undefined
    if (spare) asked.push(spare)
    base.push(...sent(asked))
  }
  for (const step of steps) {
    const classes = classesOf(feature, step)
    const answers = routeOf(settings, feature.code, classes, step)
    if (typeof answers === 'string') {
      if (step.optional) continue
      return
    }
    const spare = spareOf(settings, feature.code, classes, step)
    const models = [answers, ...(spare ? [spare] : [])]
    asked.push(...models)
    const terms = sent(models, step)
    own.set(step.id, terms)
    if (!step.optional) base.push(...terms)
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
    const term = destinationTerm(model)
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

  // What only a step it can do without rests on may wait for somebody's word
  // while the rest goes on under the word there is.
  const apart = new Set(minus([...own.values()].flat(), base))
  /** what has to be confirmed for one step of it to run, or for it to run at all */
  const needs = (step?: string): readonly Term[] => [
    ...terms.filter((term) => !apart.has(keyOf(term))),
    ...((step !== undefined && own.get(step)) || []),
  ]
  return { feature, profile, profiles, terms, needs, explain }
}
type InForce = NonNullable<ReturnType<typeof restsOn>>

/**
 * What an ability rests on now, and what is to take the place of some of it
 * from a moment on, where that was said beforehand. Whether anything may be
 * sent goes by the first alone; what there is to confirm and to agree to is
 * both of them, so that nobody has to be asked on the day itself.
 */
export interface Ready extends InForce {
  readonly next: {
    readonly from: Date
    readonly after: InForce
    /** what comes with it */
    readonly added: readonly Term[]
    /** its own terms are others then; the model it shares with the service may be in any case */
    readonly differs: boolean
  } | null
}
export const derive = (
  settings: LlmSettings,
  catalog: readonly AiFeature[],
  feature: AiFeature,
): Ready | undefined => {
  const now = restsOn(settings, catalog, feature)
  if (now === undefined) return
  const { next } = settings
  const after = next && restsOn({ ...settings, ...next.models }, catalog, feature)
  if (!next || !after) return { ...now, next: null }
  const coming = new Set(minus(after.terms, now.terms))
  const added = after.terms.filter((term) => coming.has(keyOf(term)))
  const differs = added.length > 0 || !covers(after.terms, now.terms)
  return { ...now, next: { from: next.from, after, added, differs } }
}

/** everything there is to confirm of it: what it rests on now, and what it is to rest on */
export const whole = ({ terms, next }: Pick<Ready, 'terms' | 'next'>): readonly Term[] =>
  next === null ? terms : [...terms, ...next.added]

/** all of that in words */
export const explainWhole = ({ explain, next }: Ready, locale: SupportedLocale) => {
  const coming = new Set(next?.added.map(keyOf))
  return [
    ...explain(locale),
    ...(next?.after.explain(locale).filter(({ key }) => coming.has(key)) ?? []),
  ]
}

/** as it is now and nothing besides, or as it is to be from the moment on that was named */
export const asOf = (ready: Ready, from: Date | null): Ready => ({
  ...(from === null ? ready : (ready.next?.after ?? ready)),
  next: null,
})

/** something to agree to, and the day it takes effect where that is still to come */
export interface Offer {
  readonly of: Ready
  readonly from: Date | null
}
/**
 * What somebody is asked to agree to, by what they agreed to before. Whoever
 * agreed to all that is in force reads the one that takes its place; anybody
 * else reads everything at once, and is not asked again on the day.
 */
export const offered = (ready: Ready, agreed: readonly string[]): Offer => {
  const { next, terms } = ready
  const had = new Set(agreed)
  return next?.differs && terms.every((term) => had.has(keyOf(term)))
    ? { of: asOf(ready, next.from), from: next.from }
    : { of: ready, from: null }
}

/** what a tenant last confirmed, as its row has it */
type Accepted = { readonly conditions: unknown } | undefined
const acceptedIn = (row: Accepted): readonly Term[] => decode(row?.conditions ?? [])
/**
 * Whether what a tenant confirmed is enough for an ability to run, or
 * for one step of it to. What came to it since, and only a step it can do
 * without rests on, holds up that step and nothing else.
 */
export const holds = (row: Accepted, { needs }: Pick<Ready, 'needs'>, step?: string): boolean =>
  covers(acceptedIn(row), needs(step))
/** what a tenant confirmed of some terms */
export const confirmed = (row: Accepted, terms: readonly Term[]): readonly Term[] => {
  const accepted = new Set(acceptedIn(row).map(keyOf))
  return terms.filter((term) => accepted.has(keyOf(term)))
}
/**
 * Whether the service lets one of its abilities run. One in a conversation
 * goes by all of its terms. One that works by itself has its own model and
 * its own data, and rests on the agreement and on who runs the deployment.
 */
export const serves = (row: Accepted, service: Ready, kind: AiFeature['kind']): boolean =>
  covers(
    acceptedIn(row),
    kind === 'background'
      ? service.terms.filter(({ _tag }) => _tag === 'agreement' || _tag === 'operator')
      : service.terms,
  )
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
/** the same of many at once, by their codes, for whoever only looks */
export const loadAll = (tenantId: string, features: readonly string[]) =>
  Effect.map(
    db.query((k) =>
      k
        .selectFrom('LlmFeature')
        .where('tenantId', '=', tenantId)
        .where('feature', 'in', features)
        .selectAll()
        .execute(),
    ),
    (rows) => new Map(rows.map((row) => [row.feature, row])),
  )
export const snapshot = (
  feature: AiFeature,
  current: Ready | undefined,
  row: Row,
  locale: SupportedLocale,
) => {
  const accepted = decode(row?.conditions ?? [])
  const offer = current && offered(current, accepted.map(keyOf))
  const now = offer ? whole(offer.of) : []
  const added = minus(now, accepted)
  const state: 'off' | 'on' | 'paused' = !row?.enabled
    ? 'off'
    : current && holds(row, current)
      ? 'on'
      : 'paused'
  return {
    code: feature.code,
    name: render(feature.name, { locale }),
    state,
    available: !!current,
    conditions: offer ? explainWhole(offer.of, locale) : [],
    added,
    removed: minus(accepted, now),
    takesEffect: offer?.from && added.length > 0 ? effectiveDay(offer.from, locale, true) : null,
  }
}
