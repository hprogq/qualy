import { Clock, Effect } from 'effect'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { BadRequest, cursorUnusable, pageSize, pageWindow } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  ACCOUNT_ROSTER_CODES,
  type BatchAuthority,
  RECORD_ROSTER_CODES,
} from '../batch/authority.ts'
import { oneBatch } from '../batch/db.ts'
import { endRoundsOfExcluded } from '../entry/exclusion.ts'
import {
  BatchNotFound,
  BatchReadOnly,
  BatchReferenceInvalid,
  ParticipantInvalid,
  ParticipantNotFound,
} from '../errors.ts'
import { announce } from '../live/events.ts'
import {
  type AdmissionWarnings,
  admissionWarningsOf,
  admittedGroupsOf,
  type AdmittedWarnings,
  candidateGroupsOf,
  routeDemandsOf,
  UNREAD_WARNINGS,
} from '../review/reach.ts'
import { BATCH_MANAGE } from '../server/configuration-access.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import {
  orgTypesNamed,
  reachableNodeNames,
  userTypeOptions as userTypeOptionRows,
} from '../units/db.ts'
import { validateScopeSelection } from '../units/selection.ts'
import {
  type RosterAccountsFilter,
  rosterAccountsPage,
  rosterAccountsRank,
  rosterAccountsTotal,
  type RosterFilings,
  rosterFilingsOf,
  type RosterOrder,
} from './accounts-db.ts'
import { recordAdmissions } from './admission.ts'
import {
  type CandidateFilter,
  importCandidates,
  participantCandidatesPage,
  participantCandidatesTotal,
} from './candidates-db.ts'
import {
  insertParticipantEvents,
  insertParticipants,
  insertRosterImport,
  listParticipantsPage,
  listRosterUnits,
  listRosterUserTypes,
  oneParticipant,
  type ParticipantRow,
  rosterImports,
  type RosterMembers,
  setParticipantStatus,
  userLivePosition,
} from './db.ts'

/** a person none of whose claims is waiting on anything */
const NO_FILINGS: RosterFilings = {
  inReview: 0,
  toSupplement: 0,
  reconsidering: 0,
  toRevise: 0,
  blocked: 0,
}

