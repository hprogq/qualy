import { type RawBuilder, sql } from 'kysely'
import { likeContains } from '@qualy/api-kit/schema'
import { BROWSERS, SYSTEMS } from '@qualy/auth-contract/user-agent'
import type { Narrowing, TableOrder } from '@qualy/table'
import { inWrittenOrder, readTable, type StandingColumn } from '@qualy/table/read'
import type { Db } from './db.ts'

// Every time somebody tried to come in, whoever it was and whatever came of
// it: the record the sign-in keeps of itself (auth), read beside the trail and
// by whoever may read that.

export interface SignInScope {
  readonly tenantId: string
  readonly from: Date
  readonly until: Date
  readonly search: string
}

/** what a user agent names, by the first of the patterns it fits; null for none of them */
const namedBy = (
  patterns: readonly (readonly [RegExp, string])[],
  agent: RawBuilder<string | null>,
): RawBuilder<string | null> =>
  sql<string | null>`case ${sql.join(
    patterns.map(
      ([pattern, name]) =>
        sql`when ${agent} ${pattern.flags.includes('i') ? sql`~*` : sql`~`} ${pattern.source} then ${name}::text`,
    ),
    sql` `,
  )} end`

const agent = sql<string | null>`${sql.ref('e.user_agent')}`

const attemptsIn = (k: Db, { tenantId, from, until, search }: SignInScope) => {
  const sought = search.trim()
  const like = likeContains(sought)
  return k
    .selectFrom('SignInEvent as e')
    .leftJoin('User as u', (join) =>
      join.onRef('u.tenantId', '=', 'e.tenantId').onRef('u.id', '=', 'e.userId'),
    )
    .leftJoin('AuthProvider as p', (join) =>
      join.onRef('p.tenantId', '=', 'e.tenantId').onRef('p.id', '=', 'e.providerId'),
    )
    .where('e.tenantId', '=', tenantId)
    .where('e.occurredAt', '>=', from)
    .where('e.occurredAt', '<', until)
    .$if(sought !== '', (q) =>
      q.where((eb) =>
        eb.or([
          eb('u.displayName', 'ilike', like),
          eb('u.businessNo', 'ilike', like),
          sql<boolean>`host(${sql.ref('e.client_ip')}) ilike ${like}`,
        ]),
      ),
    )
}

const rowsIn = (k: Db, scope: SignInScope) =>
  attemptsIn(k, scope).select([
    'e.id as id',
    sql<string | null>`${sql.ref('e.user_id')}::text`.as('person'),
    sql<null>`null::ltree`.as('place'),
    sql<number>`-extract(epoch from ${sql.ref('e.occurred_at')})`.as('since'),
    sql<number>`extract(epoch from ${sql.ref('e.occurred_at')})`.as('at'),
    sql<string | null>`${sql.ref('e.user_id')}::text`.as('who'),
    'u.displayName as called',
    sql<string>`${sql.ref('e.provider_id')}::text`.as('door'),
    'p.name as through',
    sql<string>`case when ${sql.ref('e.outcome')} = 'success' then 'success'
      else coalesce(${sql.ref('e.reason_code')}, ${sql.ref('e.outcome')}) end`.as('ended'),
    sql<
      string | null
    >`nullif(concat_ws('/', ${namedBy(BROWSERS, agent)}, ${namedBy(SYSTEMS, agent)}), '')`.as(
      'device',
    ),
    sql<string | null>`host(${sql.ref('e.client_ip')})`.as('ip'),
  ])

const COLUMNS: readonly StandingColumn[] = [
  { key: 'at', kind: 'moment', size: sql<number>`b.at` },
  {
    key: 'who',
    kind: 'state',
    said: sql<string | null>`b.who`,
    rank: sql<string | null>`b.called`,
  },
  { key: 'door', kind: 'state', said: sql<string>`b.door`, rank: sql<string | null>`b.through` },
  { key: 'ok', kind: 'state', said: sql<string>`b.ended` },
  { key: 'device', kind: 'state', said: sql<string | null>`b.device` },
  { key: 'ip', kind: 'text', said: sql<string | null>`b.ip` },
]

export const SIGN_IN_COLUMNS: ReadonlySet<string> = new Set(COLUMNS.map(({ key }) => key))

/** a page of the attempts, and what each column holds */
export const readSignIns = async (
  k: Db,
  scope: SignInScope,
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
    rows: sql`${rowsIn(k, scope)}`,
    standing: COLUMNS,
    told: [],
    under: null,
  })
}

/** the attempts themselves */
export const signInsOf = (k: Db, tenantId: string, ids: readonly string[]) =>
  k
    .selectFrom('SignInEvent as e')
    .leftJoin('User as u', (join) =>
      join.onRef('u.tenantId', '=', 'e.tenantId').onRef('u.id', '=', 'e.userId'),
    )
    .where('e.tenantId', '=', tenantId)
    .where((eb) => eb('e.id', '=', eb.fn.any(eb.val([...ids]))))
    .select([
      'e.id as id',
      'e.occurredAt as occurredAt',
      'e.userId as userId',
      'u.displayName as userName',
      'u.businessNo as businessNo',
      sql<boolean>`${sql.ref('u.deleted_at')} is not null`.as('userGone'),
      'e.providerId as providerId',
      'e.outcome as outcome',
      'e.reasonCode as reasonCode',
      sql<string | null>`host(${sql.ref('e.client_ip')})`.as('clientIp'),
      'e.userAgent as userAgent',
      'e.requestId as requestId',
    ])
    .execute()

/** what these people and doors are called, for the columns that hold them by their ids */
export const namesOf = async (
  k: Db,
  tenantId: string,
  people: readonly string[],
  doors: readonly string[],
) => {
  const [users, providers] = [
    people.length === 0
      ? []
      : await k
          .selectFrom('User')
          .select(['id', 'displayName as name'])
          .where('tenantId', '=', tenantId)
          .where((eb) => eb('id', '=', eb.fn.any(eb.val([...people]))))
          .execute(),
    doors.length === 0
      ? []
      : await k
          .selectFrom('AuthProvider')
          .select(['id', 'name'])
          .where('tenantId', '=', tenantId)
          .where((eb) => eb('id', '=', eb.fn.any(eb.val([...doors]))))
          .execute(),
  ]
  return { users, providers }
}

/** how many attempts there were on each day, and how many of them were refused */
export const signInsByDay = async (k: Db, scope: SignInScope, days: readonly number[]) => {
  const { rows } = await sql<{ day: number; many: number; failed: number }>`
    select width_bucket(extract(epoch from a.at_)::float8, ${days.map((at) => at / 1000)}::float8[]) - 1 as day,
           count(*)::int as many,
           count(*) filter (where not a.went)::int as failed
      from (${attemptsIn(k, scope).select([
        'e.occurredAt as at_',
        sql<boolean>`${sql.ref('e.outcome')} = 'success'`.as('went'),
      ])}) a
     group by 1`.execute(k)
  const of = new Map(rows.map((row) => [row.day, row]))
  return Array.from({ length: days.length - 1 }, (_, day) => ({
    many: of.get(day)?.many ?? 0,
    failed: of.get(day)?.failed ?? 0,
  }))
}
