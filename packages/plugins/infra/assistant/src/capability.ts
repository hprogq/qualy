import { Data, Schema, type Effect } from 'effect'
import { Tool } from 'effect/ai'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'
import { Ai, type AiConversation, type AiOperation } from '@qualy/plugin-llm/plugin'
import type { ObjectReader } from '@qualy/plugin-ui-registry/plugin'
import type { Principal } from '@qualy/rbac-contract'
import type { Text } from '@qualy/text'
import type { NamespacedId } from '@qualy/ui-contract'

// What a plugin writes for the assistant to be able to use it
// (docs/adr/0014-assistant-platform-boundary.md).
//
// An ability, said once: what it is called, what it reads, what it can do and
// to whom. And its tools, each of which either reads something or carries out
// one of those operations. All of it is a plain value that can be looked at
// with nothing running; only the handlers of `Assistant.tools` meet a service.
//
// How the assistant behaves is not a plugin's to say, and there is no place
// here to say it: when a person is asked, what waiting and refusing mean, how
// a card is framed and what a model is told about it are the same for every
// ability. What an ability does say is told to a model only once it is opened.

/** Something an ability can do beyond reading. */
export interface AbilityOperation extends Omit<AiOperation, 'id'> {
  /**
   * How others notice it, in one short line of a card. An operation that
   * reaches others and does not say how is only said to.
   */
  readonly affects?: Text
  /**
   * What the keys of its card say, and how each thing came out, where there is
   * something plainer than allowing it: what is made is added, or it is not.
   */
  readonly words?: {
    /** the key that has so many of them done */
    readonly allow: (count: number) => Text
    readonly decline: Text
    readonly done: Text
    readonly left: Text
  }
}

export interface AbilityOptions<Operations extends string> extends Omit<
  AiConversation,
  'kind' | 'operations'
> {
  /**
   * The kinds of thing its tools are about, as the plugins that own them
   * declared them (`Ui.object`). Somebody who points at one opens the ability
   * with it, so a kind belongs to one ability; the tools of another may still
   * be about it.
   */
  readonly objects: readonly string[]
  readonly operations: Readonly<Record<Operations, AbilityOperation>>
  /** how to use its tools well, for a model, in English */
  readonly guide: string
  /** what an institution calls the things its guide speaks of */
  readonly terms?: Readonly<Record<string, Text>>
  /** completes “I can help you …” on a page that nothing was declared for, in a word or two */
  readonly offers: Text
  /**
   * What is worth doing once an operation is done, offered under the reply:
   * two at most. Something they would otherwise have to think of, and nothing
   * of it happens before they press it.
   */
  readonly after?: Partial<Readonly<Record<Operations, readonly Ask[]>>>
}

/** Something to begin with, offered where nothing has been said yet. */
export interface Ask {
  /** a drawing of the shared icon set, by its name */
  readonly icon: string
  /** what is asked for, in a few words */
  readonly label: Text
  /** the words it is sent in, where those few would leave a model to guess at the rest */
  readonly says?: Text
  /** what comes of it or what it takes, in one short line */
  readonly hint?: Text
  /** they have to say more before it can be sent: how it begins, put in the input */
  readonly fill?: Text
  /** the same where there is no beginning to give: what the empty input says of what to write */
  readonly wants?: Text
  /** they choose material first (`Assistant.material`), and that begins it */
  readonly material?: {
    readonly from: NamespacedId
    /** what the key of the window is called, which sends it */
    readonly act: Text
  }
}

/** One that depends on what is on the page. */
export interface PlaceAsk<R = never> extends Ask {
  /**
   * Something there waits to be seen to. It is offered only while that is so,
   * and then before the others.
   */
  readonly due?: Effect.Effect<
    (
      thing: { readonly id: string; readonly within: string | undefined },
      reader: ObjectReader,
    ) => Effect.Effect<boolean, unknown>,
    never,
    R
  >
}

/** What an ability offers on one page, or on every page about one kind of thing. */
export interface PlaceOffers<R = never> {
  /**
   * Completes “I can help you …”; `name` is what the thing on the page is
   * called. One that only adds something to begin with says nothing here.
   */
  readonly offers?: (name: string) => Text
  readonly asks: readonly PlaceAsk<R>[]
}