export interface RosterMethods {
  /**
   * One person on the roster, by the membership row's own id.
   *
   * Beside the list rather than inside it: an account is addressable, and
   * an address must open without paging the roster until the row appears.
   */
  readonly getParticipant: (
    tenantId: string,
    batchId: string,
    participantId: string,
    as: Principal,
  ) => Effect.Effect<
    {
      readonly participant: ParticipantRow
      /** whether this reader opens their claims, or reads their account alone */
      readonly claims: boolean
    },
    BatchNotFound | ParticipantNotFound | AccessDenied
  >
  readonly listParticipants: (
    tenantId: string,
    batchId: string,
    filter: {
      status?: 'active' | 'excluded'
      /** a name or a business number, matched in sql rather than after the page */
      q?: string
      orgNodeIds?: readonly string[]
      orgScope?: 'self' | 'subtree'
      userTypeId?: string
      after?: { path: string; id: string }
      limit: number
    },
    as: Principal,
  ) => Effect.Effect<readonly ParticipantRow[], BatchNotFound | AccessDenied>
  /**
   * The roster as the results page walks it: a numbered page, and what each
   * person's claims are waiting on. The doors are the ones opening a person
   * has (roster administration, or re-determination over them).
   */
  readonly listParticipantAccounts: (
    tenantId: string,
    batchId: string,
    query: {
      filter: Omit<RosterAccountsFilter, 'reach'>
      order: RosterOrder
      page: number
      limit: number
      /** the page this participant stands on instead, where the question holds them */
      around?: string
    },
    as: Principal,
  ) => Effect.Effect<
    {
      rows: readonly (ParticipantRow & { filings: RosterFilings })[]
      total: number
      page: number
    },
    BatchNotFound | AccessDenied
  >
  /** the people a roster administrator could add, as the add dialog pages them */
  readonly listParticipantCandidates: (
    tenantId: string,
    batchId: string,
    query: { filter: CandidateFilter; page: number; limit: number },
    as: Principal,
  ) => Effect.Effect<
    {
      rows: readonly {
        userId: string
        displayName: string
        businessNo: string | null
        userTypeName: string | null
        orgNodeId: string
        roster: string | null
      }[]
      total: number
      page: number
    },
    BatchNotFound | AccessDenied
  >
  /**
   * The units this round's people were admitted from, as it froze them,
   * with their kinds named, and the kinds of people they were admitted as.
   * Read off the members one of the two pages lists: the record page's by
   * default, or the results page's (`accounts`), so a tree holds no unit
   * whose list is empty for this reader. `recordable` is the members an
   * administrative finding by this reader would reach - recording
   * authority alone, whatever else they hold - so a tree to record by
   * holds no unit the finding would pass over.
   */
  readonly listRosterUnits: (
    tenantId: string,
    batchId: string,
    filter: {
      userTypeId?: string
      reading?: 'record' | 'accounts' | 'recordable'
      status?: RosterMembers
    },
    as: Principal,
  ) => Effect.Effect<
    {
      units: readonly {
        id: string
        name: string
        parentId: string | null
        orgTypeId: string
        sortOrder: number
      }[]
      orgTypes: readonly { id: string; name: string }[]
      userTypes: readonly { id: string; name: string }[]
    },
    BatchNotFound | AccessDenied
  >
  /**
   * Adding people by name of the people themselves.
   *
   * Importing from the organization resolves its units to people first, so
   * there is one way in and it takes user ids. Anybody already taking part
   * is skipped rather than refused: adding a hundred people of whom two are
   * already there is not a mistake. What the people admitted leave the
   * roster with is said beside the count, and stops nothing (§32.93).
   */
  readonly addParticipants: (
    tenantId: string,
    batchId: string,
    userIds: readonly string[],
    as: Principal,
  ) => Effect.Effect<
    { added: number; skipped: number } & AdmittedWarnings,
    BatchNotFound | BatchReadOnly | ParticipantInvalid | AccessDenied
  >
  /** how many people a set of units and types would add, and what they would leave, before adding them */
  readonly previewImport: (
    tenantId: string,
    batchId: string,
    selection: { orgNodeIds: readonly string[]; userTypeIds: readonly string[] },
    as: Principal,
  ) => Effect.Effect<{ candidates: number } & AdmissionWarnings, BatchNotFound | AccessDenied>
  /** and doing it, which is recorded as the act it is */
  readonly importParticipants: (
    tenantId: string,
    batchId: string,
    selection: { orgNodeIds: readonly string[]; userTypeIds: readonly string[] },
    as: Principal,
  ) => Effect.Effect<
    { added: number } & AdmittedWarnings,
    BatchNotFound | BatchReadOnly | BatchReferenceInvalid | ParticipantInvalid | AccessDenied
  >
  /** what was imported, when, and on what grounds; history, never a rule */
  readonly listImports: (
    tenantId: string,
    batchId: string,
    page: { cursor?: string; limit?: string },
    as: Principal,
  ) => Effect.Effect<
    {
      items: readonly {
        id: string
        units: readonly string[]
        userTypes: readonly string[]
        importedCount: number
        actorId: string | null
        occurredAt: number
      }[]
      nextCursor: string | null
    },
    BatchNotFound | AccessDenied | BadRequest
  >
  readonly setParticipantStatus: (
    tenantId: string,
    batchId: string,
    participantId: string,
    to: 'active' | 'excluded',
    reason: string | undefined,
    as: Principal,
  ) => Effect.Effect<
    ParticipantRow,
    BatchNotFound | BatchReadOnly | ParticipantNotFound | ParticipantInvalid | AccessDenied
  >
}

