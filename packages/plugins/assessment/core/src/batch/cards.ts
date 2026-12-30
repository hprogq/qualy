import { Clock, Effect } from 'effect'
import { groupBy } from '../db/rows.ts'
import { phaseRowsForBatches } from '../phase/db.ts'
import { deriveTimeline, type TimelineEntry } from '../phase/engine/timeline.ts'
import { toSnapshots } from '../phase/plan.ts'
import { effectiveIndexOf } from '../phase/standing.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import { type BatchRow, lastArchivedFor } from './db.ts'

/** where a batch has got to in its plan */
export interface Standing {
  readonly currentPhaseId: string | null
  readonly currentPhaseName: string | null
  readonly timeline: readonly TimelineEntry[]
}

/** a batch as a card shows it: the row, plus where the batch has got to */
export interface BatchCardRow extends BatchRow {
  readonly timeline: readonly TimelineEntry[]
}

/** a batch in the keyset list, carrying its exact resume point too */
export interface BatchListRow extends BatchCardRow {
  /** where a page resumes, at the precision the column is actually stored at */
  readonly cursorAt: string
}

export const makeBatchCards = ({ withDb }: ServiceContext) => {
  /**
   * Derive the clock-authoritative standing for several batch rows in two
   * batched queries, preserving caller-specific fields such as a keyset
   * cursor. The ordinary list and home projection must not disagree during
   * the sweeper's projection lag.
   */
  const batchesWithStanding = <Row extends { readonly id: string; readonly status: string }>(
    tenantId: string,
    rows: readonly Row[],
    at?: number,
  ) =>
    Effect.gen(function* () {
      if (rows.length === 0) return [] as readonly (Row & Standing)[]
      const now = at ?? (yield* Clock.currentTimeMillis)
      const phases = yield* dieQuery(
        withDb(
          phaseRowsForBatches(
            tenantId,
            rows.map((row) => row.id),
          ),
        ),
      )
      const byBatch = groupBy(
        phases,
        (phase) => phase.batchId,
        (phase) => phase,
      )
      const closures = new Map(
        (yield* dieQuery(
          withDb(
            lastArchivedFor(
              tenantId,
              rows.map((row) => row.id),
            ),
          ),
        )).map((row) => [row.batchId, row.occurredAt]),
      )
      return rows.map((row) => {
        const plan = toSnapshots(byBatch.get(row.id) ?? [])
        const here = effectiveIndexOf(row.status, plan, now, closures.get(row.id) ?? null)
        const phase = here === null ? null : plan[here]
        return {
          ...row,
          currentPhaseId: phase?.id ?? null,
          currentPhaseName: phase?.displayName ?? null,
          timeline: deriveTimeline(plan, now, here),
        }
      })
    })

  return {
    batchesWithStanding,
  }
}

export type BatchCards = ReturnType<typeof makeBatchCards>
