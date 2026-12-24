import { Clock, Effect } from 'effect'
import { listPhaseRows } from '../phase/db.ts'
import type { EpochMillis } from '../phase/engine/types.ts'
import { toSnapshots } from '../phase/plan.ts'
import { effectivePhaseIndex } from '../phase/standing.ts'
import { type BatchRow, bumpConfigRevision, insertConfigEvent } from './db.ts'

// One round as its readers receive it.

export interface MaterialRange {
  readonly start: string
  readonly end: string
}

export interface BatchDetail {
  readonly id: string
  readonly name: string
  readonly descriptionMd: string | null
  readonly materialRange: MaterialRange
  readonly timezone: string
  readonly status: 'draft' | 'active' | 'archived'
  readonly configRevision: number
  readonly manageable: boolean
  readonly currentPhaseId: string | null
  readonly currentPhaseName: string | null
  readonly participantCount: number
  readonly createdAt: EpochMillis
  /** the labels a reviewer picks a reason from, one list per act */
  readonly reviewReasons: {
    readonly reject: readonly string[]
    readonly escalate: readonly string[]
  }
}

const RANGE = /^\[(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})\)$/

/** the daterange as postgres prints it, back into its two dates */
export const parseRange = (text: string): MaterialRange => {
  const match = RANGE.exec(text)
  if (!match) throw new Error(`unreadable material range: ${text}`)
  return { start: match[1]!, end: match[2]! }
}

/** the configured reason lists, read defensively off the jsonb */
export const readReviewReasons = (
  value: unknown,
): { reject: readonly string[]; escalate: readonly string[] } => {
  const read = (list: unknown): readonly string[] =>
    Array.isArray(list) ? list.filter((one): one is string => typeof one === 'string') : []
  const record = (value ?? {}) as Record<string, unknown>
  return { reject: read(record['reject']), escalate: read(record['escalate']) }
}

/**
 * A batch as a reader receives it.
 *
 * The stage in hand is derived, not read off the row. `current_phase_id` is
 * a projection the sweeper maintains, and the clock is what decides: for
 * the minutes between an instant arriving and the sweeper writing it down,
 * the projection says "not started" while the gate is already open and the
 * round already visible to the people in it. Every screen that colours a
 * batch by where it stands was reading that gap.
 */
export const readDetail = (tenantId: string, batch: BatchRow) =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis
    const plan = toSnapshots(yield* listPhaseRows(tenantId, batch.id))
    const here = yield* effectivePhaseIndex(tenantId, batch, plan, now)
    const phase = here === null ? null : plan[here]
    return {
      id: batch.id,
      name: batch.name,
      descriptionMd: batch.descriptionMd,
      materialRange: parseRange(batch.materialRange),
      timezone: batch.timezone,
      status: batch.status as BatchDetail['status'],
      configRevision: batch.configRevision,
      manageable: batch.manageable,
      currentPhaseId: phase?.id ?? null,
      currentPhaseName: phase?.displayName ?? null,
      participantCount: batch.participantCount,
      createdAt: batch.createdAt,
      reviewReasons: readReviewReasons(batch.reviewReasons),
    } satisfies BatchDetail
  })

/**
 * The one door configuration changes leave through (§9): a draft changes
 * with zero ceremony, an active batch appends one config event per actual
 * change and moves the monotonic counter a stale score run is detected by.
 */
export const recordConfigChange = (
  tenantId: string,
  batchId: string,
  status: string,
  diff: Record<string, unknown>,
  actorId: string | null,
  reason: string | null,
) =>
  Effect.gen(function* () {
    if (status !== 'active' || Object.keys(diff).length === 0) return
    const revision = yield* bumpConfigRevision(tenantId, batchId)
    yield* insertConfigEvent({ tenantId, batchId, revision, actorId, diff, reason })
  })
