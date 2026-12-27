import { literal } from '@qualy/text'
import { uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import { sql } from 'kysely'
import { Effect, Exit, Layer } from 'effect'
import { HttpRouter, HttpServer, HttpServerRequest } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  runSql,
} from '@qualy/plugin-database/testkit'
import { Api } from '@qualy/api-kit/local'
import { QUALY_API_PREFIX } from '@qualy/api-kit'
import { Authenticated, CurrentUser } from '@qualy/auth-contract/session'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import { booted } from '@qualy/rbac-contract/testkit'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import { permissions as rbacPermissions } from '@qualy/plugin-rbac/permissions'
import type { ActivePermission } from '@qualy/rbac-contract'
import { serviceLayer as auditLayer } from '@qualy/plugin-audit/server'
import { entities as auditEntities } from '@qualy/plugin-audit/db'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { entities as rbacEntities } from '../src/db/entities.ts'
import { accessApiGroup } from '../src/api.ts'
import { accessApiHandlers } from '../src/server/http/access.ts'
import { serviceLayer as rbacLayer } from '../src/server/index.ts'
import { accessActions } from '../src/actions.ts'

// The roles somebody is offered to give, read through the handlers the
// browser calls.
//
// The service suite proves who may give what; which roles reach the reader,
// and how many of the people cannot hold one, is decided in the handlers, and
// nothing else would notice them deciding it differently.

const catalog: readonly ActivePermission[] = [
  ...compileCatalog([{ owner: 'rbac', permissions: rbacPermissions }]),
  { code: 'org.tree.manage', name: literal('manage'), target: 'org-node', plugin: 'org' },
]

const closure = [...orgEntities, ...authEntities, ...rbacEntities, ...auditEntities] as const

const stack = (url: string) =>
  booted(
    rbacLayer.pipe(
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

/** whoever the request names, in the tenant under test: the session is not what is tested */
const asNamed = (tenantId: string) =>
  Layer.succeed(
    Authenticated,
    Authenticated.of((httpEffect) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const userId = request.headers['x-probe-user'] ?? ''
        return yield* Effect.provideService(httpEffect, CurrentUser, {
          tenantId,
          userId,
          sessionId: 'probe',
        })
      }),
    ),
  )

const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!

