import { Data, Effect, Result, Schema as S } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { alwaysAsked } from '@qualy/plugin-llm/plugin'
import type { Text } from '@qualy/text'
import type { ChangeStatus } from '../view.ts'
import { Decided } from '../actions.ts'
import {
  MOVED,
  operationId,
  refused,
  type Done,
  type OperationTool,
  type Ready,
  type Refused,
  type Target,
  type ToolContext,
} from '../capability.ts'
import {
  changesIn,
  continues,
  digestOf,
  grantFor,
  openIn,
  stands,
  type Change,
  type ChangeRow,
  type Line,
  type Seen,
} from './changes.ts'
import type { Core } from './core.ts'
import { latest, owned, refuse, type Conversation, type Message } from './db.ts'
import { earlierIn } from './earlier.ts'
import { fileAmong, filed } from './files/kept.ts'
import { decode, isReply } from './log.ts'
import { stepOf } from './entries.ts'
import { goOn, open, type Log } from './store.ts'
import { quoting } from './quotes.ts'
import { decodeParameters } from './tools.ts'
import type { Standing } from './transcript.ts'

// What comes of a change that was submitted (docs/architecture/assistant.md, 6).
//
// A model never does anything but submit. This is the one place where what it
// submitted is done, and there is one way to get here: somebody pressed the
// button on its card, or had pressed one before that lets the same thing go on
// for this conversation. Either way
//
//   1. the parameters are those of the call at the time, never a browser's;
//   2. everything is worked out again as that person, and must come to what
//      the card showed, or nothing is done;
//   3. it is written in one transaction with what became of the card, which
//      looks once more whether the card still waits and may still be decided on.
//
// So a card is done at most once whoever presses it how often, and no writing
// is left without its card saying so, or the other way round. A card about
// several things is done for all that somebody left on it, or for none; where
// its tool says what each of them comes from, one may be decided on by itself
// and the others go on waiting.

/** what a card says of one thing, and of all; it is there to be read before deciding */
const CARD_BYTES = 8 * 1024
const CARDS_BYTES = 32 * 1024
/** and what is fetched of all of them when somebody looks closer */
const DETAILS_BYTES = 256 * 1024

/** an operation worked out, as its card shows it, with what would do it line by line */
export interface Worked {
  readonly seen: Seen
  readonly digest: string
  readonly commits: readonly Effect.Effect<Done<unknown>, Refused>[]
}

/** one press of a button on a card, with the lines that were taken out before, from 1 */
export interface Decision {
  readonly choice: 'once' | 'object' | 'operation' | 'decline'
  readonly leaveOut?: readonly number[] | undefined
  /** the one line it is about; the others go on waiting */
  readonly only?: number | undefined
}

/** what became of a change, with the turn that goes on with it */
export interface Settled {
  readonly status: ChangeStatus
  readonly next?: string | undefined
  /** why the one line that was decided on goes on waiting after all */
  readonly why?: Text | undefined
}

const over = (status: ChangeStatus, next?: string): Settled => ({ status, next })

/** what is to be written, now that it has been worked out again */
type Verdict =
  | { readonly kind: 'commit'; readonly worked: Worked }
  | { readonly kind: 'over'; readonly status: 'failed' | 'moved'; readonly set: Partial<Change> }
  /** it is done already, on a page */
  | { readonly kind: 'elsewhere'; readonly done: Done<unknown> }
  | { readonly kind: 'later' }

type By = NonNullable<Change['decision']>['by']

/** a line that would not be done; it takes everything it was decided on with along */
class Halted extends Data.TaggedError('Halted')<{
  readonly refusal: Refused
  readonly line?: number
}> {}

/** exactly what is stored, so that it reads the same when it comes back */
const plain = (value: unknown): S.Json => JSON.parse(JSON.stringify(value ?? null)) as S.Json
const encoded = <A>(schema: S.Codec<A, unknown>, value: A) =>
  S.encodeEffect(schema)(value).pipe(Effect.map(plain), Effect.orDie)

