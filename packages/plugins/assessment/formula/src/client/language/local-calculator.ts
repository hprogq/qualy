import type { LocalCalculator } from '@qualy/plugin-assessment/client/calculators'
import type { InputSchema, NormalizedInputSchema } from '@qualy/value-schema'
import { runProgram } from './try-formula.ts'

const bytesOf = (base64: string): Uint8Array =>
  Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))

/**
 * A published formula, run on the page as the editor runs a draft. Only what
 * the formula itself said is an answer: where it did not come to one, or the
 * browser cannot run a program at all, the server is asked instead.
 */
export const localFormula = (
  portable: unknown,
  inputSchema: InputSchema,
): LocalCalculator | null => {
  const { program: held } = (portable ?? {}) as { program?: unknown }
  if (typeof held !== 'string' || typeof WebAssembly === 'undefined') return null
  const program = bytesOf(held)
  const parameters = inputSchema as NormalizedInputSchema
  return async (input) => {
    // the values as a plain object: the worker is handed a copy of them
    const asked = await runProgram({ program, parameters, input: { ...input } })
    if (!('answer' in asked)) return null
    const { answer } = asked
    if (answer.outcome === 'amount') return { kind: 'amount', amount: answer.amount }
    return answer.outcome === 'refused' ? { kind: 'refused', reason: answer.reason } : null
  }
}
