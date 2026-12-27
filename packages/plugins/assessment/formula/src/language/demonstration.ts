/**
 * A rule every language shows itself with, for whoever begins a formula and
 * wants to see a whole one first: so much for each level, as often as it
 * happened, and never more than a most.
 *
 * A language brings the source; what the parameters and the examples are
 * called, the page says in its reader's language. That the source comes to
 * these amounts is part of what every language has to get right
 * (`testkit/language-contract.ts`).
 */

import { normalizeInputSchema } from '@qualy/value-schema'

export const DEMONSTRATION = {
  /** three for `national`, two for `provincial` and one for `municipal`, each time, up to six */
  parameters: normalizeInputSchema({
    type: 'object',
    properties: {
      level: { type: 'string', enum: ['national', 'provincial', 'municipal'] },
      times: { type: 'integer', minimum: 1, maximum: 20 },
    },
    required: ['level', 'times'],
    additionalProperties: false,
    'x-qualy-order': ['level', 'times'],
  }),
  examples: {
    once: { input: { level: 'national', times: 1 }, expected: '3' },
    often: { input: { level: 'municipal', times: 4 }, expected: '4' },
    most: { input: { level: 'provincial', times: 5 }, expected: '6' },
  },
} as const
