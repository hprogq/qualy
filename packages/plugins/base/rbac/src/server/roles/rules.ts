import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { grantRulesOfTenant, grantRuleTargets, lockTenant, rolePermissionCodes } from '../db.ts'
import { RoleIsSystem, RoleNotFound } from '../errors.ts'
import type { RoleBasics } from './basics.ts'
import type { RolesDeps } from './deps.ts'
import type { makeRoleEligibility } from './eligibility.ts'
import type { makeRoleLifecycle } from './lifecycle.ts'
import type { makeRolePermissions } from './permissions.ts'
import { oneRole, orgTypeOptions, roleEligibility, userTypeOptions } from './rows.ts'

// What several roles are, changed in one saving: what they carry, who may
// hold them and where, and which roles they may appoint people to.
//
// Each change is a pair that from now on holds, or no longer does. What a role
// comes to is worked out here, under the lock, from what it is at that moment,
// and then written by the same operations that change one role at a time: every
// rule they keep is kept here, and each role's change is on the record by
// itself.

interface OfRole {
  readonly roleId: string
}
interface Pairs<Pair extends OfRole> {
  readonly allow: readonly Pair[]
  readonly forbid: readonly Pair[]
}
export interface RoleRuleChanges {
  readonly permissions: Pairs<OfRole & { readonly code: string }>
  readonly userTypes: Pairs<OfRole & { readonly userTypeId: string }> & {
    /** roles that anybody may hold from now on, or no longer anybody */
    readonly everybody: readonly (OfRole & { readonly on: boolean })[]
  }
  readonly orgTypes: Pairs<OfRole & { readonly orgTypeId: string }> & {
    /** roles that may be held at whatever kind of unit there is, or no longer may */
    readonly everywhere: readonly (OfRole & { readonly on: boolean })[]
  }
  readonly appointments: Pairs<OfRole & { readonly targetRoleId: string }>
}

const rolesIn = (...lists: readonly (readonly OfRole[])[]) => [
  ...new Set(lists.flat().map(({ roleId }) => roleId)),
]

/** what a set comes to: what it held, what was added to it, without what was taken from it */
const turned = <Pair extends OfRole>(
  held: readonly string[],
  roleId: string,
  pairs: Pairs<Pair>,
  of: (pair: Pair) => string,
) => {
  const mine = (all: readonly Pair[]) => all.filter((pair) => pair.roleId === roleId).map(of)
  const gone = new Set(mine(pairs.forbid))
  return [...new Set([...held, ...mine(pairs.allow)])].filter((id) => !gone.has(id))
}

/** one half of who may hold a role: open to whatever there is, or to those named */
const policyOf = (
  was: { readonly open: boolean; readonly ids: readonly string[] },
  every: readonly { readonly id: string }[],
  now: (held: readonly string[]) => readonly string[],
  said: boolean | undefined,
) => {
  const before = was.open ? every.map(({ id }) => id) : was.ids
  const ids = now(before)
  const narrowed = before.some((id) => !ids.includes(id))
  return said === true || (said === undefined && was.open && !narrowed)
    ? ({ open: true, ids: [] } as const)
    : ({ open: false, ids } as const)
}

