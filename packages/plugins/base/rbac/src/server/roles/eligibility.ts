import { Effect } from 'effect'
import type { AuditChange } from '@qualy/audit-contract/action'
import { sql } from 'kysely'
import type { Principal } from '@qualy/rbac-contract'
import { RoleAppointmentUpdated, RoleEligibilityUpdated } from '../../actions.ts'
import {
  admitsOrgType,
  admitsUserType,
  appointmentCycleExists,
  db,
  grantRuleSources,
  grantRuleTargets,
  inForce,
  replaceGrantRuleTargets,
  rolePermissionCodes,
  rolesForAppointment,
} from '../db.ts'
import {
  GrantStranded,
  RoleAnchorMismatch,
  RoleAppointmentInvalid,
  RoleIsSystem,
  RoleNeedsEligibility,
  RoleNotFound,
  RoleOrgTypeNotFound,
  RoleUserTypeNotFound,
} from '../errors.ts'
import { assertMayDefineRole } from '../escalation.ts'
import type { RoleBasics } from './basics.ts'
import type { RolesDeps } from './deps.ts'
import {
  addAllowedOrgTypes,
  addAllowedUserTypes,
  type AnchorPolicy,
  bumpRole,
  countOrgTypes,
  countUserTypes,
  type HolderPolicy,
  oneRole,
  orgTypeOptions,
  pruneAllowedOrgTypes,
  pruneAllowedUserTypes,
  roleEligibility,
  setRoleModes,
  userTypeOptions,
} from './rows.ts'

// Whom a role may be given to, and by whom.

interface Admitted {
  /** whatever there is, the kinds yet to be made included */
  readonly open: boolean
  readonly ids: readonly string[]
}

/** what became of one half of who may hold a role, by name, for the record */
const turnedOf = (
  half: 'userType' | 'orgType',
  open: 'everybody' | 'everywhere',
  was: Admitted,
  now: Admitted,
  names: readonly { readonly id: string; readonly name: string }[],
): AuditChange[] => {
  if (now.open) return was.open ? [] : [{ field: open, from: null, to: null }]
  const before = was.open ? names.map(({ id }) => id) : was.ids
  const said = (ids: readonly string[], field: string) =>
    names.filter(({ id }) => ids.includes(id)).map(({ name }) => ({ field, from: null, to: name }))
  return [
    ...said(
      now.ids.filter((id) => !before.includes(id)),
      `${half}Added`,
    ),
    ...said(
      before.filter((id) => !now.ids.includes(id)),
      `${half}Removed`,
    ),
  ]
}

/**
 * Grants that the eligibility sets, as written, would orphan.
 *
 * The node is joined outward because a tenant grant has none: an inner join
 * dropped every one of them, so narrowing a tenant role's user types would
 * have stranded its holders silently.
 */
const grantsStrandedByEligibility = (tenantId: string, roleId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('RoleGrant as g')
        .innerJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'g.tenantId').onRef('u.id', '=', 'g.userId'),
        )
        .leftJoin('OrgNode as n', (join) =>
          join.onRef('n.tenantId', '=', 'g.tenantId').onRef('n.id', '=', 'g.orgNodeId'),
        )
        .where('g.tenantId', '=', tenantId)
        .where('g.roleId', '=', roleId)
        // a withdrawn grant has nobody to strand
        .where((eb) =>
          inForce({
            revokedAt: eb.ref('g.revokedAt'),
            validFrom: eb.ref('g.validFrom'),
            validUntil: eb.ref('g.validUntil'),
          }),
        )
        .innerJoin('Role as r', (join) =>
          join.onRef('r.tenantId', '=', 'g.tenantId').onRef('r.id', '=', 'g.roleId'),
        )
        .where((eb) => {
          const role = {
            tenantId: eb.ref('r.tenantId'),
            id: eb.ref('r.id'),
            eligibilityMode: eb.ref('r.eligibilityMode'),
            anchorMode: eb.ref('r.anchorMode'),
          }
          return sql<boolean>`(
          not ${admitsUserType(
            role,
            // nullable since soft deletion, but never null here: only live
            // grants reach this predicate, and a live grant holds a live
            // user, whom the schema requires to have a type
            sql<string>`${eb.ref('u.userTypeId')}`,
          )}
          or (${eb.ref('n.id')} is not null
              and not ${admitsOrgType(role, eb.ref('n.orgTypeId'))})
        )`
        })
        .select(sql<number>`count(*)::int`.as('count'))
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row?.count ?? 0))

