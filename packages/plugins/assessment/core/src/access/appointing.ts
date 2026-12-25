import { Clock, Effect } from 'effect'
import { type Orm, type QueryFailed, transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied, GrantRefusal } from '@qualy/rbac-contract/effect'
import type { BatchAuthority } from '../batch/authority.ts'
import { AccessInvalid, type BatchNotFound, BatchReadOnly } from '../errors.ts'
import { BATCH_STAFF_CODES } from '../permissions.ts'
import { peopleChosen } from '../roster/candidates-db.ts'
import type { ChosenPeople } from '../roster/chosen.ts'
import { BATCH_MANAGE } from '../server/configuration-access.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import { orgTypesNamed, placedUnits } from '../units/db.ts'
import {
  acceptAccessSources,
  dropAccessSources,
  dropRenewedSources,
  repointSources,
  turnOff,
} from './db.ts'
import { appointmentsChosen, type ChosenAppointments, isNamed } from './choosing.ts'
import { changedBy, type Duty, emptiedBy, REVIEW } from './duties.ts'
import type { Holding } from './holdings.ts'
import { staffPeople, type StaffPerson } from './holdings-db.ts'
import { batchResource } from './reading.ts'
import type { Staff } from './staff.ts'

// Bringing people in for this round alone: an ordinary role assignment that is
// confined to the round, accepted into it as it is made (§32.45).
//
// Everybody can be given the role at the same units, or each at a unit of
// their own - every class its own reviewer, in one go. What they hold already
// is left as it is, and whoever cannot be given it is named with why; the
// question and the act are the same working out, asked again under the lock.

/**
 * How many appointments one act may make. Each is written in one transaction,
 * so that half a request never stands, and holds the tenant's roles still
 * while it is; this is far above what naming people over the units of a round
 * comes to.
 */
export const MAX_APPOINTMENTS = 2000

export interface Appointing {
  readonly who: ChosenPeople
  readonly roleId: string
  /** each at their own unit of a kind, or everybody at these */
  readonly at:
    | { readonly kind: 'own'; readonly orgTypeId: string }
    | { readonly kind: 'named'; readonly unitIds: readonly string[] }
  readonly validUntil: number | null
  readonly note: string | null
  /** whose review work they take over: that person stops reviewing in this round as they begin */
  readonly from: string | null
}

export interface Pair {
  readonly userId: string
  readonly unitId: string
}

/** what giving it would come to */
export interface AppointmentPlan {
  readonly making: readonly Pair[]
  /** held there already, so there is nothing to give */
  readonly standing: readonly Pair[]
  /** in no unit of the kind they were each to be given it at */
  readonly unplaced: readonly string[]
  readonly refused: readonly (Pair & { readonly refusal: GrantRefusal })[]
  /** the steps of review with more people to do them, or with nobody left once somebody hands over */
  readonly effects: readonly { readonly duty: Duty; readonly was: number; readonly is: number }[]
  readonly people: ReadonlyMap<string, StaffPerson>
}

export type RoleRefusal = GrantRefusal | 'beyond-batch' | null

export interface RoleOption {
  readonly id: string
  readonly name: string
  readonly codes: readonly string[]
  /** the steps of review it is a role of */
  readonly steps: readonly string[]
  /** the kinds of the round's units it may be held at */
  readonly orgTypeIds: readonly string[]
  readonly refusal: RoleRefusal
}

type Refused = BatchNotFound | BatchReadOnly | AccessInvalid | AccessDenied

/** one appointment to be made */
export interface Appointment {
  readonly userId: string
  readonly unitId: string
  readonly roleId: string
  /** what the role brings */
  readonly codes: readonly string[]
  readonly validUntil: number | null
  readonly note: string | null
}

