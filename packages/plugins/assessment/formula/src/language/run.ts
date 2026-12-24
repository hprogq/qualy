/**
 * Running a formula where one is: on the page, which has it on a thread it can
 * end. The server hands its programs to the sandbox and never comes here.
 */

import { ProgramFailure, callProgram, type LoadedProgram } from '@qualy/program'
import type { InputSchema } from '@qualy/value-schema'
import { programValues, readFormulaAnswer, type FormulaAnswer } from './index.ts'

export const runFormula = (
  program: LoadedProgram,
  parameters: InputSchema,
  input: Readonly<Record<string, unknown>>,
): FormulaAnswer => {
  try {
    return readFormulaAnswer(callProgram(program, programValues(parameters, input)))
  } catch (error) {
    if (error instanceof ProgramFailure) return { outcome: 'failed', failure: { kind: error.kind } }
    throw error
  }
}
