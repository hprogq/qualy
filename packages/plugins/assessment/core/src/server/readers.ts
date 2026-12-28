import { Effect, Layer } from 'effect'
import { ItemNotFound } from '../errors.ts'
import { AssessmentReaders } from '../plugin.ts'
import { Assessment } from './index.ts'

// Who reads what another plugin keeps of a question or a claim, answered by
// the methods that read the question and the claim themselves: what stands
// beside one is there for exactly those the page is there for.

/** as many rounds under way as anybody has to do with at a time */
const ROUNDS_MOST = 20

export const make = Effect.fn('AssessmentReaders.make')(function* () {
  const assessment = yield* Assessment
  return AssessmentReaders.of({
    ofQuestion: (tenantId, itemId, as) =>
      assessment.getItem(tenantId, itemId, as).pipe(
        Effect.map(({ id, batchId, manageable }) => ({ batchId, itemId: id, manages: manageable })),
        Effect.catchTag('ACCESS_DENIED', () => Effect.fail(new ItemNotFound())),
      ),
    ofClaim: (tenantId, instanceId, as) => assessment.reviewedQuestion(tenantId, instanceId, as),
    shown: Effect.fn('AssessmentReaders.shown')(function* (tenantId, as) {
      const rounds = yield* assessment.pageBatches(
        tenantId,
        { status: 'active', page: 1, limit: ROUNDS_MOST },
        as,
      )
      const asked = yield* Effect.forEach(rounds.items, (round) =>
        assessment.listItems(tenantId, round.id, as).pipe(
          Effect.map(({ items }) =>
            items
              .filter(({ status }) => status === 'active')
              .map(({ id, title }) => ({
                batchId: round.id,
                batchName: round.name,
                itemId: id,
                title,
              })),
          ),
          // it went out of their sight in between
          Effect.catch(() => Effect.succeed([])),
        ),
      )
      return asked.flat()
    }),
  })
})

export const readersLayer = Layer.effect(AssessmentReaders, make())
