import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { ApplicableAssignment } from '@qualy/rbac-contract/effect'
import { ACCESS_LAPSES, ACCESS_STANDINGS } from '../api/access.ts'
import { rosterAnchors } from '../batch/db.ts'
import { BATCH_STAFF_CODES, EXPLICIT_ONLY_STAFF_CODES } from '../permissions.ts'
import { BATCH_MANAGE } from '../server/configuration-access.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import { reachableNodeNames, reviewMembershipNodes } from '../units/db.ts'
import { acceptAccessSource, accessDenies, accessSources, allActiveRoleIds, namesOf } from './db.ts'

// Who may work on a round, worked out from the appointments behind it.

/** one accepted assignment, as the access page reads it */
export interface AccessSourceView {
  readonly sourceId: string
  readonly assignmentId: string
  readonly userId: string
  readonly displayName: string
  readonly businessNo: string | null
  readonly roleId: string
  readonly roleName: string
  readonly origin: 'inherited' | 'explicit'
  readonly orgNodeId: string | null
  /**
   * The unit it is anchored at, by name: null for a tenant-wide assignment,
   * and for a unit outside what the reader manages (see `namedFor`)
   */
  readonly orgNodeName: string | null
  readonly coverage: 'self' | 'subtree' | null
  /** the ceiling this batch accepted */
  readonly accepted: readonly string[]
  /** of those, what the assignment still carries */
  readonly current: readonly string[]
  /** whether the assignment itself is still in force */
  readonly active: boolean
  /** why it grants nothing any more; null while it is active */
  readonly lapse: AccessLapse | null
}

/** why an accepted assignment grants nothing any more */
export type AccessLapse = (typeof ACCESS_LAPSES)[number]

/** what one person may do in this batch, and why */
export interface AccessSubject {
  readonly userId: string
  readonly displayName: string
  readonly businessNo: string | null
  readonly sources: readonly AccessSourceView[]
  /** this batch's own refusals, whichever source offered the capability */
  readonly denied: readonly string[]
  /** what is left: (accepted ∩ current) − denied, before the phase gate */
  readonly effective: readonly string[]
}

export interface BatchAccess {
  readonly staff: readonly AccessSubject[]
}

/** one accepted assignment, as one reader sees it */
export interface AccessSourceSeen extends AccessSourceView {
  /**
   * Whether this reader may take it off the round: only an appointment the
   * round made itself, on somebody else's row, and only one the reader could
   * have made - `removeStaff`'s own questions, rbac's answered through the
   * same judgement its revocation runs.
   */
  readonly removable: boolean
}

/** the same, as one reader sees it: every row says whether it is theirs to change */
export interface BatchAccessView {
  readonly staff: readonly (Omit<AccessSubject, 'sources'> & {
    readonly sources: readonly AccessSourceSeen[]
    readonly manageable: boolean
  })[]
}

/** a facet of the staff page: some capability in force, a lapsed source, a withholding */
export type AccessStanding = (typeof ACCESS_STANDINGS)[number]

export const batchResource = (batchId: string) => ({
  namespace: 'assessment',
  type: 'batch',
  id: batchId,
})

/**
 * Why a source that no longer comes back from rbac grants nothing: its
 * assignment was withdrawn or ran out, and otherwise it stands but is not
 * one this batch can take any more.
 */
export const lapseOf = (source: { revoked: boolean; expired: boolean }): AccessLapse =>
  source.revoked ? 'revoked' : source.expired ? 'expired' : 'inapplicable'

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
  Effect.forEach(assignments, (assignment) =>
    acceptAccessSource({
      tenantId,
      batchId,
      roleAssignmentId: assignment.assignmentId,
      subjectId: assignment.userId,
      origin,
      permissions: assignment.codes,
      acceptedBy: actorId,
    }),
  )

