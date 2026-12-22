import { Effect, Schema } from 'effect'
import { sql } from 'kysely'
import { encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { cursorUnusable, pageSize } from '@qualy/api-kit/schema'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { Db } from '@qualy/plugin-database/plugin'
import { withDatabase, QueryFailed, type Orm } from '@qualy/plugin-database/server'
import { entities as auth } from '@qualy/plugin-auth/db'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { entities } from '../db/entities.ts'
import { ChangeKind, FieldChange, ListedCapability } from '../api.ts'
import type { AiFeature } from '../plugin.ts'
import { MANAGE } from '../permissions.ts'
import { LlmTenantConfirmationNotFound, LlmTenantUnavailable } from '../tenant-errors.ts'
import { agreementVersion, decode, keyOf, snapshot, type Ready } from './conditions.ts'
import { institution, unchanged } from './institution.ts'
import { describeCapability, providersFor } from './terms.ts'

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
const Facts = Schema.Struct({
  details: Schema.Struct({
    legalName: Schema.String,
    department: Schema.String,
    contact: Schema.String,
  }),
  labels: Labels,
})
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
  const hasSnapshot = r.signed || Object.keys(r.references).length > 0
  const summary = {
    id: r.id,
    actor: { id: r.actorId, displayName: r.displayName ?? r.actorId },
    kind: Schema.decodeUnknownSync(ChangeKind)(r.kind),
    operationId: r.operationId,
    sequence: r.sequence,
    occurredAt: new Date(r.occurredAt).toISOString(),
    version: r.version,
    capabilities: group.slice(0, 2).map(({ code, name }) => ({ code, name })),
    count: group.length,
    fields: changes.map((f) => f.field),
    hasSnapshot,
    // one or two names are already in the list; there is more only past that
    hasDetails: hasSnapshot || group.length > 2 || !!changes.length,
  }
  return { summary, group, changes }
}
export const settingsReader = Effect.fn('Llm.settingsReader')(function* (
  catalog: readonly AiFeature[],
  current: ReadonlyMap<string, Ready | undefined>,
) {
  const rbac = yield* Rbac
  const withDb = yield* withDatabase
  const safe = <A, E>(task: Effect.Effect<A, E | QueryFailed, Orm>) =>
    Effect.catchIf(withDb(task), (e): e is QueryFailed => e instanceof QueryFailed, Effect.die)
  const root = catalog.find((c) => !c.service)
  const caps = catalog.filter((c) => c.service === root?.code)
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
                .selectFrom('LlmChange')
                .where('tenantId', '=', as.tenantId)
                .where('id', 'in', ids)
                .select([
                  'id',
                  'occurredAt',
                  sql<unknown>`snapshot->'facts'->'labels'`.as('labels'),
                ])
                .execute(),
            )
          : []
        const legacy = ids.length
          ? yield* db.query((k) =>
              k
                .selectFrom('LlmFeatureConfirmation')
                .where('tenantId', '=', as.tenantId)
                .where('id', 'in', ids)
                .select(['id', 'confirmedAt'])
                .execute(),
            )
          : []
        const state = (item: AiFeature) => {
          const row = rows.find((r) => r.feature === item.code),
            config = current.get(item.code)
          const source = sources.find((s) => s.id === row?.confirmationId)
          const last =
            source?.occurredAt ?? legacy.find((s) => s.id === row?.confirmationId)?.confirmedAt
          const labels = source ? Schema.decodeUnknownSync(Labels)(source.labels) : []
          const previous = decode(row?.conditions ?? [])
            .map(keyOf)
            .map((key) => ({ key, label: labels.find((t) => t.key === key)?.label ?? key }))
          return {
            ...snapshot(item, config, row, locale),
            ...describeCapability(item, locale),
            enabled: !!row?.enabled,
            lastConfirmedAt: last ? new Date(last).toISOString() : null,
            confirmedBy: source?.id ?? null,
            unchanged: unchanged(row, config),
            previous,
          }
        }
        const service = state(root),
          children = caps.map(state)
        const providers = providersFor(
          [
            ...(current.get(root.code)?.profiles ?? []).map((model) => ({
              model,
              codes: caps.map((c) => c.code),
            })),
            ...caps.flatMap((c) => (c.models ?? []).map((model) => ({ model, codes: [c.code] }))),
          ],
          locale,
        )
        return {
          service,
          details: yield* institution(
            as.tenantId,
            rows.find((r) => r.feature === root.code),
          ),
          version: agreementVersion,
          providers,
          capabilities: children.map((s) =>
            s.state === 'on' && service.state !== 'on' ? { ...s, state: service.state } : s,
          ),
          needsAttention:
            service.enabled && [service, ...children].some((s) => s.state === 'paused'),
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
        const items = rows.slice(0, size).map((r) => project(r).summary)
        const last = items.at(-1)
        return {
          items,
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
  const detail = (as: Principal, id: string) =>
    safe(
      Effect.gen(function* () {
        const event = yield* find(as, id)
        const { summary, group, changes } = project(event)
        const source = event.signed ? id : Object.values(event.references)[0]
        const facts = source
          ? yield* db.query((k) =>
              k
                .selectFrom('LlmChange')
                .where('tenantId', '=', as.tenantId)
                .where('id', '=', source)
                .select(sql<unknown>`snapshot->'facts'`.as('facts'))
                .executeTakeFirst(),
            )
          : null
        return {
          ...summary,
          capabilities: group,
          changes,
          references: event.references,
          details:
            facts && ['enable', 'reconfirm'].includes(event.kind)
              ? Schema.decodeUnknownSync(Facts)(facts.facts).details
              : null,
        }
      }),
    )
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
        const service = catalog.find((c) => c.service && codes.has(c.code))?.service
        const agreement =
          service && !codes.has(service)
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
  return { settings, attention, changes, detail, bodies }
})
