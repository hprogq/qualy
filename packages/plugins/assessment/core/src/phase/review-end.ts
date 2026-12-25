import type { EpochMillis, PhasePlan } from './engine/types.ts'

// Until when a round goes on reviewing, which is as late as anybody may be
// given to answer (§32.120 ①): an answer nobody can judge any more helps
// nobody.

export type ReviewEnd =
  /** reviewing goes on, or comes again: until `at`, or for as long as nobody has said */
  | { readonly over: false; readonly at: EpochMillis | null }
  /** no stage from here on opens it */
  | { readonly over: true }

const reviews = (phase: PhasePlan[number]) =>
  phase.permissionProfile.includes('assessment.review.process')

/**
 * The end of the reviewing under way, or of the next there will be.
 *
 * Neighbouring stages that review are one run, and it ends where the first
 * stage that does not begins. A run nothing follows ends with the round, and
 * nobody knows yet when that is.
 *
 * @param here the stage in hand; null while the round is between stages or
 * has not begun, and then whatever has not been entered yet is ahead
 */
export const reviewEndOf = (plan: PhasePlan, here: number | null): ReviewEnd => {
  const entered = plan.findIndex((phase) => phase.actualEntryAt === null)
  const from = here ?? (entered === -1 ? plan.length : entered)
  const opens = plan.findIndex((phase, index) => index >= from && reviews(phase))
  if (opens === -1) return { over: true }
  const closes = plan.slice(opens).find((phase) => !reviews(phase))
  return {
    over: false,
    at: closes === undefined ? null : (closes.actualEntryAt ?? closes.plannedEntryAt),
  }
}
