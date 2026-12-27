import { sql } from 'kysely'
import { Deferred, Effect, Exit, Fiber, Layer, Result } from 'effect'
import { describe, expect, it, vi } from 'vitest'
import { literal, text } from '@qualy/text'
import { booted } from '@qualy/rbac-contract/testkit'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied, Rbac } from '@qualy/rbac-contract/effect'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { SettingCatalog, TenantSettings } from '@qualy/settings-contract/effect'
import {
  checkDefaults,
  compileSettingCatalog,
  defineSettingCategory,
  defineTerm,
  normalizeOverride,
} from '@qualy/settings-contract'
import { uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import { Access, serviceLayer as rbacLayer } from '@qualy/plugin-rbac/server'
import { accessActions } from '@qualy/plugin-rbac/actions'
import { serviceLayer as auditLayer } from '@qualy/plugin-audit/server'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import { entities as rbacEntities } from '@qualy/plugin-rbac/db'
import { entities as auditEntities } from '@qualy/plugin-audit/db'
import { permissions as rbacPermissions } from '@qualy/plugin-rbac/permissions'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  runSql,
} from '@qualy/plugin-database/testkit'
import { transaction, withDatabase, type Orm } from '@qualy/plugin-database/server'
import { entities } from '../src/db/entities.ts'
import { permissions } from '../src/permissions.ts'
import { settingsActions } from '../src/actions.ts'
import { SettingsStore, serviceLayer } from '../src/server/index.ts'

// The store under its promises: the catalog refuses what would be
// ambiguous, a tenant's words stay its own, a blank follows the default,
// and two administrators cannot silently overwrite each other.

const category = defineSettingCategory({ id: 'probe/people', label: literal('People'), order: 10 })
const personId = defineTerm({
  id: 'probe/person-id',
  categoryId: category.id,
  label: literal('Person identifier'),
  // a real message, so the two languages have two words
  default: text({ namespace: 'qualy-plugin-auth', key: 'settings_term_businessNumberDefault' }),
  order: 10,
})
const personIdDefaults = { 'zh-CN': '学工号', 'en-US': 'Student/staff ID' } as const
const personIdWords = { maxLength: personId.maxLength, defaults: personIdDefaults }

describe('compiling the setting catalog', () => {
  it('flattens declarations and stamps their plugins', () => {
    const catalog = compileSettingCatalog([
      { pluginId: '@qualy/plugin-probe', value: { categories: [category], settings: [personId] } },
    ])
    expect(catalog.categories.map((one) => one.id)).toEqual(['probe/people'])
    expect(catalog.settings[0]?.plugin).toBe('@qualy/plugin-probe')
  })

  it('refuses a setting declared twice, a category nobody declares, and a missing default word', () => {
    expect(() =>
      compileSettingCatalog([
        { pluginId: 'a', value: { categories: [category], settings: [personId] } },
        { pluginId: 'b', value: { settings: [personId] } },
      ]),
    ).toThrow(/declared by both a and b/)
    expect(() =>
      compileSettingCatalog([{ pluginId: 'a', value: { settings: [personId] } }]),
    ).toThrow(/nobody declares/)
    // the default is a message, checked where it can be said
    const registered = { ...personId, plugin: 'a' }
    expect(checkDefaults(registered, (locale) => personIdDefaults[locale])).toEqual(
      personIdDefaults,
    )
    expect(() =>
      checkDefaults(registered, (locale) => (locale === 'en-US' ? ' ' : '学工号')),
    ).toThrow(/no default for en-US/)
    expect(() => checkDefaults(registered, () => 'x'.repeat(65))).toThrow(/longer than 64/)
  })

  it('normalizes an override to the delta: trimmed, blanks and defaults dropped', () => {
    expect(
      normalizeOverride(personIdWords, { 'zh-CN': '  工号 ', 'en-US': 'Student/staff ID' }),
    ).toEqual({
      ok: true,
      value: { 'zh-CN': '工号' },
    })
    expect(normalizeOverride(personIdWords, { 'fr-FR': 'Matricule' })).toEqual({
      ok: false,
      reason: 'unknown-locale',
      locale: 'fr-FR',
    })
    expect(normalizeOverride(personIdWords, { 'zh-CN': 'x'.repeat(65) })).toEqual({
      ok: false,
      reason: 'too-long',
      locale: 'zh-CN',
    })
  })
})

const closure = [
  ...orgEntities,
  ...authEntities,
  ...rbacEntities,
  ...auditEntities,
  ...entities,
] as const

