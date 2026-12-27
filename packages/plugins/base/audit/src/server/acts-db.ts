import { sql } from 'kysely'
import { likeContains } from '@qualy/api-kit/schema'
import type { Narrowing, TableOrder } from '@qualy/table'
import { inWrittenOrder, readTable, type StandingColumn } from '@qualy/table/read'
import type { Db } from './db.ts'

// The trail as acts: what one request did of one kind is one act, however many
// things it was done to. An event written outside a request is an act by itself.

/** which acts are asked about, before any column narrows them */
export interface ActScope {
  readonly tenantId: string
  readonly from: Date
  readonly until: Date
  /** null for every action there is */
  readonly codes: readonly string[] | null
  readonly search: string
  /** only what was done to this very thing */
  readonly target?: { readonly kind: string; readonly id: string } | undefined
  /** only what this person did */
  readonly actorId?: string | undefined
}

/** the events of a stretch of time, with who did them */
const eventsIn = (k: Db, { tenantId, from, until, codes, target, actorId }: ActScope) =>
  k
    .selectFrom('AuditEvent as e')
    .leftJoin('User as u', (join) =>
      join.onRef('u.tenantId', '=', 'e.tenantId').onRef('u.id', '=', 'e.actorUserId'),
    )
    .where('e.tenantId', '=', tenantId)
    .where('e.occurredAt', '>=', from)
    .where('e.occurredAt', '<', until)
    .$if(codes !== null, (q) =>
      q.where((eb) => eb('e.actionCode', '=', eb.fn.any(eb.val([...(codes ?? [])])))),
    )
    .$if(target !== undefined, (q) =>
      q.where('e.targetKind', '=', target!.kind).where('e.targetId', '=', target!.id),
    )
    .$if(actorId !== undefined, (q) => q.where('e.actorUserId', '=', actorId!))

/** what somebody is called: as they were when they acted, or as they are where nobody kept that */
const actorName = sql<
  string | null
>`coalesce(${sql.ref('e.actor_label')}, ${sql.ref('u.display_name')})`
const inOrder = sql`order by ${sql.ref('e.id')}`
const firstOf = <T>(value: ReturnType<typeof sql<T>>) => sql<T>`(array_agg(${value} ${inOrder}))[1]`

/** one row to each act */
const actsIn = (k: Db, scope: ActScope) => {
  const sought = scope.search.trim()
  const like = likeContains(sought)
  return eventsIn(k, scope)
    .select([
      firstOf(sql<string>`${sql.ref('e.id')}`).as('id'),
      sql<null>`null::text`.as('person'),
      sql<null>`null::ltree`.as('place'),
      // of two that are equal otherwise the later stands first
      sql<number>`-extract(epoch from min(${sql.ref('e.occurred_at')}))`.as('since'),
      sql<number>`extract(epoch from min(${sql.ref('e.occurred_at')}))`.as('at'),
      'e.actionCode as code',
      firstOf(actorName).as('actor'),
      sql<string | null>`(array_agg(${sql.ref('e.target_label')} ${inOrder})
        filter (where ${sql.ref('e.target_label')} is not null))[1]`.as('target'),
      sql<string>`case when ${sql.ref('e.outcome')} = 'success' then 'success'
        else coalesce(${sql.ref('e.reason_code')}, ${sql.ref('e.outcome')}) end`.as('ended'),
      firstOf(sql<string | null>`host(${sql.ref('e.client_ip')})`).as('ip'),
      sql<number>`count(*)::int`.as('many'),
    ])
    .groupBy([
      sql`coalesce(${sql.ref('e.request_id')}, ${sql.ref('e.id')})`,
      'e.actionCode',
      'e.outcome',
      'e.reasonCode',
    ])
    .$if(sought !== '', (q) =>
      // one act of many is found by any one of them, and stays whole
      q.having(sql<boolean>`bool_or(${actorName} ilike ${like}
        or ${sql.ref('e.target_label')} ilike ${like}
        or ${sql.ref('e.request_id')}::text = ${sought.toLowerCase()})`),
    )
}

const COLUMNS: readonly StandingColumn[] = [
  { key: 'at', kind: 'moment', size: sql<number>`b.at` },
  { key: 'who', kind: 'state', said: sql<string | null>`b.actor` },
  { key: 'act', kind: 'state', said: sql<string>`b.code` },
  { key: 'to', kind: 'text', said: sql<string | null>`b.target` },
  { key: 'ok', kind: 'state', said: sql<string>`b.ended` },
  { key: 'ip', kind: 'text', said: sql<string | null>`b.ip` },
  { key: 'many', kind: 'number', said: sql<string>`b.many::text`, size: sql<number>`b.many` },
]

