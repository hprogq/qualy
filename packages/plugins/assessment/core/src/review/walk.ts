import type { ResolvedPolicy, ResolvedStage, ReviewRoute } from './chain.ts'

// How far a review round has got, step by step: the steps it has been
// through, the one it stands at and the ones still ahead of it.
//
// Told from the round's own events and the routes it froze when it opened.
// The ordinary route and the escalation route follow one another in a round
// that was escalated, and an appeal walks the second alone; whichever way it
// went, a reader sees one row of steps.

/** the judging words, each said by a step as it was done with the round */
const PASSED: ReadonlySet<string> = new Set([
  'approved',
  'rejected',
  'escalated',
  'opinion-approved',
  'opinion-rejected',
])

/** what a round begins with, or goes on with after it stood waiting for somebody else */
const RESUMED: ReadonlySet<string> = new Set([
  'submitted',
  'appealed',
  'reopened',
  'rerouted',
  'supplement-submitted',
  'supplement-cancelled',
])

/** the words a step is done with a round by */
export const JUDGED: readonly string[] = [...PASSED]

/** the last of these a round has heard is since when its step has been the one to act */
export const WAITS_FROM: readonly string[] = [...PASSED, ...RESUMED]

export interface WalkEvent {
  readonly kind: string
  readonly route: ReviewRoute | null
  readonly stageId: string | null
  readonly at: number
}

export interface WalkStep {
  readonly stage: ResolvedStage
  /** done with, where the round stands or stopped, or still to come */
  readonly state: 'done' | 'current' | 'ahead'
  /** when it was done with; null for a step that has not been */
  readonly at: number | null
}

export interface Walk {
  readonly steps: readonly WalkStep[]
  /** since when the step it stands at has been the one to act; null where nobody is */
  readonly waitingSince: number | null
}

export interface WalkedRound {
  readonly policy: ResolvedPolicy
  readonly route: ReviewRoute
  readonly stageId: string
  readonly state: string
  readonly outcome: string | null
  readonly origin: string
  readonly startedAt: number
  /** oldest first */
  readonly events: readonly WalkEvent[]
}

const stagesOf = (policy: ResolvedPolicy, route: ReviewRoute): readonly ResolvedStage[] =>
  route === 'normal' ? policy.normal : policy.escalation

/** a level this participant sits under none of is not a step of theirs at all */
const reached = (stage: ResolvedStage): boolean => stage.skipped !== 'no-such-level'

/** the steps a round has been through, in the order it went, each once */
const doneOf = ({ policy, events }: WalkedRound): WalkStep[] => {
  const done: WalkStep[] = []
  for (const event of events) {
    if (!PASSED.has(event.kind) || event.route === null || event.stageId === null) continue
    const stage = stagesOf(policy, event.route).find((one) => one.id === event.stageId)
    if (stage === undefined) continue
    const before = done.at(-1)
    // several words of one step, a sitting's among them, are one step done
    // with, at the last of them
    if (before?.stage === stage) done[done.length - 1] = { ...before, at: event.at }
    else done.push({ stage, state: 'done', at: event.at })
  }
  return done
}

export const walkOf = (round: WalkedRound): Walk => {
  const { policy, events } = round
  const over = round.state === 'completed'
  const decided = over && (round.outcome === 'approved' || round.outcome === 'rejected')
  const here = stagesOf(policy, round.route).find((stage) => stage.id === round.stageId)
  // where nobody's word ended it - withdrawn, sent back, overtaken - it stopped
  const standing = decided ? undefined : here
  const done = doneOf(round)
  const first = done[0]?.stage ?? standing
  // a round moved onto a newer route goes on from the step it had reached:
  // the ones before it were done with in the round it replaced
  const earlier =
    round.origin === 'reroute' && first !== undefined
      ? stagesOf(policy, first.route)
          .filter((stage) => stage.index < first.index && reached(stage))
          .map((stage): WalkStep => ({ stage, state: 'done', at: null }))
      : []
  const last = standing ?? done.at(-1)?.stage ?? here
  const ahead =
    last === undefined || (over && round.outcome === 'approved')
      ? []
      : stagesOf(policy, last.route)
          .filter((stage) => stage.index > last.index && reached(stage))
          .map((stage): WalkStep => ({ stage, state: 'ahead', at: null }))
  return {
    steps: [
      ...earlier,
      ...done,
      ...(standing === undefined
        ? []
        : [{ stage: standing, state: 'current', at: null } satisfies WalkStep]),
      ...ahead,
    ],
    waitingSince:
      over || round.state === 'awaiting_supplement'
        ? null
        : (events.findLast((event) => PASSED.has(event.kind) || RESUMED.has(event.kind))?.at ??
          round.startedAt),
  }
}
