import { Effect } from 'effect'
import { sql } from 'kysely'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { type BadRequest, cursorUnusable, pageSize } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { oneBatch } from '../batch/db.ts'
import { db } from '../db/sql.ts'
import { BatchNotFound } from '../errors.ts'
import { claimCounts } from '../round-claims/claims-db.ts'
import { changeNotes, groupNamesEver } from './changes-db.ts'
import { type PaperChange, paperChange } from './changes.ts'
import type { ItemDeps } from './deps.ts'
import { QuestionNews, type QuestionNewsOf } from './news.ts'

// How the questions of a round stand beside what they say: how much was filed
// under each, who set it up last and what it goes by an older version of; and
// what was changed about any of them and their groups, when and by whom.

export interface QuestionStanding {
  readonly itemId: string
  /** the claims there are to it, as the page of claims counts them */
  readonly claims: number
  /** what withdrawing it would end: whatever is not concluded, drafts among it */
  readonly unfinished: number
  /** and what it would leave out of everybody's points */
  readonly passed: number
  /** who saved the version in force */
  readonly savedBy: string | null
  /** when it was withdrawn and by whom; null for one in use, or never in use */
  readonly stopped: { readonly at: string; readonly by: string | null } | null
  readonly news: readonly QuestionNewsOf[]
}

type Refused = BatchNotFound | AccessDenied

export interface PaperMethods {
  readonly questionsStanding: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<readonly QuestionStanding[], Refused, QuestionNews>
  readonly listPaperChanges: (
    tenantId: string,
    batchId: string,
    asked: {
      readonly kind?: 'item' | 'group' | undefined
      readonly search?: string | undefined
      readonly cursor?: string | undefined
      readonly limit?: string | undefined
    },
    as: Principal,
  ) => Effect.Effect<
    { readonly items: readonly PaperChange[]; readonly nextCursor: string | null },
    Refused | BadRequest
  >
}

/** what is not concluded of the claims to each question, what passed, and who saved it last */
const standingRows = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      sql<{
        item_id: string
        unfinished: number
        passed: number
        saved_by: string | null
        stopped_at: string | null
        stopped_by: string | null
      }>`
        select i.id item_id, u.display_name saved_by,
          i.voided_at stopped_at, s.display_name stopped_by,
          coalesce(e.unfinished, 0)::int unfinished, coalesce(e.passed, 0)::int passed
        from assessment_items i
        left join assessment_item_revisions r
          on r.tenant_id = i.tenant_id and r.id = i.current_revision_id
        left join users u on u.tenant_id = r.tenant_id and u.id = r.created_by
        left join users s on s.tenant_id = i.tenant_id and s.id = i.voided_by
        left join lateral (
          select count(*) filter (where e.status in ('draft', 'in_review', 'needs_revision'))
              unfinished,
            count(*) filter (where e.status = 'approved') passed
          from entries e where e.tenant_id = i.tenant_id and e.item_id = i.id) e on true
        where i.tenant_id = ${tenantId} and i.batch_id = ${batchId}`.execute(k),
    )
    .pipe(Effect.map(({ rows }) => rows))

export const makePaperMethods = (deps: ItemDeps): PaperMethods => {
  const { withDb } = deps

  /** the round is there, and whoever asks runs it */
  const requireRound = Effect.fnUntraced(function* (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) {
    const batch = yield* withDb(oneBatch(tenantId, batchId)).pipe(Effect.orDie)
    if (batch === null) return yield* new BatchNotFound()
    yield* deps.requireRosterReach(as, tenantId, batchId)
  })

  return {
    questionsStanding: Effect.fn('Assessment.questionsStanding')(function* (tenantId, batchId, as) {
      yield* requireRound(tenantId, batchId, as)
      const news = yield* (yield* QuestionNews).of(tenantId, batchId, as)
      const { rows, claims } = yield* withDb(
        transaction(
          Effect.all({
            rows: standingRows(tenantId, batchId),
            claims: claimCounts({
              tenantId,
              batchId,
              reach: undefined,
              itemId: null,
              people: [],
              search: '',
            }),
          }),
          { isolation: 'repeatable read', readOnly: true },
        ),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
      const filed = new Map(claims.map(({ itemId, all }) => [itemId, all]))
      return rows.map((row) => ({
        itemId: row.item_id,
        claims: filed.get(row.item_id) ?? 0,
        unfinished: row.unfinished,
        passed: row.passed,
        savedBy: row.saved_by,
        stopped: row.stopped_at === null ? null : { at: row.stopped_at, by: row.stopped_by },
        news: news.get(row.item_id) ?? [],
      }))
    }),

    listPaperChanges: Effect.fn('Assessment.listPaperChanges')(function* (
      tenantId,
      batchId,
      { kind, search = '', cursor, limit: asked },
      as,
    ) {
      yield* requireRound(tenantId, batchId, as)
      const limit = pageSize(asked, DEFAULT_PAGE_SIZE)
      const fingerprint = `assessment.paper-changes:${batchId}:${kind ?? ''}:${search.trim()}`
      const key = readQueryCursor(cursor, fingerprint, ['text'])
      if (key === null || (key !== undefined && !/^\d{1,18}$/.test(key[0]!))) {
        return yield* cursorUnusable()
      }
      const { notes, names } = yield* withDb(
        Effect.all({
          notes: changeNotes(tenantId, batchId, {
            kind,
            search: search.trim(),
            before: key?.[0],
            limit: limit + 1,
          }),
          names: groupNamesEver(tenantId, batchId),
        }),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
      const shown = notes.slice(0, limit)
      return {
        items: shown.map((note) => paperChange(note, names)),
        nextCursor:
          notes.length > limit ? encodeQueryCursor(fingerprint, [shown.at(-1)!.id]) : null,
      }
    }),
  }
}
