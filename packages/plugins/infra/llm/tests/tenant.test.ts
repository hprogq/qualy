import { inspect } from 'node:util'
import { sql } from 'kysely'
import { Effect, Exit, Layer, Redacted } from 'effect'
import { describe, expect, it } from 'vitest'
import { literal } from '@qualy/text'
import { booted } from '@qualy/rbac-contract/testkit'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import { serviceLayer as rbacLayer } from '@qualy/plugin-rbac/server'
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
import { entities } from '../src/db/entities.ts'
import { permissions } from '../src/permissions.ts'
import { llmActions } from '../src/actions.ts'
import { LlmPurposeCatalog, type RegisteredPurpose } from '../src/plugin.ts'
import { profileByCode, type ProviderCode } from '../src/profiles.ts'
import { LlmConfig, type LlmSettings, type ProviderAccess } from '../src/server/config.ts'
import { discloseFor, type TenantDetails } from '../src/server/disclosure.ts'
import { LlmTenantAdmin, tenantLayer } from '../src/server/tenant.ts'

// The tenant switch as administrators use it: who may touch it, what a
// confirmation keeps, when a change asks again and when it does not, and
// that every change lands with its audit event and nothing else.

const access: ProviderAccess = { apiUrl: 'https://provider.test/v1', apiKey: Redacted.make('k') }

const purpose = (code: string): RegisteredPurpose => ({
  code,
  dataClass: 'synthetic',
  owner: 'test',
  label: literal(`label of ${code}`),
  description: literal(`what ${code} sends`),
})

const settings = (overrides: Partial<LlmSettings> = {}): LlmSettings => ({
  environment: 'development',
  operator: undefined,
  defaultProfile: profileByCode('bailian/qwen4-max')!,
  purposeProfiles: new Map(),
  providers: new Map<ProviderCode, ProviderAccess>([['bailian', access]]),
  budgets: { callMicros: 2_000_000n, tenantMicros: 100_000_000n, tenantWindowDays: 30 },
  concurrency: 4,
  timeoutMs: 30_000,
  queueTimeoutMs: 30_000,
  ...overrides,
})

const closure = [
  ...orgEntities,
  ...authEntities,
  ...rbacEntities,
  ...auditEntities,
  ...entities,
] as const

