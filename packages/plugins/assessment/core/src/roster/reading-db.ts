import { Effect } from 'effect'
import { sql } from 'kysely'
import { type AuthorizationScope, scopeCoverage } from '@qualy/rbac-contract'
import { staffReachOver } from '../access/db.ts'
import { db, epoch, msOf, msOrNull, uuids } from '../db/sql.ts'
import type { Query } from '../review/rounds-db.ts'
import {
  type Membership,
  type MemberScope,
  membersIn,
  type PeopleScope,
  peopleIn,
} from './table-db.ts'

// What is said beside a list of the people on a roster: what kinds of person
// they are, how many were taken off it, and why a number that was looked for
// is not on it.

/** the kinds of person on the roster, as the round has them, with how many are of each */
export const typesOn = (scope: MemberScope) =>
  db.query((k) =>
    membersIn(k, scope, 'active')
      .innerJoin('UserType as ut', (join) =>
        join.onRef('ut.tenantId', '=', 'bp.tenantId').onRef('ut.id', '=', 'bp.userTypeId'),
      )
      .select(['ut.id as id', 'ut.name as name', sql<number>`count(*)::int`.as('many')])
      .groupBy(['ut.id', 'ut.name'])
      .orderBy('ut.name')
      .orderBy('ut.id')
      .execute(),
  )

/** whether anything was ever handed in or put on record in a round */
export const anyOnRecord = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('lastSubmittedRevisionId', 'is not', null)
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/** the people of these places who are on the roster, or these by name whether or not they still are */
export const peopleUnder = (
  scope: MemberScope,
  asked: { readonly places: readonly string[] } | { readonly only: readonly string[] },
) =>
  db
    .query((k) => {
      const of = (status: Membership) => membersIn(k, scope, status).select('bp.id as whoId')
      return 'only' in asked
        ? of('active')
            .where((eb) => eb('bp.id', '=', eb.fn.any(uuids(asked.only))))
            .unionAll(of('excluded').where((eb) => eb('bp.id', '=', eb.fn.any(uuids(asked.only)))))
            .execute()
        : of('active')
            .where(sql<boolean>`bp.anchor_path = any(${asked.places}::ltree[])`)
            .execute()
    })
    .pipe(Effect.map((rows) => rows.map(({ whoId }) => whoId)))

/** which of these people were taken off the roster, and when */
export const removedAmong = (tenantId: string, batchId: string, ids: readonly string[]) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant')
        .select(['id', epoch('excluded_at').as('goneMs')])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('status', '=', 'excluded')
        .where((eb) => eb('id', '=', eb.fn.any(uuids(ids))))
        .execute(),
    )
    .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.id, msOf(row.goneMs)]))))

/** of the people somebody is looking for, those taken off the roster */
const removedIn = (k: Query, scope: PeopleScope, under: readonly string[] | null) =>
  peopleIn(k, scope, 'excluded').$if(under !== null, (query) =>
    query.where(sql<boolean>`bp.anchor_path = any(${under}::ltree[])`),
  )

/** how many they are */
export const removedCount = (scope: PeopleScope, under: readonly string[] | null) =>
  db
    .query((k) =>
      removedIn(k, scope, under)
        .select(sql<number>`count(*)::int`.as('many'))
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map(({ many }) => many))

/** somebody who was taken off the roster, by whom and why */
export interface RemovedRow {
  readonly participantId: string
  readonly name: string
  readonly businessNo: string | null
  readonly unitName: string | null
  readonly removedAt: number
  readonly byName: string | null
  readonly reason: string | null
}