/**
 * An office may only claim to appoint people while it can administer grants.
 *
 * Asked when an edge is drawn and again whenever the granter's permissions are
 * replaced, because both moments can produce the thing errors.ts calls a
 * latent edge: an appointment that only works when its holder happens to hold
 * some other role, unreadable off the configuration. Stripping the capability
 * used to leave the edges standing and, worse, hid them from the editor that
 * could have cleared them, so the removal an administrator asked for silently
 * did not take.
 */
export const assertGranterCapability = (
  role: { kind: 'tenant' | 'org' },
  edgeCount: number,
  codes: ReadonlySet<string>,
) =>
  edgeCount === 0 ||
  codes.has(role.kind === 'tenant' ? 'iam.tenant-grant.manage' : 'iam.grant.manage')
    ? Effect.void
    : Effect.fail(new RoleAppointmentInvalid({ reason: 'granter-capability' }))

export const makeRoleEligibility = (deps: RolesDeps, { write, lockRole }: RoleBasics) => {
  const { audit, actorOf, authorityFor } = deps

  return {
    /** who may hold the role and, for an org role, where it may be anchored */
    getEligibility: Effect.fn('Rbac.roles.getEligibility')(function* (
      tenantId: string,
      roleId: string,
    ) {
      const role = yield* oneRole(tenantId, roleId).pipe(Effect.orDie)
      if (!role) return yield* new RoleNotFound()
      const sets = yield* roleEligibility(tenantId, roleId).pipe(Effect.orDie)
      return {
        holderPolicy:
          sets.eligibilityMode === 'unrestricted'
            ? ({ mode: 'unrestricted' } as const)
            : ({ mode: 'allow-list', userTypeIds: [...sets.userTypeIds].sort() } as const),
        // null, not an empty list: a tenant role has no anchor policy at all
        anchorPolicy:
          sets.anchorMode === null
            ? null
            : sets.anchorMode === 'unrestricted'
              ? ({ mode: 'unrestricted' } as const)
              : ({ mode: 'allow-list', orgTypeIds: [...sets.orgTypeIds].sort() } as const),
        version: role.version,
      }
    }),

    /**
     * Both eligibility sets, replaced whole.
     *
     * A full replacement names both: omitting one and having it silently
     * survive is how a replace quietly becomes a merge.
     */
    setEligibility: Effect.fn('Rbac.roles.setEligibility')(function* (
      tenantId: string,
      roleId: string,
      policy: { holderPolicy: HolderPolicy; anchorPolicy: AnchorPolicy | null },
      expectedVersion: number,
      actor: Principal,
    ) {
      return yield* write(tenantId, actor, 'iam.role.manage', () =>
        Effect.gen(function* () {
          const role = yield* lockRole(tenantId, roleId, expectedVersion)
          // the canonical administrator is grantable to whoever the tenant
          // designates; everything else declares who may hold it
          if (role.systemKey !== null) return yield* new RoleIsSystem()
          const holders = policy.holderPolicy
          // The anchor policy exists exactly when the kind gives it something
          // to say. A tenant role sent one, or an org role sent none, is a
          // caller talking about a different role than the one it named -
          // silently repairing that is how a replace becomes a lie.
          if ((role.kind === 'org') === (policy.anchorPolicy === null)) {
            return yield* new RoleAnchorMismatch({ roleKind: role.kind })
          }
          const anchors = policy.anchorPolicy
          const userTypeIds = holders.mode === 'allow-list' ? [...new Set(holders.userTypeIds)] : []
          const orgTypeIds =
            anchors !== null && anchors.mode === 'allow-list'
              ? [...new Set(anchors.orgTypeIds)]
              : []
          // An active role has to be holdable and, if anchored, anchorable. A
          // mode that admits everything satisfies that without a list; an empty
          // allow-list does not, which is the whole reason the mode is stated
          // rather than read off the list's size.
          if (
            role.status === 'active' &&
            ((holders.mode === 'allow-list' && userTypeIds.length === 0) ||
              (anchors !== null && anchors.mode === 'allow-list' && orgTypeIds.length === 0))
          ) {
            return yield* new RoleNeedsEligibility()
          }

          const replace = Effect.fn('Rbac.roles.replaceEligibility')(function* (
            source: 'user-types' | 'org-types',
            ids: readonly string[],
          ) {
            const missing = () =>
              source === 'user-types' ? new RoleUserTypeNotFound() : new RoleOrgTypeNotFound()
            if (ids.length > 0) {
              const found =
                source === 'user-types'
                  ? yield* countUserTypes(tenantId, ids)
                  : yield* countOrgTypes(tenantId, ids)
              if (found !== ids.length) return yield* missing()
            }
            if (source === 'user-types') {
              yield* pruneAllowedUserTypes(tenantId, role.id, ids)
              yield* addAllowedUserTypes(tenantId, role.id, ids)
            } else {
              yield* pruneAllowedOrgTypes(tenantId, role.id, ids)
              yield* addAllowedOrgTypes(tenantId, role.id, ids)
            }
          })
          const was = yield* roleEligibility(tenantId, role.id)
          const same = (one: readonly string[], other: readonly string[]) =>
            one.length === other.length && one.every((id) => other.includes(id))
          // asking for what already holds is no edit: it spends no version
          if (
            was.eligibilityMode === holders.mode &&
            was.anchorMode === (anchors === null ? null : anchors.mode) &&
            same(was.userTypeIds, userTypeIds) &&
            same(was.orgTypeIds, orgTypeIds)
          ) {
            return role.version
          }
          yield* replace('user-types', userTypeIds)
          yield* replace('org-types', orgTypeIds)
          yield* setRoleModes(tenantId, role.id, {
            eligibilityMode: holders.mode,
            anchorMode: anchors === null ? null : anchors.mode,
          })

          // The sets and the grants are checked together under one lock, so a
          // narrowing that would orphan a grant fails as a whole. The node is
          // joined outward because a tenant grant has none: an inner join
          // dropped every one of them, so narrowing a tenant role's user types
          // would have stranded its holders silently.
          const stranded = yield* grantsStrandedByEligibility(tenantId, role.id)
          if (stranded > 0) return yield* new GrantStranded({ grantCount: stranded })
          yield* bumpRole(tenantId, role.id)
          // The write above is a replace, and rbac keeps no history table, so
          // the previous sets are gone the moment it commits. Without this the
          // one decision about WHO may hold an office would be the only role
          // change nothing could answer for afterwards.
          yield* audit.record(RoleEligibilityUpdated, {
            tenantId,
            actor: actorOf(actor),
            target: { id: role.id, label: role.name },
            details: {
              holderMode: holders.mode,
              anchorMode: anchors === null ? null : anchors.mode,
              changes: [
                ...turnedOf(
                  'userType',
                  'everybody',
                  { open: was.eligibilityMode === 'unrestricted', ids: was.userTypeIds },
                  { open: holders.mode === 'unrestricted', ids: userTypeIds },
                  yield* userTypeOptions(tenantId),
                ),
                ...turnedOf(
                  'orgType',
                  'everywhere',
                  { open: was.anchorMode === 'unrestricted', ids: was.orgTypeIds },
                  { open: anchors?.mode === 'unrestricted', ids: orgTypeIds },
                  yield* orgTypeOptions(tenantId),
                ),
              ],
            },
          })
          return role.version + 1
        }),
      )
    }),

    /** the roles this role may appoint people to, and the ones that appoint it */
    getGrantableRoles: Effect.fn('Rbac.roles.getGrantableRoles')(function* (
      tenantId: string,
      roleId: string,
    ) {
      const role = yield* oneRole(tenantId, roleId).pipe(Effect.orDie)
      if (!role) return yield* new RoleNotFound()
      const edges = yield* grantRuleTargets(tenantId, roleId).pipe(Effect.orDie)
      // the other direction too: editing this role's duties changes what
      // those offices will hand out from now on, and the editor says so
      const appointedBy = yield* grantRuleSources(tenantId, roleId).pipe(Effect.orDie)
      return { roleIds: edges.map((edge) => edge.id).sort(), appointedBy, version: role.version }
    }),

    /**
     * The appointment edges, replaced whole - and held to what an edge now
     * means (re-ruled 2026-08-20): a persistent grant of appointment
     * authority, not a hint the grant re-litigates against permission sets.
     * So the edge itself must be sound when written. Self-edges and cycles
     * are refused (the graph stays the DAG it claims to be); an office may
     * only appoint offices of its own kind, because an org office held
     * somewhere can never execute a tenant-wide appointment; and the
     * granter must itself carry the matching grant administration - an edge
     * that only works when its holder happens to hold some other role is a
     * latent promise nobody can read off the configuration. New edges are
     * also measured against their author: declaring that an office appoints
     * a role is handing that role out at one remove, so it takes the same
     * authority defining the role would - everything the target carries, or
     * `iam.role.escalate`.
     *
     * The canonical administrator has none to edit: it bypasses the table
     * because it is already the whole of the tenant's authority, and a list
     * here would only restate that or quietly disagree with it.
     */
    setGrantableRoles: Effect.fn('Rbac.roles.setGrantableRoles')(function* (
      tenantId: string,
      roleId: string,
      targetRoleIds: readonly string[],
      expectedVersion: number,
      actor: Principal,
    ) {
      const authority = authorityFor(actor)
      return yield* write(tenantId, actor, 'iam.role.appointment.manage', () =>
        Effect.gen(function* () {
          const role = yield* lockRole(tenantId, roleId, expectedVersion)
          if (role.systemKey !== null) return yield* new RoleIsSystem()
          const wanted = [...new Set(targetRoleIds)]
          if (wanted.includes(role.id)) {
            return yield* new RoleAppointmentInvalid({ reason: 'self' })
          }
          const targets = yield* rolesForAppointment(tenantId, wanted)
          if (targets.length !== wanted.length) return yield* new RoleNotFound()
          for (const target of targets) {
            if (target.kind !== role.kind) {
              return yield* new RoleAppointmentInvalid({ reason: 'kind' })
            }
          }
          yield* assertGranterCapability(
            role,
            wanted.length,
            new Set(yield* rolePermissionCodes(tenantId, role.id)),
          )
          // only what this save ADDS is measured against its author: edges
          // already standing are policy in force, not this edit's doing
          const before = yield* grantRuleTargets(tenantId, role.id)
          const standing = new Set(before.map((edge) => edge.id))
          const added = targets.filter((target) => !standing.has(target.id))
          const removed = before.filter((edge) => !wanted.includes(edge.id))
          if (added.length === 0 && removed.length === 0) return role.version
          if (added.length > 0) {
            // An all-active office carries every active capability and no
            // permission rows, so measuring it by its rows measured it as
            // carrying nothing - and declaring your own office an appointer
            // of the tenant administrator passed as though it named no
            // authority at all. The self-grant guard already reads it this
            // way; so does this one now.
            yield* assertMayDefineRole(authority, [
              ...new Set(
                added.flatMap((target) =>
                  target.allActive ? authority.activeCodes() : target.codes,
                ),
              ),
            ])
          }
          yield* replaceGrantRuleTargets(tenantId, role.id, wanted)
          if (yield* appointmentCycleExists(tenantId, role.id)) {
            return yield* new RoleAppointmentInvalid({ reason: 'cycle' })
          }
          yield* bumpRole(tenantId, role.id)
          yield* audit.record(RoleAppointmentUpdated, {
            tenantId,
            actor: actorOf(actor),
            target: { id: role.id, label: role.name },
            details: {
              targetRoleIds: wanted,
              changes: [
                ...added.map(({ name }) => ({ field: 'added', from: null, to: name })),
                ...removed.map(({ name }) => ({ field: 'removed', from: null, to: name })),
              ],
            },
          })
          return role.version + 1
        }),
      )
    }),
  }
}
