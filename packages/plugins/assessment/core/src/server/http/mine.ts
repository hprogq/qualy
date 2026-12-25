import { Effect } from 'effect'
import { CurrentUser } from '@qualy/auth-contract/session'
import { presentAttachmentMetadata } from '@qualy/plugin-storage/server'
import { Assessment } from '../index.ts'
import { handlersOf } from './handler.ts'
import { isoOf, parseInstant, toBatchListDto } from './wire.ts'

export const myHandlers = handlersOf({
  listMyCourses: Effect.fn('assessment.listMyCourses.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const courses = yield* assessment.listMyCourses(principal.tenantId, params.batchId, principal)
    return {
      courses: courses.map((course) => ({
        ...course,
        waitingSince: isoOf(course.waitingSince),
        expectedAt: isoOf(course.expectedAt),
      })),
    }
  }),

  markMyEntryRead: Effect.fn('assessment.markMyEntryRead.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.markMyEntryRead(
      principal.tenantId,
      params.batchId,
      params.entryId,
      principal,
    )
  }),

  markMyEntriesRead: Effect.fn('assessment.markMyEntriesRead.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.markMyEntriesRead(principal.tenantId, params.batchId, principal)
  }),

  listMyStanding: Effect.fn('assessment.listMyStanding.handler')(function* ({ query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const batchIds =
      query.batchIds === undefined
        ? []
        : typeof query.batchIds === 'string'
          ? [query.batchIds]
          : query.batchIds
    const standing = yield* assessment.listMyStanding(principal.tenantId, principal, batchIds)
    return {
      ...standing,
      running: {
        ...standing.running,
        items: standing.running.items.map(toBatchListDto),
      },
    }
  }),

  getMyOverview: Effect.fn('assessment.getMyOverview.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const { participant, reviewer } = yield* assessment.getMyOverview(
      principal.tenantId,
      params.batchId,
      principal,
    )
    return {
      participant,
      reviewer:
        reviewer === null
          ? null
          : {
              ...reviewer,
              steps: reviewer.steps.map((step) => ({
                ...step,
                waitingSince: new Date(step.waitingSince).toISOString(),
              })),
            },
    }
  }),

  listMyScoreMoves: Effect.fn('assessment.listMyScoreMoves.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const page = yield* assessment.listMyScoreMoves(
      principal.tenantId,
      params.batchId,
      query,
      principal,
    )
    return {
      ...page,
      items: page.items.map((move) => ({ ...move, at: new Date(move.at).toISOString() })),
      points:
        page.points?.map(({ position, at, total }) => ({
          position,
          at: new Date(at).toISOString(),
          total,
        })) ?? null,
    }
  }),

  listMyActivity: Effect.fn('assessment.listMyActivity.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const { since, ...asked } = query
    const page = yield* assessment.listMyActivity(
      principal.tenantId,
      params.batchId,
      { ...asked, ...(since === undefined ? {} : { since: yield* parseInstant(since) }) },
      principal,
    )
    const files = new Map(
      (yield* presentAttachmentMetadata(principal.tenantId, [
        ...new Set(
          page.items.flatMap((row) =>
            row.answer.flatMap((piece) => (piece.kind === 'file' ? [piece.attachmentId] : [])),
          ),
        ),
      ])).map((file) => [file.id, file.filename]),
    )
    return {
      items: page.items.map((row) => ({
        ...row,
        answer: row.answer.flatMap((piece) => {
          const said = piece.kind === 'text' ? piece.text : files.get(piece.attachmentId)
          return said === undefined ? [] : [said]
        }),
      })),
      nextCursor: page.nextCursor,
    }
  }),
})
