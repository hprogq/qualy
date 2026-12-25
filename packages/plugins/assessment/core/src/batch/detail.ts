import { Clock, Effect } from 'effect'
import { listPhaseRows } from '../phase/db.ts'
import type { EpochMillis, PhasePlan } from '../phase/engine/types.ts'
import { toSnapshots } from '../phase/plan.ts'
import { reviewEndOf } from '../phase/review-end.ts'
import { effectivePhaseIndex } from '../phase/standing.ts'
import { offeredReasons, type PickedReason, readReasons } from '../review/reasons.ts'
import { type ResponseRule, termsOfRow } from '../review/terms.ts'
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
  /** the reasons a reviewer is offered, one list per act */
  readonly reviewReasons: {
    readonly reject: readonly PickedReason[]
    readonly escalate: readonly PickedReason[]
  }
  /** how long somebody a claim comes back to may be given; null where the round sets no deadlines */
  readonly response: ResponseRule | null
}

const RANGE = /^\[(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})\)$/

/** the daterange as postgres prints it, back into its two dates */
export const parseRange = (text: string): MaterialRange => {
  const match = RANGE.exec(text)
  if (!match) throw new Error(`unreadable material range: ${text}`)
  return { start: match[1]!, end: match[2]! }
}

/** how the round gives time from the stage it is in; null where it sets no deadlines */
export const responseRuleOf = (
  batch: BatchRow,
  plan: PhasePlan,
  here: number | null,
): ResponseRule | null => {
  const terms = termsOfRow(batch)
  if (terms === null) return null
  const end = reviewEndOf(plan, here)
  return { terms, until: end.over ? null : end.at, over: end.over }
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
    const reasons = readReasons(batch.reviewReasons)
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
      reviewReasons: {
        reject: offeredReasons(reasons, 'reject'),
        escalate: offeredReasons(reasons, 'escalate'),
      },
      response: responseRuleOf(batch, plan, here),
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
