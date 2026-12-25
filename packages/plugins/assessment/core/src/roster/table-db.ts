import { Effect } from 'effect'
import { type RawBuilder, sql } from 'kysely'
import { likeContains } from '@qualy/api-kit/schema'
import { staffReachOver } from '../access/db.ts'
import type { Narrowing, TableOrder } from '../claims-table/columns.ts'
import { inWrittenOrder } from '../claims-table/planning.ts'
import { readClaimsTable, type StandingColumn } from '../claims-table/read-db.ts'
import { db, epoch, msOf, msOrNull, uuids } from '../db/sql.ts'
import type { Query } from '../review/rounds-db.ts'
import { WAITS_FROM } from '../review/walk.ts'
import { claimsIn, HANDED_IN, type Reach, STANDING_AS } from '../round-claims/claims-db.ts'
import type { Standings, TopGroup } from '../scoring/standings.ts'
import { groupColumn, PROGRESS, type Progress } from './progress.ts'

// The people on a roster as a table: who they are and where they stand, what
// they handed in and how far that has got, and what they come to.
//
// The same table a round's claims are read as (claims-table/read-db.ts), a
// person to a row. What somebody comes to is no fact of the database's: it is
// worked out beside it (scoring/standings.ts) and joined in by the person.

/** the people of a round somebody reads: all of them where no reach is given */
export interface MemberScope {
  readonly tenantId: string
  readonly batchId: string
  readonly reach: Reach | undefined
}

export interface PeopleScope extends MemberScope {
  readonly search: string
  /** the units the words looked for name, with whatever is below them */
  readonly named: readonly string[]
  /** only the people with these numbers */
  readonly numbers: readonly string[]
}

/** on the roster now, or taken off it */
export type Membership = 'active' | 'excluded'

/** the people of a round a scope reaches */
export const membersIn = (k: Query, scope: MemberScope, status: Membership) =>
  k
    .selectFrom('BatchParticipant as bp')
    .innerJoin('User as su', (join) =>
      join.onRef('su.tenantId', '=', 'bp.tenantId').onRef('su.id', '=', 'bp.userId'),
    )
    .where('bp.tenantId', '=', scope.tenantId)
    .where('bp.batchId', '=', scope.batchId)
    .where('bp.status', '=', status)
    .$if(scope.reach !== undefined, (query) =>
      query.where((eb) =>
        staffReachOver({
          tenantId: scope.tenantId,
          batchId: scope.batchId,
          userId: scope.reach!.userId,
          permissionCode: scope.reach!.permissionCode,
          anchorNodeId: eb.ref('bp.assessmentAnchorNodeId'),
          anchorPath: eb.ref('bp.anchorPath'),
        }),
      ),
    )

/** and of those the ones somebody is looking for */
export const peopleIn = (k: Query, scope: PeopleScope, status: Membership = 'active') =>
  membersIn(k, scope, status)
    .$if(scope.numbers.length > 0, (query) =>
      query.where((eb) =>
        eb('su.businessNo', '=', eb.fn.any(sql<string[]>`${scope.numbers}::text[]`)),
      ),
    )
    .$if(scope.search !== '', (query) =>
      query.where((eb) => {
        const pattern = likeContains(scope.search)
        return eb.or([
          eb('su.displayName', 'ilike', pattern),
          eb('su.businessNo', 'ilike', pattern),
          eb('bp.assessmentAnchorNodeId', '=', eb.fn.any(uuids(scope.named))),
        ])
      }),
    )

/** where the people of a round stand, and how many at each place */
export const placesOf = (scope: MemberScope, status: Membership = 'active') =>
  db.query((k) =>
    membersIn(k, scope, status)
      .select((eb) => [
        eb.cast<string>('bp.anchorPath', 'text').as('place'),
        sql<number>`count(*)::int`.as('many'),
      ])
      .groupBy('bp.anchorPath')
      .execute(),
  )

