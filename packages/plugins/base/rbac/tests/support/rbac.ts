import { Effect, Exit, Layer } from 'effect'
import { sql } from 'kysely'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { entities as auditEntities } from '@qualy/plugin-audit/db'
import { serviceLayer as auditLayer } from '@qualy/plugin-audit/server'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import type { Orm } from '@qualy/plugin-database/server'
import { databaseFor, runSql } from '@qualy/plugin-database/testkit'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { permissions as rbacPermissions } from '@qualy/plugin-rbac/permissions'
import { UiAuthorizer } from '@qualy/plugin-ui-registry/server/authorizer'
import { uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import type { ActivePermission, Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import type { AccessReading } from '@qualy/rbac-contract/reading'
import { booted } from '@qualy/rbac-contract/testkit'
import { literal } from '@qualy/text'
import { accessActions } from '../../src/actions.ts'
import { entities as rbacEntities } from '../../src/db/entities.ts'
import { Access, serviceLayer as rbacLayer } from '../../src/server/index.ts'

// rbac under Effect, answering against a real database.
//
// The point is not that it runs. It is that the decisions are the ones the
// cordis service already makes, because both execute the same statements from
// src/queries.ts. An authorization system that exists twice is two systems
// that agree until one is edited, and the divergence would not look like a
// bug: it would look like an answer.

const catalog: readonly ActivePermission[] = [
  // rbac's real declarations plus the codes these fixtures grant: the catalog
  // is a prepare-phase value now, so the harness states the whole of it
  ...compileCatalog([{ owner: 'rbac', permissions: rbacPermissions }]),
  { code: 'org.tree.read', name: literal('read'), target: 'org-node', plugin: 'org' },
  { code: 'org.tree.manage', name: literal('manage'), target: 'org-node', plugin: 'org' },
  { code: 'iam.user.read', name: literal('users'), target: 'tenant', plugin: 'iam' },
]

// what the orm must know for a query to name a table
const closure = [...orgEntities, ...authEntities, ...rbacEntities, ...auditEntities] as const

const stack = (url: string) =>
  booted(
    rbacLayer.pipe(
      // provideMerge rather than provide: the tests write fixtures through the
      // same Database the layer uses, so it has to stay available above
      // the writer the audited services record through, on the same database
      Layer.provideMerge(
        auditLayer.pipe(
          Layer.provide(
            Layer.succeed(
              AuditActionCatalog,
              compileActionCatalog([{ owner: 'rbac', actions: accessActions }]),
            ),
          ),
        ),
      ),
      Layer.provideMerge(Layer.mergeAll(uiLayer, databaseFor(url, { entities: closure }))),
    ),
    { catalog },
  )

export const run = <A, E>(
  url: string,
  effect: Effect.Effect<A, E, Rbac | Access | AccessReading | Orm | UiAuthorizer>,
) => Effect.runPromiseExit(Effect.provide(effect, stack(url)))

export const tagOf = (result: { _tag: string; failure?: unknown }) =>
  result._tag === 'Failure' ? (result.failure as { _tag?: string })._tag : undefined

export const ok = <A, E>(exit: Exit.Exit<A, E>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${JSON.stringify(exit.cause)}`)
}

/** a tenant with a root node, an administrator role and one holder */
export const seed = Effect.fn('seed')(function* () {
  const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
  const tenant = one<{ id: string }>(
    yield* runSql(sql`insert into tenants (slug, name) values ('t', 'T') returning id`),
  ).id

  // the door the sign-in predicate looks for: without one enabled
  // provider admitting a type, nobody of that type can ever sign in
  yield* runSql(sql`
    insert into auth_providers (tenant_id, code, type, name)
    values (${tenant}, 'local', 'local', 'Local')`)
  const orgType = one<{ id: string }>(
    yield* runSql(sql`
      insert into org_types (tenant_id, name) values (${tenant}, 'U') returning id`),
  ).id
  const root = one<{ id: string }>(
    yield* runSql(sql`
      insert into org_nodes (tenant_id, org_type_id, name, path, depth)
      values (${tenant}, ${orgType}, 'Root', 'r', 0) returning id`),
  ).id
  const child = one<{ id: string }>(
    yield* runSql(sql`
      insert into org_nodes (tenant_id, parent_id, org_type_id, name, path, depth)
      values (${tenant}, ${root}, ${orgType}, 'Child', 'r.c', 1) returning id`),
  ).id
  const userType = one<{ id: string }>(
    yield* runSql(sql`
      insert into user_types (tenant_id, code, name, placement_mode)
      values (${tenant}, 'staff', 'Staff', 'unrestricted') returning id`),
  ).id
  const user = one<{ id: string }>(
    yield* runSql(sql`
      insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
      values (${tenant}, 'Ada', ${userType}, ${root}) returning id`),
  ).id
  const role = one<{ id: string }>(
    yield* runSql(sql`
      insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
      values (${tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
      returning id`),
  ).id
  // tenant-wide: anchor and coverage are null together, which is what
  // chk_role_grants_anchor requires and what a tenant role means
  yield* runSql(sql`
    insert into role_grants (tenant_id, user_id, role_id)
    values (${tenant}, ${user}, ${role})`)
  // a second holder with an ordinary role carrying one org permission,
  // anchored at the root with self coverage. The admin role cannot be demoted
  // to test denial: chk_roles_tenant_admin_shape forbids it, correctly.
  const plainUser = one<{ id: string }>(
    yield* runSql(sql`
      insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
      values (${tenant}, 'Grace', ${userType}, ${root}) returning id`),
  ).id
  const plainRole = one<{ id: string }>(
    yield* runSql(sql`
      insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
        values (${tenant}, 'local', 'Local', 'org', 'active', 'explicit', 'allow-list') returning id`),
  ).id
  const permission = one<{ id: string }>(
    yield* runSql(sql`
      insert into permissions (code, plugin, name, target_kind)
      values ('org.tree.manage', 'org', 'manage', 'org-node')
      on conflict (code) do update set code = excluded.code returning id`),
  ).id
  yield* runSql(sql`
    insert into role_permissions (tenant_id, role_id, permission_id)
    values (${tenant}, ${plainRole}, ${permission})`)
  yield* runSql(sql`
    insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
    values (${tenant}, ${plainUser}, ${plainRole}, ${root}, 'self')`)

  const principal: Principal = { tenantId: tenant, userId: user, sessionId: 's' }
  const anchored: Principal = { tenantId: tenant, userId: plainUser, sessionId: 's' }
  return { tenant, root, child, user, role, plainUser, plainRole, userType, principal, anchored }
})
