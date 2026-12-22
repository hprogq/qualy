import { randomUUID } from 'node:crypto'
import { Effect, Schema } from 'effect'
import { Audit } from '@qualy/audit-contract/effect'
import { transaction, withDatabase, QueryFailed, type Orm } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { termsFor, describeCapability } from './terms.ts'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { AdministrationChanged } from '../actions.ts'
import type { AiFeature } from '../plugin.ts'
import { MANAGE } from '../permissions.ts'
import {
  LlmTenantUnavailable,
  LlmTenantDetailsInvalid,
  LlmTenantNoticeChanged,
} from '../tenant-errors.ts'
import { db } from './db.ts'
import {
  agreementVersion,
  covers,
  decode,
  load,
  minus,
  snapshot,
  type Ready,
  type Row,
} from './conditions.ts'
import type { LlmSettings } from './config.ts'
import { bodyDigest, checkDetails, type TenantDetails } from './disclosure.ts'
import { lockTenant } from './tenant.ts'

export const ChangeKind = Schema.Literals([
  'enable',
  'disable',
  'open',
  'close',
  'details',
  'reconfirm',
])
type Kind = typeof ChangeKind.Type
export interface Operation {
  readonly service: string
  readonly kind: Kind
  readonly capabilities?: readonly string[]
  readonly details?: TenantDetails
  readonly digest?: string
}
const keys = ['legalName', 'department', 'contact'] as const
const Details = Schema.Struct({
  legalName: Schema.String,
  department: Schema.String,
  contact: Schema.String,
})
const Legacy = Schema.Struct({
  institution: Schema.Struct({ legalName: Schema.String }),
  department: Schema.String,
  contact: Schema.String,
})
export const institution = (tenantId: string, row: Row) =>
  Effect.gen(function* () {
    if (Schema.is(Details)(row?.details)) return row.details
    if (!row?.confirmationId) return null
    const previous = yield* db.query((k) =>
      k
        .selectFrom('LlmFeatureConfirmation')
        .where('tenantId', '=', tenantId)
        .where('id', '=', row.confirmationId!)
        .select('disclosure')
        .executeTakeFirst(),
    )
    const facts = previous?.disclosure
    return Schema.is(Legacy)(facts)
      ? {
          legalName: facts.institution.legalName,
          department: facts.department,
          contact: facts.contact,
        }
      : null
  })
export const unchanged = (row: Row, config: Ready | undefined) =>
  !!row?.confirmationId && !!config && covers(decode(row.conditions), config.terms)

