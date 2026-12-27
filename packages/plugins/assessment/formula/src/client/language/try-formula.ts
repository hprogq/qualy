import { examine, type ExampleOutcome } from '../../examples.ts'
import type { FormulaAnswer, FormulaText } from '../../language/index.ts'
import type { ProgramCall } from './program.worker.ts'
import type { AskServer } from './use-server-trial.ts'
import { workerCalls } from './worker-calls.ts'

export interface FormulaProgram extends FormulaText {
  /** the id of what it is written in */
  readonly language: string
  /** null where this page could not make one: whoever runs it has to, then */
  readonly program: Uint8Array | null
}

/** as long as the server lets one run: what does not end here does not end there */
const RUN_WITHIN_MS = 1_000
const RUNNER_IDLE_MS = 60_000

/** one run of a program, on a thread that is ended when it does not come back */
export const runProgram = workerCalls<ProgramCall, FormulaAnswer>(
  () => new Worker(new URL('./program.worker.ts', import.meta.url), { type: 'module' }),
  { withinMs: RUN_WITHIN_MS, idleMs: RUNNER_IDLE_MS },
)

/** the smallest there is of a program, which does nothing */
const NOTHING = Uint8Array.of(0, 0x61, 0x73, 0x6d, 1, 0, 0, 0)
let runs: boolean | undefined

/**
 * Whether this browser runs programs at all. One that is locked down, by its
 * owner or by a policy, may have no WebAssembly or refuse to compile any.
 */
export const runsPrograms = (): boolean => {
  if (runs === undefined) {
    try {
      runs = new WebAssembly.Module(NOTHING) instanceof WebAssembly.Module
    } catch {
      runs = false
    }
  }
  return runs
}

/**
 * What a formula makes of each example: worked out on this page, or by the
 * server where the page cannot. One that expects nothing is only tried.
 */
export const tryFormula = async (
  formula: FormulaProgram,
  examples: readonly { readonly input: unknown; readonly expected?: string }[],
  askServer: AskServer,
): Promise<readonly ExampleOutcome[]> => {
  const { program, parameters } = formula
  if (program === null || !runsPrograms()) {
    const { outcomes } = await askServer(formula, examples)
    return outcomes ?? examples.map(() => ({ outcome: 'not-run' }))
  }
  const round = examine(parameters, examples)
  let step = round.next()
  while (step.done !== true) {
    const asked = await runProgram({ program, parameters, input: step.value })
    step = round.next(
      'answer' in asked ? asked.answer : { outcome: 'failed', failure: { kind: asked.failed } },
    )
  }
  return step.value
}
