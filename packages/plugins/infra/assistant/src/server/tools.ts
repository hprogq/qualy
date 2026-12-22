import { Effect, Schema as S, SchemaIssue } from 'effect'
import { LanguageModel, Tool } from 'effect/ai'
import { PLATFORM_TOOLS, refused, type Refused } from '../capability.ts'

// The tools every conversation has, whatever has been opened in it. They do
// nothing outside the conversation, so nobody is asked about them.

const sentence = S.String.check(S.isMinLength(1), S.isMaxLength(1000))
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
  offer_page: Tool.make('offer_page', {
    description: 'Show the person a button that opens one of the listed pages.',
    parameters: S.Struct({
      page: S.String.annotate({ description: 'The page id from the list.' }),
      id: S.optional(
        S.String.annotate({
          description: 'Which one to open, for a page about one thing that came up here.',
        }),
      ),
    }),
  }),
  change_status: Tool.make('change_status', {
    description: 'See what became of a change you submitted.',
    parameters: S.Struct({ change }),
  }),
  withdraw_change: Tool.make('withdraw_change', {
    description: 'Withdraw a pending change you submitted.',
    parameters: S.Struct({ change }),
  }),
  set_goal: Tool.make('set_goal', {
    description:
      'Note what the person wants to achieve, for their overview of this conversation. Call it along with other tools, never by itself.',
    parameters: S.Struct({ goal: sentence }),
  }),
  record_decision: Tool.make('record_decision', {
    description:
      'Note something the person decided, for their overview of this conversation. Call it along with other tools, never by itself.',
    parameters: S.Struct({
      statement: sentence,
      evidence: sentence.annotate({ description: 'Their own words, exactly as they wrote them.' }),
    }),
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
