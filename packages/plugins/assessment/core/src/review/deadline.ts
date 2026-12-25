import { Clock, Effect } from 'effect'
import { oneBatch } from '../batch/db.ts'
import { responseRuleOf } from '../batch/detail.ts'
import { EntryActionRefused, EntryPayloadInvalid } from '../errors.ts'
import { listPhaseRows } from '../phase/db.ts'
import { toSnapshots } from '../phase/plan.ts'
import { effectivePhaseIndex } from '../phase/standing.ts'
import { type DeadlineRefusal, deadlineOf, type ResponseWithin, termsOfRow } from './terms.ts'

// Setting a deadline: the round's rule as it is at this moment, and the
// instant somebody's choice comes to. Read on the caller's connection, under
// the lock that orders it with a change of the stages or of the terms.

/** how the round gives time now; null where it sets no deadlines */
export const responseRuleNow = (tenantId: string, batchId: string) =>
  Effect.gen(function* () {
    const batch = yield* oneBatch(tenantId, batchId)
    if (!batch || termsOfRow(batch) === null) return null
    const now = yield* Clock.currentTimeMillis
    const plan = toSnapshots(yield* listPhaseRows(tenantId, batchId))
    return responseRuleOf(batch, plan, yield* effectivePhaseIndex(tenantId, batch, plan, now))
  })

/** what is wrong with the choice itself, by the field it was made in */
const WRONG: Record<Exclude<DeadlineRefusal, 'no-time-to-answer'>, string> = {
  'deadline-required': 'required',
  'deadline-not-allowed': 'not-allowed',
  'deadline-out-of-range': 'out-of-range',
}

/**
 * Until when somebody may answer, from what whoever asks chose.
 *
 * With too little of the reviewing left nobody can be asked at all, which is
 * a refusal of the act; anything else is something wrong with the choice.
 */
export const deadlineFor = (input: {
  readonly tenantId: string
  readonly batchId: string
  readonly action: string
  readonly within: ResponseWithin | null
}) =>
  Effect.gen(function* () {
    const rule = yield* responseRuleNow(input.tenantId, input.batchId)
    const now = yield* Clock.currentTimeMillis
    const set = deadlineOf(rule, input.within, now)
    if (!('refusal' in set)) return set.at
    if (set.refusal === 'no-time-to-answer') {
      return yield* new EntryActionRefused({ action: input.action, reason: set.refusal })
    }
    return yield* new EntryPayloadInvalid({
      issues: [{ field: 'within', reason: WRONG[set.refusal] }],
    })
  })