/** how many of somebody's claims stand in a way */
const inState = (state: string) =>
  sql<number>`(count(*) filter (where ${STANDING_AS} = ${state}))::int`

/**
 * What everybody has handed in themselves, and how far it has got. What the
 * office recorded about them is no filing of theirs, and is not counted.
 */
const handedIn = (k: Query, tenantId: string, batchId: string, people: readonly string[]) =>
  claimsIn(k, {
    tenantId,
    batchId,
    reach: undefined,
    itemId: null,
    // somebody asked about by name is told of also after they left
    former: people.length > 0,
    people,
    search: '',
  })
    .where('e.source', 'not in', ['record', 'import'])
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom('ReviewInstance as fi')
          .select('fi.createdAt as at')
          .whereRef('fi.tenantId', '=', 'e.tenantId')
          .whereRef('fi.entryId', '=', 'e.id')
          .whereRef('fi.revisionId', '=', 'er.id')
          .orderBy('fi.roundNo')
          .limit(1)
          .as('sent'),
      (join) => join.onTrue(),
    )
    .leftJoin('ReviewSupplementRequest as ask', (join) =>
      join
        .onRef('ask.tenantId', '=', 'ri.tenantId')
        .onRef('ask.reviewInstanceId', '=', 'ri.id')
        .on('ask.status', '=', 'open'),
    )
    // since when its step has been the one to act (review/walk.ts), for the
    // few that stand at one
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom('ReviewEvent as re')
          .select('re.createdAt as at')
          .whereRef('re.tenantId', '=', 'ri.tenantId')
          .whereRef('re.reviewInstanceId', '=', 'ri.id')
          .where('re.kind', 'in', [...WAITS_FROM])
          .where('ri.state', 'in', ['active', 'blocked'])
          .orderBy('re.createdAt', 'desc')
          .limit(1)
          .as('heard'),
      (join) => join.onTrue(),
    )
    .select([
      'e.participantId as whose',
      sql<number>`count(*)::int`.as('claimed'),
      inState('stuck').as('halted'),
      inState('owner').as('owned'),
      inState('review').as('judged_now'),
      inState('refused').as('turned_down'),
      inState('settled').as('let_through'),
      sql<Date>`max(${HANDED_IN})`.as('latest'),
      sql<Date | null>`min(coalesce(ask.due_at, e.revise_by)) filter (where ${STANDING_AS} = 'owner')`.as(
        'due_first',
      ),
      sql<Date | null>`min(coalesce(heard.at, ri.created_at)) filter (where ${STANDING_AS} in ('stuck', 'review'))`.as(
        'waits_from',
      ),
    ])
    .groupBy('e.participantId')

const PROGRESS_AS = sql<Progress>`case
  when did.halted > 0 then 'stuck'
  when did.owned > 0 then 'owner'
  when did.judged_now > 0 then 'review'
  when did.claimed > 0 then 'done'
  else 'none' end`

/** by how much it calls for somebody, then by whose time runs out first or who has waited longest */
const URGENCY = sql<string>`array_position(${[...PROGRESS]}::text[], ${PROGRESS_AS})::text
  || lpad(coalesce(extract(epoch from case ${PROGRESS_AS}
       when 'owner' then did.due_first else did.waits_from end), 99999999999)::bigint::text, 12, '0')`

/** what everybody comes to, as rows to be joined by the person: the total, and then each group's */
const cameTo = (
  standings: Standings | null,
  groups: readonly TopGroup[],
): RawBuilder<{ whose: string; figures: number[] }> => {
  const people = [...(standings?.people ?? [])]
  const places = groups.map(({ id }) => standings?.groups.findIndex((one) => one.id === id) ?? -1)
  // each a line of figures of its own, which unnest would run together
  const lines = people.map(
    ([, { total, points }]) =>
      `{${[total, ...places.map((at) => points[at] ?? 'NULL')].join(',')}}`,
  )
  return sql`(select whose, line::float8[] as figures
    from unnest(${uuids(people.map(([id]) => id))}, ${lines}::text[]) as t (whose, line))`
}

