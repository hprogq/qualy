import { Effect, Schema } from 'effect'
import { sql } from 'kysely'
import { encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { cursorUnusable, pageSize } from '@qualy/api-kit/schema'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { render, type Text } from '@qualy/text'
import { Db } from '@qualy/plugin-database/plugin'
import { withDatabase, QueryFailed, type Orm } from '@qualy/plugin-database/server'
import { entities as auth } from '@qualy/plugin-auth/db'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { entities } from '../db/entities.ts'
import { ChangeKind, FieldChange, ListedCapability } from '../api.ts'
import { alwaysAsked, capabilitiesIn, retentionOf, serviceIn, type AiFeature } from '../plugin.ts'
import { MANAGE } from '../permissions.ts'
import { LlmTenantConfirmationNotFound, LlmTenantUnavailable } from '../tenant-errors.ts'
import {
  agreementVersion,
  asOf,
  covers,
  dataTerm,
  decode,
  keyOf,
  operationTerm,
  serves,
  snapshot,
  type Ready,
  whole,
} from './conditions.ts'
import type { LlmSettings } from './config.ts'
import { institution, unchanged } from './institution.ts'
import { agreementFor, dayOf, reached } from './terms.ts'

const db = Db.scope([...auth, ...entities] as const)
const page = 'llm.changes'
const Signed = Schema.Struct({
  locale: Schema.String,
  body: Schema.String,
  digest: Schema.String,
  version: Schema.NullOr(Schema.String),
})
const Conditions = Schema.Record(Schema.String, Schema.Unknown)
const Labels = Schema.Array(Schema.Struct({ key: Schema.String, label: Schema.String }))
const events = (tenantId: string, size: number, after?: string[], id?: string) =>
  db.query((k) => {
    let query = k
      .selectFrom('LlmChange as c')
      .leftJoin('User as u', (j) =>
        j.onRef('u.id', '=', 'c.actorId').onRef('u.tenantId', '=', 'c.tenantId'),
      )
      .where('c.tenantId', '=', tenantId)
      .select([
        'c.id',
        'c.operationId',
        'c.sequence',
        'c.occurredAt',
        'c.actorId',
        'u.displayName',
        'c.kind',
        'c.fields',
        'c.capabilities',
        'c.references',
      ])
      .select([
        sql<
          string | null
        >`case when c.kind in ('enable','reconfirm') then coalesce(c.snapshot->>'version',
      (select source.snapshot->>'version' from llm_changes as source where source.tenant_id=c.tenant_id and source.id=(select value::uuid from jsonb_each_text(c.references) limit 1))) end`.as(
          'version',
        ),
        sql<boolean>`c.snapshot is not null`.as('signed'),
      ])
    if (id) query = query.where('c.id', '=', id)
    if (after)
      query = query.where(
        sql<boolean>`(c.occurred_at,c.operation_id,-c.sequence)<(${new Date(after[0]!)}::timestamptz,${after[1]}::uuid,${-Number(after[2])})`,
      )
    return query
      .orderBy('c.occurredAt', 'desc')
      .orderBy('c.operationId', 'desc')
      .orderBy('c.sequence')
      .limit(size)
      .execute()
  })
const project = (r: Effect.Success<ReturnType<typeof events>>[number]) => {
  const group = Schema.decodeUnknownSync(Schema.Array(ListedCapability))(r.capabilities)
  const changes = Schema.decodeUnknownSync(Schema.Array(FieldChange))(r.fields)
  return {
    id: r.id,
    actor: { id: r.actorId, displayName: r.displayName ?? r.actorId },
    kind: Schema.decodeUnknownSync(ChangeKind)(r.kind),
    operationId: r.operationId,
    sequence: r.sequence,
    occurredAt: new Date(r.occurredAt).toISOString(),
    version: r.version,
    capabilities: group.map(({ code, name }) => ({ code, name })),
    changes,
    hasTerms: r.signed || Object.keys(r.references).length > 0,
  }
}
/** what an ability does, each part under the key its terms have it by */
const explained = (item: AiFeature, locale: SupportedLocale) => {
  const say = (label: Text) => render(label, { locale })
  return {
    purpose: say(item.purpose.label),
    icon: item.kind === 'service' ? null : (item.icon ?? null),
    data: item.data.map((data) => ({
      key: keyOf(dataTerm(data)),
      label: say(data.label),
      personal: data.class === 'personal',
    })),
    operations:
      item.kind === 'conversation'
        ? item.operations.map((operation) => ({
            key: keyOf(operationTerm(operation)),
            id: operation.id,
            label: say(operation.label),
            always: alwaysAsked(operation),
            reach: operation.reach,
            undo: operation.undo === null ? null : say(operation.undo),
          }))
        : [],
    retention: retentionOf(item).map(({ label }) => say(label)),
    ...(item.kind === 'background'
      ? { unattended: { basis: item.basis ? say(item.basis.label) : null } }
      : {}),
  }
}
export const settingsReader = Effect.fn('Llm.settingsReader')(function* (
  catalog: readonly AiFeature[],
  current: Pick<ReadonlyMap<string, Ready | undefined>, 'get'>,
  deployment: LlmSettings,
) {
  const rbac = yield* Rbac
  const withDb = yield* withDatabase
  const safe = <A, E>(task: Effect.Effect<A, E | QueryFailed, Orm>) =>
    Effect.catchIf(withDb(task), (e): e is QueryFailed => e instanceof QueryFailed, Effect.die)
  const root = serviceIn(catalog)
  const caps = capabilitiesIn(catalog)
  const attention = (as: Principal) =>
    safe(
      Effect.gen(function* () {
        yield* rbac.require(as, MANAGE)
        const rows = yield* db.query((k) =>
          k
            .selectFrom('LlmFeature')
            .selectAll()
            .where('tenantId', '=', as.tenantId)
            .where('enabled', '=', true)
            .execute(),
        )
        const active = root && rows.some((r) => r.feature === root.code)
        return {
          needsAttention:
            !!active &&
            rows.some(
              (r) =>
                catalog.some((c) => c.code === r.feature) && !unchanged(r, current.get(r.feature)),
            ),
        }
      }),
    )
  const settings = (as: Principal, locale: SupportedLocale) =>
    safe(
      Effect.gen(function* () {
        yield* rbac.require(as, MANAGE)
        if (!root) return yield* new LlmTenantUnavailable()
        const rows = yield* db.query((k) =>
          k.selectFrom('LlmFeature').where('tenantId', '=', as.tenantId).selectAll().execute(),
        )
        const ids = rows.flatMap((r) => r.confirmationId ?? [])
        const sources = ids.length
          ? yield* db.query((k) =>
              k
                .selectFrom('LlmChange as c')
                .leftJoin('User as u', (j) =>
                  j.onRef('u.id', '=', 'c.actorId').onRef('u.tenantId', '=', 'c.tenantId'),
                )
                .where('c.tenantId', '=', as.tenantId)
                .where('c.id', 'in', ids)
                .select([
                  'c.id',
                  'c.occurredAt',
                  'c.actorId',
                  'u.displayName',
                  sql<unknown>`c.snapshot->'facts'->'labels'`.as('labels'),
                  sql<string | null>`c.snapshot->>'version'`.as('version'),
                ])
                .execute(),
            )
          : []
        const state = (item: AiFeature) => {
          const row = rows.find((r) => r.feature === item.code),
            config = current.get(item.code)
          const source = sources.find((s) => s.id === row?.confirmationId)
          const labels = source ? Schema.decodeUnknownSync(Labels)(source.labels) : []
          const previous = decode(row?.conditions ?? [])
            .map(keyOf)
            .map((key) => ({ key, label: labels.find((t) => t.key === key)?.label ?? key }))
          return {
            ...snapshot(item, config, row, locale),
            ...explained(item, locale),
            enabled: !!row?.enabled,
            confirmed: source
              ? {
                  at: new Date(source.occurredAt).toISOString(),
                  by: { id: source.actorId, displayName: source.displayName ?? source.actorId },
                  change: source.id,
                  version: source.version,
                }
              : null,
            unchanged: unchanged(row, config),
            previous,
          }
        }
        const service = state(root),
          children = caps.map(state)
        const providers = reached(
          current.get(root.code),
          caps.flatMap((c) => current.get(c.code) ?? []),
          locale,
        )
        // one that has its own model may go on where the service itself waits
        const above = rows.find((r) => r.feature === root.code)
        const ready = current.get(root.code)
        const served = ({ code }: { readonly code: string }) =>
          !!above?.enabled &&
          !!ready &&
          serves(above, ready, caps.find((one) => one.code === code)!.kind)
        return {
          service,
          details: institution(above),
          operator: deployment.operator
            ? { name: deployment.operator.name, contact: deployment.operator.contact }
            : null,
          version: agreementVersion,
          providers,
          capabilities: children.map((s) =>
            s.state === 'on' && !served(s)
              ? { ...s, state: service.enabled ? ('paused' as const) : ('off' as const) }
              : s,
          ),
          needsAttention:
            service.enabled &&
            [service, ...children].some(
              (s) => s.state === 'paused' || (s.enabled && s.added.length > 0),
            ),
        }
      }),
    )
  /**
   * The agreement as it stands now: with who the institution is and what is
   * open once that has been said, and before it with what is offered.
   */
  const agreement = (as: Principal) =>
    safe(
      Effect.gen(function* () {
        yield* rbac.require(as, MANAGE)
        if (!root) return yield* new LlmTenantUnavailable()
        const rows = yield* db.query((k) =>
          k.selectFrom('LlmFeature').where('tenantId', '=', as.tenantId).selectAll().execute(),
        )
        const own = rows.find((r) => r.feature === root.code)
        const details = institution(own)
        const signed = own?.confirmationId
          ? yield* db.query((k) =>
              k
                .selectFrom('LlmChange')
                .where('tenantId', '=', as.tenantId)
                .where('id', '=', own.confirmationId!)
                .select('occurredAt')
                .executeTakeFirst(),
            )
          : undefined
        const scope = caps.filter(
          (c) => details === null || rows.some((r) => r.feature === c.code && r.enabled),
        )
        // the one that is to come, from when it was confirmed, and until then the
        // one in force; whoever is still to confirm one reads all there is
        const service = current.get(root.code)
        const from =
          service?.next?.differs && covers(decode(own?.conditions ?? []), whole(service))
            ? service.next.from
            : null
        const put = (ready: Ready) => (signed ? asOf(ready, from) : ready)
        return {
          body: agreementFor(deployment, service && put(service), {
            scope: scope.flatMap((c) => current.get(c.code) ?? []).map(put),
            details,
            day: signed ? dayOf({ from }, new Date(signed.occurredAt)) : null,
          }),
          version: agreementVersion,
        }
      }),
    )
  const changes = (
    as: Principal,
    input: { cursor?: string | undefined; limit?: string | undefined },
  ) =>
    safe(
      Effect.gen(function* () {
        yield* rbac.require(as, MANAGE)
        const after = readQueryCursor(input.cursor, page, ['timestamp', 'uuid', 'text'])
        if (after === null || (after && !/^[0-9]{1,9}$/.test(after[2]!)))
          return yield* cursorUnusable()
        const size = pageSize(input.limit, 20)
        const rows = yield* events(as.tenantId, size + 1, after)
        const told = rows.slice(0, size).map(project)
        const last = told.at(-1)
        return {
          items: told.map(({ operationId: _, sequence: _s, ...row }) => row),
          nextCursor:
            last && rows.length > size
              ? encodeQueryCursor(page, [last.occurredAt, last.operationId, String(last.sequence)])
              : null,
        }
      }),
    )
  const find = (as: Principal, id: string) =>
    Effect.gen(function* () {
      yield* rbac.require(as, MANAGE)
      const [event] = yield* events(as.tenantId, 1, undefined, id)
      if (!event) return yield* new LlmTenantConfirmationNotFound()
      return event
    })
  const bodies = (as: Principal, id: string) =>
    safe(
      Effect.gen(function* () {
        const event = yield* find(as, id)
        const ids = event.signed ? [id] : [...new Set(Object.values(event.references))]
        if (!ids.length) return yield* new LlmTenantConfirmationNotFound()
        const rows = yield* db.query((k) =>
          k
            .selectFrom('LlmChange')
            .where('tenantId', '=', as.tenantId)
            .where('id', 'in', ids)
            .select(['id', 'snapshot'])
            .select(sql<unknown>`coalesce(snapshot->'conditions','{}')`.as('conditions'))
            .orderBy('id')
            .execute(),
        )
        // An ability is opened under the agreement in force at the time, which
        // a record of its own keeps: what was agreed to is the two together.
        const codes = new Set(
          rows.flatMap((r) => Object.keys(Schema.decodeUnknownSync(Conditions)(r.conditions))),
        )
        const service = root?.code
        const agreement =
          service && caps.some((c) => codes.has(c.code)) && !codes.has(service)
            ? yield* db.query((k) =>
                k
                  .selectFrom('LlmChange')
                  .where('tenantId', '=', as.tenantId)
                  .where('occurredAt', '<=', event.occurredAt)
                  .where(sql<boolean>`jsonb_exists(snapshot->'conditions',${service})`)
                  .select(['id', 'snapshot'])
                  .orderBy('occurredAt', 'desc')
                  .limit(1)
                  .executeTakeFirst(),
              )
            : undefined
        return [...(agreement ? [agreement] : []), ...rows].map((r) => ({
          id: r.id,
          ...Schema.decodeUnknownSync(Signed)(r.snapshot),
        }))
      }),
    )
  return { settings, attention, agreement, changes, bodies }
})
