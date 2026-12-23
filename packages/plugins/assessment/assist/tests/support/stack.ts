// The assembly the assist suites run against: the real assessment service
// with the evidence question kind and the built-in calculators, the narrow
// faces assist consumes, a fake gateway, and assist's own service with its
// worker driven by hand.

import { Effect, Layer } from 'effect'
import { sql } from 'kysely'
import { databaseFor, runSql } from '@qualy/plugin-database/testkit'
import { uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import { serviceLayer as rbacLayer } from '@qualy/plugin-rbac/server'
import { serviceLayer as auditLayer } from '@qualy/plugin-audit/server'
import { permissions as rbacPermissions } from '@qualy/plugin-rbac/permissions'
import { accessActions } from '@qualy/plugin-rbac/actions'
import { booted } from '@qualy/rbac-contract/testkit'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { assembledLayer } from '@qualy/api-kit/assembled'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import { entities as rbacEntities } from '@qualy/plugin-rbac/db'
import { entities as auditEntities } from '@qualy/plugin-audit/db'
import { entities as storageEntities } from '@qualy/plugin-storage/db'
import { DEFAULT_LIMITS, StorageConfig } from '@qualy/plugin-storage/server'
import { registryLayer } from '@qualy/plugin-storage/server/registry'
import { serviceLayer as storageOnlyLayer } from '@qualy/plugin-storage/server/service'
import { backendLayer, memoryBackend } from '@qualy/plugin-storage/testkit'
import { entities as assessmentEntities } from '@qualy/plugin-assessment/db'
import { permissions as assessmentPermissions } from '@qualy/plugin-assessment/permissions'
import { assessmentActions } from '@qualy/plugin-assessment/actions'
import { configurationAccessLayer } from '@qualy/plugin-assessment/server/configuration-access'
import { itemCandidatesLayer } from '@qualy/plugin-assessment/server/item-candidates'
import {
  Assessment,
  builtinAggregators,
  builtinCalculators,
  scoringAuthoringPolicyProvider,
  scoringRuntimeProvider,
  serviceLayer as assessmentLayer,
  type PhaseSpecInput,
} from '@qualy/plugin-assessment/testkit'
import {
  ItemTypeCatalog,
  Scoring,
  ScoringAuthoringPolicyCatalog,
  ScoringRuntimeCatalog,
  type ScoringDefinitionCatalog,
  type ScoringDefinition,
} from '@qualy/plugin-assessment/plugin'
import { evidenceDriver } from '@qualy/plugin-assessment-evidence/driver'
import type { Contributed, ProvideExtension } from '@qualy/plugin-kit'
import {
  entities as assistantEntities,
  permissions as assistantPermissions,
  Operation,
} from '@qualy/plugin-assistant/testkit'
import { entities as llmEntities } from '@qualy/plugin-llm/db'
import { llmActions } from '@qualy/plugin-llm/actions'
import { permissions as llmPermissions } from '@qualy/plugin-llm/permissions'
import type { FakeLlm } from '@qualy/plugin-llm/testkit'
import { sandboxLocalLayer } from '@qualy/plugin-sandbox/testkit'
import { candidatesTestLayer } from '@qualy/plugin-assessment-formula/testkit'
import { permissions as formulaPermissions } from '@qualy/plugin-assessment-formula/permissions'
import { formulaActions } from '@qualy/plugin-assessment-formula/actions'
import { entities as formulaEntities } from '@qualy/plugin-assessment-formula/db'
import { assistActions } from '../../src/actions.ts'
import { entities } from '../../src/db/entities.ts'
import { serviceLayer } from '../../src/server/service.ts'

export const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
export const rows = <T>(result: unknown) => (result as { rows: T[] }).rows

const closure = [
  ...assistantEntities,
  ...llmEntities,
  ...orgEntities,
  ...authEntities,
  ...rbacEntities,
  ...auditEntities,
  ...storageEntities,
  ...assessmentEntities,
  ...formulaEntities,
  ...entities,
] as const

const contributed = <T>(values: readonly T[]): readonly Contributed<T>[] =>
  values.map((value) => ({ pluginId: '@qualy/plugin-assessment-assist-tests', value }))

const definitions: readonly ScoringDefinition[] = [
  ...builtinCalculators.map(({ kind, ref, configSchema }): ScoringDefinition => ({
    kind,
    ref,
    configSchema,
  })),
  ...builtinAggregators,
]

export const stackFor = (
  url: string,
  llm: FakeLlm,
  /** what the assistant writes to the audit trail, which has one version of it at a time */
  assistantActions: Parameters<typeof compileActionCatalog>[0][number]['actions'] = [Operation],
) => {
  const services = booted(
    rbacLayer.pipe(
      Layer.provideMerge(
        auditLayer.pipe(
          Layer.provide(
            Layer.succeed(
              AuditActionCatalog,
              compileActionCatalog([
                { owner: 'rbac', actions: accessActions },
                { owner: 'assessment', actions: assessmentActions },
                { owner: 'assessment-formula', actions: formulaActions },
                { owner: 'assist', actions: assistActions },
                { owner: 'assistant', actions: assistantActions },
                { owner: 'llm', actions: llmActions },
              ]),
            ),
          ),
        ),
      ),
      Layer.provideMerge(Layer.mergeAll(uiLayer, databaseFor(url, { entities: closure }))),
    ),
    {
      catalog: compileCatalog([
        { owner: 'rbac', permissions: rbacPermissions },
        { owner: 'assessment', permissions: assessmentPermissions },
        { owner: 'assistant', permissions: assistantPermissions },
        { owner: 'llm', permissions: llmPermissions },
        { owner: 'assessment-formula', permissions: formulaPermissions },
      ]),
    },
  )
  const catalogs = Layer.mergeAll(
    Layer.succeed(ItemTypeCatalog, new Map([[evidenceDriver.id, evidenceDriver]])),
    (Scoring.definitionProvider as unknown as ProvideExtension).compile(
      contributed(definitions),
    ) as Layer.Layer<ScoringDefinitionCatalog>,
  )
  const runtime = Layer.mergeAll(
    (scoringRuntimeProvider as unknown as ProvideExtension).compile(
      contributed([...builtinCalculators]),
    ),
    (scoringAuthoringPolicyProvider as unknown as ProvideExtension).compile(contributed([])),
  ).pipe(
    Layer.provide(catalogs),
    Layer.provide(assembledLayer),
    Layer.provide(services),
  ) as Layer.Layer<ScoringRuntimeCatalog | ScoringAuthoringPolicyCatalog>
  const storage = storageOnlyLayer.pipe(
    Layer.provideMerge(backendLayer(memoryBackend())),
    Layer.provideMerge(registryLayer),
    Layer.provideMerge(
      Layer.succeed(StorageConfig, { defaultBackend: 'memory', limits: DEFAULT_LIMITS }),
    ),
  )
  const assessment = assessmentLayer.pipe(
    Layer.provideMerge(services),
    Layer.provide(catalogs),
    Layer.provide(storage.pipe(Layer.provide(services))),
    Layer.provide(assembledLayer),
  )
  const faces = Layer.mergeAll(
    itemCandidatesLayer.pipe(Layer.provide(catalogs)),
    configurationAccessLayer,
  ).pipe(Layer.provideMerge(assessment))
  // a formula's candidates, tried as the product tries them
  const formula = candidatesTestLayer.pipe(
    Layer.provide(sandboxLocalLayer({ size: 1, variant: 'release' })),
    Layer.provideMerge(services),
  )
  return serviceLayer.pipe(
    Layer.provideMerge(formula),
    Layer.provideMerge(storage.pipe(Layer.provide(services))),
    Layer.provideMerge(faces),
    Layer.provideMerge(llm.layer),
    Layer.provideMerge(runtime),
  )
}

const phase = (over: Partial<PhaseSpecInput> & { phaseKey: string }): PhaseSpecInput => ({
  displayName: over.phaseKey,
  permissionProfile: [],
  ...over,
})

/** a route through one stage, which is all the borrowed review route needs to be */
export const reviewPolicy = {
  normal: {
    stages: [
      {
        id: 's1',
        selector: {
          kind: 'roleAt',
          nodeTypeId: '01920000-0000-7000-8000-0000000000d1',
          roleIds: ['01920000-0000-7000-8000-0000000000d2'],
        },
        quorum: { type: 'any' },
      },
    ],
  },
  escalation: { stages: [] },
}

/**
 * A tenant, its administrator and a bystander, and a running round with two
 * score groups and one question whose review route a draft can borrow.
 */
export const seed = (slug: string, options?: { readonly empty?: boolean }) =>
  Effect.gen(function* () {
    const t = one<{ id: string }>(
      yield* runSql(sql`insert into tenants (slug, name) values (${slug}, ${slug}) returning id`),
    ).id
    const college = one<{ id: string }>(
      yield* runSql(
        sql`insert into org_types (tenant_id, name) values (${t}, 'College') returning id`,
      ),
    ).id
    const base = slug.replaceAll('-', '_')
    const root = one<{ id: string }>(
      yield* runSql(sql`
        insert into org_nodes (tenant_id, org_type_id, name, path, depth)
        values (${t}, ${college}, 'Root', ${base}, 0) returning id`),
    ).id
    const collegeA = one<{ id: string }>(
      yield* runSql(sql`
        insert into org_nodes (tenant_id, org_type_id, parent_id, name, path, depth)
        values (${t}, ${college}, ${root}, 'College A', ${sql.raw(`'${base}.a'`)}, 1)
        returning id`),
    ).id
    const studentType = one<{ id: string }>(
      yield* runSql(sql`
        insert into user_types (tenant_id, code, name, placement_mode)
        values (${t}, 'student', 'Student', 'unrestricted') returning id`),
    ).id
    const person = (name: string, at: string) =>
      runSql(sql`
        insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
        values (${t}, ${name}, ${studentType}, ${at}) returning id`).pipe(
        Effect.map((result) => one<{ id: string }>(result).id),
      )
    const adminId = yield* person('Admin', root)
    const bystanderId = yield* person('Bystander', collegeA)
    const adminRole = one<{ id: string }>(
      yield* runSql(sql`
        insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
        values (${t}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
        returning id`),
    ).id
    yield* runSql(
      sql`insert into role_grants (tenant_id, user_id, role_id) values (${t}, ${adminId}, ${adminRole})`,
    )
    const principal = (userId: string): Principal => ({ tenantId: t, userId, sessionId: 's' })
    const admin = principal(adminId)

    const assessment = yield* Assessment
    const batch = yield* assessment.createBatch(
      t,
      {
        name: `${slug} batch`,
        materialRange: { start: '2026-03-01', end: '2026-09-01' },
        import: { orgNodeIds: [collegeA], userTypeIds: [studentType] },
      },
      admin,
    )
    yield* assessment.replacePlan(
      t,
      batch.id,
      { specs: [phase({ phaseKey: 'entry' }), phase({ phaseKey: 'archive' })] },
      admin,
    )
    // one paper, then its sections under it: a parent needs its id first
    const paper = yield* assessment.replaceScoreGroups(
      t,
      batch.id,
      {
        groups: [{ name: '综合素质测评', parentGroupId: null, cap: '100.00', floor: null }],
        expectedVersion: 1,
      },
      admin,
    )
    const paperGroup = paper.groups[0]!
    const groups = yield* assessment.replaceScoreGroups(
      t,
      batch.id,
      {
        groups: [
          {
            id: paperGroup.id,
            name: paperGroup.name,
            parentGroupId: null,
            cap: paperGroup.cap,
            floor: paperGroup.floor,
          },
          { name: '品德行为表现', parentGroupId: paperGroup.id, cap: '15.00', floor: null },
          { name: '文体表现', parentGroupId: paperGroup.id, cap: '10.00', floor: null },
        ],
        expectedVersion: paper.version,
      },
      admin,
    )
    const moral = groups.groups.find((group) => group.name === '品德行为表现')!.id
    const existing =
      options?.empty === true
        ? null
        : yield* assessment.createItem(
            t,
            batch.id,
            {
              itemType: 'evidence',
              title: '退役复学',
              scoreGroupId: moral,
              maxEntries: 1,
              config: {
                entryChannels: ['participant'],
                formConfig: { fields: [] },
                scoringConfig: {
                  calculator: { ref: 'fixed@1', config: { value: '3' } },
                  aggregator: { ref: 'sum@1', config: {} },
                },
                reviewPolicy,
              },
            },
            admin,
          )
    return {
      t,
      admin,
      bystander: principal(bystanderId),
      batchId: batch.id,
      moralGroupId: moral,
      sportsGroupId: groups.groups.find((group) => group.name === '文体表现')!.id,
      existingItemId: existing?.id ?? '',
    }
  })