export interface RosterAsked extends PeopleScope {
  readonly standings: Standings | null
  /** the groups nothing stands above, whose points are columns */
  readonly groups: readonly TopGroup[]
  /** where each unit stands when all of them are read down the page */
  readonly places: ReadonlyMap<string, number>
  /** only the people who stand at one of these places */
  readonly under: readonly string[] | null
  readonly narrowings: readonly Narrowing[]
  readonly order: TableOrder
  readonly page: number
  readonly limit: number
  readonly focus: string | null
}

const standingColumns = (groups: readonly TopGroup[]): readonly StandingColumn[] => [
  { key: 'person', kind: 'person', rank: sql`b.named` },
  { key: 'unit', kind: 'unit', said: sql`b.unit::text`, rank: sql`b.unit_place` },
  { key: 'type', kind: 'choice', said: sql`b.kind_of::text` },
  { key: 'filed', kind: 'number', size: sql`b.claimed::float8` },
  { key: 'state', kind: 'state', said: sql`b.progress`, rank: sql`b.urgency` },
  { key: 'last', kind: 'moment', size: sql`extract(epoch from b.latest)::float8` },
  { key: 'joined', kind: 'moment', size: sql`extract(epoch from b.since)::float8` },
  { key: 'total', kind: 'number', size: sql`b.figures[1]` },
  ...groups.map(({ id }, at) => ({
    key: groupColumn(id),
    kind: 'number' as const,
    size: sql<number | null>`b.figures[${at + 2}::int]`,
  })),
]

/** the columns a roster can be narrowed and put in order by */
export const rosterColumns = (groups: readonly TopGroup[]): readonly string[] =>
  standingColumns(groups).map(({ key }) => key)

/** down the units as they are read, and by number within one */
export const BY_UNIT: TableOrder = { column: 'unit', down: false }

/** a page of the roster, and what its columns hold */
export const rosterPage = (input: RosterAsked) =>
  db.query(async (k) => {
    await inWrittenOrder(k as never)
    const { standings, groups, places, search } = input
    const people = peopleIn(k, input)
      .leftJoin(handedIn(k, input.tenantId, input.batchId, []).as('did'), (join) =>
        join.on(sql<boolean>`did.whose = bp.id`),
      )
      .leftJoin(cameTo(standings, groups).as('come'), (join) =>
        join.on(sql<boolean>`come.whose = bp.id`),
      )
      .leftJoin(
        sql<{ stands_at: string }>`(select * from unnest(
          ${uuids([...places.keys()])}, ${[...places.values()]}::int[]) as t (stands_at, down))`.as(
          'at',
        ),
        (join) => join.on(sql<boolean>`at.stands_at = bp.assessment_anchor_node_id`),
      )
      .select([
        'bp.id as id',
        'bp.id as person',
        'bp.assessmentAnchorNodeId as unit',
        'bp.anchorPath as place',
        'bp.includedAt as since',
        sql<null>`null::uuid`.as('revision'),
        sql<null>`null::jsonb`.as('payload'),
        sql<string>`coalesce(su.business_no, '~') || ' ' || su.display_name`.as('named'),
        // equal units are read by number, so the number belongs to the place;
        // and whoever is called exactly what is looked for stands before all
        sql<string>`case when ${search} in (su.display_name, su.business_no) then '0' else '1' end
          || lpad(coalesce(at.down, 0)::text, 8, '0') || coalesce(su.business_no, '~') || su.display_name`.as(
          'unit_place',
        ),
        'bp.userTypeId as kind_of',
        sql<number>`coalesce(did.claimed, 0)`.as('claimed'),
        PROGRESS_AS.as('progress'),
        URGENCY.as('urgency'),
        sql<Date | null>`did.latest`.as('latest'),
        sql<number[] | null>`come.figures`.as('figures'),
      ])
    return readClaimsTable(k as never, {
      claims: sql`${people}`,
      standing: standingColumns(groups),
      fields: [],
      narrowings: input.narrowings,
      under: input.under,
      order: input.order,
      page: input.page,
      limit: input.limit,
      focus: input.focus,
    })
  })

