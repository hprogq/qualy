import { Clock, Effect } from 'effect'
import { answerOf, covers } from '@qualy/plugin-agreements/server'
import { LlmFeatures } from '@qualy/plugin-llm/server'
import { CHECK, type StepId } from '../ability.ts'
import { policyOf } from './db.ts'

// What anything done here rests on, asked every time it is about to be done.
//
// Three people decide, and each of them alone can end it: the institution
// opened the ability under the terms that hold now, whoever runs the round
// wants it there, and the person whose claim it is agreed to those terms.
// Saying nothing is not agreeing (§32.105 ①).
//
// Agreeing is to what one was shown. What the ability has come to do since
// waits for whoever has not agreed to it, and what they did agree to goes on
// (§32.133).

/** whether this person's claims of a round may be read by a model at this moment, for what needs these */
export const agreedNow = Effect.fn('Check.agreedNow')(function* (
  needed: readonly string[],
  tenantId: string,
  batchId: string,
  userId: string,
) {
  const policy = yield* policyOf(tenantId, batchId)
  if (!policy?.enabled || needed.length === 0) return false
  const last = yield* answerOf(tenantId, CHECK, userId)
  return last !== null && covers(last.agreed, needed)
})

/**
 * The rounds this person's claims are held against besides their own; null
 * where they are held against none, for whichever of the three reasons.
 */
export const comparedWith = Effect.fn('Check.comparedWith')(function* (
  tenantId: string,
  batchId: string,
  userId: string,
) {
  const rounds = (yield* policyOf(tenantId, batchId))?.repeats ?? null
  if (rounds === null || !(yield* openFor(tenantId, 'repeats'))) return null
  const features = yield* LlmFeatures
  const agreed = agreedNow(features.needed(CHECK, 'repeats'), tenantId, batchId, userId)
  return (yield* agreed) ? rounds : null
})

/**
 * Whether what was found of them already may be shown. They had agreed when
 * it was found, and that it has come to mean more since takes nothing back:
 * only they do, by saying so.
 */
export const mayBeShown = Effect.fn('Check.mayBeShown')(function* (
  tenantId: string,
  batchId: string,
  userId: string,
) {
  const policy = yield* policyOf(tenantId, batchId)
  if (!policy?.enabled) return false
  return ((yield* answerOf(tenantId, CHECK, userId))?.agreed.length ?? 0) > 0
})

interface Stage {
  readonly filing: boolean
  readonly startsAt: number | null
}

/** when claims of a round begin to be handed in; null while nobody has set it */
export const filingFrom = (stages: readonly Stage[]): number | null => {
  const begins = stages.flatMap(({ filing, startsAt }) =>
    filing && startsAt !== null ? [startsAt] : [],
  )
  return begins.length === 0 ? null : Math.min(...begins)
}

/**
 * Whether a round may have it at all: it was on when claims began to be
 * handed in, or none have been yet. Whoever filed before had no chance to say
 * anything to it, and nothing is read back into their claims (§32.105 ④).
 */
export const mayBegin = Effect.fn('Check.mayBegin')(function* (
  tenantId: string,
  batchId: string,
  stages: readonly Stage[],
) {
  const from = filingFrom(stages)
  if (from === null || from > (yield* Clock.currentTimeMillis)) return true
  const then = yield* policyOf(tenantId, batchId, new Date(from))
  return then?.enabled === true
})

/** nothing keeps an institution from using it, or one step of it, as far as the institution goes */
export const openFor = (tenantId: string, step?: StepId) =>
  Effect.gen(function* () {
    const features = yield* LlmFeatures
    return (yield* features.refusal(tenantId, CHECK, { step })) === null
  })