const stack = (url: string) =>
  booted(
    serviceLayer.pipe(
      Layer.provideMerge(rbacLayer),
      Layer.provideMerge(
        auditLayer.pipe(
          Layer.provide(
            Layer.succeed(
              AuditActionCatalog,
              compileActionCatalog([
                { owner: 'settings', actions: settingsActions },
                { owner: 'rbac', actions: accessActions },
              ]),
            ),
          ),
        ),
      ),
      Layer.provideMerge(
        Layer.mergeAll(
          databaseFor(url, { entities: closure }),
          uiLayer,
          Layer.succeed(
            SettingCatalog,
            compileSettingCatalog([
              {
                pluginId: '@qualy/plugin-probe',
                value: { categories: [category], settings: [personId] },
              },
            ]),
          ),
        ),
      ),
    ),
    {
      catalog: compileCatalog([
        { owner: 'rbac', permissions: rbacPermissions },
        { owner: 'settings', permissions },
      ]),
    },
  )

const run = <A, E>(
  url: string,
  effect: Effect.Effect<A, E, SettingsStore | TenantSettings | Orm | Access | Rbac>,
) => Effect.runPromiseExit(Effect.provide(effect, stack(url)))

const ok = <A, E>(exit: Exit.Exit<A, E>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${JSON.stringify(exit.cause)}`)
}

const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!

/** a tenant, and an administrator holding the manage permission tenant-wide */
const seed = Effect.fn('seed')(function* (slug: string) {
  const tenant = one<{ id: string }>(
    yield* runSql(sql`insert into tenants (slug, name) values (${slug}, ${slug}) returning id`),
  ).id
  const orgType = one<{ id: string }>(
    yield* runSql(
      sql`insert into org_types (tenant_id, name) values (${tenant}, 'U') returning id`,
    ),
  ).id
  const root = one<{ id: string }>(
    yield* runSql(sql`
      insert into org_nodes (tenant_id, parent_id, org_type_id, name, path, depth)
      values (${tenant}, null, ${orgType}, 'Root', 'r'::ltree, 0) returning id`),
  ).id
  const staff = one<{ id: string }>(
    yield* runSql(sql`
      insert into user_types (tenant_id, code, name, placement_mode)
      values (${tenant}, 'staff', 'Staff', 'unrestricted') returning id`),
  ).id
  const admin = one<{ id: string }>(
    yield* runSql(sql`
      insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
      values (${tenant}, 'Admin', ${staff}, ${root}) returning id`),
  ).id
  const reader = one<{ id: string }>(
    yield* runSql(sql`
      insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
      values (${tenant}, 'Reader', ${staff}, ${root}) returning id`),
  ).id
  const role = one<{ id: string }>(
    yield* runSql(sql`
      insert into roles (tenant_id, code, name, kind, status, permission_mode)
        values (${tenant}, 'words', 'Words', 'tenant', 'active', 'explicit') returning id`),
  ).id
  const permission = one<{ id: string }>(
    yield* runSql(sql`
      insert into permissions (code, plugin, name, target_kind)
      values ('settings.terminology.manage', 'settings', 'manage terminology', 'tenant')
      on conflict (code) do update set code = excluded.code returning id`),
  ).id
  yield* runSql(sql`
    insert into role_permissions (tenant_id, role_id, permission_id)
    values (${tenant}, ${role}, ${permission})`)
  const grant = one<{ id: string }>(
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id)
      values (${tenant}, ${admin}, ${role}) returning id`),
  ).id
  const principal = (userId: string): Principal => ({ tenantId: tenant, userId, sessionId: userId })
  return { tenant, grant, admin: principal(admin), reader: principal(reader) }
})