export const makeRosterMethods = (
  { withDb, rbac }: ServiceContext,
  {
    requireRosterReach,
    rosterWriteGuards,
    rosterReadingOf,
    recordingReachOf,
    requireAccountReach,
  }: BatchAuthority,
): RosterMethods => {
  /** the degraded chain check: who could act at each frozen level, today */

  /** the shared guards of every roster write, inside its transaction */
  /**
   * Admitting people to a roster, by name.
   *
   * The one path there is, whether somebody is being added for the first time
   * or let back in: where each person stands now is read, the caller's
   * authority is checked at that position, and the write itself names the
   * position it was authorized at (see insertParticipants). Readmission used
   * to skip the check entirely - so an administrator could let back in
   * somebody who had since moved to a unit they had no authority over, and
   * the round would take the new anchor as read.
   */
  const admit = (
    tenantId: string,
    batchId: string,
    userIds: readonly string[],
    as: Principal,
    reason?: string | null,
  ) =>
    Effect.gen(function* () {
      const wanted = [...new Set(userIds)]
      const admitting: { userId: string; nodeId: string }[] = []
      for (const userId of wanted) {
        const position = yield* userLivePosition(tenantId, userId)
        if (!position) return yield* new ParticipantInvalid({ reason: 'user-not-found' })
        if (!position.enabled) return yield* new ParticipantInvalid({ reason: 'user-not-eligible' })
        // the roster is what batch authority is measured against, so admitting
        // a stranger would widen it by writing a row
        if (!(yield* rbac.canAt(as, BATCH_MANAGE, position.nodeId))) {
          return yield* new ParticipantInvalid({ reason: 'user-out-of-scope' })
        }
        admitting.push({ userId, nodeId: position.nodeId })
      }
      const admitted = yield* insertParticipants(tenantId, batchId, admitting, as.userId)
      yield* recordAdmissions(tenantId, batchId, admitted, as.userId, reason ?? null)
      return { admitted, wanted: wanted.length }
    })

  /**
   * What the people a roster write just admitted leave it with (§32.93),
   * read once the write is done: the batch's lock is the front door for
   * filing and deciding, and a warning is not worth holding it for. The
   * write has happened by now, so a reading that fails is logged and left
   * unsaid; answering it as a failure would have the reader add the same
   * people again.
   */
  const admittedWarnings = (
    tenantId: string,
    batchId: string,
    participantIds: readonly string[],
  ): Effect.Effect<AdmittedWarnings> => {
    const unread = (cause: unknown) =>
      Effect.logWarning('admission warnings could not be read', cause).pipe(
        Effect.annotateLogs({ tenantId, batchId }),
        Effect.as(UNREAD_WARNINGS),
      )
    return participantIds.length === 0
      ? Effect.succeed({ cannotSubmit: 0, systemAccounts: 0 })
      : withDb(
          Effect.gen(function* () {
            return admissionWarningsOf(
              yield* routeDemandsOf(tenantId, batchId),
              yield* admittedGroupsOf(tenantId, participantIds),
            )
          }),
        ).pipe(Effect.catch(unread), Effect.catchDefect(unread))
  }

  return {
    getParticipant: Effect.fn('Assessment.getParticipant')(
      function* (tenantId, batchId, participantId, as) {
        const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
        if (!batch) return yield* new BatchNotFound()
        // the same door as the roster that listed them: administering it, or
        // viewing all claims, re-determining or recording over this person;
        // a reader without any learns nothing about who is on it, not even
        // whether an id they hold is one of them
        const reading = yield* requireAccountReach(as, tenantId, batchId, participantId)
        const participant = yield* dieQuery(
          withDb(oneParticipant(tenantId, batchId, participantId)),
        )
        if (participant === null) return yield* new ParticipantNotFound()
        // said with the person, so a page about them offers their claims
        // only to somebody who may open them
        return { participant, claims: reading === 'whole' }
      },
    ),

    listParticipants: Effect.fn('Assessment.listParticipants')(
      function* (tenantId, batchId, filter, as) {
        const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
        if (!batch) return yield* new BatchNotFound()
        // The record page's roster. Administering it reads all of it;
        // recording on it reads the part that authority covers - a staff
        // member recording on a person has to be able to name them, and the
        // write still checks anchored reach. The authority is anchored, so
        // the reading is anchored too - in sql, because a page filtered
        // afterwards has already read and counted everybody else's people.
        const reach = yield* rosterReadingOf(tenantId, batchId, as, RECORD_ROSTER_CODES)
        return yield* dieQuery(
          withDb(
            listParticipantsPage(tenantId, batchId, {
              ...filter,
              ...(reach === undefined ? {} : { reach }),
            }),
          ),
        )
      },
    ),

    listParticipantAccounts: Effect.fn('Assessment.listParticipantAccounts')(
      function* (tenantId, batchId, query, as) {
        const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
        if (!batch) return yield* new BatchNotFound()
        // the reach is part of the question, so the count and the page are
        // both of the people this reader may open and nobody else
        const reach = yield* rosterReadingOf(tenantId, batchId, as, ACCOUNT_ROSTER_CODES)
        const filter = { ...query.filter, ...(reach === undefined ? {} : { reach }) }
        return yield* dieQuery(
          withDb(
            transaction(
              Effect.gen(function* () {
                const total = yield* rosterAccountsTotal(tenantId, batchId, filter)
                // Where one person stands is asked of the same filter - reach and
                // all - so somebody it does not hold answers as nobody does: the
                // page that was asked for, and not a word about whether they exist.
                const rank =
                  query.around === undefined
                    ? null
                    : yield* rosterAccountsRank(
                        tenantId,
                        batchId,
                        filter,
                        query.order,
                        query.around,
                      )
                const window = pageWindow(
                  rank === null ? query.page : Math.ceil(rank / query.limit),
                  query.limit,
                  total,
                )
                const rows = yield* rosterAccountsPage(tenantId, batchId, filter, query.order, {
                  offset: window.offset,
                  limit: query.limit,
                })
                const filings = yield* rosterFilingsOf(
                  tenantId,
                  batchId,
                  rows.map((row) => row.id),
                )
                return {
                  rows: rows.map((row) => ({ ...row, filings: filings.get(row.id) ?? NO_FILINGS })),
                  total,
                  page: window.page,
                }
              }),
              { isolation: 'repeatable read', readOnly: true },
            ),
          ),
        )
      },
    ),

    listParticipantCandidates: Effect.fn('Assessment.listParticipantCandidates')(
      function* (tenantId, batchId, query, as) {
        const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
        if (!batch) return yield* new BatchNotFound()
        // the people this reader could add are the people this reader
        // manages: the write asks `canAt` of each, and this is that question
        // asked of everybody at once
        yield* requireRosterReach(as, tenantId, batchId)
        const held = yield* rbac.listAuthorizedScope(as, BATCH_MANAGE)
        return yield* dieQuery(
          withDb(
            transaction(
              Effect.gen(function* () {
                const total = yield* participantCandidatesTotal(
                  tenantId,
                  batchId,
                  held,
                  query.filter,
                )
                const window = pageWindow(query.page, query.limit, total)
                const rows = yield* participantCandidatesPage(
                  tenantId,
                  batchId,
                  held,
                  query.filter,
                  {
                    offset: window.offset,
                    limit: query.limit,
                  },
                )
                return { rows, total, page: window.page }
              }),
              { isolation: 'repeatable read', readOnly: true },
            ),
          ),
        )
      },
    ),

    listRosterUnits: Effect.fn('Assessment.listRosterUnits')(
      function* (tenantId, batchId, filter, as) {
        const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
        if (!batch) return yield* new BatchNotFound()
        // the same ways in as the list it stands beside: administering the
        // roster reads all of it; otherwise the results page reads whom its
        // account readings cover and the record page whom recording covers.
        // A finding recorded by unit reaches only whom recording covers
        // (resolveRecordTargets), administrator or not, so that tree is read
        // over recording alone.
        const reach =
          filter.reading === 'recordable'
            ? yield* recordingReachOf(tenantId, batchId, as)
            : yield* rosterReadingOf(
                tenantId,
                batchId,
                as,
                filter.reading === 'accounts' ? ACCOUNT_ROSTER_CODES : RECORD_ROSTER_CODES,
              )
        const members = {
          ...(filter.status === undefined ? {} : { status: filter.status }),
          ...(reach === undefined ? {} : { reach }),
        }
        const units = yield* dieQuery(
          withDb(
            listRosterUnits(tenantId, batchId, {
              ...members,
              ...(filter.userTypeId === undefined ? {} : { userTypeId: filter.userTypeId }),
            }),
          ),
        )
        const userTypes = yield* dieQuery(withDb(listRosterUserTypes(tenantId, batchId, members)))
        const orgTypes = yield* dieQuery(
          withDb(orgTypesNamed(tenantId, [...new Set(units.map((unit) => unit.orgTypeId))])),
        )
        return { units, orgTypes, userTypes }
      },
    ),

    addParticipants: Effect.fn('Assessment.addParticipants')(
      function* (tenantId, batchId, userIds, as) {
        const { ids, ...written } = yield* withDb(
          transaction(
            Effect.gen(function* () {
              yield* rosterWriteGuards(tenantId, batchId, as)
              if (userIds.length === 0) return { added: 0, skipped: 0, ids: [] as string[] }
              const { admitted, wanted } = yield* admit(tenantId, batchId, userIds, as)
              return {
                added: admitted.length,
                skipped: wanted - admitted.length,
                ids: admitted.map((row) => row.id),
              }
            }),
          ),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
        return { ...written, ...(yield* admittedWarnings(tenantId, batchId, ids)) }
      },
    ),

    previewImport: Effect.fn('Assessment.previewImport')(
      function* (tenantId, batchId, selection, as) {
        const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
        if (!batch) return yield* new BatchNotFound()
        yield* requireRosterReach(as, tenantId, batchId)
        for (const nodeId of selection.orgNodeIds) yield* rbac.requireAt(as, BATCH_MANAGE, nodeId)
        const candidates = yield* dieQuery(
          withDb(
            importCandidates(
              tenantId,
              batchId,
              selection.orgNodeIds,
              selection.userTypeIds,
              yield* rbac.listAuthorizedScope(as, BATCH_MANAGE),
            ),
          ),
        )
        // what they would leave the roster with, said before anybody is added
        const warnings = admissionWarningsOf(
          yield* dieQuery(withDb(routeDemandsOf(tenantId, batchId))),
          yield* dieQuery(
            withDb(
              candidateGroupsOf(
                tenantId,
                candidates.map((one) => one.userId),
              ),
            ),
          ),
        )
        return { candidates: candidates.length, ...warnings }
      },
    ),

    importParticipants: Effect.fn('Assessment.importParticipants')(
      function* (tenantId, batchId, selection, as) {
        const { ids, ...written } = yield* withDb(
          transaction(
            Effect.gen(function* () {
              yield* rosterWriteGuards(tenantId, batchId, as)
              const nodes = yield* validateScopeSelection(tenantId, selection.orgNodeIds)
              for (const node of nodes) yield* rbac.requireAt(as, BATCH_MANAGE, node.id)
              const nodeIds = nodes.map((node) => node.id)
              const userTypeIds = [...new Set(selection.userTypeIds)]
              // counted again here rather than trusted from the preview: the
              // number somebody confirmed was true when they read it, and this
              // is the run that decides
              const added = yield* insertParticipants(
                tenantId,
                batchId,
                yield* importCandidates(
                  tenantId,
                  batchId,
                  nodeIds,
                  userTypeIds,
                  yield* rbac.listAuthorizedScope(as, BATCH_MANAGE),
                ),
                as.userId,
              )
              yield* recordAdmissions(tenantId, batchId, added, as.userId)
              yield* insertRosterImport({
                tenantId,
                batchId,
                orgNodeIds: nodeIds,
                userTypeIds,
                importedCount: added.length,
                actorId: as.userId,
              })
              return { added: added.length, ids: added.map((row) => row.id) }
            }),
          ),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
        return { ...written, ...(yield* admittedWarnings(tenantId, batchId, ids)) }
      },
    ),

    listImports: Effect.fn('Assessment.listImports')(function* (tenantId, batchId, page, as) {
      const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
      if (!batch) return yield* new BatchNotFound()
      yield* requireRosterReach(as, tenantId, batchId)
      const fingerprint = `imports:${batchId}`
      const key = readQueryCursor(page.cursor, fingerprint, ['timestamp', 'uuid'])
      if (key === null) return yield* cursorUnusable()
      const limit = pageSize(page.limit, DEFAULT_PAGE_SIZE)
      const found = yield* dieQuery(
        withDb(
          rosterImports(tenantId, batchId, {
            ...(key === undefined ? {} : { after: [key[0]!, key[1]!] as const }),
            limit: limit + 1,
          }),
        ),
      )
      const rows = found.slice(0, limit)
      const last = rows[rows.length - 1]
      // ids in, names out, and only the names this reader may see: the record
      // says what somebody once asked for, not where else the tree goes
      const held = yield* rbac.listAuthorizedScope(as, BATCH_MANAGE)
      const [nodes, types] = yield* Effect.all([
        dieQuery(
          withDb(
            reachableNodeNames(tenantId, [...new Set(rows.flatMap((row) => row.orgNodeIds))], held),
          ),
        ),
        dieQuery(withDb(userTypeOptionRows(tenantId))),
      ])
      const typeNames = new Map(types.map((type) => [type.id, type.name]))
      return {
        items: rows.map((row) => ({
          id: row.id,
          units: row.orgNodeIds.flatMap((nodeId) => {
            const name = nodes.get(nodeId)
            return name === undefined ? [] : [name]
          }),
          userTypes: row.userTypeIds.flatMap((typeId) => {
            const name = typeNames.get(typeId)
            return name === undefined ? [] : [name]
          }),
          importedCount: row.importedCount,
          actorId: row.actorId,
          occurredAt: row.occurredAt,
        })),
        nextCursor:
          found.length > limit && last !== undefined
            ? encodeQueryCursor(fingerprint, [last.cursorAt, last.id])
            : null,
      }
    }),

    setParticipantStatus: Effect.fn('Assessment.setParticipantStatus')(
      function* (tenantId, batchId, participantId, to, reason, as) {
        return yield* withDb(
          transaction(
            Effect.gen(function* () {
              yield* rosterWriteGuards(tenantId, batchId, as)
              const existing = yield* oneParticipant(tenantId, batchId, participantId)
              if (!existing) return yield* new ParticipantNotFound()
              // an idempotent replacement: saying what already holds changes nothing
              if (existing.status === to) return existing
              if (to === 'active') {
                // Readmission goes through the one admission path there is,
                // so it is the same act however it was asked for: the anchor
                // and the user type are taken again from where the person
                // stands now, because the round is answerable for that from
                // here (§32.47). A person who cannot be admitted at all -
                // disabled, or standing nowhere - is not readmitted either.
                // the readmission records its own event, so nothing more is
                // written below: two entries for one act would read as two
                const { admitted } = yield* admit(
                  tenantId,
                  batchId,
                  [existing.userId],
                  as,
                  reason ?? null,
                )
                if (admitted.length === 0) {
                  return yield* new ParticipantInvalid({ reason: 'user-not-eligible' })
                }
              } else {
                yield* setParticipantStatus(
                  tenantId,
                  participantId,
                  to,
                  yield* Clock.currentTimeMillis,
                  { userId: as.userId, reason: reason ?? null },
                )
                // the row keeps the current state and loses the last one;
                // this is where both survive
                yield* insertParticipantEvents({
                  tenantId,
                  batchId,
                  events: [{ participantId, kind: 'excluded' }],
                  actorId: as.userId,
                  reason: reason ?? null,
                })
                // Leaving the roster is losing every act a participant has,
                // answering an ask included, so nothing of theirs may stay
                // in motion: the rounds on their claims end here, in the
                // same transaction, with the asks they were waiting on.
                const moved = yield* endRoundsOfExcluded({
                  tenantId,
                  participantId,
                  actorId: as.userId,
                })
                if (moved.length > 0) {
                  yield* announce(tenantId, batchId, [
                    { kind: 'entries-changed', subjectUserId: existing.userId },
                    { kind: 'review-inbox-changed' },
                    { kind: 'review-instance-changed' },
                    { kind: 'result-changed', subjectUserId: existing.userId },
                  ])
                }
              }
              return (yield* oneParticipant(tenantId, batchId, participantId))!
            }),
          ),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
      },
    ),
  }
}
