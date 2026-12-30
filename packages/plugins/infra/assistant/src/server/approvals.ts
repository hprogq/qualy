import { Data, Effect, Result, Schema as S } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { alwaysAsked } from '@qualy/plugin-llm/plugin'
import type { ChangeStatus } from '../view.ts'
import { Decided } from '../actions.ts'
import {
  MOVED,
  operationId,
  refused,
  type Done,
  type OperationTool,
  type Refused,
  type Target,
  type ToolContext,
} from '../capability.ts'
import {
  changesIn,
  continues,
  digestOf,
  grantFor,
  type Change,
  type ChangeRow,
  type Line,
  type Seen,
} from './changes.ts'
import type { Core } from './core.ts'
import { latest, owned, refuse, type Conversation, type Message } from './db.ts'
import { earlierIn } from './earlier.ts'
import { decode, isReply } from './log.ts'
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
// several things is done for all that somebody left on it, or for none.

/** what a card says of one thing, and of all; it is there to be read before deciding */
const CARD_BYTES = 8 * 1024
const CARDS_BYTES = 32 * 1024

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
}

/** what became of a change, with the turn that goes on with it */
export interface Settled {
  readonly status: ChangeStatus
  readonly next?: string | undefined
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

/** a line that would not be done; it takes everything of its card with it */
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
  const contextOf = (
    as: Principal,
    id: string,
    rows: readonly Message[],
    change: ChangeRow,
  ): ToolContext => {
    const called = replyFor(rows, change)?.sequence ?? change.number
    const then = rows.filter(({ sequence }) => sequence < called)
    return {
      principal: as,
      conversationId: id,
      quoted: quoting(then),
      earlier: earlierIn(then, catalog, change.ability),
    }
  }
  const toolOf = (name: string): OperationTool | undefined => {
    const definition = catalog.tools.get(name)?.definition
    return definition?.kind === 'operation' ? definition : undefined
  }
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
    const all = Array.isArray(ready) ? ready : [ready]
    const lines: Line[] = []
    let bytes = 0
    for (const { object, card } of all) {
      const shown = yield* encoded(tool.card, card)
      const size = Buffer.byteLength(JSON.stringify(shown))
      bytes += size
      if (size > CARD_BYTES || bytes > CARDS_BYTES) return yield* refused('too-large')
      lines.push({ object: targetOf(tool.object, object), card: shown })
    }
    const [first, ...others] = lines
    if (!first) return 'unchanged'
    const detail = tool.detail && !Array.isArray(ready) ? tool.detail : undefined
    const seen: Seen = {
      lines: [first, ...others],
      ...(detail ? { detail: yield* encoded(detail, all[0]!.detail) } : {}),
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

  /** everything once more, as if it had just been submitted */
  const judge = Effect.fn('Assistant.judge')(function* (
    tool: OperationTool,
    change: ChangeRow,
    sent: unknown,
    context: ToolContext,
  ): Effect.fn.Return<Verdict> {
    const given = yield* Effect.result(decodeParameters(tool.parameters, sent))
    if (Result.isFailure(given))
      return yield* verdictOn(tool, change, undefined, context, given.failure)
    const worked = yield* Effect.result(workOut(tool, given.success, context))
    if (Result.isFailure(worked))
      return yield* verdictOn(tool, change, given.success, context, worked.failure)
    const { success } = worked
    return success !== 'unchanged' && success.digest === change.digest
      ? { kind: 'commit', worked: success }
      : yield* verdictOn(tool, change, given.success, context, undefined)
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
    how:
      | { readonly by: 'grant' }
      | {
          readonly by: 'card'
          readonly scope?: 'object' | 'operation'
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
        const scope = how.by === 'card' ? how.scope : undefined
        const by: By = verdict.kind === 'elsewhere' ? 'page' : how.by
        const decision = {
          by,
          at: new Date().toISOString(),
          ...(grant ? { grant: grant.number } : {}),
        }
        const without = how.by === 'card' ? how.without : undefined
        const [first, ...others] = change.lines.map((line, at): Line =>
          without?.has(at + 1) ? { ...line, left: true } : line,
        )
        const given = {
          decision,
          ...(scope ? { grant: { scope } } : {}),
          // what they took out stays taken out, however the rest came out
          lines: [first!, ...others] as const,
        }
        const status = verdict.kind === 'over' ? verdict.status : 'done'
        if (verdict.kind === 'over') {
          yield* log.settle(change, status, { ...given, ...verdict.set })
          yield* record(as, id, change, status, by)
        } else {
          const lines: Line[] = []
          for (const [at, line] of given.lines.entries()) {
            if (line.left) {
              lines.push(line)
              continue
            }
            const done =
              verdict.kind === 'commit'
                ? yield* verdict.worked.commits[at]!.pipe(
                    Effect.mapError((refusal) => new Halted({ refusal, line: at + 1 })),
                  )
                : verdict.done
            const object = targetOf(line.object.type, done.object)
            lines.push({ ...line, object, result: yield* encoded(tool.result, done.result) })
          }
          const [made, ...more] = lines
          yield* log.settle(change, status, { ...given, lines: [made!, ...more] })
          const kept = lines.filter(({ left }) => !left)
          yield* record(as, id, change, status, by, null, kept)
          const out = lines.filter(({ left }) => left)
          if (out.length) yield* record(as, id, change, 'declined', by, null, out)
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

  /** somebody pressed a button on a card */
  const decide = Effect.fn('Assistant.decide')(function* (
    as: Principal,
    id: string,
    number: number,
    { choice, leaveOut = [] }: Decision,
  ) {
    const without = new Set(leaveOut)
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
        if (choice === 'decline') {
          const at = new Date().toISOString()
          yield* log.settle(change, 'declined', { decision: { by: 'card', at } })
          yield* record(as, id, change, 'declined', 'card')
          const next = yield* carryOn(row, log, change)
          yield* log.save()
          return { over: over('declined', next) }
        }
        const operation = operationOf(change)
        const tool = toolOf(change.tool)
        if (!operation || !tool) return yield* refuse('missing')
        if (choice !== 'once') {
          // nobody can leave out being asked where the terms say they are asked
          if (alwaysAsked(operation)) return yield* refuse('invalid')
          if (choice === 'object' && onlyOf(change)?.id === undefined)
            return yield* refuse('invalid')
        }
        // something of it has to be left, and only what is on it can be taken out
        const { length } = change.lines
        if (without.size >= length || [...without].some((line) => line < 1 || line > length))
          return yield* refuse('invalid')
        const context = contextOf(as, id, log.rows, change)
        return { change, tool, sent: sentFor(log.rows, change), context }
      }),
      true,
    )
    if (first.over) return first.over
    const { change, tool, sent, context } = first
    const settled = yield* settle(
      as,
      id,
      number,
      yield* judge(tool, change, sent, context),
      {
        by: 'card',
        without,
        ...(choice === 'object' || choice === 'operation' ? { scope: choice } : {}),
      },
      (halted) => judgeRefusal(tool, change, sent, context, halted),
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
    yield* settle(as, id, change.number, { kind: 'commit', worked }, { by: 'grant' }, (halted) =>
      judgeRefusal(tool, change, sent, context, halted),
    )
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
        const context = contextOf(as, id, log.rows, change)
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
          { by: 'card' },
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
  ) {
    const { change } = yield* tx(as, find(as, id, number))
    const schema = toolOf(change.tool)?.detail
    const fits = schema && change.detail !== undefined && S.is(S.toEncoded(schema))(change.detail)
    return { detail: fits ? change.detail! : null }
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

  return { workOut, decide, granted, check, detail, revoke, lapse }
}
export type Approvals = ReturnType<typeof makeApprovals>