export interface AppointingMethods {
  /** inside the transaction and the locks of whoever makes them */
  readonly appoint: (
    tenantId: string,
    batchId: string,
    appointments: readonly Appointment[],
    as: Principal,
  ) => Effect.Effect<void, AccessDenied | QueryFailed, Orm>
  readonly appointmentOptions: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<
    {
      readonly roles: readonly RoleOption[]
      readonly orgTypes: readonly { readonly id: string; readonly name: string }[]
      readonly units: Staff['units']
    },
    BatchNotFound | AccessDenied
  >
  readonly planAppointments: (
    tenantId: string,
    batchId: string,
    asked: Appointing,
    as: Principal,
  ) => Effect.Effect<AppointmentPlan & { readonly staff: Staff }, Refused>
  readonly makeAppointments: (
    tenantId: string,
    batchId: string,
    asked: Appointing,
    as: Principal,
  ) => Effect.Effect<
    { readonly made: number; readonly people: number; readonly skipped: number },
    Refused
  >
  /** the ones of a round's own that stand, given until another time */
  readonly extendAppointments: (
    tenantId: string,
    batchId: string,
    asked: { readonly appointments: ChosenAppointments; readonly validUntil: number | null },
    as: Principal,
  ) => Effect.Effect<{ readonly done: number }, Refused>
  readonly revokeAppointments: (
    tenantId: string,
    batchId: string,
    asked: { readonly appointments: ChosenAppointments },
    as: Principal,
  ) => Effect.Effect<{ readonly done: number }, Refused>
}

/** a role held at a unit and everything under it - which a unit with nothing under it here has either way */
export const reachesDown = (staff: Pick<Staff, 'units'>, { orgNodeId, coverage }: Holding) =>
  orgNodeId !== null &&
  (coverage === 'subtree' || !staff.units.some(({ parentId }) => parentId === orgNodeId))

/** the steps nobody would be left for once these are revoked */
export const emptiedByRevoking = (staff: Staff, sourceIds: readonly string[]): readonly Duty[] =>
  emptiedBy(
    staff.duties,
    staff.dutiesIf({
      holdings: staff.holdings.filter(
        ({ sourceId }) => sourceId === null || !sourceIds.includes(sourceId),
      ),
    }),
  )