const ok = <A, E>(exit: Exit.Exit<A, E>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${JSON.stringify(exit.cause)}`)
}

const seed = (url: string) =>
  Effect.runPromiseExit(
    Effect.gen(function* () {
      const tenant = one<{ id: string }>(
        yield* runSql(sql`insert into tenants (slug, name) values ('t', 'T') returning id`),
      ).id
      yield* runSql(sql`
        insert into auth_providers (tenant_id, code, type, name)
        values (${tenant}, 'local', 'local', 'Local')`)
      const unitType = one<{ id: string }>(
        yield* runSql(
          sql`insert into org_types (tenant_id, name) values (${tenant}, 'U') returning id`,
        ),
      ).id
      const root = one<{ id: string }>(
        yield* runSql(sql`
          insert into org_nodes (tenant_id, org_type_id, name, path, depth)
          values (${tenant}, ${unitType}, 'Root', 'r', 0) returning id`),
      ).id
      const child = one<{ id: string }>(
        yield* runSql(sql`
          insert into org_nodes (tenant_id, parent_id, org_type_id, name, path, depth)
          values (${tenant}, ${root}, ${unitType}, 'Child', 'r.c', 1) returning id`),
      ).id
      const staff = one<{ id: string }>(
        yield* runSql(sql`
          insert into user_types (tenant_id, code, name, placement_mode)
          values (${tenant}, 'staff', 'Staff', 'unrestricted') returning id`),
      ).id
      const person = (name: string) =>
        Effect.map(
          runSql(sql`
            insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
            values (${tenant}, ${name}, ${staff}, ${root}) returning id`),
          (result) => one<{ id: string }>(result).id,
        )
      const permission = (code: string, target: 'org-node' | 'tenant', plugin = 'rbac') =>
        Effect.map(
          runSql(sql`
            insert into permissions (code, plugin, name, target_kind)
            values (${code}, ${plugin}, ${code}, ${target})
            on conflict (code) do update set code = excluded.code returning id`),
          (result) => one<{ id: string }>(result).id,
        )
      const role = (
        code: string,
        kind: 'org' | 'tenant',
        permissions: readonly string[],
        assignable = true,
      ) =>
        Effect.gen(function* () {
          const created = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, permission_mode,
                                 eligibility_mode, anchor_mode, assignable)
              values (${tenant}, ${code}, ${code}, ${kind}, 'active', 'explicit', 'unrestricted',
                      ${kind === 'org' ? 'unrestricted' : null}, ${assignable})
              returning id`),
          ).id
          for (const id of permissions) {
            yield* runSql(sql`
              insert into role_permissions (tenant_id, role_id, permission_id)
              values (${tenant}, ${created}, ${id})`)
          }
          return created
        })
      const grantManage = yield* permission('iam.grant.manage', 'org-node')
      const tenantGrantManage = yield* permission('iam.tenant-grant.manage', 'tenant')
      const tree = yield* permission('org.tree.manage', 'org-node', 'org')
      // an office its holders may appoint to others, and never to itself
      const collegeAdmin = yield* role('college-admin', 'org', [grantManage, tree])
      const counsellor = yield* role('counsellor', 'org', [tree])
      yield* role('foreign', 'org', [tree])
      // offices closed to new grants: one the dean may appoint, one the dean
      // holds, and one that is none of the dean's business
      const retired = yield* role('retired', 'org', [tree], false)
      const emeritus = yield* role('emeritus', 'org', [tree], false)
      yield* role('shelved', 'org', [tree], false)
      const tenantDesk = yield* role('tenant-desk', 'tenant', [tenantGrantManage])
      yield* runSql(sql`
        insert into role_grant_rules (tenant_id, granter_role_id, target_role_id)
        values (${tenant}, ${collegeAdmin}, ${counsellor}),
               (${tenant}, ${collegeAdmin}, ${retired})`)
      // the tenant's administrator role, which only its holders may give
      const administrator = one<{ id: string }>(
        yield* runSql(sql`
          insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key,
                             eligibility_mode)
          values (${tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin',
                  'unrestricted')
          returning id`),
      ).id
      const head = yield* person('Head')
      yield* runSql(sql`
        insert into role_grants (tenant_id, user_id, role_id)
        values (${tenant}, ${head}, ${administrator})`)
      const dean = yield* person('Dean')
      const desk = yield* person('Desk')
      const li = yield* person('Li')
      // gives authority over one unit only: the reach it holds is the unit
      const clerk = yield* person('Clerk')
      yield* runSql(sql`
        insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
        values (${tenant}, ${dean}, ${collegeAdmin}, ${root}, 'subtree'),
               (${tenant}, ${dean}, ${emeritus}, ${root}, 'subtree'),
               (${tenant}, ${clerk}, ${collegeAdmin}, ${child}, 'self')`)
      yield* runSql(sql`
        insert into role_grants (tenant_id, user_id, role_id)
        values (${tenant}, ${desk}, ${tenantDesk})`)
      return { tenant, root, child, head, dean, desk, li, clerk }
    }).pipe(Effect.provide(databaseFor(url, { entities: closure }))),
  )

// the served stack holds pool connections, and the scratch database is
// dropped only once they are let go
let dispose: (() => Promise<void>) | undefined
const letGo = async () => {
  await dispose?.()
  dispose = undefined
}
afterEach(letGo)

