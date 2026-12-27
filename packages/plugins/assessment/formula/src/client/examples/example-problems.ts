import type { Tried } from '../language/use-outcomes.ts'
import { reasonWords } from '../words/report-words.ts'

/** what is wrong with each parameter of an example, in words */
export const cellProblems = (tried: Tried | undefined): ReadonlyMap<string, string> =>
  new Map(
    tried?.outcome?.outcome !== 'invalid'
      ? []
      : tried.outcome.problems.flatMap((problem) =>
          // what is not there yet is no mistake: the mark before the name says so
          problem.at === 'input' && problem.parameter !== undefined && problem.reason !== 'required'
            ? [[problem.parameter, reasonWords(problem)] as const]
            : [],
        ),
  )

export const expectedProblem = (tried: Tried | undefined): string | undefined => {
  const problem =
    tried?.outcome?.outcome === 'invalid'
      ? tried.outcome.problems.find((one) => one.at === 'expected')
      : undefined
  return problem === undefined ? undefined : reasonWords(problem)
}
