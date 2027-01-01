import { randomUUID } from 'node:crypto'
import { Effect, Schema } from 'effect'
import { Audit } from '@qualy/audit-contract/effect'
import { transaction, withDatabase, QueryFailed, type Orm } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { termsFor, describeCapability } from './terms.ts'
import { render } from '@qualy/text'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { AdministrationChanged } from '../actions.ts'
import { capabilitiesIn, serviceIn, type AiFeature } from '../plugin.ts'
import { MANAGE } from '../permissions.ts'
import {
  LlmTenantUnavailable,
  LlmTenantDetailsInvalid,
  LlmTenantNoticeChanged,
} from '../tenant-errors.ts'
import { db, lockTenant } from './db.ts'
import {
  agreementVersion,
  asOf,
  decode,
  explainWhole,
  holds,
  keyOf,
  load,
  minus,
  offered,
  type Ready,
  snapshot,
  whole,
} from './conditions.ts'
import type { LlmSettings } from './config.ts'
import { bodyDigest, checkDetails, type TenantDetails } from './disclosure.ts'

import { ChangeKind } from '../api.ts'
import { settingsReader } from './settings.ts'
type Kind = typeof ChangeKind.Type
export interface Operation {
  readonly kind: Kind
  readonly capabilities?: readonly string[]
  readonly details?: TenantDetails
  readonly digest?: string
}
const keys = ['legalName', 'department', 'contact'] as const
import { institution, unchanged } from './institution.ts'
export const management = Effect.fn('Llm.management')(function* (
  catalog: readonly AiFeature[],
  current: Pick<ReadonlyMap<string, Ready | undefined>, 'get'>,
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
          const { kind } = input
          const { tenantId, userId } = as
          if (commit) yield* lockTenant(tenantId)
          yield* rbac.require(as, MANAGE)
          const root = serviceIn(catalog)
          const all = capabilitiesIn(catalog)
          const wanted = new Set(input.capabilities)
          const selected = all.filter((c) => wanted.has(c.code))
          if (
            !root ||
            wanted.size !== selected.length ||
            ((kind === 'open' || kind === 'close') && !wanted.size)
          )
            return yield* new LlmTenantUnavailable()
          const service = root.code
          const states = new Map(
            yield* Effect.forEach([root, ...all], (item) =>
              Effect.map(load(tenantId, item.code), (row) => [item.code, row] as const),
            ),
          )
          const original = states.get(service)
          const initial = !original?.confirmationId && !original?.details
          const before = institution(original)
          const enabled = (c: AiFeature) => !!states.get(c.code)?.enabled
          const same = (c: AiFeature) => unchanged(states.get(c.code), current.get(c.code))
          /** what is put to an institution that confirmed what it did */
          const offer = (code: string, ready: Ready) =>
            offered(ready, decode(states.get(code)?.conditions ?? []).map(keyOf))
          // what is only to come holds up nothing that is opened now
          const standing = current.get(service)
          const rootOn = enabled(root) && !!standing && holds(original, standing)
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
            case 'everyone':
            case 'roles':
              if (!original) return yield* new LlmTenantUnavailable()
              if (original.openToAll !== (kind === 'everyone')) group(kind, [root])
              break
            case 'details':
              // who the institution is stays correctable while the assistant is off
              if (!before || !input.details) return yield* new LlmTenantUnavailable()
              group(kind, [root])
              break
            case 'reconfirm':
              if (!enabled(root)) return yield* new LlmTenantUnavailable()
              if (!same(root)) group(kind, [root])
              // one that no model here may serve now has no terms to confirm,
              // and holds up none of the others
              group(
                kind,
                (selected.length ? selected : all.filter((c) => current.get(c.code))).filter(
                  (c) => enabled(c) && !same(c),
                ),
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
              items.map((c) => {
                const config = current.get(c.code)
                return [c.code, config ? whole(config) : []]
              }),
            )
            const references: Record<string, string> = {}
            if (refreshing && !fresh)
              for (const c of items) references[c.code] = states.get(c.code)!.confirmationId!
            // one that no model here may serve is open and reaches nobody
            const ready = involved.flatMap((c) => current.get(c.code) ?? [])
            const above = fresh ? offer(service, current.get(service)!) : null
            const rendered =
              above === null
                ? null
                : termsFor(
                    settings,
                    above,
                    // its annex is of the day the agreement takes effect; one
                    // confirmed by itself has a day of its own
                    ready.map((one) =>
                      !isService
                        ? offer(one.feature.code, one)
                        : { of: above.from === null ? one : asOf(one, above.from), from: null },
                    ),
                    details!,
                    isService,
                    locale,
                    occurredAt,
                  )
            const signed = rendered
              ? {
                  locale: rendered.locale,
                  body: rendered.body,
                  digest: bodyDigest(rendered.body),
                  version: isService || kind === 'reconfirm' ? agreementVersion : null,
                  facts: {
                    tenantId,
                    ...rendered.facts,
                    labels: items.flatMap((c) =>
                      explainWhole(current.get(c.code)!, rendered.locale),
                    ),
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
                const conditions = g.signed ? [...whole(config!)] : [...old]
                const off = g.kind === 'close' || g.kind === 'disable'
                const keeps = g.kind === 'details' || g.kind === 'everyone' || g.kind === 'roles'
                const on = !off && (!keeps || !!row?.enabled)
                const values = {
                  enabled: on,
                  conditions,
                  confirmationId: g.signed ? event.id : (row?.confirmationId ?? null),
                  details: c === root && details ? { ...details } : null,
                  openToAll:
                    g.kind === 'everyone' || (g.kind !== 'roles' && row?.openToAll === true),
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
                if (off) {
                  if (c === root && c.onDisable) yield* c.onDisable(tenantId)
                  if (c !== root && root.onCloseCapability)
                    yield* root.onCloseCapability(tenantId, feature)
                  // what works with nobody there keeps what it did itself
                  for (const ability of c === root ? catalog : [c]) {
                    if (ability.kind === 'background' && ability.onClose)
                      yield* ability.onClose(tenantId)
                  }
                }
                yield* audit.record(AdministrationChanged, {
                  tenantId,
                  actor: { kind: 'user', userId },
                  target: { id: feature, label: render(c.name, { locale }) },
                  details: {
                    action: g.kind,
                    feature,
                    before: snapshot(c, config, row, locale).state,
                    after: !on ? 'off' : config && holds({ conditions }, config) ? 'on' : 'paused',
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
  const reader = yield* settingsReader(catalog, current, settings)
  return {
    ...reader,
    preview: (as: Principal, input: Operation, locale: SupportedLocale) =>
      process(as, input, locale, false),
    change: (as: Principal, input: Operation, locale: SupportedLocale) =>
      process(as, input, locale, true),
  }
})