export interface DeclaredPlaces<R = unknown> {
  readonly ability: string
  /** by the kind of thing a page is about, or by the id of a page */
  readonly places: Readonly<Record<string, PlaceOffers<R>>>
}

export const PlaceDeclarations = ExtensionPoint.make<DeclaredPlaces>(
  '@qualy/plugin-assistant/places',
  { phase: 'runtime' },
)

/** One text that was chosen to go along with a message, all of it. */
export interface MaterialText {
  /** what it is called where it was chosen */
  readonly name: string
  /** the one name it has among all there are, by which a reply can speak of it */
  readonly cite: string
  readonly text: string
  /** what it is a part of, whose page shows it there */
  readonly object?: Omit<Target, 'version'> & { readonly type: string; readonly id: string }
}

/**
 * Something of the product's that people can send along with a message, as
 * they can a file: chosen in a window of the plugin that declares it, and read
 * here when it is sent, by what the sender may read. It is theirs from then
 * on, like anything else they wrote.
 */
export interface MaterialDefinition<R = never> {
  /** the item of `assistantMaterials` whose window it is chosen in */
  readonly id: NamespacedId
  readonly icon: string
  readonly label: Text
  /** in the order they were chosen; what is not there for the sender is left out */
  readonly read: Effect.Effect<
    (
      chosen: readonly {
        readonly id: string
        readonly within?: { readonly type: string; readonly id: string } | undefined
      }[],
      reader: ObjectReader,
    ) => Effect.Effect<readonly MaterialText[], unknown>,
    never,
    R
  >
}

export interface DeclaredMaterial<R = unknown> {
  /** it is offered to whoever can use this ability */
  readonly ability: string
  readonly material: MaterialDefinition<R>
}

export const MaterialDeclarations = ExtensionPoint.make<DeclaredMaterial>(
  '@qualy/plugin-assistant/materials',
  { phase: 'runtime' },
)

/** The words for a call: what it is doing, what it did, and how that went. */
export interface Step {
  /** while it runs: “Looking for rooms” */
  readonly doing: Text
  /** once it is over, however it went: “Look for rooms” */
  readonly label: Text
  /** how it came out, where there is more to say than that it did or did not */
  readonly outcome?: Text | undefined
  /** which one it was about; what is not said here is taken from earlier steps */
  readonly object?: Partial<Omit<Target, 'version'>> | undefined
  /** where it was about nothing yet: the words it went by, such as those searched for */
  readonly by?: string | undefined
}

/** What a call is about to do, while a model is still writing it. */
export interface Forming extends Pick<Step, 'doing' | 'object' | 'by'> {
  /**
   * The names of several things it is writing, as far as they are there. The
   * last one counts as the one it is at, and the others as written.
   */
  readonly names?: readonly string[]
  /** a text that is worth following as it is written, such as source */
  readonly text?: string | undefined
}

/**
 * As much as there is of something that is still being written: any part may
 * be missing, and the last string of it may be cut off. Nothing in it has been
 * checked, so it can be shown and must not be used.
 */
export type Unfinished<Whole> = Whole extends string | number | boolean | null | undefined
  ? Whole | undefined
  : Whole extends readonly (infer One)[]
    ? readonly Unfinished<One>[] | undefined
    : { readonly [Key in keyof Whole]?: Unfinished<Whole[Key]> }

/** How a call went. There is none while it runs, or if it never got to run. */
export type Outcome<Result> =
  | { readonly kind: 'done'; readonly result: Result }
  | { readonly kind: 'refused'; readonly code: string; readonly details: unknown }

/** One line of a card that needs no component of its own. */
export interface Fact {
  readonly label: Text
  readonly value: Text | string | number
}

/** decoded and encoded with no service at hand */
type Plain = Schema.Constraint & {
  readonly DecodingServices: never
  readonly EncodingServices: never
}
type Fields = { readonly [name: string]: Plain }
type Values<Names extends Fields> = Schema.Struct<Names>['Type']

