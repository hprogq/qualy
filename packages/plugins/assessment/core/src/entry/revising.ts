import type { ActionDecision } from '../phase/gate.ts'
import type { EntryGates } from './deps.ts'

// The time somebody was given to put a claim right that was sent back to them
// (assessment-design §32.120 ②): until it runs out they may revise it, hand
// it in again or give it up whatever stage the round is in, and once it has,
// none of the three - the claim is about to be refused for it (review/
// overdue.ts), and an act squeezed in before that is written down would be
// one the deadline said was too late.

export type TimeGiven = 'running' | 'over'

/** how the time given stands; null for a claim nobody set a deadline for */
export const timeGiven = (
  entry: { readonly reviseBy: number | null },
  now: number,
): TimeGiven | null => (entry.reviseBy === null ? null : now < entry.reviseBy ? 'running' : 'over')

/**
 * What was decided about an act, as it counts with the time given.
 *
 * Only the stage's own no is lifted. Somebody off the roster, or a question
 * no longer asked, is refused as at any other time.
 */
export const underTime = (decision: ActionDecision, given: TimeGiven | null): ActionDecision => {
  if (given === null || (!decision.allowed && decision.layer === 'authority')) return decision
  if (given === 'over') return { allowed: false, layer: 'policy', reason: 'revision-overdue' }
  return !decision.allowed && decision.layer === 'gate' ? { allowed: true } : decision
}

/** the same for every act a screen draws for one claim */
export const gatesUnderTime = (
  gates: EntryGates | undefined,
  given: TimeGiven | null,
): EntryGates | undefined =>
  gates === undefined || given === null
    ? gates
    : {
        ...gates,
        edit: underTime(gates.edit, given),
        submit: underTime(gates.submit, given),
        abandon: underTime(gates.abandon, given),
      }
