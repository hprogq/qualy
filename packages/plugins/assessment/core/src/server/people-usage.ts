import { Effect } from 'effect'
import type { PeopleChangeEffect, PeopleChangeReporter } from '@qualy/auth-contract/changes'
import { type Orm, withDatabase } from '@qualy/plugin-database/server'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { db, uuids } from '../db/sql.ts'
import { reviewsWaitingByBatchOf } from '../review/waiting-db.ts'

const m = messageRefs<typeof M>(import.meta.url)

/** the rounds under way these people take part in */
const roundsOf = (tenantId: string, userIds: readonly string[]) =>
  db.query((k) =>
    k
      .selectFrom('BatchParticipant as p')
      .innerJoin('AssessmentBatch as b', (join) =>
        join.onRef('b.tenantId', '=', 'p.tenantId').onRef('b.id', '=', 'p.batchId'),
      )
      .select('b.id')
      .distinct()
      .where('p.tenantId', '=', tenantId)
      .where((eb) => eb('p.userId', '=', eb.fn.any(uuids(userIds))))
      .where('p.status', '=', 'active')
      .where('b.status', '!=', 'archived')
      .execute(),
  )

/**
 * The ones of them who work in a round under way, and in which: by a role of the
 * organization the round took on, or by one given for the round alone.
 */
const workersOf = (tenantId: string, userIds: readonly string[]) =>
  db.query((k) =>
    k
      .selectFrom('BatchAccessSource as s')
      .innerJoin('AssessmentBatch as b', (join) =>
        join.onRef('b.tenantId', '=', 's.tenantId').onRef('b.id', '=', 's.batchId'),
      )
      .select(['s.subjectId as userId', 'b.id as batchId'])
      .distinct()
      .where('s.tenantId', '=', tenantId)
      .where((eb) => eb('s.subjectId', '=', eb.fn.any(uuids(userIds))))
      .where('b.status', '!=', 'archived')
      .execute(),
  )

/**
 * The rounds under way, as a change of people reaches them. A round keeps whom
 * it has and where they stood when they joined: a move waits among what its
 * roster has to be told of, and nobody leaves it by leaving the organization.
 * What waits for a reviewer waits on for the others of their step.
 */
export const roundsInChange: PeopleChangeReporter<Orm> = {
  id: 'assessment/rounds',
  bind: Effect.gen(function* () {
    const withDb = yield* withDatabase
    return ({ tenantId, userIds, change }) =>
      withDb(
        Effect.gen(function* () {
          const effects: PeopleChangeEffect[] = []
          const rounds = (yield* roundsOf(tenantId, userIds)).length
          const moves = change.kind === 'move' || (change.kind === 'type' && change.unitId !== null)
          const leaves =
            change.kind === 'delete' || (change.kind === 'status' && change.status === 'disabled')
          if (rounds > 0 && (moves || leaves)) {
            effects.push({
              key: 'assessment/rounds',
              order: 30,
              label: text(m.change_rounds),
              says: moves
                ? text(m.change_roundsMoved, { count: rounds })
                : text(m.change_roundsKept, { count: rounds }),
            })
          }
          if (!leaves) return effects
          const workers = new Map<string, string[]>()
          for (const { userId, batchId } of yield* workersOf(tenantId, userIds)) {
            workers.set(userId, [...(workers.get(userId) ?? []), batchId])
          }
          // what waits for one of them is told as it is; the same review may
          // wait for several, and is not to be counted once for each
          const waiting: number[] = []
          for (const [userId, batchIds] of workers) {
            const by = yield* reviewsWaitingByBatchOf({ tenantId, userId, batchIds })
            const many = by.reduce((sum, one) => sum + one.waiting, 0)
            if (many > 0) waiting.push(many)
          }
          if (waiting.length > 0) {
            effects.push({
              key: 'assessment/reviews',
              order: 31,
              label: text(m.change_reviews),
              says:
                waiting.length === 1
                  ? text(m.change_reviewsOne, { count: waiting[0]! })
                  : text(m.change_reviewsMany, { count: waiting.length }),
              due: true,
            })
          }
          return effects
        }).pipe(Effect.orDie),
      )
  }),
}
