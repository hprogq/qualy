import type { NormalizedInputSchema } from '@qualy/value-schema'
import { inputOrder, normalizeInputSchema } from '@qualy/value-schema'
import {
  compilerIn,
  registerFormulaLanguage,
  type FormulaLanguageClient,
} from '../../src/client/language/index.ts'
import { PLAIN } from '../../src/testkit/plain.ts'

// The language of these tests as a page has it: compiled in a worker of its
// own, and as slow to arrive as a test says.

export const plainClient: FormulaLanguageClient = {
  compile: compilerIn(
    () => new Worker(new URL('./plain.worker.tsx', import.meta.url), { type: 'module' }),
  ),
  // worth the first number it is told, as every language's is
  starter: (parameters) => `# to begin from\ngive ${inputOrder(parameters)[0] ?? '0'}\n`,
  extension: 'plain',
  grammar: async () => ({
    // `plain` itself is what the highlighter calls a text in no language
    name: 'plain-formula',
    scopeName: 'source.plain',
    patterns: [
      { match: '^#.*$', name: 'comment.line.plain' },
      { match: '\\b(?:when|is|give|refuse|loop|trap|deep)\\b', name: 'keyword.control.plain' },
      { match: '-?\\d+(?:\\.\\d+)?', name: 'constant.numeric.plain' },
    ],
    repository: {},
  }),
  editing: { comments: { lineComment: '#' } },
  problemWords: ({ code, message }) =>
    code === 'no-parameter'
      ? message.replace('There is no parameter called', '没有参数')
      : undefined,
}

export const speakPlain = (
  client: () => Promise<FormulaLanguageClient> = async () => plainClient,
) => registerFormulaLanguage({ id: PLAIN.id, name: PLAIN.name, load: client })

/** parameters by their names, in the order they are written here */
export const parametersOf = (properties: Record<string, unknown>): NormalizedInputSchema =>
  normalizeInputSchema({
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
    'x-qualy-order': Object.keys(properties),
  } as never)

/** what these tests write formulas about: how often, and how well */
export const COUNT = { type: 'integer', minimum: 0, maximum: 10, title: '次数' }
export const LEVEL = {
  type: 'string',
  enum: ['gold', 'silver'],
  title: '奖项',
  'x-qualy-enumLabels': { gold: '金奖', silver: '银奖' },
}
export const PARAMETERS = parametersOf({ count: COUNT, level: LEVEL })
/** three for gold, and once for every time otherwise */
export const SOURCE = 'when level is gold: give 3\ngive count\n'
export const EXAMPLES = [
  { name: '金奖一次', input: { count: 1, level: 'gold' }, expected: '3' },
  { name: '银奖两次', input: { count: 2, level: 'silver' }, expected: '2' },
]
