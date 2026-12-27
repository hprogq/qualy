import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { RoleCreated, RoleDeleted, RoleDisabled, RoleEnabled, RoleUpdated } from '../../actions.ts'
import { grantRulesOfTenant, holdersByKind, oneRoleProjected } from '../db.ts'
import { RoleHasGrantHistory, RoleIsSystem, RoleNotDraft, RoleNotFound } from '../errors.ts'
import { assertMayDefineRole } from '../escalation.ts'
import type { RoleBasics } from './basics.ts'
import type { RolesDeps } from './deps.ts'
import {
  deleteRole,
  insertRole,
  noteWithdrawals,
  orgTypeOptions,
  setRoleStatus,
  updateRole,
  userTypeOptions,
} from './rows.ts'

// A role from its draft to its end.

export const makeRoleLifecycle = (
  deps: RolesDeps,
  { write, lockRole, codesOf, assertComplete, permissionsOf, project }: RoleBasics,
) => {
  const { audit, actorOf, authorityFor, keepsAdministrator, withDb } = deps

  return {
    /** the roles of a tenant, with what each one carries */
    list: Effect.fn('Rbac.roles.list')(function* (
      tenantId: string,
      filter: { kind?: 'tenant' | 'org'; status?: 'draft' | 'active' | 'disabled' },
      actor: Principal,
    ) {
      const active = new Set(authorityFor(actor).activeCodes())
      return (yield* project(tenantId))
        .filter((role) => filter.kind === undefined || role.kind === filter.kind)
        .filter((role) => filter.status === undefined || role.status === filter.status)
        .map((role) => ({ role, permissions: permissionsOf(role, active) }))
    }),

    /**
     * Every role with the rules it is under and the figures they speak to: who
     * holds it by kind of person and by kind of unit, and whom it may appoint.
     */
    rules: Effect.fn('Rbac.roles.rules')(function* (tenantId: string, actor: Principal) {
      const active = new Set(authorityFor(actor).activeCodes())
      const { roles, edges, holders, userTypes, orgTypes } = yield* withDb(
        Effect.all({
          roles: project(tenantId),
          edges: grantRulesOfTenant(tenantId),
          holders: holdersByKind(tenantId),
          userTypes: userTypeOptions(tenantId),
          orgTypes: orgTypeOptions(tenantId),
        }).pipe(Effect.orDie),
      )
      return {
        userTypes: userTypes.map(({ id, name }) => ({ id, name })),
        orgTypes,
        roles: roles.map((role) => {
          const mine = holders.filter((row) => row.roleId === role.id)
          const by = (kindOf: (row: (typeof mine)[number]) => string | null) => {
            const people = new Map<string, Set<string>>()
            for (const row of mine) {
              const kind = kindOf(row)
              if (kind === null) continue
              const held = people.get(kind) ?? new Set()
              for (const id of row.people) held.add(id)
              people.set(kind, held)
            }
            return [...people].map(([id, held]) => ({ id, people: held.size }))
          }
          return {
            role,
            permissions: permissionsOf(role, active),
            appoints: edges
              .filter((edge) => edge.granterRoleId === role.id)
              .map((edge) => edge.targetRoleId),
            people: new Set(mine.flatMap((row) => row.people)).size,
            byUserType: by((row) => row.userTypeId),
            byOrgType: by((row) => row.orgTypeId),
          }
        }),
      }
    }),

    get: Effect.fn('Rbac.roles.get')(function* (
      tenantId: string,
      roleId: string,
      actor: Principal,
    ) {
      const role = (yield* project(tenantId, roleId))[0]
      if (!role) return yield* new RoleNotFound()
      return { role, permissions: permissionsOf(role, new Set(authorityFor(actor).activeCodes())) }
    }),

    /**
     * The user types and node types a role's eligibility may name.
     *
     * Its own endpoint because a role administrator does not necessarily hold
     * the user-type or org-tree read permissions, and an empty picker is a
     * worse answer than a scoped one.
     */
    options: Effect.fn('Rbac.roles.options')(function* (tenantId: string) {
      return {
        userTypes: yield* userTypeOptions(tenantId),
        orgTypes: yield* orgTypeOptions(tenantId),
      }
    }, Effect.orDie),

    create: Effect.fn('Rbac.roles.create')(function* (
      tenantId: string,
      input: { code: string; name: string; description?: string; kind: 'tenant' | 'org' },
      actor: Principal,
    ) {
      return yield* write(tenantId, actor, 'iam.role.manage', () =>
        Effect.gen(function* () {
          const created = yield* insertRole({
            tenantId,
            code: input.code,
            name: input.name,
            description: input.description ?? null,
            kind: input.kind,
          })
          yield* audit.record(RoleCreated, {
            tenantId,
            actor: actorOf(actor),
            target: { id: created.id, label: input.name },
            details: { kind: input.kind },
          })
          return created.id
        }),
      )
    }),

    update: Effect.fn('Rbac.roles.update')(function* (
      tenantId: string,
      roleId: string,
      fields: { name?: string; description?: string | null; assignable?: boolean },
      expectedVersion: number,
      actor: Principal,
    ) {
      return yield* write(tenantId, actor, 'iam.role.manage', () =>
        Effect.gen(function* () {
          const role = yield* lockRole(tenantId, roleId, expectedVersion)
          // the administrator role keeps its assignability: making it
          // unassignable is a lockout by another name
          if (role.systemKey !== null && fields.assignable === false) {
            return yield* new RoleIsSystem()
          }
          // a request that changes nothing must not invalidate every open
          // editor: the version is optimistic concurrency, and bumping it for
          // a re-saved unchanged form refuses a concurrent genuine edit
          const same =
            (fields.name === undefined || fields.name === role.name) &&
            (fields.description === undefined || fields.description === role.description) &&
            (fields.assignable === undefined || fields.assignable === role.assignable)
          if (same) return role.version
          yield* updateRole(tenantId, role.id, fields)
          yield* audit.record(RoleUpdated, {
            tenantId,
            actor: actorOf(actor),
            target: { id: role.id, label: fields.name ?? role.name },
            details: {
              changes: [
                ...(fields.name === undefined || fields.name === role.name
                  ? []
                  : [{ field: 'name', from: role.name, to: fields.name }]),
                ...(fields.description === undefined || fields.description === role.description
                  ? []
                  : [{ field: 'description', from: null, to: null }]),
                ...(fields.assignable === undefined || fields.assignable === role.assignable
                  ? []
                  : [{ field: fields.assignable ? 'opened' : 'closed', from: null, to: null }]),
              ],
            },
          })
          return role.version + 1
        }),
      )
    }),

    setStatus: Effect.fn('Rbac.roles.setStatus')(function* (
      tenantId: string,
      roleId: string,
      status: 'active' | 'disabled',
      expectedVersion: number,
      actor: Principal,
    ) {
      const authority = authorityFor(actor)
      return yield* write(tenantId, actor, 'iam.role.manage', () =>
        Effect.gen(function* () {
          const role = yield* lockRole(tenantId, roleId, expectedVersion)
          if (role.systemKey !== null && status === 'disabled') {
            return yield* new RoleIsSystem()
          }
          if (status === 'active' && role.status !== 'active') {
            if (role.status !== 'draft' && role.status !== 'disabled') {
              return yield* new RoleNotDraft()
            }
            yield* assertComplete(tenantId, role, new Set(authority.activeCodes()))
            // activating is where a definition becomes real, so it is where
            // the author's own authority is measured
            yield* assertMayDefineRole(authority, yield* codesOf(tenantId, role.id))
          }
          // a request that changes nothing must not invalidate every open editor
          if (role.status === status) return role.version
          if (status === 'disabled') {
            yield* noteWithdrawals(
              tenantId,
              role.id,
              yield* codesOf(tenantId, role.id),
              actor.userId,
            )
          }
          yield* setRoleStatus(tenantId, role.id, status)
          // a role losing its permissions can remove the last administrator
          if (status === 'disabled') yield* keepsAdministrator(tenantId)
          yield* audit.record(status === 'active' ? RoleEnabled : RoleDisabled, {
            tenantId,
            actor: actorOf(actor),
            target: { id: role.id, label: role.name },
            details: {},
          })
          return role.version + 1
        }),
      )
    }),

    remove: Effect.fn('Rbac.roles.remove')(function* (
      tenantId: string,
      roleId: string,
      expectedVersion: number,
      actor: Principal,
    ) {
      yield* write(tenantId, actor, 'iam.role.manage', () =>
        Effect.gen(function* () {
          const role = yield* lockRole(tenantId, roleId, expectedVersion)
          if (role.systemKey !== null) return yield* new RoleIsSystem()
          // Any grant ever made, withdrawn or lapsed ones too: those rows are
          // the record of who held the office, and they would lose its name.
          // Disabling is how such a role goes (ruled 2026-09-25); the foreign
          // key refuses the delete as well, this names the refusal. Read
          // through the projection a screen decides its press from.
          const projected = yield* oneRoleProjected(tenantId, role.id)
          if (!projected) return yield* new RoleNotFound()
          if (projected.everGranted) return yield* new RoleHasGrantHistory()
          yield* deleteRole(tenantId, role.id)
          yield* audit.record(RoleDeleted, {
            tenantId,
            actor: actorOf(actor),
            target: { id: role.id, label: role.name },
            details: {},
          })
        }),
      )
    }),
  }
}
