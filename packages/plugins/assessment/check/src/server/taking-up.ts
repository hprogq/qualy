import { Effect } from 'effect'
import { answersOf } from '@qualy/plugin-agreements/server'
import { adviceChanged, AssessmentClaims } from '@qualy/plugin-assessment/plugin'
import { enqueue, type Priority } from '@qualy/plugin-tasks/server'
import { CHECK } from '../ability.ts'
import { enabledIn } from './db.ts'
import { LOOK } from './looking.ts'

const AT_ONCE = 200

/**
 * Claims that wait for a reviewer, taken up: a round was turned on after some
 * were handed in, somebody agreed after they had filed, or what claims are
 * judged by was changed.
 *
 * What there is to ask of each is found out when it is its turn. One whose
 * person never agreed is left alone, and nothing of it is left behind.
 */
export const takeUp = Effect.fn('Check.takeUp')(function* (
  {
    tenantId,
    ...of
  }: {
    readonly tenantId: string
    readonly batchId?: string
    readonly itemId?: string
    readonly subjectUserId?: string
  },
  priority: Priority,
) {
  const claims = yield* AssessmentClaims
  let after: string | undefined
  while (true) {
    const waiting = yield* claims.open(tenantId, {
      ...of,
      ...(after === undefined ? {} : { after }),
      limit: AT_ONCE,
    })
    const rounds = yield* enabledIn(tenantId, [...new Set(waiting.map(({ batchId }) => batchId))])
    const people = [...new Set(waiting.map(({ subjectUserId }) => subjectUserId))]
    const said = yield* answersOf(tenantId, CHECK, people)
    const theirs = waiting.filter(
      ({ batchId, subjectUserId }) =>
        rounds.includes(batchId) && (said.get(subjectUserId)?.agreed.length ?? 0) > 0,
    )
    yield* enqueue(
      theirs.map(({ instanceId }) => ({ tenantId, kind: LOOK, subject: instanceId, priority })),
    )
    // whoever has one of them open sees that somebody is at it
    for (const batchId of new Set(theirs.map((one) => one.batchId))) {
      yield* adviceChanged(tenantId, batchId)
    }
    if (waiting.length < AT_ONCE) return
    after = waiting.at(-1)!.instanceId
  }
})
