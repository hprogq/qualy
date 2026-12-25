import { Clock, Effect } from 'effect'
import type { QueryFailed } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { oneBatch } from '../batch/db.ts'
import { BatchNotFound, ParticipantNotFound } from '../errors.ts'
import { chainNames } from '../review/chain-db.ts'
import type { ResolvedStage } from '../review/chain.ts'
import { paceKey, stepDurations } from '../review/pace-db.ts'
import { forecastOf } from '../review/pace.ts'
import { type Walk, type WalkEvent, walkOf } from '../review/walk.ts'
import { participantRowByUser } from '../scoring/db.ts'
import { courseEventsOf, type CourseRound, latestRoundsOf } from './course-db.ts'
import type { EntryDeps } from './deps.ts'

// How far each claim's review has got, and how long it may still take: the
// ring beside every claim in a list, and the steps in the account of one.

/** what a step is called: the administrator's name for it, or who holds it where */
export interface StepName {
  readonly label: string | null
  readonly nodeName: string | null
  readonly roleNames: readonly string[]
}

export interface CourseStep extends StepName {
  readonly route: 'normal' | 'escalation'
  readonly stageId: string
  readonly state: 'done' | 'current' | 'ahead'
  readonly at: number | null
}

export interface Course {
  readonly steps: readonly CourseStep[]
  /** since when the step it stands at has been the one to act; null where nobody is */
  readonly waitingSince: number | null
  /** when it is likely to be done with; null where too little is known to say */
  readonly expectedAt: number | null
}

/** one claim of a list: how many steps there are, how many are behind it, and where it stands */
export interface ClaimCourse {
  readonly entryId: string
  readonly roundNo: number
  readonly origin: string
  readonly done: number
  readonly total: number
  /** the step it stands at; null once the round has been decided */
  readonly step: StepName | null
  readonly waitingSince: number | null
  readonly expectedAt: number | null
}

/** what the steps nobody named are called instead: the unit and the roles, read once for them all */
const stepNames = (tenantId: string, stages: readonly ResolvedStage[]) =>
  Effect.gen(function* () {
    const unnamed = stages.filter((stage) => stage.label === null)
    const names = yield* chainNames({
      tenantId,
      nodeIds: unnamed.flatMap((stage) => (stage.nodeId === null ? [] : [stage.nodeId])),
      roleIds: unnamed.flatMap((stage) => stage.roleIds),
    })
    return (stage: ResolvedStage): StepName =>
      stage.label !== null
        ? { label: stage.label, nodeName: null, roleNames: [] }
        : {
            label: null,
            nodeName: stage.nodeId === null ? null : (names.nodes.get(stage.nodeId) ?? null),
            roleNames: stage.roleIds.map((id) => names.roles.get(id) ?? id),
          }
  })

/** the course of each of these rounds of one batch, by the round's id */
export const coursesOf = (input: {
  readonly tenantId: string
  readonly batchId: string
  readonly rounds: readonly CourseRound[]
  readonly events: ReadonlyMap<string, readonly WalkEvent[]>
}) =>
  Effect.gen(function* () {
    const { tenantId, batchId, rounds, events } = input
    const walks = new Map<string, Walk>(
      rounds.map((round) => [round.id, walkOf({ ...round, events: events.get(round.id) ?? [] })]),
    )
    const nameOf = yield* stepNames(
      tenantId,
      [...walks.values()].flatMap((walk) => walk.steps.map((step) => step.stage)),
    )
    // only a round somebody can act on now is on its way to a date: one that
    // stands blocked, or waits for its owner, will be done with when that ends
    const moving = rounds.filter((round) => round.state === 'active')
    const durations = yield* stepDurations(tenantId, batchId, [
      ...new Set(moving.map((round) => round.itemId)),
    ])
    const now = yield* Clock.currentTimeMillis
    const expectedOf = (round: CourseRound, walk: Walk): number | null => {
      const here = walk.steps.find((step) => step.state === 'current')
      if (round.state !== 'active' || here === undefined || walk.waitingSince === null) return null
      const taken = ({ stage }: Walk['steps'][number]) =>
        durations.get(paceKey(round.itemId, stage.route, stage.id)) ?? []
      const more = forecastOf({
        here: { waited: Math.max(0, now - walk.waitingSince), durations: taken(here) },
        ahead: walk.steps.filter((step) => step.state === 'ahead').map(taken),
      })
      return more === null ? null : now + more
    }
    return new Map(
      rounds.map((round): readonly [string, Course] => {
        const walk = walks.get(round.id)!
        return [
          round.id,
          {
            steps: walk.steps.map((step) => ({
              ...nameOf(step.stage),
              route: step.stage.route,
              stageId: step.stage.id,
              state: step.state,
              at: step.at,
            })),
            waitingSince: walk.waitingSince,
            expectedAt: expectedOf(round, walk),
          },
        ]
      }),
    )
  })

export interface CourseMethods {
  /**
   * How far each of the reader's own live claims has got. All of them at
   * once: an account holds no more than its two ceilings together
   * (api/limits.ts), and a list draws a ring beside every one.
   */
  readonly listMyCourses: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<readonly ClaimCourse[], BatchNotFound | ParticipantNotFound | AccessDenied>
}

export const makeCourseMethods = (deps: EntryDeps): CourseMethods => ({
  listMyCourses: Effect.fn('Assessment.listMyCourses')(function* (tenantId, batchId, as) {
    return yield* deps.withDb(
      Effect.gen(function* () {
        const batch = yield* oneBatch(tenantId, batchId)
        if (!batch) return yield* new BatchNotFound()
        yield* deps.requireBatchVisible(tenantId, batchId, as)
        const membership = yield* participantRowByUser(tenantId, batchId, as.userId)
        if (membership === null) return yield* new ParticipantNotFound()
        const rounds = yield* latestRoundsOf({ tenantId, batchId, participantId: membership.id })
        const courses = yield* coursesOf({
          tenantId,
          batchId,
          rounds,
          events: yield* courseEventsOf(
            tenantId,
            rounds.map((round) => round.id),
          ),
        })
        return rounds.map((round): ClaimCourse => {
          const { steps, waitingSince, expectedAt } = courses.get(round.id)!
          const here = steps.find((step) => step.state === 'current')
          return {
            entryId: round.entryId,
            roundNo: round.roundNo,
            origin: round.origin,
            done: steps.filter((step) => step.state === 'done').length,
            total: steps.length,
            step:
              here === undefined
                ? null
                : { label: here.label, nodeName: here.nodeName, roleNames: here.roleNames },
            waitingSince,
            expectedAt,
          }
        })
      }).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
    )
  }),
})