describe.runIf(postgresAvailable)('tenant terminology', () => {
  it.each([0, 1])(
    'refuses a version %i write after its authority is withdrawn while waiting',
    async (version) => {
      const db = await createTestContext(`settings-revoked-${version}`)
      try {
        const result = ok(
          await run(
            db.url,
            Effect.gen(function* () {
              const store = yield* SettingsStore
              const access = yield* Access
              const rbac = yield* Rbac
              const withDb = yield* withDatabase
              const t = yield* seed('revoked')
              const administrator = one<{ id: string }>(
                yield* runSql(sql`
          insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
          values (${t.tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
          returning id`),
              ).id
              yield* runSql(sql`insert into role_grants (tenant_id, user_id, role_id)
          values (${t.tenant}, ${t.reader.userId}, ${administrator})`)
              if (version === 1) {
                yield* store.writeTerm(
                  t.tenant,
                  personId.id,
                  { version: 0, override: { 'zh-CN': '原编号' } },
                  t.admin,
                  'zh-CN',
                )
              }
              const held = yield* Deferred.make<void>()
              const release = yield* Deferred.make<void>()
              const revoking = yield* withDb(
                transaction(
                  Effect.gen(function* () {
                    yield* runSql(sql`select id from tenants where id = ${t.tenant} for update`)
                    // Existing overrides wait on their row; a first override waits on
                    // its tenant foreign key. The grant removal is still uncommitted.
                    yield* runSql(sql`select id from tenant_setting_values
            where tenant_id = ${t.tenant} and setting_id = ${personId.id} for update`)
                    yield* access.grants.revoke(t.tenant, t.grant, t.reader, (tenantId) =>
                      rbac.assertTenantKeepsAdministrator(tenantId),
                    )
                    yield* Deferred.succeed(held, undefined)
                    yield* Deferred.await(release)
                  }),
                ),
              ).pipe(Effect.forkChild)
              yield* Deferred.await(held)
              const writing = yield* Effect.result(
                store.writeTerm(
                  t.tenant,
                  personId.id,
                  { version, override: { 'zh-CN': '已失权写入' } },
                  t.admin,
                  'zh-CN',
                ),
              ).pipe(Effect.forkChild)
              yield* Effect.promise(() =>
                vi.waitFor(async () => {
                  const waiting = await db.row<{ waiting: boolean }>(`
            select exists (select 1 from pg_stat_activity
              where datname = current_database() and pid <> pg_backend_pid()
                and wait_event_type = 'Lock') as waiting`)
                  expect(waiting.waiting).toBe(true)
                }),
              )
              yield* Deferred.succeed(release, undefined)
              yield* Fiber.join(revoking)
              const written = yield* Fiber.join(writing)
              const read = yield* store.readTerminology(t.tenant)
              const audits = one<{ count: number }>(
                yield* runSql(sql`
          select count(*)::int as count from audit_events
                  where tenant_id = ${t.tenant} and action_code = 'settings.term.update'`),
              ).count
              return {
                tag: Result.isFailure(written) ? written.failure._tag : undefined,
                term: read.terms[0],
                audits,
              }
            }),
          ),
        )
        expect(result.tag).toBe('ACCESS_DENIED')
        expect(result.term).toMatchObject({
          version,
          override: version === 0 ? {} : { 'zh-CN': '原编号' },
        })
        expect(result.audits).toBe(version)
      } finally {
        await db.dispose()
      }
    },
    120_000,
  )

  it('writes down what a word was and is, and nothing where it stays the same', async () => {
    const db = await createTestContext('settings-record')
    try {
      const rows = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const store = yield* SettingsStore
            const t = yield* seed('recorded')
            const write = (version: number, override: Record<string, string>) =>
              store.writeTerm(t.tenant, personId.id, { version, override }, t.admin, 'zh-CN')
            yield* write(0, { 'zh-CN': '工号' })
            // the same words again, and then the product's own
            yield* write(1, { 'zh-CN': '工号', 'en-US': '' })
            yield* write(2, {})
            return (yield* runSql<{ label: string; details: unknown }>(sql`
              select target_label as label, details from audit_events
               where tenant_id = ${t.tenant} and action_code = 'settings.term.update'
               order by id`)).rows
          }),
        ),
      )
      const own = rows[0]!.details as { changes: { from: string }[] }
      const word = own.changes[0]!.from
      expect(rows.map(({ details }) => details)).toEqual([
        { changes: [{ field: 'zh-CN', from: word, to: '工号' }] },
        { changes: [{ field: 'zh-CN', from: '工号', to: word }] },
      ])
      // named by what the term is, not by the word it goes by now
      expect(new Set(rows.map(({ label }) => label)).size).toBe(1)
    } finally {
      await db.dispose()
    }
  })

  it('keeps each tenant to its own words and falls back per locale', async () => {
    const db = await createTestContext('settings-words')
    try {
      const result = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const store = yield* SettingsStore
            const settings = yield* TenantSettings
            const a = yield* seed('a')
            const b = yield* seed('b')
            const written = yield* store.writeTerm(
              a.tenant,
              personId.id,
              { version: 0, override: { 'zh-CN': ' 统一编号 ' } },
              a.admin,
              'zh-CN',
            )
            return {
              written,
              aZh: yield* settings.resolveTerm(a.tenant, personId, 'zh-CN'),
              aEn: yield* settings.resolveTerm(a.tenant, personId, 'en-US'),
              bZh: yield* settings.resolveTerm(b.tenant, personId, 'zh-CN'),
              read: yield* store.readTerminology(a.tenant),
              other: yield* store.readTerminology(b.tenant),
              // what every page of each reader carries with its manifest
              page: yield* store.termsFor(a.tenant, 'zh-CN'),
              visitor: yield* store.termsFor(undefined, 'en-US'),
            }
          }),
        ),
      )
      expect(result.written).toEqual({
        id: personId.id,
        override: { 'zh-CN': '统一编号' },
        version: 1,
      })
      expect(result.aZh).toBe('统一编号')
      expect(result.aEn).toBe('Student/staff ID')
      expect(result.bZh).toBe('学工号')
      expect(result.page).toEqual({ [personId.id]: '统一编号' })
      // nobody signed in: the product's words, which are nobody's secret
      expect(result.visitor).toEqual({ [personId.id]: 'Student/staff ID' })
      expect(result.read.terms[0]).toMatchObject({ override: { 'zh-CN': '统一编号' }, version: 1 })
      expect(result.other.terms[0]).toMatchObject({ override: {}, version: 0 })
    } finally {
      await db.dispose()
    }
  }, 120_000)

  it('moves only from the version that was read, and never deletes the row on reset', async () => {
    const db = await createTestContext('settings-version')
    try {
      const result = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const store = yield* SettingsStore
            const t = yield* seed('v')
            const first = yield* store.writeTerm(
              t.tenant,
              personId.id,
              { version: 0, override: { 'zh-CN': '工号' } },
              t.admin,
              'zh-CN',
            )
            const stale = yield* Effect.exit(
              store.writeTerm(
                t.tenant,
                personId.id,
                { version: 0, override: { 'zh-CN': '编号' } },
                t.admin,
                'zh-CN',
              ),
            )
            const behind = yield* Effect.exit(
              store.writeTerm(
                t.tenant,
                personId.id,
                { version: 5, override: { 'zh-CN': '编号' } },
                t.admin,
                'zh-CN',
              ),
            )
            const reset = yield* store.writeTerm(
              t.tenant,
              personId.id,
              { version: first.version, override: { 'zh-CN': '' } },
              t.admin,
              'zh-CN',
            )
            const rows = yield* runSql<{ version: number; value: unknown }>(
              sql`select version, value from tenant_setting_values where tenant_id = ${t.tenant}`,
            )
            const unknown = yield* Effect.exit(
              store.writeTerm(
                t.tenant,
                'probe/nothing',
                { version: 0, override: {} },
                t.admin,
                'zh-CN',
              ),
            )
            const denied = yield* Effect.exit(
              store.writeTerm(
                t.tenant,
                personId.id,
                { version: 2, override: {} },
                t.reader,
                'zh-CN',
              ),
            )
            const tooLong = yield* Effect.exit(
              store.writeTerm(
                t.tenant,
                personId.id,
                { version: 2, override: { 'zh-CN': 'x'.repeat(65) } },
                t.admin,
                'zh-CN',
              ),
            )
            return { first, stale, behind, reset, rows: rows.rows, unknown, denied, tooLong }
          }),
        ),
      )
      const tagOf = (exit: Exit.Exit<unknown, unknown>) =>
        Exit.isFailure(exit) ? (exit.cause.toString().match(/[A-Z_]{6,}/)?.[0] ?? null) : null
      expect(result.first.version).toBe(1)
      expect(tagOf(result.stale)).toBe('SETTING_VERSION_CONFLICT')
      expect(tagOf(result.behind)).toBe('SETTING_VERSION_CONFLICT')
      expect(result.reset).toEqual({ id: personId.id, override: {}, version: 2 })
      expect(result.rows).toEqual([{ version: 2, value: {} }])
      expect(tagOf(result.unknown)).toBe('SETTING_NOT_FOUND')
      expect(tagOf(result.denied)).toBe(
        AccessDenied.name === 'AccessDenied' ? 'ACCESS_DENIED' : 'ACCESS_DENIED',
      )
      expect(tagOf(result.tooLong)).toBe('SETTING_VALUE_INVALID')
    } finally {
      await db.dispose()
    }
  }, 120_000)
})
