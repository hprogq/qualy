import type { NormalizedInputSchema } from '@qualy/value-schema'
import { examine, type ExampleOutcome } from '../../examples.ts'
import type { FormulaAnswer } from '../../language/index.ts'
import { workerCalls } from './worker-calls.ts'
import type { ProgramCall } from './program.worker.ts'

export interface FormulaProgram {
  readonly program: Uint8Array
  readonly parameters: NormalizedInputSchema
}

/** as long as the server lets one run: what does not end here does not end there */
const RUN_WITHIN_MS = 1_000
const RUNNER_IDLE_MS = 60_000

const run = workerCalls<ProgramCall, FormulaAnswer>(
  () => new Worker(new URL('./program.worker.ts', import.meta.url), { type: 'module' }),
  { withinMs: RUN_WITHIN_MS, idleMs: RUNNER_IDLE_MS },
)

/** one run of a program, on a thread that is ended when it does not come back */
export const runProgram = run

/**
 * What a formula makes of each example, worked out on this page. One that
 * expects nothing is only tried.
 */
export const tryFormula = async (
  { program, parameters }: FormulaProgram,
  examples: readonly { readonly input: unknown; readonly expected?: string }[],
): Promise<readonly ExampleOutcome[]> => {
  const round = examine(parameters, examples)
  let step = round.next()
  while (step.done !== true) {
    const asked = await run({ program, parameters, input: step.value })
    step = round.next(
      'answer' in asked ? asked.answer : { outcome: 'failed', failure: { kind: asked.failed } },
    )
  }
  return step.value
}
