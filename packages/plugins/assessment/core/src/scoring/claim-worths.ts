import { Effect } from 'effect'
import type { QueryFailed } from '@qualy/plugin-database/server'
import { db, uuids } from '../db/sql.ts'
import { ScoringRuntimeCatalog } from '../plugin.ts'
import { type Evaluation, evaluateInto, keyOf, type ScoredItem } from './accounts.ts'
import { formatAmount } from './builtins.ts'
import { readScoringPlan } from './read-plan.ts'

// What single claims count for on their own, wherever claims are listed: the
// amount their determination comes to by the question as it stands today,
// before any limit of its question or its group takes a part of it.

const determinedOf = (tenantId: string, entryIds: readonly string[]) =>
  db.query((k) =>
    k
      .selectFrom('Entry as e')
      .innerJoin('EntryRecognition as r', (join) =>
        join.onRef('r.tenantId', '=', 'e.tenantId').onRef('r.id', '=', 'e.currentRecognitionId'),
      )
      .innerJoin('AssessmentItem as i', (join) =>
        join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
      )
      .select([
        'e.id as entryId',
        'e.batchId',
        'e.itemId',
        'i.currentRevisionId as revisionId',
        'r.values',
      ])
      .where('e.tenantId', '=', tenantId)
      .where((eb) => eb('e.id', '=', eb.fn.any(uuids(entryIds))))
      .where('e.status', '=', 'approved')
      .where('i.status', '=', 'active')
      .execute(),
  )

const plansOf = (tenantId: string, revisionIds: readonly string[]) =>
  db.query((k) =>
    k
      .selectFrom('AssessmentItemRevision as ir')
      .innerJoin('AssessmentItem as i', (join) =>
        join.onRef('i.tenantId', '=', 'ir.tenantId').onRef('i.id', '=', 'ir.itemId'),
      )
      .select(['ir.id', 'ir.scoringPlan', 'i.id as itemId', 'i.title', 'i.scoreGroupId'])
      .select(['i.sortOrder', 'i.status'])
      .where('ir.tenantId', '=', tenantId)
      .where((eb) => eb('ir.id', '=', eb.fn.any(uuids(revisionIds))))
      .execute(),
  )

/** the questions these versions stand for, by their ids, with the rule each scores by */
export const scoredItemsOf = (tenantId: string, revisionIds: readonly string[]) =>
  Effect.gen(function* () {
    const items = new Map<string, ScoredItem>()
    if (revisionIds.length === 0) return items
    for (const row of yield* plansOf(tenantId, revisionIds)) {
      const plan = yield* readScoringPlan(row).pipe(Effect.option)
      if (plan._tag !== 'Some') continue
      items.set(row.itemId, {
        id: row.itemId,
        title: row.title,
        scoreGroupId: row.scoreGroupId,
        sortOrder: row.sortOrder,
        status: row.status,
        createdAt: 0,
        plan: plan.value,
        derived: false,
      })
    }
    return items
  })

/**
 * What each of these claims counts for, by the claim. One that counts for
 * nothing - not approved, or on a question no longer in use - is left out,
 * and so is one whose rule cannot be reached at the moment: a list says it
 * is approved and leaves the figure, rather than waiting or failing over it.
 */
export const claimWorthsOf = Effect.fnUntraced(
  function* (tenantId: string, entryIds: readonly string[]) {
    const worths = new Map<string, string>()
    if (entryIds.length === 0) return worths
    const runtime = yield* ScoringRuntimeCatalog
    const claims = yield* determinedOf(tenantId, entryIds)
    const items = yield* scoredItemsOf(tenantId, [
      ...new Set(claims.flatMap(({ revisionId }) => (revisionId === null ? [] : [revisionId]))),
    ])
    const byBatch = new Map<string, Map<string, Evaluation>>()
    const keys = new Map<string, string>()
    for (const claim of claims) {
      const item = items.get(claim.itemId)
      if (item === undefined) continue
      const recognition = claim.values ?? {}
      const key = keyOf(claim.itemId, recognition)
      keys.set(claim.entryId, key)
      const asked = byBatch.get(claim.batchId) ?? new Map<string, Evaluation>()
      asked.set(key, { item, recognition })
      byBatch.set(claim.batchId, asked)
    }
    const amounts = new Map<string, bigint | 'unavailable'>()
    yield* Effect.forEach(
      byBatch,
      ([batchId, evaluations]) =>
        evaluateInto(amounts, { tenantId, batchId }, runtime, evaluations, () => {}),
      { concurrency: 'unbounded', discard: true },
    )
    for (const [entryId, key] of keys) {
      const amount = amounts.get(key)
      if (typeof amount === 'bigint') worths.set(entryId, formatAmount(amount))
    }
    return worths
  },
  Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error)),
)