export const makeAccessReading = ({ withDb, rbac }: ServiceContext) => {
  /**
   * Every assignment the tenant currently has that could work on this batch.
   *
   * Asked of rbac rather than answered here: who holds what, where, is the
   * tenant's question, and a second implementation of it in this plugin would
   * be a second authorization system that agrees until the day one is edited.
   * Assignments confined to this batch come back too - somebody drafted in for
   * this round is an ordinary assignment that happens to name it.
   */
  const applicableAssignments = (tenantId: string, batchId: string) =>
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
        }),
        rbac.listApplicableAssignments({
          tenantId,
          codes: ['assessment.review.process'],
          nodeIds: membershipNodes,
          resource: batchResource(batchId),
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

  /**
   * Who may work on this batch, and what is left of it.
   *
   *   what the assignment still carries  ∩  what this batch accepted  −  denies
   *
   * The first term is why withdrawing a role takes effect everywhere at once;
   * the second is why granting one does not. Nothing here consults the phase:
   * that narrows what may be done today, not who may do it at all.
   */
  const readAccess = Effect.fn('Assessment.readAccess')(function* (
    tenantId: string,
    batchId: string,
    subjectIds?: readonly string[],
  ) {
    const [sources, denies, assignments] = yield* Effect.all([
      dieQuery(withDb(accessSources(tenantId, batchId, subjectIds))),
      dieQuery(withDb(accessDenies(tenantId, batchId))),
      applicableAssignments(tenantId, batchId),
    ])
    const live = new Map(assignments.map((row) => [row.assignmentId, row]))
    const names = new Map(
      (yield* dieQuery(
        withDb(namesOf(tenantId, [...new Set(sources.map((row) => row.subjectId))])),
      )).map((row) => [row.id, row]),
    )
    const deniedOf = (userId: string) =>
      denies.filter((row) => row.subjectId === userId).map((row) => row.permissionCode)

    const bySubject = new Map<string, AccessSourceView[]>()
    for (const source of sources) {
      const assignment = live.get(source.roleAssignmentId)
      // the role and unit come from the assignment's own record, which
      // outlives it: a source that lapsed still says what it was
      const view: AccessSourceView = {
        sourceId: source.id,
        assignmentId: source.roleAssignmentId,
        userId: source.subjectId,
        displayName: names.get(source.subjectId)?.displayName ?? '',
        businessNo: names.get(source.subjectId)?.businessNo ?? null,
        roleId: assignment?.roleId ?? source.roleId ?? '',
        roleName: assignment?.roleName ?? source.roleName ?? '',
        origin: source.origin,
        orgNodeId: assignment?.orgNodeId ?? source.orgNodeId,
        // named where a reader is shown it, by what that reader manages
        orgNodeName: null,
        coverage: assignment?.coverage ?? source.coverage,
        accepted: source.accepted,
        current: source.accepted.filter((code) => assignment?.codes.includes(code) === true),
        active: assignment !== undefined,
        lapse: assignment !== undefined ? null : lapseOf(source),
      }
      bySubject.set(source.subjectId, [...(bySubject.get(source.subjectId) ?? []), view])
    }

    return {
      staff: [...bySubject.entries()].map(([userId, views]): AccessSubject => {
        const denied = [...new Set(deniedOf(userId))].sort()
        const offered = new Set(views.flatMap((view) => view.current))
        return {
          userId,
          displayName: views[0]!.displayName,
          businessNo: views[0]!.businessNo,
          sources: views,
          denied,
          effective: [...offered].filter((code) => !denied.includes(code)).sort(),
        }
      }),
    }
  })

  /**
   * The same list, with each row saying whether this reader may change it.
   *
   * Nobody edits their own standing: an administrator who can withdraw their
   * own authority can lock themselves out of the batch they are responsible
   * for, with nobody left to undo it. And an appointment goes back only with
   * the authority it would take to make it (ruled 2026-09-25), which rbac
   * answers for the lot at once through the judgement its revocation runs.
   * The server refuses both as well - this is so nobody is offered a button
   * that answers with a refusal.
   */
  const asSeenBy = Effect.fn('Assessment.asSeenBy')(function* (
    tenantId: string,
    batchId: string,
    access: BatchAccess,
    as: Principal,
  ) {
    const others = access.staff.filter((subject) => subject.userId !== as.userId)
    const appointed = others.flatMap((subject) =>
      subject.sources
        .filter((source) => source.origin === 'explicit')
        .map((source) => source.assignmentId),
    )
    const revocable =
      appointed.length === 0
        ? new Set<string>()
        : yield* rbac.mayRevokeAssignments({
            tenantId,
            actor: as,
            resource: batchResource(batchId),
            assignmentIds: appointed,
          })
    const unitName = yield* namedFor(
      tenantId,
      as,
      access.staff.flatMap((subject) => subject.sources.map((source) => source.orgNodeId)),
    )
    const view: BatchAccessView = {
      staff: access.staff.map((subject) => {
        const manageable = subject.userId !== as.userId
        return {
          ...subject,
          manageable,
          sources: subject.sources.map((source) => ({
            ...source,
            orgNodeName: unitName(source.orgNodeId),
            removable:
              manageable && source.origin === 'explicit' && revocable.has(source.assignmentId),
          })),
        }
      }),
    }
    return view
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
    const access = yield* readAccess(tenantId, batchId, [userId])
    const subject = access.staff.find((row) => row.userId === userId)
    return new Set(subject?.effective ?? [])
  })

  return {
    applicableAssignments,
    bringable,
    readAccess,
    asSeenBy,
    namedFor,
    batchAuthority,
  }
}

export type AccessReading = ReturnType<typeof makeAccessReading>
