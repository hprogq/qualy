import { runMigrations, MIGRATIONS_FOLDER } from '@qualy/plugin-database/migrator'
import { randomUUID } from 'node:crypto'
import { Deferred, Fiber, Stream, Schema } from 'effect'
import { Prompt, Tool } from 'effect/ai'
import { FeatureCatalog, compileFeatures, type AiFeature } from '../src/plugin.ts'
import {
  derive,
  featureLayer,
  LlmFeatures,
  covers,
  keyOf,
  Condition,
} from '../src/server/features.ts'
import { Llm, serviceLayer } from '../src/server/service.ts'
import { scriptedProvider } from '../src/testkit/index.ts'
import { inspect } from 'node:util'
import { sql } from 'kysely'
import { Effect, Exit, Layer, Redacted } from 'effect'
import { describe, expect, it, vi } from 'vitest'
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
  lineageBefore,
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

const feature: AiFeature = {
  code: 'test.chat',
  permission: 'llm.tenant.manage',
  name: literal('test'),
  purpose: { id: 'test.assist', label: literal('Help') },
  data: [{ id: 'test.sources', label: literal('Sources') }],
  retention: [{ id: 'test.history', duration: 'P3Y', label: literal('three years') }],
  advice: literal('No personal data'),
}
const stack = (
  url: string,
  options: {
    features?: readonly AiFeature[]
    provider?: ReturnType<typeof scriptedProvider>
    settings?: LlmSettings
    purposes?: readonly RegisteredPurpose[]
  } = {},
) =>
  booted(
    Layer.mergeAll(
      tenantLayer,
      featureLayer,
      serviceLayer.pipe(Layer.provide((options.provider ?? scriptedProvider([])).layer)),
    ).pipe(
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
          Layer.succeed(FeatureCatalog, options.features ?? [feature]),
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

it('compares structured conditions, rejecting duplicates and malformed terms', () => {
  const terms = Schema.decodeUnknownSync(Schema.Array(Condition))([
    { _tag: 'retention', id: 'test.history', duration: 'P3Y' },
    { _tag: 'purpose', id: 'test.chat' },
  ])
  expect(keyOf(terms[0]!)).toBe('retention:test.history:P3Y')
  expect(covers(terms, terms.slice(1))).toBe(true)
  expect(covers(terms.slice(1), terms)).toBe(false)
  expect(coveredBad()).toBe(false)
  expect(() => compileFeatures([feature, { ...feature, code: 'other.chat' }])).toThrow()
  function coveredBad() {
    return Schema.is(Condition)({ _tag: 'operator', id: 'bad:name' })
  }
})
it.runIf(postgresAvailable)(
  'requires separate feature and user consent, streams a call without execution, and bills one turn',
  async () => {
    const db = await createTestContext('llm-features')
    try {
      const provider = scriptedProvider([
        {
          content: '',
          calls: [{ name: 'test', id: 'q1', params: { name: 'x' } }],
          usage: { prompt: 50, completion: 12 },
        },
      ])
      const as = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin, reader } = yield* seed('features')
            const service = yield* LlmFeatures
            const { code } = feature
            const preview = yield* service.preview(admin, code, DETAILS, 'zh-CN')
            const change = {
              action: 'confirm' as const,
              code,
              details: DETAILS,
              digest: preview.digest,
            }
            expect((yield* Effect.flip(service.change(reader, change, 'zh-CN')))._tag).toBe(
              'ACCESS_DENIED',
            )
            expect(
              (yield* Effect.flip(service.change(admin, { ...change, digest: 'wrong' }, 'zh-CN')))
                ._tag,
            ).toBe('LLM_TENANT_NOTICE_CHANGED')
            yield* service.change(admin, change, 'zh-CN')
            expect(yield* service.check(admin, code)).toBe(false)
            const model = yield* Llm
            const stream = model.streamTurn({
              feature: code,
              as: admin,
              prompt: Prompt.make('test'),
              tools: [Tool.make('test', { parameters: Schema.Struct({ name: Schema.String }) })],
              maxOutputTokens: 256,
              run: { ref: 'assistant:' + randomUUID(), budgetMicros: 100000n },
            })
            expect((yield* Effect.flip(Stream.runDrain(stream)))._tag).toBe('LLM_REFUSED')
            const notice = yield* service.info(admin, code, 'zh-CN')
            expect(notice.seen).toBe(false)
            expect((yield* service.info(admin, code, 'zh-CN', notice.digest)).seen).toBe(true)
            const result = yield* Stream.runCollect(stream)
            expect(result.find((p) => p.type === 'tool-call')).toMatchObject({
              name: 'test',
              id: 'q1',
              params: { name: 'x' },
            })
            expect(
              one(yield* runSql(sql`select input_tokens,output_tokens,status from llm_calls`)),
            ).toMatchObject({ status: 'succeeded', input_tokens: 50, output_tokens: 12 })
            expect(yield* auditCodes(admin.tenantId)).toEqual(['llm.feature.change'])
            return admin
          }),
          { provider },
        ),
      )
      expect(provider.requests).toHaveLength(1)
      expect(provider.requests[0]?.body).toMatchObject({ stream: true, enable_thinking: false })
      for (const [extra, expected] of [
        [{ operatorId: 'other' }, false],
        [{ defaultProfile: profileByCode('bailian/qwen4-max')! }, true],
      ] as const) {
        expect(
          ok(
            await run(
              db.url,
              Effect.flatMap(LlmFeatures, (s) => s.check(as, feature.code)),
              { settings: settings(extra) },
            ),
          ),
        ).toBe(expected)
      }
    } finally {
      await db.dispose()
    }
  },
)

