import { Clock, Context, Effect, Layer } from 'effect'
import { transaction, withDatabase, QueryFailed, type Orm } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied, Rbac } from '@qualy/rbac-contract/effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { capabilitiesIn, FeatureCatalog, serviceIn, type AiFeature } from '../plugin.ts'
import type { DataClass } from '../profiles.ts'
import { LlmTenantUnavailable, LlmTenantNoticeChanged } from '../tenant-errors.ts'
import { bodyDigest } from './disclosure.ts'
import { MANAGE } from '../permissions.ts'
import { db, exemptionOf, lockTenant } from './db.ts'
import { inForce, LlmConfig, type LlmSettings } from './config.ts'
import {
  asOf,
  confirmed,
  covers,
  decode,
  derive,
  explainWhole,
  holds,
  keyOf,
  load,
  loadAll,
  offered,
  type Ready,
  type Row,
  serves,
  whole,
} from './conditions.ts'
export { derive, covers, keyOf, Condition } from './conditions.ts'
import { deploymentFor, firstUse, reached, describeCapability } from './terms.ts'
import { tenantDetails } from './details.ts'
import { management } from './management.ts'
import { makeUse } from './use.ts'
/** open to a person, or why not: closed, waiting for its new terms, with no model that may serve it */
export type AbilityState = 'open' | 'closed' | 'paused' | 'unsupported' | 'forbidden'
export const makeFeatures = Effect.gen(function* () {
  const catalog = yield* FeatureCatalog
  const settings = yield* LlmConfig
  const rbac = yield* Rbac
  const withDb = yield* withDatabase
  const safe = <A, E>(task: Effect.Effect<A, E | QueryFailed, Orm>) =>
    Effect.catchIf(withDb(task), (e): e is QueryFailed => e instanceof QueryFailed, Effect.die)
  const under = (these: LlmSettings) =>
    new Map(catalog.map((item) => [item.code, derive(these, catalog, item)]))
  const first = under(settings)
  const { next } = settings
  const second = next && under(inForce(settings, next.from.getTime()))
  for (const [code, now] of first) {
    if (now === undefined || second === undefined || second.get(code) !== undefined) continue
    yield* Effect.logWarning(
      `from ${next!.from.toISOString()} on no model configured here may answer for ${code}: check the keys of what "next" names`,
    )
  }
  const clock = yield* Clock.Clock
  const over = () =>
    next !== undefined && next.from.getTime() <= clock.currentTimeMillisUnsafe() ? next : undefined
  /** the terms as they are at this moment: what was said beforehand takes over by itself */
  const current = { get: (code: string) => ((over() && second) || first).get(code) }
  /** the day the terms of this one changed as was said beforehand, once it has come */
  const changedOn = (code: string) => (first.get(code)?.next?.differs ? over()?.from : undefined)
  const root = serviceIn(catalog)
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
  const seenAll = (as: Principal, features: readonly string[]) =>
    Effect.map(
      db.query((k) =>
        k
          .selectFrom('LlmUserNotice')
          .where('tenantId', '=', as.tenantId)
          .where('userId', '=', as.userId)
          .where('feature', 'in', features)
          .select(['feature', 'conditions'])
          .execute(),
      ),
      (rows) => new Map(rows.map((row) => [row.feature, row])),
    )
  /**
   * Whether somebody may do what stands under this permission: by a role, or
   * because their tenant opened the service to everybody. Only what the
   * service itself asks for is opened by that; an ability that asks for more
   * is used by whoever a role gives it to.
   */
  const holdsFor = Effect.fnUntraced(function* (as: Principal, permission: string) {
    if (yield* rbac.hasPermission(as, permission)) return true
    if (permission !== root?.permission) return false
    const row = yield* load(as.tenantId, root.code)
    return row?.enabled === true && row.openToAll
  })
  const require = Effect.fnUntraced(function* (as: Principal, permission: string) {
    if (!(yield* holdsFor(as, permission)))
      return yield* new AccessDenied({ reason: `missing ${permission}` })
  })
  /** nobody uses a background ability in person, whatever they may do */
  const mayUse = (as: Principal, feature: AiFeature) =>
    feature.kind === 'background' ? Effect.succeed(false) : holdsFor(as, feature.permission)
  /** the same once for each permission, for whoever asks about many abilities */
  const mayUseAny = (as: Principal) => {
    const known = new Map<string, boolean>()
    return Effect.fnUntraced(function* (feature: AiFeature) {
      if (feature.kind === 'background') return false
      const { permission } = feature
      if (!known.has(permission)) known.set(permission, yield* holdsFor(as, permission))
      return known.get(permission)!
    })
  }
  /** may this person use the service here at all, whatever is still to be read or confirmed? */
  const enters = (as: Principal) =>
    safe(root === undefined ? Effect.succeed(false) : holdsFor(as, root.permission))
  const requireEntry = (as: Principal) =>
    root === undefined
      ? Effect.fail(new AccessDenied({ reason: 'there is no service here' }))
      : safe(require(as, root.permission))
  /**
   * Why no limit of their own holds somebody, if none does: they administer AI
   * here and could set their own use back at any time, or an administrator
   * let them.
   */
  const unlimited = (as: Principal) =>
    safe(
      Effect.gen(function* () {
        if (yield* rbac.hasPermission(as, MANAGE)) return 'manager' as const
        return (yield* exemptionOf(as)) ? ('granted' as const) : null
      }),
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
          !(yield* mayUse(as, config.feature))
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
          if (config?.feature.kind !== 'service') return yield* new LlmTenantUnavailable()
          const row = yield* load(as.tenantId, code, true)
          yield* require(as, config.feature.permission)
          if (!row?.enabled || !covers(decode(row.conditions), config.terms))
            return yield* new LlmTenantUnavailable()
          const conditions = config.explain(locale)
          const tips = firstUse(config, locale)
          const expected = bodyDigest(JSON.stringify([code, conditions, tips]))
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
            digest: expected,
            seen: covers(decode((yield* seen(as, code))?.conditions ?? []), config.terms),
          }
        }),
      ),
    )
  // What the first tip refers to: this deployment and what it reaches for
  // this tenant now, for anyone here who may use the feature.
  const deployment = Effect.fn('LlmFeatures.deployment')(function* (as: Principal, code: string) {
    const config = current.get(code)
    if (config?.feature.kind !== 'service') return yield* new LlmTenantUnavailable()
    const { permission } = config.feature
    return yield* safe(
      Effect.gen(function* () {
        yield* require(as, permission)
        const row = yield* load(as.tenantId, code)
        const details = tenantDetails(row)
        if (!row?.enabled || !covers(decode(row.conditions), config.terms) || !details)
          return yield* new LlmTenantUnavailable()
        const scope: Ready[] = []
        for (const { code } of capabilitiesIn(catalog)) {
          const ability = current.get(code)
          const opened = yield* load(as.tenantId, code)
          if (ability && opened?.enabled && holds(opened, ability)) scope.push(ability)
        }
        // what reaches somebody now, whatever is to change
        const now = scope.map((one) => asOf(one, null))
        return deploymentFor(settings, asOf(config, null), now, details)
      }),
    )
  })
  // Exact effective conditions for one-off approvals, independent of display text.
  const conditionKeys = (code: string) => current.get(code)?.terms.map(keyOf).sort() ?? []
  // For a plugin that has to ask somebody besides the tenant about an
  // ability of its own, and keeps what they said to it.
  /** everything there is to it in words, what is still to come as well */
  const explained = (code: string, locale: SupportedLocale) => {
    const config = current.get(code)
    return config ? explainWhole(config, locale) : []
  }
  /** what one step of it rests on, or the whole of it where none is named */
  const needed = (code: string, step?: string): readonly string[] =>
    current.get(code)?.needs(step).map(keyOf) ?? []
  /** the same from a moment on that is still to come, where another change was said beforehand */
  const coming = (
    code: string,
  ): { readonly from: Date; readonly needed: readonly string[] } | null => {
    const change = current.get(code)?.next
    return change?.differs ? { from: change.from, needed: change.after.needs().map(keyOf) } : null
  }
  /** what a tenant has confirmed of it, which is all anybody else can be asked about */
  const confirmedIn = (tenantId: string, code: string) =>
    safe(
      Effect.gen(function* () {
        const config = current.get(code)
        const row = config && (yield* load(tenantId, code))
        return config && row?.enabled ? confirmed(row, whole(config)).map(keyOf) : []
      }),
    )
  /**
   * What somebody besides the tenant is asked to agree to, by what they
   * agreed to before: as much of it as the tenant confirmed, in words, and
   * the day it takes effect. That is the day the tenant confirmed it, or
   * the one that was named for the change.
   */
  const asks = (
    tenantId: string,
    code: string,
    agreed: readonly string[],
    locale: SupportedLocale,
  ): Effect.Effect<{
    readonly terms: readonly { readonly key: string; readonly label: string }[]
    readonly from: Date
  }> =>
    safe(
      Effect.gen(function* () {
        const now = new Date(yield* Clock.currentTimeMillis)
        const config = current.get(code)
        const row = config && (yield* load(tenantId, code))
        if (!config || !row?.enabled) return { terms: [], from: now }
        const known = new Set(confirmed(row, whole(config)).map(keyOf))
        // a change its tenant has not confirmed is not known to anybody else
        const { next } = config
        const { of, from } = offered(
          {
            ...config,
            terms: config.terms.filter((term) => known.has(keyOf(term))),
            next: next !== null && holds(row, next.after) ? next : null,
          },
          agreed,
        )
        const terms = explainWhole(of, locale).filter(({ key }) => known.has(key))
        if (from !== null) return { terms, from }
        const { confirmationId } = row
        const word =
          confirmationId === null
            ? undefined
            : yield* db.query((k) =>
                k
                  .selectFrom('LlmChange')
                  .where('tenantId', '=', tenantId)
                  .where('id', '=', confirmationId)
                  .select('occurredAt')
                  .executeTakeFirst(),
              )
        const since = [word?.occurredAt, changedOn(code)].flatMap((at) =>
          at ? [new Date(at).getTime()] : [],
        )
        return { terms, from: since.length === 0 ? now : new Date(Math.max(...since)) }
      }),
    )
  /** what may be used in a conversation of this service */
  const capabilities = (service: string) =>
    root?.code === service
      ? capabilitiesIn(catalog).filter((item) => item.kind === 'conversation')
      : []
  /**
   * The kinds of data a conversation carries once these abilities' content is
   * in it, as they declared them; null for anything nobody declared.
   */
  const carried = (service: string, codes: readonly string[]): readonly DataClass[] | null => {
    if (root?.code !== service) return null
    const known = new Map(capabilities(service).map((item) => [item.code, item]))
    const used = codes.map((code) => known.get(code))
    return used.every((item) => item !== undefined)
      ? [root, ...used].flatMap((item) => item.data.map((x) => x.class))
      : null
  }
  /** an ability's own declaration */
  const declared = (code: string) => capabilitiesIn(catalog).find((item) => item.code === code)
  /**
   * Why nothing may be sent for a tenant under this ability now, or by
   * one step of it; null when it may. The service comes first: its terms hold
   * the agreement.
   */
  const refusal = (
    tenantId: string,
    code: string,
    { step, lock = false }: { readonly step?: string | undefined; readonly lock?: boolean } = {},
  ) =>
    safe(
      Effect.gen(function* () {
        const service = root && current.get(root.code)
        const ability = current.get(code)
        if (!service || !ability) return 'unconfigured' as const
        const { kind } = ability.feature
        const above = yield* load(tenantId, service.feature.code, lock)
        if (!above?.enabled) return 'tenant-disabled' as const
        if (!serves(above, service, kind)) return 'needs-confirmation' as const
        const row = yield* load(tenantId, code, lock)
        if (!row?.enabled) return 'tenant-disabled' as const
        if (!holds(row, ability)) return 'needs-confirmation' as const
        return holds(row, ability, step) ? null : ('step-unconfirmed' as const)
      }),
    )
  /** what somebody in a conversation is asked about: as much as their tenant confirmed */
  const scopeFor = (code: string, row: Row) => {
    const config = current.get(code)
    const service = config?.feature.kind === 'conversation' && root && current.get(root.code)
    return config && service
      ? {
          config,
          service,
          terms: [
            ...(row?.enabled ? confirmed(row, config.terms) : config.terms),
            ...service.terms.filter((t) => t._tag === 'destination'),
          ],
        }
      : null
  }
  /**
   * How one ability stands for a person. Somebody without its permission is
   * told of nothing else, not even that there is such an ability.
   */
  const standing = Effect.fn('LlmFeatures.standing')(function* (
    ability: AiFeature,
    config: Ready | undefined,
    row: Row,
    may: ReturnType<typeof mayUseAny>,
  ): Effect.fn.Return<AbilityState, QueryFailed, Orm> {
    if (!(yield* may(ability))) return 'forbidden'
    if (!row?.enabled) return 'closed'
    if (!config) return 'unsupported'
    return holds(row, config) ? 'open' : 'paused'
  })
  const access = (as: Principal, service: string, locale: SupportedLocale, lock = false) =>
    safe(
      Effect.gen(function* () {
        const parent = current.get(service)
        const may = mayUseAny(as)
        const all = capabilities(service)
        // Every page asks this, so what is only looked at is read at once. What
        // is held for a write is taken one by one, in the same order by everybody.
        const codes = all.map(({ code }) => code)
        const rows = lock ? null : yield* loadAll(as.tenantId, [service, ...codes])
        const notices = lock || !codes.length ? null : yield* seenAll(as, codes)
        const row = rows ? rows.get(service) : yield* load(as.tenantId, service, lock)
        const active =
          !!parent &&
          !!row?.enabled &&
          covers(decode(row.conditions), parent.terms) &&
          (yield* may(parent.feature))
        const items = []
        for (const cap of all) {
          const grant = notices ? notices.get(cap.code) : yield* seen(as, cap.code, lock)
          const tenant = rows ? rows.get(cap.code) : yield* load(as.tenantId, cap.code, lock)
          const scope = scopeFor(cap.code, tenant)
          const state = yield* standing(cap, scope?.config, tenant, may)
          const usable = active && state === 'open'
          const allowed = !!(scope && grant && covers(decode(grant.conditions), scope.terms))
          const providers = scope ? reached(scope.service, [scope.config], locale) : []
          items.push({
            ...describeCapability(cap, locale),
            state,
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
          if (!(yield* check(as, service, 'write'))) return false
          const scope = scopeFor(code, yield* load(as.tenantId, code, true))
          if (scope?.service.feature.code !== service) return false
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
          if (!root || !capabilities(service).some((c) => c.code === code))
            return yield* new LlmTenantUnavailable()
          yield* require(as, root.permission)
          yield* db.query((k) =>
            k
              .deleteFrom('LlmUserNotice')
              .where('tenantId', '=', as.tenantId)
              .where('userId', '=', as.userId)
              .where('feature', '=', code)
              .execute(),
          )
          if (root.onCloseCapability) yield* root.onCloseCapability(as.tenantId, code, as.userId)
        }),
      ),
    )
  const admin = {
    ...(yield* management(catalog, current, settings)),
    ...(yield* makeUse(catalog, settings)),
  }
  return {
    admin,
    enters,
    requireEntry,
    unlimited,
    access,
    validate,
    permit,
    revoke,
    check,
    info,
    deployment,
    conditionKeys,
    explained,
    needed,
    coming,
    confirmedIn,
    asks,
    capabilities,
    carried,
    declared,
    refusal,
  }
})
export class LlmFeatures extends Context.Service<
  LlmFeatures,
  Effect.Success<typeof makeFeatures>
>()('@qualy/plugin-llm/FeaturesService') {}
export const featureLayer = Layer.effect(LlmFeatures, makeFeatures)
