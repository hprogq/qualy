import { Context, Effect, Layer, Schema } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { Api } from '@qualy/api-kit/plugin'
import { requestLocale } from '@qualy/api-kit/locale'
import { CurrentUser } from '@qualy/auth-contract/session'
import { Audit } from '@qualy/audit-contract/effect'
import { transaction, withDatabase, QueryFailed, type Orm } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { render, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type * as M from '#messages'
import { FeatureChanged } from '../actions.ts'
import { featuresApi } from '../api.ts'
import { FeatureCatalog, type AiFeature } from '../plugin.ts'
import { PROVIDER_RECORDS, productionReady, permits } from '../profiles.ts'
import { MANAGE } from '../permissions.ts'
import {
  LlmTenantUnavailable,
  LlmTenantDetailsInvalid,
  LlmTenantNoticeChanged,
} from '../tenant-errors.ts'
import { db } from './db.ts'
import { LlmConfig, type LlmSettings } from './config.ts'
import {
  checkDetails,
  discloseFor,
  renderNotice,
  bodyDigest,
  noticeBody,
  routeOf,
  PROVIDER_NAMES,
  type TenantDetails,
} from './disclosure.ts'
import { lockTenant } from './tenant.ts'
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
type Term = typeof Condition.Type
const decode = Schema.decodeUnknownSync(Schema.Array(Condition))
export const keyOf = (term: Term) =>
  term._tag +
  ':' +
  term.id +
  (term._tag === 'retention'
    ? ':' + term.duration
    : term._tag === 'destination'
      ? ':' + term.region
      : '')
const minus = (a: readonly Term[], b: readonly Term[]) => {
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
type Ready = NonNullable<ReturnType<typeof derive>>
const load = (tenantId: string, feature: string, lock = false) =>
  db.query((k) => {
    const query = k
      .selectFrom('LlmFeature')
      .where('tenantId', '=', tenantId)
      .where('feature', '=', feature)
      .selectAll()
    return (lock ? query.forShare() : query).executeTakeFirst()
  })
type Row = Effect.Success<ReturnType<typeof load>>
const snapshot = (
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
type Change =
  | { code: string; action: 'disable' }
  | { code: string; action: 'confirm'; details: TenantDetails; digest: string }

export const makeFeatures = Effect.gen(function* () {
  const catalog = yield* FeatureCatalog
  const settings = yield* LlmConfig
  const audit = yield* Audit
  const rbac = yield* Rbac
  const withDb = yield* withDatabase
  const safe = <A, E>(task: Effect.Effect<A, E | QueryFailed, Orm>) =>
    Effect.catchIf(withDb(task), (e): e is QueryFailed => e instanceof QueryFailed, Effect.die)
  const current = new Map(catalog.map((item) => [item.code, derive(settings, item)]))
  const seen = (as: Principal, feature: string) =>
    db.query((k) =>
      k
        .selectFrom('LlmUserNotice')
        .where('tenantId', '=', as.tenantId)
        .where('userId', '=', as.userId)
        .where('feature', '=', feature)
        .select('conditions')
        .executeTakeFirst(),
    )
  // A shared lock holds the feature open for the caller's short write transaction.
  const check = (as: Principal, code: string, lock: boolean | 'write' = false) =>
    safe(
      Effect.gen(function* () {
        const config = current.get(code)
        if (!config) return false
        // Business writes may lock this same tenant. Match the order used
        // by feature administration before taking a shared feature lock.
        if (lock === 'write') yield* lockTenant(as.tenantId)
        const row = yield* load(as.tenantId, code, !!lock)
        if (
          !row?.enabled ||
          !covers(decode(row.conditions), config.terms) ||
          !(yield* rbac.hasPermission(as, config.feature.permission))
        )
          return false
        const notice = yield* seen(as, code)
        return covers(decode(notice?.conditions ?? []), config.terms)
      }),
    )
  const info = (as: Principal, code: string, locale: SupportedLocale, digest?: string) =>
    safe(
      transaction(
        Effect.gen(function* () {
          const config = current.get(code)
          if (!config) return yield* new LlmTenantUnavailable()
          const row = yield* load(as.tenantId, code, true)
          yield* rbac.require(as, config.feature.permission)
          if (!row?.enabled || !covers(decode(row.conditions), config.terms))
            return yield* new LlmTenantUnavailable()
          const conditions = config.explain(locale),
            advice = render(config.feature.advice, { locale })
          const expected = bodyDigest(JSON.stringify([code, conditions, advice]))
          if (digest !== undefined) {
            if (expected !== digest) return yield* new LlmTenantNoticeChanged()
            const values = { conditions: [...config.terms], seenAt: new Date() }
            yield* db.query((k) =>
              k
                .insertInto('LlmUserNotice')
                .values({ tenantId: as.tenantId, userId: as.userId, feature: code, ...values })
                .onConflict((c) => c.columns(['tenantId', 'feature', 'userId']).doUpdateSet(values))
                .execute(),
            )
          }
          return {
            conditions,
            advice,
            digest: expected,
            seen: covers(decode((yield* seen(as, code))?.conditions ?? []), config.terms),
          }
        }),
      ),
    )
  const show = (code: string, input: TenantDetails, locale: SupportedLocale) =>
    Effect.gen(function* () {
      const config = current.get(code)
      if (!config) return yield* new LlmTenantUnavailable()
      const checked = checkDetails(input)
      if (!checked.ok) return yield* new LlmTenantDetailsInvalid({ field: checked.field })
      const { feature, terms } = config
      const disclosure = discloseFor(settings, [
        {
          code,
          dataClass: 'tenant_content',
          owner: code,
          label: feature.name,
          description: feature.purpose.label,
        },
      ])
      const { notice, facts } = renderNotice(
        disclosure,
        checked.value,
        locale,
        feature.retention.map((t) => render(t.label, { locale })),
      )
      const body = [
        noticeBody(notice),
        ...config.explain(locale).map((x) => x.label),
        render(feature.advice, { locale }),
      ].join('\n')
      return {
        body,
        facts,
        terms,
        digest: bodyDigest(JSON.stringify([code, terms.map(keyOf), locale, body])),
      }
    })
  const preview = Effect.fn('LlmFeatures.preview')(function* (
    as: Principal,
    code: string,
    details: TenantDetails,
    locale: SupportedLocale,
  ) {
    yield* rbac.require(as, MANAGE)
    const { body, digest } = yield* show(code, details, locale)
    return { body, digest }
  })
  const list = Effect.fn('LlmFeatures.list')(function* (as: Principal, locale: SupportedLocale) {
    yield* rbac.require(as, MANAGE)
    return yield* safe(
      Effect.gen(function* () {
        const states = yield* Effect.forEach(catalog, (item) =>
          Effect.map(load(as.tenantId, item.code), (row) =>
            snapshot(item, current.get(item.code), row, locale),
          ),
        )
        return states.map((state, index) => {
          const parent = catalog[index]!.service
          return parent &&
            state.state === 'on' &&
            states.find((s) => s.code === parent)?.state !== 'on'
            ? { ...state, state: 'paused' as const }
            : state
        })
      }),
    )
  })
  const change = (as: Principal, input: Change, locale: SupportedLocale) =>
    safe(
      transaction(
        Effect.gen(function* () {
          const tenantId = as.tenantId,
            feature = input.code,
            item = catalog.find((x) => x.code === feature)
          yield* lockTenant(tenantId)
          yield* rbac.require(as, MANAGE)
          if (!item) return yield* new LlmTenantUnavailable()
          const row = yield* load(tenantId, feature)
          const before = snapshot(item, current.get(feature), row, locale)
          const enabled = input.action === 'confirm',
            at = new Date()
          if (!enabled && !row?.enabled) return before
          const action = !enabled
            ? 'disable'
            : !row?.enabled
              ? 'enable'
              : before.state === 'paused'
                ? 'reconfirm'
                : 'confirm'
          let confirmationId: string | null = null
          const conditions = enabled ? [...(current.get(feature)?.terms ?? [])] : []
          if (row?.confirmationId)
            yield* db.query((k) =>
              k
                .updateTable('LlmFeatureConfirmation')
                .set({ endedAt: at, endReason: enabled ? 'superseded' : 'disabled' })
                .where('tenantId', '=', tenantId)
                .where('id', '=', row.confirmationId!)
                .execute(),
            )
          if (input.action === 'confirm') {
            const shown = yield* show(feature, input.details, locale)
            if (shown.digest !== input.digest) return yield* new LlmTenantNoticeChanged()
            const result = yield* db.query((k) =>
              k
                .insertInto('LlmFeatureConfirmation')
                .values({
                  tenantId,
                  feature,
                  kind: action,
                  locale,
                  body: shown.body,
                  bodyDigest: bodyDigest(shown.body),
                  disclosure: { tenantId, ...shown.facts },
                  conditions,
                  confirmedBy: as.userId,
                  confirmedAt: at,
                })
                .returning('id')
                .executeTakeFirstOrThrow(),
            )
            confirmationId = result.id
          }
          const values = {
            enabled,
            confirmationId,
            conditions,
            changedAt: at,
            changedBy: as.userId,
          }
          yield* db.query((k) =>
            k
              .insertInto('LlmFeature')
              .values({ tenantId, feature, ...values })
              .onConflict((c) => c.columns(['tenantId', 'feature']).doUpdateSet(values))
              .execute(),
          )
          if (!enabled && item.onDisable) yield* item.onDisable(tenantId)
          const after = snapshot(item, current.get(feature), yield* load(tenantId, feature), locale)
          const old = decode(row?.conditions ?? [])
          yield* audit.record(FeatureChanged, {
            tenantId,
            actor: { kind: 'user', userId: as.userId },
            target: { id: tenantId },
            details: {
              feature,
              action,
              before: before.state,
              after: after.state,
              added: minus(conditions, old),
              removed: minus(old, conditions),
            },
          })
          return after
        }),
      ),
    )
  // Exact effective conditions for one-off approvals, independent of display text.
  const conditionKeys = (code: string) => current.get(code)?.terms.map(keyOf).sort() ?? []
  const capabilities = (code: string) => catalog.filter((item) => item.service === code)
  return { check, info, list, preview, change, conditionKeys, capabilities }
})
export class LlmFeatures extends Context.Service<
  LlmFeatures,
  Effect.Success<typeof makeFeatures>
>()('@qualy/plugin-llm/FeaturesService') {}
export const featureLayer = Layer.effect(LlmFeatures, makeFeatures)
export const featureHandlers = HttpApiBuilder.group(Api.local(featuresApi), 'llmFeatures', (h) =>
  h
    .handle('features', () =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).list(yield* CurrentUser, yield* requestLocale)
      }),
    )
    .handle('preview', ({ payload }) =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).preview(
          yield* CurrentUser,
          payload.code,
          payload.details,
          yield* requestLocale,
        )
      }),
    )
    .handle('change', ({ payload }) =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).change(yield* CurrentUser, payload, yield* requestLocale)
      }),
    )
    .handle('notice', ({ params }) =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).info(
          yield* CurrentUser,
          params.code,
          yield* requestLocale,
        )
      }),
    )
    .handle('start', ({ payload }) =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).info(
          yield* CurrentUser,
          payload.code,
          yield* requestLocale,
          payload.digest,
        )
      }),
    ),
)
