import { Effect, Schema as S, SchemaIssue } from 'effect'
import { LanguageModel, Tool } from 'effect/ai'
import { PLATFORM_TOOLS, refused, type Refused } from '../capability.ts'

// The tools every conversation has, whatever has been opened in it. They do
// nothing outside the conversation, so nobody is asked about them.

const sentence = S.String.check(S.isMinLength(1), S.isMaxLength(1000))
/** as many topics as are read for one question */
const HELP_AT_ONCE = 4
const change = S.Int.annotate({ description: 'The number of the change.' })

export const platform = {
  open_ability: Tool.make('open_ability', {
    description:
      'Open one of the listed abilities. Returns its guide and makes its tools available from your next step.',
    parameters: S.Struct({ code: S.String.annotate({ description: 'The code from the list.' }) }),
  }),
  ask_user: Tool.make('ask_user', {
    description: 'Ask the person one question. Use one call per question, all in the same reply.',
    parameters: S.Struct({
      question: sentence,
      options: S.optional(
        S.Array(sentence).check(S.isMaxLength(10)).annotate({
          description:
            'The choices, if there are any. The person can always write their own answer.',
        }),
      ),
    }),
  }),
  read_help: Tool.make('read_help', {
    description:
      'Read how something is done or what something means in Qualy. A topic of the list tells one thing; the id of a page tells everything there is on that page for this person. Take all that the question touches in one call.',
    parameters: S.Struct({
      topics: S.Array(
        S.String.annotate({ description: 'The id of a topic, or of a page, from the lists.' }),
      ).check(S.isMinLength(1), S.isMaxLength(HELP_AT_ONCE)),
    }),
  }),
  change_status: Tool.make('change_status', {
    description:
      'See what became of a change you submitted. While it is pending it waits for the person, and you hear of it when they have decided.',
    parameters: S.Struct({ change }),
  }),
  withdraw_change: Tool.make('withdraw_change', {
    description: 'Withdraw a pending change you submitted.',
    parameters: S.Struct({ change }),
  }),
} satisfies Record<(typeof PLATFORM_TOOLS)[number], Tool.Any>

export type PlatformTool = keyof typeof platform
export const isPlatform = (name: string): name is PlatformTool => Object.hasOwn(platform, name)
export const PLATFORM: readonly Tool.Any[] = PLATFORM_TOOLS.map((name) => platform[name])

/** what the tools of a request add to its size */
export const toolBytes = (tools: readonly Tool.Any[]): number =>
  tools.length * 128 +
  Buffer.byteLength(
    JSON.stringify(
      tools.map((tool) => [
        tool.name,
        tool.description,
        LanguageModel.defaultCodecTransformer(tool.parametersSchema).jsonSchema,
      ]),
    ),
  )

/** the longest answer of a tool a model is given back; longer ones it could not work with */
export const RESULT_BYTES = 32 * 1024

/**
 * What a model asked for, or what is wrong with it. The answer says where and
 * what was expected and never repeats what was sent, which may be anything.
 */
export const decodeParameters = <Parameters>(
  schema: S.Codec<Parameters, unknown>,
  input: unknown,
): Effect.Effect<Parameters, Refused> =>
  S.decodeUnknownEffect(schema)(input, { onExcessProperty: 'error', errors: 'all' }).pipe(
    Effect.mapError((error) =>
      refused('invalid-parameters', {
        details: SchemaIssue.makeFormatterStandardSchemaV1()(error.issue)
          .issues.slice(0, 5)
          .map(({ path, message }) => ({
            path: (path ?? []).map(String).join('.').slice(0, 128),
            expected: message.split(', got ')[0]!.slice(0, 180),
          })),
      }),
    ),
  )
