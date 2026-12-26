import { Clock, Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { ApplicableAssignment } from '@qualy/rbac-contract/effect'
import { rosterAnchors } from '../batch/db.ts'
import { BATCH_STAFF_CODES, EXPLICIT_ONLY_STAFF_CODES } from '../permissions.ts'
import { BATCH_MANAGE } from '../server/configuration-access.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import { reachableNodeNames, reviewMembershipNodes } from '../units/db.ts'
import { acceptAccessSources, allActiveRoleIds } from './db.ts'
import { acceptedSources, assignmentDates, denialsOf } from './holdings-db.ts'
import { effectiveOf, holdingsOf, type LiveAssignment } from './holdings.ts'

// Who may work on a round, worked out from the appointments behind it.

export const batchResource = (batchId: string) => ({
  namespace: 'assessment',
  type: 'batch',
  id: batchId,
})

const UNDATED = { granted: { at: 0, by: null }, validUntil: null, carried: {} } as const

/**
 * Accepting assignments into a batch: the whole acceptance boundary in one
 * place, used at creation and at every synchronisation afterwards.
 */
export const acceptAssignments = (
  tenantId: string,
  batchId: string,
  assignments: readonly ApplicableAssignment[],
  origin: 'inherited' | 'explicit',
  actorId: string | null,
) =>
  acceptAccessSources({
    tenantId,
    batchId,
    origin,
    acceptedBy: actorId,
    sources: assignments.map(({ assignmentId, userId, codes }) => ({
      roleAssignmentId: assignmentId,
      subjectId: userId,
      permissions: codes,
    })),
  })

export const makeAccessReading = ({ withDb, rbac }: ServiceContext) => {
  /**
   * Every assignment the tenant currently has that could work on this batch.
   *
   * Asked of rbac rather than answered here: who holds what, where, is the
   * tenant's question, and a second implementation of it in this plugin would
   * be a second authorization system that agrees until the day one is edited.
   * Assignments confined to this batch come back too - somebody drafted in for
   * this round is an ordinary assignment that happens to name it.
   *
   * What one person may do is asked at every door of the round, and only
   * theirs are read for it: everybody's, to keep one of them, was the slowest
   * thing most of its pages did.
   */
  const applicableAssignments = (tenantId: string, batchId: string, userId?: string) =>
    Effect.gen(function* () {
      const [anchors, membershipNodes] = yield* Effect.all([
        dieQuery(withDb(rosterAnchors(tenantId, batchId))),
        dieQuery(withDb(reviewMembershipNodes(tenantId, batchId))),
      ])
      // Reviewing is exact stage membership, independent of coverage. A
      // self-only appointment at a major must not be declared lapsed merely
      // because every participant is placed in a class below that major.
      // Other staff permissions retain their ordinary scope intersection.
      const [scoped, reviewing] = yield* Effect.all([
        rbac.listApplicableAssignments({
          tenantId,
          codes: BATCH_STAFF_CODES.filter((code) => code !== 'assessment.review.process'),
          nodeIds: anchors,
          resource: batchResource(batchId),
          ...(userId === undefined ? {} : { userId }),
        }),
        rbac.listApplicableAssignments({
          tenantId,
          codes: ['assessment.review.process'],
          nodeIds: membershipNodes,
          resource: batchResource(batchId),
          ...(userId === undefined ? {} : { userId }),
        }),
      ])
      const exact = new Set(membershipNodes)
      const assignments = new Map<string, ApplicableAssignment>()
      for (const assignment of [
        ...scoped,
        ...reviewing.filter((row) => row.orgNodeId === null || exact.has(row.orgNodeId)),
      ]) {
        const previous = assignments.get(assignment.assignmentId)
        assignments.set(
          assignment.assignmentId,
          previous === undefined
            ? assignment
            : {
                ...previous,
                codes: [...new Set([...previous.codes, ...assignment.codes])].sort(),
              },
        )
      }
      return yield* bringable(tenantId, [...assignments.values()])
    })

  /**
   * What each assignment can bring into a batch: the staff codes it carries,
   * less those a role holding every permission by its mode does not carry
   * without naming them. Asked at creation and at every synchronisation, so
   * acceptance and its preview agree.
   */
  const bringable = (tenantId: string, assignments: readonly ApplicableAssignment[]) =>
    Effect.gen(function* () {
      const everything = yield* dieQuery(
        withDb(
          allActiveRoleIds(
            tenantId,
            assignments.map((assignment) => assignment.roleId),
          ),
        ),
      )
      return assignments.flatMap((assignment) => {
        if (!everything.has(assignment.roleId)) return [assignment]
        const codes = assignment.codes.filter((code) => !EXPLICIT_ONLY_STAFF_CODES.includes(code))
        return codes.length === 0 ? [] : [{ ...assignment, codes }]
      })
    })

  /** the same, with since when each of them stands and its role carries what it does */
  const liveAssignments = Effect.fn('Assessment.liveAssignments')(function* (
    tenantId: string,
    batchId: string,
  ) {
    const assignments = yield* applicableAssignments(tenantId, batchId)
    const dates = yield* dieQuery(
      withDb(
        assignmentDates(
          tenantId,
          assignments.map(({ assignmentId }) => assignmentId),
        ),
      ),
    )
    return assignments.map((assignment): LiveAssignment => ({
      ...assignment,
      ...(dates.get(assignment.assignmentId) ?? UNDATED),
    }))
  })

  /**
   * The names of the units staff sources are anchored at, as one reader may
   * read them.
   *
   * Only the units the reader manages are named, as everywhere else this
   * plugin shows a unit to a round's administrator (a placement's lineage,
   * an import's selection): a college administrator does not learn the
   * names of the units a school-wide role or another college's appointment
   * hangs from. A unit left unnamed still has its id, so a screen can tell
   * "somewhere you do not manage" from "the whole tenant".
   */
  const namedFor = Effect.fn('Assessment.namedFor')(function* (
    tenantId: string,
    as: Principal,
    nodeIds: readonly (string | null)[],
  ) {
    const anchors = [...new Set(nodeIds.filter((id): id is string => id !== null))]
    const held = anchors.length === 0 ? null : yield* rbac.listAuthorizedScope(as, BATCH_MANAGE)
    const names =
      held === null
        ? new Map<string, string>()
        : yield* dieQuery(withDb(reachableNodeNames(tenantId, anchors, held)))
    return (nodeId: string | null) => (nodeId === null ? null : (names.get(nodeId) ?? null))
  })

  /**
   * What one person may do in this batch, before the phase gate narrows it.
   *
   * Participants are not here: being on the roster is what their capabilities
   * are made of, and five hundred students times five permissions would be two
   * and a half thousand rows saying it again.
   */
  const batchAuthority = Effect.fn('Assessment.batchAuthority')(function* (
    tenantId: string,
    batchId: string,
    userId: string,
  ) {
    const [sources, denials, assignments] = yield* Effect.all([
      dieQuery(withDb(acceptedSources(tenantId, batchId, [userId]))),
      dieQuery(withDb(denialsOf(tenantId, batchId, [userId]))),
      applicableAssignments(tenantId, batchId, userId),
    ])
    // what is offered and not taken counts for nothing, so when it was offered is not asked
    const holdings = holdingsOf({
      sources,
      live: assignments.map((assignment) => ({ ...assignment, ...UNDATED })),
      refusals: [],
      now: yield* Clock.currentTimeMillis,
    })
    return effectiveOf(holdings, denials).get(userId) ?? new Set<string>()
  })

  return {
    applicableAssignments,
    liveAssignments,
    bringable,
    namedFor,
    batchAuthority,
  }
}

export type AccessReading = ReturnType<typeof makeAccessReading>
