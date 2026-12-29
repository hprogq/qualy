import { Effect } from 'effect'
import type { AssessmentClaims, BasisFollower } from '@qualy/plugin-assessment/plugin'
import type { Orm } from '@qualy/plugin-database/server'
import { enqueue, type TaskHandler } from '@qualy/plugin-tasks/server'
import { policyOf } from './db.ts'
import { takeUp } from './taking-up.ts'

// The claims of a round taken up behind everything else: it was turned on, or
// what they are judged by was changed.
//
// Whoever writes a list saves it more than once, and every save would have a
// whole round read again. So nothing is done about it until it has rested a
// while. A reviewer who opens one of them first finds it brought forward.

export const REFRESH = 'assessment.check.refresh'
const RESTS = '10 minutes'

/** a round, or one question of it */
const subjectOf = (batchId: string, itemId: string | null) =>
  itemId === null ? batchId : `${batchId}:${itemId}`

export const basisFollowed: BasisFollower = Effect.fnUntraced(function* ({
  tenantId,
  batchId,
  itemId,
}) {
  const policy = yield* policyOf(tenantId, batchId)
  if (!policy?.enabled) return
  yield* enqueue({
    tenantId,
    kind: REFRESH,
    subject: subjectOf(batchId, itemId),
    priority: 'spare',
    after: RESTS,
  })
})

export const refreshHandler: TaskHandler<AssessmentClaims | Orm> = {
  kind: REFRESH,
  concurrency: 1,
  timeout: '2 minutes',
  run: Effect.fn('Check.refresh')(function* ({ tenantId, subject }) {
    const [batchId = subject, itemId] = subject.split(':')
    yield* takeUp({ tenantId, batchId, ...(itemId === undefined ? {} : { itemId }) }, 'spare')
  }),
}
