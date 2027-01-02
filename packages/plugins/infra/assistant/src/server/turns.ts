import { Cause, Deferred, Effect, Fiber, Schema as S, Stream } from 'effect'
import { Prompt } from 'effect/ai'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { Orm, QueryFailed } from '@qualy/plugin-database/server'
import { Llm, LlmFeatures } from '@qualy/plugin-llm/server'
import type { Principal } from '@qualy/rbac-contract'
import { render, text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import {
  operationId,
  refused,
  type OperationTool,
  type ReadContext,
  type Refused,
  type ToolContext,
} from '../capability.ts'
import type { AssistantRefused } from '../errors.ts'
import { makeAlong } from './along.ts'
import type { Approvals, Worked } from './approvals.ts'
import {
  PENDING_LIMIT,
  artifactOf,
  changesIn,
  continues,
  grantFor,
  isSame,
  statusFor,
  supersededBy,
  toldOf,
  turnedDown,
  untold,
} from './changes.ts'
import { AssistantConfig } from './config.ts'
import type { Core } from './core.ts'
import { FEATURE, db, end, latest, noteAbilities, owned, type Conversation } from './db.ts'
import { DISCARDED, cutBy, failureCode } from './ending.ts'
import { runFiling, withPictures, type Filed } from './files/told.ts'
import type { Reader } from './files/reader.ts'
import { COMPACT_BYTES, cutAt, type Digest } from './digest.ts'
import { fileAmong, filed } from './files/kept.ts'
import { earlierIn } from './earlier.ts'
import { stepOf } from './entries.ts'
import {
  CUT,
  circles,
  decode,
  gateOf,
  isReply,
  resultPart,
  silent,
  spokeAt,
  toolMessage,
  zoneIn,
  type Came,
} from './log.ts'
import { cardAddress, nextCard } from './cards.ts'
import { linksIn } from './links.ts'
import { CLOSING, DIGESTING, NAMING, type Cut } from './prompt.ts'
import { quoting } from './quotes.ts'
import { open, type Log } from './store.ts'
import { titleIn } from './title.ts'
import {
  RESULT_BYTES,
  decodeParameters,
  isFiling,
  isPlatform,
  platform,
  type FilingTool,
} from './tools.ts'
import { ANSWER_FIRST, DECLINED, NOT_OPEN, UNAVAILABLE, UNKNOWN } from './transcript.ts'
import { workOf, type Work } from './work.ts'

// How a turn goes (docs/architecture/assistant.md, 5).
//
// A step asks the model once, runs what it called and writes all of it down
// at once. What is slow, the model and the tools, happens with nothing held
// open; before and after it the conversation is locked for a moment, and each
// time it is looked at again whether the turn is still wanted and what may
// still be used. So there is never a call without its answer in a
// conversation, wherever a turn is cut off.

const m = messageRefs<typeof M>(import.meta.url)

/** a call that never got to the tool it named */
const IDLE: ReadonlySet<Came> = new Set(['corrected', 'unavailable'])

/** how much one reply may call */
const CALLS = 12

/**
 * What each naming call came back with, word for word, used or not: where a
 * title came from has to be answerable afterwards, and the ledger holds no
 * words. It stays in the conversation, whose content it is, and leaves with it.
 */
interface Naming {
  readonly turnId: string
  /** the call's row in the model ledger */
  readonly callId: string
  readonly model: string
  readonly at: string
  readonly outcome: 'used' | 'rejected' | 'failed'
  readonly output: string
}
const namings = ({ workRecord }: Conversation) =>
  Array.isArray(workRecord['naming']) ? (workRecord['naming'] as readonly Naming[]) : []
/** who named it; until somebody does, it goes by its first words */
export const titleSource = ({
  workRecord,
}: Pick<Conversation, 'workRecord'>): 'model' | 'user' | 'fallback' => {
  const source = workRecord['titleSource']
  return source === 'user' || source === 'model' ? source : 'fallback'
}

/** what came of a call of an ability's tool, before it is written down */
type Ran =
  | {
      readonly came: Came
      readonly result: unknown
      /** there is something to see of it */
      readonly shows?: boolean
    }
  | {
      readonly tool: OperationTool
      readonly sent: unknown
      readonly note: string
      readonly replaces: number | undefined
      readonly remaining: string | undefined
      readonly context: ToolContext
      readonly worked: Worked
    }
/** where a turn stands after a step: it goes on, its model has ended it, or it is cut short */
type Stands = 'on' | 'over' | Cut

/** what is said while one of the tools about files runs */
const FILE_DOING = {
  read_file: m.readingFile,
  search_file: m.searchingFile,
  look_at_page: m.lookingAtFile,
} as const satisfies Record<FilingTool, unknown>

/** the sentence that is ready for a turn whose model does not close it either */
const CLOSED = {
  steps: 'closedOpen',
  budget: 'closedOpen',
  circles: 'closedStill',
  unusable: 'closedStill',
} as const satisfies Record<Cut, string>

/** what is said to a call in the end, with what is kept beside it */
type Tail<T extends readonly unknown[]> = T extends readonly [unknown, ...infer Rest] ? Rest : never

interface Said {
  readonly result: unknown
  readonly failed?: boolean
  readonly artifact?: object
}
const corrected = (error: string, more: object = {}): Extract<Ran, { came: Came }> => ({
  came: 'corrected',
  result: { error, ...more },
})
const unavailable = (error: string): Extract<Ran, { came: Came }> => ({
  came: 'unavailable',
  result: { error },
})
const refusalOf = ({ code, details }: Refused): Extract<Ran, { came: Came }> => ({
  came: code === 'too-large' ? 'too-large' : 'refused',
  result: { error: code, ...(details === null ? {} : { details }) },
})

/** a reply as it is kept, with the pages that it leads to */
const replied = (prompt: Prompt.Prompt, ...[pages, rows]: Tail<Parameters<typeof linksIn>>) => {
  const words = prompt.content.flatMap((message) =>
    message.role === 'assistant'
      ? message.content.flatMap((part) => (part.type === 'text' ? [part.text] : []))
      : [],
  )
  const links = linksIn(words.join('\n'), pages, rows)
  return { prompt, ...(Object.keys(links).length ? { artifact: { links } } : {}) }
}

export const makeTurns = Effect.fn('Assistant.turns')(function* (
  core: Core,
  approvals: Approvals,
  reader: Reader,
) {
  const { catalog, features, reads, conditions, withDb, safe, tx, active, access, may, compose } =
    core
  const model = yield* Llm
  const { turn: limits } = yield* AssistantConfig
  const scope = yield* Effect.scope
  const along = makeAlong(catalog, {
    ask_user: text(m.preparingQuestions),
    read_help: text(m.readingHelp),
    read_file: text(m.readingFile),
    search_file: text(m.searchingFile),
    look_at_page: text(m.lookingAtFile),
  })
  const fibers = new Map<string, Fiber.Fiber<void>>()

  /** the reply is in the conversation; one that broke off is still to be looked for */
  const written =
    (turnId: string) =>
    <A, E, R>(task: Effect.Effect<A, E, R>) =>
      Effect.tap(task, () => Effect.sync(() => along.wrote(turnId)))
  /** what is written down of a turn is there to be read once its transaction is over */
  const down =
    (turnId: string) =>
    <A, E, R>(task: Effect.Effect<A, E, R>) =>
      Effect.tap(task, () => Effect.sync(() => along.wroteDown(turnId)))
  const repliesIn = (rows: Log['rows'], turnId: string) =>
    rows.filter((row) => row.turnId === turnId && isReply(row)).length

  const ask = (
    as: Principal,
    id: string,
    turnId: string,
    request: Omit<Parameters<(typeof model)['streamTurn']>[0], 'as' | 'feature' | 'run'>,
    /** the last word of a turn is let through whatever it has spent */
    last = false,
  ) =>
    model
      .streamTurn({
        as,
        feature: FEATURE,
        run: {
          ref: `assistant:${id}:${turnId}`,
          ...(last ? {} : { credits: limits.credits }),
        },
        ...request,
      })
      .pipe(Stream.provideService(LlmFeatures, features))

  type Composed = Effect.Success<ReturnType<typeof compose>>

  /** one call of an ability's tool, with nothing held open */
  const run = Effect.fn('Assistant.run')(function* (
    as: Principal,
    id: string,
    turnId: string,
    call: Prompt.ToolCallPart,
    {
      open: opened,
      declined,
      standing,
      files,
      quoted,
      earlier,
      locale,
      zone,
    }: Composed &
      Pick<ReadContext, 'quoted' | 'locale' | 'zone'> & {
        readonly earlier: (ability: string) => ToolContext['earlier']
      },
    asking: boolean,
  ): Effect.fn.Return<Ran> {
    const definition = catalog.tools.get(call.name)?.definition
    if (!definition) return corrected(UNKNOWN)
    // the answer may change what is to be done
    if (asking) return corrected(ANSWER_FIRST)
    const { ability } = definition
    if (declined.has(ability)) return unavailable(DECLINED)
    if (!opened.includes(ability))
      return standing.get(ability)?.usable ? corrected(NOT_OPEN) : unavailable(UNAVAILABLE)
    if (!(yield* may(as, ability))) return unavailable(UNAVAILABLE)
    const step = stepOf(definition, call.params, undefined, undefined)
    if (step) along.run(turnId, definition, call.params, step)
    const context = {
      principal: as,
      conversationId: id,
      quoted,
      earlier: earlier(ability),
      file: fileAmong(files),
    }
    return yield* Effect.gen(function* () {
      const given = (yield* decodeParameters(definition.parameters, call.params)) as Record<
        string,
        unknown
      >
      if (definition.kind === 'operation') {
        const worked = yield* approvals.workOut(definition, given, context)
        if (worked === 'unchanged')
          return { came: 'unchanged', result: { status: 'unchanged' } } satisfies Ran
        return {
          tool: definition,
          sent: call.params,
          note: String(given['note']),
          replaces: given['replaces'] as number | undefined,
          remaining: given['remaining'] as string | undefined,
          context,
          worked,
        } satisfies Ran
      }
      const read = reads.get(call.name)
      if (!read) return corrected(UNKNOWN)
      const found = yield* read(given, { ...context, locale, zone })
      const result = yield* S.encodeEffect(definition.result)(found).pipe(Effect.orDie)
      if (Buffer.byteLength(JSON.stringify(result) ?? '') > RESULT_BYTES)
        return yield* refused('too-large')
      // whether there is anything to see of it is asked of what it found
      const shows = definition.card?.(found) !== undefined
      return { came: 'done', result, ...(shows ? { shows } : {}) } satisfies Ran
    }).pipe(
      Effect.catchTag('Refused', (refusal) =>
        Effect.succeed(
          refusal.code === 'invalid-parameters'
            ? corrected(refusal.code, { details: refusal.details })
            : refusalOf(refusal),
        ),
      ),
    )
  })

  /** a call about a file, which can take as long as opening it does */
  const fileCall = Effect.fn('Assistant.fileCall')(function* (
    as: Principal,
    turnId: string,
    files: readonly Filed[],
    call: Prompt.ToolCallPart & { readonly name: FilingTool },
    asking: boolean,
  ): Effect.fn.Return<Ran> {
    if (asking) return corrected(ANSWER_FIRST)
    const task = Effect.gen(function* () {
      const given = yield* decodeParameters(
        platform[call.name].parametersSchema as S.Codec<Parameters<typeof runFiling>[4], unknown>,
        call.params,
      )
      const name = files.find(({ number }) => number === given.file)?.name
      along.look(turnId, text(FILE_DOING[call.name]), name)
      const result = yield* runFiling(reader, as, files, call.name, given)
      return { came: 'done', result } satisfies Ran
    })
    return yield* task.pipe(
      Effect.catchTag('Refused', (refusal) =>
        Effect.succeed(
          refusal.code === 'invalid-parameters' || refusal.code === 'unknown-file'
            ? corrected(refusal.code, { details: refusal.details })
            : refusalOf(refusal),
        ),
      ),
    )
  })

  /** a call of the platform's own, answered out of the conversation itself */
  const answer = Effect.fn('Assistant.answer')(function* (
    call: Prompt.ToolCallPart & { readonly name: Exclude<keyof typeof platform, FilingTool> },
    log: Log,
    { abilities, open: opened, declined, helpOn }: Composed,
  ): Effect.fn.Return<
    Said | { readonly asks: Work['pending'][number] },
    Refused | Effect.Error<ReturnType<Log['settle']>>,
    Effect.Services<ReturnType<Log['settle']>>
  > {
    const given = <Tool extends keyof typeof platform>(name: Tool) =>
      decodeParameters(
        platform[name].parametersSchema as S.Codec<
          (typeof platform)[Tool]['parametersSchema']['Type'],
          unknown
        >,
        call.params,
      )
    const changeOf = (number: number) =>
      changesIn(log.rows).find((change) => change.number === number)
    switch (call.name) {
      case 'open_ability': {
        const { code } = yield* given(call.name)
        const ability = abilities.find((one) => one.code === code && one.state !== 'forbidden')
        if (!ability) return yield* refused('unknown-ability')
        if (declined.has(code)) return yield* refused(DECLINED)
        if (!ability.usable) return yield* refused(UNAVAILABLE)
        return { result: opened.includes(code) ? { status: 'open' } : { ability: code } }
      }
      case 'ask_user': {
        const { question, options = [] } = yield* given(call.name)
        return { asks: { callId: call.id, question, options } }
      }
      case 'read_help': {
        const { topics: wanted } = yield* given(call.name)
        const read = (yield* Effect.forEach(new Set(wanted), helpOn)).flatMap((one) => one ?? [])
        if (!read.length) return yield* refused('unknown-topic')
        return { result: { topics: read } }
      }
      case 'change_status': {
        const { change: number } = yield* given(call.name)
        const change = changeOf(number)
        if (!change) return yield* refused('unknown-change')
        // then it needs no telling any more
        const over = untold(log.rows).some((one) => one.number === number)
        return { result: statusFor(change), ...(over ? { artifact: toldOf(change) } : {}) }
      }
      case 'withdraw_change': {
        const { change: number } = yield* given(call.name)
        const change = changeOf(number)
        if (!change) return yield* refused('unknown-change')
        if (change.status !== 'pending')
          return yield* refused('not-pending', {
            details: { change: number, status: change.status },
          })
        yield* log.settle(change, 'withdrawn')
        return { result: { change: number, status: 'withdrawn' } }
      }
    }
  })

  /** a change is put in front of the person, in the place of those it makes out of date */
  const submit = Effect.fn('Assistant.submit')(function* (
    log: Log,
    turnId: string,
    call: Prompt.ToolCallPart,
    { tool, note, replaces, remaining, worked }: Extract<Ran, { worked: Worked }>,
  ) {
    const changes = changesIn(log.rows)
    const { seen, digest } = worked
    const { lines } = seen
    const wanted = { operation: operationId(tool.ability, tool.operation), lines }
    // they said no and nothing since: it is theirs to bring up again (§32.112 ⑤)
    const spoke = spokeAt(log.rows)
    const refusedThings = changes
      .filter(({ operation, number }) => operation === wanted.operation && number > spoke)
      .flatMap(turnedDown)
    const again = lines.filter(({ object }) => refusedThings.some((one) => isSame(one, object)))
    if (again.length)
      return corrected(
        'declined',
        lines.length > 1 ? { details: { objects: again.map(({ object }) => object.name) } } : {},
      )
    // Word for word what waits already: another card would say no more, and a
    // model that is given a new number for it hands it in over and over.
    const waits = changes.find(
      (change) =>
        change.status === 'pending' &&
        change.operation === wanted.operation &&
        change.digest === digest &&
        change.remaining === remaining,
    )
    if (waits)
      return {
        came: 'unchanged',
        result: { status: 'pending', change: waits.number, unchanged: true },
      } satisfies Ran
    const older = [...supersededBy(changes, wanted)]
    if (replaces !== undefined) {
      const named = changes.find((change) => change.number === replaces)
      if (!named) return corrected('unknown-change')
      if (named.status !== 'pending')
        return corrected('not-pending', { details: { change: replaces, status: named.status } })
      if (!older.includes(named)) older.push(named)
    }
    const waiting = changes.filter(({ status }) => status === 'pending').length - older.length
    if (waiting >= PENDING_LIMIT)
      return corrected('too-many-pending', { details: { limit: PENDING_LIMIT } })
    for (const one of older) yield* log.settle(one, 'replaced')
    const number = log.next
    const terms = conditions.get(tool.ability) ?? ''
    yield* log.append(turnId, {
      prompt: toolMessage(
        resultPart(call, {
          status: 'pending',
          change: number,
          ...(older.length ? { replaced: older.map((one) => one.number) } : {}),
        }),
      ),
      artifact: artifactOf(
        {
          operation: wanted.operation,
          tool: call.name,
          callId: call.id,
          note,
          ...(remaining === undefined ? {} : { remaining }),
          digest,
          ...seen,
        },
        tool.ability,
        terms,
      ),
      status: 'pending',
    })
    const all = changesIn(log.rows)
    return {
      submitted: all.find((one) => one.number === number)!,
      granted: grantFor(all, { ...wanted, conditions: terms }) !== undefined,
    }
  })

  /**
   * Puts the earlier part of the conversation into notes, and says whether it
   * did. Without notes a little more still fits, so it is asked again at the
   * next step; past that the platform's own record has to do.
   */
  const digest = Effect.fn('Assistant.digest')(function* (
    as: Principal,
    id: string,
    turnId: string,
    { prompt, tools, includes, bytes }: Composed,
    upTo: number,
  ) {
    along.look(turnId, text(m.digesting), undefined)
    const notes = yield* withDb(
      ask(
        as,
        id,
        turnId,
        {
          // as it was sent before, tools and all: a provider has all of it at hand
          prompt: Prompt.concat(prompt, Prompt.make([{ role: 'user', content: DIGESTING }])),
          tools,
          capabilities: includes,
          maxOutputTokens: 8192,
        },
        true,
      ).pipe(
        Stream.runCollect,
        Effect.map((parts) =>
          parts
            .flatMap((part) => (part.type === 'text-delta' ? [part.delta] : []))
            .join('')
            .trim(),
        ),
      ),
    ).pipe(
      Effect.tapError((error) =>
        Effect.logWarning('a long conversation got no notes', { reason: error._tag }),
      ),
      Effect.orElseSucceed(() => ''),
      Effect.ensuring(Effect.sync(() => along.ran(turnId))),
    )
    if (!notes && bytes < COMPACT_BYTES * 1.25) return false
    yield* tx(
      as,
      Effect.gen(function* () {
        const log = yield* open(yield* active(as, id, turnId))
        const made: Digest = {
          upTo,
          notes,
          uses: includes.flatMap(({ code, allowed }) => (allowed ? [code] : [])),
        }
        yield* log.append(turnId, { prompt: silent, artifact: { digest: made } })
        yield* log.save()
      }),
    ).pipe(down(turnId))
    return true
  })

  const step = Effect.fn('Assistant.step')(
    function* (
      as: Principal,
      id: string,
      turnId: string,
      locale: SupportedLocale,
      named: Effect.Effect<void>,
    ) {
      const gather = tx(
        as,
        Effect.gen(function* () {
          const row = yield* active(as, id, turnId)
          const log = yield* open(row)
          const last = log.rows.at(-1)
          const gate = last && gateOf(last)
          // somebody has answered for the ability: the reply that asked for it goes on
          const held =
            last?.turnId === turnId && (gate?.decision === 'allow' || gate?.decision === 'decline')
              ? decode(last.parts)
              : undefined
          yield* log.tell(turnId)
          if (log.revision !== row.revision) yield* log.save()
          const composed = yield* compose(
            as,
            log.rows,
            workOf(row),
            locale,
            yield* filed(row, log.rows),
          )
          return {
            ...composed,
            held,
            quoted: quoting(log.rows, catalog),
            zone: zoneIn(log.rows),
            earlier: (ability: string) => earlierIn(log.rows, catalog, ability),
            replies: repliesIn(log.rows, turnId),
            cut: composed.bytes > COMPACT_BYTES ? cutAt(log.rows) : undefined,
          }
        }),
      )
      let context = yield* gather
      if (
        context.held === undefined &&
        context.cut !== undefined &&
        (yield* digest(as, id, turnId, context, context.cut))
      )
        context = yield* gather
      const response =
        context.held ??
        (yield* withDb(
          ask(as, id, turnId, {
            prompt: yield* withPictures(reader, as, context.files, context.prompt),
            tools: context.tools,
            capabilities: context.includes,
            maxOutputTokens: 8192,
          }).pipe(along.hear(turnId, context.replies, context.includes), Stream.runCollect),
        ).pipe(
          // One completed part per message, never a row per delta. No tool runs
          // until the gateway has settled the turn and accepted the reply.
          Effect.map((parts) =>
            parts.at(-1)?.type === 'finish' ? Prompt.fromResponseParts(parts) : 'unusable',
          ),
          Effect.catch((error) => {
            const cut = cutBy(error)
            return cut ? Effect.succeed(cut) : Effect.fail(error)
          }),
        ))
      // whoever has the answer on the screen is not told of a title after it
      yield* named
      if (typeof response === 'string') return response
      const reply = response.content[0]
      if (reply?.role !== 'assistant') return 'unusable'
      const calls = reply.content.filter((part) => part.type === 'tool-call')
      const wrote = reply.content.some((part) => part.type === 'text' && !!part.text.trim())
      if (
        (!calls.length && !wrote) ||
        calls.length > CALLS ||
        calls.some((call) => !call.id || call.id.length > 256) ||
        new Set(calls.map((call) => call.id)).size !== calls.length
      )
        return 'unusable'
      const asking = calls.some((call) => call.name === 'ask_user')

      // Whoever has not yet allowed an ability is asked before anything of the
      // reply runs, and the reply is kept as it came. With a question in it the
      // tools of an ability wait for the answer anyway.
      const wanted = asking
        ? []
        : [
            ...new Set(
              calls.flatMap((call) => catalog.tools.get(call.name)?.definition.ability ?? []),
            ),
          ].filter((code) => {
            const now = context.standing.get(code)
            return context.open.includes(code) && now?.usable && !now.allowed
          })
      if (wanted.length) {
        const waits = yield* tx(
          as,
          Effect.gen(function* () {
            const row = yield* active(as, id, turnId)
            const abilities = yield* access(as, locale, true)
            const ability = wanted
              .map((code) => abilities.find((one) => one.code === code))
              .find((one) => one?.usable && !one.allowed)
            if (!ability) return false
            const log = yield* open(row)
            yield* log.append(turnId, {
              prompt: response,
              artifact: {
                gate: true,
                requiresCapability: ability.code,
                conditions: conditions.get(ability.code) ?? '',
                name: ability.name,
              },
            })
            yield* log.save()
            yield* end(row, turnId, 'permission')
            return true
          }),
          true,
        ).pipe(down(turnId))
        if (waits) return 'over'
      }

      const ran = new Map<string, Ran>()
      for (const call of calls)
        if (isFiling(call.name))
          ran.set(
            call.id,
            yield* fileCall(as, turnId, context.files, { ...call, name: call.name }, asking),
          )
        else if (!isPlatform(call.name))
          ran.set(call.id, yield* run(as, id, turnId, call, { ...context, locale }, asking))

      const { stands, grants } = yield* tx(
        as,
        Effect.gen(function* () {
          const row = yield* active(as, id, turnId)
          // Renaming and deciding can move the conversation on meanwhile. Only
          // the active turn says anything in it, and from what is there now.
          const log = yield* open(row)
          yield* log.append(turnId, replied(response, context.pages, log.rows))
          const questions: Work['pending'][number][] = []
          const grants: Parameters<Approvals['granted']>[] = []
          const still = new Map<string, boolean>()
          /** the ones whose tools did something, if only to say no */
          const used = new Set<string>()
          for (const call of calls) {
            const { id: callId, name } = call
            if (isPlatform(name) && !isFiling(name)) {
              const said = yield* answer({ ...call, name }, log, context).pipe(
                Effect.catchTag('Refused', (refusal) =>
                  Effect.succeed<Said>({ result: refusalOf(refusal).result, failed: true }),
                ),
              )
              if ('asks' in said) {
                questions.push(said.asks)
                continue
              }
              yield* log.append(turnId, {
                prompt: toolMessage(resultPart(call, said.result, !!said.failed)),
                artifact: said.artifact ?? null,
              })
              continue
            }
            let made = ran.get(callId) ?? corrected(UNKNOWN)
            const ability = catalog.tools.get(name)?.definition.ability
            // what it found is not kept if it may no longer be used by now
            if (ability && ('worked' in made || made.came !== 'corrected')) {
              const now = still.get(ability) ?? (yield* may(as, ability, true))
              still.set(ability, now)
              if (!now && !('came' in made && made.came === 'unavailable'))
                made = unavailable(UNAVAILABLE)
            }
            if (ability && ('worked' in made || !IDLE.has(made.came))) used.add(ability)
            if ('worked' in made) {
              const put = yield* submit(log, turnId, call, made)
              if ('submitted' in put) {
                if (put.granted) grants.push([as, id, put.submitted, made])
                continue
              }
              made = put
            }
            const { came, result } = made
            const card = 'shows' in made && made.shows ? nextCard(log.rows) : undefined
            yield* log.append(turnId, {
              prompt: toolMessage(
                resultPart(
                  call,
                  card === undefined ? result : { ...(result as object), card: cardAddress(card) },
                  came !== 'done' && came !== 'unchanged',
                ),
              ),
              artifact: { came, ...(card === undefined ? {} : { card }) },
            })
          }
          if (questions.length) log.note({ ...workOf(row), pending: questions })
          if (used.size) yield* noteAbilities(row, turnId, [...used])
          yield* log.save()
          if (questions.length) {
            yield* end(row, turnId, 'waiting')
            return { stands: 'over' as const, grants }
          }
          // something was decided while the model wrote: it has yet to hear of it
          const news = untold(log.rows).some((one) => continues(log.rows, one.turnId))
          const over = !news && !calls.length
          if (over) yield* end(row, turnId, 'completed')
          const stands: Stands = over ? 'over' : circles(log.rows, turnId) ? 'circles' : 'on'
          return { stands, grants }
        }),
        ran.size > 0,
      ).pipe(down(turnId))
      along.ran(turnId)
      for (const grant of grants) yield* approvals.granted(...grant).pipe(down(turnId))
      return stands
    },
    (step, _as, _id, turnId) => step.pipe(written(turnId)),
  )

  /**
   * The end of a turn that is cut short. Its model is told where it stands and
   * writes the last message itself, with nothing left to call. Only when it
   * does not manage that either is there a sentence ready in its place.
   */
  const sumUp = Effect.fn('Assistant.sumUp')(
    function* (
      as: Principal,
      id: string,
      turnId: string,
      locale: SupportedLocale,
      named: Effect.Effect<void>,
      cut: Cut,
    ) {
      const context = yield* tx(
        as,
        Effect.gen(function* () {
          const row = yield* active(as, id, turnId)
          const log = yield* open(row)
          yield* log.tell(turnId)
          if (log.revision !== row.revision) yield* log.save()
          const files = yield* filed(row, log.rows)
          const composed = yield* compose(as, log.rows, workOf(row), locale, files)
          return { ...composed, replies: repliesIn(log.rows, turnId) }
        }),
      )
      const words = yield* withDb(
        ask(
          as,
          id,
          turnId,
          {
            prompt: Prompt.concat(
              yield* withPictures(reader, as, context.files, context.prompt),
              Prompt.make([{ role: 'user', content: CLOSING[cut] }]),
            ),
            tools: [],
            capabilities: context.includes,
            maxOutputTokens: 2048,
          },
          true,
        ).pipe(
          along.hear(turnId, context.replies, context.includes),
          Stream.runCollect,
          Effect.match({
            onFailure: () => '',
            onSuccess: (parts) =>
              parts
                .flatMap((part) => (part.type === 'text-delta' ? [part.delta] : []))
                .join('')
                .trim(),
          }),
        ),
      )
      yield* named
      const said = words || render(text(m[CLOSED[cut]]), { locale })
      yield* tx(
        as,
        Effect.gen(function* () {
          const row = yield* active(as, id, turnId)
          const log = yield* open(row)
          const last = Prompt.make([{ role: 'assistant', content: said }])
          yield* log.append(turnId, replied(last, context.pages, log.rows))
          yield* log.save()
          // why it was cut short is for whoever runs this, and for nobody who reads it
          yield* end(row, turnId, 'completed', cut)
        }),
      ).pipe(down(turnId))
    },
    (last, _as, _id, turnId) => last.pipe(written(turnId)),
  )

  const loop = Effect.fn('Assistant.loop')(function* (
    as: Principal,
    id: string,
    turnId: string,
    locale: SupportedLocale,
    named: Effect.Effect<void>,
  ) {
    const used = yield* tx(
      as,
      Effect.gen(function* () {
        return repliesIn((yield* open(yield* active(as, id, turnId))).rows, turnId)
      }),
    )
    let stands: Stands = 'on'
    for (let i = used; stands === 'on'; i++)
      stands = i < limits.steps ? yield* step(as, id, turnId, locale, named) : 'steps'
    if (stands !== 'over') yield* sumUp(as, id, turnId, locale, named, stands)
  })

  const nameFirst = Effect.fn('Assistant.nameFirst')(function* (
    as: Principal,
    id: string,
    turnId: string,
    first: string,
  ) {
    let call: { readonly id: string; readonly profile: string } | undefined
    const sent = Deferred.makeUnsafe<void>()
    let output = ''
    let finished = false
    yield* withDb(
      ask(as, id, turnId, {
        tools: [],
        maxOutputTokens: 64,
        onCall: (made) => {
          call = made
          Deferred.doneUnsafe(sent, Effect.void)
        },
        prompt: Prompt.make([
          { role: 'system', content: NAMING },
          {
            role: 'user',
            content: JSON.stringify({ message: Array.from(first).slice(0, 1024).join('') }),
          },
        ]),
      }).pipe(
        Stream.runForEach((part) =>
          Effect.sync(() => {
            if (part.type === 'text-delta') output += part.delta
            if (part.type === 'finish') finished = true
          }),
        ),
        // Counted from when it goes out. How long it waited for its turn says
        // nothing about the model, and a call broken off is paid for as well.
        Effect.raceFirst(Effect.andThen(Deferred.await(sent), Effect.sleep('3 seconds'))),
      ),
    ).pipe(Effect.ignore({ log: false }))
    // refused before anything was sent: there is no call to account for
    if (!call) return
    const title = finished ? titleIn(output) : ''
    const record: Naming = {
      turnId,
      callId: call.id,
      model: call.profile,
      at: new Date().toISOString(),
      outcome: title ? 'used' : finished ? 'rejected' : 'failed',
      output,
    }
    yield* tx(
      as,
      Effect.gen(function* () {
        const row = yield* active(as, id, turnId)
        // named by its reader meanwhile: theirs stands, and this is still on record
        const used = title !== '' && titleSource(row) !== 'user'
        yield* db.query((k) =>
          k
            .updateTable('AssistantConversation')
            .set({
              workRecord: {
                ...row.workRecord,
                ...(used ? { titleSource: 'model' } : {}),
                naming: [
                  ...namings(row),
                  title && !used ? { ...record, outcome: 'rejected' as const } : record,
                ],
              },
              ...(used ? { title, revision: row.revision + 1 } : {}),
            })
            .where('tenantId', '=', as.tenantId)
            .where('id', '=', id)
            .execute(),
        )
      }),
    ).pipe(down(turnId))
  })

  /**
   * What was written of a reply that is cut off stays in the conversation, for
   * its reader has it on the screen. Not where an ability it was asked for with
   * was closed meanwhile: a whole reply would not be kept then either.
   */
  const keepWords = Effect.fn('Assistant.keepWords')(function* (
    as: Principal,
    turnId: string,
    log: Log,
  ) {
    const words = along.words(turnId, log.rows)
    if (words === null) return false
    if (!(yield* features.validate(as, FEATURE, along.usesOf(turnId), false))) return false
    yield* log.append(turnId, {
      prompt: Prompt.make([{ role: 'assistant', content: words }]),
      artifact: CUT,
    })
    return true
  })

  /** a turn that broke, put on record with what there is of its last reply */
  const breakOff = (as: Principal, id: string, turnId: string, code: string) =>
    tx(
      as,
      Effect.gen(function* () {
        const row = yield* active(as, id, turnId)
        const log = yield* open(row)
        if (code !== DISCARDED && (yield* keepWords(as, turnId, log))) yield* log.save()
        yield* end(row, turnId, 'interrupted', code)
      }),
    ).pipe(down(turnId))

  /** lets a turn go; it goes on by itself, whoever waits for what began it */
  const launch = (
    as: Principal,
    id: string,
    turnId: string,
    locale: SupportedLocale,
    first?: string,
  ) =>
    Effect.gen(function* () {
      const fiber: Fiber.Fiber<void> = yield* Effect.gen(function* () {
        // It is looked for a name while the answer is worked out, so that nobody
        // waits for a title. The turn stays open until there is one or none:
        // what came back is kept with it, however the turn itself ends.
        const naming = first
          ? yield* nameFirst(as, id, turnId, first).pipe(
              Effect.ignore({ log: false }),
              Effect.forkChild,
            )
          : undefined
        const named = naming ? Fiber.join(naming) : Effect.void
        yield* loop(as, id, turnId, locale, named).pipe(
          Effect.catchCause((cause) => Effect.andThen(named, Effect.failCause(cause))),
        )
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.gen(function* () {
            // what the person sees is that it was cut off; why is for whoever runs this
            if (Cause.hasDies(cause)) yield* Effect.logError('assistant turn failed', cause)
            const errorCode = failureCode(cause)
            yield* breakOff(as, id, turnId, errorCode).pipe(
              // the conversation cannot be written to, or is not theirs any more:
              // the turn is over all the same
              Effect.catchCause(() =>
                safe(
                  db.query((k) =>
                    k
                      .updateTable('AssistantTurn')
                      .set({ status: 'interrupted', finishedAt: new Date(), errorCode })
                      .where('tenantId', '=', as.tenantId)
                      .where('id', '=', turnId)
                      .where('status', '=', 'running')
                      .execute(),
                  ),
                ),
              ),
            )
          }),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            if (fibers.get(turnId) !== fiber) return
            fibers.delete(turnId)
            along.forget(turnId)
          }),
        ),
        Effect.forkIn(scope),
      )
      fibers.set(turnId, fiber)
    })

  /**
   * Ends the turn that is under way, with a line for the call it was at.
   * `also` happens in the same moment; it says no by failing.
   */
  const stop = Effect.fn('Assistant.stop')(function* (
    as: Principal,
    id: string,
    also: (
      row: Conversation,
      turn: string | undefined,
    ) => Effect.Effect<void, AssistantRefused | QueryFailed, Orm>,
  ) {
    const running = yield* tx(
      as,
      Effect.gen(function* () {
        const row = yield* owned(as, id)
        const turn = yield* latest(row)
        yield* also(row, turn?.id)
        if (turn?.status !== 'running') return undefined
        const log = yield* open(row)
        const kept = yield* keepWords(as, turn.id, log)
        const at = along.ranInto(turn.id)
        if (at)
          yield* log.append(turn.id, {
            prompt: silent,
            artifact: { stopped: { type: at.type, step: at.step } },
          })
        if (kept || at) yield* log.save()
        yield* end(row, turn.id, 'interrupted')
        return turn.id
      }),
    )
    if (running) along.wroteDown(running)
    const fiber = running && fibers.get(running)
    if (fiber) yield* Fiber.interrupt(fiber)
  })

  return {
    launch,
    stop,
    doing: along.doing,
    words: along.words,
    follow: along.follow,
    keptOf: along.keptOf,
    /** it runs, and in this process */
    runs: (turnId: string): boolean => fibers.has(turnId),
  }
})
export type Turns = Effect.Success<ReturnType<typeof makeTurns>>
