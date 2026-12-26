import { Effect } from 'effect'
import { encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { type BadRequest, cursorUnusable, pageSize } from '@qualy/api-kit/schema'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { oneBatch } from '../batch/db.ts'
import { identityPartsOf, type LinePart, lineOf } from '../entry/identity.ts'
import { BatchNotFound } from '../errors.ts'
import type { ScoringRuntimeCatalog } from '../plugin.ts'
import { claimWorthsOf } from '../scoring/claim-worths.ts'
import { dieQuery } from '../server/context.ts'
import { actedItemsOf, type ActRow, actRows, actsByDay, type DayOfActs } from './acts-db.ts'
import type { ReviewAct } from './act-kinds.ts'
import type { ReviewDeps } from './deps.ts'

// What a reviewer has done in a round, for them to look back on.

export interface ReviewActView extends Omit<
  ActRow,
  'key' | 'payload' | 'formConfig' | 'displayConfig' | 'stands'
> {
  /** what the claim is called, as it was judged */
  readonly name: readonly LinePart[]
  /**
   * What a claim passed counts for today, to whoever settled that. Null for a
   * judgment others went on from (§32.125), where it counts for nothing, and
   * where nobody can say now.
   */
  readonly worth: string | null
}

export interface ReviewActPage {
  /** the latest first */
  readonly items: readonly ReviewActView[]
  readonly nextCursor: string | null
  /** what each day the page shows came to, whether or not all of it is on the page */
  readonly days: readonly DayOfActs[]
  /** the questions the reader has acted on, with the first page only */
  readonly itemIds: readonly string[] | null
}

export interface ReviewActQuery {
  readonly act?: ReviewAct | undefined
  readonly itemId?: string | undefined
  readonly since?: number | undefined
  readonly search?: string | undefined
  readonly cursor?: string | undefined
  readonly limit?: string | undefined
}

export interface ActMethods {
  readonly listReviewActs: (
    tenantId: string,
    batchId: string,
    asked: ReviewActQuery,
    as: Principal,
  ) => Effect.Effect<
    ReviewActPage,
    BatchNotFound | AccessDenied | BadRequest,
    ScoringRuntimeCatalog
  >
}

const PAGE = 40

export const makeActMethods = ({ withDb, requireBatchVisible }: ReviewDeps): ActMethods => ({
  listReviewActs: Effect.fn('Assessment.listReviewActs')(function* (tenantId, batchId, asked, as) {
    const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
    if (batch === null) return yield* new BatchNotFound()
    yield* requireBatchVisible(tenantId, batchId, as)
    const { cursor, limit: size, ...filter } = asked
    const about = `review-acts:${batchId}:${as.userId}:${JSON.stringify([
      filter.act,
      filter.itemId,
      filter.since,
      filter.search,
    ])}`
    const after = readQueryCursor(cursor, about, ['timestamp', 'text', 'uuid'])
    if (after === null) return yield* cursorUnusable()
    const limit = pageSize(size, PAGE)
    const input = {
      tenantId,
      batchId,
      userId: as.userId,
      act: filter.act,
      itemId: filter.itemId,
      since: filter.since,
      search: filter.search?.trim() ?? '',
    }
    return yield* dieQuery(
      withDb(
        Effect.gen(function* () {
          // one more than the page holds says whether there is another
          const read = yield* actRows({
            ...input,
            ...(after === undefined ? {} : { after: [after[0]!, after[1]!, after[2]!] }),
            limit: limit + 1,
          })
          const rows = read.slice(0, limit)
          const first = rows[0]
          const last = rows.at(-1)
          // Whoever judged before the end is told how it ended and not what
          // those after them made of it: the figure would say it.
          const told = rows.filter((row) => row.act === 'pass' && row.stands)
          const worths = yield* claimWorthsOf(tenantId, [
            ...new Set(told.map(({ entryId }) => entryId)),
          ])
          return {
            items: rows.map(({ key: _, payload, formConfig, displayConfig, stands, ...row }) => ({
              ...row,
              name: lineOf(identityPartsOf({ payload, formConfig, displayConfig })),
              worth: row.act === 'pass' && stands ? (worths.get(row.entryId) ?? null) : null,
            })),
            nextCursor:
              read.length > limit && last !== undefined ? encodeQueryCursor(about, last.key) : null,
            days:
              first === undefined || last === undefined
                ? []
                : yield* actsByDay({
                    ...input,
                    timezone: batch.timezone,
                    from: Date.parse(last.at),
                    to: Date.parse(first.at),
                  }),
            itemIds: after === undefined ? yield* actedItemsOf(input) : null,
          }
        }),
      ),
    )
  }),
})
