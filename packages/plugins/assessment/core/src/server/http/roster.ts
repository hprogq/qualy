import { Effect } from 'effect'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { cursorUnusable, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import { listed } from '../../api/shared.ts'
import type { ParticipantRow } from '../../roster/db.ts'
import { Assessment } from '../index.ts'
import { handlersOf } from './handler.ts'
import { entriesWithFiles, isoOf } from './wire.ts'

const toParticipantDto = (row: ParticipantRow) => ({
  id: row.id,
  userId: row.userId,
  displayName: row.displayName,
  businessNo: row.businessNo,
  userTypeId: row.userTypeId,
  anchorNodeId: row.anchorNodeId,
  anchorPath: row.anchorPath,
  anchorLineage: row.anchorLineage,
  status: row.status as 'active' | 'excluded',
  includedAt: new Date(row.includedAt).toISOString(),
  excludedAt: isoOf(row.excludedAt),
  placement: row.placement,
})

export const rosterHandlers = handlersOf({
  listParticipants: Effect.fn('assessment.listParticipants.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const limit = pageSize(query.limit, DEFAULT_PAGE_SIZE)
    // every filter in the fingerprint: a cursor from one question applied
    // to another silently skips or repeats people
    const units = listed(query.orgNodeIds).sort()
    const fingerprint = `assessment.participants:${params.batchId}:${query.status ?? ''}:${query.q ?? ''}:${units.join(',')}:${query.orgScope ?? ''}:${query.userTypeId ?? ''}`
    const key = readQueryCursor(query.cursor, fingerprint, ['text', 'uuid'])
    if (key === null) return yield* cursorUnusable()
    const found = yield* assessment.listParticipants(
      principal.tenantId,
      params.batchId,
      {
        ...(query.status !== undefined ? { status: query.status } : {}),
        ...(query.q !== undefined ? { q: query.q } : {}),
        ...(units.length > 0 ? { orgNodeIds: units } : {}),
        ...(query.orgScope !== undefined ? { orgScope: query.orgScope } : {}),
        ...(query.userTypeId !== undefined ? { userTypeId: query.userTypeId } : {}),
        ...(key !== undefined ? { after: { path: key[0]!, id: key[1]! } } : {}),
        limit: limit + 1,
      },
      principal,
    )
    const page = found.slice(0, limit)
    const last = page[page.length - 1]
    return {
      items: page.map(toParticipantDto),
      nextCursor:
        found.length > limit && last
          ? encodeQueryCursor(fingerprint, [last.anchorPath, last.id])
          : null,
    }
  }),

  listParticipantAccounts: Effect.fn('assessment.listParticipantAccounts.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const limit = pageSize(query.limit, ROSTER_PAGE_SIZE)
    const units = listed(query.orgNodeIds)
    const found = yield* assessment.listParticipantAccounts(
      principal.tenantId,
      params.batchId,
      {
        filter: {
          ...(query.status !== undefined ? { status: query.status } : {}),
          ...(query.q !== undefined ? { q: query.q } : {}),
          ...(units.length > 0 ? { orgNodeIds: units } : {}),
          ...(query.orgScope !== undefined ? { orgScope: query.orgScope } : {}),
          ...(query.attention !== undefined ? { attention: query.attention } : {}),
        },
        order: query.sort ?? 'unit',
        page: pageNumber(query.page),
        limit,
        ...(query.around !== undefined ? { around: query.around } : {}),
      },
      principal,
    )
    return {
      items: found.rows.map((row) => ({ ...toParticipantDto(row), filings: row.filings })),
      total: found.total,
      page: found.page,
      pageSize: limit,
    }
  }),

  listParticipantScores: Effect.fn('assessment.listParticipantScores.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const scores = yield* assessment.listParticipantScores(
      principal.tenantId,
      params.batchId,
      listed(query.participantIds),
      principal,
    )
    return {
      scores: scores.map((score) => ({
        participantId: score.participantId,
        state: score.state,
        total: score.state === 'scored' ? score.total : null,
        reason: score.state === 'unavailable' ? score.reason : null,
      })),
    }
  }),

  listParticipantCandidates: Effect.fn('assessment.listParticipantCandidates.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const limit = pageSize(query.limit, ROSTER_PAGE_SIZE)
    const found = yield* assessment.listParticipantCandidates(
      principal.tenantId,
      params.batchId,
      {
        filter: {
          ...(query.q !== undefined ? { q: query.q } : {}),
          ...(query.orgNodeId !== undefined ? { orgNodeId: query.orgNodeId } : {}),
          ...(query.orgScope !== undefined ? { orgScope: query.orgScope } : {}),
          ...(query.userTypeId !== undefined ? { userTypeId: query.userTypeId } : {}),
        },
        page: pageNumber(query.page),
        limit,
      },
      principal,
    )
    return {
      items: found.rows.map((row) => ({
        userId: row.userId,
        displayName: row.displayName,
        businessNo: row.businessNo,
        userTypeName: row.userTypeName,
        orgNodeId: row.orgNodeId,
        roster: row.roster === 'active' || row.roster === 'excluded' ? row.roster : null,
      })),
      total: found.total,
      page: found.page,
      pageSize: limit,
    }
  }),

  listRosterUnits: Effect.fn('assessment.listRosterUnits.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.listRosterUnits(
      principal.tenantId,
      params.batchId,
      {
        ...(query.userTypeId === undefined ? {} : { userTypeId: query.userTypeId }),
        ...(query.reading === undefined ? {} : { reading: query.reading }),
        ...(query.status === undefined ? {} : { status: query.status }),
      },
      principal,
    )
  }),

  getParticipant: Effect.fn('assessment.getParticipant.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const found = yield* assessment.getParticipant(
      principal.tenantId,
      params.batchId,
      params.participantId,
      principal,
    )
    return { participant: toParticipantDto(found.participant), claims: found.claims }
  }),

  listParticipantEntries: Effect.fn('assessment.listParticipantEntries.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const page = yield* assessment.listParticipantEntries(
      principal.tenantId,
      params.batchId,
      params.participantId,
      {
        ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
      },
      principal,
    )
    const entries = yield* entriesWithFiles(
      page.entries.map((one) => one.entry),
      principal,
    )
    return {
      participantId: page.participantId,
      entries: page.entries.map((one, index) => ({
        entry: entries[index]!,
        corrections: one.corrections,
        recognition: one.recognition,
      })),
      nextCursor: page.nextCursor,
    }
  }),

  getParticipantResult: Effect.fn('assessment.getParticipantResult.handler')(function* ({
    params,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const result = yield* assessment.getParticipantResult(
      principal.tenantId,
      params.batchId,
      params.participantId,
      principal,
    )
    return {
      mode: result.mode,
      total: result.total,
      groups: result.groups,
      lines: result.lines,
    }
  }),

  addParticipants: Effect.fn('assessment.addParticipants.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.addParticipants(
      principal.tenantId,
      params.batchId,
      payload.userIds,
      principal,
    )
  }),

  previewImport: Effect.fn('assessment.previewImport.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.previewImport(
      principal.tenantId,
      params.batchId,
      {
        orgNodeIds: listed(query.orgNodeIds),
        userTypeIds: listed(query.userTypeIds),
      },
      principal,
    )
  }),

  importParticipants: Effect.fn('assessment.importParticipants.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.importParticipants(
      principal.tenantId,
      params.batchId,
      payload,
      principal,
    )
  }),

  listImports: Effect.fn('assessment.listImports.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const page = yield* assessment.listImports(principal.tenantId, params.batchId, query, principal)
    return {
      imports: page.items.map((row) => ({
        ...row,
        occurredAt: new Date(row.occurredAt).toISOString(),
      })),
      nextCursor: page.nextCursor,
    }
  }),

  setParticipantStatus: Effect.fn('assessment.setParticipantStatus.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const participant = yield* assessment.setParticipantStatus(
      principal.tenantId,
      params.batchId,
      params.participantId,
      payload.status,
      payload.reason,
      principal,
    )
    return { participant: toParticipantDto(participant) }
  }),

  listParticipantPlacements: Effect.fn('assessment.listParticipantPlacements.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.listParticipantPlacements(
      principal.tenantId,
      params.batchId,
      query,
      principal,
    )
  }),

  reconcileParticipantPlacements: Effect.fn('assessment.reconcileParticipantPlacements.handler')(
    function* ({ params, payload }) {
      const assessment = yield* Assessment
      const principal = yield* CurrentUser
      return yield* assessment.reconcileParticipantPlacements(
        principal.tenantId,
        params.batchId,
        payload,
        principal,
      )
    },
  ),
})

// The people a round is about: listing them, and letting them in and out.

/**
 * A page of the results roster when the reader names none: small, because
 * every row on it is a whole account the page then asks the totals of.
 */
const ROSTER_PAGE_SIZE = 20