export const ACT_COLUMNS: ReadonlySet<string> = new Set(COLUMNS.map(({ key }) => key))
export const LATEST_FIRST: TableOrder = { column: 'at', down: true }

/** a page of the acts, and what each column holds */
export const readActs = async (
  k: Db,
  scope: ActScope,
  asked: {
    readonly narrowings: readonly Narrowing[]
    readonly order: TableOrder
    readonly page: number
    readonly limit: number
    readonly focus: string | null
  },
) => {
  await inWrittenOrder(k)
  return readTable(k, {
    ...asked,
    rows: sql`${actsIn(k, scope)}`,
    standing: COLUMNS,
    told: [],
    under: null,
  })
}

/** the acts these events are the first of: whom they were by, and the first few things they were done to */
export const actsOf = (k: Db, tenantId: string, ids: readonly string[]) =>
  k
    .selectFrom('AuditEvent as p')
    .innerJoin('AuditEvent as e', (join) =>
      join
        .onRef('e.tenantId', '=', 'p.tenantId')
        .onRef('e.actionCode', '=', 'p.actionCode')
        .onRef('e.outcome', '=', 'p.outcome')
        // the index is of the action and its time, and a request does not last an hour
        .on(
          sql<boolean>`${sql.ref('e.occurred_at')} between ${sql.ref('p.occurred_at')} - interval '1 hour'
            and ${sql.ref('p.occurred_at')} + interval '1 hour'`,
        )
        .on(
          sql<boolean>`${sql.ref('e.reason_code')} is not distinct from ${sql.ref('p.reason_code')}`,
        )
        .on(
          sql<boolean>`(${sql.ref('e.id')} = ${sql.ref('p.id')}
            or ${sql.ref('e.request_id')} = ${sql.ref('p.request_id')})`,
        ),
    )
    .leftJoin('User as u', (join) =>
      join.onRef('u.tenantId', '=', 'p.tenantId').onRef('u.id', '=', 'p.actorUserId'),
    )
    .where('p.tenantId', '=', tenantId)
    .where((eb) => eb('p.id', '=', eb.fn.any(eb.val([...ids]))))
    .groupBy(['p.id', 'u.displayName'])
    .select([
      'p.id as id',
      'p.occurredAt as occurredAt',
      'p.actionCode as actionCode',
      'p.actorKind as actorKind',
      'p.actorUserId as actorUserId',
      sql<string | null>`coalesce(${sql.ref('p.actor_label')}, ${sql.ref('u.display_name')})`.as(
        'actorName',
      ),
      'p.outcome as outcome',
      'p.reasonCode as reasonCode',
      sql<string | null>`host(${sql.ref('p.client_ip')})`.as('clientIp'),
      'p.details as details',
      'p.targetKind as targetKind',
      sql<number>`count(*)::int`.as('many'),
      sql<readonly string[] | null>`(array_agg(${sql.ref('e.target_label')} ${inOrder})
        filter (where ${sql.ref('e.target_label')} is not null))[1:3]`.as('targets'),
    ])

/** how many acts there were on each day, and how many of them did not go through */
export const actsByDay = async (k: Db, scope: ActScope, days: readonly number[]) => {
  const { rows } = await sql<{ day: number; many: number; failed: number }>`
    select width_bucket(extract(epoch from a.at_)::float8, ${days.map((at) => at / 1000)}::float8[]) - 1 as day,
           count(*)::int as many,
           count(*) filter (where not a.went)::int as failed
      from (${eventsIn(k, scope)
        .select([
          sql<Date>`min(${sql.ref('e.occurred_at')})`.as('at_'),
          sql<boolean>`${sql.ref('e.outcome')} = 'success'`.as('went'),
        ])
        .groupBy([
          sql`coalesce(${sql.ref('e.request_id')}, ${sql.ref('e.id')})`,
          'e.actionCode',
          'e.outcome',
          'e.reasonCode',
        ])}) a
     group by 1`.execute(k)
  const of = new Map(rows.map((row) => [row.day, row]))
  return Array.from({ length: days.length - 1 }, (_, day) => ({
    many: of.get(day)?.many ?? 0,
    failed: of.get(day)?.failed ?? 0,
  }))
}

/** how many acts there were of each kind */
export const actsByCode = (k: Db, scope: ActScope) =>
  eventsIn(k, scope)
    .select([
      'e.actionCode as code',
      sql<number>`count(distinct (coalesce(${sql.ref('e.request_id')}, ${sql.ref('e.id')}),
        ${sql.ref('e.outcome')}, ${sql.ref('e.reason_code')}))::int`.as('many'),
    ])
    .groupBy('e.actionCode')
    .execute()