describe.runIf(postgresAvailable)('the roles on offer, as served', () => {
  const serve = (url: string, tenantId: string) => {
    const web = HttpRouter.toWebHandler(
      HttpApiBuilder.layer(Api.local(accessApiGroup)).pipe(
        Layer.provide(accessApiHandlers),
        Layer.provideMerge(Layer.mergeAll(asNamed(tenantId), HttpServer.layerServices)),
        Layer.provideMerge(stack(url)),
      ),
      { disableLogger: true },
    )
    dispose = web.dispose
    return (path: string, userId: string, payload?: unknown) =>
      web
        .handler(
          new Request(`http://qualy.test${QUALY_API_PREFIX}${path}`, {
            headers: { 'x-probe-user': userId, 'content-type': 'application/json' },
            ...(payload === undefined ? {} : { method: 'POST', body: JSON.stringify(payload) }),
          }),
        )
        .then(async (response) => ({ status: response.status, body: await response.json() }))
  }
  interface Offered {
    readonly name: string
    readonly kind: string
    readonly administrator: boolean
    readonly places: readonly string[] | null
    readonly unfit: number
    readonly refusal: 'closed' | 'authority' | null
  }

  it('are the ones the reader may give, and the ones they will look for with why not', async () => {
    const db = await createTestContext('rbac-role-offers-http')
    try {
      const f = ok(await seed(db.url))
      const ask = serve(db.url, f.tenant)
      const offered = async (userId: string) => {
        const answer = await ask('/iam/role-offers', userId, { userIds: [f.li] })
        expect(answer.status).toBe(200)
        return (answer.body as { roles: Offered[] }).roles
      }
      // the dean's own office is one they will look for, and is said to be
      // beyond them; an office closed to new grants is said to be closed to
      // whoever holds or appoints it; one they neither hold nor fill is no
      // part of it, closed or not
      const dean = await offered(f.dean)
      expect(Object.fromEntries(dean.map((role) => [role.name, role.refusal]))).toEqual({
        counsellor: null,
        'college-admin': 'authority',
        retired: 'closed',
        emeritus: 'closed',
      })
      expect(dean.find(({ name }) => name === 'counsellor')).toMatchObject({
        kind: 'org',
        administrator: false,
        places: null,
        unfit: 0,
      })
      // whoever carries everything gives every role that is open, and is told
      // which of them carries everything too
      const all = await offered(f.head)
      expect(Object.fromEntries(all.map((role) => [role.name, role.refusal]))).toEqual({
        Admin: null,
        'college-admin': null,
        counsellor: null,
        foreign: null,
        'tenant-desk': null,
        retired: 'closed',
        emeritus: 'closed',
        shelved: 'closed',
      })
      expect(all.filter(({ administrator }) => administrator).map(({ name }) => name)).toEqual([
        'Admin',
      ])
    } finally {
      await letGo()
      await db.dispose()
    }
  })

  it('say where they are held and how many of the people cannot hold them', async () => {
    const db = await createTestContext('rbac-role-offers-fit-http')
    try {
      const f = ok(await seed(db.url))
      const others = ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            // counsellors are of the staff, and stand at units of one kind
            yield* runSql(sql`
              update roles set eligibility_mode = 'allow-list', anchor_mode = 'allow-list'
               where tenant_id = ${f.tenant} and code = 'counsellor'`)
            yield* runSql(sql`
              insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
              select r.tenant_id, r.id, t.id from roles r
                join user_types t on t.tenant_id = r.tenant_id and t.code = 'staff'
               where r.tenant_id = ${f.tenant} and r.code = 'counsellor'`)
            yield* runSql(sql`
              insert into role_allowed_org_types (tenant_id, role_id, org_type_id)
              select r.tenant_id, r.id, t.id from roles r
                join org_types t on t.tenant_id = r.tenant_id
               where r.tenant_id = ${f.tenant} and r.code = 'counsellor'`)
            const guests = one<{ id: string }>(
              yield* runSql(sql`
                insert into user_types (tenant_id, code, name, placement_mode)
                values (${f.tenant}, 'guest', 'Guest', 'unrestricted') returning id`),
            ).id
            const person = (type: string, enabled: boolean) =>
              Effect.map(
                runSql(sql`
                  insert into users (tenant_id, display_name, user_type_id, primary_org_node_id,
                                     enabled)
                  values (${f.tenant}, 'Other', ${type}, ${f.root}, ${enabled}) returning id`),
                (made) => one<{ id: string }>(made).id,
              )
            const staff = one<{ id: string }>(
              yield* runSql(sql`
                select id from user_types where tenant_id = ${f.tenant} and code = 'staff'`),
            ).id
            return { guest: yield* person(guests, true), resting: yield* person(staff, false) }
          }).pipe(Effect.provide(databaseFor(db.url, { entities: closure }))),
        ),
      )
      const ask = serve(db.url, f.tenant)
      const { body } = await ask('/iam/role-offers', f.dean, {
        userIds: [f.li, others.guest, others.resting],
      })
      // of the three only Li is of the staff and in service
      expect(
        (body as { roles: Offered[] }).roles.filter(({ refusal }) => refusal === null),
      ).toEqual([expect.objectContaining({ name: 'counsellor', places: ['U'], unfit: 2 })])
    } finally {
      await letGo()
      await db.dispose()
    }
  })

  // Somebody who gives no roles is not the one to learn who is there.
  it('are refused to whoever gives none, whoever is asked about', async () => {
    const db = await createTestContext('rbac-role-offers-probe-http')
    try {
      const f = ok(await seed(db.url))
      const ask = serve(db.url, f.tenant)
      for (const userId of [f.dean, '00000000-0000-7000-8000-000000000000']) {
        const answer = await ask('/iam/role-offers', f.li, { userIds: [userId] })
        expect(answer.status).toBe(403)
        expect(answer.body).toMatchObject({ _tag: 'ACCESS_DENIED' })
      }
    } finally {
      await letGo()
      await db.dispose()
    }
  })

  it('says of every role whether the reader may give it to somebody somewhere', async () => {
    const db = await createTestContext('rbac-role-rules-grantable-http')
    try {
      const f = ok(await seed(db.url))
      // reading what roles there are is apart from giving them
      ok(
        await Effect.runPromiseExit(
          Effect.gen(function* () {
            const read = one<{ id: string }>(
              yield* runSql(sql`
                insert into permissions (code, plugin, name, target_kind)
                values ('iam.role.read', 'rbac', 'iam.role.read', 'tenant')
                on conflict (code) do update set code = excluded.code returning id`),
            ).id
            const reader = one<{ id: string }>(
              yield* runSql(sql`
                insert into roles (tenant_id, code, name, kind, status, permission_mode,
                                   eligibility_mode)
                values (${f.tenant}, 'reader', 'reader', 'tenant', 'active', 'explicit',
                        'unrestricted') returning id`),
            ).id
            yield* runSql(sql`
              insert into role_permissions (tenant_id, role_id, permission_id)
              values (${f.tenant}, ${reader}, ${read})`)
            for (const userId of [f.dean, f.desk, f.li]) {
              yield* runSql(sql`
                insert into role_grants (tenant_id, user_id, role_id)
                values (${f.tenant}, ${userId}, ${reader})`)
            }
          }).pipe(Effect.provide(databaseFor(db.url, { entities: closure }))),
        ),
      )
      const ask = serve(db.url, f.tenant)
      const grantable = async (userId: string) => {
        const { body } = await ask('/iam/role-rules', userId)
        return (body as { roles: { code: string; grantable: boolean }[] }).roles
          .filter((role) => role.grantable)
          .map((role) => role.code)
          .toSorted()
      }
      expect(await grantable(f.dean)).toEqual(['counsellor', 'retired'])
      // administers grants of the whole tenant, and appoints nothing
      expect(await grantable(f.desk)).toEqual([])
      expect(await grantable(f.li)).toEqual([])
      expect(await grantable(f.head)).toEqual([
        'admin',
        'college-admin',
        'counsellor',
        'emeritus',
        'foreign',
        'reader',
        'retired',
        'shelved',
        'tenant-desk',
      ])
      // and where: within the reach of whoever gives, or not at all
      const places = await ask(`/iam/roles/${f.li}/places`, f.li)
      expect(places.status).toBe(403)
    } finally {
      await letGo()
      await db.dispose()
    }
  })

  it('are offered of somebody only where the reader may give them', async () => {
    const db = await createTestContext('rbac-grantable-http')
    try {
      const f = ok(await seed(db.url))
      const ask = serve(db.url, f.tenant)
      const byUnit = await ask(`/iam/users/${f.li}/role-grants`, f.dean)
      const byTenant = await ask(`/iam/users/${f.li}/role-grants`, f.desk)
      const nobody = await ask(`/iam/users/${f.li}/role-grants`, f.li)
      expect(byUnit.body).toMatchObject({ grantable: { tenant: false, organization: true } })
      expect(byTenant.body).toMatchObject({ grantable: { tenant: true, organization: false } })
      expect(nobody.body).toMatchObject({ grantable: { tenant: false, organization: false } })
    } finally {
      await letGo()
      await db.dispose()
    }
  })

  it('are told to whoever holds them, with where they stand and what each lets them do', async () => {
    const db = await createTestContext('rbac-self-roles-http')
    try {
      const f = ok(await seed(db.url))
      const ask = serve(db.url, f.tenant)
      const own = async (userId: string) => {
        const { status, body } = await ask('/iam/self/roles', userId)
        expect(status).toBe(200)
        return body as {
          units: { id: string; name: string; kind: string }[]
          roles: { roleName: string; permissions: { code: string; group: string | null }[] }[]
        }
      }
      const dean = await own(f.dean)
      expect(dean.units).toEqual([{ id: f.root, name: 'Root', kind: 'U' }])
      expect(dean.roles.map(({ roleName }) => roleName).toSorted()).toEqual([
        'college-admin',
        'emeritus',
      ])
      const office = dean.roles.find(({ roleName }) => roleName === 'college-admin')!
      expect(office.permissions.map(({ code }) => code).toSorted()).toEqual([
        'iam.grant.manage',
        'org.tree.manage',
      ])
      // told under what it is about, as every page that lists permissions has it
      expect(
        office.permissions.find(({ code }) => code === 'iam.grant.manage')?.group,
      ).not.toBeNull()
      // nobody's roles but one's own: somebody with none is told where they stand
      expect(await own(f.li)).toMatchObject({ units: [{ id: f.root }], roles: [] })
    } finally {
      await letGo()
      await db.dispose()
    }
  })
})
