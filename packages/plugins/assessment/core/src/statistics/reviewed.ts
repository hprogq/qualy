import { Clock, Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { namesOf } from '../access/db.ts'
import { type BatchRow, lastArchivedAt } from '../batch/db.ts'
import { placesUnder, unitsOfPlaces } from '../claims-table/units-db.ts'
import type { BatchNotFound } from '../errors.ts'
import { listPhaseRows } from '../phase/db.ts'
import { deriveTimeline } from '../phase/engine/timeline.ts'
import { toSnapshots } from '../phase/plan.ts'
import { type ReviewEnd, reviewEndOf } from '../phase/review-end.ts'
import { effectivePhaseIndex } from '../phase/standing.ts'
import { chainNames } from '../review/chain-db.ts'
import { stageRoles } from '../review/chain.ts'
import { readPolicy } from '../review/policy.ts'
import { OVERDUE_REASON, readReasons } from '../review/reasons.ts'
import type { MemberScope } from '../roster/table-db.ts'
import { unitNames } from '../units/db.ts'
import type { StatisticsAsking } from './asking.ts'
import { type Flow, flowOf } from './flow.ts'
import {
  type AgainTold,
  conclusionTimes,
  type Counted,
  flowSteps,
  judgedAgain,
  type RefusedFor,
  refusedFor,
  type ReviewerTold,
  reviewersTold,
  routesTaken,
  stepsPending,
  stepsTold,
} from './reviews-db.ts'
import { middleOf, type RouteStep, routeSteps, type Times, timesOf } from './steps.ts'

// How the reviews of a round went, over the claims of the people a reader may
// be told of: how far they have got, how long each step takes, how the
// reviewers of one step compare, what later looks made of a conclusion, and
// why claims were refused. Always of the round as it stands.

export interface StepLine extends Omit<RouteStep, 'counted'> {
  /** how many wait there now, and since when the first of them has */
  readonly pending: number
  readonly since: number | null
  /** how many it was done with, and what it said of those it judged */
  readonly done: number
  readonly passed: number
  readonly refused: number
  /** null where it has not been done with any */
  readonly times: Times | null
}

export interface ReviewStatistics {
  readonly at: number
  /** null where nothing was handed in */
  readonly flow: Flow | null
  /** the stages of the round whose beginning is settled, and which it is in */
  readonly stages: readonly { readonly name: string; readonly at: number; readonly here: boolean }[]
  readonly reviewEnd: ReviewEnd
  /** from being handed in to being concluded, in seconds; null where none was */
  readonly middle: number | null
  readonly ninetieth: number | null
  /** the axis the times of the steps are told along, in seconds */
  readonly reach: number
  readonly steps: readonly StepLine[]
  readonly again: readonly AgainTold[]
  readonly reasons: readonly RefusedFor[]
}

/** what one reviewer said at a step, against what is usually said of such claims */
export interface ReviewerLine {
  readonly userId: string
  readonly name: string
  /** the unit all of those stand in whose claims they had */
  readonly unitName: string | null
  readonly judged: number
  readonly passed: number
  /**
   * How many of these claims would pass at the rate their questions' claims
   * do at this step, and the variance of that.
   */
  readonly expected: number
  readonly variance: number
  /** half of them took no longer, in seconds */
  readonly middle: number | null
}

/** whose claims, which is all a reader may ask here */
export interface AskedReviews {
  readonly unitIds?: readonly string[] | undefined
}

export interface ReviewStatisticsMethods {
  readonly getReviewStatistics: (
    tenantId: string,
    batchId: string,
    asked: AskedReviews,
    as: Principal,
  ) => Effect.Effect<ReviewStatistics, BatchNotFound | AccessDenied>
  readonly getReviewerStatistics: (
    tenantId: string,
    batchId: string,
    /** the step by its key; the first that judged anything where none is named, or one that is not there */
    asked: AskedReviews & { readonly step?: string | undefined },
    as: Principal,
  ) => Effect.Effect<
    { readonly step: string | null; readonly reviewers: readonly ReviewerLine[] },
    BatchNotFound | AccessDenied
  >
}

/** the nearest unit all of these places are in or under, each told from the root down */
export const sharedUnit = (places: readonly (readonly string[])[]): string | null => {
  const [first = [], ...others] = places
  let shared = 0
  while (
    shared < first.length &&
    others.every((path) => path.length > shared && path[shared] === first[shared])
  )
    shared += 1
  return first[shared - 1] ?? null
}

/** each reviewer's own claims put together, with what the questions of all of them usually come to */
export const reviewerLines = (
  told: readonly ReviewerTold[],
  /** the units of a place, from the root down */
  unitsAt: (place: string) => readonly string[],
): readonly (Omit<ReviewerLine, 'name' | 'unitName'> & { readonly unitId: string | null })[] => {
  const usual = new Map<string, { judged: number; passed: number }>()
  for (const { itemId, judged, passed } of told) {
    const item = usual.get(itemId) ?? { judged: 0, passed: 0 }
    usual.set(itemId, { judged: item.judged + judged, passed: item.passed + passed })
  }
  const own = new Map<string, ReviewerTold[]>()
  for (const one of told) {
    const held = own.get(one.userId)
    if (held === undefined) own.set(one.userId, [one])
    else held.push(one)
  }
  const sum = (all: readonly ReviewerTold[], of: (one: ReviewerTold) => number) =>
    all.reduce((total, one) => total + of(one), 0)
  const rate = ({ itemId }: ReviewerTold) => {
    const { judged, passed } = usual.get(itemId)!
    return passed / judged
  }
  return [...own]
    .map(([userId, all]) => ({
      userId,
      unitId: sharedUnit([...new Set(all.flatMap(({ places }) => places))].map(unitsAt)),
      judged: sum(all, ({ judged }) => judged),
      passed: sum(all, ({ passed }) => passed),
      expected: sum(all, (one) => one.judged * rate(one)),
      variance: sum(all, (one) => one.judged * rate(one) * (1 - rate(one))),
      middle: middleOf(all.flatMap(({ took }) => took)),
    }))
    .toSorted((a, b) => b.judged - a.judged || (a.userId < b.userId ? -1 : 1))
}

/** the reviews counted of the people chosen, and the steps they went by */
const countedOf = (scope: MemberScope, unitIds: readonly string[]) =>
  Effect.gen(function* () {
    const { tenantId, batchId } = scope
    const places =
      unitIds.length === 0
        ? null
        : (yield* Effect.forEach(unitIds, (id) => placesUnder(tenantId, batchId, id))).flat()
    const counted: Counted = {
      tenantId,
      batchId,
      whose: { on: scope, places: places === null ? null : [...new Set(places)] },
    }
    const taken = yield* routesTaken(counted)
    const roleIds = taken.flatMap(({ reviewPolicy }) => {
      const { normal, escalation } = readPolicy(reviewPolicy)
      return [...normal, ...escalation].flatMap(({ selector }) => stageRoles(selector))
    })
    const { roles } = yield* chainNames({ tenantId, nodeIds: [], roleIds: [...new Set(roleIds)] })
    return { counted, steps: routeSteps(taken, (id) => roles.get(id) ?? id) }
  })

const stagesNow = (tenantId: string, batch: BatchRow, now: number) =>
  Effect.gen(function* () {
    const plan = toSnapshots(yield* listPhaseRows(tenantId, batch.id))
    const here = yield* effectivePhaseIndex(tenantId, batch, plan, now)
    return {
      reviewEnd: reviewEndOf(plan, here),
      stages: deriveTimeline(plan, now, here).flatMap(({ displayName, entry }, index) =>
        entry.kind === 'pending' ? [] : [{ name: displayName, at: entry.at, here: index === here }],
      ),
    }
  })

export const makeReviewStatistics = ({
  withDb,
  readerOf,
}: StatisticsAsking): ReviewStatisticsMethods => ({
  getReviewStatistics: Effect.fn('Assessment.getReviewStatistics')(
    function* (tenantId, batchId, asked, as) {
      const { batch, scope } = yield* readerOf(tenantId, batchId, as)
      const now = yield* Clock.currentTimeMillis
      const { counted, steps } = yield* withDb(countedOf(scope, asked.unitIds ?? []))
      const places = steps.flatMap((step) => step.counted)
      // each of them reads all the reviews there are: side by side, and none
      // of them says anything another one has to agree with to the claim
      const [flow, told, pending, again, reasons, concluded, plan, ended] = yield* Effect.all(
        [
          withDb(flowSteps(counted)),
          withDb(stepsTold(counted, places)),
          withDb(stepsPending(counted, places)),
          withDb(judgedAgain(counted)),
          withDb(refusedFor(counted)),
          withDb(conclusionTimes(counted)),
          withDb(stagesNow(tenantId, batch, now)),
          batch.status === 'archived'
            ? withDb(lastArchivedAt(tenantId, batchId))
            : Effect.succeed(null),
        ],
        { concurrency: 3 },
      )
      const toldAt = new Map(told.map((one) => [one.step, one]))
      const waits = new Map(pending.map((one) => [one.step, one]))
      const times = timesOf(steps.map((_, step) => toldAt.get(step)?.took ?? []))
      const called = new Map(
        [...readReasons(batch.reviewReasons).reject, OVERDUE_REASON].map(({ id, label }) => [
          id,
          label,
        ]),
      )
      return {
        at: now,
        flow: flowOf(flow, { until: ended ?? now, timezone: batch.timezone }),
        ...plan,
        ...concluded,
        reach: times.reach,
        steps: steps.map(({ counted: _places, ...step }, index): StepLine => ({
          ...step,
          pending: waits.get(index)?.many ?? 0,
          since: waits.get(index)?.since ?? null,
          done: toldAt.get(index)?.took.length ?? 0,
          passed: toldAt.get(index)?.passed ?? 0,
          refused: toldAt.get(index)?.refused ?? 0,
          times: times.steps[index]!,
        })),
        again,
        // by what it is called now, and by what it was where it is no longer offered
        reasons: reasons.map((reason) => ({
          ...reason,
          words: called.get(reason.reasonId) ?? reason.words,
        })),
      }
    },
  ),

  getReviewerStatistics: Effect.fn('Assessment.getReviewerStatistics')(
    function* (tenantId, batchId, asked, as) {
      const { scope } = yield* readerOf(tenantId, batchId, as)
      return yield* withDb(
        Effect.gen(function* () {
          const { counted, steps } = yield* countedOf(scope, asked.unitIds ?? [])
          // the step that was asked for, or else the first anybody judged at
          const named = steps.find(({ key }) => key === asked.step)
          for (const step of named === undefined ? steps : [named]) {
            const told = yield* reviewersTold(counted, step.counted)
            if (told.length === 0 && named === undefined) continue
            const places = yield* unitsOfPlaces(tenantId, batchId, [
              ...new Set(told.flatMap((one) => one.places)),
            ])
            const lines = reviewerLines(told, (place) => places.get(place) ?? [])
            const people = new Map(
              (yield* namesOf(
                tenantId,
                lines.map(({ userId }) => userId),
              )).map(({ id, displayName }) => [id, displayName]),
            )
            const units = yield* unitNames(tenantId, [
              ...new Set(lines.flatMap(({ unitId }) => (unitId === null ? [] : [unitId]))),
            ])
            return {
              step: step.key,
              reviewers: lines.map(({ unitId, ...line }): ReviewerLine => ({
                ...line,
                name: people.get(line.userId) ?? '',
                unitName: unitId === null ? null : (units.get(unitId) ?? null),
              })),
            }
          }
          return { step: null, reviewers: [] }
        }),
      )
    },
  ),
})
