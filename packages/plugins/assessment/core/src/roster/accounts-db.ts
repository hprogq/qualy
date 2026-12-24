import { Effect } from 'effect'
import { type OrderByModifiers, type RawBuilder, sql } from 'kysely'
import { likeContains } from '@qualy/api-kit/schema'
import { staffReachOver } from '../access/db.ts'
import { db, uuids } from '../db/sql.ts'
import { participantSelection, toParticipantRow } from './db.ts'

// The roster as a list of accounts: what everybody filed, and what of it still
// wants looking at.

//
// The results page walks the roster by page number, and each row carries
// what that person's claims are waiting on. Counted in sql and only for the
// people on the page: the reader here reads every claim of everybody listed
// (roster administration, or re-determination over them), so the counts say
// nothing the rows behind them would not.

/** one claim, as what it is waiting on */
export interface RosterFilings {
  /** under a first review, or waiting for somebody to be able to take it */
  readonly inReview: number
  /** a round paused to ask its author for more */
  readonly toSupplement: number
  /** a settled claim an appeal or a re-examination is running on */
  readonly reconsidering: number
  /** sent back to its author */
  readonly toRevise: number
  /** a round nobody can take, whichever of the above it belongs to */
  readonly blocked: number
}

export type RosterAttention = keyof RosterFilings

export type RosterOrder = 'unit' | 'name' | 'business-no'

export interface RosterAccountsFilter {
  readonly status?: 'active' | 'excluded'
  /** a name or a business number */
  readonly q?: string
  /** admitted from these units: the anchor itself, or anywhere under it */
  readonly orgNodeIds?: readonly string[]
  readonly orgScope?: 'self' | 'subtree'
  /** only the people with at least one claim waiting on this, or on anything */
  readonly attention?: RosterAttention | 'any'
  readonly reach?: { userId: string; permissionCode: string | readonly string[] }
}

/** the states of a round that has not finished */
const OPEN_ROUND_STATES = ['active', 'blocked', 'awaiting_supplement'] as const

/** which open-round states and claim statuses each count reads */
const FILING_SHAPES: Record<
  RosterAttention,
  { readonly statuses: readonly string[] | null; readonly rounds: readonly string[] | null }
> = {
  inReview: { statuses: ['in_review'], rounds: ['active', 'blocked'] },
  toSupplement: { statuses: null, rounds: ['awaiting_supplement'] },
  reconsidering: { statuses: ['approved', 'rejected'], rounds: ['active', 'blocked'] },
  toRevise: { statuses: ['needs_revision'], rounds: null },
  blocked: { statuses: null, rounds: ['blocked'] },
}

const rosterAccountsQuery = (
  k: Parameters<Parameters<typeof db.query>[0]>[0],
  tenantId: string,
  batchId: string,
  filter: RosterAccountsFilter,
) => {
  let query = participantSelection(k)
    .where('BatchParticipant.tenantId', '=', tenantId)
    .where('BatchParticipant.batchId', '=', batchId)
  if (filter.status !== undefined) {
    query = query.where('BatchParticipant.status', '=', filter.status)
  }
  const needle = filter.q?.trim() ?? ''
  if (needle !== '') {
    query = query.where((eb) =>
      eb.or([
        eb('u.displayName', 'ilike', likeContains(needle)),
        eb('u.businessNo', 'ilike', likeContains(needle)),
      ]),
    )
  }
  if (filter.orgNodeIds !== undefined && filter.orgNodeIds.length > 0) {
    const units = [...filter.orgNodeIds]
    // the round's own account of where it drew somebody from, the same
    // lineage its unit tree is built out of: a live node's path would put
    // the filter and the tree in two coordinate systems once a unit moves
    query = query.where((eb) =>
      filter.orgScope === 'self'
        ? eb('BatchParticipant.assessmentAnchorNodeId', '=', eb.fn.any(uuids(units)))
        : sql<boolean>`exists (
            select 1 from jsonb_array_elements(${eb.ref('BatchParticipant.anchorLineage')}) as step
             where (step.value ->> 'nodeId')::uuid = any(${units}::uuid[])
          )`,
    )
  }
  if (filter.reach !== undefined) {
    const reach = filter.reach
    query = query.where((eb) =>
      staffReachOver({
        tenantId,
        batchId,
        userId: reach.userId,
        permissionCode: reach.permissionCode,
        anchorNodeId: eb.ref('BatchParticipant.assessmentAnchorNodeId'),
        anchorPath: eb.ref('BatchParticipant.anchorPath'),
      }),
    )
  }
  if (filter.attention !== undefined) {
    // anything at all is every shape a row counts, so the list holds exactly
    // the people whose row shows a count
    const shapes =
      filter.attention === 'any' ? Object.values(FILING_SHAPES) : [FILING_SHAPES[filter.attention]]
    query = query.where((eb) =>
      eb.or(
        shapes.map(({ statuses, rounds }) => {
          let claims = eb
            .selectFrom('Entry as e')
            .select(eb.lit(1).as('one'))
            .whereRef('e.tenantId', '=', 'BatchParticipant.tenantId')
            .whereRef('e.participantId', '=', 'BatchParticipant.id')
          if (statuses !== null) claims = claims.where('e.status', 'in', [...statuses])
          if (rounds !== null) {
            claims = claims.where((inner) =>
              inner.exists(
                inner
                  .selectFrom('ReviewInstance as ri')
                  .select(inner.lit(1).as('one'))
                  .whereRef('ri.tenantId', '=', 'e.tenantId')
                  .whereRef('ri.entryId', '=', 'e.id')
                  .where('ri.state', 'in', [...rounds]),
              ),
            )
          }
          return eb.exists(claims)
        }),
      ),
    )
  }
  return query
}

