import { Effect } from 'effect'
import { requestLocale } from '@qualy/api-kit/locale'
import { BadRequest, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import { presentAttachmentMetadata } from '@qualy/plugin-storage/server'
import { listed } from '../../api/shared.ts'
import { Assessment } from '../index.ts'
import { handlersOf } from './handler.ts'
import { columnWire, isoOf, parseInstant, reviewWithFiles } from './wire.ts'

export const reviewHandlers = handlersOf({
  getReviewDesk: Effect.fn('assessment.getReviewDesk.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.getReviewDesk(principal.tenantId, params.batchId, principal)
  }),

  listReviewQueue: Effect.fn('assessment.listReviewQueue.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const page = yield* assessment.listReviewQueue(
      principal.tenantId,
      params.batchId,
      {
        ...query,
        exclude: typeof query.exclude === 'string' ? [query.exclude] : query.exclude,
      },
      principal,
    )
    return {
      ...page,
      items: page.items.map((item) => ({
        ...item,
        submittedAt: new Date(item.submittedAt).toISOString(),
        waitingSince: isoOf(item.waitingSince),
      })),
      fields: page.fields.map(columnWire),
    }
  }),

  listAwaitingSupplements: Effect.fn('assessment.listAwaitingSupplements.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const page = yield* assessment.listAwaitingSupplements(
      principal.tenantId,
      params.batchId,
      query,
      principal,
    )
    return {
      ...page,
      items: page.items.map((item) => ({
        ...item,
        requestedAt: new Date(item.requestedAt).toISOString(),
        dueAt: isoOf(item.dueAt),
      })),
    }
  }),

  listReviewActs: Effect.fn('assessment.listReviewActs.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const { since, ...asked } = query
    const page = yield* assessment.listReviewActs(
      principal.tenantId,
      params.batchId,
      { ...asked, ...(since === undefined ? {} : { since: yield* parseInstant(since) }) },
      principal,
    )
    return {
      ...page,
      items: page.items.map((item) => ({
        ...item,
        ask: item.ask === null ? null : { ...item.ask, dueAt: isoOf(item.ask.dueAt) },
      })),
      days: page.days.map(({ day, counts }) => ({
        day,
        counts: { pass: 0, refuse: 0, ask: 0, raise: 0, ...counts },
      })),
    }
  }),

  getReviewInstance: Effect.fn('assessment.getReviewInstance.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const review = yield* assessment.getReviewInstance(
      principal.tenantId,
      params.instanceId,
      principal,
    )
    return {
      review: yield* reviewWithFiles(review, principal),
    }
  }),

  getReviewBasis: Effect.fn('assessment.getReviewBasis.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const texts = yield* assessment.reviewBasis(principal.tenantId, params.instanceId, principal)
    return { texts: texts.map(({ version: _, ...text }) => text) }
  }),

  getReviewAdvice: Effect.fn('assessment.getReviewAdvice.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return {
      advice: yield* assessment.reviewAdvice(
        principal.tenantId,
        params.instanceId,
        yield* requestLocale,
        principal,
      ),
    }
  }),

  wantReviewAdvice: Effect.fn('assessment.wantReviewAdvice.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    yield* assessment.wantAdvice(principal.tenantId, params.instanceId, principal)
  }),

  listOtherClaims: Effect.fn('assessment.listOtherClaims.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const page = yield* assessment.listOtherClaims(
      principal.tenantId,
      params.instanceId,
      query,
      principal,
    )
    return {
      ...page,
      items: page.items.map((claim) => ({
        ...claim,
        submittedAt: new Date(claim.submittedAt).toISOString(),
      })),
    }
  }),

  getOtherClaim: Effect.fn('assessment.getOtherClaim.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const claim = yield* assessment.getOtherClaim(
      principal.tenantId,
      params.instanceId,
      params.entryId,
      principal,
    )
    const known = new Map(
      (yield* presentAttachmentMetadata(
        principal.tenantId,
        claim.files.map(({ attachmentId }) => attachmentId),
      )).map((file) => [file.id, file]),
    )
    return {
      claim: {
        ...claim,
        submittedAt: new Date(claim.submittedAt).toISOString(),
        files: claim.files.flatMap(({ attachmentId, ...how }) => {
          const file = known.get(attachmentId)
          return file === undefined ? [] : [{ ...file, ...how }]
        }),
      },
    }
  }),

  previewDetermination: Effect.fn('assessment.previewDetermination.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.previewDetermination(
      principal.tenantId,
      params.instanceId,
      payload.values,
      principal,
    )
  }),

  getReviewRule: Effect.fn('assessment.getReviewRule.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.reviewRule(principal.tenantId, params.instanceId, principal)
  }),

  getReviewCalculator: Effect.fn('assessment.getReviewCalculator.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.reviewCalculator(principal.tenantId, params.instanceId, principal)
  }),

  decideReview: Effect.fn('assessment.decideReview.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const review = yield* assessment.decideReview(
      principal.tenantId,
      params.instanceId,
      {
        decision: payload.decision,
        expectedStage: payload.expectedStage,
        ...(payload.reasonId !== undefined ? { reasonId: payload.reasonId } : {}),
        ...(payload.comment !== undefined ? { comment: payload.comment } : {}),
        ...(payload.suggestedPayload !== undefined
          ? { suggestedPayload: payload.suggestedPayload }
          : {}),
        ...(payload.recognition !== undefined
          ? {
              recognition: {
                values: payload.recognition.values,
                ...(payload.recognition.reason !== undefined
                  ? { reason: payload.recognition.reason }
                  : {}),
              },
            }
          : {}),
      },
      principal,
    )
    return {
      review: yield* reviewWithFiles(review, principal),
    }
  }),

  reviewAlerts: Effect.fn('assessment.reviewAlerts.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.reviewAlerts(
      principal.tenantId,
      params.batchId,
      principal,
      pageNumber(query.groupPage),
    )
  }),

  getReviewTracking: Effect.fn('assessment.getReviewTracking.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.getReviewTracking(principal.tenantId, params.entryId, principal)
  }),

  previewReviewRoutes: Effect.fn('assessment.previewReviewRoutes.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.previewReviewRoutes(
      principal.tenantId,
      params.batchId,
      payload,
      principal,
    )
  }),

  reviewCoverage: Effect.fn('assessment.reviewCoverage.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.reviewCoverage(
      principal.tenantId,
      params.batchId,
      { nodeTypeId: query.nodeTypeId, roleIds: listed(query.roleIds) },
      principal,
    )
  }),

  listUnreachableParticipants: Effect.fn('assessment.listUnreachableParticipants.handler')(
    function* ({ params, query }) {
      const assessment = yield* Assessment
      const principal = yield* CurrentUser
      const levels = listed(query.nodeTypeIds)
      // one question or one composed route: both at once, or neither, is
      // a request that does not say which people it is about
      if ((query.itemId === undefined) === (query.nodeTypeIds === undefined)) {
        return yield* new BadRequest({ message: 'name one question or one set of unit kinds' })
      }
      const limit = pageSize(query.limit, UNREACHABLE_PAGE_SIZE)
      const found = yield* assessment.listUnreachableParticipants(
        principal.tenantId,
        params.batchId,
        {
          route:
            query.itemId !== undefined
              ? { kind: 'item', itemId: query.itemId, route: query.route ?? 'normal' }
              : { kind: 'levels', nodeTypeIds: levels },
          page: pageNumber(query.page),
          limit,
        },
        principal,
      )
      return { items: found.rows, total: found.total, page: found.page, pageSize: limit }
    },
  ),

  requestSupplement: Effect.fn('assessment.requestSupplement.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const review = yield* assessment.requestSupplement(
      principal.tenantId,
      params.instanceId,
      {
        instructions: payload.instructions,
        requirements: payload.requirements,
        expectedStage: payload.expectedStage,
        within: payload.within ?? null,
      },
      principal,
    )
    return {
      review: yield* reviewWithFiles(review, principal),
    }
  }),

  cancelSupplement: Effect.fn('assessment.cancelSupplement.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const review = yield* assessment.cancelSupplement(
      principal.tenantId,
      params.requestId,
      principal,
    )
    return {
      review: yield* reviewWithFiles(review, principal),
    }
  }),

  answerSupplement: Effect.fn('assessment.answerSupplement.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const review = yield* assessment.answerSupplement(
      principal.tenantId,
      params.requestId,
      { payload: payload.payload },
      principal,
    )
    return {
      review: yield* reviewWithFiles(review, principal),
    }
  }),
})

// Watching over the reviewing of a round: who can judge what, and what nobody
// can.

/** a list read in a dialog beside the notice that counts it */
const UNREACHABLE_PAGE_SIZE = 10