interface ToolOptions<Names extends Fields, Result extends Plain> {
  readonly name: string
  /** what it does and when to use it, for a model, in English */
  readonly description: string
  readonly parameters: Names
  /** what a model gets back */
  readonly result: Result
  /** the kind of thing it is about, whoever registered it */
  readonly object?: string
  readonly say: (parameters: Values<Names>, outcome?: Outcome<Result['Type']>) => Step
  /**
   * The words for it before it can be said what exactly it does. A model takes
   * as long to write a call as it takes to write a reply of that length, and
   * for all of that time this is what its reader sees. Without it they only
   * see that something is going on.
   */
  readonly forming?: (given: Unfinished<Values<Names>>) => Forming
}

/**
 * Something a read found that a reply can rest on, and its reader can look at.
 *
 * Wherever a reply has its name, letter for letter, it can be pressed there
 * and shows what was found. A name nothing was found under stays plain words:
 * that is how a reader tells a source from something that sounds like one.
 */
export interface Cite {
  readonly name: string
  /** what it says, in Markdown */
  readonly text: string
  /** what it is a part of, which may have a page of its own */
  readonly object?: { readonly type: string } & Omit<Target, 'version'>
}

type Words = Text | string | number

/** what a few numbers say, told beside one another */
export interface FiguresBlock {
  readonly kind: 'figures'
  /** two to six of them */
  readonly items: readonly { readonly label: Words; readonly value: Words; readonly note?: Words }[]
}
/** how much of something stands how: its parts together are all of it */
export interface PartsBlock {
  readonly kind: 'parts'
  readonly items: readonly {
    readonly label: Words
    readonly count: number
    /** what it means for whoever looks: over, under way, still to come, or in need of somebody */
    readonly tone: 'done' | 'going' | 'ahead' | 'wanting'
  }[]
}
/** things by their names, each of which may lead to its page */
export interface ThingsBlock {
  readonly kind: 'things'
  readonly items: readonly {
    readonly name: Text | string
    readonly about?: Words | undefined
    readonly end?: Words | undefined
    /** it waits for somebody */
    readonly due?: boolean
    readonly object?: ({ readonly type: string } & Omit<Target, 'version' | 'name'>) | undefined
  }[]
  /** how many there are in all, where these are only the first */
  readonly total?: number
}
/** the same told of several, line by line */
export interface TableBlock {
  readonly kind: 'table'
  readonly columns: readonly Words[]
  readonly rows: readonly (readonly Words[])[]
  readonly total?: number
}
export type ResultBlock = FiguresBlock | PartsBlock | ThingsBlock | TableBlock

/**
 * What a read found, for its reader to look at instead of reading it in a
 * sentence. The platform draws it, and everything in it comes from the result:
 * a model says where in its reply it stands and can change nothing of it.
 */
export interface ResultCard {
  readonly title: Words
  /** as of when, or of what it is, in one short line */
  readonly note?: Words | undefined
  readonly blocks: readonly ResultBlock[]
  /** the page that has all of it */
  readonly page?: {
    readonly id: NamespacedId
    readonly object?: { readonly type: string; readonly id: string } | undefined
    readonly within?: { readonly type: string; readonly id: string } | undefined
    /** which of its parts */
    readonly view?: string | undefined
  }
}

type ReadOptions<Names extends Fields, Result extends Plain> = ToolOptions<Names, Result> & {
  readonly cites?: (result: Result['Type']) => readonly Cite[]
  /** nothing for a result there is nothing to see of */
  readonly card?: (result: Result['Type']) => ResultCard | undefined
}

/** the parameters that are lists */
type ListsOf<Names extends Fields> = {
  readonly [Name in keyof Names]: Names[Name]['Type'] extends readonly unknown[] ? Name : never
}[keyof Names]

/** What a person decides on is drawn by the plugin's own component, or is a list of facts. */
type Shown<Card> =
  | { readonly component: NamespacedId; readonly facts?: undefined }
  | { readonly facts: (card: Card) => readonly Fact[]; readonly component?: undefined }

type OperationOptions<
  Names extends Fields,
  Result extends Plain,
  Card extends Plain,
  Detail extends Plain,
> = ToolOptions<Names, Result> & {
  /** the kind of thing it changes, which every card names */
  readonly object: string
  /** what a person decides on, of one thing, all of it worked out by the server */
  readonly card: Card
  /** what is only fetched once somebody looks closer */
  readonly detail?: Detail
  /**
   * The parameter that lists what it is done to, for one that makes a line of
   * its card out of each. A person may then decide on any of them by itself,
   * and it is worked out with only those that were decided on.
   */
  readonly each?: ListsOf<Names>
} & Shown<Card['Type']>

