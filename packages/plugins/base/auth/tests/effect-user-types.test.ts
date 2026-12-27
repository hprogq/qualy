import { booted } from '@qualy/rbac-contract/testkit'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import { permissions as orgPermissions } from '@qualy/plugin-org/permissions'
import { permissions as authPermissions } from '@qualy/plugin-auth/permissions'
import { permissions as rbacPermissions } from '@qualy/plugin-rbac/permissions'
import { uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import { sql } from 'kysely'
import type { Principal } from '@qualy/rbac-contract'
import { Effect, Exit, Layer } from 'effect'
import { describe, expect, it } from 'vitest'
import { authClosure } from './support/closure.ts'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  runSql,
} from '@qualy/plugin-database/testkit'
import { type Orm } from '@qualy/plugin-database/server'
import { serviceLayer as rbacLayer } from '@qualy/plugin-rbac/server'
import { serviceLayer as auditLayer } from '@qualy/plugin-audit/server'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { userActions } from '@qualy/plugin-auth/actions'
import { SYSTEM_ACCOUNT_USER_TYPE } from '../src/constants.ts'
import { loginDriversLayer, registerLoginDriver } from '@qualy/auth-contract/login'
import { driver as localDriver } from '@qualy/plugin-auth-local'
import { AuthConfig } from '../src/server/auth-config.ts'
import { Iam } from '../src/server/index.ts'
import { serviceLayer as authLayer } from '../src/server/index.ts'
import { secretsLayer } from '@qualy/plugin-secrets/testkit'
import { captchaLayer } from '@qualy/plugin-captcha/testkit'

// User types under Effect.
//
// A type carries no authority, so what is worth testing is not what it grants
// but what it keeps possible: a tenant that can still administer itself, and a
// role that still admits somebody. Both of those fail quietly.

// the same declarations production compiles, stamped the same way
const catalog = compileCatalog([
  { owner: 'org', permissions: orgPermissions },
  { owner: 'auth', permissions: authPermissions },
  { owner: 'rbac', permissions: rbacPermissions },
])

const stack = (url: string) =>
  booted(
    authLayer.pipe(
      Layer.provideMerge(rbacLayer),
      // the writer the auth services record through, on the same database
      Layer.provideMerge(
        auditLayer.pipe(
          Layer.provide(
            Layer.succeed(
              AuditActionCatalog,
              compileActionCatalog([{ owner: 'auth', actions: userActions }]),
            ),
          ),
        ),
      ),
      Layer.provideMerge(captchaLayer),
      Layer.provideMerge(secretsLayer),
      Layer.provideMerge(
        Layer.mergeAll(
          databaseFor(url, { entities: authClosure }),
          // the password door, which is what a tenant recovers itself through
          registerLoginDriver(localDriver).pipe(Layer.provideMerge(loginDriversLayer)),
          uiLayer,
          Layer.succeed(
            AuthConfig,
            AuthConfig.of({
              defaultTenantSlug: 'default',
              sessionTtlSeconds: 604_800,
              secureCookies: false,
              sessionCookieName: 'qualy_session',
            }),
          ),
        ),
      ),
    ),
    { catalog },
  )

const run = <A, E>(url: string, effect: Effect.Effect<A, E, Iam | Orm>) =>
  Effect.runPromiseExit(Effect.provide(effect, stack(url)))