it.runIf(postgresAvailable)(
  'charges discarded turns, settles cancellation and preserves awareness across an off/on cycle',
  async () => {
    const db = await createTestContext('llm-turn-switch')
    try {
      const gate = Deferred.makeUnsafe<void>()
      const provider = scriptedProvider(
        [{ content: 'late', usage: { prompt: 36, completion: 8 } }, { content: 'cancel' }],
        { hold: (i) => (i === 0 ? Deferred.await(gate) : Effect.never) },
      )
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin } = yield* seed('late')
            const f = yield* LlmFeatures,
              code = feature.code,
              locale = 'zh-CN'
            const { digest } = yield* f.preview(admin, code, DETAILS, locale)
            const enable = () =>
              f.change(admin, { code, action: 'confirm', details: DETAILS, digest }, locale)
            yield* enable()
            yield* f.info(admin, code, locale, (yield* f.info(admin, code, locale)).digest)
            const stream = (yield* Llm).streamTurn({
              feature: code,
              as: admin,
              prompt: Prompt.make('test'),
              tools: [],
              maxOutputTokens: 256,
              run: { ref: 'assistant:' + randomUUID(), budgetMicros: 100000n },
            })
            const active = yield* Effect.forkChild(Effect.flip(Stream.runDrain(stream)))
            yield* provider.whenReceived(1)
            yield* f.change(admin, { code, action: 'disable' }, locale)
            yield* Deferred.succeed(gate, undefined)
            expect((yield* Fiber.join(active))._tag).toBe('LLM_RESULT_DISCARDED')
            yield* enable()
            expect(yield* f.check(admin, code)).toBe(true)
            const next = yield* Effect.forkChild(Stream.runDrain(stream))
            yield* provider.whenReceived(2)
            yield* Fiber.interrupt(next)
            const results = rows(
              yield* runSql(
                sql`select status,usage_known,cost_micros=reserved_cost_micros as reserved from llm_calls order by id`,
              ),
            )
            expect(results).toMatchObject([
              { status: 'succeeded', usage_known: true },
              { status: 'unknown', reserved: true },
            ])
            expect(yield* auditCodes(admin.tenantId)).toHaveLength(3)
          }),
          { provider },
        ),
      )
    } finally {
      await db.dispose()
    }
  },
)

