import { createHash } from 'node:crypto'
import { Schema as S } from 'effect'
import { ChangeStatus, Place } from '../view.ts'
import type { Message } from './db.ts'

// What an operation leaves in a conversation: one request, which a person
// decides on, and what came of it. It is about one thing, or about several
// that are decided on together or one after another.
//
// It lives in the message that answered the call, so it goes when the
// conversation goes and there is one place to look. Its number is that
// message's place in the conversation. What the model was told at the time is
// never edited; what became of a request is added at the end
// (docs/architecture/assistant.md, 4.5 and 6).

const Target = S.Struct({
  type: S.String,
  id: S.optional(S.String),
  name: S.String,
  version: S.optional(S.String),
  within: S.optional(Place),
})
type Target = typeof Target.Type

const Line = S.Struct({
  object: Target,
  card: S.Json,
  /** what is only fetched when somebody looks closer at this one of several */
  detail: S.optional(S.Json),
  /** it was done; a request that was done says so for all of them that nobody took out */
  done: S.optional(S.Literal(true)),
  /** what came of it then */
  result: S.optional(S.Json),
  /** somebody took it out, or said no to this one alone */
  left: S.optional(S.Literal(true)),
})
export type Line = typeof Line.Type

export const Change = S.Struct({
  /** `ability.operation`, as in the terms */
  operation: S.String,
  tool: S.String,
  callId: S.String,
  lines: S.NonEmptyArray(Line),
  /** what the model wrote for the person */
  note: S.String,
  /** what they asked for beyond this, which it goes on with once this is done */
  remaining: S.optional(S.String),
  detail: S.optional(S.Json),
  digest: S.String,
  decision: S.optional(
    S.Struct({
      by: S.Literals(['card', 'grant', 'page']),
      at: S.String,
      /** the change whose card the grant was given on */
      grant: S.optional(S.Int),
    }),
  ),
  /** what its card let the assistant go on doing in this conversation */
  grant: S.optional(
    S.Struct({ scope: S.Literals(['object', 'operation']), revokedAt: S.optional(S.String) }),
  ),
  /** why it was not done, and which of its lines stood in the way, if one did */
  reason: S.optional(S.Struct({ code: S.String, details: S.Json, line: S.optional(S.Int) })),
})
export type Change = typeof Change.Type
/** what somebody decides on */
export type Seen = Pick<Change, 'lines' | 'detail'>

/** how far one thing of a request has come: `open` still waits, or came to nothing with the rest */
export const stands = (
  status: ChangeStatus,
  { left, done }: Pick<Line, 'left' | 'done'>,
): 'open' | 'done' | 'left' => (left ? 'left' : done || status === 'done' ? 'done' : 'open')

/** which of its lines still wait to be decided on, from 1 */
export const openIn = ({ status, lines }: Pick<ChangeRow, 'status' | 'lines'>): readonly number[] =>
  status === 'pending'
    ? lines.flatMap((line, at) => (stands(status, line) === 'open' ? [at + 1] : []))
    : []

/** what was done of it so far */
export const madeIn = ({
  status,
  lines,
}: Pick<ChangeRow, 'status' | 'lines'>): readonly Line['object'][] =>
  lines.flatMap((line) => (stands(status, line) === 'done' ? [line.object] : []))

/** the parts of an artifact that hold for whatever waits on an ability */
const Kept = S.Struct({
  change: Change,
  requiresCapability: S.String,
  conditions: S.String,
})

export interface ChangeRow extends Change {
  readonly number: number
  readonly messageId: string
  readonly turnId: string
  readonly ability: string
  /** the terms it was submitted under */
  readonly conditions: string
  readonly status: ChangeStatus
}

const decodeKept = S.decodeUnknownOption(Kept)
const isStatus = S.is(ChangeStatus)

export const changesIn = (rows: readonly Message[]): readonly ChangeRow[] =>
  rows.flatMap((row) => {
    const kept = row.artifact?.['change'] ? decodeKept(row.artifact) : undefined
    if (kept?._tag !== 'Some' || !isStatus(row.status)) return []
    const { change, requiresCapability, conditions } = kept.value
    return [
      {
        ...change,
        number: row.sequence,
        messageId: row.id,
        turnId: row.turnId,
        ability: requiresCapability,
        conditions,
        status: row.status,
      },
    ]
  })

export const artifactOf = (
  change: Change,
  ability: string,
  conditions: string,
): typeof Kept.Encoded => ({ change, requiresCapability: ability, conditions })

/** the row back to what is stored, with something of it changed */
export const changed = (row: ChangeRow, set: Partial<Change>): typeof Kept.Encoded => {
  const { number: _, messageId: _m, turnId: _t, ability, conditions, status: _s, ...change } = row
  return artifactOf({ ...change, ...set }, ability, conditions)
}

const sorted = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(sorted)
    : value !== null && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .toSorted(([a], [b]) => (a < b ? -1 : 1))
            .map(([key, one]) => [key, sorted(one)]),
        )
      : value

