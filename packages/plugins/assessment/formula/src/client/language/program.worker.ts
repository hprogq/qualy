import { loadProgram, type LoadedProgram } from '@qualy/program'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import type { FormulaAnswer } from '../../language/index.ts'
import { runFormula } from '../../language/run.ts'
import { answerCalls } from './worker-answer.ts'

// Runs formulas, whatever they were written in: nobody else on the page does,
// because only a worker can be taken back from a program that does not end.

export interface ProgramCall {
  readonly program: Uint8Array
  readonly parameters: NormalizedInputSchema
  readonly input: Readonly<Record<string, unknown>>
}

let held: { readonly bytes: Uint8Array; readonly loaded: LoadedProgram } | null = null

/** the examples of a formula are all asked of the same program */
const loaded = (bytes: Uint8Array): LoadedProgram => {
  if (held?.bytes.length !== bytes.length || !held.bytes.every((byte, at) => byte === bytes[at])) {
    held = { bytes, loaded: loadProgram(bytes) }
  }
  return held.loaded
}

answerCalls<ProgramCall, FormulaAnswer>(
  async () =>
    ({ program, parameters, input }) =>
      runFormula(loaded(program), parameters, input),
)
