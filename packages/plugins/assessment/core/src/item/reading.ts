import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { BatchNotFound, ItemNotFound } from '../errors.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { recognitionFormFields } from '../scoring/recognition.ts'
import { itemOf, itemsOf, revisionOf, revisionPageOf, revisionsOf } from './db.ts'
import { scoreGroupsVersionOf } from './group-db.ts'
import type { ItemDeps } from './deps.ts'
import { handledBy } from './handled.ts'
import {
  groupsView,
  type ItemRevisionRecord,
  type ItemView,
  type ScoreGroupView,
  toRevisionView,
  toView,
} from './views.ts'

// Questions and their sections, read.

/** what the item methods borrow from the service that owns authorization */
/**
 * What a registrar's screen needs to collect a determination: the frozen
 * contract's fields, and how each default is derived from the material -
 * the payload address it reads and the one named conversion it may apply.
 * Never the calculator, the constants or anything else of the execution
 * plan: the screen pre-fills a form, it does not score.
 */
export interface RecognitionContractView {
  readonly itemRevisionId: string
  readonly fields: readonly { readonly id: string; readonly schema: unknown }[]
  readonly defaults: readonly {
    readonly recognitionId: string
    readonly payloadKey: string
    readonly assignment:
      | { readonly kind: 'direct' }
      | { readonly kind: 'convert'; readonly converter: 'integer-to-decimal@1' }
  }[]
}

export interface ItemReading {
  readonly listItems: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<
    { items: readonly ItemView[]; capabilities: { canManage: boolean } },
    BatchNotFound | AccessDenied
  >
  readonly getItem: (
    tenantId: string,
    itemId: string,
    as: Principal,
  ) => Effect.Effect<ItemView & { manageable: boolean }, ItemNotFound | AccessDenied>
  readonly getRecognitionContract: (
    tenantId: string,
    itemId: string,
    as: Principal,
  ) => Effect.Effect<RecognitionContractView | null, ItemNotFound | AccessDenied>
  /** what the question has been, newest first, for whoever composes the round */
  readonly listItemRevisions: (
    tenantId: string,
    itemId: string,
    page: { readonly before?: number | undefined; readonly limit: number },
    as: Principal,
  ) => Effect.Effect<readonly ItemRevisionRecord[], ItemNotFound | AccessDenied>
  readonly listScoreGroups: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<
    {
      groups: readonly ScoreGroupView[]
      version: number
      capabilities: { canManage: boolean }
    },
    BatchNotFound | AccessDenied
  >
}