/** what somebody decides on, as one value: anything else in it is another request */
export const digestOf = ({
  lines,
  detail,
}: {
  readonly lines: readonly Pick<Line, 'object' | 'card' | 'detail'>[]
  readonly detail?: S.Json | undefined
}): string =>
  createHash('sha256')
    .update(
      JSON.stringify(
        sorted({
          lines: lines.map(({ object, card, detail: closer }) => ({
            object,
            card,
            ...(closer === undefined ? {} : { detail: closer }),
          })),
          detail,
        }),
      ),
    )
    .digest('hex')

/** the same thing: by its id, or by its name while it does not exist yet */
export const isSame = (one: Target, other: Target): boolean =>
  one.type === other.type &&
  one.id === other.id &&
  (one.id !== undefined || one.name === other.name)
const about = (one: Pick<Change, 'lines'>, thing: Target) =>
  one.lines.some(({ object }) => isSame(object, thing))

/** the change whose card lets this one through, if one does and still may */
export const grantFor = (
  changes: readonly ChangeRow[],
  wanted: Pick<ChangeRow, 'operation' | 'lines' | 'conditions'>,
): ChangeRow | undefined =>
  changes.findLast(
    (one) =>
      one.grant !== undefined &&
      one.grant.revokedAt === undefined &&
      one.operation === wanted.operation &&
      one.conditions === wanted.conditions &&
      (one.grant.scope === 'operation' ||
        wanted.lines.every(({ object }) => object.id !== undefined && about(one, object))),
  )

/** still waiting for somebody, for the same thing done to the same object */
export const supersededBy = (
  changes: readonly ChangeRow[],
  wanted: Pick<ChangeRow, 'operation' | 'lines'>,
): readonly ChangeRow[] =>
  changes.filter(
    (one) =>
      one.status === 'pending' &&
      one.operation === wanted.operation &&
      wanted.lines.some(({ object }) => object.id !== undefined && about(one, object)),
  )

/** what somebody said no to: all that a change was still about, or what they took out of it */
export const turnedDown = ({ status: now, lines }: ChangeRow): readonly Target[] =>
  lines.flatMap((line) =>
    line.left || (now === 'declined' && stands(now, line) === 'open') ? [line.object] : [],
  )

/** what a model is told goes with this, so that it is told once */
export const toldOf = ({ number, status: now, lines }: ChangeRow) => ({
  told: number,
  // of one that waits, how many of its lines were decided by then
  ...(now === 'pending' ? { decided: lines.length - openIn({ status: now, lines }).length } : {}),
})

/** the requests a model has been told of, with how many of their lines it knows the end of */
const told = (rows: readonly Message[]): ReadonlyMap<number, number> =>
  new Map(
    rows.flatMap(({ artifact }) => {
      const { told: number, decided = Infinity } = (artifact ?? {}) as {
        readonly told?: unknown
        readonly decided?: number
      }
      return typeof number === 'number' ? [[number, decided] as const] : []
    }),
  )

/**
 * What the model does not know yet: how a request ended, or which of its
 * lines were decided while the others wait. A request it took back itself, or
 * put another in the place of, it does.
 */
export const untold = (rows: readonly Message[]): readonly ChangeRow[] => {
  const known = told(rows)
  return changesIn(rows).filter((change) => {
    const { number, status: now, lines } = change
    if (now === 'withdrawn' || now === 'replaced') return false
    const was = known.get(number)
    return now === 'pending'
      ? lines.length - openIn(change).length > (was ?? 0)
      : was === undefined || was !== Infinity
  })
}

/** what became of a request, as a model reads it: thing by thing where there were several */
export const statusFor = ({ number, status: now, lines, reason }: ChangeRow) => {
  const several = lines.length > 1
  const [{ result }] = lines
  const of = (how: ReturnType<typeof stands>) => lines.filter((line) => stands(now, line) === how)
  const [done, open] = [of('done'), of('open')]
  const left = of('left').map(({ object }) => object.name)
  const at = several && reason?.line ? lines[reason.line - 1]?.object.name : undefined
  return {
    change: number,
    status: now,
    ...(several
      ? done.length
        ? { objects: done.map(({ object: { name }, result }) => ({ name, result })) }
        : {}
      : now !== 'done' || result === undefined
        ? {}
        : { result }),
    // some of them were decided on already
    ...(now === 'pending' && open.length < lines.length
      ? { stillWaiting: open.map(({ object }) => object.name) }
      : {}),
    ...(now === 'failed' && reason
      ? {
          reason: {
            error: reason.code,
            details: reason.details,
            ...(at === undefined ? {} : { object: at }),
          },
        }
      : {}),
    ...(left.length ? { leftOutByThePerson: left } : {}),
  }
}

/**
 * Whether the assistant has something to go on with, now that a change of this
 * turn has an end: so has everything it asked for along with it, and one of
 * them has to be put right, or was not all that the person asked for.
 *
 * Asked again with nothing left to do, a model finds itself something: it says
 * what the card says, or changes what nobody spoke of. Being turned down is no
 * news either; the person says what comes next.
 */
export const continues = (rows: readonly Message[], turnId: string): boolean =>
  !changesIn(rows).some((change) => change.turnId === turnId && change.status === 'pending') &&
  untold(rows).some(
    ({ turnId: turn, status: now, remaining }) =>
      turn === turnId &&
      (now === 'failed' || now === 'moved' || (now === 'done' && remaining !== undefined)),
  )

/** how many may wait at once: more is no longer something a person decides on one by one */
export const PENDING_LIMIT = 10
