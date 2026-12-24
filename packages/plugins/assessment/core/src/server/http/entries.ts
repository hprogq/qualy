import { Effect } from 'effect'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { BadRequest, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import { attachmentInfo, presentAttachmentMetadata, Storage } from '@qualy/plugin-storage/server'
import type { Principal } from '@qualy/rbac-contract'
import { entryFileIds, historyFileIds } from '../../attachment/citations.ts'
import type { EntryView } from '../../entry/service.ts'
import { Assessment } from '../index.ts'
import { handlersOf } from './handler.ts'
import {
  entriesWithFiles,
  entryDto,
  reviewWithFiles,
  supplementDto,
  toBatchListDto,
} from './wire.ts'

const entryWithFiles = (entry: EntryView, principal: Principal) =>
  entriesWithFiles([entry], principal).pipe(Effect.map((entries) => entries[0]!))

export const entryHandlers = handlersOf({
  listUserEntries: Effect.fn('assessment.listUserEntries.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const limit = pageSize(query.limit, DEFAULT_PAGE_SIZE)
    const found = yield* assessment.listUserEntries(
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
        id: row.id,
        batchId: row.batchId,
        batchName: row.batchName,
        itemId: row.itemId,
        itemTitle: row.itemTitle,
        status: row.status as
          | 'draft'
          | 'in_review'
          | 'needs_revision'
          | 'approved'
          | 'rejected'
          | 'voided',
        source: row.source as 'self' | 'proxy' | 'record' | 'import' | 'system',
        createdAt: new Date(row.createdAt).toISOString(),
        updatedAt: new Date(row.updatedAt).toISOString(),
      })),
    }
  }),

  prepareAttachmentUpload: Effect.fn('assessment.prepareAttachmentUpload.handler')(function* ({
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const ticket = yield* assessment.prepareAttachmentUpload(
      principal.tenantId,
      {
        batchId: payload.batchId,
        itemId: payload.itemId,
        filename: payload.filename,
        declaredMime: payload.declaredMime,
        size: BigInt(payload.size),
      },
      principal,
    )
    return {
      reservationId: ticket.reservationId,
      attachmentId: ticket.attachmentId,
      grant: { driver: ticket.grant.driver, payload: ticket.grant.payload },
      expiresAt: new Date(ticket.expiresAt).toISOString(),
    }
  }),

  completeAttachmentUpload: Effect.fn('assessment.completeAttachmentUpload.handler')(function* ({
    params,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const completed = yield* assessment.completeAttachmentUpload(
      principal.tenantId,
      params.reservationId,
      principal,
    )
    return completed
  }),

  listStagedAttachmentDescriptors: Effect.fn('assessment.listStagedAttachmentDescriptors.handler')(
    function* ({ query }) {
      const principal = yield* CurrentUser
      if (query.id.length > 60)
        return yield* new BadRequest({ message: 'At most 60 attachments per request' })
      const storage = yield* Storage
      const metadata = yield* storage.metadataMany({
        tenantId: principal.tenantId,
        attachmentIds: [...new Set(query.id)],
      })
      return {
        attachments: metadata
          .filter((file) => file.status === 'staged' && file.ownerUserId === principal.userId)
          .map((file) => attachmentInfo(file)),
      }
    },
  ),

  listMyEntries: Effect.fn('assessment.listMyEntries.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const page = yield* assessment.listMyEntries(
      principal.tenantId,
      params.batchId,
      {
        ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
      },
      principal,
    )
    return {
      participantId: page.participantId,
      entries: yield* entriesWithFiles(page.entries, principal),
      filing: page.filing,
      nextCursor: page.nextCursor,
      attention: page.attention,
    }
  }),

  getEntryHistory: Effect.fn('assessment.getEntryHistory.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const history = yield* assessment.getEntryHistory(principal.tenantId, params.entryId, principal)
    const files = yield* presentAttachmentMetadata(principal.tenantId, historyFileIds(history))
    const filesById = new Map(files.map((file) => [file.id, file]))
    return {
      files,
      reviewersShown: history.reviewersShown,
      recognitions: history.recognitions.map((one) => ({
        ...one,
        createdAt: new Date(one.createdAt).toISOString(),
      })),

      entry: {
        ...entryDto(history.entry),
        files: entryFileIds(history.entry).flatMap((id) => {
          const file = filesById.get(id)
          return file === undefined ? [] : [file]
        }),
      },
      revisions: history.revisions.map((revision) => ({
        id: revision.id,
        revisionNo: revision.revisionNo,
        itemRevisionId: revision.itemRevisionId,
        payload: revision.payload,
        note: revision.note,
        source: revision.source,
        actorId: revision.actorId,
        subjectId: revision.subjectId,
        attachments: revision.attachments,
        createdAt: new Date(revision.createdAt).toISOString(),
        formConfig: revision.formConfig,
      })),
      events: history.events.map((event) => ({
        kind: event.kind,
        actorId: event.actorId,
        actorName: event.actorName,
        reason: event.reason,
        at: new Date(event.at).toISOString(),
      })),
      rounds: history.rounds.map((round) => ({
        id: round.id,
        roundNo: round.roundNo,
        state: round.state,
        outcome: round.outcome,
        revisionId: round.revisionId,
        origin: round.origin,
        supersedesInstanceId: round.supersedesInstanceId,
        appealedInstanceId: round.appealedInstanceId,
        appealedRecognitionId: round.appealedRecognitionId,
        effect: round.effect,
        submittedAt: new Date(round.submittedAt).toISOString(),
        completedAt: round.completedAt === null ? null : new Date(round.completedAt).toISOString(),
        supplements: round.supplements.map(supplementDto),
        events: round.events.map((event) => ({
          id: event.id,
          kind: event.kind,
          actorId: event.actorId,
          actorName: event.actorName,
          byRound: event.byRound,
          reason: event.reason,
          comment: event.comment,
          suggestedPayload: event.suggestedPayload,
          at: new Date(event.at).toISOString(),
        })),
      })),
    }
  }),

  createEntry: Effect.fn('assessment.createEntry.handler')(function* ({ payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const entry = yield* assessment.createEntry(
      principal.tenantId,
      {
        itemId: payload.itemId,
        participantId: payload.participantId,
        payload: payload.payload,
        ...(payload.expectedItemRevisionId !== undefined
          ? { expectedItemRevisionId: payload.expectedItemRevisionId }
          : {}),
        ...(payload.note !== undefined ? { note: payload.note } : {}),
        ...(payload.recognition !== undefined ? { recognition: payload.recognition } : {}),
        // what the member of staff filing this determined by filing it:
        // dropping it here would quietly store the plan's defaults under
        // their name, and a complete set of defaults would make that
        // succeed rather than fail
      },
      principal,
    )
    return { entry: yield* entryWithFiles(entry, principal) }
  }),

  getEntry: Effect.fn('assessment.getEntry.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const entry = yield* assessment.getEntry(principal.tenantId, params.entryId, principal)
    return { entry: yield* entryWithFiles(entry, principal) }
  }),

  reviseEntry: Effect.fn('assessment.reviseEntry.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const entry = yield* assessment.appendEntryRevision(
      principal.tenantId,
      params.entryId,
      {
        payload: payload.payload,
        ...(payload.expectedItemRevisionId !== undefined
          ? { expectedItemRevisionId: payload.expectedItemRevisionId }
          : {}),
        ...(payload.expectedEntryRevisionId !== undefined
          ? { expectedEntryRevisionId: payload.expectedEntryRevisionId }
          : {}),
        ...(payload.note !== undefined ? { note: payload.note } : {}),
      },
      principal,
    )
    return { entry: yield* entryWithFiles(entry, principal) }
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
    return yield* assessment.getMyOverview(principal.tenantId, params.batchId, principal)
  }),

  listMyActivity: Effect.fn('assessment.listMyActivity.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.listMyActivity(
      principal.tenantId,
      params.batchId,
      {
        ...(query.page !== undefined ? { page: query.page } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
        ...(query.perspective !== undefined ? { perspective: query.perspective } : {}),
      },
      principal,
    )
  }),

  setEntryStatus: Effect.fn('assessment.setEntryStatus.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const entry = yield* assessment.setEntryStatus(
      principal.tenantId,
      params.entryId,
      payload.status,
      principal,
      payload.expectedItemRevisionId,
      payload.expectedEntryRevisionId,
    )
    return { entry: yield* entryWithFiles(entry, principal) }
  }),

  interveneOnEntry: Effect.fn('assessment.interveneOnEntry.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const entry = yield* assessment.interveneOnEntry(
      principal.tenantId,
      params.entryId,
      payload,
      principal,
    )
    return { entry: yield* entryWithFiles(entry, principal) }
  }),

  getMyResult: Effect.fn('assessment.getMyResult.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const result = yield* assessment.getMyResult(principal.tenantId, params.batchId, principal)
    return {
      mode: result.mode,
      total: result.total,
      groups: result.groups,
      lines: result.lines,
    }
  }),

  appealEntry: Effect.fn('assessment.appealEntry.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const review = yield* assessment.appealEntry(
      principal.tenantId,
      params.entryId,
      payload,
      principal,
    )
    return {
      review: yield* reviewWithFiles(review, principal),
    }
  }),

  redetermineEntry: Effect.fn('assessment.redetermineEntry.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const redetermination = yield* assessment.redetermineEntry(
      principal.tenantId,
      params.entryId,
      {
        decision: payload.decision,
        reason: payload.reason,
        ...(payload.recognition === undefined
          ? {}
          : { recognition: { values: payload.recognition.values } }),
      },
      principal,
    )
    return { redetermination }
  }),

  reopenEntry: Effect.fn('assessment.reopenEntry.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const review = yield* assessment.reopenEntry(
      principal.tenantId,
      params.entryId,
      payload,
      principal,
    )
    return {
      review: yield* reviewWithFiles(review, principal),
    }
  }),
})
