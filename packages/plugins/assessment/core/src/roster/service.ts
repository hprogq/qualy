import { Effect } from 'effect'
import { pageWindow } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  ACCOUNT_ROSTER_CODES,
  type BatchAuthority,
  RECORD_ROSTER_CODES,
} from '../batch/authority.ts'
import { oneBatch } from '../batch/db.ts'
import { BatchNotFound } from '../errors.ts'
import type { StandingsMethods } from '../scoring/standings.ts'
import { BATCH_MANAGE } from '../server/configuration-access.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import { orgTypesNamed } from '../units/db.ts'
import { makeRosterAsking, type RosterDeps } from './asking.ts'
import {
  type CandidateFilter,
  participantCandidatesPage,
  participantCandidatesTotal,
} from './candidates-db.ts'
import { type ChangesMethods, makeChangesMethods } from './changes.ts'
import {
  listParticipantsPage,
  listRosterUnits,
  listRosterUserTypes,
  type ParticipantRow,
  type RosterMembers,
} from './db.ts'
import {
  makeRosterExporting,
  type RosterExportingDeps,
  type RosterExportingMethods,
} from './exporting.ts'
import { makeMemberMethods, type MemberMethods } from './member.ts'
import { makeMembershipMethods, type MembershipMethods } from './membership.ts'
import { makeRosterReading, type RosterReading } from './reading.ts'
import { makeSourceMethods, type SourceMethods } from './sources.ts'

// The people a round is about.

export interface RosterMethods
  extends
    RosterReading,
    MemberMethods,
    MembershipMethods,
    SourceMethods,
    ChangesMethods,
    RosterExportingMethods {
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
  /** the people a roster administrator manages, as the staff page's picker pages them */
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
}

export const makeRosterMethods = (
  context: Pick<ServiceContext, 'withDb' | 'rbac' | 'itemTypes' | 'audit'>,
  authority: BatchAuthority,
  {
    standingsOf,
    businessNoLabel,
  }: Pick<StandingsMethods, 'standingsOf'> & Pick<RosterExportingDeps, 'businessNoLabel'>,
): RosterMethods => {
  const { withDb, rbac, audit } = context
  const { requireRosterReach, rosterReadingOf, recordingReachOf } = authority
  const deps: RosterDeps = { ...context, authority, standingsOf }
  const asking = makeRosterAsking(deps)
  return {
    ...makeRosterReading(deps, asking),
    ...makeMemberMethods(deps, asking),
    ...makeMembershipMethods(deps, asking),
    ...makeSourceMethods(deps, asking),
    ...makeChangesMethods(deps, asking),
    ...makeRosterExporting({ ...deps, audit, businessNoLabel }, asking),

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
                  { offset: window.offset, limit: query.limit },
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
  }
}