/** the parameters every operation takes, which only the platform reads */
const SUBMISSION = {
  note: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(400)).annotate({
    description:
      'One short sentence for the person: what this is for or rests on. The card lists what is in it, so do not.',
  }),
  replaces: Schema.optional(
    Schema.Int.annotate({
      description: 'The number of the pending change that this one replaces. Leave it out if none.',
    }),
  ),
  remaining: Schema.optional(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(400)).annotate({
      description:
        'Only when the person asked for more than this change: what is still to be done after it. You are called again for exactly that once the change is done. Leave it out if nothing is left; it is not for suggestions, nor for their decision.',
    }),
  ),
}
export type Submission = Values<typeof SUBMISSION>

interface Defined<Parameters, Result> {
  readonly ability: string
  /** as a model is shown it */
  readonly tool: Tool.Any
  readonly object: string | undefined
  readonly result: Schema.Codec<Result, unknown>
  readonly say: (parameters: Parameters, outcome?: Outcome<Result>) => Step
  /** given what could be read of a call by then, which may be anything */
  readonly forming: ((given: any) => Forming) | undefined
}

export interface ReadTool<Parameters = any, Result = any> extends Defined<Parameters, Result> {
  readonly kind: 'read'
  readonly parameters: Schema.Codec<Parameters, unknown>
  readonly cites: ((result: Result) => readonly Cite[]) | undefined
  readonly card: ((result: Result) => ResultCard | undefined) | undefined
}

export interface OperationTool<
  Parameters = any,
  Result = any,
  Card = any,
  Detail = any,
> extends Defined<Parameters, Result> {
  readonly kind: 'operation'
  readonly object: string
  /** which of the ability's operations it carries out */
  readonly operation: string
  readonly parameters: Schema.Codec<Parameters & Submission, unknown>
  readonly card: Schema.Codec<Card, unknown>
  readonly detail: Schema.Codec<Detail, unknown> | undefined
  /** the parameter each line of its card comes from, where each can be decided on by itself */
  readonly each: string | undefined
  readonly component: NamespacedId | undefined
  readonly facts: ((card: Card) => readonly Fact[]) | undefined
}

export type AbilityTool = ReadTool | OperationTool

/** For whom a tool is run, and in which conversation. */
export interface ToolContext {
  readonly principal: Principal
  readonly conversationId: string
  readonly quoted: Quoted
  readonly earlier: Earlier
  /**
   * A file of the conversation by the number a model calls it by. It lies in
   * the personal space of whoever talks, who can take it away at any time:
   * what has to outlast that is handed in first (`Storage.handIn`).
   */
  readonly file: (number: number) => AttachedFile | undefined
}

export interface AttachedFile {
  readonly attachmentId: string
  readonly name: string
}

/** A read may also be told by the name a thing has in its reader's language. */
export interface ReadContext extends ToolContext {
  readonly locale: SupportedLocale
  /** the zone of the clock they read, for what has none of its own; UTC where nobody said */
  readonly zone: string
}

/** A passage as it stands where it was found, and what that is. */
export interface Passage {
  readonly text: string
  /** none for what the person typed or answered themselves */
  readonly of?:
    | {
        /** what the file, or the text of the product's, is called */
        readonly name: string
        /** for one that was chosen to go along with a message: as what, and in which window */
        readonly material?: { readonly from: string; readonly id: string } | undefined
        /** what it is a part of */
        readonly object?: Omit<Target, 'version'> | undefined
      }
    | undefined
}

/**
 * These words as the person gave them here, in a message, an answer or
 * something that went along with one, up to the moment the tool was called;
 * or as a tool found them that says its reader can look them up (`cites`). A
 * model may have spaced or punctuated them its own way; what comes back is
 * the text itself. Undefined where nobody but the model said it.
 *
 * An answer they picked was worded by the model and settled by them. It
 * counts where that is asked for: as what somebody decided, never as a
 * passage of theirs to hand on.
 */
export type Quoted = (words: string, among?: { readonly picked: boolean }) => Passage | undefined

