import { createHash } from 'node:crypto'
import { Schema as S } from 'effect'
import { ChangeStatus, Place } from '../view.ts'
import type { Message } from './db.ts'

// What an operation leaves in a conversation: one request, which a person
// decides on, and what came of it. It is about one thing, or about several
// that are decided on together.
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
  /** what came of it, once it was done */
  result: S.optional(S.Json),
  /** somebody took it out, and allowed the rest */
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
export const digestOf = ({ lines, detail }: Seen): string =>
  createHash('sha256')
    .update(
      JSON.stringify(
        sorted({ lines: lines.map(({ object, card }) => ({ object, card })), detail }),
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

/** what somebody said no to: all that a change was about, or what they took out of it */
export const turnedDown = ({ status: now, lines }: ChangeRow): readonly Target[] =>
  lines.flatMap(({ object, left }) => (now === 'declined' || left ? [object] : []))

/** the numbers a model has been told the end of */
const told = (rows: readonly Message[]): ReadonlySet<number> =>
  new Set(
    rows.flatMap(({ artifact }) =>
      typeof artifact?.['told'] === 'number' ? [artifact['told']] : [],
    ),
  )

/**
 * What the model does not know yet. A request it took back itself, or put
 * another in the place of, it does.
 */
export const untold = (rows: readonly Message[]): readonly ChangeRow[] => {
  const known = told(rows)
  return changesIn(rows).filter(
    ({ number, status: now }) =>
      now !== 'pending' && now !== 'withdrawn' && now !== 'replaced' && !known.has(number),
  )
}

/** what became of a request, as a model reads it: thing by thing where there were several */
export const statusFor = ({ number, status: now, lines, reason }: ChangeRow) => {
  const several = lines.length > 1
  const [{ result }] = lines
  const kept = lines.filter(({ left }) => !left)
  const left = lines.flatMap(({ object, left }) => (left ? [object.name] : []))
  const at = several && reason?.line ? lines[reason.line - 1]?.object.name : undefined
  return {
    change: number,
    status: now,
    ...(now !== 'done'
      ? {}
      : several
        ? { objects: kept.map(({ object: { name }, result }) => ({ name, result })) }
        : result === undefined
          ? {}
          : { result }),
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