export const makeAppointingMethods = (
  { withDb, rbac }: Pick<ServiceContext, 'withDb' | 'rbac'>,
  readStaff: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<Staff, never, never>,
  { requireBatchAdministration, lockManagedBatch }: BatchAuthority,
): AppointingMethods => {
  /** what the role brings, all of it something a round may hand out */
  const codesToGive = (tenantId: string, roleId: string) =>
    Effect.gen(function* () {
      const codes = yield* rbac.getRolePermissions(tenantId, roleId)
      if (codes.length === 0) return yield* new AccessInvalid({ reason: 'role-not-usable' })
      if (!codes.every((code) => (BATCH_STAFF_CODES as readonly string[]).includes(code))) {
        return yield* new AccessInvalid({ reason: 'permission-not-delegatable' })
      }
      return codes
    })

  /**
   * An appointment is the tenant's assignment, confined to this round, and the
   * round accepting what it brings today - even here the ceiling is written
   * down, so that a role which gains something next month does not widen this
   * round.
   */
  const appoint: AppointingMethods['appoint'] = Effect.fnUntraced(
    function* (tenantId, batchId, appointments, as) {
      const assignmentIds = yield* rbac.createScopedAssignments({
        tenantId,
        resource: batchResource(batchId),
        assignments: appointments.map(({ userId, unitId, roleId, validUntil }) => ({
          subjectId: userId,
          roleId,
          orgNodeId: unitId,
          includeDescendants: true,
          validUntil,
        })),
        actor: as,
      })
      yield* acceptAccessSources({
        tenantId,
        batchId,
        origin: 'explicit',
        acceptedBy: as.userId,
        sources: appointments.map(({ userId, codes, note }, n) => ({
          roleAssignmentId: assignmentIds[n]!,
          subjectId: userId,
          permissions: codes,
          note,
        })),
      })
      // one to the same place that ran out is what this one renews
      yield* dropRenewedSources({ tenantId, batchId, by: assignmentIds })
    },
  )

  const plan = Effect.fn('Assessment.planAppointments')(function* (
    tenantId: string,
    batchId: string,
    asked: Appointing,
    as: Principal,
    staff: Staff,
  ) {
    const codes = yield* codesToGive(tenantId, asked.roleId)
    const held = yield* rbac.listAuthorizedScope(as, BATCH_MANAGE)
    const userIds = yield* dieQuery(withDb(peopleChosen(tenantId, batchId, asked.who, held)))
    if (asked.at.kind === 'named') {
      const known = new Set(staff.units.map(({ id }) => id))
      // a unit the round is not in is no place to be brought into it at, or
      // staffing a round would be a way to hand out authority anywhere
      if (!asked.at.unitIds.every((id) => known.has(id))) {
        return yield* new AccessInvalid({ reason: 'node-out-of-batch' })
      }
      if (userIds.length * new Set(asked.at.unitIds).size > MAX_APPOINTMENTS) {
        return yield* new AccessInvalid({ reason: 'too-many' })
      }
    } else if (userIds.length > MAX_APPOINTMENTS) {
      return yield* new AccessInvalid({ reason: 'too-many' })
    }
    const people = yield* dieQuery(withDb(staffPeople(tenantId, userIds)))
    const unplaced: string[] = []
    const pairs: Pair[] = []
    if (asked.at.kind === 'named') {
      for (const userId of userIds) {
        for (const unitId of new Set(asked.at.unitIds)) pairs.push({ userId, unitId })
      }
    } else {
      const { orgTypeId } = asked.at
      const homes = yield* dieQuery(
        withDb(
          placedUnits(
            tenantId,
            [...people.values()].flatMap(({ unitId }) => (unitId === null ? [] : [unitId])),
            held,
          ),
        ),
      )
      const kind = staff.units
        .filter((unit) => unit.orgTypeId === orgTypeId)
        .map(({ id }) => ({ id, path: staff.places.get(id)!.path }))
      for (const userId of userIds) {
        const home = people.get(userId)?.unitId
        const path = home == null ? undefined : homes.get(home)?.path
        const own = kind.find(
          (unit) => path !== undefined && (path === unit.path || path.startsWith(`${unit.path}.`)),
        )
        if (own === undefined) unplaced.push(userId)
        else pairs.push({ userId, unitId: own.id })
      }
    }

    // held there already, by whoever gave it, with all it brings
    const has = new Set(
      staff.holdings.flatMap((holding) =>
        holding.roleId === asked.roleId &&
        reachesDown(staff, holding) &&
        (holding.origin === 'explicit'
          ? holding.validUntil === null || holding.validUntil > staff.now
          : codes.every((code) =>
              holding.codes.some((one) => one.code === code && one.standing.is === 'held'),
            ))
          ? [`${holding.userId}/${holding.orgNodeId!}`]
          : [],
      ),
    )
    const standing = pairs.filter(({ userId, unitId }) => has.has(`${userId}/${unitId}`))
    const open = pairs.filter(({ userId, unitId }) => !has.has(`${userId}/${unitId}`))
    const verdicts = yield* rbac.judgeAssignments({
      tenantId,
      actor: as,
      roleId: asked.roleId,
      pairs: open.map(({ userId, unitId }) => ({ userId, orgNodeId: unitId })),
    })
    const making = open.filter((_, index) => verdicts[index] === null)
    const refused = open.flatMap((pair, index) => {
      const refusal = verdicts[index]
      return refusal == null ? [] : [{ ...pair, refusal }]
    })

    const act = { at: staff.now, by: as.userId }
    const holdings: Holding[] = making.map(({ userId, unitId }) => ({
      assignmentId: `${userId}/${unitId}`,
      sourceId: `${userId}/${unitId}`,
      userId,
      origin: 'explicit',
      roleId: asked.roleId,
      roleName: '',
      orgNodeId: unitId,
      coverage: 'subtree',
      validUntil: asked.validUntil,
      granted: act,
      accepted: act,
      note: asked.note,
      codes: codes.map((code) => ({
        code,
        standing: { is: 'held', offered: act, accepted: act, offeredLater: false },
      })),
    }))
    const after = staff.dutiesIf({
      holdings: [...staff.holdings, ...holdings],
      ...(asked.from === null
        ? {}
        : {
            denials: [
              ...staff.denials,
              { userId: asked.from, code: REVIEW, reason: null, denied: act },
            ],
          }),
    })
    return {
      codes,
      making,
      standing,
      unplaced,
      refused,
      effects: changedBy(staff.duties, after),
      people,
    } satisfies AppointmentPlan & { codes: readonly string[] }
  })

  const checked = Effect.fn('Assessment.checkAppointing')(function* (
    asked: Pick<Appointing, 'validUntil'> & Partial<Pick<Appointing, 'from' | 'who' | 'at'>>,
    as: Principal,
  ) {
    const now = yield* Clock.currentTimeMillis
    if (asked.validUntil !== null && asked.validUntil <= now) {
      return yield* new AccessInvalid({ reason: 'expiry-in-past' })
    }
    if (asked.from === as.userId) return yield* new AccessInvalid({ reason: 'self-adjustment' })
    // refused before anything is read where it is too much as it was asked
    const named = asked.at?.kind === 'named' ? asked.at.unitIds.length : 1
    if ((asked.who?.people?.length ?? 0) * named > MAX_APPOINTMENTS) {
      return yield* new AccessInvalid({ reason: 'too-many' })
    }
  })

  /** the round's own appointments among these, on nobody's own behalf */
  const ours = Effect.fn('Assessment.ownAppointments')(function* (
    tenantId: string,
    batchId: string,
    staff: Staff,
    chosen: ChosenAppointments,
    as: Principal,
  ) {
    const all = appointmentsChosen(staff, chosen)
    if (isNamed(chosen) && all.some(({ userId }) => userId === as.userId)) {
      return yield* new AccessInvalid({ reason: 'self-adjustment' })
    }
    const others = all.filter(({ userId }) => userId !== as.userId)
    // named one by one, one that may not be ended refuses the act and is told
    // of; of everybody's, those are left standing
    const mine = isNamed(chosen)
      ? null
      : yield* rbac.mayRevokeAssignments({
          tenantId,
          actor: as,
          resource: batchResource(batchId),
          assignmentIds: others.map(({ assignmentId }) => assignmentId),
        })
    const found = mine === null ? others : others.filter((one) => mine.has(one.assignmentId))
    if (found.length === 0) return yield* new AccessInvalid({ reason: 'source-not-found' })
    if (found.length > MAX_APPOINTMENTS) return yield* new AccessInvalid({ reason: 'too-many' })
    return found
  })

  return {
    appoint,

    appointmentOptions: Effect.fn('Assessment.appointmentOptions')(
      function* (tenantId, batchId, as) {
        yield* requireBatchAdministration(tenantId, batchId, as)
        const staff = yield* readStaff(tenantId, batchId, as)
        const kinds = new Set(staff.units.map(({ orgTypeId }) => orgTypeId))
        const offered = yield* rbac.listRolesToGive({
          tenantId,
          actor: as,
          orgNodeIds: staff.units.map(({ id }) => id),
        })
        const orgTypes = yield* dieQuery(withDb(orgTypesNamed(tenantId, [...kinds])))
        const steps = new Map(staff.duties.map(({ step }) => [step.key, step]))
        return {
          units: staff.units,
          orgTypes,
          roles: offered.map((role): RoleOption => {
            const given = role.codes.filter((code) =>
              (BATCH_STAFF_CODES as readonly string[]).includes(code),
            )
            return {
              id: role.id,
              name: role.name,
              codes: given,
              steps: [
                ...new Set(
                  [...steps.values()].flatMap((step) =>
                    step.roleIds.includes(role.id) ? step.labels : [],
                  ),
                ),
              ],
              orgTypeIds: role.orgTypeIds.filter((id) => kinds.has(id)),
              refusal:
                role.allActive || given.length < role.codes.length || given.length === 0
                  ? 'beyond-batch'
                  : role.refusal,
            }
          }),
        }
      },
    ),

    planAppointments: Effect.fn('Assessment.previewAppointments')(
      function* (tenantId, batchId, asked, as) {
        yield* requireBatchAdministration(tenantId, batchId, as)
        yield* checked(asked, as)
        const staff = yield* readStaff(tenantId, batchId, as)
        return { ...(yield* plan(tenantId, batchId, asked, as, staff)), staff }
      },
    ),

    makeAppointments: Effect.fn('Assessment.makeAppointments')(
      function* (tenantId, batchId, asked, as) {
        yield* requireBatchAdministration(tenantId, batchId, as)
        yield* checked(asked, as)
        return yield* withDb(
          transaction(
            Effect.gen(function* () {
              // the lock every write on this round takes, and the tenant's
              // after it: the role is read as it is given
              const locked = yield* lockManagedBatch(tenantId, batchId, as)
              if (locked.status === 'archived') return yield* new BatchReadOnly()
              const staff = yield* readStaff(tenantId, batchId, as)
              const { codes, making, standing, unplaced, refused } = yield* plan(
                tenantId,
                batchId,
                asked,
                as,
                staff,
              )
              if (making.length === 0) {
                return yield* new AccessInvalid({
                  reason:
                    refused.length + unplaced.length > 0
                      ? 'nobody-eligible'
                      : standing.length > 0
                        ? 'already-staffed'
                        : 'nothing-left',
                })
              }
              const { roleId, validUntil, note } = asked
              yield* appoint(
                tenantId,
                batchId,
                making.map((pair) => ({ ...pair, roleId, codes, validUntil, note })),
                as,
              )
              if (asked.from !== null) {
                yield* turnOff({
                  tenantId,
                  batchId,
                  off: [{ whose: asked.from, code: REVIEW }],
                  reason: asked.note,
                  by: as.userId,
                })
              }
              return {
                made: making.length,
                people: new Set(making.map(({ userId }) => userId)).size,
                skipped: standing.length + unplaced.length + refused.length,
              }
            }),
          ),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
      },
    ),

    extendAppointments: Effect.fn('Assessment.extendAppointments')(
      function* (tenantId, batchId, asked, as) {
        yield* requireBatchAdministration(tenantId, batchId, as)
        yield* checked(asked, as)
        return yield* withDb(
          transaction(
            Effect.gen(function* () {
              const locked = yield* lockManagedBatch(tenantId, batchId, as)
              if (locked.status === 'archived') return yield* new BatchReadOnly()
              const staff = yield* readStaff(tenantId, batchId, as)
              const found = yield* ours(tenantId, batchId, staff, asked.appointments, as)
              const due = found.filter(({ validUntil }) => validUntil !== asked.validUntil)
              // what an assignment covers and for how long is part of what it
              // is (§32.45): another time is another assignment, and the
              // round's record of it stands for the one there is now
              yield* rbac.revokeAssignments({
                tenantId,
                assignmentIds: due.map(({ assignmentId }) => assignmentId),
                resource: batchResource(batchId),
                actor: as,
                authority: 'appointment',
              })
              const assignmentIds = yield* rbac.createScopedAssignments({
                tenantId,
                resource: batchResource(batchId),
                assignments: due.map(({ userId, roleId, orgNodeId, coverage }) => ({
                  subjectId: userId,
                  roleId,
                  orgNodeId: orgNodeId!,
                  includeDescendants: coverage === 'subtree',
                  validUntil: asked.validUntil,
                })),
                actor: as,
              })
              yield* repointSources(
                tenantId,
                due.map(({ sourceId }, n) => ({ sourceId, roleAssignmentId: assignmentIds[n]! })),
              )
              return { done: due.length }
            }),
          ),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
      },
    ),

    revokeAppointments: Effect.fn('Assessment.revokeAppointments')(
      function* (tenantId, batchId, asked, as) {
        yield* requireBatchAdministration(tenantId, batchId, as)
        return yield* withDb(
          transaction(
            Effect.gen(function* () {
              // open on a closed round too: it only narrows, and an
              // appointment this round made can be revoked nowhere else
              yield* lockManagedBatch(tenantId, batchId, as)
              const staff = yield* readStaff(tenantId, batchId, as)
              const found = yield* ours(tenantId, batchId, staff, asked.appointments, as)
              // taking somebody off the job asks what giving it did: whoever
              // may not appoint the office there may not empty it either
              yield* rbac.revokeAssignments({
                tenantId,
                assignmentIds: found.map(({ assignmentId }) => assignmentId),
                resource: batchResource(batchId),
                actor: as,
                authority: 'appointment',
              })
              yield* dropAccessSources(
                tenantId,
                found.map(({ sourceId }) => sourceId),
              )
              return { done: found.length }
            }),
          ),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
      },
    ),
  }
}
