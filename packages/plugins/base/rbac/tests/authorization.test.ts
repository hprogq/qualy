import { Effect } from 'effect'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { Access } from '../src/server/index.ts'
import { grantsAtNode } from '../src/server/node-usage.ts'
import { ok, run, seed, tagOf } from './support/rbac.ts'

// What a grant lets its holder do, where, and how that is explained.

describe.runIf(postgresAvailable).concurrent('what a grant authorizes', () => {
  it('lets an administrator reach every node, and says so through the port', async () => {
    const db = await createTestContext('effect-rbac-admin')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const rbac = yield* Rbac
          return {
            atRoot: yield* rbac.canAt(f.principal, 'org.tree.manage', f.root),
            atChild: yield* rbac.canAt(f.principal, 'org.tree.manage', f.child),
            // the administrator branch is tenant-wide rather than anchored
            scope: yield* rbac.listAuthorizedScope(f.principal, 'org.tree.manage'),
            tenantCode: yield* rbac.hasPermission(f.principal, 'iam.user.read'),
            profile: yield* rbac.getProfile(f.principal),
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.atRoot).toBe(true)
      expect(answer.atChild).toBe(true)
      expect(answer.scope.tenantWide).toBe(true)
      expect(answer.tenantCode).toBe(true)
      expect(answer.profile.tenantPermissions).toContain('iam.user.read')
      expect(answer.profile.orgPermissions).toContain('org.tree.manage')
    } finally {
      await db.dispose()
    }
  })

  it('counts a resource-bound grant as standing somewhere, and nowhere in general', async () => {
    const db = await createTestContext('effect-rbac-resource-profile')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const rbac = yield* Rbac
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          // the same role the plain user holds, but granted only inside one
          // resource: authority in that round, none anywhere else
          const holder = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              select ${f.tenant}, 'Scoped Reviewer', u.user_type_id, ${f.root}
              from users u where u.tenant_id = ${f.tenant} limit 1
              returning id`),
          ).id
          yield* runSql(sql`
            insert into role_grants
              (tenant_id, user_id, role_id, org_node_id, coverage,
               resource_namespace, resource_type, resource_id)
            values (${f.tenant}, ${holder}, ${f.plainRole}, ${f.root}, 'self',
                    'assessment', 'batch', ${f.child})`)
          const scoped: Principal = { tenantId: f.tenant, userId: holder, sessionId: 's' }
          return {
            // the manifest's question: held somewhere, resource contexts included
            profile: yield* rbac.getProfile(scoped),
            // the general question: a resource-bound grant is no authority here
            general: yield* rbac.canAt(scoped, 'org.tree.manage', f.root),
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.profile.orgPermissions).toContain('org.tree.manage')
      expect(answer.general).toBe(false)
    } finally {
      await db.dispose()
    }
  })

  it('stops a self anchor at its own node, and denies as a failure', async () => {
    const db = await createTestContext('effect-rbac-deny')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const rbac = yield* Rbac
          const denied = yield* Effect.result(
            rbac.requireAt(f.anchored, 'org.tree.manage', f.child),
          )
          return {
            atAnchor: yield* rbac.canAt(f.anchored, 'org.tree.manage', f.root),
            below: yield* rbac.canAt(f.anchored, 'org.tree.manage', f.child),
            scope: yield* rbac.listAuthorizedScope(f.anchored, 'org.tree.manage'),
            denied: denied._tag === 'Failure',
            reason:
              denied._tag === 'Failure' ? (denied.failure as { _tag?: string })._tag : undefined,
          }
        }),
      )
      const answer = ok(exit)
      // self coverage reaches the anchor and nothing under it
      expect(answer.atAnchor).toBe(true)
      expect(answer.below).toBe(false)
      expect(answer.scope.tenantWide).toBe(false)
      expect(answer.scope.anchors).toHaveLength(1)
      // and a denial is a declared failure the caller must handle, not a defect
      expect(answer.denied).toBe(true)
      expect(answer.reason).toBe('ACCESS_DENIED')
    } finally {
      await db.dispose()
    }
  })

  it('stops authorizing through a permission row edited out of band', async () => {
    const db = await createTestContext('effect-rbac-repointed')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const rbac = yield* Rbac
          const before = yield* rbac.canAt(f.anchored, 'org.tree.manage', f.root)
          // the assembly-time drift check has already run and passed; this is
          // the row changing underneath it. What the registry verified is what
          // authorizes, so a row that no longer matches the declaration must
          // stop granting rather than start granting something else.
          yield* runSql(
            sql`update permissions set plugin = 'not-org' where code = 'org.tree.manage'`,
          )
          const after = yield* rbac.canAt(f.anchored, 'org.tree.manage', f.root)
          return { before, after }
        }),
      )
      const answer = ok(exit)
      expect(answer.before).toBe(true)
      expect(answer.after).toBe(false)
    } finally {
      await db.dispose()
    }
  })

  it('authorizes nothing for a code the assembly does not serve', async () => {
    const db = await createTestContext('effect-rbac-unknown')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const rbac = yield* Rbac
          // the row exists in the database but the catalog does not carry it,
          // so it must authorize nothing rather than start authorizing
          return {
            has: yield* rbac.hasPermission(f.principal, 'ghost.code'),
            canAt: yield* rbac.canAt(f.principal, 'ghost.code', f.root),
            scope: yield* rbac.listAuthorizedScope(f.principal, 'ghost.code'),
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.has).toBe(false)
      expect(answer.canAt).toBe(false)
      expect(answer.scope).toEqual({ tenantWide: false, anchors: [] })
    } finally {
      await db.dispose()
    }
  })

  it('stops a subtree anchor at a label boundary, not a string prefix', async () => {
    // org projects coverage in TypeScript with a path-prefix test while rbac
    // decides it in SQL with ltree containment. They agree only because the
    // TypeScript one compares against `anchor.path + "."`; drop that separator
    // and an anchor at `r.a` starts covering a sibling at `r.ab`. This pins the
    // case that tells the two implementations apart.
    const db = await createTestContext('effect-rbac-label')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const orgType = one<{ id: string }>(
            yield* runSql(sql`select id from org_types where tenant_id = ${f.tenant} limit 1`),
          ).id
          // r.a is the anchor; r.ab is a sibling sharing its string prefix
          const anchor = one<{ id: string }>(
            yield* runSql(sql`
              insert into org_nodes (tenant_id, parent_id, org_type_id, name, path, depth)
              values (${f.tenant}, ${f.root}, ${orgType}, 'A', 'r.a', 1) returning id`),
          ).id
          const sibling = one<{ id: string }>(
            yield* runSql(sql`
              insert into org_nodes (tenant_id, parent_id, org_type_id, name, path, depth)
              values (${f.tenant}, ${f.root}, ${orgType}, 'AB', 'r.ab', 1) returning id`),
          ).id
          const below = one<{ id: string }>(
            yield* runSql(sql`
              insert into org_nodes (tenant_id, parent_id, org_type_id, name, path, depth)
              values (${f.tenant}, ${anchor}, ${orgType}, 'Deep', 'r.a.x', 2) returning id`),
          ).id
          // move the plain role's grant to a subtree anchor at r.a
          yield* runSql(sql`
            update role_grants set org_node_id = ${anchor}, coverage = 'subtree'
            where user_id = ${f.anchored.userId}`)

          const rbac = yield* Rbac
          return {
            atAnchor: yield* rbac.canAt(f.anchored, 'org.tree.manage', anchor),
            below: yield* rbac.canAt(f.anchored, 'org.tree.manage', below),
            sibling: yield* rbac.canAt(f.anchored, 'org.tree.manage', sibling),
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.atAnchor).toBe(true)
      expect(answer.below).toBe(true)
      // the one that matters: r.ab is not inside r.a
      expect(answer.sibling).toBe(false)
    } finally {
      await db.dispose()
    }
  })

  it('explains a decision with the predicate that made it', async () => {
    const db = await createTestContext('effect-explain')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const rbac = yield* Rbac
          // the anchored holder: one org capability, at the root, self only
          const here = yield* access.diagnostics.explain(f.tenant, f.anchored.userId, f.root)
          const below = yield* access.diagnostics.explain(f.tenant, f.anchored.userId, f.child)
          const decided = yield* rbac.canAt(f.anchored, 'org.tree.manage', f.child)
          const evaluated = yield* access.diagnostics.evaluate(f.tenant, {
            userId: f.anchored.userId,
            permissionCode: 'org.tree.manage',
            orgNodeId: f.root,
          })
          // an org capability asked about without saying where has no answer
          const nowhere = yield* Effect.result(
            access.diagnostics.evaluate(f.tenant, {
              userId: f.anchored.userId,
              permissionCode: 'org.tree.manage',
            }),
          )
          const unknown = yield* Effect.result(
            access.diagnostics.evaluate(f.tenant, {
              userId: f.anchored.userId,
              permissionCode: 'nope.code',
              orgNodeId: f.root,
            }),
          )
          return { here, below, decided, evaluated, nowhere, unknown }
        }),
      )
      const answer = ok(exit)
      expect(answer.here.map((row) => row.code)).toEqual(['org.tree.manage'])
      // the explanation names the grant, which is what makes it actionable
      expect(answer.here[0]!.sources[0]!.target).toMatchObject({
        kind: 'org-node',
        coverage: 'self',
      })
      // and it stops exactly where the decision stops
      expect(answer.below).toEqual([])
      expect(answer.decided).toBe(false)
      expect(answer.evaluated.allowed).toBe(true)
      expect(answer.evaluated.sources).toHaveLength(1)
      expect(tagOf(answer.nowhere)).toBe('ACCESS_TARGET_REQUIRED')
      expect(tagOf(answer.unknown)).toBe('PERMISSION_NOT_FOUND')
    } finally {
      await db.dispose()
    }
  })

  it('leaves a disabled role off what its holder holds, and marks it where it is administered', async () => {
    const db = await createTestContext('effect-grant-disabled-role')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const before = yield* access.grants.held(f.tenant, f.anchored.userId)
          yield* runSql(sql`update roles set status = 'disabled' where id = ${f.plainRole}`)
          const after = yield* access.grants.held(f.tenant, f.anchored.userId)
          const listed = yield* access.grants.list(
            f.tenant,
            { userId: f.anchored.userId },
            yield* access.grantScopeFor(f.principal),
          )
          return {
            before: before.map((row) => row.roleId),
            after: after.map((row) => row.roleId),
            listed: listed.map((row) => [row.roleId, row.roleStatus]),
            role: f.plainRole,
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.before).toEqual([answer.role])
      // every decision reads a disabled role as holding nothing
      expect(answer.after).toEqual([])
      // the administrator still sees the grant, and that its role is off
      expect(answer.listed).toEqual([[answer.role, 'disabled']])
    } finally {
      await db.dispose()
    }
  })

  it('explains a unit in the bin the same way the decision answers for it', async () => {
    const db = await createTestContext('effect-explain-binned')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const rbac = yield* Rbac
          yield* runSql(sql`update org_nodes set deleted_at = now() where id = ${f.child}`)
          const evaluated = yield* Effect.result(
            access.diagnostics.evaluate(f.tenant, {
              userId: f.user,
              permissionCode: 'org.tree.manage',
              orgNodeId: f.child,
            }),
          )
          return {
            decided: yield* rbac.canAt(f.principal, 'org.tree.manage', f.child),
            explained: evaluated._tag === 'Success' ? evaluated.success.allowed : tagOf(evaluated),
          }
        }),
      )
      // restoring a binned unit is authorized there, so the explanation of
      // that authority cannot claim the unit does not exist
      expect(ok(exit)).toEqual({ decided: true, explained: true })
    } finally {
      await db.dispose()
    }
  })

  it('explains a tenant capability the same way require does, node or no node', async () => {
    const db = await createTestContext('effect-explain-tenant')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const access = yield* Access
          const rbac = yield* Rbac
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const users = one<{ id: string }>(
            yield* runSql(sql`
              insert into permissions (code, plugin, name, target_kind)
              values ('iam.user.read', 'iam', 'users', 'tenant')
              on conflict (code) do update set code = excluded.code returning id`),
          ).id
          // an ordinary tenant role, not the recovery account: its grant is
          // tenant-wide, so anchor and coverage are null together
          const officer = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode,
                                 eligibility_mode)
              values (${f.tenant}, 'registry', 'Registry', 'tenant', 'active', 'explicit',
                      'unrestricted')
              returning id`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            values (${f.tenant}, ${officer}, ${users})`)
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id)
            values (${f.tenant}, ${f.anchored.userId}, ${officer})`)
          const evaluated = yield* access.diagnostics.evaluate(f.tenant, {
            userId: f.anchored.userId,
            permissionCode: 'iam.user.read',
            orgNodeId: f.root,
          })
          return {
            decided: yield* rbac.hasPermission(f.anchored, 'iam.user.read'),
            evaluated,
            atRoot: (yield* access.diagnostics.explain(f.tenant, f.anchored.userId, f.root)).map(
              (row) => row.code,
            ),
            // the org side is unchanged: self coverage still stops at its
            // own node, so naming a node cannot start admitting everything
            atChild: (yield* access.diagnostics.explain(f.tenant, f.anchored.userId, f.child)).map(
              (row) => row.code,
            ),
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.decided).toBe(true)
      expect(answer.evaluated.allowed).toBe(true)
      expect(answer.evaluated.sources).toHaveLength(1)
      expect(answer.evaluated.sources[0]!.target).toMatchObject({ kind: 'tenant' })
      expect(answer.atRoot).toContain('iam.user.read')
      expect(answer.atRoot).toContain('org.tree.manage')
      expect(answer.atChild).toEqual(['iam.user.read'])
    } finally {
      await db.dispose()
    }
  })
})

