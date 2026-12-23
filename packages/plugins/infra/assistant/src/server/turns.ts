import { Cause, Deferred, Effect, Fiber, Option, Schema as S, Stream } from 'effect'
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
  type Refused,
  type Step,
  type ToolContext,
} from '../capability.ts'
import { ConversationFull, type AssistantRefused } from '../errors.ts'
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
  turnedDown,
  untold,
} from './changes.ts'
import type { Core } from './core.ts'
import { FEATURE, db, end, latest, owned, refuse, type Conversation } from './db.ts'
import { stepOf } from './entries.ts'
import {
  circles,
  decode,
  gateOf,
  isReply,
  resultPart,
  saidOf,
  silent,
  spokeAt,
  toolMessage,
  type Came,
  type Offer,
} from './log.ts'
import { IN_CIRCLES, NAMING, OUT_OF_STEPS, needsOf } from './prompt.ts'
import { quoting } from './quotes.ts'
import { open, type Log } from './store.ts'
import { titleIn } from './title.ts'
import { RESULT_BYTES, decodeParameters, isPlatform, platform } from './tools.ts'
import {
  ANSWER_FIRST,
  DECLINED,
  NOT_OPEN,
  REQUEST_BYTES,
  UNAVAILABLE,
  UNKNOWN,
} from './transcript.ts'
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

const STEPS = 16
const CALLS = 12
/**
 * What one turn may come to, three yuan. A request is let through against the
 * most it could cost, a token for every byte, and the longest conversation
 * alone comes to half of this. A smaller amount would cut it off in its first
 * step.
 */
const BUDGET_MICROS = 3_000_000n

const failureCode = (cause: Cause.Cause<unknown>): string => {
  const error = Option.getOrUndefined(Cause.findErrorOption(cause))
  if (!error || typeof error !== 'object' || !('_tag' in error)) return 'interrupted'
  if (error._tag === 'LLM_REFUSED' && 'reason' in error && error.reason === 'run-budget')
    return 'run-budget'
  return typeof error._tag === 'string' ? error._tag : 'interrupted'
}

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
  | { readonly came: Came; readonly result: unknown }
  | {
      readonly tool: OperationTool
      readonly sent: unknown
      readonly note: string
      readonly replaces: number | undefined
      readonly remaining: string | undefined
      readonly context: ToolContext
      readonly worked: Worked
    }
/** where a turn stands after a step; going round in circles, it is closed as one out of steps is */
type Stands = 'on' | 'over' | 'in circles'

/** what is said to a call in the end, with what is kept beside it */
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