const stack = (
  url: string,
  options: { settings?: LlmSettings; purposes?: readonly RegisteredPurpose[] } = {},
) =>
  booted(
    tenantLayer.pipe(
      Layer.provideMerge(rbacLayer),
      Layer.provideMerge(
        auditLayer.pipe(
          Layer.provide(
            Layer.succeed(
              AuditActionCatalog,
              compileActionCatalog([
                { owner: 'llm', actions: llmActions },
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
          Layer.succeed(LlmConfig, options.settings ?? settings()),
          Layer.succeed(LlmPurposeCatalog, options.purposes ?? [purpose('test.item')]),
        ),
      ),
    ),
    {
      catalog: compileCatalog([
        { owner: 'rbac', permissions: rbacPermissions },
        { owner: 'llm', permissions },
      ]),
    },
  )

const run = <A, E>(
  url: string,
  effect: Effect.Effect<A, E, any>,
  options?: Parameters<typeof stack>[1],
): Promise<Exit.Exit<A, unknown>> =>
  Effect.runPromiseExit(Effect.provide(effect, stack(url, options)) as Effect.Effect<A, unknown>)

const ok = <A>(exit: Exit.Exit<A, unknown>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${inspect(exit.cause, { depth: 8 })}`)
}

const failed = <A>(exit: Exit.Exit<A, unknown>) => {
  if (Exit.isSuccess(exit)) throw new Error('expected a failure')
  return inspect(exit.cause, { depth: 8 })
}

const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
const rows = <T>(result: unknown) => (result as { rows: T[] }).rows

/** a tenant with an administrator through a tenant role, a person with nothing, and one with an org role */
const seed = (slug: string, name = slug) =>
  Effect.gen(function* () {
    const tenant = one<{ id: string }>(
      yield* runSql(sql`insert into tenants (slug, name) values (${slug}, ${name}) returning id`),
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
    const user = (displayName: string) =>
      runSql(sql`
        insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
        values (${tenant}, ${displayName}, ${staff}, ${root}) returning id`).pipe(
        Effect.map((result) => one<{ id: string }>(result).id),
      )
    const admin = yield* user('林管理员')
    const reader = yield* user('Reader')
    const unitHead = yield* user('Unit head')
    const permission = one<{ id: string }>(
      yield* runSql(sql`
        insert into permissions (code, plugin, name, target_kind)
        values ('llm.tenant.manage', 'llm', 'manage ai', 'tenant')
        on conflict (code) do update set code = excluded.code returning id`),
    ).id
    const role = (kind: 'tenant' | 'org', code: string) =>
      runSql(sql`
        insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
        values (${tenant}, ${code}, ${code}, ${kind}, 'active', 'explicit',
          ${kind === 'org' ? 'unrestricted' : null}) returning id`).pipe(
        Effect.map((result) => one<{ id: string }>(result).id),
      )
    const delegated = yield* role('tenant', 'ai')
    const unit = yield* role('org', 'unit-ai')
    for (const id of [delegated, unit]) {
      yield* runSql(sql`
        insert into role_permissions (tenant_id, role_id, permission_id)
        values (${tenant}, ${id}, ${permission})`)
    }
    yield* runSql(sql`insert into role_grants (tenant_id, user_id, role_id)
      values (${tenant}, ${admin}, ${delegated})`)
    yield* runSql(sql`insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
      values (${tenant}, ${unitHead}, ${unit}, ${root}, 'subtree')`)
    const principal = (userId: string): Principal => ({
      tenantId: tenant,
      userId,
      sessionId: userId,
    })
    return {
      tenant,
      admin: principal(admin),
      reader: principal(reader),
      unitHead: principal(unitHead),
    }
  })

const DETAILS: TenantDetails = {
  legalName: '示范大学',
  department: '学生工作部',
  contact: 'ai@university.example',
}

const auditCodes = (tenantId: string) =>
  runSql(
    sql`select action_code from audit_events where tenant_id = ${tenantId} order by occurred_at, id`,
  ).pipe(
    Effect.map((result) => rows<{ action_code: string }>(result).map((row) => row.action_code)),
  )

/** preview, then confirm what the preview showed */
const turnOn = (as: Principal, details = DETAILS) =>
  Effect.gen(function* () {
    const admin = yield* LlmTenantAdmin
    const { digest } = yield* admin.preview(as, details, 'zh-CN')
    return yield* admin.enable(as, details, digest, 'zh-CN')
  })

describe.runIf(postgresAvailable)('the tenant switch', () => {
  it('is for those holding the permission through a tenant role, not an org role or nobody', async () => {
    const db = await createTestContext('llm-tenant-authority')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const t = yield* seed('authority')
          const admin = yield* LlmTenantAdmin
          return {
            admin: yield* admin.view(t.admin),
            reader: yield* Effect.flip(admin.view(t.reader)),
            unitHead: yield* Effect.flip(admin.view(t.unitHead)),
            enableByUnitHead: yield* Effect.flip(turnOn(t.unitHead)),
          }
        }),
      )
      const result = ok(exit)
      expect(result.admin.state).toBe('off')
      expect(result.reader).toMatchObject({ _tag: 'ACCESS_DENIED' })
      expect(result.unitHead).toMatchObject({ _tag: 'ACCESS_DENIED' })
      expect(result.enableByUnitHead).toMatchObject({ _tag: 'ACCESS_DENIED' })
    } finally {
      await db.dispose()
    }
  })

  it('keeps exactly the notice that was shown, with who confirmed it, and audits it in the same commit', async () => {
    const db = await createTestContext('llm-tenant-enable')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const t = yield* seed('enable', 'Qualy')
          const admin = yield* LlmTenantAdmin
          const before = yield* admin.view(t.admin)
          const { notice, digest } = yield* admin.preview(t.admin, DETAILS, 'zh-CN')
          const changed = yield* Effect.flip(
            admin.enable(
              t.admin,
              { ...DETAILS, contact: 'other@university.example' },
              digest,
              'zh-CN',
            ),
          )
          const after = yield* admin.enable(t.admin, DETAILS, digest, 'zh-CN')
          const stored = one<{
            body: string
            body_digest: string
            kind: string
            generation: number
            disclosure: Record<string, unknown>
            ended_at: Date | null
          }>(
            yield* runSql(
              sql`select body, body_digest, kind, generation, disclosure, ended_at from llm_tenant_confirmations where tenant_id = ${t.tenant}`,
            ),
          )
          const switchRow = one<{ enabled: boolean; generation: number; scope_digest: string }>(
            yield* runSql(
              sql`select enabled, generation, scope_digest from llm_tenant_switches where tenant_id = ${t.tenant}`,
            ),
          )
          return {
            before,
            notice,
            digest,
            changed,
            after,
            stored,
            switchRow,
            audit: yield* auditCodes(t.tenant),
          }
        }),
      )
      const result = ok(exit)
      // a display name an install gives anybody is not offered as the registered name
      expect(result.before.prefill.legalName).toBe('')
      expect(result.changed).toMatchObject({ _tag: 'LLM_TENANT_NOTICE_CHANGED' })
      expect(result.stored.body_digest).toBe(result.digest)
      expect(result.stored.body).toContain('示范大学')
      expect(result.stored.body).toContain('学生工作部')
      expect(result.stored.body).toContain('label of test.item')
      expect(result.stored.body).not.toMatch(/[[\]【】]/u)
      expect(result.stored).toMatchObject({ kind: 'enable', generation: 1, ended_at: null })
      expect(result.stored.disclosure).toMatchObject({
        institution: { legalName: '示范大学' },
        operator: { sample: true },
        environment: 'development',
      })
      expect(result.switchRow).toMatchObject({ enabled: true, generation: 1 })
      expect(result.switchRow.scope_digest).toBe(
        discloseFor(settings(), [purpose('test.item')]).scopeDigest,
      )
      expect(result.after.state).toBe('on')
      expect(result.after.current).toMatchObject({
        kind: 'enable',
        confirmedBy: { displayName: '林管理员' },
      })
      expect(result.audit).toEqual(['llm.tenant.enable'])
      expect(result.notice.sampleNote).not.toBeNull()
    } finally {
      await db.dispose()
    }
  })

  it('refuses placeholder details and a deployment that cannot disclose what it would send', async () => {
    const db = await createTestContext('llm-tenant-refusals')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const t = yield* seed('refusals')
          const admin = yield* LlmTenantAdmin
          return yield* Effect.forEach(
            [
              { ...DETAILS, legalName: 'Qualy' },
              { ...DETAILS, legalName: '[机构全称]' },
              { ...DETAILS, department: '' },
              { ...DETAILS, contact: '【联系方式】' },
            ],
            (details) => Effect.flip(admin.preview(t.admin, details, 'zh-CN')),
          )
        }),
      )
      expect(ok(exit).map((error) => (error as { field?: string }).field)).toEqual([
        'legalName',
        'legalName',
        'department',
        'contact',
      ])

      const production = await run(
        db.url,
        Effect.gen(function* () {
          const t = yield* seed('production')
          const admin = yield* LlmTenantAdmin
          return {
            view: yield* admin.view(t.admin),
            refused: yield* Effect.flip(admin.preview(t.admin, DETAILS, 'zh-CN')),
          }
        }),
        { settings: settings({ environment: 'production' }) },
      )
      const result = ok(production)
      // no model is approved for production, and no operator is named
      expect(result.view.blockers).toEqual(['unconfigured', 'operator-missing'])
      expect(result.refused).toMatchObject({ _tag: 'LLM_TENANT_UNAVAILABLE' })

      const empty = await run(
        db.url,
        Effect.gen(function* () {
          const t = yield* seed('empty')
          return yield* (yield* LlmTenantAdmin).view(t.admin)
        }),
        { purposes: [] },
      )
      expect(ok(empty).blockers).toEqual(['no-features'])
    } finally {
      await db.dispose()
    }
  })

  it('updates contact details without a new generation, and asks again when the scope changes', async () => {
    const db = await createTestContext('llm-tenant-changes')
    try {
      const first = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const t = yield* seed('changes')
            yield* turnOn(t.admin)
            const admin = yield* LlmTenantAdmin
            const details = { ...DETAILS, contact: '010-12345678' }
            const { digest } = yield* admin.preview(t.admin, details, 'zh-CN')
            const updated = yield* admin.updateDetails(t.admin, details, digest, 'zh-CN')
            return { t, updated }
          }),
        ),
      )
      expect(first.updated.state).toBe('on')
      expect(first.updated.prefill.contact).toBe('010-12345678')

      // a plugin declaring a second purpose changes what was confirmed
      const widened = { purposes: [purpose('test.item'), purpose('test.formula')] }
      const second = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const admin = yield* LlmTenantAdmin
            const view = yield* admin.view(first.t.admin)
            const { digest } = yield* admin.preview(first.t.admin, DETAILS, 'zh-CN')
            const update = yield* Effect.flip(
              admin.updateDetails(first.t.admin, DETAILS, digest, 'zh-CN'),
            )
            const reconfirmed = yield* admin.enable(first.t.admin, DETAILS, digest, 'zh-CN')
            const history = yield* admin.confirmations(first.t.admin, { limit: '1' })
            const rest = yield* admin.confirmations(first.t.admin, {
              cursor: history.nextCursor ?? undefined,
              limit: '10',
            })
            return { view, update, reconfirmed, history, rest }
          }),
          widened,
        ),
      )
      expect(second.view.state).toBe('needs-confirmation')
      expect(second.update).toMatchObject({ _tag: 'LLM_TENANT_NOT_ENABLED' })
      expect(second.reconfirmed.state).toBe('on')
      expect(second.history.items.map((item) => item.kind)).toEqual(['reconfirm'])
      expect(second.rest.items.map((item) => [item.kind, item.endReason])).toEqual([
        ['update', 'superseded'],
        ['enable', 'superseded'],
      ])
      expect(second.rest.nextCursor).toBeNull()

      const stored = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            return {
              generations: rows<{ kind: string; generation: number }>(
                yield* runSql(
                  sql`select kind, generation from llm_tenant_confirmations where tenant_id = ${first.t.tenant} order by confirmed_at, id`,
                ),
              ),
              audit: yield* auditCodes(first.t.tenant),
            }
          }),
          widened,
        ),
      )
      expect(stored.generations).toEqual([
        { kind: 'enable', generation: 1 },
        { kind: 'update', generation: 1 },
        { kind: 'reconfirm', generation: 2 },
      ])
      expect(stored.audit).toEqual([
        'llm.tenant.enable',
        'llm.tenant.details-update',
        'llm.tenant.reconfirm',
      ])
    } finally {
      await db.dispose()
    }
  })

  it('turns off once, ending the confirmation, and keeps the record readable to its own tenant only', async () => {
    const db = await createTestContext('llm-tenant-disable')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const t = yield* seed('disable')
          const other = yield* seed('other')
          const on = yield* turnOn(t.admin)
          const admin = yield* LlmTenantAdmin
          const off = yield* admin.disable(t.admin)
          const again = yield* admin.disable(t.admin)
          const id = on.current!.id
          const read = yield* admin.confirmation(t.admin, id)
          const foreign = yield* Effect.flip(admin.confirmation(other.admin, id))
          const switchRow = one<{ enabled: boolean; generation: number }>(
            yield* runSql(
              sql`select enabled, generation from llm_tenant_switches where tenant_id = ${t.tenant}`,
            ),
          )
          const reenabled = yield* turnOn(t.admin)
          return {
            off,
            again,
            read,
            foreign,
            switchRow,
            reenabled,
            audit: yield* auditCodes(t.tenant),
          }
        }),
      )
      const result = ok(exit)
      expect(result.off.state).toBe('off')
      expect(result.again.state).toBe('off')
      expect(result.switchRow).toEqual({ enabled: false, generation: 2 })
      expect(result.read.confirmation.endReason).toBe('disabled')
      expect(result.read.body).toContain('示范大学')
      expect(result.foreign).toMatchObject({ _tag: 'LLM_TENANT_CONFIRMATION_NOT_FOUND' })
      // the second turn-off changed nothing and recorded nothing
      expect(result.audit).toEqual(['llm.tenant.enable', 'llm.tenant.disable', 'llm.tenant.enable'])
      expect(result.reenabled.current?.kind).toBe('enable')
      // details are offered again from the last confirmation
      expect(result.reenabled.prefill).toEqual(DETAILS)
    } finally {
      await db.dispose()
    }
  })

  it('refuses a cursor it did not mint', async () => {
    const db = await createTestContext('llm-tenant-cursor')
    try {
      const exit = await run(
        db.url,
        Effect.gen(function* () {
          const t = yield* seed('cursor')
          return yield* (yield* LlmTenantAdmin).confirmations(t.admin, { cursor: 'nonsense' })
        }),
      )
      expect(failed(exit)).toContain('BAD_REQUEST')
    } finally {
      await db.dispose()
    }
  })
})
