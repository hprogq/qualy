import { Effect } from 'effect'
import { sql } from 'kysely'
import { likeContains } from '@qualy/api-kit/schema'
import { type AuthorizationScope, scopeCoverage } from '@qualy/rbac-contract'
import { db, epoch, msOrNull, uuids } from '../db/sql.ts'
import type { Query } from '../review/rounds-db.ts'

// Whoever a round's roster could still take: the people its administrator
// manages, wherever the organization has them now, beside whether they are on
// the roster already or were taken off it.

/** everybody whoever holds this scope could put on a roster, with how each stands to it */
const manageable = (k: Query, tenantId: string, batchId: string, held: AuthorizationScope) =>
  k
    .selectFrom('User as u')
    .innerJoin('OrgNode as n', (join) =>
      join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
    )
    .leftJoin('BatchParticipant as bp', (join) =>
      join
        .onRef('bp.tenantId', '=', 'u.tenantId')
        .onRef('bp.userId', '=', 'u.id')
        .on('bp.batchId', '=', batchId),
    )
    .where('u.tenantId', '=', tenantId)
    .where('u.enabled', '=', true)
    .where('u.deletedAt', 'is', null)
    // inside the caller's own reach, not merely under a node they may act at:
    // authority at a college held with self coverage does not reach the
    // classes beneath it
    .where((eb) =>
      scopeCoverage(held, {
        id: eb.ref('n.id'),
        tenantId: eb.ref('n.tenantId'),
        path: eb.ref('n.path'),
      }),
    )

/** a unit whose people are added: those who stand at it, and everybody below it where it is whole */
export interface ChosenUnit {
  readonly unitId: string
  readonly whole: boolean
}

/**
 * The people one choice of units would add: everybody there of one of these
 * kinds the roster has never had, but those left out by name. Somebody taken
 * off it comes back only by being named.
 *
 * Asked again by the write, which is the one that decides, so a person who
 * arrives after it was looked at is simply not in it.
 */
export const freeAt = (
  tenantId: string,
  batchId: string,
  chosen: {
    readonly units: readonly ChosenUnit[]
    readonly userTypeIds: readonly string[]
    readonly except?: readonly string[] | undefined
  },
  held: AuthorizationScope,
) =>
  db.query((k) =>
    manageable(k, tenantId, batchId, held)
      .select(['u.id as userId', 'n.id as nodeId'])
      .where('bp.id', 'is', null)
      .where((eb) => eb('u.userTypeId', '=', eb.fn.any(uuids(chosen.userTypeIds))))
      .where((eb) => eb.not(eb('u.id', '=', eb.fn.any(uuids(chosen.except ?? [])))))
      .where((eb) =>
        eb.or([
          eb(
            'n.id',
            '=',
            eb.fn.any(uuids(chosen.units.flatMap(({ unitId, whole }) => (whole ? [] : [unitId])))),
          ),
          eb.exists(
            eb
              .selectFrom('OrgNode as over')
              .select('over.id')
              .whereRef('over.tenantId', '=', 'n.tenantId')
              .where(
                'over.id',
                '=',
                eb.fn.any(
                  uuids(chosen.units.flatMap(({ unitId, whole }) => (whole ? [unitId] : []))),
                ),
              )
              // ltree containment, PostgreSQL's own operator
              .where(sql<boolean>`n.path <@ over.path`),
          ),
        ]),
      )
      .orderBy('u.id')
      .execute(),
  )

/** where some people stand now, and whether they can be put on a roster by whoever holds this scope */
export const livePositionsOf = (
  tenantId: string,
  userIds: readonly string[],
  held: AuthorizationScope,
) =>
  db
    .query((k) =>
      k
        .selectFrom('User as u')
        .innerJoin('OrgNode as n', (join) =>
          join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
        )
        .select((eb) => [
          'u.id as userId',
          'n.id as nodeId',
          'u.enabled as enabled',
          scopeCoverage(held, {
            id: eb.ref('n.id'),
            tenantId: eb.ref('n.tenantId'),
            path: eb.ref('n.path'),
          }).as('within'),
        ])
        .where('u.tenantId', '=', tenantId)
        .where('u.deletedAt', 'is', null)
        .where((eb) => eb('u.id', '=', eb.fn.any(uuids(userIds))))
        .execute(),
    )
    .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.userId, row]))))

/** how many people of one kind stand at a unit itself, by how each stands to the roster */
export interface SourceCount {
  readonly unitId: string
  readonly userTypeId: string
  readonly free: number
  readonly gone: number
  readonly inside: number
}