const ok = <A, E>(exit: Exit.Exit<A, E>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${JSON.stringify(exit.cause)}`)
}

type Changes = Parameters<Iam['Service']['userTypes']['changeRules']>[1]

/** one saving of the rules, of which most say nothing */
const changing = (said: {
  units?: Partial<Changes['units']>
  ways?: Partial<Changes['ways']>
}): Changes => ({
  units: { allow: [], forbid: [], everywhere: [], ...said.units },
  ways: { allow: [], forbid: [], ...said.ways },
})

const tagOf = (result: { _tag: string; failure?: unknown }) =>
  result._tag === 'Failure' ? (result.failure as { _tag?: string })._tag : undefined

const seed = Effect.fn('seed')(function* () {
  const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
  const tenant = one<{ id: string }>(
    yield* runSql(sql`insert into tenants (slug, name) values ('t','T') returning id`),
  ).id

  // the platform's password door, which the recovery account signs in through
  const door = one<{ id: string }>(
    yield* runSql(sql`
      insert into auth_providers (tenant_id, code, type, name, is_system)
      values (${tenant}, 'local', 'local', 'Local', true) returning id`),
  ).id
  const orgType = one<{ id: string }>(
    yield* runSql(
      sql`insert into org_types (tenant_id, name) values (${tenant}, 'U') returning id`,
    ),
  ).id
  const node = one<{ id: string }>(
    yield* runSql(sql`
      insert into org_nodes (tenant_id, org_type_id, name, path, depth)
      values (${tenant}, ${orgType}, 'Root', 'r', 0) returning id`),
  ).id
  const makeType = (code: string, isSystem = false) =>
    runSql(sql`
      insert into user_types (tenant_id, code, name, placement_mode, is_system)
      values (${tenant}, ${code}, ${code}, 'unrestricted', ${isSystem}) returning id`)
  const staff = one<{ id: string }>(yield* makeType('staff')).id
  const system = one<{ id: string }>(yield* makeType(SYSTEM_ACCOUNT_USER_TYPE, true)).id

  // a tenant that can administer itself. Without this every channel-closing
  // edit is refused, which is correct but would make the test measure the
  // wrong thing.
  const admin = one<{ id: string }>(
    yield* runSql(sql`
      insert into users (tenant_id, display_name, user_type_id, primary_org_node_id, email)
      values (${tenant}, 'Ada', ${system}, ${node}, 'root@t.example') returning id`),
  ).id
  // and the recovery account can sign in through it
  yield* runSql(sql`
    insert into user_auth_bindings (tenant_id, user_id, auth_provider_id, subject, credential_hash)
    values (${tenant}, ${admin}, ${door}, null, 'digest')`)
  const adminRole = one<{ id: string }>(
    yield* runSql(sql`
      insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
      values (${tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
      returning id`),
  ).id
  yield* runSql(sql`
    insert into role_grants (tenant_id, user_id, role_id) values (${tenant}, ${admin}, ${adminRole})`)

  const as: Principal = { tenantId: tenant, userId: admin, sessionId: 'seed' }
  return { tenant, node, staff, system, as }
})

describe.runIf(postgresAvailable).concurrent('user types', () => {
  it('refuses an edit whose expected version has moved on', async () => {
    const db = await createTestContext('effect-ut-version')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const iam = yield* Iam
          const next = yield* iam.userTypes.update(f.tenant, f.staff, { name: 'Staff!' }, 1, f.as)
          // the caller still holding version 1 is refused, and told where it is
          const stale = yield* Effect.result(
            iam.userTypes.update(f.tenant, f.staff, { name: 'Again' }, 1, f.as),
          )
          return {
            next,
            tag: tagOf(stale),
            current:
              stale._tag === 'Failure'
                ? (stale.failure as { currentVersion?: number }).currentVersion
                : undefined,
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.next).toBe(2)
      expect(answer.tag).toBe('USER_TYPE_VERSION_CONFLICT')
      // the current version travels with the refusal so a client can re-read
      expect(answer.current).toBe(2)
    } finally {
      await db.dispose()
    }
  })

  // The version is optimistic concurrency, so bumping it is a claim that the
  // stored value moved. A form re-saved with every field at its current value
  // makes no such claim, and used to invalidate every editor holding the old
  // version - the exact spurious conflict the version exists to prevent.
  it('leaves the version alone when a patch states only values already stored', async () => {
    const db = await createTestContext('effect-ut-noop')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const iam = yield* Iam
          const named = yield* iam.userTypes.update(f.tenant, f.staff, { name: 'Staff!' }, 1, f.as)
          const resaved = yield* iam.userTypes.update(
            f.tenant,
            f.staff,
            { name: 'Staff!' },
            named,
            f.as,
          )
          // and a caller still holding that version can still make a real edit
          const real = yield* iam.userTypes.update(
            f.tenant,
            f.staff,
            { name: 'Staff?' },
            resaved,
            f.as,
          )
          return { named, resaved, real }
        }),
      )
      const answer = ok(exit)
      expect(answer.named).toBe(2)
      expect(answer.resaved).toBe(2)
      expect(answer.real).toBe(3)
    } finally {
      await db.dispose()
    }
  })

  it('keeps a door open to the type a tenant recovers itself with', async () => {
    const db = await createTestContext('effect-ut-recovery')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const iam = yield* Iam
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const provider = one<{ id: string; version: number }>(
            yield* runSql(
              sql`select id, version from auth_providers where tenant_id = ${f.tenant}`,
            ),
          )
          // narrowing the only door past the recovery account is refused: a
          // tenant that cannot sign its system account in cannot recover
          const closed = yield* Effect.result(
            iam.providers.setAudience(
              f.tenant,
              provider.id,
              { mode: 'allow-list', userTypeIds: [f.staff] },
              provider.version,
              f.as,
            ),
          )
          // an audience that keeps the recovery account is an ordinary edit
          const kept = yield* iam.providers.setAudience(
            f.tenant,
            provider.id,
            { mode: 'allow-list', userTypeIds: [f.staff, f.system] },
            provider.version,
            f.as,
          )
          const read = (yield* iam.providers.list(f.tenant)).find((row) => row.id === provider.id)!
          return { closed: tagOf(closed), kept, read }
        }),
      )
      const answer = ok(exit)
      expect(answer.closed).toBe('RECOVERY_CHANNEL_REQUIRED')
      expect(answer.kept).toBe(2)
      expect(answer.read.version).toBe(2)
      expect(answer.read.audience.mode).toBe('allow-list')
    } finally {
      await db.dispose()
    }
  })

  it('refuses to disable or delete a type people still hold', async () => {
    const db = await createTestContext('effect-ut-in-use')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          yield* runSql(sql`
            insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
            values (${f.tenant}, 'Ada', ${f.staff}, ${f.node})`)
          const iam = yield* Iam
          const disable = yield* Effect.result(
            iam.userTypes.setEnabled(f.tenant, f.staff, false, 1, f.as),
          )
          const remove = yield* Effect.result(iam.userTypes.remove(f.tenant, f.staff, 1, f.as))
          return {
            disable: tagOf(disable),
            count:
              disable._tag === 'Failure'
                ? (disable.failure as { userCount?: number }).userCount
                : undefined,
            remove: tagOf(remove),
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.disable).toBe('USER_TYPE_IN_USE')
      // the count says how many people must be moved first
      expect(answer.count).toBe(1)
      expect(answer.remove).toBe('USER_TYPE_IN_USE')
    } finally {
      await db.dispose()
    }
  })

  it('refuses to delete a type a record kept elsewhere still names', async () => {
    const db = await createTestContext('effect-ut-referenced')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const guest = one<{ id: string }>(
            yield* runSql(sql`
              insert into user_types (tenant_id, code, name, placement_mode)
              values (${f.tenant}, 'guest', 'guest', 'unrestricted') returning id`),
          ).id
          // Tables auth does not know, the way a batch keeps the type each
          // participant was when it listed them: one refusing at once, one
          // at the end of the statement, since either is a plugin's choice.
          yield* runSql(sql`
            create table kept_at_once (
              tenant_id uuid not null,
              user_type_id uuid not null,
              foreign key (tenant_id, user_type_id)
                references user_types (tenant_id, id) on delete restrict
            )`)
          yield* runSql(sql`
            create table kept_after (
              tenant_id uuid not null,
              user_type_id uuid not null,
              foreign key (tenant_id, user_type_id)
                references user_types (tenant_id, id) on delete no action
            )`)
          yield* runSql(sql`
            insert into kept_at_once (tenant_id, user_type_id) values (${f.tenant}, ${f.staff})`)
          yield* runSql(sql`
            insert into kept_after (tenant_id, user_type_id) values (${f.tenant}, ${guest})`)
          const iam = yield* Iam
          const restricted = yield* Effect.result(iam.userTypes.remove(f.tenant, f.staff, 1, f.as))
          const deferred = yield* Effect.result(iam.userTypes.remove(f.tenant, guest, 1, f.as))
          // still there, and still free to be switched off instead
          const disabled = yield* iam.userTypes.setEnabled(f.tenant, f.staff, false, 1, f.as)
          const left = yield* runSql(sql`
            select count(*)::int as n from user_types where id in (${f.staff}, ${guest})`)
          return {
            restricted: tagOf(restricted),
            deferred: tagOf(deferred),
            disabled,
            left: one<{ n: number }>(left).n,
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.restricted).toBe('USER_TYPE_REFERENCED')
      expect(answer.deferred).toBe('USER_TYPE_REFERENCED')
      expect(answer.disabled).toBe(2)
      expect(answer.left).toBe(2)
    } finally {
      await db.dispose()
    }
  })

  it('leaves out of an edit whatever the caller left out', async () => {
    const db = await createTestContext('effect-ut-partial')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const iam = yield* Iam
          yield* iam.userTypes.update(
            f.tenant,
            f.staff,
            { description: 'the one to keep' },
            1,
            f.as,
          )
          // a patch naming only the name must not clear the description, and
          // naming description: null must clear it. Both are the same absent
          // value in json, so only the presence of the key can tell them apart
          yield* iam.userTypes.update(f.tenant, f.staff, { name: 'Renamed' }, 2, f.as)
          const now = Effect.map(iam.userTypes.list(f.tenant), (types) =>
            types.find((type) => type.id === f.staff)!,
          )
          const kept = yield* now
          yield* iam.userTypes.update(f.tenant, f.staff, { description: null }, 3, f.as)
          const cleared = yield* now
          return { kept: kept.description, name: kept.name, cleared: cleared.description }
        }),
      )
      const answer = ok(exit)
      expect(answer.kept).toBe('the one to keep')
      expect(answer.name).toBe('Renamed')
      expect(answer.cleared).toBeNull()
    } finally {
      await db.dispose()
    }
  })

  it('treats asking for the state it is already in as not an edit', async () => {
    const db = await createTestContext('effect-ut-noop')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const iam = yield* Iam
          // already enabled: this must not spend a version, or it would
          // invalidate another edit in flight for no reason
          return yield* iam.userTypes.setEnabled(f.tenant, f.staff, true, 1, f.as)
        }),
      )
      expect(ok(exit)).toBe(1)
    } finally {
      await db.dispose()
    }
  })

  it('refuses to delete a type that is the last one a role admits', async () => {
    const db = await createTestContext('effect-ut-stranded')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const role = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode)
              values (${f.tenant}, 'r', 'R', 'tenant', 'active', 'explicit') returning id`),
          ).id
          // the role admits this type and no other
          yield* runSql(sql`
            insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
            values (${f.tenant}, ${role}, ${f.staff})`)
          const iam = yield* Iam
          const blocked = yield* Effect.result(iam.userTypes.remove(f.tenant, f.staff, 1, f.as))
          return {
            tag: tagOf(blocked),
            roles:
              blocked._tag === 'Failure'
                ? (blocked.failure as { roleCount?: number }).roleCount
                : undefined,
          }
        }),
      )
      const answer = ok(exit)
      // deleting it would leave the role assignable to nobody, which is the
      // inert state the lifecycle exists to prevent
      expect(answer.tag).toBe('USER_TYPE_LAST_FOR_ROLE')
      expect(answer.roles).toBe(1)
    } finally {
      await db.dispose()
    }
  })

  it('refuses a policy that would strand the people already standing', async () => {
    const db = await createTestContext('effect-ut-policy')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const other = one<{ id: string }>(
            yield* runSql(sql`
              insert into org_types (tenant_id, name) values (${f.tenant}, 'Club')
              returning id`),
          ).id
          const orgType = one<{ id: string }>(
            yield* runSql(sql`select org_type_id as id from org_nodes where id = ${f.node}`),
          ).id
          yield* runSql(sql`
            insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
            values (${f.tenant}, 'Grace', ${f.staff}, ${f.node})`)

          const iam = yield* Iam
          const of = (orgTypeId: string) => ({ userTypeId: f.staff, orgTypeId })
          const change = (units: Partial<Changes['units']>) =>
            iam.userTypes.changeRules(f.tenant, changing({ units }), f.as)
          // a kind that may stand anywhere, no longer at one kind of unit: what
          // was open is written down, and the people there stay where they are
          yield* change({ forbid: [of(other)] })
          const allowed = (yield* iam.userTypes.list(f.tenant)).find((type) => type.id === f.staff)!
          // narrowing to a type they do NOT stand on strands them
          const strands = yield* Effect.result(
            change({ allow: [of(other)], forbid: [of(orgType)] }),
          )
          // and so does clearing the list entirely, which is the case the old
          // code skipped: it only checked when the new list was non-empty
          const cleared = yield* Effect.result(change({ forbid: [of(orgType)] }))
          return {
            allowed: { version: allowed.version, at: allowed.allowedOrgTypes },
            orgType,
            strands: tagOf(strands),
            cleared: tagOf(cleared),
            count:
              cleared._tag === 'Failure'
                ? (cleared.failure as { userCount?: number }).userCount
                : undefined,
          }
        }),
      )
      const answer = ok(exit)
      expect(answer.allowed).toEqual({ version: 2, at: [answer.orgType] })
      expect(answer.strands).toBe('USER_TYPE_PLACEMENT_IN_USE')
      // an empty allow-list means nowhere, not anywhere
      expect(answer.cleared).toBe('USER_TYPE_PLACEMENT_IN_USE')
      expect(answer.count).toBe(1)
    } finally {
      await db.dispose()
    }
  })

  it('treats an unchanged policy as not an edit', async () => {
    const db = await createTestContext('effect-ut-policy-noop')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const iam = yield* Iam
          const node = (yield* iam.userTypes.rules(f.tenant)).orgTypes[0]!
          // it may stand anywhere already, and so may it at this kind of unit
          yield* iam.userTypes.changeRules(
            f.tenant,
            changing({
              units: {
                allow: [{ userTypeId: f.staff, orgTypeId: node.id }],
                everywhere: [{ userTypeId: f.staff, on: true }],
              },
            }),
            f.as,
          )
          return (yield* iam.userTypes.list(f.tenant)).find((type) => type.id === f.staff)!
        }),
      )
      const { version, placementMode } = ok(exit)
      expect({ version, placementMode }).toEqual({ version: 1, placementMode: 'unrestricted' })
    } finally {
      await db.dispose()
    }
  })

  it("refuses to change a system type's placement policy", async () => {
    const db = await createTestContext('effect-ut-policy-system')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          yield* runSql(sql`
            update user_types set is_system = true where id = ${f.system}`)
          const iam = yield* Iam
          const blocked = yield* Effect.result(
            iam.userTypes.changeRules(
              f.tenant,
              changing({ units: { everywhere: [{ userTypeId: f.system, on: false }] } }),
              f.as,
            ),
          )
          return tagOf(blocked)
        }),
      )
      expect(ok(exit)).toBe('USER_TYPE_IS_SYSTEM')
    } finally {
      await db.dispose()
    }
  })

  // The handler asks before the write; a grant withdrawn while the request
  // waited for the tenant lock must not still let it through.
  it('asks again under the lock whether the author may still edit user types', async () => {
    const db = await createTestContext('effect-ut-relocked')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
          const f = yield* seed()
          const iam = yield* Iam
          const author = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.tenant}, 'Author', ${f.staff}, ${f.node}) returning id`),
          ).id
          const role = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode)
              values (${f.tenant}, 'types', 'Types', 'tenant', 'active', 'explicit') returning id`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            select ${f.tenant}, ${role}, id from permissions where code = 'auth.user-type.manage'`)
          const grant = one<{ id: string }>(
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id)
              values (${f.tenant}, ${author}, ${role}) returning id`),
          ).id
          const as: Principal = { tenantId: f.tenant, userId: author, sessionId: 's' }
          const renamed = yield* iam.userTypes.update(f.tenant, f.staff, { name: 'Staff!' }, 1, as)
          yield* runSql(sql`update role_grants set revoked_at = now() where id = ${grant}`)
          const tried = (write: Effect.Effect<unknown, unknown>) =>
            Effect.map(Effect.result(write), (result) => tagOf(result) ?? result._tag)
          return {
            renamed,
            update: yield* tried(iam.userTypes.update(f.tenant, f.staff, { name: 'Late' }, 2, as)),
            status: yield* tried(iam.userTypes.setEnabled(f.tenant, f.staff, false, 2, as)),
            policy: yield* tried(
              iam.userTypes.changeRules(
                f.tenant,
                changing({ units: { everywhere: [{ userTypeId: f.staff, on: true }] } }),
                as,
              ),
            ),
            create: yield* tried(
              iam.userTypes.create(
                f.tenant,
                { code: 'late', name: 'Late', placementPolicy: { mode: 'unrestricted' } },
                as,
              ),
            ),
            remove: yield* tried(iam.userTypes.remove(f.tenant, f.staff, 2, as)),
            name: one<{ name: string }>(
              yield* runSql(sql`select name from user_types where id = ${f.staff}`),
            ).name,
          }
        }),
      )
      expect(ok(exit)).toEqual({
        renamed: 2,
        update: 'ACCESS_DENIED',
        status: 'ACCESS_DENIED',
        policy: 'ACCESS_DENIED',
        create: 'ACCESS_DENIED',
        remove: 'ACCESS_DENIED',
        name: 'Staff!',
      })
    } finally {
      await db.dispose()
    }
  })

  // The page of the kinds of people changes both halves of what a kind is in
  // one saving: where it may stand, and through which doors it may come in.
  it('changes where kinds of people may stand and how they sign in together, or not at all', async () => {
    const db = await createTestContext('effect-ut-together')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const iam = yield* Iam
          const [door] = (yield* iam.userTypes.rules(f.tenant)).ways
          const unit = (yield* iam.userTypes.rules(f.tenant)).orgTypes[0]!
          yield* runSql(sql`insert into org_types (tenant_id, name) values (${f.tenant}, 'Club')`)
          const read = Effect.map(iam.userTypes.rules(f.tenant), ({ userTypes, ways }) => ({
            stands: userTypes.find((type) => type.id === f.staff)!.allowedOrgTypes.length,
            takes: ways[0]!.everybody ? 'everybody' : ways[0]!.userTypeIds.includes(f.staff),
            recovers: ways[0]!.everybody || ways[0]!.userTypeIds.includes(f.system),
          }))
          // the last way in of the account a tenant recovers itself with stays,
          // and what stood beside it in the saving does not happen either
          const refused = yield* Effect.result(
            iam.userTypes.changeRules(
              f.tenant,
              changing({
                units: { forbid: [{ userTypeId: f.staff, orgTypeId: unit.id }] },
                ways: { forbid: [{ providerId: door!.id, userTypeId: f.system }] },
              }),
              f.as,
            ),
          )
          const untouched = yield* read
          yield* iam.userTypes.changeRules(
            f.tenant,
            changing({
              units: { forbid: [{ userTypeId: f.staff, orgTypeId: unit.id }] },
              ways: { forbid: [{ providerId: door!.id, userTypeId: f.staff }] },
            }),
            f.as,
          )
          return { refused: tagOf(refused), untouched, now: yield* read }
        }),
      )
      expect(ok(exit)).toEqual({
        refused: 'RECOVERY_CHANNEL_REQUIRED',
        untouched: { stands: 0, takes: 'everybody', recovers: true },
        now: { stands: 1, takes: false, recovers: true },
      })
    } finally {
      await db.dispose()
    }
  })

  it('counts how the accounts of a kind of people stand, by the doors there are for them', async () => {
    const db = await createTestContext('effect-ut-facts')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed()
          const iam = yield* Iam
          const [door] = (yield* iam.userTypes.rules(f.tenant)).ways
          const add = (name: string, email: string | null, enabled = true) =>
            runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id, email, enabled)
              values (${f.tenant}, ${name}, ${f.staff}, ${f.node}, ${email}, ${enabled})
              returning id`)
          const came = (yield* add('Came', 'came@t.example')) as { rows: { id: string }[] }
          yield* runSql(sql`
            insert into sign_in_events (tenant_id, provider_id, provider_type, provider_code, user_id, outcome)
            values (${f.tenant}, ${door!.id}, 'local', 'local', ${came.rows[0]!.id}, 'success')`)
          yield* add('Not yet', 'yet@t.example')
          yield* add('No address', null)
          yield* add('Gone quiet', 'quiet@t.example', false)
          const read = Effect.map(iam.userTypes.rules(f.tenant), ({ factsOf }) => factsOf(f.staff))
          const before = yield* read
          yield* iam.userTypes.changeRules(
            f.tenant,
            changing({ ways: { forbid: [{ providerId: door!.id, userTypeId: f.staff }] } }),
            f.as,
          )
          return { before, after: (yield* read).states, by: door!.by }
        }),
      )
      const { before, after, by } = ok(exit)
      expect(by).toBe('email')
      expect(before.states).toEqual({ active: 1, never: 1, shut: 1, disabled: 1 })
      expect([before.withEmail, before.withNumber]).toEqual([3, 0])
      expect(before.standing.map(({ people }) => people)).toEqual([4])
      // no door takes them now: whoever is in service cannot sign in
      expect(after).toEqual({ active: 0, never: 0, shut: 3, disabled: 1 })
    } finally {
      await db.dispose()
    }
  })
})