it.runIf(postgresAvailable)(
  'isolates widening by feature, retains a rendered confirmation and rechecks the user only on expansion',
  async () => {
    const db = await createTestContext('llm-coverage')
    const second: AiFeature = {
      ...feature,
      code: 'other.chat',
      purpose: { id: 'other.goal', label: literal('Explain') },
      data: [{ id: 'other.input', label: literal('Input') }],
      retention: [{ id: 'other.session', duration: 'P3Y', label: literal('Three years') }],
    }
    const features = compileFeatures([feature, second])
    const operator = { role: 'entrusted' as const, name: 'Demo', contact: 'first@example.test' }
    const deployment = settings({ operatorId: 'operator-a', operator })
    const locale = 'zh-CN'
    const enable = (as: Principal, code: string) =>
      Effect.gen(function* () {
        const api = yield* LlmFeatures
        const { digest } = yield* api.preview(as, code, DETAILS, locale)
        return yield* api.change(as, { code, details: DETAILS, digest, action: 'confirm' }, locale)
      })
    try {
      const as = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin } = yield* seed('subset')
            const api = yield* LlmFeatures
            for (const f of features) {
              yield* enable(admin, f.code)
              yield* api.info(
                admin,
                f.code,
                locale,
                (yield* api.info(admin, f.code, locale)).digest,
              )
            }
            return admin
          }),
          { settings: deployment, features },
        ),
      )
      const check = Effect.gen(function* () {
        const api = yield* LlmFeatures
        return {
          states: (yield* api.list(as, locale)).map((f) => f.state),
          allowed: yield* api.check(as, feature.code),
          events: (yield* auditCodes(as.tenantId)).length,
        }
      })
      const renamed = settings({
        operatorId: 'operator-a',
        operator: { ...operator, name: 'Renamed', contact: 'other@example.test' },
        defaultProfile: profileByCode('bailian/qwen3.7-plus')!,
      })
      expect(ok(await run(db.url, check, { settings: renamed, features }))).toEqual({
        states: ['on', 'on'],
        allowed: true,
        events: 2,
      })
      for (const patch of [
        { operatorId: 'operator-b' },
        { defaultProfile: { ...deployment.defaultProfile, regionId: 'cn-other' } },
        { defaultProfile: { ...deployment.defaultProfile, recipientId: 'other' } },
      ]) {
        expect(
          ok(await run(db.url, check, { settings: { ...deployment, ...patch }, features })),
        ).toEqual({ states: ['paused', 'paused'], allowed: false, events: 2 })
      }
      const wide = [
        { ...feature, data: [...feature.data, { id: 'test.extra', label: literal('Extra') }] },
        second,
      ]
      const options = { settings: deployment, features: wide }
      expect(ok(await run(db.url, check, options))).toEqual({
        states: ['paused', 'on'],
        allowed: false,
        events: 2,
      })
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            yield* enable(as, feature.code)
            const api = yield* LlmFeatures
            expect((yield* check).allowed).toBe(false)
            const info = yield* api.info(as, feature.code, locale)
            expect(info.seen).toBe(false)
            yield* api.info(as, feature.code, locale, info.digest)
            expect((yield* check).allowed).toBe(true)
            const confirmations = rows<{ body: string; conditions: unknown; kind: string }>(
              yield* runSql(
                sql`select body,conditions,kind from llm_feature_confirmations where feature=${feature.code} order by id`,
              ),
            )
            expect(confirmations.map((x) => x.kind)).toEqual(['enable', 'reconfirm'])
            expect(confirmations[0]?.body).toContain(operator.contact)
            expect(JSON.stringify(confirmations[0]?.conditions)).not.toContain(operator.contact)
            const audit = JSON.stringify(
              rows(
                yield* runSql(
                  sql`select * from audit_events where action_code='llm.feature.change'`,
                ),
              ),
            )
            expect(audit).toContain('data:test.extra')
            expect(audit).not.toContain(operator.contact)
          }),
          options,
        ),
      )
      expect(ok(await run(db.url, check, { settings: deployment, features }))).toEqual({
        states: ['on', 'on'],
        allowed: true,
        events: 3,
      })
    } finally {
      await db.dispose()
    }
  },
)