export const makeRoleRules = (
  deps: RolesDeps,
  { lockRole }: RoleBasics,
  { setPermissions }: ReturnType<typeof makeRolePermissions>,
  { setEligibility, setGrantableRoles }: ReturnType<typeof makeRoleEligibility>,
  { create }: Pick<ReturnType<typeof makeRoleLifecycle>, 'create'>,
) => {
  const { withDb, authorityFor, requireHeld } = deps
  const changeRules = Effect.fn('Rbac.roles.changeRules')(function* (
    tenantId: string,
    changes: RoleRuleChanges,
    actor: Principal,
  ) {
    const { permissions, userTypes, orgTypes, appointments } = changes
    const appoint = (roleId: string, pairs: RoleRuleChanges['appointments']) =>
      Effect.gen(function* () {
        const role = yield* lockRole(tenantId, roleId)
        const held = (yield* grantRuleTargets(tenantId, roleId)).map(({ id }) => id)
        yield* setGrantableRoles(
          tenantId,
          roleId,
          turned(held, roleId, pairs, (pair) => pair.targetRoleId),
          role.version,
          actor,
        )
      })
    yield* withDb(
      transaction(
        Effect.gen(function* () {
          yield* lockTenant(tenantId)
          // An appointment is taken away before the permission it stood on,
          // and made after it; and a pair turned round is one change to
          // whoever makes it, which adding first would make a circle of.
          for (const roleId of rolesIn(appointments.forbid)) {
            yield* appoint(roleId, { allow: [], forbid: appointments.forbid })
          }
          const active = authorityFor(actor).catalog()
          for (const roleId of rolesIn(permissions.allow, permissions.forbid)) {
            const role = yield* lockRole(tenantId, roleId)
            const held = yield* rolePermissionCodes(tenantId, roleId)
            yield* setPermissions(
              tenantId,
              roleId,
              turned(
                held.filter((code) => active.has(code)),
                roleId,
                permissions,
                (pair) => pair.code,
              ),
              role.version,
              actor,
            )
          }
          const people = yield* userTypeOptions(tenantId)
          const places = yield* orgTypeOptions(tenantId)
          for (const roleId of rolesIn(
            userTypes.allow,
            userTypes.forbid,
            userTypes.everybody,
            orgTypes.allow,
            orgTypes.forbid,
            orgTypes.everywhere,
          )) {
            const role = yield* oneRole(tenantId, roleId)
            if (!role) return yield* new RoleNotFound()
            const was = yield* roleEligibility(tenantId, roleId)
            const said = (all: readonly (OfRole & { readonly on: boolean })[]) =>
              all.findLast((one) => one.roleId === roleId)?.on
            const holders = policyOf(
              { open: was.eligibilityMode === 'unrestricted', ids: was.userTypeIds },
              people,
              (held) => turned(held, roleId, userTypes, (pair) => pair.userTypeId),
              said(userTypes.everybody),
            )
            const anchors = policyOf(
              { open: was.anchorMode === 'unrestricted', ids: was.orgTypeIds },
              places,
              (held) => turned(held, roleId, orgTypes, (pair) => pair.orgTypeId),
              said(orgTypes.everywhere),
            )
            yield* setEligibility(
              tenantId,
              roleId,
              {
                holderPolicy: holders.open
                  ? { mode: 'unrestricted' }
                  : { mode: 'allow-list', userTypeIds: holders.ids },
                anchorPolicy:
                  was.anchorMode === null
                    ? null
                    : anchors.open
                      ? { mode: 'unrestricted' }
                      : { mode: 'allow-list', orgTypeIds: anchors.ids },
              },
              role.version,
              actor,
            )
          }
          for (const roleId of rolesIn(appointments.allow)) {
            yield* appoint(roleId, { allow: appointments.allow, forbid: [] })
          }
        }),
      ),
    ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
  })

  return {
    changeRules,

    /**
     * A new role that starts from another: with what that one carries, or with
     * everything it is - who may hold it and where, whom it may appoint, and
     * who may appoint it. Who holds it is not among that. It is a draft like
     * any other, and is asked for what defining those permissions asks.
     */
    createLike: Effect.fn('Rbac.roles.createLike')(function* (
      tenantId: string,
      input: {
        readonly code: string
        readonly name: string
        readonly description?: string | undefined
        readonly like: { readonly roleId: string; readonly whole: boolean }
      },
      actor: Principal,
    ) {
      const { like, code, name, description } = input
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            yield* lockTenant(tenantId)
            const source = yield* oneRole(tenantId, like.roleId)
            if (!source) return yield* new RoleNotFound()
            // the one that carries everything is carried by what it is, and
            // there is no second of it
            if (source.permissionMode === 'all-active') return yield* new RoleIsSystem()
            const roleId = yield* create(
              tenantId,
              {
                code,
                name,
                kind: source.kind,
                ...(description === undefined ? {} : { description }),
              },
              actor,
            )
            const active = authorityFor(actor).catalog()
            const codes = (yield* rolePermissionCodes(tenantId, source.id)).filter((one) =>
              active.has(one),
            )
            const was = yield* roleEligibility(tenantId, source.id)
            // which roles appoint which is a say of its own, and without it
            // the copy begins with none
            const appoints =
              like.whole &&
              (yield* requireHeld(actor, 'iam.role.appointment.manage').pipe(
                Effect.as(true),
                Effect.catchTag('ACCESS_DENIED', () => Effect.succeed(false)),
              ))
            const edges = appoints ? yield* grantRulesOfTenant(tenantId) : []
            const none = { allow: [], forbid: [] }
            yield* changeRules(
              tenantId,
              {
                permissions: { ...none, allow: codes.map((one) => ({ roleId, code: one })) },
                userTypes: {
                  ...none,
                  allow: like.whole
                    ? was.userTypeIds.map((userTypeId) => ({ roleId, userTypeId }))
                    : [],
                  everybody:
                    like.whole && was.eligibilityMode === 'unrestricted'
                      ? [{ roleId, on: true }]
                      : [],
                },
                orgTypes: {
                  ...none,
                  allow: like.whole
                    ? was.orgTypeIds.map((orgTypeId) => ({ roleId, orgTypeId }))
                    : [],
                  everywhere:
                    like.whole && was.anchorMode === 'unrestricted' ? [{ roleId, on: true }] : [],
                },
                appointments: {
                  ...none,
                  allow: edges.flatMap(({ granterRoleId, targetRoleId }) =>
                    granterRoleId === source.id
                      ? [{ roleId, targetRoleId }]
                      : targetRoleId === source.id
                        ? [{ roleId: granterRoleId, targetRoleId: roleId }]
                        : [],
                  ),
                },
              },
              actor,
            ).pipe(
              // of a draft nobody holds, made a statement ago from a role that
              // stands, these say that this function is wrong
              Effect.catchTag(
                [
                  'GRANT_STRANDED',
                  'LAST_ADMINISTRATOR',
                  'PERMISSION_NOT_FOUND',
                  'ROLE_ANCHOR_MISMATCH',
                  'ROLE_APPOINTMENT_INVALID',
                  'ROLE_INCOMPLETE',
                  'ROLE_NEEDS_ELIGIBILITY',
                  'ROLE_ORG_TYPE_NOT_FOUND',
                  'ROLE_TARGET_MISMATCH',
                  'ROLE_USER_TYPE_NOT_FOUND',
                  'ROLE_VERSION_CONFLICT',
                ],
                Effect.die,
              ),
            )
            return roleId
          }),
        ),
      ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    }),
  }
}
