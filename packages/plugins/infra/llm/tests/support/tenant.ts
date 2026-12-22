import {
  FeatureCatalog,
  type AiBackground,
  type AiConversation,
  type AiFeature,
  type AiService,
} from '../../src/plugin.ts'
import { featureLayer } from '../../src/server/features.ts'
import { serviceLayer } from '../../src/server/service.ts'
import { scriptedProvider } from '../../src/testkit/index.ts'
import { inspect } from 'node:util'
import { sql } from 'kysely'
import { Effect, Exit, Layer, Redacted } from 'effect'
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
import { databaseFor, runSql } from '@qualy/plugin-database/testkit'
import { entities } from '../../src/db/entities.ts'
import { permissions } from '../../src/permissions.ts'
import { llmActions } from '../../src/actions.ts'
import { LlmPurposeCatalog, type RegisteredPurpose } from '../../src/plugin.ts'
import { profileByCode, type ProviderCode } from '../../src/profiles.ts'
import { LlmConfig, type LlmSettings, type ProviderAccess } from '../../src/server/config.ts'
import { type TenantDetails } from '../../src/server/disclosure.ts'

// The gateway, its switch and the people who may touch it, on a scratch
// database: what the suites about a tenant's use of models start from.

export const access: ProviderAccess = {
  apiUrl: 'https://provider.test/v1',
  apiKey: Redacted.make('k'),
}

export const purpose = (code: string): RegisteredPurpose => ({
  code,
  dataClass: 'synthetic',
  owner: 'test',
  label: literal(`label of ${code}`),
  description: literal(`what ${code} sends`),
})

export const settings = (overrides: Partial<LlmSettings> = {}): LlmSettings => ({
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

export const closure = [
  ...orgEntities,
  ...authEntities,
  ...rbacEntities,
  ...auditEntities,
  ...entities,
] as const

export const feature: AiService = {
  kind: 'service',
  code: 'test.chat',
  permission: 'llm.tenant.manage',
  name: literal('test'),
  purpose: { id: 'test.assist', label: literal('Help') },
  data: [{ id: 'test.sources', label: literal('Sources'), class: 'synthetic' }],
  retention: [{ id: 'test.history', duration: 'P3Y', label: literal('three years') }],
  advice: literal('No personal data'),
}

/** an ability of that service, named after what it is about */
export const ability = (name: string, overrides: Partial<AiConversation> = {}): AiConversation => ({
  kind: 'conversation',
  code: 'test.' + name,
  permission: feature.permission,
  name: literal(name),
  purpose: { id: 'purpose.' + name, label: literal(name) },
  data: [{ id: 'data.' + name, label: literal(name), class: 'synthetic' }],
  operations: [],
  ...overrides,
})

/** one nobody starts: it turns recorded meetings into minutes */
export const minutes: AiBackground = {
  kind: 'background',
  code: 'meetings.minutes',
  name: literal('Meeting minutes'),
  purpose: { id: 'meetings.minutes.writing', label: literal('Write up what was decided') },
  data: [{ id: 'meetings.recordings', label: literal('Recordings'), class: 'tenant_content' }],
  retention: [{ id: 'meetings.minutes.kept', duration: 'P90D', label: literal('ninety days') }],
}

export const stack = (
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

export const run = <A, E>(
  url: string,
  effect: Effect.Effect<A, E, any>,
  options?: Parameters<typeof stack>[1],
): Promise<Exit.Exit<A, unknown>> =>
  Effect.runPromiseExit(Effect.provide(effect, stack(url, options)) as Effect.Effect<A, unknown>)

export const ok = <A>(exit: Exit.Exit<A, unknown>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${inspect(exit.cause, { depth: 8 })}`)
}

export const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
export const rows = <T>(result: unknown) => (result as { rows: T[] }).rows

/** a tenant with an administrator through a tenant role, a person with nothing, and one with an org role */
export const seed = (slug: string, name = slug) =>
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

export const DETAILS: TenantDetails = {
  legalName: '示范大学',
  department: '学生工作部',
  contact: 'ai@university.example',
}

export const auditCodes = (tenantId: string) =>
  runSql(
    sql`select action_code from audit_events where tenant_id = ${tenantId} order by occurred_at, id`,
  ).pipe(
    Effect.map((result) => rows<{ action_code: string }>(result).map((row) => row.action_code)),
  )
