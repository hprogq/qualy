import { Effect } from 'effect'
import { HttpServerResponse } from 'effect/http'
import { requestLocale } from '@qualy/api-kit/locale'
import { CurrentUser } from '@qualy/auth-contract/session'
import { listed } from '../../api/shared.ts'
import { Assessment } from '../index.ts'
import { handlersOf } from './handler.ts'

const iso = (at: number) => new Date(at).toISOString()

/** the units an address names are a list only where it names several */
const asking = <Query extends { readonly unitIds?: string | readonly string[] | undefined }>(
  query: Query,
) => ({ ...query, unitIds: listed(query.unitIds) })

export const statisticsHandlers = handlersOf({
  getStatistics: Effect.fn('assessment.getStatistics.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const { copies, ...frame } = yield* assessment.getStatistics(
      principal.tenantId,
      params.batchId,
      query,
      principal,
    )
    return {
      ...frame,
      copies: copies.map(({ id, name, moment }) => ({ id, name, asOf: iso(moment.at) })),
    }
  }),

  getScoreSpread: Effect.fn('assessment.getScoreSpread.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const { at, spread, ...told } = yield* assessment.getScoreSpread(
      principal.tenantId,
      params.batchId,
      asking(query),
      principal,
    )
    return { ...told, ...spread, asOf: iso(at) }
  }),

  getGroupStatistics: Effect.fn('assessment.getGroupStatistics.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const { places, groups } = yield* assessment.getGroupStatistics(
      principal.tenantId,
      params.batchId,
      asking(query),
      principal,
    )
    return { places, groups: groups.map(({ depth, ...group }) => ({ ...group, depth: depth! })) }
  }),

  listUnitStatistics: Effect.fn('assessment.listUnitStatistics.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.listUnitStatistics(
      principal.tenantId,
      params.batchId,
      asking(query),
      principal,
    )
  }),

  listPeopleNearLine: Effect.fn('assessment.listPeopleNearLine.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.listPeopleNearLine(
      principal.tenantId,
      params.batchId,
      asking(query),
      principal,
    )
  }),

  getItemStatistics: Effect.fn('assessment.getItemStatistics.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const { at, ...told } = yield* assessment.getItemStatistics(
      principal.tenantId,
      params.batchId,
      asking(query),
      principal,
    )
    return { ...told, asOf: iso(at) }
  }),

  getReviewStatistics: Effect.fn('assessment.getReviewStatistics.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const { at, reviewEnd, ...told } = yield* assessment.getReviewStatistics(
      principal.tenantId,
      params.batchId,
      asking(query),
      principal,
    )
    return { ...told, asOf: iso(at), reviewEndsAt: reviewEnd.over ? null : reviewEnd.at }
  }),

  getReviewerStatistics: Effect.fn('assessment.getReviewerStatistics.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.getReviewerStatistics(
      principal.tenantId,
      params.batchId,
      asking(query),
      principal,
    )
  }),

  exportStatistics: Effect.fn('assessment.exportStatistics.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const bytes = yield* assessment.exportStatistics(
      principal.tenantId,
      params.batchId,
      payload,
      yield* requestLocale,
      principal,
    )
    return HttpServerResponse.uint8Array(bytes, {
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      headers: { 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' },
    })
  }),
})
