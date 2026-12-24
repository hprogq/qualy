import { Effect } from 'effect'
import { normalizeInputSchema, type InputSchema } from '@qualy/value-schema'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import type { FormulaContent } from '../../content.ts'
import type { FormulaText } from '../../language/index.ts'
import { EXAMPLES_LIMIT, EXAMPLES_LIMIT_BYTES, SOURCE_LIMIT } from '../../limits.ts'
import { keptParameterIssues } from '../../parameter-issues.ts'
import {
  FormulaExamplesTooLarge,
  FormulaParametersInvalid,
  FormulaSourceTooLarge,
} from '../errors.ts'

// What a formula has to be to be kept, tried or handed to its language: the
// same at every door, whether a page, a neighbour or a seed knocks.
//
// Its parameters are always whole. A source may be half written and an example
// may expect nothing yet, but everybody who reads a draft - the form a try is
// filled in on, the compiler, the assistant - reads its parameters, and none
// of them has to ask what a broken one means.

/** a formula as it is handed in: its parameters are only said to be some */
export interface GivenText {
  readonly source: string
  readonly parameters: unknown
}

export type GivenContent = Omit<FormulaContent, 'parameters'> & GivenText

const tooLarge = (text: string, limit: number): boolean => Buffer.byteLength(text, 'utf8') > limit

export const readText = Effect.fnUntraced(function* ({ source, parameters }: GivenText) {
  if (tooLarge(source, SOURCE_LIMIT)) {
    return yield* new FormulaSourceTooLarge({ limit: SOURCE_LIMIT })
  }
  const issues = keptParameterIssues(parameters)
  if (issues.length > 0) return yield* new FormulaParametersInvalid({ issues })
  const text: FormulaText = {
    source,
    parameters: normalizeInputSchema(parameters as InputSchema),
  }
  return text
})

/** examples are kept with every saved state, so there is an end to them */
export const readExamples = <Example>(examples: readonly Example[]) =>
  examples.length > EXAMPLES_LIMIT || tooLarge(JSON.stringify(examples), EXAMPLES_LIMIT_BYTES)
    ? Effect.fail(new FormulaExamplesTooLarge({ limit: EXAMPLES_LIMIT_BYTES }))
    : Effect.succeed(examples)

export const readContent = Effect.fnUntraced(function* ({ language, ...given }: GivenContent) {
  const text = yield* readText(given)
  const examples = yield* readExamples(given.examples)
  return { language, ...text, examples } satisfies FormulaContent
})

/**
 * What tells one content from another, whatever order its keys are in: jsonb
 * gives them back in one of its own, so what was stored and the same sent
 * again agree in meaning and differ byte for byte.
 */
export const contentSha256 = ({ language, source, parameters, examples }: FormulaContent): string =>
  hashCanonicalJson({ language, source, parameters, examples })
