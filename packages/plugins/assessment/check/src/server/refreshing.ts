import { Effect } from 'effect'
import { AssessmentClaims, type BasisFollower } from '@qualy/plugin-assessment/plugin'
import type { Orm } from '@qualy/plugin-database/server'
import { enqueue, type TaskHandler } from '@qualy/plugin-tasks/server'
import { looked, policyOf } from './db.ts'
import { LOOK } from './looking.ts'

// What claims are judged by was changed after some of them had been looked at.
//
// Whoever writes a list saves it more than once, and every save would have a
// whole round read again. So nothing is done until it has rested a while, and
// then the claims still waiting are taken up again behind everything else. A
// reviewer who opens one of them first finds it brought forward.

export const REFRESH = 'assessment.check.refresh'
const RESTS = '10 minutes'
const AT_ONCE = 200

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
    const claims = yield* AssessmentClaims
    let after: string | undefined
    while (true) {
      const waiting = yield* claims.open(tenantId, {
        batchId,
        ...(itemId === undefined ? {} : { itemId }),
        ...(after === undefined ? {} : { after }),
        limit: AT_ONCE,
      })
      // one that was never looked at has its own reason to be, or not to be
      const again = yield* looked(
        tenantId,
        waiting.map(({ instanceId }) => instanceId),
      )
      yield* enqueue(
        again.map((instanceId) => ({
          tenantId,
          kind: LOOK,
          subject: instanceId,
          priority: 'spare' as const,
        })),
      )
      if (waiting.length < AT_ONCE) return
      after = waiting.at(-1)!.instanceId
    }
  }),
}
