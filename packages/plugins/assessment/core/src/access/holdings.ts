import { BATCH_STAFF_CODES } from '../permission-codes.ts'

// What each assignment comes to in a round, capability by capability: held,
// offered by the organization and not answered, not taken, or lost again.
//
// Two records meet here and neither is a copy of the other. The organization
// says who holds what, where and until when; the round says how much of that
// it took, and when. A capability counts while both say so - and once the
// organization has taken it back, giving it again is a new offer, whatever
// the round once agreed to (§32.124).
//
// Pure: everything it needs is read beforehand (holdings-db.ts), so what a
// list, a person's page and a question about consequences say is one answer.

/** a moment and whoever was behind it; null for the clock, and where nobody was written down */
export interface Act {
  readonly at: number
  readonly by: string | null
}

/** one capability the round said yes to */
export interface AcceptedCode {
  readonly code: string
  readonly accepted: Act
  /** offered after the round was set up, and taken then */
  readonly offeredLater: boolean
  /** somebody read that it was lost */
  readonly read: Act | null
  /** the role stopped carrying it after that */
  readonly withdrawn: Act | null
}

/** an assignment as its own record has it, whether or not it still stands */
export interface AssignmentRecord {
  readonly roleId: string | null
  readonly roleName: string | null
  readonly orgNodeId: string | null
  readonly coverage: 'self' | 'subtree' | null
  readonly granted: Act
  readonly validUntil: number | null
  readonly revoked: Act | null
}

/** an assignment the round took something from */
export interface AcceptedSource extends AssignmentRecord {
  readonly id: string
  readonly assignmentId: string
  readonly userId: string
  readonly origin: 'inherited' | 'explicit'
  readonly accepted: Act
  readonly note: string | null
  readonly codes: readonly AcceptedCode[]
}

/** an assignment that applies to the round now, with what it carries */
export interface LiveAssignment {
  readonly assignmentId: string
  readonly userId: string
  readonly roleId: string
  readonly roleName: string
  readonly orgNodeId: string | null
  readonly coverage: 'self' | 'subtree' | null
  readonly codes: readonly string[]
  readonly granted: Act
  readonly validUntil: number | null
  /** when the role came to carry each of them, where that is known */
  readonly carried: Readonly<Record<string, Act>>
}

export interface Refusal {
  readonly assignmentId: string
  readonly code: string
  readonly reason: string | null
  readonly refused: Act
  /** the offer was withdrawn since, so a new one is not answered by this */
  readonly void: boolean
}

export type LossKind = 'narrowed' | 'revoked' | 'expired'

/** how one capability of one assignment stands */
export type Standing =
  | {
      readonly is: 'held'
      readonly offered: Act
      readonly accepted: Act
      readonly offeredLater: boolean
    }
  | { readonly is: 'offered'; readonly offered: Act }
  | {
      readonly is: 'refused'
      readonly offered: Act
      readonly refused: Act
      readonly reason: string | null
    }
  | {
      readonly is: 'lost'
      readonly how: LossKind
      readonly lost: Act
      readonly read: Act | null
    }

export interface HeldCode {
  readonly code: string
  readonly standing: Standing
}

/** one assignment in this round */
export interface Holding {
  readonly assignmentId: string
  /** the round's record of it; null while nothing of it was ever taken */
  readonly sourceId: string | null
  readonly userId: string
  readonly origin: 'inherited' | 'explicit'
  readonly roleId: string
  readonly roleName: string
  readonly orgNodeId: string | null
  readonly coverage: 'self' | 'subtree' | null
  readonly validUntil: number | null
  readonly granted: Act
  readonly accepted: Act | null
  readonly note: string | null
  /** a capability that was lost and is offered again stands here twice */
  readonly codes: readonly HeldCode[]
}

const later = (one: Act, other: Act | undefined): Act =>
  other !== undefined && other.at > one.at ? other : one

const isStaffCode = (code: string) => (BATCH_STAFF_CODES as readonly string[]).includes(code)

