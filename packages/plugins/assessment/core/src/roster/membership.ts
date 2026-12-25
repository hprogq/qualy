import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import type { BadRequest } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { endRoundsOfExcluded } from '../entry/exclusion.ts'
import {
  type BatchNotFound,
  type BatchReadOnly,
  ParticipantInvalid,
  ParticipantNotFound,
  RosterSelectionChanged,
} from '../errors.ts'
import { announce } from '../live/events.ts'
import type { ScoringRuntimeCatalog } from '../plugin.ts'
import { BATCH_MANAGE } from '../server/configuration-access.ts'
import { dieQuery } from '../server/context.ts'
import { recordAdmissions } from './admission.ts'
import type { RosterAsking, RosterDeps, RosterSought } from './asking.ts'
import { type ChosenUnit, freeAt, livePositionsOf } from './candidates-db.ts'
import {
  excludeParticipants,
  insertParticipantEvents,
  insertParticipants,
  insertRosterImport,
  membersByIds,
} from './db.ts'
import { type RemovalEffect, removalEffect } from './membership-db.ts'

// Who is on a roster, changed: people put on it, by the units they stand at
// or by name, taken off it, and let back on.
//
// There is one way in, whether somebody is added for the first time or comes
// back: where each of them stands now is read, the caller's authority is
// asked at that position, and the write itself names the position it was
// asked at (insertParticipants).

/** who is put on the roster */
export interface Addition {
  /** everybody of these kinds at these units the roster has never had */
  readonly units?: readonly ChosenUnit[] | undefined
  readonly userTypeIds?: readonly string[] | undefined
  /** of those, but these */
  readonly except?: readonly string[] | undefined
  /** and these by name, whoever was on it before among them */
  readonly userIds?: readonly string[] | undefined
}

/** some people by name, or everybody a list finds but a few of them */
export type Whom =
  | { readonly participantIds: readonly string[] }
  | { readonly matching: RosterSought; readonly except?: readonly string[] | undefined }

export interface RemovalPreview extends RemovalEffect {
  readonly people: number
  /** which people that is, for the removal to say it is still about them */
  readonly stamp: string
}

/** why somebody could not be let back on */
export type NotAdmitted = ParticipantInvalid['reason'] | 'not-found'

type Refusal = BatchNotFound | AccessDenied

export interface MembershipMethods {
  readonly addParticipants: (
    tenantId: string,
    batchId: string,
    addition: Addition,
    as: Principal,
  ) => Effect.Effect<
    { readonly added: number; readonly readmitted: number },
    Refusal | BatchReadOnly | ParticipantInvalid
  >
  /** whom a removal is about, and what it would do to their claims */
  readonly previewRemoval: (
    tenantId: string,
    batchId: string,
    whom: Whom,
    as: Principal,
  ) => Effect.Effect<
    RemovalPreview,
    Refusal | ParticipantNotFound | BadRequest,
    ScoringRuntimeCatalog
  >
  readonly removeParticipants: (
    tenantId: string,
    batchId: string,
    input: {
      readonly whom: Whom
      /** the people it was confirmed about; said wherever a list is what found them */
      readonly stamp?: string | undefined
      readonly reason?: string | undefined
    },
    as: Principal,
  ) => Effect.Effect<
    { readonly removed: number },
    Refusal | BatchReadOnly | ParticipantNotFound | RosterSelectionChanged | BadRequest,
    ScoringRuntimeCatalog
  >
  /** each of them comes back as they stand in the organization now, or is said to be unable to */
  readonly readmitParticipants: (
    tenantId: string,
    batchId: string,
    input: { readonly participantIds: readonly string[]; readonly reason?: string | undefined },
    as: Principal,
  ) => Effect.Effect<
    {
      readonly readmitted: number
      readonly refused: readonly { readonly participantId: string; readonly why: NotAdmitted }[]
    },
    Refusal | BatchReadOnly
  >
}

/** as many people as a list may find to be acted on at once */
const EVERYBODY = 200_000
/** past this many whose claims moved, everybody is told that some did */
const TOLD_ONE_BY_ONE = 20

const stampOf = (ids: readonly string[]) =>
  createHash('sha256').update(ids.toSorted().join('\n')).digest('hex')

