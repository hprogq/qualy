import type { Denial, Holding } from './holdings.ts'

// Who reviews what in a round: every step its questions are judged at, over
// every unit that step stands in, with whoever may take it there.
//
// Pure. It asks what the reviewers' own predicate asks (reviewers-db.ts) of
// one step at one unit - a role of the step, held at exactly that unit, that
// brings the right to review - so what is planned here and who is let in there
// is one answer. What is asked before somebody is turned off is this same
// list, worked out as if it had been done.

export const REVIEW = 'assessment.review.process'
/** a post that empties within this long is told of now */
export const SOON = 7 * 86_400_000

/** a step of review, however many questions and routes go through it */
export interface Step {
  readonly key: string
  /** the kind of unit it stands at; null for one that looks for its role wherever it is held */
  readonly nodeTypeId: string | null
  readonly roleIds: readonly string[]
  /** what it is called, on either route */
  readonly labels: readonly string[]
}

/** a unit some of the round's people belong to, and how many */
export interface DutyUnit {
  readonly id: string
  readonly nodeTypeId: string
  readonly people: number
}

/** the claims that wait at one unit for one set of roles */
export interface Waiting {
  readonly nodeId: string | null
  readonly roleIds: readonly string[]
  readonly many: number
  readonly since: number
}

export interface Reviewer {
  readonly userId: string
  /** when the last of what makes them one runs out; null while something of it does not */
  readonly until: number | null
}

/** nobody reviews there; or soon nobody will; or one person alone; or it is well provided */
export type DutyStanding = 'vacant' | 'ending' | 'single' | 'staffed'

export interface Duty {
  readonly id: string
  readonly step: Step
  readonly unitId: string | null
  readonly people: number
  readonly reviewers: readonly Reviewer[]
  /** those who would be, were they not turned off in this round */
  readonly off: readonly string[]
  readonly waiting: number
  /** since when the longest of them waits */
  readonly since: number | null
  readonly standing: DutyStanding
  /** from when on nobody is left, where that is near */
  readonly vacantFrom: number | null
}

/** the step at a unit, as other lists refer to it */
export const dutyId = (step: Step, unitId: string | null) => `${step.key}.${unitId ?? ''}`

const sameRoles = (one: readonly string[], other: readonly string[]) =>
  one.length === other.length && one.every((role) => other.includes(role))

export const dutiesOf = ({
  steps,
  units,
  waiting,
  holdings,
  denials,
  enabled,
  now,
}: {
  readonly steps: readonly Step[]
  readonly units: readonly DutyUnit[]
  readonly waiting: readonly Waiting[]
  readonly holdings: readonly Holding[]
  readonly denials: readonly Denial[]
  /** somebody whose account is out of use reviews nothing */
  readonly enabled: (userId: string) => boolean
  readonly now: number
}): readonly Duty[] => {
  const off = new Set(denials.filter(({ code }) => code === REVIEW).map(({ userId }) => userId))
  // by unit and role, whoever holds the right to review there
  const posts = new Map<string, Holding[]>()
  for (const holding of holdings) {
    if (holding.orgNodeId === null || !enabled(holding.userId)) continue
    if (!holding.codes.some(({ code, standing }) => code === REVIEW && standing.is === 'held')) {
      continue
    }
    const at = `${holding.orgNodeId}/${holding.roleId}`
    posts.set(at, [...(posts.get(at) ?? []), holding])
  }
  const heldAt = (unitId: string, roleIds: readonly string[]) =>
    roleIds.flatMap((roleId) => posts.get(`${unitId}/${roleId}`) ?? [])

  const duty = (step: Step, unitId: string | null, people: number): Duty => {
    const held = unitId === null ? [] : heldAt(unitId, step.roleIds)
    const reviewers = new Map<string, number | null>()
    for (const { userId, validUntil } of held) {
      if (off.has(userId)) continue
      const known = reviewers.get(userId)
      reviewers.set(
        userId,
        known === null || validUntil === null ? null : Math.max(known ?? 0, validUntil),
      )
    }
    const ends = [...reviewers.values()]
    const vacantFrom =
      ends.length > 0 && ends.every((end) => end !== null && end <= now + SOON)
        ? Math.max(...ends.map((end) => end!))
        : null
    const here = waiting.filter(
      (one) => one.nodeId === unitId && sameRoles(one.roleIds, step.roleIds),
    )
    return {
      id: dutyId(step, unitId),
      step,
      unitId,
      people,
      reviewers: [...reviewers].map(([userId, until]) => ({ userId, until })),
      off: [...new Set(held.filter(({ userId }) => off.has(userId)).map(({ userId }) => userId))],
      waiting: here.reduce((sum, { many }) => sum + many, 0),
      since: here.length === 0 ? null : Math.min(...here.map(({ since }) => since)),
      standing:
        reviewers.size === 0
          ? 'vacant'
          : vacantFrom !== null
            ? 'ending'
            : reviewers.size === 1
              ? 'single'
              : 'staffed',
      vacantFrom,
    }
  }

  return steps.flatMap((step) => {
    if (step.nodeTypeId === null) {
      // it stands wherever its role is held; where that is nowhere, that is all there is to say
      const held = [...posts.values()]
        .flat()
        .filter(({ roleId }) => step.roleIds.includes(roleId))
        .map(({ orgNodeId }) => orgNodeId!)
      const places = [...new Set(held)]
      return places.length === 0
        ? [duty(step, null, 0)]
        : places.map((unitId) =>
            duty(step, unitId, units.find((unit) => unit.id === unitId)?.people ?? 0),
          )
    }
    return units
      .filter((unit) => unit.nodeTypeId === step.nodeTypeId)
      .map((unit) => duty(step, unit.id, unit.people))
  })
}

/** the worst first, and among those the ones most claims wait at */
const RANK = { vacant: 0, ending: 1, single: 2, staffed: 3 } as const
export const byNeed = (one: Duty, other: Duty): number =>
  RANK[one.standing] - RANK[other.standing] ||
  other.waiting - one.waiting ||
  other.people - one.people ||
  (one.id < other.id ? -1 : one.id > other.id ? 1 : 0)

/** the duties nobody would be left for, that somebody was there for before */
export const emptiedBy = (before: readonly Duty[], after: readonly Duty[]): readonly Duty[] => {
  const was = new Map(before.map((one) => [one.id, one]))
  return after.filter((one) => one.standing === 'vacant' && was.get(one.id)?.standing !== 'vacant')
}

/** the duties where more people review than did, or fewer */
export const changedBy = (
  before: readonly Duty[],
  after: readonly Duty[],
): readonly { readonly duty: Duty; readonly was: number; readonly is: number }[] => {
  const was = new Map(before.map((one) => [one.id, one.reviewers.length]))
  return after.flatMap((duty) => {
    const had = was.get(duty.id) ?? 0
    return had === duty.reviewers.length ? [] : [{ duty, was: had, is: duty.reviewers.length }]
  })
}