/**
 * Each order's keys, said once for the page and for a person's place on it:
 * a place counted in any other order would name a page that does not hold
 * them. The membership id comes last in every one, so the order is total.
 */
const ROSTER_ORDER: Record<
  RosterOrder,
  readonly (readonly [
    'u.displayName' | 'u.businessNo' | 'BatchParticipant.id' | RawBuilder<unknown>,
    OrderByModifiers,
  ])[]
> = {
  name: [
    ['u.displayName', 'asc'],
    ['BatchParticipant.id', 'asc'],
  ],
  'business-no': [
    ['u.businessNo', (by) => by.asc().nullsLast()],
    ['BatchParticipant.id', 'asc'],
  ],
  // by unit, the people of one unit are in name order: in the order they
  // were admitted they read as no order
  unit: [
    [sql`batch_participants.anchor_path`, 'asc'],
    ['u.displayName', 'asc'],
    ['BatchParticipant.id', 'asc'],
  ],
}

/**
 * One page of the roster, by page number, and how many the filter matches.
 *
 * Ordered by a total key (ROSTER_ORDER), so a page cannot shuffle under the
 * reader between two requests for it.
 */
export const rosterAccountsPage = (
  tenantId: string,
  batchId: string,
  filter: RosterAccountsFilter,
  order: RosterOrder,
  window: { offset: number; limit: number },
) =>
  db
    .query((k) => {
      let ordered = rosterAccountsQuery(k, tenantId, batchId, filter)
      for (const [key, direction] of ROSTER_ORDER[order]) ordered = ordered.orderBy(key, direction)
      return ordered.offset(window.offset).limit(window.limit).execute()
    })
    .pipe(
      Effect.map((found) => (found as unknown as Record<string, unknown>[]).map(toParticipantRow)),
    )

/**
 * Where one person stands in the roster the filter matches, counted from
 * one in the page order; null when the filter does not hold them.
 */
export const rosterAccountsRank = (
  tenantId: string,
  batchId: string,
  filter: RosterAccountsFilter,
  order: RosterOrder,
  participantId: string,
) =>
  db
    .query((k) =>
      k
        .selectFrom(
          rosterAccountsQuery(k, tenantId, batchId, filter)
            .clearSelect()
            .select((eb) => [
              'BatchParticipant.id as id',
              eb.fn
                .agg<string>('row_number')
                .over((over) => {
                  let ranked = over
                  for (const [key, direction] of ROSTER_ORDER[order]) {
                    ranked = ranked.orderBy(key, direction)
                  }
                  return ranked
                })
                .as('place'),
            ])
            .as('ranked'),
        )
        .select('ranked.place')
        .where('ranked.id', '=', participantId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row === undefined ? null : Number(row.place))))

/** how many people the same filter matches, across every page */
export const rosterAccountsTotal = (
  tenantId: string,
  batchId: string,
  filter: RosterAccountsFilter,
) =>
  db
    .query((k) =>
      k
        .selectFrom(rosterAccountsQuery(k, tenantId, batchId, filter).as('matched'))
        .select((eb) => eb.fn.countAll<string>().as('total'))
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => Number(row?.total ?? 0)))

/**
 * What each of these people's claims is waiting on, one count per kind.
 *
 * A claim is counted under every kind it matches: a blocked round is also
 * under review, and "blocked" is said beside that rather than instead of it.
 */
export const rosterFilingsOf = (
  tenantId: string,
  batchId: string,
  participantIds: readonly string[],
) =>
  participantIds.length === 0
    ? Effect.succeed(new Map<string, RosterFilings>())
    : db
        .query((k) =>
          k
            .selectFrom('Entry as e')
            .leftJoin('ReviewInstance as ri', (join) =>
              join
                .onRef('ri.tenantId', '=', 'e.tenantId')
                .onRef('ri.entryId', '=', 'e.id')
                .on('ri.state', 'in', [...OPEN_ROUND_STATES]),
            )
            .select(['e.participantId', 'e.status', 'ri.state'])
            .select((eb) => eb.fn.countAll<string>().as('total'))
            .where('e.tenantId', '=', tenantId)
            .where('e.batchId', '=', batchId)
            .where('e.participantId', 'in', [...participantIds])
            .groupBy(['e.participantId', 'e.status', 'ri.state'])
            .execute(),
        )
        .pipe(
          Effect.map((rows): ReadonlyMap<string, RosterFilings> => {
            const counts = new Map<string, Record<RosterAttention, number>>()
            for (const row of rows) {
              const held = counts.get(row.participantId) ?? {
                inReview: 0,
                toSupplement: 0,
                reconsidering: 0,
                toRevise: 0,
                blocked: 0,
              }
              for (const [kind, shape] of Object.entries(FILING_SHAPES) as [
                RosterAttention,
                (typeof FILING_SHAPES)[RosterAttention],
              ][]) {
                const status = shape.statuses === null || shape.statuses.includes(row.status)
                const round =
                  shape.rounds === null || (row.state !== null && shape.rounds.includes(row.state))
                if (status && round) held[kind] += Number(row.total)
              }
              counts.set(row.participantId, held)
            }
            return counts
          }),
        )