export const makeTurns = Effect.fn('Assistant.turns')(function* (core: Core, approvals: Approvals) {
  const { catalog, features, reads, conditions, withDb, safe, tx, active, access, may, compose } =
    core
  const model = yield* Llm
  const scope = yield* Effect.scope
  /** the call each turn is at, in the words of its ability */
  const under = new Map<string, { readonly type: string | null; readonly step: Step }>()
  const fibers = new Map<string, Fiber.Fiber<void>>()

  const ask = (
    as: Principal,
    id: string,
    turnId: string,
    request: Omit<Parameters<(typeof model)['streamTurn']>[0], 'as' | 'feature' | 'run'>,
  ) =>
    model
      .streamTurn({
        as,
        feature: FEATURE,
        run: { ref: `assistant:${id}:${turnId}`, budgetMicros: BUDGET_MICROS },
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
    { open: opened, declined, standing, quoted }: Composed & Pick<ToolContext, 'quoted'>,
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
    if (step) under.set(turnId, { type: definition.object ?? null, step })
    const context = { principal: as, conversationId: id, quoted }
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
      const found = yield* read(given, context)
      const result = yield* S.encodeEffect(definition.result)(found).pipe(Effect.orDie)
      if (Buffer.byteLength(JSON.stringify(result) ?? '') > RESULT_BYTES)
        return yield* refused('too-large')
      return { came: 'done', result } satisfies Ran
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

  /** a call of the platform's own, answered out of the conversation itself */
  const answer = Effect.fn('Assistant.answer')(function* (
    call: Prompt.ToolCallPart & { readonly name: keyof typeof platform },
    log: Log,
    { abilities, open: opened, declined, pages }: Composed,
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
      case 'offer_page': {
        const { page: wanted, id, within } = yield* given(call.name)
        const page = pages.find((one) => one.id === wanted)
        if (!page) return yield* refused('unknown-page')
        const last = log.rows.findLast(({ role }) => role === 'user')
        const here = last && saidOf(last).page
        /** the one that was named, unless it never came up here: a model made that up */
        const cameUp = (one: string | undefined) =>
          one !== undefined &&
          log.rows.some(
            ({ role, parts, artifact }) =>
              role !== 'assistant' &&
              JSON.stringify([parts, artifact]).includes(JSON.stringify(one).slice(1, -1)),
          )
            ? one
            : undefined
        const known: Record<string, string | undefined> = { ...here?.params }
        const { object } = page
        // a page that opens one of many is as good without it
        const optional = object?.in === 'query'
        const about =
          id !== undefined || optional
            ? cameUp(id)
            : here?.object?.type === object?.type
              ? here?.object?.id
              : undefined
        if (object && !optional) known[object.param] = about
        if (page.within) {
          const { type, param } = page.within
          const at = [here?.within, here?.object].find((place) => place?.type === type)
          known[param] = within === undefined ? at?.id : cameUp(within)
        }
        const missing = page.needs.filter((need) => known[need] === undefined)
        if (missing.length || (object && id !== undefined && about === undefined))
          return yield* refused('cannot-open', {
            details: {
              needs: missing.length
                ? needsOf({ ...page, needs: missing })
                : [`id (${object!.type})`],
            },
          })
        return {
          result: { status: 'shown' },
          artifact: {
            offer: {
              page: page.id,
              params: Object.fromEntries(page.needs.map((need) => [need, known[need]!])),
              ...(object && about ? { object: { type: object.type, id: about } } : {}),
            } satisfies Offer,
          },
        }
      }
      case 'change_status': {
        const { change: number } = yield* given(call.name)
        const change = changeOf(number)
        if (!change) return yield* refused('unknown-change')
        // then it needs no telling any more
        const over = untold(log.rows).some((one) => one.number === number)
        return { result: statusFor(change), ...(over ? { artifact: { told: number } } : {}) }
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

  const step = Effect.fn('Assistant.step')(function* (
    as: Principal,
    id: string,
    turnId: string,
    locale: SupportedLocale,
    named: Effect.Effect<void>,
  ) {
    const context = yield* tx(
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
        const composed = yield* compose(as, log.rows, workOf(row), locale)
        if (composed.bytes > REQUEST_BYTES) return yield* new ConversationFull()
        return { ...composed, held, quoted: quoting(log.rows) }
      }),
    )
    const response =
      context.held ??
      (yield* Effect.gen(function* () {
        const parts = yield* withDb(
          ask(as, id, turnId, {
            prompt: context.prompt,
            tools: context.tools,
            capabilities: context.includes,
            maxOutputTokens: 8192,
          }).pipe(Stream.runCollect),
        )
        if (parts.at(-1)?.type !== 'finish') return yield* refuse('invalid')
        // One completed part per message, never a row per delta. No tool runs
        // until the gateway has settled the turn and accepted the reply.
        return Prompt.fromResponseParts(parts)
      }))
    // whoever has the answer on the screen is not told of a title after it
    yield* named
    const reply = response.content[0]
    if (reply?.role !== 'assistant' || !reply.content.length) return yield* refuse('invalid')
    const calls = reply.content.filter((part) => part.type === 'tool-call')
    if (
      calls.length > CALLS ||
      calls.some((call) => !call.id || call.id.length > 256) ||
      new Set(calls.map((call) => call.id)).size !== calls.length
    )
      return yield* refuse('invalid')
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
      )
      if (waits) return 'over' as const
    }

    const ran = new Map<string, Ran>()
    for (const call of calls)
      if (!isPlatform(call.name))
        ran.set(call.id, yield* run(as, id, turnId, call, context, asking))

    const { stands, grants } = yield* tx(
      as,
      Effect.gen(function* () {
        const row = yield* active(as, id, turnId)
        // Renaming and deciding can move the conversation on meanwhile. Only
        // the active turn says anything in it, and from what is there now.
        const log = yield* open(row)
        yield* log.append(turnId, { prompt: response })
        // that a page was offered is no news to a model: with its text written, it is done
        let quiet = true
        const questions: Work['pending'][number][] = []
        const grants: Parameters<Approvals['granted']>[] = []
        const still = new Map<string, boolean>()
        for (const call of calls) {
          const { id: callId, name } = call
          if (isPlatform(name)) {
            const said = yield* answer({ ...call, name }, log, context).pipe(
              Effect.catchTag('Refused', (refusal) =>
                Effect.succeed<Said>({ result: refusalOf(refusal).result, failed: true }),
              ),
            )
            if ('asks' in said) {
              questions.push(said.asks)
              continue
            }
            if (said.failed || name !== 'offer_page') quiet = false
            yield* log.append(turnId, {
              prompt: toolMessage(resultPart(call, said.result, !!said.failed)),
              artifact: said.artifact ?? null,
            })
            continue
          }
          quiet = false
          let made = ran.get(callId) ?? corrected(UNKNOWN)
          const ability = catalog.tools.get(name)?.definition.ability
          // what it found is not kept if it may no longer be used by now
          if (ability && ('worked' in made || made.came !== 'corrected')) {
            const now = still.get(ability) ?? (yield* may(as, ability, true))
            still.set(ability, now)
            if (!now && !('came' in made && made.came === 'unavailable'))
              made = unavailable(UNAVAILABLE)
          }
          if ('worked' in made) {
            const put = yield* submit(log, turnId, call, made)
            if ('submitted' in put) {
              if (put.granted) grants.push([as, id, put.submitted, made])
              continue
            }
            made = put
          }
          const { came, result } = made
          yield* log.append(turnId, {
            prompt: toolMessage(resultPart(call, result, came !== 'done' && came !== 'unchanged')),
            artifact: { came },
          })
        }
        if (questions.length) log.note({ ...workOf(row), pending: questions })
        yield* log.save()
        under.delete(turnId)
        if (questions.length) {
          yield* end(row, turnId, 'waiting')
          return { stands: 'over' as const, grants }
        }
        const wrote = reply.content.some((part) => part.type === 'text' && !!part.text.trim())
        // something was decided while the model wrote: it has yet to hear of it
        const news = untold(log.rows).some((one) => continues(log.rows, one.turnId))
        const over = !news && (!calls.length || (quiet && wrote))
        if (over) yield* end(row, turnId, 'completed')
        const stands: Stands = over ? 'over' : circles(log.rows, turnId) ? 'in circles' : 'on'
        return { stands, grants }
      }),
      ran.size > 0,
    )
    for (const grant of grants) yield* approvals.granted(...grant)
    return stands
  })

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
        const { rows } = yield* open(yield* active(as, id, turnId))
        return rows.filter((row) => row.turnId === turnId && isReply(row)).length
      }),
    )
    let stands: Stands = 'on'
    for (let i = used; i < STEPS && stands === 'on'; i++)
      stands = yield* step(as, id, turnId, locale, named)
    if (stands === 'over') return
    const circling = stands === 'in circles'
    // it says where things stand, with nothing left to call
    const context = yield* tx(
      as,
      Effect.gen(function* () {
        const row = yield* active(as, id, turnId)
        const log = yield* open(row)
        yield* log.tell(turnId)
        if (log.revision !== row.revision) yield* log.save()
        return yield* compose(as, log.rows, workOf(row), locale)
      }),
    )
    const fallback = render(text(circling ? m.circlesFallback : m.limitFallback), { locale })
    const said =
      context.bytes > REQUEST_BYTES
        ? fallback
        : yield* withDb(
            ask(as, id, turnId, {
              prompt: Prompt.concat(
                context.prompt,
                Prompt.make([{ role: 'user', content: circling ? IN_CIRCLES : OUT_OF_STEPS }]),
              ),
              tools: [],
              capabilities: context.includes,
              maxOutputTokens: 512,
            }).pipe(
              Stream.runCollect,
              Effect.match({
                onFailure: () => fallback,
                onSuccess: (parts) =>
                  parts
                    .flatMap((part) => (part.type === 'text-delta' ? [part.delta] : []))
                    .join('')
                    .trim() || fallback,
              }),
            ),
          )
    yield* tx(
      as,
      Effect.gen(function* () {
        const row = yield* active(as, id, turnId)
        const log = yield* open(row)
        yield* log.append(turnId, { prompt: Prompt.make([{ role: 'assistant', content: said }]) })
        yield* log.save()
        yield* end(row, turnId, circling ? 'completed' : 'completed-limit')
      }),
    )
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
    )
  })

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
            yield* safe(
              db.query((k) =>
                k
                  .updateTable('AssistantTurn')
                  .set({
                    status: 'interrupted',
                    finishedAt: new Date(),
                    errorCode: failureCode(cause),
                  })
                  .where('tenantId', '=', as.tenantId)
                  .where('id', '=', turnId)
                  .where('status', '=', 'running')
                  .execute(),
              ),
            )
          }),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            if (fibers.get(turnId) !== fiber) return
            fibers.delete(turnId)
            under.delete(turnId)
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
        const at = under.get(turn.id)
        if (at) {
          const log = yield* open(row)
          yield* log.append(turn.id, { prompt: silent, artifact: { stopped: at } })
          yield* log.save()
        }
        yield* end(row, turn.id, 'interrupted')
        return turn.id
      }),
    )
    const fiber = running && fibers.get(running)
    if (fiber) yield* Fiber.interrupt(fiber)
  })

  return { launch, stop, underWay: (turnId: string) => under.get(turnId) }
})
export type Turns = Effect.Success<ReturnType<typeof makeTurns>>