/** where the people who could be added are, unit by unit and kind by kind */
export const sourceCounts = (tenantId: string, batchId: string, held: AuthorizationScope) =>
  db.query((k) =>
    manageable(k, tenantId, batchId, held)
      .select([
        'n.id as unitId',
        sql<string>`u.user_type_id`.as('userTypeId'),
        sql<number>`(count(*) filter (where bp.id is null))::int`.as('free'),
        sql<number>`(count(*) filter (where bp.status = 'excluded'))::int`.as('gone'),
        sql<number>`(count(*) filter (where bp.status = 'active'))::int`.as('inside'),
      ])
      .groupBy(['n.id', 'u.userTypeId'])
      .execute(),
  )

/** the units these are and those above them, with the kind of each */
export const unitsAbove = (tenantId: string, unitIds: readonly string[]) =>
  unitIds.length === 0
    ? Effect.succeed([])
    : db.query((k) =>
        k
          .selectFrom('OrgNode as above')
          .select([
            'above.id',
            'above.name',
            'above.parentId',
            'above.sortOrder',
            'above.orgTypeId',
          ])
          .where('above.tenantId', '=', tenantId)
          .where((eb) =>
            eb.exists(
              eb
                .selectFrom('OrgNode as unit')
                .select('unit.id')
                .whereRef('unit.tenantId', '=', 'above.tenantId')
                .where((of) => of('unit.id', '=', of.fn.any(uuids(unitIds))))
                .where(sql<boolean>`unit.path <@ above.path`),
            ),
          )
          .execute(),
      )

/** the kinds of person there are */
export const personTypes = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('UserType')
      .select(['id', 'name', 'isSystem'])
      .where('tenantId', '=', tenantId)
      .orderBy('name')
      .orderBy('id')
      .execute(),
  )

/** how somebody stands to a roster */
export type StandsAs = 'free' | 'gone' | 'inside'

export interface CandidateRow {
  readonly userId: string
  readonly name: string
  readonly businessNo: string | null
  readonly unitId: string
  readonly unitName: string
  readonly userTypeId: string
  readonly stands: StandsAs
  /** when they were taken off the roster and why, for somebody who was */
  readonly removedAt: number | null
  readonly reason: string | null
}

/** which of the people who could be added somebody is looking at */
export interface CandidatesSought {
  /** everybody at this unit and below it */
  readonly unitId?: string | undefined
  readonly search?: string | undefined
  readonly numbers?: readonly string[] | undefined
  /** of these kinds only; of any where none is said */
  readonly userTypeIds?: readonly string[] | undefined
  readonly stands: readonly StandsAs[]
}

const candidates = (
  k: Query,
  tenantId: string,
  batchId: string,
  held: AuthorizationScope,
  sought: CandidatesSought,
) => {
  const words = sought.search?.trim() ?? ''
  return manageable(k, tenantId, batchId, held)
    .$if(sought.userTypeIds !== undefined, (query) =>
      query.where((eb) => eb('u.userTypeId', '=', eb.fn.any(uuids(sought.userTypeIds!)))),
    )
    .$if(sought.numbers !== undefined, (query) =>
      query.where((eb) =>
        eb('u.businessNo', '=', eb.fn.any(sql<string[]>`${[...sought.numbers!]}::text[]`)),
      ),
    )
    .$if(words !== '', (query) =>
      query.where((eb) =>
        eb.or([
          eb('u.displayName', 'ilike', likeContains(words)),
          eb('u.businessNo', 'ilike', likeContains(words)),
        ]),
      ),
    )
    .$if(sought.unitId !== undefined, (query) =>
      query.where(
        sql<boolean>`n.path <@ (select over.path from org_nodes over
          where over.tenant_id = n.tenant_id and over.id = ${sought.unitId}::uuid)`,
      ),
    )
    .where(
      sql<boolean>`(case when bp.id is null then 'free' when bp.status = 'active' then 'inside' else 'gone' end)
        = any(${[...sought.stands]}::text[])`,
    )
}

