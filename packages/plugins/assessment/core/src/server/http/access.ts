import { Effect } from 'effect'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { pageNumber, pageSize } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import { Assessment } from '../index.ts'
import { handlersOf } from './handler.ts'
import { parseInstant } from './wire.ts'

export const accessHandlers = handlersOf({
  listAccess: Effect.fn('assessment.listAccess.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.listAccess(
      principal.tenantId,
      params.batchId,
      {
        page: pageNumber(query.page),
        limit: pageSize(query.limit, DEFAULT_PAGE_SIZE),
        ...(query.q !== undefined ? { q: query.q } : {}),
        ...(query.roleId !== undefined ? { roleId: query.roleId } : {}),
        ...(query.permission !== undefined ? { permission: query.permission } : {}),
        ...(query.standing !== undefined ? { standing: query.standing } : {}),
      },
      principal,
    )
  }),

  previewAccessSync: Effect.fn('assessment.previewAccessSync.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.previewAccessSync(principal.tenantId, params.batchId, query, principal)
  }),

  applyAccessSync: Effect.fn('assessment.applyAccessSync.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.applyAccessSync(principal.tenantId, params.batchId, payload, principal)
  }),

  setAccessDeny: Effect.fn('assessment.setAccessDeny.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.setAccessDeny(
      principal.tenantId,
      params.batchId,
      {
        userId: params.userId,
        permission: params.permission,
        denied: payload.denied,
        ...(payload.reason !== undefined ? { reason: payload.reason } : {}),
      },
      principal,
    )
  }),

  staffOptions: Effect.fn('assessment.staffOptions.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.staffOptions(principal.tenantId, params.batchId, query, principal)
  }),

  addStaff: Effect.fn('assessment.addStaff.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.addStaff(
      principal.tenantId,
      params.batchId,
      {
        userIds: payload.userIds,
        orgNodeIds: payload.orgNodeIds,
        roleId: payload.roleId,
        ...(payload.validUntil !== undefined
          ? { validUntil: yield* parseInstant(payload.validUntil) }
          : {}),
      },
      principal,
    )
  }),

  removeStaff: Effect.fn('assessment.removeStaff.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.removeStaff(
      principal.tenantId,
      params.batchId,
      params.sourceId,
      principal,
    )
  }),
})