/**
 * What this ability's own tools were asked in this conversation before the
 * reply the call came in, and what they answered, the oldest first. A card
 * can say of it what somebody ought to know who sees only what came last.
 */
export type Earlier = () => readonly Answered[]
export interface Answered {
  readonly tool: string
  /** as the model sent them, which may be anything */
  readonly parameters: unknown
  /** as the model was told: for a tool that would not do it, `{ error, details }` */
  readonly result: unknown
}

/** what a tool was worked out from is no longer so; a model reads it again and starts over */
export const MOVED = 'moved'

/**
 * A tool that will not do what it was asked: the code and details go to the
 * model, which corrects itself, and to `say`, which has the words for a reader.
 *
 * One code means something to the platform: `MOVED`, for an operation on
 * something that has changed since it was read.
 */
export class Refused extends Data.TaggedError('Refused')<{
  readonly code: string
  readonly details: unknown
  /** the same request may well succeed in a moment */
  readonly transient: boolean
}> {}

export const refused = (
  code: string,
  { details = null, transient = false }: { details?: unknown; transient?: boolean } = {},
): Refused => new Refused({ code, details, transient })

export type ReadHandler<Parameters, Result> = (
  parameters: Parameters,
  context: ReadContext,
) => Effect.Effect<Result, Refused>

/** what an operation is done to; one that does not exist yet has no id */
export interface Target {
  readonly id?: string | undefined
  readonly name: string
  readonly version?: string | undefined
  /** what it is kept in, for one whose page is one of that */
  readonly within?: { readonly type: string; readonly id: string } | undefined
}

export interface Done<Result> {
  readonly object: Target & { readonly id: string }
  readonly result: Result
}

/**
 * An operation worked out in full and not yet done.
 *
 * It is worked out again when somebody has decided, and done only if it comes
 * to the same: nothing in the target, the card or the detail may change by
 * itself, such as a duration or the time of day.
 */
export type Ready<Result, Card, Detail = undefined> = {
  readonly object: Target
  readonly card: Card
  /** writes to the database and nothing else, in a transaction it is given */
  readonly commit: Effect.Effect<Done<Result>, Refused>
} & (undefined extends Detail ? { readonly detail?: undefined } : { readonly detail: Detail })

/**
 * What an operation comes to: nothing, one thing, or several on one card. Of
 * several a person may leave out any, and those they decide on in one go are
 * done in this order, all of them or none.
 */
export type Prepared<Result, Card, Detail = undefined> =
  | 'unchanged'
  | Ready<Result, Card, Detail>
  | readonly Ready<Result, Card, Detail>[]

/** What became of a change that somebody took to a page instead of deciding on it. */
export type Standing<Result> = 'applies' | 'moved' | Done<Result>

export interface OperationHandler<Parameters, Result, Card, Detail> {
  readonly prepare: (
    parameters: Parameters,
    context: ToolContext,
  ) => Effect.Effect<Prepared<Result, Card, Detail>, Refused>
  /** only where a page can do it as well, for a card about one thing */
  readonly standing?: (
    parameters: Parameters,
    context: ToolContext,
  ) => Effect.Effect<Standing<Result>, Refused>
  /**
   * Only where a page can make what is not there yet: whether the thing of
   * this id, which a page says it made out of it, is one that somebody could
   * have made so. What they changed about it first is theirs.
   */
  readonly made?: (
    id: string,
    parameters: Parameters,
    context: ToolContext,
  ) => Effect.Effect<Done<Result>, Refused>
}

export type HandlerOf<One> =
  One extends OperationTool<infer Parameters, infer Result, infer Card, infer Detail>
    ? OperationHandler<Parameters, Result, Card, Detail>
    : One extends ReadTool<infer Parameters, infer Result>
      ? ReadHandler<Parameters, Result>
      : never

type Tools = Readonly<Record<string, AbilityTool>>
export type HandlersOf<Declared extends Tools> = {
  readonly [Name in keyof Declared]: HandlerOf<Declared[Name]>
}

/** An ability as the platform reads it. */
export interface DeclaredAbility extends Omit<AbilityOptions<string>, 'operations'> {
  readonly declaration: AiConversation
  readonly operations: Readonly<Record<string, AbilityOperation>>
}

