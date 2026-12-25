import { Effect } from 'effect'
import { HttpServerResponse } from 'effect/http'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { cursorUnusable, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { requestLocale } from '@qualy/api-kit/locale'
import { CurrentUser } from '@qualy/auth-contract/session'
import { listed } from '../../api/shared.ts'
import type { CandidateRow } from '../../roster/candidates-db.ts'
import type { ParticipantRow } from '../../roster/db.ts'
import type { Candidates } from '../../roster/sources.ts'
import type { RosterRow } from '../../roster/table-db.ts'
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
})

/** what every line about somebody says */
const personWire = <Row extends Pick<RosterRow, 'joinedAt' | 'lastAt' | 'dueAt' | 'waitingSince'>>(
  row: Row,
) => ({
  ...row,
  joinedAt: new Date(row.joinedAt).toISOString(),
  lastAt: isoOf(row.lastAt),
  dueAt: isoOf(row.dueAt),
  waitingSince: isoOf(row.waitingSince),
})

const candidateWire = (one: CandidateRow) => ({ ...one, removedAt: isoOf(one.removedAt) })
const candidatesWire = ({ people, many }: Candidates) => ({
  people: people.map(candidateWire),
  many,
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

  listParticipantCandidates: Effect.fn('assessment.listParticipantCandidates.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const limit = pageSize(query.limit, CANDIDATES)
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

  getRoster: Effect.fn('assessment.getRoster.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.getRoster(principal.tenantId, params.batchId, principal)
  }),

  listRoster: Effect.fn('assessment.listRoster.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const page = yield* assessment.listRoster(
      principal.tenantId,
      params.batchId,
      { ...query, numbers: query.numbers?.split(',') },
      principal,
    )
    return {
      ...page,
      items: page.items.map(({ total, points, moved, unitId, unitName, userTypeId, ...row }) => ({
        ...personWire(row),
        unitId,
        unitName,
        userTypeId,
        moved,
        total,
        points,
      })),
      scoredAt: isoOf(page.scoredAt),
      missing: page.missing.map((one) => ({ ...one, removedAt: isoOf(one.removedAt) })),
    }
  }),

  countBesideRoster: Effect.fn('assessment.countBesideRoster.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.countBesideRoster(principal.tenantId, params.batchId, query, principal)
  }),

  listRemovedParticipants: Effect.fn('assessment.listRemovedParticipants.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const page = yield* assessment.listRemovedParticipants(
      principal.tenantId,
      params.batchId,
      query,
      principal,
    )
    return {
      ...page,
      items: page.items.map((one) => ({
        ...one,
        removedAt: new Date(one.removedAt).toISOString(),
      })),
    }
  }),

  listRosterChanges: Effect.fn('assessment.listRosterChanges.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const page = yield* assessment.listRosterChanges(
      principal.tenantId,
      params.batchId,
      query,
      principal,
    )
    return {
      ...page,
      items: page.items.map((one) => ({ ...one, at: new Date(one.at).toISOString() })),
    }
  }),

  getRosterChange: Effect.fn('assessment.getRosterChange.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.getRosterChange(
      principal.tenantId,
      params.batchId,
      params.changeId,
      query,
      principal,
    )
  }),

  getParticipant: Effect.fn('assessment.getParticipant.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const { removed, record, ...found } = yield* assessment.getParticipant(
      principal.tenantId,
      params.batchId,
      params.participantId,
      principal,
    )
    return {
      ...found,
      ...personWire(found),
      removed: removed === null ? null : { ...removed, at: new Date(removed.at).toISOString() },
      record: record.map((one) => ({ ...one, at: new Date(one.at).toISOString() })),
    }
  }),

  getRosterSources: Effect.fn('assessment.getRosterSources.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.getRosterSources(principal.tenantId, params.batchId, principal)
  }),

  findCandidates: Effect.fn('assessment.findCandidates.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const { userTypeIds, ...sought } = query
    const found = yield* assessment.findCandidates(
      principal.tenantId,
      params.batchId,
      { ...sought, ...(userTypeIds === undefined ? {} : { userTypeIds: listed(userTypeIds) }) },
      principal,
    )
    return {
      free: candidatesWire(found.free),
      gone: candidatesWire(found.gone),
      inside: candidatesWire(found.inside),
    }
  }),

  findCandidatesByNumber: Effect.fn('assessment.findCandidatesByNumber.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const found = yield* assessment.findCandidatesByNumber(
      principal.tenantId,
      params.batchId,
      payload.numbers,
      principal,
    )
    return { people: found.people.map(candidateWire), missing: found.missing }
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
    return yield* assessment.addParticipants(principal.tenantId, params.batchId, payload, principal)
  }),

  previewRemoval: Effect.fn('assessment.previewRemoval.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.previewRemoval(
      principal.tenantId,
      params.batchId,
      payload.whom,
      principal,
    )
  }),

  removeParticipants: Effect.fn('assessment.removeParticipants.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.removeParticipants(
      principal.tenantId,
      params.batchId,
      payload,
      principal,
    )
  }),

  readmitParticipants: Effect.fn('assessment.readmitParticipants.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.readmitParticipants(
      principal.tenantId,
      params.batchId,
      payload,
      principal,
    )
  }),

  exportRoster: Effect.fn('assessment.exportRoster.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const bytes = yield* assessment.exportRoster(
      principal.tenantId,
      params.batchId,
      payload,
      yield* requestLocale,
      principal,
    )
    return HttpServerResponse.uint8Array(bytes, {
      contentType:
        payload.split === 'files'
          ? 'application/zip'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      headers: { 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' },
    })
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

/** a page of the people somebody may pick from, when they name no size */
const CANDIDATES = 20