/** one person, with everything a line about them says */
export interface RosterRow {
  readonly participantId: string
  readonly userId: string
  readonly name: string
  readonly businessNo: string | null
  readonly unitId: string
  readonly unitName: string | null
  readonly userTypeId: string
  readonly joinedAt: number
  /** how many claims they handed in, and how those stand */
  readonly claims: {
    readonly all: number
    readonly stuck: number
    readonly owner: number
    readonly review: number
    readonly refused: number
    readonly settled: number
  }
  readonly lastAt: number | null
  /** when the first of what waits for them runs out */
  readonly dueAt: number | null
  /** since when the first of what waits for a reviewer has */
  readonly waitingSince: number | null
}

/** some people by id, whether or not they are on the roster now */
export const rosterRowsOf = (tenantId: string, batchId: string, ids: readonly string[]) =>
  ids.length === 0
    ? Effect.succeed(new Map<string, RosterRow>())
    : db
        .query((k) =>
          k
            .selectFrom('BatchParticipant as bp')
            .innerJoin('User as su', (join) =>
              join.onRef('su.tenantId', '=', 'bp.tenantId').onRef('su.id', '=', 'bp.userId'),
            )
            .leftJoin('OrgNode as un', (join) =>
              join
                .onRef('un.tenantId', '=', 'bp.tenantId')
                .onRef('un.id', '=', 'bp.assessmentAnchorNodeId'),
            )
            .leftJoin(handedIn(k, tenantId, batchId, ids).as('did'), (join) =>
              join.on(sql<boolean>`did.whose = bp.id`),
            )
            .select([
              'bp.id as whoId',
              'bp.userId as accountId',
              'su.displayName as calledName',
              'su.businessNo as calledNumber',
              'bp.assessmentAnchorNodeId as standsAt',
              'un.name as standsIn',
              'bp.userTypeId as kindOf',
              epoch('bp.included_at').as('joinedMs'),
              epoch('did.latest').as('lastMs'),
              epoch('did.due_first').as('dueMs'),
              epoch('did.waits_from').as('waitsMs'),
              sql<number>`coalesce(did.claimed, 0)`.as('allOf'),
              sql<number>`coalesce(did.halted, 0)`.as('halted'),
              sql<number>`coalesce(did.owned, 0)`.as('owned'),
              sql<number>`coalesce(did.judged_now, 0)`.as('judgedNow'),
              sql<number>`coalesce(did.turned_down, 0)`.as('turnedDown'),
              sql<number>`coalesce(did.let_through, 0)`.as('letThrough'),
            ])
            .where('bp.tenantId', '=', tenantId)
            .where('bp.batchId', '=', batchId)
            .where((eb) => eb('bp.id', '=', eb.fn.any(uuids(ids))))
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row): readonly [string, RosterRow] => [
                  row.whoId,
                  {
                    participantId: row.whoId,
                    userId: row.accountId,
                    name: row.calledName,
                    businessNo: row.calledNumber ?? null,
                    unitId: row.standsAt,
                    unitName: row.standsIn ?? null,
                    userTypeId: row.kindOf,
                    joinedAt: msOf(row.joinedMs),
                    claims: {
                      all: row.allOf,
                      stuck: row.halted,
                      owner: row.owned,
                      review: row.judgedNow,
                      refused: row.turnedDown,
                      settled: row.letThrough,
                    },
                    lastAt: msOrNull(row.lastMs),
                    dueAt: msOrNull(row.dueMs),
                    waitingSince: msOrNull(row.waitsMs),
                  },
                ]),
              ),
          ),
        )