/** what a plugin is given of a call: the rest of it is the platform's own */
export const givenOf = (parameters: Readonly<Record<string, unknown>>) => {
  const { note: _, replaces: _r, remaining: _m, ...given } = parameters
  return given
}

/** what it was called with, with only some of its lines */
const someOf = (
  { each }: OperationTool,
  parameters: Readonly<Record<string, unknown>>,
  lines: readonly number[],
): Readonly<Record<string, unknown>> => {
  const all = each === undefined ? undefined : parameters[each]
  return each === undefined || !Array.isArray(all)
    ? parameters
    : { ...parameters, [each]: lines.map((line) => all[line - 1]) }
}

/** the reply a change was called in */
const replyFor = (rows: readonly Message[], { turnId, number }: ChangeRow) =>
  rows.findLast((row) => isReply(row) && row.turnId === turnId && row.sequence < number)
/** what the model sent at the time; nothing of it ever comes from a browser */
const sentFor = (rows: readonly Message[], change: ChangeRow): unknown => {
  const reply = replyFor(rows, change)
  const [message] = reply ? decode(reply.parts).content : []
  if (message?.role !== 'assistant') return undefined
  return message.content.flatMap((part) =>
    part.type === 'tool-call' && part.id === change.callId && part.name === change.tool
      ? [part.params]
      : [],
  )[0]
}

/** as it is kept: whatever is not known of it is not said */
const targetOf = (type: string, { id, name, version, within }: Target): Line['object'] => ({
  type,
  name,
  ...(id === undefined ? {} : { id }),
  ...(version === undefined ? {} : { version }),
  ...(within === undefined ? {} : { within }),
})

/** while one of these is the latest, it takes up the news itself */
const UNDER_WAY: ReadonlySet<string> = new Set(['running', 'waiting', 'permission'])

