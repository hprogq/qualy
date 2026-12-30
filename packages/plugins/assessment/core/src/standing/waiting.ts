import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { PendingCount } from '../access/pending.ts'
import type { AccessReading } from '../access/reading.ts'
import { ownWaitingIn } from '../entry/task-db.ts'
import type { PhaseGates } from '../phase/gates.ts'
import type { PhaseMethods } from '../phase/service.ts'
import { nextTaking } from '../phase/taking.ts'
import { deskLinesIn } from '../review/desk-db.ts'
import { blockedIn } from '../review/patrol-db.ts'
import { levelGroupsIn, routeDemandsIn, unreachableOf } from '../review/reach.ts'
import { movedIn } from '../roster/placement-db.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'

// How many things wait on somebody in each of several rounds.
//
// As many as the front page of each lists and as the rail beside it says
// (§32.120 ④⑤): what they were asked for and have begun as a participant, a
// line for each step they judge at, and one for each thing only whoever runs
// the round can mend. The page draws its lines from what it reads
// (client/desk/tasks.ts); here they are only counted, from the same tests,
// and most of them for every round at once.

/** how many rounds are asked about at a time where each has to be asked by itself */
const AT_ONCE = 8

/** a round to be told about */
export interface AskedRound {
  readonly id: string
  readonly status: string
  /** whether the reader administers it */
  readonly manageable: boolean
}

export const makeWaiting = (
  { withDb }: ServiceContext,
  { batchAuthority }: Pick<AccessReading, 'batchAuthority'>,
  { reviewGate }: Pick<PhaseGates, 'reviewGate'>,
  { timeline }: Pick<PhaseMethods, 'timeline'>,
  pendingAccess: PendingCount,
) => {
  /** what waits on them as a participant */
  const ownIn = Effect.fnUntraced(function* (tenantId: string, userId: string, ids: string[]) {
    const waiting = yield* dieQuery(withDb(ownWaitingIn({ tenantId, userId, batchIds: ids })))
    return new Map(
      yield* Effect.forEach(
        waiting,
        ([batchId, { actions, drafts }]) =>
          drafts.length === 0
            ? Effect.succeed([batchId, actions] as const)
            : timeline(tenantId, batchId, userId).pipe(
                // what can no longer be handed in is nothing to do any more
                Effect.map(
                  (stages) => drafts.filter((itemId) => nextTaking(stages, itemId) !== -1).length,
                ),
                // gone since it was listed, and its drafts with it
                Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', () => Effect.succeed(0)),
                Effect.map((begun) => [batchId, actions + begun] as const),
              ),
        { concurrency: AT_ONCE },
      ),
    )
  })

  /** what waits on them as a reviewer */
  const deskIn = Effect.fnUntraced(function* (tenantId: string, userId: string, ids: string[]) {
    const lines = yield* dieQuery(withDb(deskLinesIn({ tenantId, userId, batchIds: ids })))
    return new Map(
      yield* Effect.forEach(
        lines,
        Effect.fnUntraced(function* ([batchId, { steps, answered }]) {
          const [held, gate] = yield* Effect.all(
            [batchAuthority(tenantId, batchId, userId), reviewGate(tenantId, batchId)],
            { concurrency: 'unbounded' },
          )
          if (!held.has('assessment.review.process')) return [batchId, 0] as const
          // the queue is empty while the stage lets nobody judge; reading an
          // answer is not judging
          return [batchId, (gate.allowed ? steps : 0) + answered] as const
        }),
        { concurrency: AT_ONCE },
      ),
    )
  })

  /** what stops the round and only whoever runs it can mend */
  const owedIn = Effect.fnUntraced(function* (tenantId: string, ids: string[]) {
    if (ids.length === 0) return new Map<string, number>()
    const [blocked, demands, groups, moved, pending] = yield* Effect.all(
      [
        dieQuery(withDb(blockedIn(tenantId, ids))),
        dieQuery(withDb(routeDemandsIn(tenantId, ids))),
        dieQuery(withDb(levelGroupsIn(tenantId, ids))),
        dieQuery(withDb(movedIn(tenantId, ids))),
        Effect.map(
          Effect.forEach(
            ids,
            (id) => Effect.map(pendingAccess(tenantId, id), (many) => [id, many] as const),
            { concurrency: AT_ONCE },
          ),
          (each) => new Map(each),
        ),
      ],
      { concurrency: 'unbounded' },
    )
    return new Map(
      ids.map((id) => {
        const missed = unreachableOf(demands.get(id) ?? [], groups.get(id) ?? [])
        const lines = [
          blocked.has(id),
          missed.cannotSubmit > 0,
          missed.cannotAppeal > 0,
          moved.has(id),
          pending.get(id)! > 0,
        ]
        return [id, lines.filter(Boolean).length]
      }),
    )
  })

  /** how many things wait on this person in each of these rounds */
  const tasksIn = Effect.fn('Assessment.tasksIn')(function* (
    tenantId: string,
    as: Principal,
    rounds: readonly AskedRound[],
  ) {
    // a round that is over asks nothing of anybody
    const open = rounds.filter(({ status }) => status !== 'archived')
    if (open.length === 0) return new Map<string, number>()
    const ids = open.map(({ id }) => id)
    const [own, desk, owed] = yield* Effect.all(
      [
        ownIn(tenantId, as.userId, ids),
        deskIn(tenantId, as.userId, ids),
        owedIn(
          tenantId,
          open.filter(({ manageable }) => manageable).map(({ id }) => id),
        ),
      ],
      { concurrency: 'unbounded' },
    )
    return new Map(
      ids.map((id) => [id, (own.get(id) ?? 0) + (desk.get(id) ?? 0) + (owed.get(id) ?? 0)]),
    )
  })

  return { tasksIn }
}

export type Waiting = ReturnType<typeof makeWaiting>