/** what became of an accepted capability, or null while nothing has */
const lossOf = (
  source: AcceptedSource,
  code: AcceptedCode,
  now: number,
): { readonly how: LossKind; readonly lost: Act } | null => {
  if (source.revoked !== null) return { how: 'revoked', lost: source.revoked }
  if (code.withdrawn !== null) return { how: 'narrowed', lost: code.withdrawn }
  if (source.validUntil !== null && source.validUntil <= now) {
    return { how: 'expired', lost: { at: source.validUntil, by: null } }
  }
  return null
}

/**
 * Every assignment that has a part in the round: the ones it took something
 * from, and the ones that apply to it and wait for an answer.
 *
 * An accepted capability that is neither carried nor lost - its unit has
 * nobody in the round at the moment, or no step of review stands there - says
 * nothing at all: nobody took it away, and it counts again with the people it
 * is about.
 */
export const holdingsOf = ({
  sources,
  live,
  refusals,
  now,
}: {
  readonly sources: readonly AcceptedSource[]
  readonly live: readonly LiveAssignment[]
  readonly refusals: readonly Refusal[]
  readonly now: number
}): readonly Holding[] => {
  const applying = new Map(live.map((one) => [one.assignmentId, one]))
  const refused = new Map(
    refusals.filter((one) => !one.void).map((one) => [`${one.assignmentId}/${one.code}`, one]),
  )
  /** what an assignment offers beyond what is held of it */
  const offersOf = (assignment: LiveAssignment, held: ReadonlySet<string>): HeldCode[] =>
    assignment.codes
      .filter((code) => !held.has(code))
      .map((code) => {
        const offered = later(assignment.granted, assignment.carried[code])
        const answer = refused.get(`${assignment.assignmentId}/${code}`)
        return {
          code,
          standing:
            answer === undefined
              ? { is: 'offered', offered }
              : { is: 'refused', offered, refused: answer.refused, reason: answer.reason },
        }
      })

  const taken = sources.map((source): Holding => {
    const assignment = applying.get(source.assignmentId)
    const held = new Set<string>()
    const codes: HeldCode[] = []
    for (const code of source.codes) {
      // one the product stopped offering is nobody's to take back or to read about
      if (!isStaffCode(code.code)) continue
      const loss = lossOf(source, code, now)
      if (loss !== null) {
        codes.push({ code: code.code, standing: { is: 'lost', ...loss, read: code.read } })
      } else if (assignment?.codes.includes(code.code) === true) {
        held.add(code.code)
        codes.push({
          code: code.code,
          standing: {
            is: 'held',
            offered: later(assignment.granted, assignment.carried[code.code]),
            accepted: code.accepted,
            offeredLater: code.offeredLater,
          },
        })
      }
    }
    return {
      assignmentId: source.assignmentId,
      sourceId: source.id,
      userId: source.userId,
      origin: source.origin,
      roleId: assignment?.roleId ?? source.roleId ?? '',
      roleName: assignment?.roleName ?? source.roleName ?? '',
      orgNodeId: assignment?.orgNodeId ?? source.orgNodeId,
      coverage: assignment?.coverage ?? source.coverage,
      validUntil: source.validUntil,
      granted: source.granted,
      accepted: source.accepted,
      note: source.note,
      codes: assignment === undefined ? codes : [...codes, ...offersOf(assignment, held)],
    }
  })

  const known = new Set(sources.map((source) => source.assignmentId))
  const offered = live
    .filter((assignment) => !known.has(assignment.assignmentId))
    .map((assignment): Holding => ({
      assignmentId: assignment.assignmentId,
      sourceId: null,
      userId: assignment.userId,
      origin: 'inherited',
      roleId: assignment.roleId,
      roleName: assignment.roleName,
      orgNodeId: assignment.orgNodeId,
      coverage: assignment.coverage,
      validUntil: assignment.validUntil,
      granted: assignment.granted,
      accepted: null,
      note: null,
      codes: offersOf(assignment, new Set()),
    }))
  return [...taken, ...offered]
}

