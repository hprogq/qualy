import { Effect, Layer } from 'effect'
import { AssessmentItemCandidates, ItemTypeCatalog, type ItemFrame } from '../plugin.ts'
import { Assessment } from './index.ts'

// The narrow face for questions and groups somebody else proposes. Every act
// goes through the Assessment service's own methods, so a candidate is
// judged and saved by exactly the code that judges and saves the editor's
// work: there is no second set of rules for a question that did not start in
// the editor.

export const make = Effect.fn('AssessmentItemCandidates.make')(function* () {
  const assessment = yield* Assessment
  const itemTypes = yield* ItemTypeCatalog
  const installed = [...itemTypes.keys()].sort()
  return AssessmentItemCandidates.of({
    rounds: (tenantId, filter, as) =>
      Effect.map(
        assessment.pageBatches(tenantId, filter, as),
        ({ items, total, page, pageSize }) => ({
          items: items.map(({ id, name, status, manageable }) => ({
            id,
            name,
            status: status as ItemFrame['batch']['status'],
            manageable,
          })),
          total,
          page,
          pageSize,
        }),
      ),
    frame: (tenantId, batchId, as) =>
      Effect.gen(function* () {
        const listed = yield* assessment.listScoreGroups(tenantId, batchId, as)
        const items = yield* assessment.listItems(tenantId, batchId, as)
        const { id, name, status } = yield* assessment.getBatch(tenantId, batchId, as)
        const manageable = listed.capabilities.canManage && items.capabilities.canManage
        // who may be asked to review is only told to whoever sets that up;
        // somebody else reads the round without it
        const { roles, orgTypes } = manageable
          ? yield* assessment.itemOptions(tenantId, batchId, as)
          : { roles: [], orgTypes: [] }
        return {
          batch: { id, name, status },
          groups: listed.groups,
          items: items.items,
          itemTypes: installed,
          roles,
          orgTypes,
          manageable,
        }
      }),
    find: (tenantId, itemId, as) => assessment.getItem(tenantId, itemId, as),
    check: (tenantId, batchId, input, as) => assessment.checkItem(tenantId, batchId, input, as),
    describe: (tenantId, batchId, input, as) =>
      assessment.describeItem(tenantId, batchId, input, as),
    create: (tenantId, batchId, input, as) =>
      Effect.map(assessment.createItem(tenantId, batchId, input, as), (item) => ({
        itemId: item.id,
        revisionId: item.currentRevision?.id ?? null,
        item,
      })),
    update: (tenantId, itemId, input, as) => assessment.updateItem(tenantId, itemId, input, as),
    addGroups: (tenantId, batchId, groups, as) =>
      assessment.addScoreGroups(tenantId, batchId, groups, as),
  })
})

export const itemCandidatesLayer = Layer.effect(AssessmentItemCandidates, make())
