import { Effect, Schema as S, SchemaIssue } from 'effect'
import { LanguageModel, Tool } from 'effect/ai'
import { PLATFORM_TOOLS, refused, type Refused } from '../capability.ts'

// The tools every conversation has, whatever has been opened in it. They do
// nothing outside the conversation, so nobody is asked about them.

const sentence = S.String.check(S.isMinLength(1), S.isMaxLength(1000))
/** as many topics as are read for one question */
const HELP_AT_ONCE = 4
/** as many wordings as are tried in one search */
const WORDINGS = 6
/** as many pages or parts as are read in one call */
export const PAGES_READ = 10
const file = S.Int.annotate({ description: 'The number of the file.' })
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
  read_file: Tool.make('read_file', {
    description:
      'Read pages of a file of this conversation, or parts of one that has no pages. Up to 10 at once. "look" marks a page with more on it than its words: a scan, a picture or a chart.',
    parameters: S.Struct({
      file,
      from: S.Int.check(S.isGreaterThan(0)).annotate({ description: 'The first page or part.' }),
      count: S.optional(
        S.Int.check(S.isBetween({ minimum: 1, maximum: PAGES_READ })).annotate({
          description: 'How many; 1 if left out.',
        }),
      ),
    }),
  }),
  search_file: Tool.make('search_file', {
    description:
      'Find where something stands in a file of this conversation, trying several wordings at once: the pages or parts that have one of them, with what is around. "nowhere" lists the wordings the file does not have, "more" counts further pages. When every sensible wording is nowhere and no page is left to look at, the file does not have it: say so, and do not read it through to make sure.',
    parameters: S.Struct({
      file,
      words: S.Array(sentence).check(S.isMinLength(1), S.isMaxLength(WORDINGS)).annotate({
        description:
          'The wordings to try, the most likely first. Of one with blanks in it, every word has to be on the page.',
      }),
    }),
  }),
  look_at_page: Tool.make('look_at_page', {
    description:
      'See a page of a file as it looks, for what its words do not tell: scans, pictures, stamps, charts, layout. It is shown to you right after.',
    parameters: S.Struct({
      file,
      page: S.Int.check(S.isGreaterThan(0)).annotate({ description: 'The page or part.' }),
    }),
  }),
} satisfies Record<(typeof PLATFORM_TOOLS)[number], Tool.Any>

export type PlatformTool = keyof typeof platform
export const isPlatform = (name: string): name is PlatformTool => Object.hasOwn(platform, name)
/** the ones about files: there where a conversation has any, and slow enough to run by themselves */
export const FILING = ['read_file', 'search_file', 'look_at_page'] as const
export type FilingTool = (typeof FILING)[number]
export const isFiling = (name: string): name is FilingTool =>
  (FILING as readonly string[]).includes(name)
export const PLATFORM: readonly Tool.Any[] = PLATFORM_TOOLS.flatMap((name) =>
  isFiling(name) ? [] : [platform[name]],
)
export const FILE_TOOLS: readonly Tool.Any[] = FILING.map((name) => platform[name])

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
