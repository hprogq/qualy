import { normalizeInputSchema, type InputSchema } from '@qualy/value-schema'
import type { FormulaText } from '@qualy/plugin-assessment-formula/language'

/**
 * Formulas whose programs are the same bytes wherever they are compiled.
 *
 * `programs.json` has a hash of every one: `programs.test.ts` holds this
 * machine's compiler to it and `client.browser.test.tsx` a browser's. It
 * changes with the compiler or the library, and with them alone:
 *
 *   npx vitest run packages/plugins/assessment/formula-moonbit/tests/programs.test.ts -u
 */

const formula = (properties: InputSchema['properties'], body: string): FormulaText => ({
  source: `fn score(given : Input) -> Decimal raise Refusal {\n${body}\n}\n`,
  parameters: normalizeInputSchema({
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  }),
})

export const FORMULAS: Readonly<Record<string, FormulaText>> = {
  constant: formula({}, '  dec("1.5")'),
  choice: formula(
    {
      award_level: {
        type: 'string',
        title: 'Level',
        enum: ['national', 'second_best', 'top_3'],
        'x-qualy-enumLabels': { national: 'National', second_best: 'Second best', top_3: 'Top 3' },
      },
    },
    `  match given.award_level {
    National => dec("3")
    SecondBest => dec("1.5")
    Top_3 => dec("0.75")
  }`,
  ),
  kinds: formula(
    {
      count: { type: 'integer', minimum: 0, maximum: 12 },
      rate: { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 2 },
      active: { type: 'boolean' },
      words: { type: 'string', maxLength: 10_000 },
      on: { type: 'string', format: 'date' },
    },
    `  if !given.active || given.words == "" {
    refuse("不计分：\\{given.words}，\\{given.on}")
  }
  let late = given.on.days_since(date("2026-09-01"))
  max(dec("0"), given.rate * whole(given.count) - whole(late) / dec("7")).round(2)`,
  ),
  steps: formula(
    { rank: { type: 'integer', minimum: 1, maximum: 99 } },
    `  let steps = [dec("4"), dec("3.2"), dec("2.5")]
  let mut sum = dec("0")
  for at, step in steps {
    if at < given.rank.to_int() { sum += step }
  }
  sum`,
  ),
}
