import { normalizeInputSchema } from '@qualy/value-schema'
import type { FormulaExample } from './examples.ts'
import type { FormulaText } from './language/index.ts'

/**
 * A formula as it is kept, wherever that is: what it is written in, its
 * source, what it has to be told, and what it comes to in examples.
 */
export interface FormulaContent extends FormulaText {
  /** the id its language is registered under */
  readonly language: string
  readonly examples: readonly FormulaExample[]
}

const NO_PARAMETERS = normalizeInputSchema({
  type: 'object',
  additionalProperties: false,
  properties: {},
  required: [],
})

/** how a formula starts: nothing written, nothing to be told and nothing tried */
export const emptyContent = (language: string): FormulaContent => ({
  language,
  source: '',
  parameters: NO_PARAMETERS,
  examples: [],
})