it('keeps paired processing destinations, role-specific models and the material agreement distinct', () => {
  const config = settings()
  const a = {
    ...config.defaultProfile,
    kind: 'embedding' as const,
    recipientId: 'a',
    regionId: 'north',
  }
  const b = {
    ...config.defaultProfile,
    kind: 'rerank' as const,
    recipientId: 'b',
    regionId: 'south',
  }
  const cap = {
    ...feature,
    service: feature.code,
    code: 'test.search',
    retention: [],
    data: [{ id: 'test.docs', label: literal('Docs') }],
    purpose: { id: 'test.lookup', label: literal('Lookup') },
    models: [a, b],
  }
  expect(compileFeatures([feature, cap])).toHaveLength(2)
  expect(() => compileFeatures([cap])).toThrow()
  const current = derive(config, cap)!
  expect(current.profiles.map((x) => x.kind)).toEqual(['embedding', 'rerank'])
  const swapped = derive(config, {
    ...cap,
    models: [
      { ...a, regionId: 'south' },
      { ...b, regionId: 'north' },
    ],
  })!
  expect(covers(current.terms, swapped.terms)).toBe(false)
  expect(
    covers(current.terms, derive(config, { ...cap, models: [{ ...a, model: 'other' }] })!.terms),
  ).toBe(true)
  const service = derive(config, feature)!
  expect(service.terms.some((t) => t._tag === 'agreement')).toBe(true)
  expect(
    covers(
      service.terms.filter((t) => t._tag !== 'agreement'),
      service.terms,
    ),
  ).toBe(false)
  expect(service.terms.some((t) => t._tag === 'destination')).toBe(true)
  expect(current.terms.some((t) => t._tag === 'agreement')).toBe(false)
})

it.runIf(postgresAvailable)(
  'isolates new and changed capabilities and pauses all on a service change',
  async () => {
    const db = await createTestContext('llm-scopes')
    try {
      const cap = (n: string): AiFeature => ({
        ...feature,
        service: feature.code,
        code: 'test.' + n,
        purpose: { id: 'purpose.' + n, label: literal(n) },
        data: [{ id: 'data.' + n, label: literal(n) }],
        retention: [],
      })
      const first = cap('first'),
        second = cap('second'),
        third = cap('third')
      const features = [feature, first, second]
      const as = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin } = yield* seed('scopes')
            const service = yield* LlmFeatures
            const input = {
              kind: 'enable' as const,
              service: feature.code,
              details: DETAILS,
              capabilities: [first.code, second.code],
            }
            const { digest } = yield* service.admin.preview(admin, input, 'en-US')
            yield* service.admin.change(admin, { ...input, digest }, 'en-US')
            return admin
          }),
          { features },
        ),
      )
      const states = async (features: AiFeature[]) =>
        ok(
          await run(
            db.url,
            Effect.flatMap(LlmFeatures, (api) => api.list(as, 'en-US')),
            { features },
          ),
        ).map((s) => s.state)
      const extra = { id: 'test.extra', label: literal('Extra') }
      expect(await states([...features, third])).toEqual(['on', 'on', 'on', 'off'])
      expect(await states([feature, { ...first, data: [...first.data, extra] }, second])).toEqual([
        'on',
        'paused',
        'on',
      ])
      expect(await states([{ ...feature, data: [...feature.data, extra] }, first, second])).toEqual(
        ['paused', 'paused', 'paused'],
      )
      expect(
        await states([
          feature,
          {
            ...first,
            models: [{ ...settings().defaultProfile, kind: 'embedding', regionId: 'elsewhere' }],
          },
          second,
        ]),
      ).toEqual(['on', 'paused', 'on'])
    } finally {
      await db.dispose()
    }
  },
)

