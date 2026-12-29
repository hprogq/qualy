import { Clock, Effect } from 'effect'
import { adviceChanged, type MaterialFollower } from '@qualy/plugin-assessment/plugin'
import { answerOf } from '@qualy/plugin-agreements/server'
import { enqueue } from '@qualy/plugin-tasks/server'
import { CHECK } from '../ability.ts'
import { policyOf, setAside } from './db.ts'
import { LOOK } from './looking.ts'

/**
 * Material came: whatever was found of what was there before is of something
 * else now, and there is a look to be made at what is there.
 *
 * In the transaction of whoever filed it, with a few short statements and no
 * more. Whether the person's agreement still covers what would be done is
 * asked when it is done; one who never agreed leaves nothing behind at all.
 */
export const followed: MaterialFollower = Effect.fnUntraced(function* (arrival) {
  const { tenantId, batchId, subjectUserId, instanceId, because } = arrival
  if (because !== 'remarked') {
    const gone = yield* setAside({ tenantId, instanceId }, new Date(yield* Clock.currentTimeMillis))
    if (gone.length > 0) yield* adviceChanged(tenantId, batchId)
  }
  const policy = yield* policyOf(tenantId, batchId)
  if (!policy?.enabled) return
  const last = yield* answerOf(tenantId, CHECK, subjectUserId)
  if (last === null || last.agreed.length === 0) return
  yield* enqueue({ tenantId, kind: LOOK, subject: instanceId })
})
