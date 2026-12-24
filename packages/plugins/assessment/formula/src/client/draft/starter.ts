import {
  DECIMAL_FORMAT,
  DECIMAL_MAXIMUM,
  DECIMAL_MINIMUM,
  INPUT_ORDER,
  MAX_SCALE,
  inputOrder,
  normalizeInputSchema,
} from '@qualy/value-schema'
import type { FormulaLanguageClient } from '../language/index.ts'
import { newKey, type DraftContent } from './content.ts'
import * as m from '#messages'

const NAME = 'points'
const AMOUNT = '2.5'

/**
 * The smallest formula that can be read, tried and published: with the
 * parameters there are, or with one of its own and an example of it. In every
 * language a formula of a single number is worth that number.
 */
export const starterContent = (
  language: FormulaLanguageClient,
  now: DraftContent,
): DraftContent => {
  if (inputOrder(now.parameters).length > 0) {
    return { ...now, source: language.starter(now.parameters) }
  }
  const parameters = normalizeInputSchema({
    type: 'object',
    additionalProperties: false,
    properties: {
      [NAME]: {
        type: 'string',
        format: DECIMAL_FORMAT,
        [MAX_SCALE]: 2,
        [DECIMAL_MINIMUM]: '0',
        [DECIMAL_MAXIMUM]: '100',
        title: m.starter_parameter(),
      },
    },
    required: [NAME],
    [INPUT_ORDER]: [NAME],
  })
  return {
    source: language.starter(parameters),
    parameters,
    examples:
      now.examples.length > 0
        ? now.examples
        : [{ key: newKey(), name: '', input: { [NAME]: AMOUNT }, expected: AMOUNT }],
  }
}
