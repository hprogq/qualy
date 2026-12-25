import { Effect } from 'effect'
import { db, uuids } from '../db/sql.ts'
import { atHeldNode, mayActOn, roundActor } from './reviewers-db.ts'

/**
 * How much is waiting for this reader in each of these rounds.
 *
 * The same composition the queue itself is drawn with - stage membership,
 * independence, a seat - counted rather than listed and grouped by round,
 * so a screen showing several rounds at once asks once instead of once per
 * round. A round with nothing waiting has no row: a caller reads a missing
 * round as nought, and tells that apart from "not a judge here" by asking
 * the round's own authority, which is a different question from this one.
 */
export const reviewsWaitingByBatchOf = (input: {
  tenantId: string
  userId: string
  batchIds: readonly string[]
}) =>
  input.batchIds.length === 0
    ? Effect.succeed([] as { batchId: string; waiting: number }[])
    : db
        .query((k) =>
          k
            .selectFrom('ReviewInstance as ri')
            .innerJoin('Entry as e', (join) =>
              join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
            )
            .innerJoin('BatchParticipant as bp', (join) =>
              join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
            )
            .innerJoin('EntryRevision as er', (join) =>
              join.onRef('er.tenantId', '=', 'ri.tenantId').onRef('er.id', '=', 'ri.revisionId'),
            )
            .select((eb) => ['e.batchId', eb.fn.countAll<string>().as('waiting')])
            .where('ri.tenantId', '=', input.tenantId)
            .where((eb) => eb('e.batchId', '=', eb.fn.any(uuids(input.batchIds))))
            .where('ri.state', '=', 'active')
            .where((eb) => atHeldNode(input.tenantId, input.userId, eb.ref('ri.currentNodeId')))
            .where((eb) => mayActOn(roundActor(eb, input.tenantId, input.userId)))
            .groupBy('e.batchId')
            .execute(),
        )
        .pipe(
          Effect.map((rows) =>
            rows.map((row) => ({ batchId: row.batchId, waiting: Number(row.waiting) })),
          ),
        )