export const makeApprovals = ({ catalog, operations, conditions, audit, tx, may }: Core) => {
  /** for whom a change is worked out again: no more had been said by then than when it was submitted */
  const contextOf = Effect.fnUntraced(function* (
    as: Principal,
    id: string,
    rows: readonly Message[],
    change: ChangeRow,
  ) {
    const called = replyFor(rows, change)?.sequence ?? change.number
    const then = rows.filter(({ sequence }) => sequence < called)
    return {
      principal: as,
      conversationId: id,
      quoted: quoting(then, catalog),
      earlier: earlierIn(then, catalog, change.ability),
      file: fileAmong(yield* filed({ tenantId: as.tenantId, id }, then)),
    } satisfies ToolContext
  })
  const toolOf = (name: string): OperationTool | undefined => {
    const definition = catalog.tools.get(name)?.definition
    return definition?.kind === 'operation' ? definition : undefined
  }
  /** whether each thing on a card can be decided on by itself */
  const apart = ({ each }: OperationTool) => each !== undefined
  /** what a card is about, if it is about one thing; only that can be done on a page as well */
  const onlyOf = ({ lines: [line, ...others] }: ChangeRow) =>
    others.length ? undefined : line.object
  const standingFor = (change: ChangeRow) => onlyOf(change) && operations.get(change.tool)?.standing
  const operationOf = ({ operation, ability }: ChangeRow) =>
    Object.entries(catalog.abilities.get(ability)?.operations ?? {}).find(
      ([id]) => operationId(ability, id) === operation,
    )?.[1]

  const workOut = Effect.fn('Assistant.workOut')(function* (
    tool: OperationTool,
    parameters: Readonly<Record<string, unknown>>,
    context: ToolContext,
  ): Effect.fn.Return<Worked | 'unchanged', Refused> {
    const handler = operations.get(tool.tool.name)
    if (!handler) return yield* refused('unknown-tool')
    const ready = yield* handler.prepare(givenOf(parameters), context)
    if (ready === 'unchanged') return ready
    const several = Array.isArray(ready)
    const all: readonly Ready<unknown, unknown, unknown>[] = several ? ready : [ready]
    const lines: Line[] = []
    let [bytes, closer] = [0, 0]
    for (const { object, card, detail } of all) {
      const shown = yield* encoded(tool.card, card)
      const size = Buffer.byteLength(JSON.stringify(shown))
      bytes += size
      const more = several && tool.detail ? yield* encoded(tool.detail, detail) : undefined
      closer += more === undefined ? 0 : Buffer.byteLength(JSON.stringify(more))
      if (size > CARD_BYTES || bytes > CARDS_BYTES || closer > DETAILS_BYTES)
        return yield* refused('too-large')
      lines.push({
        object: targetOf(tool.object, object),
        card: shown,
        ...(more === undefined ? {} : { detail: more }),
      })
    }
    const [first, ...others] = lines
    if (!first) return 'unchanged'
    const seen: Seen = {
      lines: [first, ...others],
      ...(tool.detail && !several ? { detail: yield* encoded(tool.detail, all[0]!.detail) } : {}),
    }
    return { seen, digest: digestOf(seen), commits: all.map(({ commit }) => commit) }
  })

  const find = Effect.fn('Assistant.findChange')(function* (
    as: Principal,
    id: string,
    number: number,
  ) {
    const row = yield* owned(as, id)
    const log = yield* open(row)
    const change = changesIn(log.rows).find((one) => one.number === number)
    if (!change) return yield* refuse('missing')
    return { row, log, change }
  })

  /** still under the terms it was shown with, to somebody who may use it */
  const holds = (as: Principal, change: ChangeRow, lock = false) =>
    conditions.get(change.ability) === change.conditions
      ? may(as, change.ability, lock)
      : Effect.succeed(false)

  /** one for each thing it was about; those that never came to exist are all one */
  const record = Effect.fn('Assistant.recordDecision')(function* (
    as: Principal,
    id: string,
    change: ChangeRow,
    result: (typeof Decided)['details']['Type']['result'],
    by: By,
    scope: 'object' | 'operation' | null = null,
    lines: readonly Line[] = change.lines,
  ) {
    const things = new Map(lines.map(({ object }) => [object.id ?? null, object]))
    for (const [thing, { type, version }] of things)
      yield* audit.record(Decided, {
        tenantId: as.tenantId,
        actor: { kind: 'user', userId: as.userId },
        target: { id },
        details: {
          ability: change.ability,
          operation: change.operation,
          change: change.number,
          object: { type, id: thing },
          version: version ?? null,
          by,
          scope,
          result,
        },
      })
  })

  /** a turn for the news, unless one is there that will take it up */
  const carryOn = Effect.fn('Assistant.carryOn')(function* (
    row: Conversation,
    log: Log,
    change: ChangeRow,
  ) {
    if (!continues(log.rows, change.turnId)) return undefined
    const turn = yield* latest(row)
    if (turn && UNDER_WAY.has(turn.status)) return undefined
    return (yield* goOn(row, change.number))?.id
  })

  /** what a refusal comes to, once a page has been asked whether it did it */
  const verdictOn = Effect.fn('Assistant.verdictOn')(function* (
    tool: OperationTool,
    change: ChangeRow,
    given: Readonly<Record<string, unknown>> | undefined,
    context: ToolContext,
    refusal: Refused | undefined,
    line?: number,
  ): Effect.fn.Return<Verdict> {
    if (refusal?.transient) return { kind: 'later' }
    const standing = standingFor(change)
    if (standing && given) {
      const stands = yield* Effect.result(standing(givenOf(given), context))
      if (Result.isSuccess(stands) && typeof stands.success === 'object')
        return { kind: 'elsewhere', done: stands.success }
      if (Result.isFailure(stands) && stands.failure.transient) return { kind: 'later' }
    }
    if (!refusal || refusal.code === MOVED) return { kind: 'over', status: 'moved', set: {} }
    const reason = {
      code: refusal.code,
      details: plain(refusal.details),
      ...(line === undefined ? {} : { line }),
    }
    return { kind: 'over', status: 'failed', set: { reason } }
  })

  /**
   * The lines that are decided on once more, as if they had just been
   * submitted. Where one comes from is not known of every tool: then all of
   * them have to come to what they did.
   */
  const judge = Effect.fn('Assistant.judge')(function* (
    tool: OperationTool,
    change: ChangeRow,
    sent: unknown,
    context: ToolContext,
    wanted: readonly number[],
  ): Effect.fn.Return<Verdict> {
    const given = yield* Effect.result(decodeParameters(tool.parameters, sent))
    if (Result.isFailure(given))
      return yield* verdictOn(tool, change, undefined, context, given.failure)
    const alone = apart(tool)
    const worked = yield* Effect.result(
      workOut(tool, alone ? someOf(tool, given.success, wanted) : given.success, context),
    )
    if (Result.isFailure(worked))
      return yield* verdictOn(tool, change, given.success, context, worked.failure)
    const { success } = worked
    const shown = alone
      ? digestOf({ lines: wanted.map((line) => change.lines[line - 1]!) })
      : change.digest
    if (success === 'unchanged' || success.digest !== shown)
      return yield* verdictOn(tool, change, given.success, context, undefined)
    const { commits } = success
    return {
      kind: 'commit',
      worked: { ...success, commits: alone ? commits : wanted.map((line) => commits[line - 1]!) },
    }
  })

  /**
   * The one transaction in which something is done. Whoever comes second finds
   * the card decided on and is told what became of it.
   */
  const write = (
    as: Principal,
    id: string,
    number: number,
    verdict: Exclude<Verdict, { kind: 'later' }>,
    how: {
      readonly by: 'grant' | 'card'
      readonly scope?: 'object' | 'operation'
      /** the lines that are to be done, in their order */
      readonly wanted: readonly number[]
      /** the lines that somebody took out */
      readonly without?: ReadonlySet<number>
    },
  ) =>
    tx(
      as,
      Effect.gen(function* () {
        const { row, log, change } = yield* find(as, id, number)
        if (change.status !== 'pending') return over(change.status)
        if (!(yield* holds(as, change, true))) {
          yield* log.settle(change, 'expired')
          yield* log.save()
          return over('expired')
        }
        // taken back while it was being worked out: then the card asks after all
        const grant = how.by === 'grant' ? grantFor(changesIn(log.rows), change) : undefined
        if (how.by === 'grant' && !grant) return over('pending')
        const tool = toolOf(change.tool)
        if (!tool) return yield* refuse('missing')
        const { scope, wanted, without } = how
        // somebody was quicker with one of them, on this card or on its page
        const waiting = new Set(openIn(change))
        if (wanted.some((line) => !waiting.has(line))) return over('pending')
        const by: By = verdict.kind === 'elsewhere' ? 'page' : how.by
        const decision = {
          by,
          at: new Date().toISOString(),
          ...(grant ? { grant: grant.number } : {}),
        }
        // what they took out stays taken out, however the rest came out
        const lines: Line[] = change.lines.map((line, at) =>
          without?.has(at + 1) ? { ...line, left: true } : line,
        )
        const of = (some: Iterable<number>) => [...some].map((line) => lines[line - 1]!)
        const given = { decision, ...(scope ? { grant: { scope } } : {}) }
        const settled = (now: ChangeStatus, set: Partial<Change> = {}) => {
          const [first, ...others] = lines
          return log.settle(change, now, { ...set, lines: [first!, ...others] })
        }
        let status: ChangeStatus = verdict.kind === 'over' ? verdict.status : 'done'
        if (verdict.kind === 'over') {
          yield* settled(status, { ...given, ...verdict.set })
          yield* record(as, id, change, status, by, null, of(wanted))
        } else {
          for (const [at, number] of wanted.entries()) {
            const line = lines[number - 1]!
            const done =
              verdict.kind === 'commit'
                ? yield* verdict.worked.commits[at]!.pipe(
                    Effect.mapError((refusal) => new Halted({ refusal, line: number })),
                  )
                : verdict.done
            const object = targetOf(line.object.type, done.object)
            const result = yield* encoded(tool.result, done.result)
            lines[number - 1] = { ...line, object, done: true, result }
          }
          // the others go on waiting
          if (openIn({ status: 'pending', lines: lines as never }).length) status = 'pending'
          yield* settled(status, status === 'pending' ? {} : given)
          yield* record(as, id, change, 'done', by, null, of(wanted))
          if (without?.size) yield* record(as, id, change, 'declined', by, null, of(without))
        }
        // what they said about later ones holds however this one came out
        if (scope) yield* record(as, id, change, 'granted', 'card', scope)
        const next = yield* carryOn(row, log, change)
        yield* log.save()
        return over(status, next)
      }),
      true,
    )

  /** as far as it goes: a write that is refused leaves nothing behind but the reason */
  const settle = Effect.fn('Assistant.settle')(function* (
    as: Principal,
    id: string,
    number: number,
    verdict: Verdict,
    how: Parameters<typeof write>[4],
    again: (halted: Halted) => Effect.Effect<Verdict>,
  ) {
    if (verdict.kind === 'later') return 'later' as const
    return yield* write(as, id, number, verdict, how).pipe(
      Effect.catchTag('Halted', (halted) =>
        Effect.gen(function* () {
          const second = yield* again(halted)
          if (second.kind === 'later' || second.kind === 'commit') return 'later' as const
          return yield* write(as, id, number, second, how).pipe(
            Effect.catchTag('Halted', Effect.die),
          )
        }),
      ),
    )
  })

  /** somebody pressed a button on a card, or on the page of one thing of it */
  const decide = Effect.fn('Assistant.decide')(function* (
    as: Principal,
    id: string,
    number: number,
    { choice, leaveOut = [], only }: Decision,
  ) {
    const first = yield* tx(
      as,
      Effect.gen(function* () {
        const { row, log, change } = yield* find(as, id, number)
        if (change.status !== 'pending') return { over: over(change.status) }
        if (!(yield* holds(as, change))) {
          yield* log.settle(change, 'expired')
          yield* log.save()
          return { over: over('expired') }
        }
        const operation = operationOf(change)
        const tool = toolOf(change.tool)
        if (!operation || !tool) return yield* refuse('missing')
        const waiting = openIn(change)
        if (only !== undefined) {
          if (!apart(tool) || leaveOut.length) return yield* refuse('invalid')
          // decided on before, on its page or in another window
          if (!waiting.includes(only)) return { over: over('pending') }
        }
        if (choice === 'decline') {
          const out = only === undefined ? waiting : [only]
          const lines = change.lines.map((line, at): Line =>
            out.includes(at + 1) && change.lines.length > 1 ? { ...line, left: true } : line,
          ) as [Line, ...Line[]]
          const rest = waiting.length - out.length
          const status = rest
            ? 'pending'
            : lines.some((line) => stands('pending', line) === 'done')
              ? 'done'
              : 'declined'
          const at = new Date().toISOString()
          yield* log.settle(change, status, {
            lines,
            ...(rest ? {} : { decision: { by: 'card' as const, at } }),
          })
          const refusedThings = out.map((line) => lines[line - 1]!)
          yield* record(as, id, change, 'declined', 'card', null, refusedThings)
          const next = yield* carryOn(row, log, change)
          yield* log.save()
          return { over: over(status, next) }
        }
        if (choice !== 'once') {
          if (only !== undefined) return yield* refuse('invalid')
          // nobody can leave out being asked where the terms say they are asked
          if (alwaysAsked(operation)) return yield* refuse('invalid')
          if (choice === 'object' && onlyOf(change)?.id === undefined)
            return yield* refuse('invalid')
        }
        // something of it has to be left, and only what still waits can be taken out
        const without = new Set(leaveOut)
        const wanted = only === undefined ? waiting.filter((line) => !without.has(line)) : [only]
        if (!wanted.length || leaveOut.some((line) => !waiting.includes(line)))
          return yield* refuse('invalid')
        const context = yield* contextOf(as, id, log.rows, change)
        return { change, tool, wanted, without, sent: sentFor(log.rows, change), context }
      }),
      true,
    )
    if (first.over) return first.over
    const { change, tool, wanted, without, sent, context } = first
    /**
     * One by itself that cannot be done goes on waiting with the others, and
     * whoever pressed is told why: they can still make something else of it.
     */
    const waits = ({ status, set }: Extract<Verdict, { kind: 'over' }>): Settled => ({
      status: 'pending',
      why: stepOf(
        tool,
        someOf(tool, (sent ?? {}) as Record<string, unknown>, wanted),
        'refused',
        status === 'moved'
          ? { error: MOVED, details: null }
          : { error: set.reason?.code ?? '', details: set.reason?.details },
      )?.outcome,
    })
    const verdict = yield* judge(tool, change, sent, context, wanted)
    if (only !== undefined && verdict.kind === 'over') return waits(verdict)
    const halted = (by: Halted) => judgeRefusal(tool, change, sent, context, by)
    const how = {
      by: 'card' as const,
      wanted,
      without,
      ...(choice === 'object' || choice === 'operation' ? { scope: choice } : {}),
    }
    const settled = yield* only === undefined
      ? settle(as, id, number, verdict, how, halted)
      : verdict.kind === 'later'
        ? Effect.succeed('later' as const)
        : write(as, id, number, verdict, how).pipe(
            Effect.catchTag('Halted', (by) =>
              Effect.map(halted(by), (second) =>
                second.kind === 'over' ? waits(second) : ('later' as const),
              ),
            ),
          )
    return settled === 'later' ? yield* refuse('later') : settled
  })

  const judgeRefusal = (
    tool: OperationTool,
    change: ChangeRow,
    sent: unknown,
    context: ToolContext,
    { refusal, line }: Halted,
  ) =>
    Effect.result(decodeParameters(tool.parameters, sent)).pipe(
      Effect.flatMap((given) =>
        verdictOn(
          tool,
          change,
          Result.isSuccess(given) ? given.success : undefined,
          context,
          refusal,
          line,
        ),
      ),
    )

  /**
   * A change that was just submitted, done at once because a card before let
   * it. If it cannot be, it waits like any other and its own card asks.
   */
  const granted = Effect.fn('Assistant.granted')(function* (
    as: Principal,
    id: string,
    change: ChangeRow,
    submitted: {
      readonly tool: OperationTool
      readonly sent: unknown
      readonly context: ToolContext
      readonly worked: Worked
    },
  ) {
    const { tool, sent, context, worked } = submitted
    yield* settle(
      as,
      id,
      change.number,
      { kind: 'commit', worked },
      { by: 'grant', wanted: openIn(change) },
      (halted) => judgeRefusal(tool, change, sent, context, halted),
    )
  })

  /**
   * A page made one of the things on a card, as somebody wanted it. Which one
   * it says; whether it is there, and is one that they could have made of it,
   * the plugin does.
   */
  const made = Effect.fn('Assistant.made')(function* (
    as: Principal,
    id: string,
    number: number,
    line: number,
    thing: string,
  ) {
    const first = yield* tx(
      as,
      Effect.gen(function* () {
        const { log, change } = yield* find(as, id, number)
        if (change.status !== 'pending') return { over: over(change.status) }
        if (!openIn(change).includes(line)) return { over: over('pending') }
        const tool = toolOf(change.tool)
        const handler = operations.get(change.tool)?.made
        if (!tool || !handler) return yield* refuse('invalid')
        const context = yield* contextOf(as, id, log.rows, change)
        return { change, tool, handler, sent: sentFor(log.rows, change), context }
      }),
    )
    if (first.over) return first.over
    const { tool, handler, sent, context } = first
    const done = yield* Effect.result(
      decodeParameters(tool.parameters, sent).pipe(
        Effect.flatMap((given) => handler(thing, givenOf(someOf(tool, given, [line])), context)),
      ),
    )
    if (Result.isFailure(done)) return yield* refuse(done.failure.transient ? 'later' : 'invalid')
    const settled = yield* settle(
      as,
      id,
      number,
      { kind: 'elsewhere', done: done.success },
      { by: 'card', wanted: [line] },
      Effect.die,
    )
    return settled === 'later' ? yield* refuse('later') : settled
  })

  /**
   * A page asks for a card to be looked at again, after somebody saved there.
   * What the page says about it counts for nothing; what is stored does.
   */
  const check = Effect.fn('Assistant.check')(function* (as: Principal, id: string, number: number) {
    const first = yield* tx(
      as,
      Effect.gen(function* () {
        const { log, change } = yield* find(as, id, number)
        const tool = toolOf(change.tool)
        const standing = standingFor(change)
        if (change.status !== 'pending' || !(yield* holds(as, change)))
          return { over: over(change.status === 'pending' ? 'expired' : change.status) }
        if (!tool || !standing) return yield* refuse('invalid')
        const context = yield* contextOf(as, id, log.rows, change)
        return { tool, standing, sent: sentFor(log.rows, change), context }
      }),
    )
    if (first.over) return first.over
    const { tool, standing, sent, context } = first
    const stands = yield* Effect.result(
      decodeParameters(tool.parameters, sent).pipe(
        Effect.flatMap((given) => standing(givenOf(given), context)),
      ),
    )
    if (Result.isFailure(stands) && stands.failure.transient) return yield* refuse('later')
    if (Result.isSuccess(stands)) {
      if (stands.success === 'applies') return over('pending')
      if (stands.success !== 'moved') {
        const done = yield* settle(
          as,
          id,
          number,
          { kind: 'elsewhere', done: stands.success },
          { by: 'card', wanted: [1] },
          Effect.die,
        )
        return done === 'later' ? yield* refuse('later') : done
      }
    }
    // they made it their own: nothing for the assistant to go on with unasked
    return yield* tx(
      as,
      Effect.gen(function* () {
        const { log, change } = yield* find(as, id, number)
        if (change.status !== 'pending') return over(change.status)
        yield* log.settle(change, 'moved')
        yield* log.save()
        return over('moved')
      }),
    )
  })

  /** what is only fetched when somebody looks closer */
  const detail = Effect.fn('Assistant.detail')(function* (
    as: Principal,
    id: string,
    number: number,
    line = 1,
  ) {
    const { change } = yield* tx(as, find(as, id, number))
    const schema = toolOf(change.tool)?.detail
    const kept = change.lines[line - 1]?.detail ?? (line === 1 ? change.detail : undefined)
    const fits = schema && kept !== undefined && S.is(S.toEncoded(schema))(kept)
    return { detail: fits ? kept : null }
  })

  /** from now on it is asked about again */
  const revoke = Effect.fn('Assistant.revokeGrant')(function* (
    as: Principal,
    id: string,
    number: number,
  ) {
    yield* tx(
      as,
      Effect.gen(function* () {
        const { log, change } = yield* find(as, id, number)
        const { grant } = change
        if (!grant) return yield* refuse('missing')
        if (grant.revokedAt) return
        yield* log.settle(change, change.status, {
          grant: { ...grant, revokedAt: new Date().toISOString() },
        })
        yield* record(as, id, change, 'revoked', 'card', grant.scope)
        yield* log.save()
      }),
      true,
    )
    return { change: number }
  })

  /** what no longer holds is over for good, even if everything is as it was again later */
  const lapse = Effect.fn('Assistant.lapse')(function* (
    log: Log,
    standing: ReadonlyMap<string, Standing & { readonly conditions: string }>,
  ) {
    for (const change of changesIn(log.rows)) {
      const now = standing.get(change.ability)
      if (now?.usable && now.allowed && now.conditions === change.conditions) continue
      if (change.status === 'pending') yield* log.settle(change, 'expired')
      else if (change.grant && !change.grant.revokedAt)
        yield* log.settle(change, change.status, {
          grant: { ...change.grant, revokedAt: new Date().toISOString() },
        })
    }
  })

  return { workOut, decide, granted, made, check, detail, revoke, lapse }
}
export type Approvals = ReturnType<typeof makeApprovals>