/** The feature that declares an ability, and what its tools are written with. */
export type Ability<Operations extends string> = PluginFeature & {
  readonly ability: DeclaredAbility
  readonly read: <Names extends Fields, Result extends Plain>(
    options: ReadOptions<Names, Result>,
  ) => ReadTool<Values<Names>, Result['Type']>
  readonly operation: <
    Names extends Fields,
    Result extends Plain,
    Card extends Plain,
    Detail extends Plain = never,
  >(
    id: Operations,
    options: OperationOptions<Names, Result, Card, Detail>,
  ) => OperationTool<
    Values<Names>,
    Result['Type'],
    Card['Type'],
    [Detail] extends [never] ? undefined : Detail['Type']
  >
}

/** the id an operation has in the terms, in a record and in the audit trail */
export const operationId = (ability: string, operation: string): string => `${ability}.${operation}`

const capability = <const Operations extends string>(
  options: AbilityOptions<Operations>,
): Ability<Operations> => {
  const { objects, operations, guide, terms, offers, after, ...declared } = options
  const { code } = options
  const declaration: AiConversation = {
    kind: 'conversation',
    ...declared,
    operations: Object.entries<AbilityOperation>(operations).map(
      ([id, { label, undo, reach }]) => ({ id: operationId(code, id), label, undo, reach }),
    ),
  }
  const define = (given: ToolOptions<Fields, Plain>, parameters: Fields) => ({
    ability: code,
    tool: Tool.make(given.name, {
      description: given.description,
      parameters: Schema.Struct(parameters),
      success: given.result,
    }),
    object: given.object,
    parameters: Schema.Struct(parameters),
    result: given.result,
    say: given.say,
    forming: given.forming,
  })
  return {
    ...Ai.declare(declaration),
    ability: { ...options, declaration },
    read: (given) =>
      ({
        kind: 'read',
        ...define(given as never, given.parameters),
        cites: given.cites,
        card: given.card,
      }) as never,
    operation: (id, given) => {
      const { card, detail, each, component, facts, parameters } = given
      for (const name of Object.keys(SUBMISSION))
        if (name in parameters) throw new Error(`${given.name} names a parameter "${name}"`)
      return {
        kind: 'operation',
        operation: id,
        ...define(given as never, { ...parameters, ...SUBMISSION }),
        card,
        detail,
        each,
        component,
        facts,
      } as never
    },
  }
}

/** One ability's tools, and what binds them to the services that answer. */
export interface AbilityTools {
  readonly ability: DeclaredAbility
  readonly tools: Tools
  readonly bind: Effect.Effect<Readonly<Record<string, unknown>>, never, unknown>
}

export const AbilityDeclarations = ExtensionPoint.make<AbilityTools>(
  '@qualy/plugin-assistant/abilities',
  { phase: 'runtime' },
)

/** the tools the platform brings itself; no ability may take or mention their names */
export const PLATFORM_TOOLS = [
  'open_ability',
  'ask_user',
  'read_help',
  'change_status',
  'withdraw_change',
  'read_file',
  'search_file',
  'look_at_page',
] as const

/** how much an ability may say; a model reads all of it whenever it is open */
export const LIMITS = { guideBytes: 8 * 1024, descriptionBytes: 600, tools: 12, after: 2 } as const

export interface AbilityCatalog {
  readonly abilities: ReadonlyMap<string, DeclaredAbility>
  /** the ability each kind of thing belongs to */
  readonly objects: ReadonlyMap<string, string>
  readonly tools: ReadonlyMap<string, { readonly key: string; readonly definition: AbilityTool }>
}

/** every ability checked by itself and against the others, before anything runs */
/**
 * Somewhere in these parameters is a number or one of a few words. A model
 * then writes the number as a word, and goes on doing so however often it is
 * refused (docs/notes/effect-ai.md). Where any text may stand it is not
 * refused, and the tool can still read the number out of it.
 */
const wordsOrNumbers = (schema: unknown): boolean => {
  if (typeof schema !== 'object' || schema === null) return false
  const { anyOf = [] } = schema as { anyOf?: readonly { type?: unknown; enum?: unknown }[] }
  const texts = anyOf.filter(({ type }) => type === 'string')
  return (
    (anyOf.some(({ type }) => type === 'number' || type === 'integer') &&
      texts.length > 0 &&
      texts.every((one) => one.enum !== undefined)) ||
    Object.values(schema).some(wordsOrNumbers)
  )
}

