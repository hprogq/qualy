import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { namesOf } from '../access/db.ts'
import { type BatchNotFound, ParticipantNotFound } from '../errors.ts'
import { reviewersAt } from '../review/reviewers-db.ts'
import { BATCH_MANAGE } from '../server/configuration-access.ts'
import { dieQuery } from '../server/context.ts'
import { unitNames } from '../units/db.ts'
import type { RosterAsking, RosterDeps } from './asking.ts'
import { actsOnMember } from './changes-db.ts'
import { movesNamed, type PlacementMove } from './changes.ts'
import { userTypeNames } from './db.ts'
import type { ParticipantEventKind } from './kinds.ts'
import { claimsWithReviewers, memberFacts } from './member-db.ts'
import { movedPeople } from './placement-db.ts'
import { type PlacementDifference, placementDifferences } from './placements.ts'
import { type RosterRow, rosterRowsOf } from './table-db.ts'

// Everything the roster says of one person: who and where they are, how they
// came onto it, and whom each of their claims that is out may be waiting for.

/** one line of the record of somebody's standing on the roster */
export interface MemberAct {
  readonly id: string
  readonly kind: ParticipantEventKind
  readonly at: number
  readonly byId: string | null
  readonly byName: string | null
  readonly reason: string | null
  /** they were added with everybody of their unit */
  readonly byUnit: boolean
  readonly move: PlacementMove | null
}

export interface RosterMember extends Omit<RosterRow, 'unitId' | 'unitName' | 'userTypeId'> {
  /** the units they stand under, from the root down to their own */
  readonly units: readonly { readonly id: string; readonly name: string | null }[]
  readonly userType: { readonly id: string; readonly name: string | null }
  /** when they were taken off the roster, by whom and why; null while they are on it */
  readonly removed: {
    readonly at: number
    readonly byName: string | null
    readonly reason: string | null
  } | null
  /** whether the reader opens their claims, or reads their account alone */
  readonly opensClaims: boolean
  /** where the organization has them by now, for whoever runs the round to decide about */
  readonly moved: PlacementDifference | null
  /** who may judge each claim of theirs that waits for a reviewer */
  readonly reviewers: readonly { readonly entryId: string; readonly names: readonly string[] }[]
  readonly record: readonly MemberAct[]
}

export interface MemberMethods {
  /**
   * One person of the round, by the membership row's own id, also after they
   * were taken off its roster. The same door as the list they stand in; an
   * id naming nobody and one out of reach are refused alike.
   */
  readonly getParticipant: (
    tenantId: string,
    batchId: string,
    participantId: string,
    as: Principal,
  ) => Effect.Effect<RosterMember, BatchNotFound | ParticipantNotFound | AccessDenied>
}

export const makeMemberMethods = (
  {
    withDb,
    rbac,
    authority: { requireAccountReach },
  }: Pick<RosterDeps, 'withDb' | 'rbac' | 'authority'>,
  { readerOf, runs }: RosterAsking,
): MemberMethods => {
  /** the people each claim that is out may be waiting for: asked once for each step of each kind */
  const reviewersOf = Effect.fnUntraced(function* (
    tenantId: string,
    batchId: string,
    participantId: string,
  ) {
    const waiting = yield* claimsWithReviewers(tenantId, participantId)
    const asked = new Map<string, readonly string[]>()
    const whom: { entryId: string; ids: readonly string[] }[] = []
    for (const round of waiting) {
      // on the way of an appeal whoever judged an earlier step of the round
      // may not judge again, so that is asked round by round
      const again = round.onRoute === 'escalation'
      const key = `${round.atNode}:${round.byRoles.toSorted().join()}:${round.filedBy}:${again ? round.roundId : ''}`
      const ids =
        asked.get(key) ??
        (yield* reviewersAt({
          tenantId,
          batchId,
          nodeId: round.atNode,
          roleIds: round.byRoles,
          subjectUserId: round.subject,
          actorId: round.filedBy,
          ...(again ? { excludeJudgedOfInstanceId: round.roundId } : {}),
        }))
      asked.set(key, ids)
      whom.push({ entryId: round.claimId, ids })
    }
    const names = new Map(
      (yield* namesOf(tenantId, [...new Set(whom.flatMap(({ ids }) => ids))])).map(
        ({ id, displayName }) => [id, displayName],
      ),
    )
    return whom.map(({ entryId, ids }) => ({
      entryId,
      names: ids.flatMap((id) => names.get(id) ?? []).toSorted((a, b) => a.localeCompare(b, 'zh')),
    }))
  })

  return {
    getParticipant: Effect.fn('Assessment.getParticipant')(
      function* (tenantId, batchId, participantId, as) {
        const { scope } = yield* readerOf(tenantId, batchId, as)
        const reading = yield* requireAccountReach(as, tenantId, batchId, participantId)
        const held = (yield* runs(tenantId, batchId, as))
          ? yield* rbac.listAuthorizedScope(as, BATCH_MANAGE)
          : null
        const member = yield* dieQuery(
          withDb(
            transaction(
              Effect.gen(function* () {
                const facts = yield* memberFacts(tenantId, batchId, participantId)
                const row = (yield* rosterRowsOf(tenantId, batchId, [participantId])).get(
                  participantId,
                )
                if (facts === null || row === undefined) return null
                const names = yield* unitNames(tenantId, facts.unitIds)
                const types = yield* userTypeNames(tenantId, [facts.userTypeId])
                const acts = yield* actsOnMember(scope, participantId)
                const moves = yield* movesNamed(
                  tenantId,
                  acts.map(({ moved }) => moved),
                )
                const moved =
                  held === null || !facts.onRoster
                    ? []
                    : yield* movedPeople(
                        { tenantId, batchId, reach: undefined, search: '', named: [], numbers: [] },
                        null,
                        held,
                        [participantId],
                      )
                const [difference] =
                  held === null || moved.length === 0
                    ? []
                    : yield* placementDifferences(tenantId, batchId, moved, held)
                const { unitId: _, unitName: __, userTypeId: ___, ...said } = row
                return {
                  ...said,
                  units: facts.unitIds.map((id) => ({ id, name: names.get(id) ?? null })),
                  userType: { id: facts.userTypeId, name: types.get(facts.userTypeId) ?? null },
                  removed: facts.removed,
                  opensClaims: reading === 'whole',
                  moved: difference ?? null,
                  reviewers:
                    reading === 'whole' ? yield* reviewersOf(tenantId, batchId, participantId) : [],
                  record: acts.map(
                    ({ id, kind, occurredAt, byId, byName, reason, byUnit }, at): MemberAct => ({
                      id,
                      kind,
                      at: occurredAt,
                      byId,
                      byName,
                      reason,
                      byUnit,
                      move: moves[at] ?? null,
                    }),
                  ),
                } satisfies RosterMember
              }),
              { isolation: 'repeatable read', readOnly: true },
            ),
          ),
        )
        if (member === null) return yield* new ParticipantNotFound()
        return member
      },
    ),
  }
}