describe.runIf(postgresAvailable)('assistant settings', () => {
  const cap: AiFeature = {
    ...feature,
    code: 'test.formula',
    service: feature.code,
    retention: [],
    purpose: { id: 'formula.write', label: literal('Write') },
    data: [{ id: 'formula.data', label: literal('Formula') }],
  }
  const options = { features: [feature, cap] }
  const base = { service: feature.code, capabilities: [cap.code] }
  it('serializes enabling, reuses source snapshots, and requires a new digest after expansion', async () => {
    const db = await createTestContext('assistant-admin')
    try {
      const { admin, reader } = ok(await run(db.url, seed('institution'), options))
      const enable = {
        ...base,
        kind: 'enable' as const,
        details: { ...DETAILS, department: '教学 | <https://invalid>\n# 标题' },
      }
      const initial = Effect.gen(function* () {
        const f = (yield* LlmFeatures).admin
        const { digest } = yield* f.preview(admin, enable, 'zh-CN')
        return yield* f.change(admin, { ...enable, digest }, 'zh-CN')
      })
      const results = await Promise.all([
        run(db.url, initial, options),
        run(db.url, initial, options),
      ])
      expect(results.map(ok).filter((v) => v.changed)).toHaveLength(1)
      const history = () =>
        db
          .query<{
            id: string
            operation_id: string
            occurred_at: Date
            kind: string
            snapshot: unknown
            references: Record<string, string>
          }>('select * from llm_changes order by occurred_at, sequence')
          .then((r) => r.rows)
      const first = await history()
      expect(first.map((r) => r.kind)).toEqual(['enable', 'open'])
      expect(first[0]!.operation_id).toBe(first[1]!.operation_id)
      expect(first[0]!.occurred_at).toEqual(first[1]!.occurred_at)
      expect(first.every((r) => r.snapshot)).toBe(true)
      expect(first[0]!.snapshot).toMatchObject({ locale: 'zh-CN', version: '2026-12-22' })
      const body = Schema.decodeUnknownSync(Schema.Struct({ body: Schema.String }))(
        first[0]!.snapshot,
      ).body
      expect(body).toContain('附表：当前部署与第三方模型服务说明')
      // the day it was confirmed, in the text that was read and kept
      const day = (at: Date) =>
        new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long', timeZone: 'Asia/Shanghai' }).format(
          at,
        )
      expect(body).toContain('生效日期：' + day(new Date(first[0]!.occurred_at)))
      // stated as facts: nothing marked as an example or as unchecked
      expect(body).not.toMatch(/（示例）|示例运营方|尚未核实|example\.invalid/)
      expect(body).not.toContain('<https://invalid>')
      expect(body).toContain('&#124;')
      expect(
        body
          .split('## 附表')
          .at(-1)!
          .split('\n')
          .filter((line) => line.startsWith('|')),
      ).toHaveLength(8)

      const changes = Effect.gen(function* () {
        const f = (yield* LlmFeatures).admin
        const state = yield* f.settings(admin, 'en-US')
        expect(state.service.state).toBe('on')
        expect(state.providers[0]?.capabilities).toContain(cap.code)
        expect((yield* f.attention(admin)).needsAttention).toBe(false)
        expect(yield* Effect.flip(f.attention(reader))).toMatchObject({ _tag: 'ACCESS_DENIED' })
        const firstPage = yield* f.changes(admin, { limit: '1' })
        expect(firstPage.items.map((i) => i.kind)).toEqual(['enable'])
        expect(JSON.stringify(firstPage)).not.toContain(DETAILS.contact)
        const secondPage = yield* f.changes(admin, { limit: '1', cursor: firstPage.nextCursor! })
        expect(secondPage.items.map((i) => i.kind)).toEqual(['open'])
        expect((yield* f.detail(admin, first[0]!.id)).details?.legalName).toBe(DETAILS.legalName)
        expect((yield* f.bodies(admin, first[0]!.id))[0]?.body).toBe(body)
        // an ability's terms come under the agreement they were opened under
        const opened = yield* f.bodies(admin, first[1]!.id)
        expect(opened.map((x) => x.id)).toEqual([first[0]!.id, first[1]!.id])
        expect(opened[0]!.body).toBe(body)
        expect(yield* Effect.flip(f.bodies(reader, first[0]!.id))).toMatchObject({
          _tag: 'ACCESS_DENIED',
        })
        expect(
          yield* Effect.flip(f.change(reader, { ...base, kind: 'close' }, 'zh-CN')),
        ).toMatchObject({ _tag: 'ACCESS_DENIED' })
        for (const kind of ['disable', 'enable', 'close', 'open', 'close'] as const)
          yield* f.change(admin, { ...base, kind }, 'zh-CN')
        const edit = {
          service: base.service,
          kind: 'details' as const,
          details: { ...DETAILS, department: '新的部门' },
        }
        yield* f.change(admin, edit, 'zh-CN')
        expect((yield* f.change(admin, edit, 'zh-CN')).changed).toBe(false)
      })
      ok(await run(db.url, changes, options))
      const records = await history()
      expect(records).toHaveLength(8)
      expect(records[0]).toEqual(first[0])
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const f = (yield* LlmFeatures).admin
            expect((yield* f.bodies(admin, records[3]!.id)).map((x) => x.body)).toEqual([body])
            expect((yield* f.bodies(admin, records[5]!.id)).map((x) => x.id)).toEqual([
              first[0]!.id,
              first[1]!.id,
            ])
            const list = yield* f.changes(admin, {})
            expect(list.items[0]?.fields).toEqual(['department'])
            expect(list.items.filter((r) => r.kind === 'disable')).toMatchObject([
              { hasDetails: false, count: 0 },
            ])
            // the one name it has is already in the list
            expect(list.items.filter((r) => r.kind === 'close')).toMatchObject([
              { hasDetails: false, count: 1 },
              { hasDetails: false, count: 1 },
            ])
            expect(JSON.stringify(list)).not.toContain('新的部门')
            expect((yield* f.detail(admin, records[7]!.id)).changes[0]?.after).toBe('新的部门')
            expect((yield* f.settings(admin, 'en-US')).capabilities[0]).toMatchObject({
              state: 'off',
              unchanged: true,
              // opened again on the same terms, it still answers to the first record
              confirmedBy: first[1]!.id,
            })
          }),
          options,
        ),
      )
      expect(records[3]).toMatchObject({
        snapshot: null,
        references: { [feature.code]: first[0]!.id },
      })
      expect(records[5]).toMatchObject({ snapshot: null, references: { [cap.code]: first[1]!.id } })
      const extra = { id: 'test.new', label: literal('Another') }
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const f = (yield* LlmFeatures).admin
            const next = { ...base, kind: 'open' as const }
            expect(yield* Effect.flip(f.change(admin, next, 'zh-CN'))).toMatchObject({
              _tag: 'LLM_TENANT_NOTICE_CHANGED',
            })
            const preview = yield* f.preview(admin, next, 'zh-CN')
            yield* f.change(admin, { ...next, digest: preview.digest }, 'zh-CN')
          }),
          { features: [feature, { ...cap, data: [...cap.data, extra] }] },
        ),
      )
      expect((await history()).at(-1)?.snapshot).toBeTruthy()
    } finally {
      await db.dispose()
    }
  })
  it('refuses a text read before midnight, and takes the one dated today', async () => {
    const db = await createTestContext('assistant-midnight')
    try {
      const { admin } = ok(await run(db.url, seed('midnight'), options))
      const enable = { ...base, kind: 'enable' as const, details: DETAILS }
      vi.useFakeTimers({ toFake: ['Date'] })
      const act = <A, E>(
        use: (f: Effect.Success<typeof LlmFeatures>['admin']) => Effect.Effect<A, E>,
      ) =>
        run(
          db.url,
          Effect.flatMap(LlmFeatures, (f) => use(f.admin)),
          options,
        ).then(ok)
      // a minute to midnight in Beijing, which is still the afternoon in UTC
      vi.setSystemTime('2026-12-22T15:59:00Z')
      const late = await act((f) => f.preview(admin, enable, 'zh-CN'))
      expect(late.body).toContain('生效日期：2026年12月22日')
      vi.setSystemTime('2026-12-22T16:00:00Z')
      expect(
        await act((f) => Effect.flip(f.change(admin, { ...enable, digest: late.digest }, 'zh-CN'))),
      ).toMatchObject({ _tag: 'LLM_TENANT_NOTICE_CHANGED' })
      const today = await act((f) => f.preview(admin, enable, 'zh-CN'))
      expect(today.body).toContain('生效日期：2026年12月23日')
      await act((f) => f.change(admin, { ...enable, digest: today.digest }, 'zh-CN'))
      // the day moving on is not a change in what was agreed to
      vi.setSystemTime('2026-12-25T00:00:00Z')
      expect((await act((f) => f.settings(admin, 'zh-CN'))).service).toMatchObject({
        state: 'on',
        unchanged: true,
      })
    } finally {
      vi.useRealTimers()
      await db.dispose()
    }
  })
  it('corrects who the institution is while the assistant is off, and leaves it off', async () => {
    const db = await createTestContext('assistant-off-details')
    try {
      const { admin } = ok(await run(db.url, seed('off'), options))
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const f = (yield* LlmFeatures).admin
            const edit = {
              service: base.service,
              kind: 'details' as const,
              details: { ...DETAILS, department: '新的部门' },
            }
            // there is nobody to correct before the first confirmation
            expect(yield* Effect.flip(f.change(admin, edit, 'zh-CN'))).toMatchObject({
              _tag: 'LLM_TENANT_UNAVAILABLE',
            })
            const features = yield* LlmFeatures
            const describe = features.deployment(admin, base.service)
            expect((yield* Effect.flip(describe))._tag).toBe('LLM_TENANT_UNAVAILABLE')
            const enable = { ...base, kind: 'enable' as const, details: DETAILS }
            const { digest } = yield* f.preview(admin, enable, 'zh-CN')
            yield* f.change(admin, { ...enable, digest }, 'zh-CN')
            // whoever uses it reads what it reaches, by the words that name it
            const [first] = (yield* features.info(admin, base.service, 'zh-CN')).tips
            const { title, body } = yield* describe
            expect(first!.link).toBe(`《${title}》`)
            expect(first!.body).toContain(first!.link)
            expect(body).toContain('通义云启')
            expect(body).toContain('Write')
            yield* f.change(admin, { ...base, kind: 'close' }, 'zh-CN')
            expect((yield* describe).body).not.toContain('Write')
            yield* f.change(admin, { service: base.service, kind: 'disable' }, 'zh-CN')
            expect((yield* Effect.flip(describe))._tag).toBe('LLM_TENANT_UNAVAILABLE')
            yield* f.change(admin, edit, 'zh-CN')
            const settings = yield* f.settings(admin, 'zh-CN')
            expect(settings.details?.department).toBe('新的部门')
            expect(settings.service).toMatchObject({ enabled: false, state: 'off' })
            expect((yield* f.changes(admin, {})).items[0]).toMatchObject({
              kind: 'details',
              fields: ['department'],
            })
          }),
          options,
        ),
      )
    } finally {
      await db.dispose()
    }
  })
  it('preserves pre-agreement confirmations and conversations without granting new capabilities', async () => {
    const db = await createTestContext('llm-upgrade', {
      migrations: 'apply',
      migrationsFolder: lineageBefore(
        '20261222143100_llm-capability-changes.sql',
        'llm-before-agreement',
      ),
    })
    try {
      const { admin } = ok(await run(db.url, seed('older'), options))
      const args = [admin.tenantId, admin.userId]
      await db.query(
        "insert into llm_feature_confirmations (tenant_id,confirmed_by,feature,kind,locale,body,body_digest,disclosure,conditions,confirmed_at) values ($1,$2,'test.chat','enable','zh-CN','original','digest','{}','[]',now())",
        args,
      )
      await db.query(
        'insert into llm_features select tenant_id,feature,true,conditions,id,confirmed_at,confirmed_by from llm_feature_confirmations',
      )
      await db.query(
        "insert into assistant_conversations(tenant_id,owner_id,title,work_record) values($1,$2,'history','{}')",
        args,
      )
      const original = async () => [
        await db.query('select * from llm_feature_confirmations'),
        await db.query('select * from assistant_conversations'),
      ]
      const previous = await original()
      await runMigrations(db.url, { folder: MIGRATIONS_FOLDER, entities: [] })
      expect(await original()).toEqual(previous)
      const list = ok(
        await run(
          db.url,
          Effect.flatMap(LlmFeatures, (f) => f.list(admin, 'zh-CN')),
          options,
        ),
      )
      expect(list.map((i) => i.state)).toEqual(['paused', 'off'])
      expect((await db.query('select * from llm_changes')).rows).toEqual([])
    } finally {
      await db.dispose()
    }
  })
})