/** what this round has turned off for somebody, whoever gave it */
export interface Denial {
  readonly userId: string
  readonly code: string
  readonly reason: string | null
  readonly denied: Act
}

/** what somebody may do in the round: whatever any assignment of theirs holds, less what is turned off */
export const effectiveOf = (
  holdings: readonly Holding[],
  denials: readonly Denial[],
): ReadonlyMap<string, ReadonlySet<string>> => {
  const off = new Set(denials.map(({ userId, code }) => `${userId}/${code}`))
  const may = new Map<string, Set<string>>()
  for (const holding of holdings) {
    for (const { code, standing } of holding.codes) {
      if (standing.is !== 'held' || off.has(`${holding.userId}/${code}`)) continue
      const held = may.get(holding.userId)
      if (held === undefined) may.set(holding.userId, new Set([code]))
      else held.add(code)
    }
  }
  return may
}

// ---- what the organization changed ----

export type ChangeKind = 'granted' | 'widened' | LossKind

/**
 * How a change stands: an offer waits, is taken or is not; a loss has taken
 * effect, and is read or not.
 */
export type ChangeState = 'pending' | 'accepted' | 'refused' | 'read'

export interface AccessChange {
  readonly id: string
  readonly kind: ChangeKind
  readonly state: ChangeState
  readonly holding: Holding
  readonly codes: readonly string[]
  /** when the organization did it, and who */
  readonly happened: Act
  /** what was made of it here */
  readonly decided: (Act & { readonly reason: string | null }) | null
}

export const isLoss = (kind: ChangeKind): kind is LossKind =>
  kind === 'narrowed' || kind === 'revoked' || kind === 'expired'

/** the change a capability is part of, or null where it is part of none */
const changeOf = (
  holding: Holding,
  { standing }: HeldCode,
): Omit<AccessChange, 'id' | 'holding' | 'codes'> | null => {
  // an assignment nothing was ever taken from is new as a whole; anything
  // more that one of the others brings makes it wider
  const offer = (at: number): 'granted' | 'widened' =>
    holding.accepted === null || holding.accepted.at === at ? 'granted' : 'widened'
  switch (standing.is) {
    case 'offered':
      return {
        kind: holding.accepted === null ? 'granted' : 'widened',
        state: 'pending',
        happened: standing.offered,
        decided: null,
      }
    case 'refused':
      return {
        kind: holding.accepted === null ? 'granted' : 'widened',
        state: 'refused',
        happened: standing.offered,
        decided: { ...standing.refused, reason: standing.reason },
      }
    case 'held':
      return standing.offeredLater
        ? {
            kind: offer(standing.accepted.at),
            state: 'accepted',
            happened: standing.offered,
            decided: { ...standing.accepted, reason: null },
          }
        : null
    case 'lost':
      // an appointment made for this round alone ends as it was made to
      return holding.origin === 'explicit' && standing.how !== 'narrowed'
        ? null
        : {
            kind: standing.how,
            state: standing.read === null ? 'pending' : 'read',
            happened: standing.lost,
            decided: standing.read === null ? null : { ...standing.read, reason: null },
          }
  }
}

/**
 * The changes of a round, each one act of the organization on one assignment
 * with everything it did to it at once.
 */
export const changesOf = (holdings: readonly Holding[]): readonly AccessChange[] =>
  holdings.flatMap((holding) => {
    const found = new Map<string, Omit<AccessChange, 'codes'> & { codes: string[] }>()
    for (const held of holding.codes) {
      const change = changeOf(holding, held)
      if (change === null) continue
      const { kind, state, happened, decided } = change
      const id = [holding.assignmentId, kind, state, happened.at, decided?.at ?? ''].join('.')
      const known = found.get(id)
      if (known === undefined) found.set(id, { id, holding, ...change, codes: [held.code] })
      else known.codes.push(held.code)
    }
    return [...found.values()]
  })
