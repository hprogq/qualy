import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { FormulaCandidates } from '@qualy/plugin-assessment-formula/plugin'
import {
  failureOwner,
  judgeEvaluation,
  mergeCases,
  refusalView,
  refusedRound,
  type ContractParameter,
  type ExpectedCase,
  type FixedContract,
  type RepairFeedback,
  type RoundVerdict,
  type SuggestedCase,
} from '../formula-candidate.ts'

// One round of a formula candidate, and what comes after it: the steps a
// worker takes for somebody's formula and an evaluation takes for a
// dataset are these, so the two cannot come to judge a candidate apart.
//
// A round tries a source on the confirmed cases and the model's suggestions
// through the formula plugin's own face. The compiler or the sandbox being
// busy is asked again a few times, after a pause, with the same source; a
// model is never asked again for that. Whatever the formula itself got
// wrong is a verdict, and what came after the retries is the
// infrastructure's.

/** how often, and after how long, a busy compiler or sandbox is asked again */
export const INFRASTRUCTURE_RETRIES_MS = [1_000, 2_000, 4_000] as const

/** what one round established */
export interface Round {
  readonly source: string
  /** null when the infrastructure could not try it */
  readonly verdict: RoundVerdict | null
  /** the infrastructure's failure, once the retries were spent */
  readonly evaluationError: string | null
  readonly retries: number
  readonly omittedSuggestions: readonly { readonly name: string; readonly reason: string }[]
}

export interface RoundInput {
  readonly source: string
  readonly confirmed: readonly ExpectedCase[]
  readonly suggestions: readonly SuggestedCase[]
  readonly parameters: readonly ContractParameter[]
  readonly fixed: FixedContract
  /** when two inputs are the same; the canonical values under the contract, where known */
  readonly keyOf?: (input: Readonly<Record<string, unknown>>) => string
  readonly as: Principal
}

/**
 * A source tried once - and again, while the infrastructure is busy.
 *
 * More confirmed cases than one evaluation runs is the caller's defect: a
 * request that carries them is refused where it arrives.
 */
export const tryRound = Effect.fn('FormulaFlow.tryRound')(function* (input: RoundInput) {
  const candidates = yield* FormulaCandidates
  const merged = mergeCases(input.confirmed, input.suggestions, input.parameters, input.keyOf)
  if (!merged.ok) {
    return yield* Effect.die(new Error(`${merged.count} confirmed cases do not fit one evaluation`))
  }
  for (let retries = 0; ; retries++) {
    const tried = yield* Effect.result(candidates.evaluate(input.source, merged.cases, input.as))
    if (tried._tag === 'Success') {
      return {
        source: input.source,
        verdict: judgeEvaluation(tried.success, merged, input.confirmed, input.fixed),
        evaluationError: null,
        retries,
        omittedSuggestions: merged.omitted,
      } satisfies Round
    }
    const failure = tried.failure
    const wait = INFRASTRUCTURE_RETRIES_MS[retries]
    if (failureOwner(failure._tag) === 'infrastructure' && wait !== undefined) {
      yield* Effect.sleep(wait)
      continue
    }
    const refusal = refusalView(failure)
    return {
      source: input.source,
      verdict: refusal === undefined ? null : refusedRound(refusal, input.confirmed.length),
      evaluationError: refusal === undefined ? failure._tag : null,
      retries,
      omittedSuggestions: merged.omitted,
    } satisfies Round
  }
})

/**
 * What a repair may be told. `once` is told nothing, `diagnostics` what
 * the compiler and the contract check said, `cases` the confirmed cases
 * that came out wrong besides. A product worker repairs with everything:
 * `cases`.
 */
export const STRATEGIES = ['once', 'diagnostics', 'cases'] as const
export type Strategy = (typeof STRATEGIES)[number]

/** the stop a strategy came to instead of another request */
export const STOP = Symbol('stop')

/**
 * The next request after a round: what it tells the model, or STOP.
 *
 * `review`: whether a request with nothing to tell is still made - the
 * first request on a source somebody already has, asked to be looked over.
 */
export const nextRequest = (
  strategy: Strategy,
  round: Pick<Round, 'verdict' | 'evaluationError'>,
  review: boolean,
): RepairFeedback | undefined | typeof STOP => {
  if (round.evaluationError !== null || round.verdict === null) return STOP
  const said = round.verdict.regressionPassed ? undefined : round.verdict.feedback
  const allowed =
    strategy === 'cases'
      ? said
      : strategy === 'diagnostics' && said?.kind !== 'cases-failed'
        ? said
        : undefined
  if (allowed !== undefined) return allowed
  return review ? undefined : STOP
}

/**
 * Why a sequence of rounds stopped. `passed`: every confirmed case passed.
 * `budget`: the generations ran out. `nothing-to-say`: there was nothing
 * the strategy may tell a repair. `no-answer`: the model gave none.
 * `no-progress`: the model gave back the source it was asked to repair, so
 * the next request would be the same one. `infrastructure`: the last
 * source could not be tried.
 */
export type EndReason =
  | 'passed'
  | 'budget'
  | 'nothing-to-say'
  | 'no-answer'
  | 'no-progress'
  | 'infrastructure'
