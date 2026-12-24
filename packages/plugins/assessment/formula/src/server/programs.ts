import { createHash } from 'node:crypto'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { Sandbox, type ProgramOutcome } from '@qualy/plugin-sandbox/service'
import { Effect } from 'effect'
import { programValues, readFormulaAnswer, type FormulaAnswer } from '../language/index.ts'

/** a published formula, or one that was compiled a moment ago */
export interface FormulaProgram {
  readonly program: Uint8Array
  readonly parameters: NormalizedInputSchema
}

/** what a program is known by: a version keeps it beside the bytes, and scoring names it */
export const programSha256 = (program: Uint8Array): string =>
  createHash('sha256').update(program).digest('hex')

export interface FormulaRun {
  readonly answer: FormulaAnswer
  /** what it took of a processor; null when it never came to an end */
  readonly cpuMs: number | null
}

const runOf = (outcome: ProgramOutcome): FormulaRun =>
  'failed' in outcome
    ? { answer: { outcome: 'failed', failure: { kind: outcome.failed } }, cpuMs: null }
    : { answer: readFormulaAnswer(outcome), cpuMs: outcome.cpuMs }

/** what a formula answers to each input its parameters have admitted, in their order */
export const formulaRunner = Effect.map(
  Sandbox,
  (sandbox) =>
    ({ program, parameters }: FormulaProgram, inputs: readonly Record<string, unknown>[]) =>
      sandbox
        .run(
          program,
          inputs.map((input) => programValues(parameters, input)),
        )
        .pipe(Effect.map((outcomes) => outcomes.map(runOf))),
)

export type FormulaRunner = Effect.Success<typeof formulaRunner>