export const management = Effect.fn('Llm.management')(function* (
  catalog: readonly AiFeature[],
  current: ReadonlyMap<string, Ready | undefined>,
  settings: LlmSettings,
) {
  const audit = yield* Audit
  const rbac = yield* Rbac
  const withDb = yield* withDatabase
  const safe = <A, E>(task: Effect.Effect<A, E | QueryFailed, Orm>) =>
    Effect.catchIf(withDb(task), (e): e is QueryFailed => e instanceof QueryFailed, Effect.die)
  const process = (as: Principal, input: Operation, locale: SupportedLocale, commit: boolean) =>
    safe(
      transaction(
        Effect.gen(function* () {
          const { service, kind } = input
          const { tenantId, userId } = as
          if (commit) yield* lockTenant(tenantId)
          yield* rbac.require(as, MANAGE)
          const root = catalog.find((c) => !c.service && c.code === service)
          const all = catalog.filter((c) => c.service === service)
          const wanted = new Set(input.capabilities)
          const selected = all.filter((c) => wanted.has(c.code))
          if (
            !root ||
            wanted.size !== selected.length ||
            ((kind === 'open' || kind === 'close') && !wanted.size)
          )
            return yield* new LlmTenantUnavailable()
          const states = new Map(
            yield* Effect.forEach([root, ...all], (item) =>
              Effect.map(load(tenantId, item.code), (row) => [item.code, row] as const),
            ),
          )
          const original = states.get(service)
          const initial = !original?.confirmationId && !original?.details
          const before = yield* institution(tenantId, original)
          const enabled = (c: AiFeature) => !!states.get(c.code)?.enabled
          const same = (c: AiFeature) => unchanged(states.get(c.code), current.get(c.code))
          const rootOn = enabled(root) && same(root)
          const groups: { kind: Kind; items: AiFeature[] }[] = []
          const group = (action: Kind, items: AiFeature[]) => {
            if (items.length) groups.push({ kind: action, items })
          }
          switch (kind) {
            case 'enable':
              if (!enabled(root)) {
                if (initial && !selected.length) return yield* new LlmTenantUnavailable()
                group('enable', [root])
                if (initial) group('open', selected)
              }
              break
            case 'disable':
              if (enabled(root)) group(kind, [root])
              break
            case 'open':
              if (!rootOn) return yield* new LlmTenantUnavailable()
              group(
                kind,
                selected.filter((c) => !enabled(c)),
              )
              break
            case 'close':
              group(kind, selected.filter(enabled))
              break
            case 'details':
              if (!enabled(root) || !input.details) return yield* new LlmTenantUnavailable()
              group(kind, [root])
              break
            case 'reconfirm':
              if (!enabled(root)) return yield* new LlmTenantUnavailable()
              if (!same(root)) group(kind, [root])
              group(
                kind,
                (selected.length ? selected : all).filter((c) => enabled(c) && !same(c)),
              )
              break
          }
          const refreshing = kind === 'reconfirm' || kind === 'enable' || kind === 'open'
          const detailsInput =
            kind === 'details' || (initial && kind === 'enable') || !before ? input.details : before
          const checked = detailsInput ? checkDetails(detailsInput) : null
          if (groups.length && (refreshing || kind === 'details') && !checked?.ok)
            return yield* new LlmTenantDetailsInvalid({ field: checked?.field ?? 'legalName' })
          const details = checked?.ok ? checked.value : before
          const fields = keys
            .filter((field) => before?.[field] !== details?.[field])
            .map((field) => ({
              field,
              before: before?.[field] ?? null,
              after: details?.[field] ?? null,
            }))
          if (kind === 'details' && !fields.length) groups.length = 0
          const scope = all.filter((c) => enabled(c) || (initial && wanted.has(c.code)))
          const operationId = randomUUID(),
            occurredAt = new Date()
          const planned = []
          for (const change of groups) {
            const { items } = change
            const isService = items[0] === root
            const fresh = refreshing && items.some((c) => !same(c))
            if (fresh && (!current.get(service) || items.some((c) => !current.get(c.code))))
              return yield* new LlmTenantUnavailable()
            const involved = isService ? (fresh ? scope : []) : items
            const capabilities = involved.map((c) => describeCapability(c, locale))
            const conditions = Object.fromEntries(
              items.map((c) => [c.code, current.get(c.code)?.terms ?? []]),
            )
            const references: Record<string, string> = {}
            if (refreshing && !fresh)
              for (const c of items) references[c.code] = states.get(c.code)!.confirmationId!
            const rendered = fresh
              ? termsFor(settings, current.get(service)!, involved, details!, isService, locale)
              : null
            const signed = rendered
              ? {
                  locale: rendered.locale,
                  body: rendered.body,
                  digest: bodyDigest(rendered.body),
                  version: isService ? agreementVersion : null,
                  facts: {
                    tenantId,
                    ...rendered.facts,
                    labels: items.flatMap((c) => current.get(c.code)!.explain(rendered.locale)),
                  },
                  conditions,
                }
              : null
            planned.push({ ...change, capabilities, references, signed })
          }
          const body = planned
            .map((p) => p.signed?.body)
            .filter(Boolean)
            .join('\n\n')
          const digest = bodyDigest(
            JSON.stringify([
              tenantId,
              kind,
              service,
              planned.map((p) => [p.items.map((i) => i.code), p.signed?.conditions, p.references]),
              body,
            ]),
          )
          if (commit && planned.length) {
            if ((body || input.digest !== undefined) && input.digest !== digest)
              return yield* new LlmTenantNoticeChanged()
            for (const [sequence, g] of planned.entries()) {
              const event = yield* db.query((k) =>
                k
                  .insertInto('LlmChange')
                  .values({
                    tenantId,
                    operationId,
                    sequence,
                    kind: Schema.decodeUnknownSync(ChangeKind)(g.kind),
                    actorId: userId,
                    occurredAt,
                    capabilities: g.capabilities,
                    fields: kind === 'details' ? fields : [],
                    snapshot: g.signed,
                    references: g.references,
                  })
                  .returning('id')
                  .executeTakeFirstOrThrow(),
              )
              for (const c of g.items) {
                const feature = c.code,
                  row = states.get(feature),
                  config = current.get(feature)
                const old = decode(row?.conditions ?? [])
                const conditions = g.signed ? [...config!.terms] : [...old]
                const on = g.kind !== 'close' && g.kind !== 'disable'
                const values = {
                  enabled: on,
                  conditions,
                  confirmationId: g.signed ? event.id : (row?.confirmationId ?? null),
                  details: c === root && details ? { ...details } : null,
                  changedAt: occurredAt,
                  changedBy: userId,
                }
                yield* db.query((k) =>
                  k
                    .insertInto('LlmFeature')
                    .values({ tenantId, feature, ...values })
                    .onConflict((x) => x.columns(['tenantId', 'feature']).doUpdateSet(values))
                    .execute(),
                )
                if (!on) {
                  if (c === root && c.onDisable) yield* c.onDisable(tenantId)
                  if (c !== root && root.onCloseCapability)
                    yield* root.onCloseCapability(tenantId, feature)
                }
                yield* audit.record(AdministrationChanged, {
                  tenantId,
                  actor: { kind: 'user', userId },
                  target: { id: tenantId },
                  details: {
                    action: g.kind,
                    feature,
                    before: snapshot(c, config, row, locale).state,
                    after: on
                      ? config && covers(conditions, config.terms)
                        ? 'on'
                        : 'paused'
                      : 'off',
                    added: minus(conditions, old),
                    removed: minus(old, conditions),
                  },
                })
              }
            }
          }
          return { digest, body, requiresConfirmation: !!body, changed: !!planned.length }
        }),
      ),
    )
  return {
    preview: (as: Principal, input: Operation, locale: SupportedLocale) =>
      process(as, input, locale, false),
    change: (as: Principal, input: Operation, locale: SupportedLocale) =>
      process(as, input, locale, true),
  }
})