/** a page of them, whoever left last first */
export const removedPage = (
  scope: PeopleScope,
  under: readonly string[] | null,
  window: { readonly offset: number; readonly limit: number },
) =>
  db
    .query((k) =>
      removedIn(k, scope, under)
        .leftJoin('OrgNode as un', (join) =>
          join
            .onRef('un.tenantId', '=', 'bp.tenantId')
            .onRef('un.id', '=', 'bp.assessmentAnchorNodeId'),
        )
        .leftJoin('User as who', (join) =>
          join.onRef('who.tenantId', '=', 'bp.tenantId').onRef('who.id', '=', 'bp.excludedBy'),
        )
        .select([
          'bp.id as whoId',
          'su.displayName as called',
          'su.businessNo as numbered',
          'un.name as standsIn',
          epoch('bp.excluded_at').as('goneMs'),
          'who.displayName as by',
          'bp.exclusionReason as why',
        ])
        .orderBy('bp.excludedAt', 'desc')
        .orderBy('su.businessNo', (order) => order.asc().nullsLast())
        .orderBy('bp.id')
        .offset(window.offset)
        .limit(window.limit)
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): RemovedRow => ({
          participantId: row.whoId,
          name: row.called,
          businessNo: row.numbered ?? null,
          unitName: row.standsIn ?? null,
          removedAt: msOf(row.goneMs),
          byName: row.by ?? null,
          reason: row.why ?? null,
        })),
      ),
    )

/** a number somebody looked for that is on no line of the roster, and as much of why as they may know */
export interface MissingNumber {
  readonly number: string
  /** whose it is; null where nobody they may know of has it */
  readonly name: string | null
  /** when they were taken off the roster; null where they never were on it */
  readonly removedAt: number | null
  /** where they stand, for somebody who could be added */
  readonly unitName: string | null
}

/**
 * Which of these numbers are nobody's on the roster. Somebody taken off it is
 * told to whoever reads them there, and somebody who was never on it to
 * whoever could add them; of any other number nothing is said but that, so
 * that one beyond the reader is not told from one that does not exist.
 */
export const missingNumbers = (
  scope: PeopleScope,
  /** where the reader may add people from; null for whoever may add nobody */
  adds: AuthorizationScope | null,
) =>
  scope.numbers.length === 0
    ? Effect.succeed([])
    : db
        .query((k) =>
          k
            .selectFrom(
              sql<{ number: string; at: number }>`(select * from unnest(${scope.numbers}::text[])
                with ordinality as t (number, at))`.as('asked'),
            )
            .leftJoin('User as u', (join) =>
              join
                .on('u.tenantId', '=', scope.tenantId)
                .onRef('u.businessNo', '=', 'asked.number')
                .on('u.deletedAt', 'is', null),
            )
            .leftJoin('OrgNode as n', (join) =>
              join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
            )
            .leftJoin('BatchParticipant as bp', (join) =>
              join
                .onRef('bp.tenantId', '=', 'u.tenantId')
                .onRef('bp.userId', '=', 'u.id')
                .on('bp.batchId', '=', scope.batchId),
            )
            .select((eb) => {
              const read =
                scope.reach === undefined
                  ? eb.val(true)
                  : staffReachOver({
                      tenantId: scope.tenantId,
                      batchId: scope.batchId,
                      userId: scope.reach.userId,
                      permissionCode: scope.reach.permissionCode,
                      anchorNodeId: eb.ref('bp.assessmentAnchorNodeId').$notNull(),
                      anchorPath: eb.ref('bp.anchorPath').$notNull(),
                    })
              const added =
                adds === null
                  ? eb.val(false)
                  : eb.and([
                      eb('u.enabled', '=', true),
                      scopeCoverage(adds, {
                        id: eb.ref('n.id').$notNull(),
                        tenantId: eb.ref('n.tenantId').$notNull(),
                        path: eb.ref('n.path').$notNull(),
                      }),
                    ])
              return [
                'asked.number as looked',
                'u.displayName as called',
                'n.name as standsIn',
                epoch('bp.excluded_at').as('goneMs'),
                sql<boolean>`coalesce(bp.status = 'active' and (${read}), false)`.as('here'),
                sql<boolean>`coalesce(bp.status = 'excluded' and (${read}), false)`.as('gone'),
                sql<boolean>`coalesce(bp.id is null and (${added}), false)`.as('elsewhere'),
              ]
            })
            .orderBy('asked.at')
            .execute(),
        )
        .pipe(
          Effect.map((rows) =>
            rows.flatMap((row): readonly MissingNumber[] =>
              row.here
                ? []
                : [
                    {
                      number: row.looked,
                      name: row.gone || row.elsewhere ? (row.called ?? null) : null,
                      removedAt: row.gone ? msOrNull(row.goneMs) : null,
                      unitName: row.elsewhere ? (row.standsIn ?? null) : null,
                    },
                  ],
            ),
          ),
        )
