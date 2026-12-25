import { Effect } from 'effect'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { BadRequest, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import { type BatchDetail, parseRange } from '../../batch/detail.ts'
import { Assessment } from '../index.ts'
import { handlersOf, rawHandler } from './handler.ts'
import { isoOf, parseInstant, toBatchListDto } from './wire.ts'
import { watchBatch } from '../../live/watch.ts'

const toBatchDto = (detail: BatchDetail) => ({
  id: detail.id,
  name: detail.name,
  descriptionMd: detail.descriptionMd,
  materialRange: detail.materialRange,
  timezone: detail.timezone,
  status: detail.status,
  configRevision: detail.configRevision,
  manageable: detail.manageable,
  currentPhaseId: detail.currentPhaseId,
  currentPhaseName: detail.currentPhaseName,
  participantCount: detail.participantCount,
  reviewReasons: detail.reviewReasons,
  response:
    detail.response === null ? null : { ...detail.response, until: isoOf(detail.response.until) },
  createdAt: new Date(detail.createdAt).toISOString(),
})

export const batchHandlers = handlersOf({
  listBatches: Effect.fn('assessment.listBatches.handler')(function* ({ query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const limit = pageSize(query.limit, DEFAULT_PAGE_SIZE)
    const found = yield* assessment.pageBatches(
      principal.tenantId,
      {
        ...(query.status !== undefined ? { status: query.status } : {}),
        ...(query.q !== undefined ? { q: query.q } : {}),
        page: pageNumber(query.page),
        limit,
      },
      principal,
    )
    return {
      ...found,
      capabilities: { create: yield* assessment.canCreateBatch(principal) },
      items: found.items.map(toBatchListDto),
    }
  }),

  createBatch: Effect.fn('assessment.createBatch.handler')(function* ({ payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    if (payload.materialRange.start >= payload.materialRange.end) {
      return yield* new BadRequest({ message: 'the material range must be non-empty' })
    }
    const detail = yield* assessment.createBatch(
      principal.tenantId,
      {
        name: payload.name,
        ...(payload.descriptionMd !== undefined ? { descriptionMd: payload.descriptionMd } : {}),
        materialRange: payload.materialRange,
        ...(payload.timezone !== undefined ? { timezone: payload.timezone } : {}),
        import: payload.import,
      },
      principal,
    )
    const capabilities = yield* assessment.capabilitiesFor(
      principal.tenantId,
      detail.id,
      detail.manageable,
      principal,
    )
    return { batch: { ...toBatchDto(detail), capabilities } }
  }),

  getBatch: Effect.fn('assessment.getBatch.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const detail = yield* assessment.getBatch(principal.tenantId, params.batchId, principal)
    return { batch: { ...toBatchDto(detail), capabilities: detail.capabilities } }
  }),

  updateBatch: Effect.fn('assessment.updateBatch.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    if (
      payload.materialRange !== undefined &&
      payload.materialRange.start >= payload.materialRange.end
    ) {
      return yield* new BadRequest({ message: 'the material range must be non-empty' })
    }
    const detail = yield* assessment.updateBatch(
      principal.tenantId,
      params.batchId,
      payload,
      principal,
    )
    const capabilities = yield* assessment.capabilitiesFor(
      principal.tenantId,
      detail.id,
      detail.manageable,
      principal,
    )
    return { batch: { ...toBatchDto(detail), capabilities } }
  }),

  setBatchStatus: Effect.fn('assessment.setBatchStatus.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const detail = yield* assessment.setBatchStatus(
      principal.tenantId,
      params.batchId,
      payload.status === 'archived'
        ? {
            status: 'archived',
            ...(payload.reason !== undefined ? { reason: payload.reason } : {}),
          }
        : {
            status: 'active',
            reason: payload.reason,
            phase: payload.phase,
            plannedEntryAt:
              payload.plannedEntryAt === null ? null : yield* parseInstant(payload.plannedEntryAt),
          },
      principal,
    )
    const capabilities = yield* assessment.capabilitiesFor(
      principal.tenantId,
      detail.id,
      detail.manageable,
      principal,
    )
    return { batch: { ...toBatchDto(detail), capabilities } }
  }),

  deleteBatch: Effect.fn('assessment.deleteBatch.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    yield* assessment.deleteBatch(principal.tenantId, params.batchId, principal)
    return { deleted: true }
  }),

  listUserBatches: Effect.fn('assessment.listUserBatches.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const limit = pageSize(query.limit, DEFAULT_PAGE_SIZE)
    const found = yield* assessment.listUserBatches(
      principal.tenantId,
      params.userId,
      {
        page: pageNumber(query.page),
        limit,
      },
      principal,
    )
    return {
      ...found,
      items: found.items.map((row) => ({
        batch: {
          id: row.batchId,
          name: row.name,
          status: row.status as 'draft' | 'active' | 'archived',
          materialRange: parseRange(row.materialRange),
          timezone: row.timezone,
          currentPhaseId: row.currentPhaseId,
          currentPhaseName: row.currentPhaseName,
          manageable: row.manageable === true,
        },
        membership: {
          status: row.membershipStatus as 'active' | 'excluded',
          includedAt: new Date(row.includedAt).toISOString(),
          excludedAt: row.excludedAt == null ? null : new Date(row.excludedAt).toISOString(),
          anchorNodeName: row.anchorNodeName ?? null,
        },
      })),
    }
  }),

  listMyBatches: Effect.fn('assessment.listMyBatches.handler')(function* ({ query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const limit = pageSize(query.limit, DEFAULT_PAGE_SIZE)
    const found = yield* assessment.listUserBatches(
      principal.tenantId,
      principal.userId,
      {
        page: pageNumber(query.page),
        limit,
      },
      principal,
    )
    return {
      ...found,
      items: found.items.map((row) => ({
        batch: {
          id: row.batchId,
          name: row.name,
          status: row.status as 'draft' | 'active' | 'archived',
          materialRange: parseRange(row.materialRange),
          timezone: row.timezone,
          currentPhaseId: row.currentPhaseId,
          currentPhaseName: row.currentPhaseName,
          manageable: row.manageable === true,
        },
        membership: {
          status: row.membershipStatus as 'active' | 'excluded',
          includedAt: new Date(row.includedAt).toISOString(),
          excludedAt: row.excludedAt == null ? null : new Date(row.excludedAt).toISOString(),
          anchorNodeName: row.anchorNodeName ?? null,
        },
      })),
    }
  }),

  listScopeOptions: Effect.fn('assessment.listScopeOptions.handler')(function* () {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.scopeOptions(principal.tenantId, principal)
  }),

  listUserTypeOptions: Effect.fn('assessment.listUserTypeOptions.handler')(function* () {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return { userTypes: yield* assessment.userTypeOptions(principal.tenantId, principal) }
  }),
})

export const watchBatchHandler = rawHandler(
  'watchBatch',
  Effect.fnUntraced(function* ({ params }) {
    const assessment = yield* Assessment
    return yield* watchBatch({
      batchId: params.batchId,
      standing: (principal) =>
        assessment.assertVisible(principal.tenantId, params.batchId, principal).pipe(
          Effect.andThen(
            assessment.capabilitiesFor(principal.tenantId, params.batchId, undefined, principal),
          ),
          Effect.catchTag('ACCESS_DENIED', () => Effect.succeed(undefined)),
        ),
    })
  }),
)
