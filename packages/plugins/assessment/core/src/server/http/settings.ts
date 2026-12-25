import { Effect } from 'effect'
import { pageSize } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import { Assessment } from '../index.ts'
import { handlersOf } from './handler.ts'

const iso = (at: number) => new Date(at).toISOString()
const isoOrNull = (at: number | null) => (at === null ? null : iso(at))

const CHANGES_A_PAGE = 30

export const settingsHandlers = handlersOf({
  getBatchSettings: Effect.fn('assessment.getBatchSettings.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const settings = yield* assessment.getBatchSettings(
      principal.tenantId,
      params.batchId,
      principal,
    )
    const { lastStage } = settings.ending
    return {
      ...settings,
      created: { at: iso(settings.created.at), by: settings.created.by },
      scheduledAt: isoOrNull(settings.scheduledAt),
      startsAt: isoOrNull(settings.startsAt),
      endedAt: isoOrNull(settings.endedAt),
      ending: {
        ...settings.ending,
        lastStage: lastStage === null ? null : { ...lastStage, at: isoOrNull(lastStage.at) },
      },
    }
  }),

  listBatchChanges: Effect.fn('assessment.listBatchChanges.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const page = yield* assessment.listBatchChanges(
      principal.tenantId,
      params.batchId,
      {
        ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
        limit: pageSize(query.limit, CHANGES_A_PAGE),
      },
      principal,
    )
    return {
      items: page.items.map((change) => ({ ...change, at: iso(change.at) })),
      nextCursor: page.nextCursor,
    }
  }),

  addReviewReason: Effect.fn('assessment.addReviewReason.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return {
      reasons: yield* assessment.addReviewReason(
        principal.tenantId,
        params.batchId,
        payload,
        principal,
      ),
    }
  }),

  changeReviewReason: Effect.fn('assessment.changeReviewReason.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return {
      reasons: yield* assessment.changeReviewReason(
        principal.tenantId,
        params.batchId,
        params.reasonId,
        payload,
        principal,
      ),
    }
  }),

  removeReviewReason: Effect.fn('assessment.removeReviewReason.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return {
      reasons: yield* assessment.removeReviewReason(
        principal.tenantId,
        params.batchId,
        params.reasonId,
        principal,
      ),
    }
  }),
})