export const makeItemReading = (deps: ItemDeps): ItemReading => {
  const { withDb } = deps

  /** whether this person could administer the batch, as a plain answer */
  const canManage = (as: Principal, tenantId: string, batchId: string) =>
    deps.requireRosterReach(as, tenantId, batchId).pipe(
      Effect.as(true),
      Effect.catchTag('ACCESS_DENIED', () => Effect.succeed(false)),
    )

  const listItems: ItemReading['listItems'] = Effect.fn('Assessment.listItems')(
    function* (tenantId, batchId, as) {
      yield* deps.requireBatchVisible(tenantId, batchId, as)
      return yield* withDb(
        Effect.gen(function* () {
          const manage = yield* canManage(as, tenantId, batchId)
          // a draft question is not yet asked of anybody: whoever composes
          // the paper sees it, nobody else learns it exists
          const rows = (yield* itemsOf(tenantId, batchId)).filter(
            (row) => manage || row.status !== 'draft',
          )
          const revisions = yield* revisionsOf(
            tenantId,
            rows.map((row) => row.id),
          )
          return {
            items: rows.map((row) => toView(row, revisions.get(row.id) ?? null)),
            capabilities: { canManage: manage },
          }
        }).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
      )
    },
  )

  const getItem: ItemReading['getItem'] = Effect.fn('Assessment.getItem')(
    function* (tenantId, itemId, as) {
      const found = yield* withDb(
        itemOf(tenantId, itemId).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
      )
      if (found === null) return yield* new ItemNotFound()
      yield* deps.requireBatchVisible(tenantId, found.batchId, as)
      return yield* withDb(
        Effect.gen(function* () {
          const manage = yield* canManage(as, tenantId, found.batchId)
          // the rule the list applies, applied to the one: a draft question is
          // not yet asked of anybody, so to a reader who does not compose the
          // paper it does not exist - naming its id must not be a way in
          if (found.status === 'draft' && !manage) return yield* new ItemNotFound()
          const revision =
            found.currentRevisionId === null
              ? null
              : yield* revisionOf(tenantId, found.currentRevisionId)
          return { ...toView(found, revision), manageable: manage }
        }).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
      )
    },
  )

  const getRecognitionContract: ItemReading['getRecognitionContract'] = Effect.fn(
    'Assessment.getRecognitionContract',
  )(function* (tenantId, itemId, as) {
    const found = yield* withDb(
      itemOf(tenantId, itemId).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
    )
    if (found === null) return yield* new ItemNotFound()
    yield* deps.requireBatchVisible(tenantId, found.batchId, as)
    // the same standing the record page itself requires: this is the form a
    // registrar fills, and nobody else has business with the pre-fill map
    if (!(yield* deps.hasRecordAuthority(tenantId, found.batchId, as.userId))) {
      return yield* new AccessDenied({ reason: 'cannot record against this batch' })
    }
    if (found.currentRevisionId === null) return null
    return yield* withDb(
      Effect.gen(function* () {
        const revision = yield* revisionOf(tenantId, found.currentRevisionId!)
        if (revision === null) return null
        const plan = yield* Effect.orDie(readScoringPlan(revision))
        const fields = recognitionFormFields(plan)
        if (fields === null) return null
        return {
          itemRevisionId: revision.id,
          fields,
          defaults: Object.entries(plan.defaultBindings).flatMap(([recognitionId, binding]) =>
            binding.assignment.kind === 'incompatible'
              ? []
              : [
                  {
                    recognitionId,
                    payloadKey: binding.payloadKey,
                    assignment: binding.assignment,
                  },
                ],
          ),
        } satisfies RecognitionContractView
      }).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
    )
  })

  const listItemRevisions: ItemReading['listItemRevisions'] = Effect.fn(
    'Assessment.listItemRevisions',
  )(function* (tenantId, itemId, page, as) {
    return yield* withDb(
      Effect.gen(function* () {
        const found = yield* itemOf(tenantId, itemId)
        if (found === null) return yield* new ItemNotFound()
        // earlier wordings are the composer's own working history; whoever
        // files or reviews reads the revision their claim names
        yield* deps.requireRosterReach(as, tenantId, found.batchId)
        const rows = yield* revisionPageOf(tenantId, itemId, page)
        const handled = yield* handledBy(
          tenantId,
          found.batchId,
          rows.map(({ id }) => id),
        )
        return rows.map((row) => ({
          ...toRevisionView(row),
          authorName: row.authorName,
          parts: row.parts,
          handled: handled.get(row.id) ?? null,
        }))
      }).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
    )
  })

  const listScoreGroups: ItemReading['listScoreGroups'] = Effect.fn('Assessment.listScoreGroups')(
    function* (tenantId, batchId, as) {
      yield* deps.requireBatchVisible(tenantId, batchId, as)
      return yield* withDb(
        Effect.gen(function* () {
          const version = yield* scoreGroupsVersionOf(tenantId, batchId)
          if (version === null) return yield* new BatchNotFound()
          return {
            groups: yield* groupsView(tenantId, batchId),
            version,
            capabilities: { canManage: yield* canManage(as, tenantId, batchId) },
          }
        }).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error))),
      )
    },
  )

  return {
    listItems,

    getItem,

    getRecognitionContract,

    listItemRevisions,

    listScoreGroups,
  }
}