export const compileAbilities = (
  contributions: readonly Pick<AbilityTools, 'ability' | 'tools'>[],
): AbilityCatalog => {
  const refuse = (what: string): never => {
    throw new Error(`assistant abilities: ${what}`)
  }
  const abilities = new Map<string, DeclaredAbility>()
  const objects = new Map<string, string>()
  const tools = new Map<string, { key: string; definition: AbilityTool }>()
  for (const { ability, tools: declared } of contributions) {
    const { code } = ability
    if (abilities.has(code)) refuse(`the tools of ${code} are given twice`)
    abilities.set(code, ability)
    for (const type of ability.objects) {
      const previous = objects.get(type)
      if (previous) refuse(`"${type}" belongs to ${previous} and to ${code}`)
      objects.set(type, code)
    }
    const { guide } = ability
    if (!guide.trim()) refuse(`${code} has no guide`)
    if (Buffer.byteLength(guide) > LIMITS.guideBytes) refuse(`the guide of ${code} is too long`)
    const named = PLATFORM_TOOLS.find((name) => guide.includes(name))
    if (named) refuse(`the guide of ${code} speaks of ${named}, which is not its own`)
    for (const [id, asks] of Object.entries(ability.after ?? {}))
      if ((asks?.length ?? 0) > LIMITS.after)
        refuse(`${operationId(code, id)} has more than ${LIMITS.after} things to go on with`)
    const entries = Object.entries(declared)
    if (!entries.length || entries.length > LIMITS.tools)
      refuse(`${code} has ${entries.length} tools`)
    const carried = new Set<string>()
    for (const [key, definition] of entries) {
      const name: string = definition.tool.name
      if (definition.ability !== code) refuse(`${name} was written for ${definition.ability}`)
      if (!/^[a-z][a-z0-9_]{0,63}$/.test(name)) refuse(`${code} names a tool "${name}"`)
      if (tools.has(name) || (PLATFORM_TOOLS as readonly string[]).includes(name))
        refuse(`there is a tool "${name}" already`)
      const { description = '' } = definition.tool
      if (!description.trim() || Buffer.byteLength(description) > LIMITS.descriptionBytes)
        refuse(`${name} is not described in ${LIMITS.descriptionBytes} bytes`)
      if (wordsOrNumbers(Tool.getJsonSchema(definition.tool)))
        refuse(`${name} takes a number or a word in one parameter, and is only ever given words`)
      if (definition.kind === 'operation') carried.add(definition.operation)
      tools.set(name, { key, definition })
    }
    for (const id of Object.keys(ability.operations))
      if (!carried.has(id)) refuse(`nothing carries out ${operationId(code, id)}`)
  }
  for (const [name, { definition }] of tools)
    if (definition.object !== undefined && !objects.has(definition.object))
      refuse(`${name} is about "${definition.object}", which belongs to no ability`)
  return { abilities, objects, tools }
}

export const Assistant = {
  /**
   * An ability a person uses in a conversation. The institution is asked about
   * the whole of it before it opens, and each person before their first use.
   */
  capability,

  /** The tools of an ability, with the services that answer for them. */
  tools: <const Declared extends Tools, Services>(
    { ability }: { readonly ability: DeclaredAbility },
    tools: Declared,
    bind: Effect.Effect<HandlersOf<Declared>, never, Services>,
  ): PluginFeature => Plugin.contribute(AbilityDeclarations, { ability, tools, bind }),

  /**
   * What an ability offers where somebody is, by the kind of thing the page
   * is about or by the page's id. The page knows nothing of it.
   */
  here: <Services = never>(
    { ability }: { readonly ability: DeclaredAbility },
    places: Readonly<Record<string, PlaceOffers<Services>>>,
  ): PluginFeature =>
    Plugin.contribute(PlaceDeclarations, {
      ability: ability.code,
      places,
    }),
  /** something that can go along with a message, for whoever can use this ability */
  material: <Services = never>(
    { ability }: { readonly ability: DeclaredAbility },
    material: MaterialDefinition<Services>,
  ): PluginFeature => Plugin.contribute(MaterialDeclarations, { ability: ability.code, material }),
}
