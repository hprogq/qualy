import { Context, Effect, Layer } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { Api } from '@qualy/api-kit/plugin'
import { requestLocale } from '@qualy/api-kit/locale'
import { CurrentUser } from '@qualy/auth-contract/session'
import { Audit } from '@qualy/audit-contract/effect'
import { transaction, withDatabase, QueryFailed, type Orm } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { render } from '@qualy/text'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { FeatureChanged } from '../actions.ts'
import { featuresApi } from '../api.ts'
import { FeatureCatalog, type AiFeature } from '../plugin.ts'
import { MANAGE } from '../permissions.ts'
import {
  LlmTenantUnavailable,
  LlmTenantDetailsInvalid,
  LlmTenantNoticeChanged,
} from '../tenant-errors.ts'
import { db } from './db.ts'
import { LlmConfig } from './config.ts'
import {
  checkDetails,
  discloseFor,
  renderNotice,
  bodyDigest,
  noticeBody,
  type TenantDetails,
} from './disclosure.ts'
import { lockTenant } from './tenant.ts'
import { derive, load, snapshot, decode, covers, minus, keyOf } from './conditions.ts'
export { derive, covers, keyOf, Condition } from './conditions.ts'
import { deploymentFor, firstUse, providersFor, describeCapability } from './terms.ts'
import { institution } from './institution.ts'
import { management } from './management.ts'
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
  const seen = (as: Principal, feature: string, lock = false) =>
    db.query((k) =>
      k
        .selectFrom('LlmUserNotice')
        .where('tenantId', '=', as.tenantId)
        .where('userId', '=', as.userId)
        .where('feature', '=', feature)
        .select('conditions')
        .$if(lock, (q) => q.forShare())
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
          if (!config || config.feature.service) return yield* new LlmTenantUnavailable()
          const row = yield* load(as.tenantId, code, true)
          yield* rbac.require(as, config.feature.permission)
          if (!row?.enabled || !covers(decode(row.conditions), config.terms))
            return yield* new LlmTenantUnavailable()
          const conditions = config.explain(locale),
            advice = render(config.feature.advice, { locale })
          const tips = firstUse(config, locale)
          const expected = bodyDigest(JSON.stringify([code, conditions, advice, tips]))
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
            tips,
            advice,
            digest: expected,
            seen: covers(decode((yield* seen(as, code))?.conditions ?? []), config.terms),
          }
        }),
      ),
    )
  // What the first tip refers to: this deployment and what it reaches for
  // this institution now, for anyone here who may use the feature.
  const deployment = Effect.fn('LlmFeatures.deployment')(function* (as: Principal, code: string) {
    const config = current.get(code)
    if (!config || config.feature.service) return yield* new LlmTenantUnavailable()
    yield* rbac.require(as, config.feature.permission)
    return yield* safe(
      Effect.gen(function* () {
        const row = yield* load(as.tenantId, code)
        const details = yield* institution(as.tenantId, row)
        if (!row?.enabled || !covers(decode(row.conditions), config.terms) || !details)
          return yield* new LlmTenantUnavailable()
        const scope: AiFeature[] = []
        for (const item of catalog.filter((c) => c.service === code)) {
          const ability = current.get(item.code)
          const opened = yield* load(as.tenantId, item.code)
          if (ability && opened?.enabled && covers(decode(opened.conditions), ability.terms))
            scope.push(item)
        }
        return deploymentFor(settings, config, scope, details)
      }),
    )
  })
  const show = (code: string, input: TenantDetails, locale: SupportedLocale) =>
    Effect.gen(function* () {
      const config = current.get(code)
      if (!config || config.feature.service) return yield* new LlmTenantUnavailable()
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
          if (
            !item ||
            item.service ||
            catalog.some((c) => c.service === feature) ||
            item.code === 'assistant.conversation'
          )
            return yield* new LlmTenantUnavailable()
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
  const scopeFor = (code: string) => {
    const config = current.get(code)
    const service = config?.feature.service && current.get(config.feature.service)
    return config && service
      ? {
          config,
          service,
          terms: [...config.terms, ...service.terms.filter((t) => t._tag === 'destination')],
        }
      : null
  }
  const access = (as: Principal, service: string, locale: SupportedLocale, lock = false) =>
    safe(
      Effect.gen(function* () {
        const parent = current.get(service)
        const row = yield* load(as.tenantId, service, lock)
        const active =
          !!parent &&
          !!row?.enabled &&
          covers(decode(row.conditions), parent.terms) &&
          (yield* rbac.hasPermission(as, parent.feature.permission))
        const items = []
        for (const cap of capabilities(service)) {
          const scope = scopeFor(cap.code)
          const grant = yield* seen(as, cap.code, lock)
          const institution = yield* load(as.tenantId, cap.code, lock)
          const usable = !!(
            active &&
            scope &&
            institution?.enabled &&
            covers(decode(institution.conditions), scope.config.terms) &&
            (yield* rbac.hasPermission(as, cap.permission))
          )
          const allowed = !!(scope && grant && covers(decode(grant.conditions), scope.terms))
          const providers = scope
            ? providersFor(
                [scope.service.profile, ...scope.config.profiles].map((model) => ({
                  model,
                  codes: [cap.code],
                })),
                locale,
              )
            : []
          items.push({
            ...describeCapability(cap, locale),
            usable,
            allowed,
            granted: !!grant,
            providers: providers.map(({ name, company, region }) => ({ name, company, region })),
          })
        }
        return items
      }),
    )
  const validate = (
    as: Principal,
    service: string,
    items: readonly { code: string; allowed: boolean }[],
    lock: boolean,
  ) =>
    Effect.gen(function* () {
      if (!(yield* check(as, service, lock))) return false
      if (!items.length) return true
      const now = yield* access(as, service, 'zh-CN', lock)
      return items.every((i) =>
        now.some((c) => c.code === i.code && c.usable && (!i.allowed || c.allowed)),
      )
    })
  // The assistant alone calls this after matching the pending server-side receipt.
  const permit = (as: Principal, service: string, code: string) =>
    safe(
      transaction(
        Effect.gen(function* () {
          const scope = scopeFor(code)
          if (
            !scope ||
            scope.service.feature.code !== service ||
            !(yield* check(as, service, 'write'))
          )
            return false
          const cap = (yield* access(as, service, 'zh-CN', true)).find((c) => c.code === code)
          if (!cap?.usable) return false
          if (!cap.allowed) {
            const values = { conditions: scope.terms, seenAt: new Date() }
            yield* db.query((k) =>
              k
                .insertInto('LlmUserNotice')
                .values({ tenantId: as.tenantId, userId: as.userId, feature: code, ...values })
                .onConflict((c) => c.columns(['tenantId', 'feature', 'userId']).doUpdateSet(values))
                .execute(),
            )
          }
          return true
        }),
      ),
    )
  const revoke = (as: Principal, service: string, code: string) =>
    safe(
      transaction(
        Effect.gen(function* () {
          yield* lockTenant(as.tenantId)
          const parent = catalog.find((c) => c.code === service)
          if (!parent || !capabilities(service).some((c) => c.code === code))
            return yield* new LlmTenantUnavailable()
          yield* rbac.require(as, parent.permission)
          yield* db.query((k) =>
            k
              .deleteFrom('LlmUserNotice')
              .where('tenantId', '=', as.tenantId)
              .where('userId', '=', as.userId)
              .where('feature', '=', code)
              .execute(),
          )
          if (parent.onCloseCapability)
            yield* parent.onCloseCapability(as.tenantId, code, as.userId)
        }),
      ),
    )
  const admin = yield* management(catalog, current, settings)
  return {
    admin,
    access,
    validate,
    permit,
    revoke,
    check,
    info,
    deployment,
    list,
    preview,
    change,
    conditionKeys,
    capabilities,
  }
})
export class LlmFeatures extends Context.Service<
  LlmFeatures,
  Effect.Success<typeof makeFeatures>
