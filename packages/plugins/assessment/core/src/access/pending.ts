import { Clock, Effect } from 'effect'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import { acceptedSources, refusalsOf, staffPeople } from './holdings-db.ts'
import { changesOf, holdingsOf } from './holdings.ts'
import type { AccessReading } from './reading.ts'

/**
 * How many changes of the organization's nobody has answered or read yet.
 *
 * The list of them is drawn from everything there is to say about the people
 * working on the round (staff.ts). How many wait takes a part of that, and is
 * asked far more often: beside the rail on every page of the round, and of
 * every round an administrator has on the page of them all.
 */
export const makePendingCount = (
  { withDb }: ServiceContext,
  { liveAssignments }: Pick<AccessReading, 'liveAssignments'>,
) =>
  Effect.fn('Assessment.pendingAccess')(function* (tenantId: string, batchId: string) {
    const now = yield* Clock.currentTimeMillis
    const [sources, live, refusals] = yield* Effect.all(
      [
        dieQuery(withDb(acceptedSources(tenantId, batchId))),
        liveAssignments(tenantId, batchId),
        dieQuery(withDb(refusalsOf(tenantId, batchId))),
      ],
      { concurrency: 'unbounded' },
    )
    const waiting = changesOf(holdingsOf({ sources, live, refusals, now })).filter(
      ({ state }) => state === 'pending',
    )
    const people = yield* dieQuery(
      withDb(
        staffPeople(
          tenantId,
          waiting.map(({ holding }) => holding.userId),
        ),
      ),
    )
    // a deleted person's authority fell with them, and there is nothing left to decide
    return waiting.filter(({ holding }) => people.get(holding.userId)?.deleted === false).length
  })

export type PendingCount = ReturnType<typeof makePendingCount>