describe.runIf(postgresAvailable)('organization grant usage', () => {
  it('counts only in-force grants as live and retains expired and future records as history', async () => {
    const db = await createTestContext('rbac-node-validity')
    try {
      const result = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const f = yield* seed()
            const reporter = yield* grantsAtNode.bind
            const live = yield* reporter(f.tenant, f.root)
            yield* runSql(
              sql`update role_grants set valid_until=now()-interval '1 day' where tenant_id=${f.tenant} and org_node_id=${f.root}`,
            )
            const expired = yield* reporter(f.tenant, f.root)
            yield* runSql(
              sql`update role_grants set valid_until=null,valid_from=now()+interval '1 day' where tenant_id=${f.tenant} and org_node_id=${f.root}`,
            )
            const future = yield* reporter(f.tenant, f.root)
            return { live, expired, future }
          }),
        ),
      )
      const counts = (rows: typeof result.live) =>
        rows.map((row) => [row.kind, row.count, row.clearable])
      expect(counts(result.live)).toEqual([
        ['grants', 1, true],
        ['grant-history', 0, false],
      ])
      expect(counts(result.expired)).toEqual([
        ['grants', 0, true],
        ['grant-history', 1, false],
      ])
      expect(counts(result.future)).toEqual([
        ['grants', 0, true],
        ['grant-history', 1, false],
      ])
      expect(result.expired[0]!.examples).toEqual([])
    } finally {
      await db.dispose()
    }
  })
})
