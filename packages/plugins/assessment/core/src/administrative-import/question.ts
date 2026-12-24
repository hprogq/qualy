import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { oneBatch } from '../batch/db.ts'
import { EntryActionRefused, ItemNotFound } from '../errors.ts'
import { opensTo } from '../item/channels.ts'
import { itemOf, revisionOf as itemRevisionOf } from '../item/db.ts'
import type { BatchContext } from '../plugin.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { dieQuery } from '../server/context.ts'
import type { AdministrativeImportDeps } from './deps.ts'

export const makeImportQuestion = (deps: AdministrativeImportDeps) => {
  const { withDb } = deps

  /**
   * The one admission every bulk administrative act passes through.
   *
   * Asked once, before a file is read, rather than per row: a live
   * administrative question in a round this caller may record on, with a
   * compiled plan to judge determinations against. Everything downstream is
   * about VALUES, and a value cannot be judged until it is known whose
   * question it answers.
   *
   * The phase gate is in here too, which is what stops a closed round being
   * written to through a spreadsheet after the form has stopped offering it.
   * A phase that admits only some people is not a refusal of the question:
   * which people it admits is asked of each row by name.
   */
  const administrativeQuestion = Effect.fn('Assessment.administrativeQuestion')(function* (
    tenantId: string,
    itemId: string,
    as: Principal,
  ) {
    const item = yield* dieQuery(withDb(itemOf(tenantId, itemId)))
    if (item === null) return yield* new ItemNotFound()
    if (item.status !== 'active') {
      return yield* new EntryActionRefused({ action: 'import', reason: 'item-not-active' })
    }
    const revision =
      item.currentRevisionId === null
        ? null
        : yield* dieQuery(withDb(itemRevisionOf(tenantId, item.currentRevisionId)))
    if (revision === null) {
      return yield* new EntryActionRefused({ action: 'import', reason: 'item-not-configured' })
    }
    if (!opensTo(revision.entryChannels, 'administrative')) {
      return yield* new EntryActionRefused({ action: 'import', reason: 'item-not-administrative' })
    }
    const driver = deps.itemTypes.get(item.itemType)
    if (driver === undefined) {
      return yield* new EntryActionRefused({ action: 'import', reason: 'item-type-not-installed' })
    }
    const batch = yield* dieQuery(withDb(oneBatch(tenantId, item.batchId)))
    if (batch === null) return yield* new ItemNotFound()
    const context: BatchContext = { materialRange: deps.parseRange(batch.materialRange) }
    const decision = yield* deps
      .authorize(as, 'assessment.entry.record', item.batchId, { itemId })
      .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', Effect.die))
    if (!decision.allowed && decision.reason !== 'participant-out-of-scope') {
      return yield* new EntryActionRefused({ action: 'import', reason: decision.reason })
    }
    const plan = yield* Effect.orDie(readScoringPlan(revision))
    return { item, revision, plan, driver, context }
  })

  return {
    administrativeQuestion,
  }
}

export type ImportQuestion = ReturnType<typeof makeImportQuestion>
