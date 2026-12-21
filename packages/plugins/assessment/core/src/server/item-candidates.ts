import { Effect, Layer } from 'effect'
import { AssessmentItemCandidates, ItemTypeCatalog } from '../plugin.ts'
import { Assessment } from './index.ts'

// The narrow face for questions somebody else proposes. Every act goes
// through the Assessment service's own methods, so a candidate is judged and
// saved by exactly the code that judges and saves the editor's work: there
// is no second set of rules for a question that did not start in the editor.

export const make = Effect.fn('AssessmentItemCandidates.make')(function* () {
  const assessment = yield* Assessment
  const itemTypes = yield* ItemTypeCatalog
  const installed = [...itemTypes.keys()].sort()
  return AssessmentItemCandidates.of({
    frame: (tenantId, batchId, as) =>
      Effect.gen(function* () {
        const listed = yield* assessment.listScoreGroups(tenantId, batchId, as)
        const items = yield* assessment.listItems(tenantId, batchId, as)
        return {
          groups: listed.groups,
          items: items.items,
          itemTypes: installed,
          manageable: listed.capabilities.canManage && items.capabilities.canManage,
        }
      }),
    check: (tenantId, batchId, input, as) => assessment.checkItem(tenantId, batchId, input, as),
    create: (tenantId, batchId, input, as) =>
      Effect.map(assessment.createItem(tenantId, batchId, input, as), (item) => ({
        itemId: item.id,
        revisionId: item.currentRevision?.id ?? null,
        item,
      })),
  })
})

export const itemCandidatesLayer = Layer.effect(AssessmentItemCandidates, make())
