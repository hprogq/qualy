import { Effect } from 'effect'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import {
  createTestContext,
  pgCode,
  postgresAvailable,
  runSql,
} from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { Access } from '../src/server/index.ts'
import { ok, run, seed, tagOf } from './support/rbac.ts'

// A role composed, changed, made usable and deleted.

/** the lists a policy names, or null when it names everything */
type EligibilityView = { holderPolicy: { mode: string; userTypeIds?: readonly string[] } }
const eligibleOf = (read: EligibilityView) => read.holderPolicy.userTypeIds ?? null

/** a tenant role carrying these tenant codes, held by one person; returns its grant */
const holdTenantWide = Effect.fn('holdTenantWide')(function* (
  tenant: string,
  userId: string,
  code: string,
  codes: readonly string[],
) {
  const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
  const role = one<{ id: string }>(
    yield* runSql(sql`
      insert into roles (tenant_id, code, name, kind, status, permission_mode)
      values (${tenant}, ${code}, ${code}, 'tenant', 'active', 'explicit') returning id`),
  ).id
  for (const permission of codes) {
    const id = one<{ id: string }>(
      yield* runSql(sql`
        insert into permissions (code, plugin, name, target_kind)
        values (${permission}, 'rbac', ${permission}, 'tenant')
        on conflict (code) do update set code = excluded.code returning id`),
    ).id
    yield* runSql(sql`
      insert into role_permissions (tenant_id, role_id, permission_id)
      values (${tenant}, ${role}, ${id})`)
  }
  return one<{ id: string }>(
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id)
      values (${tenant}, ${userId}, ${role}) returning id`),
  ).id
})

describe.runIf(postgresAvailable).concurrent('composing a role', () => {
  it('checks completeness only when a role becomes usable', async () => {
    // A draft is allowed to be half-filled: the gate is activation, so a role
    // is never enabled and unable to do anything, and nobody is nagged field
    // by field while they are still filling it in.
    const db = await createTestContext('effect-role-activation')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const roleId = yield* access.roles.create(
            f.tenant,
            {
              code: 'reviewer',
              name: 'Reviewer',
              kind: 'org',
            },
            f.principal,
          )
          // empty draft: activation names everything it still needs
          const empty = yield* Effect.result(
            access.roles.setStatus(f.tenant, roleId, 'active', 1, f.principal),
          )

          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const permission = one<{ id: string }>(
            yield* runSql(sql`select id from permissions where code = 'org.tree.manage'`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            values (${f.tenant}, ${roleId}, ${permission})`)
          const stillMissing = yield* Effect.result(
            access.roles.setStatus(f.tenant, roleId, 'active', 1, f.principal),
          )

          const userType = one<{ id: string }>(
            yield* runSql(sql`select id from user_types where tenant_id = ${f.tenant} limit 1`),
          ).id
          const orgType = one<{ id: string }>(
            yield* runSql(sql`select id from org_types where tenant_id = ${f.tenant} limit 1`),
          ).id
          yield* runSql(sql`
            insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
            values (${f.tenant}, ${roleId}, ${userType})`)
          yield* runSql(sql`
            insert into role_allowed_org_types (tenant_id, role_id, org_type_id)
            values (${f.tenant}, ${roleId}, ${orgType})`)
          const complete = yield* Effect.result(
            access.roles.setStatus(f.tenant, roleId, 'active', 1, f.principal),
          )

          return {
            empty: (empty as { failure?: { missing?: string[] } }).failure?.missing,
            emptyTag: tagOf(empty),
            stillMissing: (stillMissing as { failure?: { missing?: string[] } }).failure?.missing,
            complete: complete._tag,
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.emptyTag).toBe('ROLE_INCOMPLETE')
      // the refusal names everything at once rather than one field at a time
      expect(answer.empty).toEqual(['permissions', 'user-types', 'org-types'])
      expect(answer.stillMissing).toEqual(['user-types', 'org-types'])
      expect(answer.complete).toBe('Success')
    } finally {
      await db.dispose()
    }
  })

  it('asks again under the lock whether the author may still edit roles', async () => {
    const db = await createTestContext('effect-role-write-relocked')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const rbac = yield* Rbac
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const roleId = yield* access.roles.create(
            f.tenant,
            { code: 'desk', name: 'Desk', kind: 'tenant' },
            f.principal,
          )
          const author = yield* holdTenantWide(f.tenant, f.anchored.userId, 'role-author', [
            'iam.role.manage',
            'iam.role.appointment.manage',
          ])
          // what a handler asks before the write: the author may
          const before = yield* Effect.result(rbac.require(f.anchored, 'iam.role.manage'))
          // and the grant is withdrawn while the request waits for the lock
          yield* runSql(sql`update role_grants set revoked_at = now() where id = ${author}`)
          const renamed = yield* Effect.result(
            access.roles.update(f.tenant, roleId, { name: 'Renamed' }, 1, f.anchored),
          )
          const drawn = yield* Effect.result(
            access.roles.setGrantableRoles(f.tenant, roleId, [], 1, f.anchored),
          )
          const removed = yield* Effect.result(access.roles.remove(f.tenant, roleId, 1, f.anchored))
          const name = one<{ name: string }>(
            yield* runSql(sql`select name from roles where id = ${roleId}`),
          ).name
          return {
            before: before._tag,
            renamed: tagOf(renamed),
            drawn: tagOf(drawn),
            removed: tagOf(removed),
            name,
          }
        }),
      )
      expect(ok(exit)).toEqual({
        before: 'Success',
        renamed: 'ACCESS_DENIED',
        drawn: 'ACCESS_DENIED',
        removed: 'ACCESS_DENIED',
        name: 'Desk',
      })
    } finally {
      await db.dispose()
    }
  })

  it('refuses an appointment edge that closes a ring, and keeps the ones that do not', async () => {
    const db = await createTestContext('effect-role-appointment-ring')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          // three offices that may each appoint, at version 2 once they can
          const office = (code: string) =>
            Effect.gen(function* () {
              const id = yield* access.roles.create(
                f.tenant,
                { code, name: code, kind: 'tenant' },
                f.principal,
              )
              yield* access.roles.setPermissions(
                f.tenant,
                id,
                ['iam.tenant-grant.manage'],
                1,
                f.principal,
              )
              return id
            })
          const a = yield* office('ring-a')
          const b = yield* office('ring-b')
          const c = yield* office('ring-c')
          const appoint = (role: string, targets: readonly string[], version: number) =>
            Effect.result(
              access.roles.setGrantableRoles(f.tenant, role, targets, version, f.principal),
            )
          const chain = [yield* appoint(a, [b], 2), yield* appoint(b, [c], 2)]
          // c appointing a would let a reach itself through b and c
          const closing = yield* appoint(c, [a], 2)
          // a shortcut beside the chain is a second path, not a ring
          const shortcut = yield* appoint(a, [b, c], 3)
          return {
            chain: chain.map((one) => one._tag),
            closing:
              closing._tag === 'Failure'
                ? [closing.failure._tag, (closing.failure as { reason?: string }).reason]
                : closing._tag,
            shortcut: shortcut._tag,
          }
        }),
      )
      expect(ok(exit)).toEqual({
        chain: ['Success', 'Success'],
        closing: ['ROLE_APPOINTMENT_INVALID', 'cycle'],
        shortcut: 'Success',
      })
    } finally {
      await db.dispose()
    }
  })

  it('will not let an author activate a role beyond their own authority', async () => {
    const db = await createTestContext('effect-role-escalation')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const roleId = yield* access.roles.create(
            f.tenant,
            {
              code: 'wide',
              name: 'Wide',
              kind: 'tenant',
            },
            f.principal,
          )
          const permission = one<{ id: string }>(
            yield* runSql(sql`select id from permissions where code = 'iam.user.read'`),
          ).id
          const userType = one<{ id: string }>(
            yield* runSql(sql`select id from user_types where tenant_id = ${f.tenant} limit 1`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            values (${f.tenant}, ${roleId}, ${permission})`)
          yield* runSql(sql`
            insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
            values (${f.tenant}, ${roleId}, ${userType})`)

          // the anchored user may manage roles, and otherwise holds
          // org.tree.manage at one node and nothing tenant-wide, so this
          // definition is beyond them
          yield* holdTenantWide(f.tenant, f.anchored.userId, 'role-author', ['iam.role.manage'])
          const beyond = yield* Effect.result(
            access.roles.setStatus(f.tenant, roleId, 'active', 1, f.anchored),
          )
          // the administrator holds everything, so it is not beyond them
          const allowed = yield* Effect.result(
            access.roles.setStatus(f.tenant, roleId, 'active', 1, f.principal),
          )
          return { beyond: tagOf(beyond), allowed: allowed._tag }
        }),
      )
      const answer = ok(exit)
      expect(answer.beyond).toBe('ROLE_ESCALATION_REFUSED')
      expect(answer.allowed).toBe('Success')
    } finally {
      await db.dispose()
    }
  })

  it('replaces permissions only within what the catalog currently offers', async () => {
    // The case that would quietly destroy authority: a row whose plugin is
    // unloaded was never on offer, so omitting it is not declining it.
    // Unloading a plugin suspends its capabilities; it must not delete them.
    const db = await createTestContext('effect-role-permissions')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const roleId = yield* access.roles.create(
            f.tenant,
            {
              code: 'reviewer',
              name: 'Reviewer',
              kind: 'org',
            },
            f.principal,
          )
          // one code the catalog serves, and one from a plugin nobody loaded
          const ghost = one<{ id: string }>(
            yield* runSql(sql`
              insert into permissions (code, plugin, name, target_kind)
              values ('ghost.code','ghost','Ghost','org-node') returning id`),
          ).id
          const known = one<{ id: string }>(
            yield* runSql(sql`select id from permissions where code = 'org.tree.read'`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            values (${f.tenant}, ${roleId}, ${ghost}), (${f.tenant}, ${roleId}, ${known})`)

          // replace with a different served code, omitting both
          yield* access.roles.setPermissions(f.tenant, roleId, ['org.tree.manage'], 1, f.principal)
          const after = yield* access.roles.getPermissions(f.tenant, roleId, f.principal)
          return { active: after.active, unavailable: after.unavailable }
        }),
      )
      const answer = ok(exit)
      // the served code the caller omitted is gone, as they asked
      expect(answer.active).toEqual(['org.tree.manage'])
      // the unloaded plugin's row survives, because it was never on offer
      expect(answer.unavailable).toEqual(['ghost.code'])
    } finally {
      await db.dispose()
    }
  })

  it('will not narrow eligibility past a grant that already exists', async () => {
    // The tenant-grant case is the one on record: a tenant grant has no node,
    // so the check joining the node inward dropped every one of them, and
    // narrowing a tenant role's user types stranded its holders in silence.
    const db = await createTestContext('effect-role-eligibility')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const staff = one<{ id: string }>(
            yield* runSql(
              sql`select id from user_types where tenant_id = ${f.tenant} and code = 'staff'`,
            ),
          ).id
          const other = one<{ id: string }>(
            yield* runSql(sql`
              insert into user_types (tenant_id, code, name, placement_mode)
              values (${f.tenant}, 'guest', 'Guest', 'unrestricted') returning id`),
          ).id

          const roleId = yield* access.roles.create(
            f.tenant,
            {
              code: 'wide',
              name: 'Wide',
              kind: 'tenant',
            },
            f.principal,
          )
          // a tenant role has no anchor policy, and the payload says so
          const version = yield* access.roles.setEligibility(
            f.tenant,
            roleId,
            {
              holderPolicy: { mode: 'allow-list', userTypeIds: [staff] },
              anchorPolicy: null,
            },
            1,
            f.principal,
          )
          const stored = yield* access.roles.getEligibility(f.tenant, roleId)

          // a tenant-wide grant: anchor and coverage null together
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id)
            values (${f.tenant}, ${f.user}, ${roleId})`)

          const stranding = yield* Effect.result(
            access.roles.setEligibility(
              f.tenant,
              roleId,
              {
                holderPolicy: { mode: 'allow-list', userTypeIds: [other] },
                anchorPolicy: null,
              },
              version,
              f.principal,
            ),
          )
          const unknown = yield* Effect.result(
            access.roles.setEligibility(
              f.tenant,
              roleId,
              {
                holderPolicy: {
                  mode: 'allow-list',
                  userTypeIds: ['00000000-0000-7000-8000-000000000000'],
                },
                anchorPolicy: null,
              },
              version,
              f.principal,
            ),
          )
          // the refusal has to have rolled the deletes back with it
          const after = yield* access.roles.getEligibility(f.tenant, roleId)
          return { stored, stranding, unknown, after, staff }
        }),
      )
      const answer = ok(exit)
      expect(eligibleOf(answer.stored)).toEqual([answer.staff])
      expect(answer.stored.anchorPolicy).toBeNull()
      expect(tagOf(answer.stranding)).toBe('GRANT_STRANDED')
      expect((answer.stranding as { failure: { grantCount: number } }).failure.grantCount).toBe(1)
      expect(tagOf(answer.unknown)).toBe('ROLE_USER_TYPE_NOT_FOUND')
      expect(eligibleOf(answer.after)).toEqual([answer.staff])
      expect(answer.after.version).toBe(answer.stored.version)
    } finally {
      await db.dispose()
    }
  })

  // "anyone" and "nobody" are the same empty list, which is why the mode is
  // stored rather than read off the list's size. Every consequence follows
  // from that one column: activation stops demanding a list, a grant of a type
  // the role never named is allowed, and deleting a user type cannot strand it.
  it('lets a role admit every user type without naming one', async () => {
    const db = await createTestContext('effect-role-eligibility-any')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const rbac = yield* Rbac
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const roleId = yield* access.roles.create(
            f.tenant,
            {
              code: 'open',
              name: 'Open',
              kind: 'tenant',
            },
            f.principal,
          )
          yield* access.roles.setPermissions(f.tenant, roleId, ['iam.user.read'], 1, f.principal)
          // a tenant role has no anchor dimension: sending a policy for it is
          // refused rather than repaired, so a replace can never become a lie
          const mismatched = yield* Effect.result(
            access.roles.setEligibility(
              f.tenant,
              roleId,
              { holderPolicy: { mode: 'unrestricted' }, anchorPolicy: { mode: 'unrestricted' } },
              2,
              f.principal,
            ),
          )
          const version = yield* access.roles.setEligibility(
            f.tenant,
            roleId,
            { holderPolicy: { mode: 'unrestricted' }, anchorPolicy: null },
            2,
            f.principal,
          )
          // an empty allow-list is refused here; the mode is what makes the
          // same empty table mean the opposite
          yield* access.roles.setStatus(f.tenant, roleId, 'active', version, f.principal)
          const read = yield* access.roles.getEligibility(f.tenant, roleId)

          // somebody of a type the role never named, and never could have
          const visitorType = one<{ id: string }>(
            yield* runSql(sql`
              insert into user_types (tenant_id, code, name, placement_mode)
              values (${f.tenant}, 'visitor', 'Visitor', 'unrestricted') returning id`),
          ).id
          const visitor = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.tenant}, 'Visitor', ${visitorType}, ${f.root}) returning id`),
          ).id
          yield* access.grants.grant(
            f.tenant,
            { userId: visitor, roleId, target: { kind: 'tenant' } },
            f.principal,
          )

          // and deleting that type cannot strand a role that never named one
          const stranded = yield* rbac.rolesStrandedByUserType(f.tenant, visitorType)

          // the other half, on the side that has it: an org role activating
          // without naming a single node type it may anchor to
          const anchored = yield* access.roles.create(
            f.tenant,
            {
              code: 'anywhere',
              name: 'Anywhere',
              kind: 'org',
            },
            f.principal,
          )
          yield* access.roles.setPermissions(
            f.tenant,
            anchored,
            ['org.tree.manage'],
            1,
            f.principal,
          )
          const anchoredVersion = yield* access.roles.setEligibility(
            f.tenant,
            anchored,
            { holderPolicy: { mode: 'unrestricted' }, anchorPolicy: { mode: 'unrestricted' } },
            2,
            f.principal,
          )
          yield* access.roles.setStatus(f.tenant, anchored, 'active', anchoredVersion, f.principal)
          yield* access.grants.grant(
            f.tenant,
            {
              userId: visitor,
              roleId: anchored,
              target: { kind: 'org-node', orgNodeId: f.child, coverage: 'self' },
            },
            f.principal,
          )
          const anchorRead = yield* access.roles.getEligibility(f.tenant, anchored)
          return { read, stranded, anchorRead, mismatched }
        }),
      )
      const answer = ok(exit)
      expect(tagOf(answer.mismatched)).toBe('ROLE_ANCHOR_MISMATCH')
      expect(answer.read.holderPolicy.mode).toBe('unrestricted')
      // a tenant role anchors to nothing, and now says nothing: null, not a
      // mode over an empty list pretending to be a rule
      expect(answer.read.anchorPolicy).toBeNull()
      expect(answer.stranded).toBe(0)
      expect(answer.anchorRead.anchorPolicy?.mode).toBe('unrestricted')
    } finally {
      await db.dispose()
    }
  })

  it('will not leave a usable role with nobody eligible, or edit the administrator', async () => {
    const db = await createTestContext('effect-role-eligibility-empty')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const emptied = yield* Effect.result(
            access.roles.setEligibility(
              f.tenant,
              f.plainRole,
              {
                holderPolicy: { mode: 'allow-list', userTypeIds: [] },
                anchorPolicy: { mode: 'allow-list', orgTypeIds: [] },
              },
              1,
              f.principal,
            ),
          )
          // the canonical administrator is grantable to whoever the tenant
          // designates, so it declares no eligibility to edit
          const admin = yield* Effect.result(
            access.roles.setEligibility(
              f.tenant,
              f.role,
              {
                holderPolicy: { mode: 'allow-list', userTypeIds: [] },
                anchorPolicy: { mode: 'allow-list', orgTypeIds: [] },
              },
              1,
              f.principal,
            ),
          )
          // a draft may be emptied: completeness is checked when it becomes usable
          const draft = yield* access.roles.create(
            f.tenant,
            {
              code: 'draft',
              name: 'Draft',
              kind: 'org',
            },
            f.principal,
          )
          const keep = (userTypeIds: readonly string[], version: number) =>
            access.roles.setEligibility(
              f.tenant,
              draft,
              {
                holderPolicy: { mode: 'allow-list', userTypeIds },
                anchorPolicy: { mode: 'allow-list', orgTypeIds: [] },
              },
              version,
              f.principal,
            )
          yield* keep([f.userType], 1)
          yield* keep([], 2)
          const emptyDraft = yield* access.roles.getEligibility(f.tenant, draft)
          return { emptied, admin, emptyDraft }
        }),
      )
      const answer = ok(exit)
      expect(tagOf(answer.emptied)).toBe('ROLE_NEEDS_ELIGIBILITY')
      expect(tagOf(answer.admin)).toBe('ROLE_IS_SYSTEM')
      expect(answer.emptyDraft).toMatchObject({
        holderPolicy: { mode: 'allow-list', userTypeIds: [] },
        anchorPolicy: { mode: 'allow-list', orgTypeIds: [] },
        version: 3,
      })
    } finally {
      await db.dispose()
    }
  })

  it('refuses a capability whose calling convention the role cannot use', async () => {
    const db = await createTestContext('effect-role-target')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const tenantRole = yield* access.roles.create(
            f.tenant,
            {
              code: 'wide',
              name: 'Wide',
              kind: 'tenant',
            },
            f.principal,
          )
          // an org capability in a tenant role would apply at every node
          // without any grant having said so
          const mismatched = yield* Effect.result(
            access.roles.setPermissions(f.tenant, tenantRole, ['org.tree.manage'], 1, f.principal),
          )
          const unknown = yield* Effect.result(
            access.roles.setPermissions(f.tenant, tenantRole, ['nope.code'], 1, f.principal),
          )
          return { mismatched: tagOf(mismatched), unknown: tagOf(unknown) }
        }),
      )
      const answer = ok(exit)
      expect(answer.mismatched).toBe('ROLE_TARGET_MISMATCH')
      expect(answer.unknown).toBe('PERMISSION_NOT_FOUND')
    } finally {
      await db.dispose()
    }
  })

  it('holds the appointment graph to what an edge now means', async () => {
    const db = await createTestContext('effect-appointment-edges')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const permission = (code: string, target: string) =>
            Effect.map(
              runSql(sql`
                insert into permissions (code, plugin, name, target_kind)
                values (${code}, 'rbac', ${code}, ${target})
                on conflict (code) do update set code = excluded.code returning id`),
              (result) => one<{ id: string }>(result).id,
            )
          const manage = yield* permission('iam.grant.manage', 'org-node')
          const role = (code: string, kind: string, permissions: readonly string[] = []) =>
            Effect.gen(function* () {
              const created = one<{ id: string }>(
                yield* runSql(sql`
                  insert into roles (tenant_id, code, name, kind, status, permission_mode, eligibility_mode, anchor_mode)
                  values (${f.tenant}, ${code}, ${code}, ${kind}, 'active', 'explicit', 'unrestricted',
                          ${kind === 'org' ? 'unrestricted' : null})
                  returning id`),
              ).id
              for (const id of permissions) {
                yield* runSql(sql`
                  insert into role_permissions (tenant_id, role_id, permission_id)
                  values (${f.tenant}, ${created}, ${id})`)
              }
              return created
            })
          const manageTenant = yield* permission('iam.tenant-grant.manage', 'tenant')
          const a = yield* role('office-a', 'org', [manage])
          const b = yield* role('office-b', 'org', [manage])
          const c = yield* role('office-c', 'org', [manage])
          const powerless = yield* role('office-powerless', 'org')
          const tenantOffice = yield* role('office-tenant', 'tenant')
          const personnel = yield* role('office-personnel', 'tenant', [manageTenant])
          const set = (granter: string, targets: readonly string[], by: Principal) =>
            Effect.result(access.roles.setGrantableRoles(f.tenant, granter, targets, 1, by))
          // the anchored author may edit the graph and holds nothing else
          // tenant-wide
          yield* holdTenantWide(f.tenant, f.anchored.userId, 'graph-editor', [
            'iam.role.appointment.manage',
          ])
          return {
            // a role cannot appoint itself
            selfEdge: tagOf(yield* set(a, [a], f.principal)),
            // an office of one kind cannot appoint the other kind: an org
            // office held somewhere can never execute a tenant appointment
            kind: tagOf(yield* set(a, [tenantOffice], f.principal)),
            // an office with no grant administration of its own must not
            // claim to appoint - the latent edge nobody can read
            latent: tagOf(yield* set(powerless, [a], f.principal)),
            // a legal chain stands
            chain: (yield* set(a, [b], f.principal))._tag,
            deeper: (yield* set(b, [c], f.principal))._tag,
            // and closing it into a ring is refused wherever it is tried
            ring: tagOf(yield* set(c, [a], f.principal)),
            // an author may only draw edges to authority they hold, with the
            // named exception; this author holds nothing tenant-wide
            beyond: tagOf(yield* set(c, [b], f.anchored)),
            // The canonical administrator carries every active capability by
            // MODE and holds no permission rows at all, so an office read
            // from its rows read as carrying nothing - and declaring your
            // own office its appointer named no authority to measure. The
            // same author, the same refusal as any other edge beyond them.
            administrator: tagOf(yield* set(personnel, [f.role], f.anchored)),
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.selfEdge).toBe('ROLE_APPOINTMENT_INVALID')
      expect(answer.kind).toBe('ROLE_APPOINTMENT_INVALID')
      expect(answer.latent).toBe('ROLE_APPOINTMENT_INVALID')
      expect(answer.chain).toBe('Success')
      expect(answer.deeper).toBe('Success')
      expect(answer.ring).toBe('ROLE_APPOINTMENT_INVALID')
      expect(answer.beyond).toBe('ROLE_ESCALATION_REFUSED')
      expect(answer.administrator).toBe('ROLE_ESCALATION_REFUSED')
    } finally {
      await db.dispose()
    }
  })

  it('deletes only a role nobody was ever granted, and keeps the name of one that was', async () => {
    const db = await createTestContext('effect-role-history')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const rbac = yield* Rbac
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          // an office created and never handed to anybody
          const fresh = yield* access.roles.create(
            f.tenant,
            { code: 'fresh', name: 'Fresh', kind: 'org' },
            f.principal,
          )
          // one handed out once and taken back through the IAM screens
          const served = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
              values (${f.tenant}, 'served', 'Served', 'org', 'active', 'explicit', 'unrestricted')
              returning id`),
          ).id
          const grant = one<{ id: string }>(
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.tenant}, ${f.anchored.userId}, ${served}, ${f.child}, 'self')
              returning id`),
          ).id
          yield* access.grants.revoke(f.tenant, grant, f.principal, (tenantId) =>
            rbac.assertTenantKeepsAdministrator(tenantId),
          )
          // and one whose only grant ran out without anybody revoking it
          const lapsed = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
              values (${f.tenant}, 'lapsed', 'Lapsed', 'org', 'active', 'explicit', 'unrestricted')
              returning id`),
          ).id
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage, valid_until)
            values (${f.tenant}, ${f.anchored.userId}, ${lapsed}, ${f.child}, 'self',
                    now() - interval '1 day')`)

          const projected = (roleId: string) =>
            Effect.map(access.roles.get(f.tenant, roleId, f.principal), ({ role }) => ({
              grantCount: role.grantCount,
              everGranted: role.everGranted,
              version: role.version,
            }))
          const remove = (roleId: string, version: number) =>
            Effect.map(
              Effect.result(access.roles.remove(f.tenant, roleId, version, f.principal)),
              tagOf,
            )
          const before = {
            fresh: yield* projected(fresh),
            served: yield* projected(served),
            lapsed: yield* projected(lapsed),
          }
          return {
            before,
            servedRemoval: yield* remove(served, before.served.version),
            lapsedRemoval: yield* remove(lapsed, before.lapsed.version),
            freshRemoval: yield* remove(fresh, before.fresh.version),
            // the withdrawn grant still names its office
            recorded: one<{ name: string | null }>(
              yield* runSql(sql`
                select r.name from role_grants g
                left join roles r on r.tenant_id = g.tenant_id and r.id = g.role_id
                where g.tenant_id = ${f.tenant} and g.id = ${grant}`),
            ).name,
            tenant: f.tenant,
            served,
          }
        }),
      )
      const answer = ok(exit)
      // nobody holds either of the used offices now, and both still count
      // as granted: that, not the holder count, is what decides deletion
      expect(answer.before.served).toMatchObject({ grantCount: 0, everGranted: true })
      expect(answer.before.lapsed).toMatchObject({ grantCount: 0, everGranted: true })
      expect(answer.before.fresh).toMatchObject({ grantCount: 0, everGranted: false })
      expect(answer.servedRemoval).toBe('ROLE_HAS_GRANT_HISTORY')
      expect(answer.lapsedRemoval).toBe('ROLE_HAS_GRANT_HISTORY')
      expect(answer.freshRemoval).toBeUndefined()
      expect(answer.recorded).toBe('Served')
      // and the schema holds the line for whatever does not come through
      // the service: a direct delete is refused (restrict_violation), not
      // cascaded into history
      expect(
        await pgCode(
          db.query('delete from roles where tenant_id = $1 and id = $2', [
            answer.tenant,
            answer.served,
          ]),
        ),
      ).toBe('23001')
    } finally {
      await db.dispose()
    }
  })

  it('refuses to strip the capability an office’s appointment edges stand on', async () => {
    const db = await createTestContext('effect-appointment-capability')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const permission = (code: string) =>
            Effect.map(
              runSql(sql`
                insert into permissions (code, plugin, name, target_kind)
                values (${code}, 'org', ${code}, 'org-node')
                on conflict (code) do update set code = excluded.code returning id`),
              (result) => one<{ id: string }>(result).id,
            )
          const manage = yield* permission('iam.grant.manage')
          const tree = yield* permission('org.tree.read')
          const role = (code: string, permissions: readonly string[]) =>
            Effect.gen(function* () {
              const created = one<{ id: string }>(
                yield* runSql(sql`
                  insert into roles (tenant_id, code, name, kind, status, permission_mode,
                                     eligibility_mode, anchor_mode)
                  values (${f.tenant}, ${code}, ${code}, 'org', 'active', 'explicit',
                          'unrestricted', 'unrestricted')
                  returning id`),
              ).id
              for (const id of permissions) {
                yield* runSql(sql`
                  insert into role_permissions (tenant_id, role_id, permission_id)
                  values (${f.tenant}, ${created}, ${id})`)
              }
              return created
            })
          const clerk = yield* role('batch-clerk', [manage])
          const reviewer = yield* role('reviewer', [tree])
          const edged = yield* access.roles.setGrantableRoles(
            f.tenant,
            clerk,
            [reviewer],
            1,
            f.principal,
          )
          // the edit an administrator believed removed the appointment power
          const stripped = yield* Effect.result(
            access.roles.setPermissions(f.tenant, clerk, ['org.tree.read'], edged, f.principal),
          )
          const kept = yield* access.roles.getPermissions(f.tenant, clerk, f.principal)
          // clearing the edges first is what makes the same edit legal
          const cleared = yield* access.roles.setGrantableRoles(
            f.tenant,
            clerk,
            [],
            (yield* access.roles.getGrantableRoles(f.tenant, clerk)).version,
            f.principal,
          )
          const after = yield* Effect.result(
            access.roles.setPermissions(f.tenant, clerk, ['org.tree.read'], cleared, f.principal),
          )
          return {
            stripped: tagOf(stripped),
            reason: (stripped as { failure?: { reason?: string } }).failure?.reason,
            kept: kept.active,
            after: after._tag,
            standing: (yield* access.roles.getGrantableRoles(f.tenant, clerk)).roleIds,
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.stripped).toBe('ROLE_APPOINTMENT_INVALID')
      expect(answer.reason).toBe('granter-capability')
      // the refusal rolled back with the transaction: the office still carries
      // what holds its edges up
      expect(answer.kept).toContain('iam.grant.manage')
      expect(answer.after).toBe('Success')
      expect(answer.standing).toEqual([])
    } finally {
      await db.dispose()
    }
  })
})
