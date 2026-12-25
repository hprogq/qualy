import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, epoch, msOf, uuids } from '../db/sql.ts'
import type { ResolvedPolicy, ReviewRoute } from '../review/chain.ts'
import type { WalkEvent } from '../review/walk.ts'

// The rounds of claims as far as their course goes: what each froze when it
// opened, where it stands, and the events that say how it got there.

export interface CourseRound {
  readonly id: string
  readonly entryId: string
  readonly itemId: string
  readonly roundNo: number
  readonly origin: string
  readonly state: string
  readonly outcome: string | null
  readonly policy: ResolvedPolicy
  readonly route: ReviewRoute
  readonly stageId: string
  readonly startedAt: number
}

/**
 * The latest round of each live claim, of one participant or among those
 * named; a claim never sent has none.
 */
export const latestRoundsOf = (
  input: { readonly tenantId: string } & (
    | { readonly batchId: string; readonly participantId: string }
    | { readonly entryIds: readonly string[] }
  ),
) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance as ri')
        .innerJoin('Entry as e', (join) =>
          join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
        )
        .distinctOn('ri.entryId')
        .select([
          'ri.id',
          'ri.entryId',
          'e.itemId',
          'ri.roundNo',
          'ri.origin',
          'ri.state',
          'ri.outcome',
          'ri.effectivePolicy',
          'ri.currentRoute',
          'ri.currentStageId',
        ])
        .select([epoch('ri.created_at').as('startedMs')])
        .where('e.tenantId', '=', input.tenantId)
        .where((eb) =>
          'entryIds' in input
            ? eb('e.id', '=', eb.fn.any(uuids(input.entryIds)))
            : eb.and([
                eb('e.batchId', '=', input.batchId),
                eb('e.participantId', '=', input.participantId),
              ]),
        )
        .where('e.status', '<>', 'voided')
        .orderBy('ri.entryId')
        .orderBy('ri.roundNo', 'desc')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): CourseRound => ({
          id: row.id,
          entryId: row.entryId,
          itemId: row.itemId,
          roundNo: row.roundNo,
          origin: row.origin,
          state: row.state,
          outcome: row.outcome,
          policy: row.effectivePolicy,
          route: row.currentRoute as ReviewRoute,
          stageId: row.currentStageId,
          startedAt: msOf(row.startedMs),
        })),
      ),
    )

/** what each of these rounds has been through, oldest first */
export const courseEventsOf = (tenantId: string, instanceIds: readonly string[]) =>
  instanceIds.length === 0
    ? Effect.succeed(new Map<string, readonly WalkEvent[]>())
    : db
        .query((k) =>
          k
            .selectFrom('ReviewEvent')
            .select(['reviewInstanceId', 'kind', 'route', 'stageId'])
            .select([epoch('created_at').as('atMs')])
            .where('tenantId', '=', tenantId)
            .where('reviewInstanceId', '=', sql<string>`any(${uuids(instanceIds)})`)
            .orderBy('createdAt')
            .orderBy('id')
            .execute(),
        )
        .pipe(
          Effect.map((rows) => {
            const byRound = new Map<string, WalkEvent[]>()
            for (const row of rows) {
              const event: WalkEvent = {
                kind: row.kind,
                route: row.route as ReviewRoute | null,
                stageId: row.stageId,
                at: msOf(row.atMs),
              }
              const held = byRound.get(row.reviewInstanceId)
              if (held === undefined) byRound.set(row.reviewInstanceId, [event])
              else held.push(event)
            }
            return byRound
          }),
        )