/** the first of them, by number */
export const candidatesFound = (
  tenantId: string,
  batchId: string,
  held: AuthorizationScope,
  sought: CandidatesSought,
  limit: number,
) =>
  db
    .query((k) =>
      candidates(k, tenantId, batchId, held, sought)
        .select([
          'u.id as whoId',
          'u.displayName as calledName',
          'u.businessNo as calledNumber',
          'n.id as standsAt',
          'n.name as standsIn',
          sql<string>`u.user_type_id`.as('kindOf'),
          'bp.status as onRoster',
          epoch('bp.excluded_at').as('goneMs'),
          'bp.exclusionReason as why',
        ])
        .orderBy('u.businessNo', (order) => order.asc().nullsLast())
        .orderBy('u.displayName')
        .orderBy('u.id')
        .limit(limit)
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): CandidateRow => ({
          userId: row.whoId,
          name: row.calledName,
          businessNo: row.calledNumber ?? null,
          unitId: row.standsAt,
          unitName: row.standsIn,
          userTypeId: row.kindOf,
          stands: row.onRoster == null ? 'free' : row.onRoster === 'active' ? 'inside' : 'gone',
          removedAt: row.onRoster === 'excluded' ? msOrNull(row.goneMs) : null,
          reason: row.onRoster === 'excluded' ? (row.why ?? null) : null,
        })),
      ),
    )

export const candidateCount = (
  tenantId: string,
  batchId: string,
  held: AuthorizationScope,
  sought: CandidatesSought,
) =>
  db
    .query((k) =>
      candidates(k, tenantId, batchId, held, sought)
        .select(sql<number>`count(*)::int`.as('many'))
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map(({ many }) => many))

export interface CandidateFilter {
  readonly q?: string
  readonly orgNodeId?: string
  readonly orgScope?: 'self' | 'subtree'
  readonly userTypeId?: string
}

/**
 * People a roster administrator could add, as the add dialog pages them.
 *
 * The same population the write admits: enabled people standing somewhere
 * the reader's own management covers (`admit` asks `canAt` of each), so the
 * list offers nobody the write would refuse for being out of reach. Whether
 * they are on this roster already rides along, for the picker to say so.
 */
const candidatesQuery = (
  k: Parameters<Parameters<typeof db.query>[0]>[0],
  tenantId: string,
  batchId: string,
  held: AuthorizationScope,
  filter: CandidateFilter,
) => {
  let query = k
    .selectFrom('User as u')
    .innerJoin('OrgNode as n', (join) =>
      join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
    )
    .leftJoin('UserType as ut', (join) =>
      join.onRef('ut.tenantId', '=', 'u.tenantId').onRef('ut.id', '=', 'u.userTypeId'),
    )
    .leftJoin('BatchParticipant as bp', (join) =>
      join
        .onRef('bp.tenantId', '=', 'u.tenantId')
        .onRef('bp.userId', '=', 'u.id')
        .on('bp.batchId', '=', batchId),
    )
    .where('u.tenantId', '=', tenantId)
    .where('u.enabled', '=', true)
    .where('u.deletedAt', 'is', null)
    .where((eb) =>
      scopeCoverage(held, {
        id: eb.ref('n.id'),
        tenantId: eb.ref('n.tenantId'),
        path: eb.ref('n.path'),
      }),
    )
  const needle = filter.q?.trim() ?? ''
  if (needle !== '') {
    query = query.where((eb) =>
      eb.or([
        eb('u.displayName', 'ilike', likeContains(needle)),
        eb('u.businessNo', 'ilike', likeContains(needle)),
      ]),
    )
  }
  if (filter.userTypeId !== undefined) query = query.where('u.userTypeId', '=', filter.userTypeId)
  const at = filter.orgNodeId
  if (at !== undefined) {
    query =
      filter.orgScope === 'self'
        ? query.where('n.id', '=', at)
        : query.where((eb) =>
            eb.exists(
              eb
                .selectFrom('OrgNode as scope')
                .select(eb.lit(1).as('one'))
                .whereRef('scope.tenantId', '=', 'n.tenantId')
                .where('scope.id', '=', at)
                .where(sql<boolean>`n.path <@ scope.path`),
            ),
          )
  }
  return query
}

export const participantCandidatesPage = (
  tenantId: string,
  batchId: string,
  held: AuthorizationScope,
  filter: CandidateFilter,
  window: { offset: number; limit: number },
) =>
  db.query((k) =>
    candidatesQuery(k, tenantId, batchId, held, filter)
      .select([
        'u.id as userId',
        'u.displayName',
        'u.businessNo',
        'ut.name as userTypeName',
        'n.id as orgNodeId',
        'bp.status as roster',
      ])
      .orderBy('u.displayName')
      .orderBy('u.id')
      .offset(window.offset)
      .limit(window.limit)
      .execute(),
  )

export const participantCandidatesTotal = (
  tenantId: string,
  batchId: string,
  held: AuthorizationScope,
  filter: CandidateFilter,
) =>
  db
    .query((k) =>
      candidatesQuery(k, tenantId, batchId, held, filter)
        .select((eb) => eb.fn.countAll<string>().as('total'))
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => Number(row?.total ?? 0)))
