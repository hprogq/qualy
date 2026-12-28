import type { LlmError } from '../errors.ts'

// What a question that was not answered means for work that goes on with
// nobody there: whether there is anything left to do, and when.

export type Outcome =
  /** nothing is wrong, and there is nothing more to do: it was closed, or it rests on nothing any more */
  | { readonly means: 'over'; readonly reason: string }
  /** this one question comes to the same however often it is asked */
  | { readonly means: 'unanswerable'; readonly reason: string }
  /** not now; asked again after so many seconds, it is no second try */
  | { readonly means: 'later'; readonly reason: string; readonly seconds: number }
  /** it failed, and may not the next time */
  | { readonly means: 'failed'; readonly reason: string; readonly final: boolean }

/** an allowance comes back with time, and not within a minute */
const UNTIL_BUDGET = 30 * 60
const UNTIL_PLACE = 30

export const outcomeOf = (error: LlmError): Outcome => {
  switch (error._tag) {
    case 'LLM_REFUSED':
      switch (error.reason) {
        case 'tenant-disabled':
        case 'needs-confirmation':
        case 'no-basis':
          return { means: 'over', reason: error.reason }
        case 'busy':
          return { means: 'later', reason: 'busy', seconds: UNTIL_PLACE }
        case 'tenant-budget':
          return { means: 'later', reason: 'tenant-budget', seconds: UNTIL_BUDGET }
        case 'input-rejected':
        case 'call-budget':
        case 'unconfigured':
        case 'not-permitted':
          return { means: 'unanswerable', reason: error.reason }
        case 'run-budget':
          return { means: 'failed', reason: 'run-budget', final: true }
      }
    // eslint-disable-next-line no-fallthrough -- every reason above returns
    case 'LLM_RESULT_DISCARDED':
      return { means: 'over', reason: 'discarded' }
    case 'LLM_OUTPUT_INVALID':
      return { means: 'failed', reason: 'answer-unreadable', final: false }
    case 'LLM_PROVIDER_FAILED':
      switch (error.kind) {
        case 'rate-limited':
          return {
            means: 'later',
            reason: 'rate-limited',
            seconds: error.retryAfterSeconds ?? UNTIL_PLACE,
          }
        case 'incomplete':
          return { means: 'unanswerable', reason: 'answer-too-long' }
        default:
          return { means: 'failed', reason: `provider-${error.kind}`, final: false }
      }
  }
}