>()('@qualy/plugin-llm/FeaturesService') {}
export const featureLayer = Layer.effect(LlmFeatures, makeFeatures)
export const featureHandlers = HttpApiBuilder.group(Api.local(featuresApi), 'llmFeatures', (h) =>
  h
    .handle('settings', () =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).admin.settings(yield* CurrentUser, yield* requestLocale)
      }),
    )
    .handle('attention', () =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).admin.attention(yield* CurrentUser)
      }),
    )
    .handle('previewSettings', ({ payload }) =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).admin.preview(
          yield* CurrentUser,
          { ...payload, service: 'assistant.conversation' },
          yield* requestLocale,
        )
      }),
    )
    .handle('changeSettings', ({ payload }) =>
      Effect.gen(function* () {
        const { digest, accepted, ...operation } = payload
        return yield* (yield* LlmFeatures).admin.change(
          yield* CurrentUser,
          {
            ...operation,
            service: 'assistant.conversation',
            ...(accepted && digest ? { digest } : {}),
          },
          yield* requestLocale,
        )
      }),
    )
    .handle('changes', ({ query }) =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).admin.changes(yield* CurrentUser, query)
      }),
    )
    .handle('changeDetail', ({ params }) =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).admin.detail(yield* CurrentUser, params.id)
      }),
    )
    .handle('snapshot', ({ params }) =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).admin.bodies(yield* CurrentUser, params.id)
      }),
    )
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
    .handle('deployment', ({ params }) =>
      Effect.gen(function* () {
        return yield* (yield* LlmFeatures).deployment(yield* CurrentUser, params.code)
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
