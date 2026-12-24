import { Effect } from 'effect'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import { transaction } from '@qualy/plugin-database/server'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { db as rbacDb } from '../src/server/db.ts'
import { Access } from '../src/server/index.ts'
import { ok, run, seed, tagOf } from './support/rbac.ts'

// The administrators of a tenant, of whom one is always left.

describe.runIf(postgresAvailable).concurrent('the administrators of a tenant', () => {
  it("keeps the last administrator, reading the caller's uncommitted state", async () => {
    const db = await createTestContext('effect-rbac-last-admin')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const rbac = yield* Rbac
          const disable = rbacDb.query((k) =>
            k.updateTable('User').set({ enabled: false }).where('id', '=', f.user).execute(),
          )
          const before = yield* Effect.result(rbac.assertTenantKeepsAdministrator(f.tenant))
          // disable the only administrator inside a transaction, then ask:
          // the check has to see the write that has not committed yet. The
          // caller opens its transaction the way auth does, which is what
          // decides whether the check lands on the same connection.
          const after = yield* Effect.result(
            transaction(
              Effect.gen(function* () {
                yield* disable
                yield* rbac.assertTenantKeepsAdministrator(f.tenant)
              }),
            ),
          )
          const stillEnabled = yield* rbacDb.query((k) =>
            k
              .selectFrom('User')
              .select('enabled')
              .where('id', '=', f.user)
              .executeTakeFirstOrThrow(),
          )
          return {
            beforeOk: before._tag === 'Success',
            refused: after._tag === 'Failure',
            rolledBack: stillEnabled.enabled,
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.beforeOk).toBe(true)
      // it saw the uncommitted disable, which is the whole reason this check
      // has to run on the caller's connection
      expect(answer.refused).toBe(true)
      // and refusing rolled the caller's own write back
      expect(answer.rolledBack).toBe(true)
    } finally {
      await db.dispose()
    }
  })

  it('reserves the administrator role for someone who already holds it', async () => {
    const db = await createTestContext('effect-grant-admin')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          // give the anchored user tenant-wide grant administration, which is
          // authority over grants but not over the administrator role
          const permission = one<{ id: string }>(
            yield* runSql(sql`
              insert into permissions (code, plugin, name, target_kind)
              values ('iam.tenant-grant.manage','iam','manage tenant grants','tenant')
              on conflict (code) do update set code = excluded.code returning id`),
          ).id
          const role = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode)
              values (${f.tenant},'granter','Granter','tenant','active','explicit') returning id`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            values (${f.tenant}, ${role}, ${permission})`)
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id)
            values (${f.tenant}, ${f.anchored.userId}, ${role})`)

          const access = yield* Access
          // f.role is the canonical administrator; the target is somebody
          // else, because handing a role to oneself is refused before this
          const refused = yield* Effect.result(
            access.grants.grant(
              f.tenant,
              { userId: f.user, roleId: f.role, target: { kind: 'tenant' } },
              f.anchored,
            ),
          )
          // whereas the existing administrator may
          const allowed = yield* Effect.result(
            access.grants.grant(
              f.tenant,
              { userId: f.anchored.userId, roleId: f.role, target: { kind: 'tenant' } },
              f.principal,
            ),
          )
          return { refused: tagOf(refused), allowed: allowed._tag }
        }),
      )
      const answer = ok(exit)
      // The bind escape hatch must not be a route to becoming superuser. Its
      // own code, not a plain denial: the client has a sentence for this case,
      // and collapsing it into ACCESS_DENIED made that sentence unreachable.
      expect(answer.refused).toBe('TENANT_ADMIN_REQUIRED')
      expect(answer.allowed).toBe('Success')
    } finally {
      await db.dispose()
    }
  })

  it('stops counting an administrator whose own grant has been withdrawn', async () => {
    const db = await createTestContext('effect-grant-revoked-admin')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const f = yield* seed()
          const access = yield* Access
          const newcomer = (name: string) =>
            Effect.map(
              runSql(sql`
                insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
                values (${f.tenant}, ${name}, ${f.userType}, ${f.root}) returning id`),
              (result) => one<{ id: string }>(result).id,
            )
          const first = yield* newcomer('Hopper')
          const second = yield* newcomer('Lovelace')

          // Grace keeps an ordinary tenant-grant authority of her own, so
          // that withdrawing the administrator grant leaves her able to
          // reach this decision at all. Without it she is refused one gate
          // earlier and the reservation is never asked.
          const permission = one<{ id: string }>(
            yield* runSql(sql`
              insert into permissions (code, plugin, name, target_kind)
              values ('iam.tenant-grant.manage','iam','manage tenant grants','tenant')
              on conflict (code) do update set code = excluded.code returning id`),
          ).id
          const granter = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode)
              values (${f.tenant},'granter','Granter','tenant','active','explicit') returning id`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            values (${f.tenant}, ${granter}, ${permission})`)
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id)
            values (${f.tenant}, ${f.anchored.userId}, ${granter})`)
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id)
            values (${f.tenant}, ${f.anchored.userId}, ${f.role})`)

          // while the administrator grant stands, handing the role on is hers
          const before = yield* Effect.result(
            access.grants.grant(
              f.tenant,
              { userId: first, roleId: f.role, target: { kind: 'tenant' } },
              f.anchored,
            ),
          )
          // withdrawn, not deleted: the row stays as the record of an
          // authority that existed, and carries nothing from here on
          yield* runSql(sql`
            update role_grants set revoked_at = now()
             where tenant_id = ${f.tenant} and user_id = ${f.anchored.userId}
               and role_id = ${f.role}`)
          const after = yield* Effect.result(
            access.grants.grant(
              f.tenant,
              { userId: second, roleId: f.role, target: { kind: 'tenant' } },
              f.anchored,
            ),
          )
          return { before: before._tag, after: tagOf(after) }
        }),
      )
      const answer = ok(exit)
      // Two things hang on this answer - the bypass of the whole appointment
      // graph, and the reservation on the administrator role itself - so a
      // grant that no longer stands must not keep either of them alive.
      expect(answer.before).toBe('Success')
      expect(answer.after).toBe('TENANT_ADMIN_REQUIRED')
    } finally {
      await db.dispose()
    }
  })

  it('offers the administrator grant for revoking only to an administrator', async () => {
    const db = await createTestContext('effect-grant-admin-manageable')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const rbac = yield* Rbac
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          // a clerk who administers tenant-wide grants and is no administrator
          const clerk = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode)
              values (${f.tenant}, 'iam-clerk', 'IAM clerk', 'tenant', 'active', 'explicit')
              returning id`),
          ).id
          for (const code of ['iam.tenant-grant.read', 'iam.tenant-grant.manage']) {
            const permission = one<{ id: string }>(
              yield* runSql(sql`
                insert into permissions (code, plugin, name, target_kind)
                values (${code}, 'rbac', ${code}, 'tenant')
                on conflict (code) do update set code = excluded.code returning id`),
            ).id
            yield* runSql(sql`
              insert into role_permissions (tenant_id, role_id, permission_id)
              values (${f.tenant}, ${clerk}, ${permission})`)
          }
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id)
            values (${f.tenant}, ${f.anchored.userId}, ${clerk})`)
          const manageable = (actor: Principal) =>
            Effect.gen(function* () {
              const rows = yield* access.grants.list(
                f.tenant,
                {},
                yield* access.grantScopeFor(actor),
              )
              return Object.fromEntries(
                rows
                  .filter((row) => row.orgNodeId === null)
                  .map((row) => [row.roleCode, row.manageable]),
              )
            })
          const adminGrant = one<{ id: string }>(
            yield* runSql(sql`
              select id from role_grants where tenant_id = ${f.tenant} and role_id = ${f.role}`),
          ).id
          // the write the press would send, for the same answer
          const pressed = yield* Effect.result(
            access.grants.revoke(f.tenant, adminGrant, f.anchored, (tenantId) =>
              rbac.assertTenantKeepsAdministrator(tenantId),
            ),
          )
          return {
            clerk: yield* manageable(f.anchored),
            administrator: yield* manageable(f.principal),
            pressed: tagOf(pressed),
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.clerk).toEqual({ admin: false, 'iam-clerk': true })
      expect(answer.pressed).toBe('TENANT_ADMIN_REQUIRED')
      expect(answer.administrator).toEqual({ admin: true, 'iam-clerk': true })
    } finally {
      await db.dispose()
    }
  })
})

describe
  .runIf(postgresAvailable)
  .concurrent('administering a person, measured by what they hold', () => {
    it('answers whether an actor could give somebody everything they hold now', async () => {
      const db = await createTestContext('effect-rbac-confer-holdings')
      try {
        const exit = await run(
          db.url,
          Effect.gen(function* () {
            const f = yield* seed()
            const rbac = yield* Rbac
            const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
            const manage = one<{ id: string }>(
              yield* runSql(sql`
              insert into permissions (code, plugin, name, target_kind)
              values ('iam.grant.manage', 'rbac', 'manage grants', 'org-node')
              on conflict (code) do update set code = excluded.code returning id`),
            ).id
            const orgRole = (code: string, status: 'active' | 'disabled' = 'active') =>
              Effect.map(
                runSql(sql`
                insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
                values (${f.tenant}, ${code}, ${code}, 'org', ${status}, 'explicit', 'unrestricted')
                returning id`),
                (result) => one<{ id: string }>(result).id,
              )
            const person = (name: string) =>
              Effect.map(
                runSql(sql`
                insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
                values (${f.tenant}, ${name}, ${f.userType}, ${f.child}) returning id`),
                (result) => one<{ id: string }>(result).id,
              )
            const hold = (
              userId: string,
              roleId: string,
              orgNodeId: string,
              coverage: 'self' | 'subtree',
              resourceId: string | null = null,
            ) =>
              runSql(sql`
              insert into role_grants
                (tenant_id, user_id, role_id, org_node_id, coverage,
                 resource_namespace, resource_type, resource_id)
              values (${f.tenant}, ${userId}, ${roleId}, ${orgNodeId}, ${coverage},
                ${resourceId === null ? null : 'probe'}, ${resourceId === null ? null : 'thing'},
                ${resourceId})`)

            // the personnel office: grant administration and one appointment
            // edge, to the seed's ordinary role
            const personnel = yield* orgRole('personnel')
            yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            values (${f.tenant}, ${personnel}, ${manage})`)
            yield* runSql(sql`
            insert into role_grant_rules (tenant_id, granter_role_id, target_role_id)
            values (${f.tenant}, ${personnel}, ${f.plainRole})`)
            const unappointed = yield* orgRole('unappointed')
            const retired = yield* orgRole('retired', 'disabled')

            const wide = yield* person('Pat')
            yield* hold(wide, personnel, f.root, 'subtree')
            const narrow = yield* person('Sam')
            yield* hold(narrow, personnel, f.root, 'self')

            const nobody = yield* person('Nobody')
            const across = yield* person('Kim')
            yield* hold(across, f.plainRole, f.root, 'subtree')
            const elsewhere = yield* person('Lee')
            yield* hold(elsewhere, unappointed, f.root, 'self')
            const lapsedOffice = yield* person('Ann')
            yield* hold(lapsedOffice, retired, f.child, 'subtree')
            const confined = yield* person('Bo')
            yield* hold(
              confined,
              f.plainRole,
              f.child,
              'self',
              '00000000-0000-0000-0000-00000000000b',
            )

            const as = (userId: string): Principal => ({
              tenantId: f.tenant,
              userId,
              sessionId: 's',
            })
            const asks = (actor: string, userId: string) =>
              rbac.mayConferHoldings({ tenantId: f.tenant, actor: as(actor), userId })
            return {
              // only an administrator could hand out the administrator role
              adminByAnchored: yield* asks(f.anchored.userId, f.user),
              adminByPersonnel: yield* asks(wide, f.user),
              adminByAdmin: yield* asks(f.user, f.user),
              plainByAdmin: yield* asks(f.user, f.anchored.userId),
              // the edge and the reach, both at once
              plainByWide: yield* asks(wide, f.anchored.userId),
              subtreeByWide: yield* asks(wide, across),
              subtreeByNarrow: yield* asks(narrow, across),
              // an office the actor has no edge to
              unappointedByWide: yield* asks(wide, elsewhere),
              // holding nothing
              nobodyByNarrow: yield* asks(narrow, nobody),
              // a role disabled for now is still held, and all of it comes
              // back the day the role is enabled again
              disabledByNarrow: yield* asks(narrow, lapsedOffice),
              disabledByAdmin: yield* asks(f.user, lapsedOffice),
              // authority confined to one resource is authority there
              confinedByNarrow: yield* asks(narrow, confined),
              confinedByWide: yield* asks(wide, confined),
            }
          }),
        )
        expect(ok(exit)).toEqual({
          adminByAnchored: false,
          adminByPersonnel: false,
          adminByAdmin: true,
          plainByAdmin: true,
          plainByWide: true,
          subtreeByWide: true,
          subtreeByNarrow: false,
          unappointedByWide: false,
          nobodyByNarrow: true,
          disabledByNarrow: false,
          disabledByAdmin: true,
          confinedByNarrow: false,
          confinedByWide: true,
        })
      } finally {
        await db.dispose()
      }
    })
  })
