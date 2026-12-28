import { Effect, Layer } from 'effect'
import { ItemNotFound } from '../errors.ts'
import { AssessmentReaders } from '../plugin.ts'
import { Assessment } from './index.ts'

// Who reads what another plugin keeps of a question or a claim, answered by
// the methods that read the question and the claim themselves: what stands
// beside one is there for exactly those the page is there for.

export const make = Effect.fn('AssessmentReaders.make')(function* () {
  const assessment = yield* Assessment
  return AssessmentReaders.of({
    ofQuestion: (tenantId, itemId, as) =>
      assessment.getItem(tenantId, itemId, as).pipe(
        Effect.map(({ id, batchId, manageable }) => ({ batchId, itemId: id, manages: manageable })),
        Effect.catchTag('ACCESS_DENIED', () => Effect.fail(new ItemNotFound())),
      ),
    ofClaim: (tenantId, instanceId, as) => assessment.reviewedQuestion(tenantId, instanceId, as),
  })
})

export const readersLayer = Layer.effect(AssessmentReaders, make())