export const makeMembershipMethods = (
  {
    withDb,
    rbac,
    authority: { requireRosterReach, rosterWriteGuards },
  }: Pick<RosterDeps, 'withDb' | 'rbac' | 'authority'>,
  { readerOf, tableOf }: RosterAsking,
): MembershipMethods => {
  /** why somebody cannot be put on a roster; null where they can */
  const refusalOf = (
    position: { readonly enabled: boolean; readonly within: boolean } | undefined,
  ): 'user-not-found' | 'user-not-eligible' | 'user-out-of-scope' | null =>
    position === undefined
      ? 'user-not-found'
      : !position.enabled
        ? 'user-not-eligible'
        : // the roster is what batch authority is measured against, so
          // admitting a stranger would widen it by writing a row
          !position.within
          ? 'user-out-of-scope'
          : null

  /**
   * The people a removal is about, to be read inside its transaction. What a
   * list says is worked out before that is opened: what people come to may be
   * part of it.
   */
  const wantedOf = Effect.fnUntraced(function* (tenantId: string, batchId: string, whom: Whom) {
    if ('participantIds' in whom) {
      const ids = [...new Set(whom.participantIds)]
      return Effect.gen(function* () {
        const known = yield* membersByIds(tenantId, batchId, ids)
        if (known.length !== ids.length) return yield* new ParticipantNotFound()
        // saying what holds already changes nothing
        return known.flatMap(({ id, status }) => (status === 'active' ? [id] : []))
      })
    }
    const { read } = yield* tableOf({ tenantId, batchId, reach: undefined }, whom.matching)
    const except = new Set(whom.except ?? [])
    return Effect.map(read({ page: 1, limit: EVERYBODY, focus: null }), ({ table }) =>
      table.rows.flatMap(({ id }) => (except.has(id) ? [] : [id])),
    )
  })

  return {
    addParticipants: Effect.fn('Assessment.addParticipants')(
      function* (tenantId, batchId, addition, as) {
        return yield* withDb(
          transaction(
            Effect.gen(function* () {
              yield* rosterWriteGuards(tenantId, batchId, as)
              const held = yield* rbac.listAuthorizedScope(as, BATCH_MANAGE)
              const units = addition.units ?? []
              const userTypeIds = [...new Set(addition.userTypeIds ?? [])]
              const byUnit =
                units.length === 0 || userTypeIds.length === 0
                  ? []
                  : yield* freeAt(
                      tenantId,
                      batchId,
                      { units, userTypeIds, except: addition.except },
                      held,
                    )
              const named = [...new Set(addition.userIds ?? [])]
              const positions = yield* livePositionsOf(tenantId, named, held)
              for (const userId of named) {
                const reason = refusalOf(positions.get(userId))
                if (reason !== null) return yield* new ParticipantInvalid({ reason })
              }
              const admitted = yield* insertParticipants(
                tenantId,
                batchId,
                [
                  ...byUnit,
                  ...named.map((userId) => ({ userId, nodeId: positions.get(userId)!.nodeId })),
                ],
                as.userId,
              )
              yield* recordAdmissions(tenantId, batchId, admitted, as.userId)
              if (byUnit.length > 0)
                yield* insertRosterImport({
                  tenantId,
                  batchId,
                  orgNodeIds: units.map(({ unitId }) => unitId),
                  userTypeIds,
                  importedCount: byUnit.length,
                  actorId: as.userId,
                })
              if (admitted.length > 0)
                yield* announce(tenantId, batchId, [{ kind: 'roster-changed' }])
              const added = admitted.filter(({ inserted }) => inserted).length
              return { added, readmitted: admitted.length - added }
            }),
          ),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
      },
    ),

    previewRemoval: Effect.fn('Assessment.previewRemoval')(function* (tenantId, batchId, whom, as) {
      yield* readerOf(tenantId, batchId, as)
      yield* requireRosterReach(as, tenantId, batchId)
      const wanted = yield* wantedOf(tenantId, batchId, whom)
      return yield* dieQuery(
        withDb(
          transaction(
            Effect.gen(function* () {
              const ids = yield* wanted
              return {
                people: ids.length,
                stamp: stampOf(ids),
                ...(yield* removalEffect(tenantId, ids)),
              }
            }),
            { isolation: 'repeatable read', readOnly: true },
          ),
        ),
      )
    }),

    removeParticipants: Effect.fn('Assessment.removeParticipants')(function* (
      tenantId,
      batchId,
      { whom, stamp, reason },
      as,
    ) {
      // told to nobody who could not have asked for it
      yield* readerOf(tenantId, batchId, as)
      yield* requireRosterReach(as, tenantId, batchId)
      const wanted = yield* wantedOf(tenantId, batchId, whom)
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            yield* rosterWriteGuards(tenantId, batchId, as)
            const ids = yield* wanted
            if (stamp === undefined ? !('participantIds' in whom) : stamp !== stampOf(ids))
              return yield* new RosterSelectionChanged()
            const said = reason?.trim() ?? ''
            const gone = yield* excludeParticipants(tenantId, batchId, ids, {
              userId: as.userId,
              reason: said === '' ? null : said,
            })
            // the row keeps the current state and loses the last one; this
            // is where both survive
            yield* insertParticipantEvents({
              tenantId,
              batchId,
              events: gone.map(({ id }) => ({ participantId: id, kind: 'excluded' })),
              actorId: as.userId,
              reason: said === '' ? null : said,
            })
            // Leaving the roster is losing every act a participant has,
            // answering an ask included, so nothing of theirs may stay in
            // motion: the rounds on their claims end here, in the same
            // transaction, with the asks they were waiting on.
            const moved = yield* endRoundsOfExcluded({
              tenantId,
              participantIds: gone.map(({ id }) => id),
              actorId: as.userId,
            })
            const whose = gone.flatMap(({ id, userId }) => (moved.has(id) ? [userId] : []))
            const subjects =
              whose.length > TOLD_ONE_BY_ONE
                ? [{}]
                : whose.map((subjectUserId) => ({ subjectUserId }))
            if (gone.length > 0)
              yield* announce(tenantId, batchId, [
                { kind: 'roster-changed' },
                ...(whose.length === 0
                  ? []
                  : [
                      { kind: 'review-inbox-changed' as const },
                      { kind: 'review-instance-changed' as const },
                      ...subjects.flatMap((subject) => [
                        { kind: 'entries-changed' as const, ...subject },
                        { kind: 'result-changed' as const, ...subject },
                      ]),
                    ]),
              ])
            return { removed: gone.length }
          }),
        ),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    }),

    readmitParticipants: Effect.fn('Assessment.readmitParticipants')(function* (
      tenantId,
      batchId,
      { participantIds, reason },
      as,
    ) {
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            yield* rosterWriteGuards(tenantId, batchId, as)
            const held = yield* rbac.listAuthorizedScope(as, BATCH_MANAGE)
            const ids = [...new Set(participantIds)]
            const members = new Map(
              (yield* membersByIds(tenantId, batchId, ids)).map((row) => [row.id, row]),
            )
            const positions = yield* livePositionsOf(
              tenantId,
              [...members.values()].map(({ userId }) => userId),
              held,
            )
            const refused: { participantId: string; why: NotAdmitted }[] = []
            const admitting: { userId: string; nodeId: string }[] = []
            for (const participantId of ids) {
              const member = members.get(participantId)
              // back on it already is what was asked for
              if (member?.status === 'active') continue
              const position = member === undefined ? undefined : positions.get(member.userId)
              const why = member === undefined ? 'not-found' : refusalOf(position)
              if (why !== null) refused.push({ participantId, why })
              else admitting.push({ userId: member!.userId, nodeId: position!.nodeId })
            }
            // Coming back is being admitted: the anchor and the kind of
            // person are taken again from where they stand now, because the
            // round is answerable for that from here (§32.47).
            const admitted = yield* insertParticipants(tenantId, batchId, admitting, as.userId)
            const said = reason?.trim() ?? ''
            yield* recordAdmissions(
              tenantId,
              batchId,
              admitted,
              as.userId,
              said === '' ? null : said,
            )
            if (admitted.length > 0)
              yield* announce(tenantId, batchId, [{ kind: 'roster-changed' }])
            return { readmitted: admitted.length, refused }
          }),
        ),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    }),
  }
}
