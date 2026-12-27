import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { examine, type ExampleOutcome, type FormulaExample } from '../../examples.ts'
import type { FormulaText } from '../../language/index.ts'
import { FormulaCompileUnavailable, FormulaSourceFaulty } from '../errors.ts'
import { LanguageTools } from '../languages.ts'
import { formulaRunner, type FormulaProgram, type FormulaRun } from '../programs.ts'
import type { Allowance } from './allowance.ts'
import type { Authority } from './authority.ts'
import { readExamples, readText, type GivenText } from './content.ts'

/**
 * How long of a processor one example may take. Scoring runs a formula once
 * for every record it is asked about, and a usual one takes some hundredths
 * of a millisecond: one past this would hold up everybody it scores.
 */
const EXAMPLE_CPU_MS = 50

/** an example nobody may have said the amount of yet: then it is only tried */
export type TriedExample = Pick<FormulaExample, 'input'> &
  Partial<Pick<FormulaExample, 'name' | 'expected'>>

const outcomeOf = ({ answer, cpuMs }: FormulaRun): ExampleOutcome =>
  answer.outcome !== 'failed' && cpuMs !== null && cpuMs > EXAMPLE_CPU_MS
    ? { outcome: 'failed', failure: { kind: 'too-slow' } }
    : answer

/**
 * Finding out what a formula does: compiled by its own language, and asked its
 * examples. Whatever is published went through here, on this server's own
 * compile, whatever its author's page had made of it.
 */
export const makeProving = Effect.fnUntraced(function* (
  { requireAuthor }: Authority,
  { admitted }: Allowance,
) {
  const tools = yield* LanguageTools
  const run = yield* formulaRunner

  const compile = Effect.fn('FormulaLibrary.compile')(function* (
    language: string,
    text: FormulaText,
  ) {
    const { program, problems, toolchain } = yield* tools.compile(language, text)
    if (program === null) return yield* new FormulaSourceFaulty({ problems })
    return { program, problems, toolchain }
  })

  const tryExamples = Effect.fn('FormulaLibrary.tryExamples')(function* (
    formula: FormulaProgram,
    examples: readonly TriedExample[],
  ) {
    const round = examine(formula.parameters, examples)
    let step = round.next()
    while (step.done !== true) {
      const [answered] = yield* run(formula, [step.value]).pipe(
        Effect.catch((error) =>
          Effect.logWarning(`the examples of a formula could not be run: ${error._tag}`).pipe(
            Effect.andThen(new FormulaCompileUnavailable()),
          ),
        ),
      )
      step = round.next(outcomeOf(answered!))
    }
    return step.value
  })

  /**
   * A formula nobody has kept, compiled and tried: nothing is written, and
   * what it answers cannot be published. It is asked of whoever it is tried
   * for, and counted against what they may have running.
   */
  const evaluate = Effect.fn('FormulaLibrary.evaluate')(function* (
    given: GivenText & { readonly language: string; readonly examples: readonly TriedExample[] },
    as: Principal,
  ) {
    yield* requireAuthor(as)
    const text = yield* readText(given)
    const examples = yield* readExamples(given.examples)
    return yield* admitted(
      as,
      Effect.gen(function* () {
        const { program, problems } = yield* compile(given.language, text)
        const outcomes = yield* tryExamples({ program, parameters: text.parameters }, examples)
        return { parameters: text.parameters, problems, outcomes }
      }),
    )
  })

  /**
   * The same for a page that cannot do it itself: the browser it is in runs no
   * programs, or the compiler never reached it. A source that is no formula yet
   * is an answer there like any other.
   */
  const trial = (...asked: Parameters<typeof evaluate>) =>
    evaluate(...asked).pipe(
      Effect.map(({ problems, outcomes }) => ({ problems, outcomes })),
      Effect.catchTag('ASSESSMENT_FORMULA_SOURCE_FAULTY', ({ problems }) =>
        Effect.succeed({ problems, outcomes: null }),
      ),
    )

  return { compile, tryExamples, evaluate, trial }
})

export type Proving = Effect.Success<ReturnType<typeof makeProving>>
