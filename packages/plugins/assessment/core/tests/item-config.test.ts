import { inspect } from 'node:util'
import { randomUUID } from 'node:crypto'
import { sql } from 'kysely'
import { Effect, Exit, Layer } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  runSql,
} from '@qualy/plugin-database/testkit'
import { assembledLayer } from '@qualy/api-kit/assembled'
import { uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import { entities as rbacEntities } from '@qualy/plugin-rbac/db'
import { serviceLayer as rbacLayer } from '@qualy/plugin-rbac/server'
import { serviceLayer as auditLayer } from '@qualy/plugin-audit/server'
import { entities as auditEntities } from '@qualy/plugin-audit/db'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { accessActions } from '@qualy/plugin-rbac/actions'
import { assessmentActions } from '../src/actions.ts'
import { permissions as rbacPermissions } from '@qualy/plugin-rbac/permissions'
import { booted } from '@qualy/rbac-contract/testkit'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import type { ActivePermission, Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import type { Orm } from '@qualy/plugin-database/server'
import { entities } from '../src/db/entities.ts'
import { permissions as assessmentPermissions } from '../src/permissions.ts'
import { Assessment, serviceLayer, type PhaseSpecInput } from '../src/server/index.ts'
import {
  catalogLayers,
  scoringRegistrations,
  scoringAuthoringPolicyLayer,
  scoringRuntimeLayer,
  storageForTest,
  shapeOf,
  storedRuntimeRefOf,
  testDefinitions,
  testRuntime,
} from './support/catalogs.ts'
import { builtinAggregators, builtinCalculators } from '../src/scoring/builtins.ts'
import { auditStoredPlans } from '../src/scoring/backfill.ts'
import {
  frozenCalculatorOf,
  readScoringPlan,
  semanticPlanBodyV2,
  type ScoringPlanV2,
} from '../src/scoring/plan.ts'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import { ScoringAuthoringPolicyCatalog, ScoringRuntimeCatalog } from '../src/plugin.ts'
import { declarationDriver } from '../src/item/declaration.ts'
import { ITEMS_PER_BATCH_MOST } from '../src/item/config.ts'
import { basisOf } from '../src/item/display.ts'

// The configuration gauntlet, end to end: a question is created with its
// first revision, every later save appends the next one, and a save that
// cites missing machinery - or that live entries could not survive - is
// refused with each problem named.

const catalog: readonly ActivePermission[] = compileCatalog([
  { owner: 'rbac', permissions: rbacPermissions },
  { owner: 'assessment', permissions: assessmentPermissions },
])

const closure = [
  ...orgEntities,
  ...authEntities,
  ...rbacEntities,
  ...entities,
  ...auditEntities,
] as const

const stack = (url: string) => {
  const services = booted(
    rbacLayer.pipe(
      // the writer the audited services record through, on the same database
      Layer.provideMerge(
        auditLayer.pipe(
          Layer.provide(
            Layer.succeed(
              AuditActionCatalog,
              compileActionCatalog([
                { owner: 'rbac', actions: accessActions },
                { owner: 'assessment', actions: assessmentActions },
              ]),
            ),
          ),
        ),
      ),
      Layer.provideMerge(Layer.mergeAll(uiLayer, databaseFor(url, { entities: closure }))),
    ),
    { catalog },
  )
  const runtimeCatalog = Layer.mergeAll(scoringRuntimeLayer, scoringAuthoringPolicyLayer).pipe(
    Layer.provide(services),
    Layer.provide(catalogLayers),
    Layer.provide(assembledLayer),
  ) as Layer.Layer<ScoringRuntimeCatalog | ScoringAuthoringPolicyCatalog>
  return serviceLayer.pipe(
    Layer.provideMerge(services),
    Layer.provide(catalogLayers),
    // one services value on purpose: the layer memo map shares it, so the
    // storage stack runs on the same database as everything else
    Layer.provide(storageForTest().pipe(Layer.provide(services))),
    // the boot-hook registry the service registers its backfill into
    Layer.provide(assembledLayer),
    Layer.provideMerge(runtimeCatalog),
  )
}

const run = <A, E>(
  url: string,
  effect: Effect.Effect<
    A,
    E,
    Assessment | Rbac | Orm | ScoringRuntimeCatalog | ScoringAuthoringPolicyCatalog
  >,
) => Effect.runPromiseExit(Effect.provide(effect, stack(url)))

const ok = <A, E>(exit: Exit.Exit<A, E>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${inspect(exit.cause, { depth: 10 })}`)
}

const reasonsOf = (exit: Exit.Exit<unknown, unknown>): readonly { error?: unknown }[] =>
  Exit.isFailure(exit)
    ? ((exit.cause as { reasons?: readonly { error?: unknown }[] }).reasons ?? [])
    : []

const errorOf = <T>(exit: Exit.Exit<unknown, unknown>): T | undefined =>
  reasonsOf(exit)
    .map((entry) => entry.error as T | undefined)
    .find((error) => error !== undefined)

const tagOf = (exit: Exit.Exit<unknown, unknown>): string | undefined =>
  (errorOf<{ _tag?: string }>(exit) ?? {})._tag

const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!

const seed = (slug: string) =>
  Effect.gen(function* () {
    const tenant = one<{ id: string }>(
      yield* runSql(sql`insert into tenants (slug, name) values (${slug}, ${slug}) returning id`),
    ).id
    const orgType = one<{ id: string }>(
      yield* runSql(sql`
        insert into org_types (tenant_id, name)
        values (${tenant}, 'College') returning id`),
    ).id
    const node = one<{ id: string }>(
      yield* runSql(sql`
        insert into org_nodes (tenant_id, org_type_id, name, path, depth)
        values (${tenant}, ${orgType}, 'College', ${slug.replaceAll('-', '_')}, 0) returning id`),
    ).id
    const studentType = one<{ id: string }>(
      yield* runSql(sql`
        insert into user_types (tenant_id, code, name, placement_mode)
        values (${tenant}, 'student', 'Student', 'unrestricted') returning id`),
    ).id
    const admin = one<{ id: string }>(
      yield* runSql(sql`
        insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
        values (${tenant}, 'Admin', ${studentType}, ${node}) returning id`),
    ).id
    const role = one<{ id: string }>(
      yield* runSql(sql`
        insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
        values (${tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
        returning id`),
    ).id
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id) values (${tenant}, ${admin}, ${role})`)
    const student = one<{ id: string }>(
      yield* runSql(sql`
        insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
        values (${tenant}, 'Zhang San', ${studentType}, ${node}) returning id`),
    ).id
    const principal: Principal = { tenantId: tenant, userId: admin, sessionId: 's' }
    return { tenant, node, studentType, admin, student, principal }
  })

const phase = (over: Partial<PhaseSpecInput> & { phaseKey: string }): PhaseSpecInput => ({
  displayName: over.phaseKey,
  permissionProfile: [],
  ...over,
})

/** a draft batch with one group, ready to hold items */
const draftBatch = (
  f: { tenant: string; node: string; studentType: string; principal: Principal },
  name: string,
) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const batch = yield* assessment.createBatch(
      f.tenant,
      {
        name,
        materialRange: { start: '2026-03-01', end: '2026-09-01' },
        import: { orgNodeIds: [f.node], userTypeIds: [f.studentType] },
      },
      f.principal,
    )
    yield* assessment.replacePlan(
      f.tenant,
      batch.id,
      { specs: [phase({ phaseKey: 'entry' }), phase({ phaseKey: 'archive' })] },
      f.principal,
    )
    const groups = yield* assessment.replaceScoreGroups(
      f.tenant,
      batch.id,
      {
        groups: [{ name: '文体', parentGroupId: null, cap: '10.00', floor: null }],
        expectedVersion: 1,
      },
      f.principal,
    )
    return { batch, groupId: groups.groups[0]!.id, groupsVersion: groups.version }
  })

const studentConfig = (over: Partial<Record<string, unknown>> = {}) => ({
  entryChannels: ['participant'] as const,
  formConfig: { required: ['certificate'] },
  scoringConfig: {
    calculator: { ref: 'fixed@1', config: { value: '3.00' } },
    aggregator: { ref: 'sum@1', config: {} },
  },
  reviewPolicy: {
    normal: {
      stages: [
        {
          id: 's1',
          selector: { kind: 'roleAt', nodeTypeId: randomUUID(), roleIds: [randomUUID()] },
          quorum: { type: 'any' },
        },
      ],
    },
    escalation: { stages: [] },
  },
  ...over,
})

/** the same question recorded by staff, with the escalation step its appeals walk */
const recordedConfig = () => {
  const base = studentConfig()
  return {
    ...base,
    entryChannels: ['administrative'] as const,
    reviewPolicy: {
      ...base.reviewPolicy,
      escalation: {
        stages: [
          {
            id: 'a1',
            selector: { kind: 'roleAt', nodeTypeId: randomUUID(), roleIds: [randomUUID()] },
            quorum: { type: 'any' },
          },
        ],
      },
    },
  }
}

describe.runIf(postgresAvailable)('item configuration', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-item-config')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('creates an item with its first revision, and appends the next on save', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-create')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const created = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: '退役复学',
              scoreGroupId: groupId,
              maxEntries: 1,
              config: studentConfig(),
            },
            f.principal,
          )
          const revised = yield* assessment.updateItem(
            f.tenant,
            created.id,
            {
              config: studentConfig({ formConfig: { required: [] } }),
              reason: 'loosened the form',
            },
            f.principal,
          )
          const listed = yield* assessment.listItems(f.tenant, batch.id, f.principal)
          return { created, revised, listed }
        }),
      ),
    )

    expect(result.created.currentRevision?.revisionNo).toBe(1)
    // composed as a draft; asking it of the round is a separate, deliberate act
    expect(result.created.status).toBe('draft')
    expect(result.revised.currentRevision?.revisionNo).toBe(2)
    expect(result.revised.currentRevision?.reason).toBe('loosened the form')
    // the first revision is untouched history, not an edit in place
    const first = await db.row<{ form_config: unknown }>(
      `select form_config from assessment_item_revisions where item_id = $1 and revision_no = 1`,
      [result.created.id],
    )
    expect(first.form_config).toEqual({ required: ['certificate'] })
    expect(result.listed.items).toHaveLength(1)
    expect(result.listed.capabilities.canManage).toBe(true)
  })

  it('mints stored identities on save, and a re-spelled draft is no change', async () => {
    // one fixed base: studentConfig() mints fresh review-stage ids per call,
    // and this test's subject is the scoring language alone
    const base = studentConfig()
    const withScoring = (scoringConfig: unknown) => ({ ...base, scoringConfig })
    const draftV2 = (over: Partial<Record<string, unknown>> = {}) => ({
      version: 2,
      calculator: { ref: 'graded-test@1', config: {} },
      aggregator: { ref: 'sum@1', config: {} },
      recognitions: [{ handle: 'lvl', label: '级别', refinement: null, defaultFromFieldId: null }],
      bindings: { level: { kind: 'recognition', handle: 'lvl' } },
      ...over,
    })
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-v2-identity')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const created = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: '含认定的题',
              scoreGroupId: groupId,
              maxEntries: 1,
              config: withScoring(draftV2()),
            },
            f.principal,
          )
          const stored = created.currentRevision?.scoringConfig as {
            recognitions: Record<string, { label: string }>
            bindings: Record<string, { recognitionId?: string }>
          }
          const id = Object.keys(stored.recognitions)[0]!
          // the same recognition under a different client handle: normalized
          // equal, so nothing appends and no reason is ever demanded
          const respelled = yield* assessment.updateItem(
            f.tenant,
            created.id,
            {
              config: withScoring(
                draftV2({
                  recognitions: [
                    {
                      handle: 'renamed',
                      id,
                      label: '级别',
                      refinement: null,
                      defaultFromFieldId: null,
                    },
                  ],
                  bindings: { level: { kind: 'recognition', handle: 'renamed' } },
                }),
              ),
            },
            f.principal,
          )
          // the stored form itself, read back and submitted verbatim
          const verbatim = yield* assessment.updateItem(
            f.tenant,
            created.id,
            { config: withScoring(stored) },
            f.principal,
          )
          const invented = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              created.id,
              {
                config: withScoring(
                  draftV2({
                    recognitions: [
                      {
                        handle: 'ghost',
                        id: '01920000-0000-7000-8000-0000000000ff',
                        label: 'x',
                        refinement: null,
                        defaultFromFieldId: null,
                      },
                    ],
                    bindings: { level: { kind: 'recognition', handle: 'ghost' } },
                  }),
                ),
              },
              f.principal,
            ),
          )
          return { created, stored, id, respelled, verbatim, invented }
        }),
      ),
    )
    // a server-minted identity, not the client's handle
    expect(result.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
    expect(result.stored.recognitions[result.id]?.label).toBe('级别')
    expect(result.stored.bindings['level']?.recognitionId).toBe(result.id)
    // neither re-spelling produced a revision
    expect(result.created.currentRevision?.revisionNo).toBe(1)
    expect(result.respelled.currentRevision?.revisionNo).toBe(1)
    expect(result.verbatim.currentRevision?.revisionNo).toBe(1)
    // and an identity nobody granted is refused by name
    expect(Exit.isFailure(result.invented)).toBe(true)
    expect(inspect(result.invented, { depth: 10 })).toContain('recognition-id-unknown')
  })

  it('hands the previous runtime identity to the same calculator, and only to it', async () => {
    const base = studentConfig()
    const stored = (program: string) => ({
      ...base,
      scoringConfig: {
        version: 2,
        calculator: { ref: 'stored-test@1', config: { program } },
        aggregator: { ref: 'sum@1', config: {} },
        recognitions: {},
        bindings: {},
      },
    })
    const fixedV2 = {
      ...base,
      scoringConfig: {
        version: 2,
        calculator: { ref: 'fixed@1', config: { value: '3' } },
        aggregator: { ref: 'sum@1', config: {} },
        recognitions: {},
        bindings: {},
      },
    }
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-continuation')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const created = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: '存续的题',
              scoreGroupId: groupId,
              maxEntries: 1,
              config: stored('prog-alpha'),
            },
            f.principal,
          )
          const planOf = (revisionId: string) =>
            Effect.promise(() =>
              db.row<{ scoring_plan: { calculator: { config: { continuation: string | null } } } }>(
                `select scoring_plan from assessment_item_revisions where id = $1`,
                [revisionId],
              ),
            )
          const first = yield* planOf(created.currentRevision!.id)
          // the same calculator, recompiled: the previous frozen identity
          // rides into the compile as an existing continuation
          const kept = yield* assessment.updateItem(
            f.tenant,
            created.id,
            { config: stored('prog-beta') },
            f.principal,
          )
          const second = yield* planOf(kept.currentRevision!.id)
          // another calculator: no borrowed identity
          yield* assessment.updateItem(f.tenant, created.id, { config: fixedV2 }, f.principal)
          // and back: the previous plan is fixed's, so nothing continues
          const returned = yield* assessment.updateItem(
            f.tenant,
            created.id,
            { config: stored('prog-gamma') },
            f.principal,
          )
          const fourth = yield* planOf(returned.currentRevision!.id)
          // a current revision whose frozen plan cannot be read is an
          // invariant failure: the update dies rather than compiling with a
          // fabricated "no previous runtime"
          const intact = yield* Effect.promise(() =>
            db.row<{ scoring_plan: unknown }>(
              `select scoring_plan from assessment_item_revisions where id = $1`,
              [returned.currentRevision!.id],
            ),
          )
          yield* Effect.promise(() =>
            db.query(
              `update assessment_item_revisions
                 set scoring_plan = jsonb_set(scoring_plan, '{planHash}', to_jsonb('f'::text || repeat('0', 63)))
               where id = $1`,
              [returned.currentRevision!.id],
            ),
          )
          const broken = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              created.id,
              { config: stored('prog-delta') },
              f.principal,
            ),
          )
          // the wound was this test's fixture; the shared database is not
          // where it gets to stay
          yield* Effect.promise(() =>
            db.query(
              `update assessment_item_revisions set scoring_plan = $2::jsonb where id = $1`,
              [returned.currentRevision!.id, JSON.stringify(intact.scoring_plan)],
            ),
          )
          return { first, second, fourth, broken }
        }),
      ),
    )
    expect(result.first.scoring_plan.calculator.config.continuation).toBeNull()
    expect(result.second.scoring_plan.calculator.config.continuation).toBe('prog-alpha')
    expect(result.fourth.scoring_plan.calculator.config.continuation).toBeNull()
    expect(Exit.isFailure(result.broken)).toBe(true)
  })

  it('carries the V2 protocol from draft to evaluation, end to end', async () => {
    const base = studentConfig()
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-v2-protocol')
          const assessment = yield* Assessment
          const catalogService = yield* ScoringRuntimeCatalog
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const created = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: '存续程序的题',
              scoreGroupId: groupId,
              maxEntries: 1,
              config: {
                ...base,
                scoringConfig: {
                  version: 2,
                  calculator: { ref: 'stored-test@1', config: { program: 'prog-e2e' } },
                  aggregator: { ref: 'sum@1', config: {} },
                  recognitions: {},
                  bindings: {},
                },
              },
            },
            f.principal,
          )
          const revisionId = created.currentRevision!.id
          const row = yield* Effect.promise(() =>
            db.row<{ scoring_plan: Record<string, unknown> }>(
              `select scoring_plan from assessment_item_revisions where id = $1`,
              [revisionId],
            ),
          )
          // the column round trip reads back through the fail-closed reader
          const plan = yield* readScoringPlan({ id: revisionId, scoringPlan: row.scoring_plan })
          // the boot audit hands the WHOLE frozen fact over, and the stored
          // program accepts nothing less: a green audit is the proof
          const deps = {
            itemTypes: new Map(),
            definitions: testDefinitions(scoringRegistrations, builtinAggregators),
            ...testRuntime(scoringRegistrations),
          }
          yield* auditStoredPlans(deps)
          // the results-side prepare receives the same frozen fact and the
          // program answers
          const prepared = yield* catalogService.prepare(
            plan.calculator.ref,
            frozenCalculatorOf(plan),
            { tenantId: f.tenant, batchId: batch.id },
          )
          const answered = yield* prepared.evaluate({})
          // now the forgery the hash cannot catch: another program's id under
          // a recomputed, self-consistent planHash. The reader stays green -
          // the language is lawful - and the runtime refuses it, because only
          // the program itself knows which fact is its own.
          const forged = JSON.parse(JSON.stringify(row.scoring_plan)) as Record<string, unknown> & {
            calculator: { runtimeRef: { id: string; sha256: string } }
          }
          forged.calculator.runtimeRef = {
            ...storedRuntimeRefOf('prog-other'),
          }
          const { planHash: _dropped, ...forgedBody } = forged
          const sealed = {
            ...forgedBody,
            planHash: hashCanonicalJson(
              semanticPlanBodyV2(forgedBody as unknown as Omit<ScoringPlanV2, 'planHash'>),
            ),
          }
          yield* Effect.promise(() =>
            db.query(
              `update assessment_item_revisions set scoring_plan = $2::jsonb where id = $1`,
              [revisionId, JSON.stringify(sealed)],
            ),
          )
          const readsBack = yield* Effect.exit(
            readScoringPlan({ id: revisionId, scoringPlan: sealed }),
          )
          const audited = yield* Effect.exit(auditStoredPlans(deps))
          // leave the shared database as this test found it
          yield* Effect.promise(() =>
            db.query(
              `update assessment_item_revisions set scoring_plan = $2::jsonb where id = $1`,
              [revisionId, JSON.stringify(row.scoring_plan)],
            ),
          )
          return { plan, answered, readsBack, audited }
        }),
      ),
    )
    expect(result.plan.version).toBe(2)
    if (result.plan.version === 2) {
      expect(result.plan.calculator.runtimeRef).toEqual(storedRuntimeRefOf('prog-e2e'))
    }
    expect(result.answered).toBe('5.00')
    // hash-consistent forgery: lawful to the reader, refused by the runtime
    expect(Exit.isSuccess(result.readsBack)).toBe(true)
    expect(Exit.isFailure(result.audited)).toBe(true)
    expect(inspect(result.audited, { depth: 8 })).toContain(
      'ASSESSMENT_STORED_SCORING_RUNTIME_INVALID',
    )
  })

  it('holds the driver transition rule on the server, not only in the browser', async () => {
    // the browser mints a fresh identity on retype; whoever speaks the api
    // directly meets the same refusal, judged by the driver with both
    // revisions in hand
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-transition')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const created = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: '时长认定',
              scoreGroupId: groupId,
              maxEntries: 1,
              config: studentConfig({ formConfig: { kind: 'integer' } }),
            },
            f.principal,
          )
          const retyped = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              created.id,
              { config: studentConfig({ formConfig: { kind: 'decimal' } }), reason: '换类型' },
              f.principal,
            ),
          )
          const kept = yield* assessment.updateItem(
            f.tenant,
            created.id,
            {
              config: studentConfig({ formConfig: { kind: 'integer', required: [] } }),
              reason: '同类型的正常修改',
            },
            f.principal,
          )
          return { retyped, kept }
        }),
      ),
    )
    expect(Exit.isFailure(result.retyped)).toBe(true)
    expect(inspect(result.retyped, { depth: 8 })).toContain('kind-change-requires-new-field')
    expect(result.kept.currentRevision?.revisionNo).toBe(2)
  })

  it('compiles a candidate configuration exactly once per save', async () => {
    // With a service-backed calculator, a second compilation is a second
    // read of runtime facts - two moments that may disagree about what was
    // frozen. The candidate is compiled once; the impact trial and the
    // appended revision are both fed THAT plan.
    const calls: string[] = []
    const real = testRuntime([...builtinCalculators])
    const counting = ScoringRuntimeCatalog.of({
      compile: (ref, config, context) => {
        calls.push(ref)
        return real.compile(ref, config, context)
      },
      verify: real.verify,
      prepare: real.prepare,
    })
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-compile-once')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const created = yield* assessment
            .createItem(
              f.tenant,
              batch.id,
              {
                itemType: 'evidence',
                title: '志愿服务',
                scoreGroupId: groupId,
                maxEntries: 1,
                config: studentConfig(),
              },
              f.principal,
            )
            .pipe(Effect.provideService(ScoringRuntimeCatalog, counting))
          const afterCreate = calls.length
          yield* assessment
            .updateItem(
              f.tenant,
              created.id,
              {
                config: studentConfig({
                  scoringConfig: {
                    calculator: { ref: 'fixed@1', config: { value: '4.00' } },
                    aggregator: { ref: 'sum@1', config: {} },
                  },
                }),
                reason: '调整分值',
              },
              f.principal,
            )
            .pipe(Effect.provideService(ScoringRuntimeCatalog, counting))
          return { afterCreate, total: calls.length }
        }),
      ),
    )
    expect(result.afterCreate).toBe(1)
    expect(result.total - result.afterCreate).toBe(1)
  })

  it('refuses a configuration citing machinery nobody installed', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-refuse')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const create = (config: Record<string, unknown>) =>
            Effect.exit(
              assessment.createItem(
                f.tenant,
                batch.id,
                {
                  itemType: (config['itemType'] as string) ?? 'evidence',
                  title: 'strayed',
                  scoreGroupId: (config['scoreGroupId'] as string) ?? groupId,
                  maxEntries: null,
                  config: studentConfig(config),
                },
                f.principal,
              ),
            )
          return {
            unknownDriver: yield* create({ itemType: 'telepathy' }),
            unknownCalculator: yield* create({
              scoringConfig: {
                calculator: { ref: 'magic@1', config: {} },
                aggregator: { ref: 'sum@1', config: {} },
              },
            }),
            floatAmount: yield* create({
              scoringConfig: {
                calculator: { ref: 'fixed@1', config: { value: 3 } },
                aggregator: { ref: 'sum@1', config: {} },
              },
            }),
            badPolicy: yield* create({
              reviewPolicy: { normal: { stages: [] }, escalation: { stages: [] } },
            }),
            strayGroup: yield* create({ scoreGroupId: randomUUID() }),
          }
        }),
      ),
    )

    const issuesOf = (exit: Exit.Exit<unknown, unknown>) =>
      (errorOf<{ issues?: readonly { path: string; reason: string }[] }>(exit)?.issues ?? []).map(
        (issue) => issue.reason,
      )
    expect(issuesOf(result.unknownDriver)).toContain('item-type-not-installed')
    expect(issuesOf(result.unknownCalculator)).toContain('calculator-not-installed')
    expect(issuesOf(result.floatAmount)).toContain('calculator-config-invalid')
    expect(issuesOf(result.badPolicy)).toContain('policy-stages-required')
    expect(issuesOf(result.strayGroup)).toContain('group-not-in-batch')
  })

  // Every revision is served whole to everybody who can see the round, and a
  // participant's page asks again on every change. A description as long as
  // the request body, or keys nothing reads, used to be stored as sent.
  it('refuses a configuration too large to keep, and display settings nobody reads', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-weight')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const create = (over: Record<string, unknown>) =>
            Effect.exit(
              assessment.createItem(
                f.tenant,
                batch.id,
                {
                  itemType: 'evidence',
                  title: 'heavy',
                  scoreGroupId: groupId,
                  maxEntries: null,
                  config: studentConfig(over),
                },
                f.principal,
              ),
            )
          const heavy = yield* create({ displayConfig: { description: 'x'.repeat(300_000) } })
          const smuggled = yield* create({ displayConfig: { description: 'fine', junk: [1] } })
          const wordy = yield* create({ displayConfig: { description: 'x'.repeat(2001) } })
          const quoted = yield* create({ displayConfig: { basis: 'x'.repeat(4001) } })
          const shapeless = yield* create({ displayConfig: { basis: ['article twelve'] } })
          const items = yield* assessment.listItems(f.tenant, batch.id, f.principal)

          const kept = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: 'kept',
              scoreGroupId: groupId,
              maxEntries: null,
              config: studentConfig({
                displayConfig: { description: 'x'.repeat(2000), basis: 'y'.repeat(4000) },
              }),
            },
            f.principal,
          )
          const swollen = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              kept.id,
              {
                config: studentConfig({
                  formConfig: { required: [], padding: 'x'.repeat(300_000) },
                }),
                reason: 'padding',
              },
              f.principal,
            ),
          )
          const after = yield* assessment.listItems(f.tenant, batch.id, f.principal)
          return { heavy, smuggled, wordy, quoted, shapeless, items, swollen, after }
        }),
      ),
    )
    const issuesOf = (exit: Exit.Exit<unknown, unknown>) =>
      errorOf<{ issues?: readonly { path: string; reason: string }[] }>(exit)?.issues ?? []
    expect(issuesOf(result.heavy)).toEqual([{ path: 'config', reason: 'config-too-large' }])
    expect(issuesOf(result.smuggled)).toContainEqual({
      path: 'displayConfig.junk',
      reason: 'display-unknown-key',
    })
    expect(issuesOf(result.wordy)).toContainEqual({
      path: 'displayConfig.description',
      reason: 'display-description-invalid',
    })
    for (const refused of [result.quoted, result.shapeless]) {
      expect(issuesOf(refused)).toContainEqual({
        path: 'displayConfig.basis',
        reason: 'display-basis-invalid',
      })
    }
    // nothing refused was written
    expect(result.items.items).toEqual([])
    expect(issuesOf(result.swollen)).toEqual([{ path: 'config', reason: 'config-too-large' }])
    expect(result.after.items.map((item) => item.currentRevision?.revisionNo)).toEqual([1])
    expect(basisOf(result.after.items[0]?.currentRevision?.displayConfig)).toBe('y'.repeat(4000))
  })

  // A bound on one configuration bounds nothing while the number of them is
  // open: the list of a round's questions carries every current revision,
  // withdrawn ones too, to everybody who can see the round.
  it('refuses a question past the most one batch may hold, withdrawn ones counted', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-count')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          // one short of the most, half of them withdrawn
          yield* runSql(sql`
            insert into assessment_items (
              tenant_id, batch_id, item_type, title, score_group_id,
              status, voided_at, voided_by, void_reason)
            select ${f.tenant}, ${batch.id}, 'evidence', 'q' || n, ${groupId},
                   case when n % 2 = 0 then 'voided' else 'draft' end,
                   case when n % 2 = 0 then now() end,
                   case when n % 2 = 0 then ${f.admin}::uuid end,
                   case when n % 2 = 0 then 'withdrawn' end
            from generate_series(1, ${ITEMS_PER_BATCH_MOST - 1}) as n`)
          const create = (title: string) =>
            Effect.exit(
              assessment.createItem(
                f.tenant,
                batch.id,
                {
                  itemType: 'evidence',
                  title,
                  scoreGroupId: groupId,
                  maxEntries: null,
                  config: studentConfig(),
                },
                f.principal,
              ),
            )
          const last = yield* create('the last place')
          const over = yield* create('one too many')
          const count = one<{ count: string }>(
            yield* runSql(
              sql`select count(*) as count from assessment_items where batch_id = ${batch.id}`,
            ),
          ).count
          return { last, over, count: Number(count) }
        }),
      ),
    )
    expect(result.last._tag).toBe('Success')
    expect(tagOf(result.over)).toBe('ASSESSMENT_ITEM_CONFIG_INVALID')
    expect(
      errorOf<{ issues?: readonly { path: string; reason: string }[] }>(result.over)?.issues,
    ).toEqual([{ path: 'batch', reason: 'too-many-items' }])
    // nothing refused was written
    expect(result.count).toBe(ITEMS_PER_BATCH_MOST)
  })

  // A pattern inside the dialect can still weigh more than a new formula
  // contract may carry, and every pattern a form holds is compiled when an
  // answer is read: a form being written is held to the same weight.
  it('refuses a form whose patterns weigh too much together', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-pattern-weight')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const create = (pattern: string) =>
            Effect.exit(
              assessment.createItem(
                f.tenant,
                batch.id,
                {
                  itemType: 'evidence',
                  title: 'coded',
                  scoreGroupId: groupId,
                  maxEntries: null,
                  config: studentConfig({ formConfig: { pattern } }),
                },
                f.principal,
              ),
            )
          return { heavy: yield* create('^\\pL{900}x'), everyday: yield* create('^[A-Z][0-9]{6}$') }
        }),
      ),
    )
    expect(
      errorOf<{ issues?: readonly { path: string; reason: string }[] }>(result.heavy)?.issues,
    ).toEqual([{ path: 'formConfig.fields.claimed-code-slot', reason: 'pattern-too-complex' }])
    expect(result.everyday._tag).toBe('Success')
  })

  // Only a form being written is weighed: one stored before the rule keeps
  // meaning what it meant, so saving it again unchanged or publishing the
  // question weighs nothing, and only a new form is held to the weight.
  it('weighs a form only when it is written', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-pattern-stored')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const created = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: 'coded',
              scoreGroupId: groupId,
              maxEntries: null,
              config: studentConfig({ formConfig: { pattern: '^[A-Z][0-9]{6}$' } }),
            },
            f.principal,
          )
          // a heavy pattern stored before the weight was held to anything
          yield* runSql(sql`
            update assessment_item_revisions
            set form_config = replace(form_config::text, '^[A-Z][0-9]{6}$', ${'^\\\\pL{900}x'})::jsonb
            where item_id = ${created.id}`)
          const stored = one<{ form_config: Record<string, unknown> }>(
            yield* runSql(sql`
              select form_config from assessment_item_revisions where item_id = ${created.id}`),
          ).form_config
          const again = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              created.id,
              { config: studentConfig({ formConfig: stored }), reason: 'the same form again' },
              f.principal,
            ),
          )
          const published = yield* Effect.exit(
            assessment.setItemStatus(f.tenant, created.id, { status: 'active' }, f.principal),
          )
          const rewritten = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              created.id,
              {
                config: studentConfig({ formConfig: { pattern: '^\\pL{901}x' } }),
                reason: 'a new form',
              },
              f.principal,
            ),
          )
          return { stored, again, published, rewritten }
        }),
      ),
    )
    expect(JSON.stringify(result.stored)).toContain('900')
    expect(result.again._tag).toBe('Success')
    expect(result.published._tag).toBe('Success')
    expect(
      errorOf<{ issues?: readonly { path: string; reason: string }[] }>(result.rewritten)?.issues,
    ).toEqual([{ path: 'formConfig.fields.claimed-code-slot', reason: 'pattern-too-complex' }])
  })

  it('takes the whole chain grammar, and refuses what is outside it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-policy')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const create = (
            reviewPolicy: unknown,
            entryChannels: readonly ('participant' | 'administrative')[],
          ) =>
            Effect.exit(
              assessment.createItem(
                f.tenant,
                batch.id,
                {
                  itemType: 'evidence',
                  title: 'policy probe',
                  scoreGroupId: groupId,
                  maxEntries: null,
                  config: studentConfig({ entryChannels, reviewPolicy }),
                },
                f.principal,
              ),
            )
          const stage = (id: string) => ({
            id,
            selector: { kind: 'roleAt', nodeTypeId: randomUUID(), roleIds: [randomUUID()] },
            quorum: { type: 'any' },
          })
          const routes = (normal: unknown[], escalation: unknown[] = []) => ({
            normal: { stages: normal },
            escalation: { stages: escalation },
          })
          return {
            twoRoutes: yield* create(routes([stage('n1'), stage('n2')], [stage('d1')]), [
              'participant',
            ]),
            unknownSelector: yield* create(
              routes([
                { id: 'n1', selector: { kind: 'whoeverIsAround' }, quorum: { type: 'any' } },
              ]),
              ['participant'],
            ),
            nearestRole: yield* create(
              routes([
                {
                  id: 'n1',
                  selector: { kind: 'nearestRole', roleId: randomUUID() },
                  quorum: { type: 'any' },
                },
              ]),
              ['participant'],
            ),
            quorumAll: yield* create(routes([{ ...stage('n1'), quorum: { type: 'all' } }]), [
              'participant',
            ]),
            unnamedStage: yield* create(
              routes([{ selector: stage('n1').selector, quorum: { type: 'any' } }]),
              ['participant'],
            ),
            oneListWithAMarker: yield* create({ stages: [stage('n1')], normalTerminal: 0 }, [
              'participant',
            ]),
            // the trusted path never walks the chain on the way in, but an
            // appeal walks its escalation route: that must be there
            administrativeChain: yield* create(routes([stage('n1')], [stage('a1')]), [
              'administrative',
            ]),
            administrativeNoAppeal: yield* create(routes([stage('n1')]), ['administrative']),
            administrativeEmpty: yield* create({}, ['administrative']),
          }
        }),
      ),
    )

    const issuesOf = (exit: Exit.Exit<unknown, unknown>) =>
      (errorOf<{ issues?: readonly { path: string; reason: string }[] }>(exit)?.issues ?? []).map(
        (issue) => issue.reason,
      )
    // the two routes the domain describes are stored as written
    expect(Exit.isSuccess(result.twoRoutes)).toBe(true)
    expect(Exit.isSuccess(result.nearestRole)).toBe(true)
    // a panel is an escalation middle step's shape; the ordinary route
    // refuses it by that name (§32.66)
    expect(issuesOf(result.quorumAll)).toContain('policy-quorum-all-normal')
    // and what is outside the grammar is still named and refused
    expect(issuesOf(result.unknownSelector)).toContain('policy-selector-kind')
    expect(issuesOf(result.unnamedStage)).toContain('policy-stage-id-required')
    // one list with a marker in it is read forever and written never again
    expect(issuesOf(result.oneListWithAMarker)).toEqual(['policy-version-legacy'])
    expect(Exit.isSuccess(result.administrativeChain)).toBe(true)
    expect(issuesOf(result.administrativeNoAppeal)).toEqual(['policy-escalation-required'])
    expect(issuesOf(result.administrativeEmpty)).toContain('policy-stages-required')
  })

  it('hands back what a save would disturb, and carries out the answer', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-compat')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const item = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: '退役复学',
              scoreGroupId: groupId,
              maxEntries: 1,
              config: studentConfig({ formConfig: { required: [] } }),
            },
            f.principal,
          )
          // a live entry whose payload has no certificate, written directly:
          // the entry api arrives later, the impact rule is now. The student
          // is already on the roster - creation imported the node
          const participant = one<{ id: string }>(
            yield* runSql(sql`
              select id from batch_participants
              where batch_id = ${batch.id} and user_id = ${f.student}`),
          ).id
          const entry = one<{ id: string }>(
            yield* runSql(sql`
              insert into entries (tenant_id, batch_id, item_id, participant_id, source, status)
              values (${f.tenant}, ${batch.id}, ${item.id}, ${participant}, 'self', 'draft')
              returning id`),
          ).id
          const revision = one<{ id: string }>(
            yield* runSql(sql`
              insert into entry_revisions (tenant_id, entry_id, item_id, item_revision_id, revision_no, payload, actor_id, subject_id, source)
              values (${f.tenant}, ${entry}, ${item.id}, ${item.currentRevision!.id}, 1,
                      '{"note":"no certificate here"}', ${f.student}, ${f.student}, 'self')
              returning id`),
          ).id
          yield* runSql(
            sql`update entries
                set current_revision_id = ${revision}, last_submitted_revision_id = ${revision},
                    status = 'in_review'
                where id = ${entry}`,
          )

          const tighter = studentConfig({ formConfig: { required: ['certificate'] } })
          // first pass, no answer: the save comes back with what it would do
          const asked = yield* Effect.exit(
            assessment.updateItem(f.tenant, item.id, { config: tighter }, f.principal),
          )
          const report = errorOf<{
            impactToken: string
            form: { inReview: { total: number; incompatible: number } }
          }>(asked)!
          // nothing was half done while the question was being asked
          const untouched = one<{ status: string; revision_no: number }>(
            yield* runSql(sql`
              select e.status, r.revision_no from entries e
              join assessment_items i on i.id = e.item_id
              join assessment_item_revisions r on r.id = i.current_revision_id
              where e.id = ${entry}`),
          )
          // an answer drawn from a state that has moved is not carried out
          const stale = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              item.id,
              {
                config: tighter,
                effects: {
                  impactToken: 'counted-something-else',
                  form: { inReview: 'return', approved: 'keep' },
                },
              },
              f.principal,
            ),
          )
          const saved = yield* assessment.updateItem(
            f.tenant,
            item.id,
            {
              config: tighter,
              reason: '新增证书编号',
              effects: {
                impactToken: report.impactToken,
                form: { inReview: 'return', approved: 'keep' },
              },
            },
            f.principal,
          )
          const after = one<{ status: string }>(
            yield* runSql(sql`select status from entries where id = ${entry}`),
          )
          const logged = one<{ kind: string; cause_revision_id: string }>(
            yield* runSql(sql`
              select kind, cause_revision_id from entry_events where entry_id = ${entry}`),
          )
          return { asked, report, untouched, stale, saved, after, logged }
        }),
      ),
    )

    expect(tagOf(result.asked)).toBe('ASSESSMENT_ITEM_CHANGE_DECISION_REQUIRED')
    expect(result.report.form.inReview).toEqual({ total: 1, incompatible: 1 })
    expect(result.untouched).toEqual({ status: 'in_review', revision_no: 1 })
    expect(tagOf(result.stale)).toBe('ASSESSMENT_ITEM_CHANGE_DECISION_REQUIRED')
    // the answered save goes through, and the claim is asked for more rather
    // than rejected by anybody
    expect(result.saved.currentRevision?.revisionNo).toBe(2)
    expect(result.after.status).toBe('needs_revision')
    expect(result.logged.kind).toBe('revision-required')
    expect(result.logged.cause_revision_id).toBe(result.saved.currentRevision!.id)
  })

  // A recorded fact is nobody's to revise, so "send back what the new form
  // cannot read" never reaches one: it stays approved and keeps counting,
  // the same answer the one-claim return gives it.
  it('never sends a recorded fact back when a save returns what the form cannot read', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-compat-record')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          // recorded facts are appealed along an escalation step
          const { reviewPolicy } = recordedConfig()
          const item = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: '违纪扣分',
              scoreGroupId: groupId,
              maxEntries: 1,
              config: studentConfig({
                entryChannels: ['participant', 'administrative'],
                formConfig: { required: [] },
                reviewPolicy,
              }),
            },
            f.principal,
          )
          const participantOf = (userId: string) =>
            Effect.map(
              runSql(sql`
                select id from batch_participants
                where batch_id = ${batch.id} and user_id = ${userId}`),
              (rows) => one<{ id: string }>(rows).id,
            )
          // two approved claims whose material has no certificate, one filed
          // by its participant and one recorded by the office
          const approved = (userId: string, source: 'self' | 'record') =>
            Effect.gen(function* () {
              const participant = yield* participantOf(userId)
              const entry = one<{ id: string }>(
                yield* runSql(sql`
                  insert into entries (tenant_id, batch_id, item_id, participant_id, source, status)
                  values (${f.tenant}, ${batch.id}, ${item.id}, ${participant}, ${source}, 'draft')
                  returning id`),
              ).id
              const revision = one<{ id: string }>(
                yield* runSql(sql`
                  insert into entry_revisions (tenant_id, entry_id, item_id, item_revision_id, revision_no, payload, actor_id, subject_id, source)
                  values (${f.tenant}, ${entry}, ${item.id}, ${item.currentRevision!.id}, 1,
                          '{"note":"no certificate here"}',
                          ${source === 'self' ? userId : f.admin}, ${userId}, ${source})
                  returning id`),
              ).id
              const recognition = one<{ id: string }>(
                yield* runSql(sql`
                  insert into entry_recognitions (tenant_id, batch_id, entry_id, entry_revision_id, item_id, item_revision_id, values, source, created_by)
                  values (${f.tenant}, ${batch.id}, ${entry}, ${revision}, ${item.id},
                          ${item.currentRevision!.id}, '{}',
                          ${source === 'self' ? 'system' : 'record'}, ${f.admin})
                  returning id`),
              ).id
              yield* runSql(sql`
                update entries
                set current_revision_id = ${revision}, last_submitted_revision_id = ${revision},
                    current_recognition_id = ${recognition},
                    status = 'approved'
                where id = ${entry}`)
              return entry
            })
          // the office records about somebody else, never about itself
          const filed = yield* approved(f.admin, 'self')
          const recorded = yield* approved(f.student, 'record')

          const tighter = studentConfig({
            entryChannels: ['participant', 'administrative'],
            formConfig: { required: ['certificate'] },
            reviewPolicy,
          })
          const asked = yield* Effect.exit(
            assessment.updateItem(f.tenant, item.id, { config: tighter }, f.principal),
          )
          const report = errorOf<{
            impactToken: string
            form: { approved: { total: number; incompatible: number } }
          }>(asked)!
          yield* assessment.updateItem(
            f.tenant,
            item.id,
            {
              config: tighter,
              reason: '新增证书编号',
              effects: {
                impactToken: report.impactToken,
                form: { inReview: 'keep', approved: 'return' },
              },
            },
            f.principal,
          )
          const statusOf = (entryId: string) =>
            Effect.map(
              runSql(sql`select status from entries where id = ${entryId}`),
              (rows) => one<{ status: string }>(rows).status,
            )
          const eventsOf = (entryId: string) =>
            Effect.map(
              runSql(sql`select kind from entry_events where entry_id = ${entryId}`),
              (rows) => (rows as { rows: { kind: string }[] }).rows.map((row) => row.kind),
            )
          return {
            report: report.form.approved,
            filed: yield* statusOf(filed),
            filedEvents: yield* eventsOf(filed),
            recorded: yield* statusOf(recorded),
            recordedEvents: yield* eventsOf(recorded),
          }
        }),
      ),
    )
    // counted among what stands, never among what the answer would send back
    expect(result.report).toEqual({ total: 2, incompatible: 1 })
    expect(result.filed).toBe('needs_revision')
    expect(result.filedEvents).toEqual(['revision-required'])
    expect(result.recorded).toBe('approved')
    expect(result.recordedEvents).toEqual([])
  })

  it('saves without asking when the change disturbs nothing', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-quiet')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const item = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: '退役复学',
              scoreGroupId: groupId,
              maxEntries: 1,
              config: studentConfig({ formConfig: { required: ['certificate'] } }),
            },
            f.principal,
          )
          // a live entry that the looser form reads perfectly well
          const participant = one<{ id: string }>(
            yield* runSql(sql`
              select id from batch_participants
              where batch_id = ${batch.id} and user_id = ${f.student}`),
          ).id
          const entry = one<{ id: string }>(
            yield* runSql(sql`
              insert into entries (tenant_id, batch_id, item_id, participant_id, source, status)
              values (${f.tenant}, ${batch.id}, ${item.id}, ${participant}, 'self', 'draft')
              returning id`),
          ).id
          const revision = one<{ id: string }>(
            yield* runSql(sql`
              insert into entry_revisions (tenant_id, entry_id, item_id, item_revision_id, revision_no, payload, actor_id, subject_id, source)
              values (${f.tenant}, ${entry}, ${item.id}, ${item.currentRevision!.id}, 1,
                      '{"certificate":"yes"}', ${f.student}, ${f.student}, 'self')
              returning id`),
          ).id
          // approved the way the service approves: a determination first,
          // then one statement that carries both the pointer and the status
          const recognition = one<{ id: string }>(
            yield* runSql(sql`
              insert into entry_recognitions
                (tenant_id, batch_id, entry_id, entry_revision_id, item_id, item_revision_id, values, source)
              values (${f.tenant}, ${batch.id}, ${entry}, ${revision}, ${item.id},
                      ${item.currentRevision!.id}, '{}'::jsonb, 'system')
              returning id`),
          ).id
          yield* runSql(
            sql`update entries
                set current_revision_id = ${revision},
                    last_submitted_revision_id = ${revision},
                    current_recognition_id = ${recognition},
                    status = 'approved'
                where id = ${entry}`,
          )
          const loosened = yield* assessment.updateItem(
            f.tenant,
            item.id,
            { config: studentConfig({ formConfig: { required: [] } }) },
            f.principal,
          )
          // and an edit composed against a version somebody else replaced
          const conflicting = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              item.id,
              {
                config: studentConfig({ formConfig: { required: ['note'] } }),
                expectedRevisionId: item.currentRevision!.id,
              },
              f.principal,
            ),
          )
          const still = one<{ status: string }>(
            yield* runSql(sql`select status from entries where id = ${entry}`),
          )
          return { loosened, conflicting, still }
        }),
      ),
    )

    expect(result.loosened.currentRevision?.revisionNo).toBe(2)
    expect(result.still.status).toBe('approved')
    expect(
      errorOf<{ issues: readonly { reason: string }[] }>(result.conflicting)!.issues.map(
        (issue) => issue.reason,
      ),
    ).toContain('item-revision-conflict')
  })

  it('moves the config revision and appends an event only once the batch is active', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-events')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: 'draft-time question',
              scoreGroupId: groupId,
              maxEntries: null,
              config: studentConfig(),
            },
            f.principal,
          )
          const draft = yield* assessment.getBatch(f.tenant, batch.id, f.principal)
          // start the round: config changes now leave an audit trail
          const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
          yield* assessment.schedulePhase(
            f.tenant,
            batch.id,
            plan[0]!.id,
            Date.now() + 3_600_000,
            f.principal,
          )
          yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: 'active-time question',
              scoreGroupId: groupId,
              maxEntries: null,
              config: studentConfig(),
            },
            f.principal,
          )
          const active = yield* assessment.getBatch(f.tenant, batch.id, f.principal)
          return {
            draftRevision: draft.configRevision,
            activeRevision: active.configRevision,
            batchId: batch.id,
            tenant: f.tenant,
          }
        }),
      ),
    )

    expect(result.draftRevision).toBe(0)
    expect(result.activeRevision).toBeGreaterThan(result.draftRevision)
    const events = await db.query<{ diff: Record<string, unknown> }>(
      `select diff from batch_config_revisions where tenant_id = $1 and batch_id = $2`,
      [result.tenant, result.batchId],
    )
    expect(
      events.rows.some((row) => JSON.stringify(row.diff).includes('active-time question')),
    ).toBe(true)
    expect(
      events.rows.some((row) => JSON.stringify(row.diff).includes('draft-time question')),
    ).toBe(false)
  })

  it('replaces the score tree flat, and refuses what would strand or contradict', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-groups')
          const assessment = yield* Assessment
          const { batch, groupId, groupsVersion } = yield* draftBatch(f, 'Round')
          yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: 'holds its group',
              scoreGroupId: groupId,
              maxEntries: null,
              config: studentConfig(),
            },
            f.principal,
          )
          const renamed = yield* assessment.replaceScoreGroups(
            f.tenant,
            batch.id,
            {
              groups: [
                { id: groupId, name: '文体活动', parentGroupId: null, cap: '10.00', floor: '0.00' },
                // a section joins the paper rather than standing beside it:
                // a round has one outermost group
                { name: '品德', parentGroupId: groupId, cap: null, floor: '0.00' },
              ],
              expectedVersion: groupsVersion,
            },
            f.principal,
          )
          // a save composed against the tree as it was before the rename:
          // refused whatever else it says
          const stale = yield* Effect.exit(
            assessment.replaceScoreGroups(
              f.tenant,
              batch.id,
              {
                groups: [
                  { id: groupId, name: '文体活动', parentGroupId: null, cap: null, floor: null },
                ],
                expectedVersion: groupsVersion,
              },
              f.principal,
            ),
          )
          const orphaning = yield* Effect.exit(
            assessment.replaceScoreGroups(
              f.tenant,
              batch.id,
              {
                groups: [{ name: 'only the new one', parentGroupId: null, cap: null, floor: null }],
                expectedVersion: renamed.version,
              },
              f.principal,
            ),
          )
          const contradiction = yield* Effect.exit(
            assessment.replaceScoreGroups(
              f.tenant,
              batch.id,
              {
                groups: [
                  {
                    id: groupId,
                    name: '文体活动',
                    parentGroupId: null,
                    cap: '5.00',
                    floor: '10.00',
                  },
                ],
                expectedVersion: renamed.version,
              },
              f.principal,
            ),
          )
          const stray = yield* Effect.exit(
            assessment.replaceScoreGroups(
              f.tenant,
              batch.id,
              {
                groups: [
                  { id: randomUUID(), name: 'ghost', parentGroupId: null, cap: null, floor: null },
                ],
                expectedVersion: renamed.version,
              },
              f.principal,
            ),
          )
          return { renamed, stale, orphaning, contradiction, stray, groupId }
        }),
      ),
    )

    expect(result.renamed.groups.map((group) => group.name)).toEqual(['文体活动', '品德'])
    // the count is the questions the group asks, and this one is still being
    // composed; that it is nonetheless held is what the refusal below says
    expect(result.renamed.groups[0]!.itemCount).toBe(0)
    const refusalsOf = (exit: Exit.Exit<unknown, unknown>) =>
      (
        errorOf<{ refusals?: readonly { reason: string; groupId: string | null }[] }>(exit)
          ?.refusals ?? []
      ).map((refusal) => refusal.reason)
    expect(tagOf(result.stale)).toBe('ASSESSMENT_SCORE_GROUP_VERSION_CONFLICT')
    expect(errorOf<{ currentVersion?: number }>(result.stale)?.currentVersion).toBe(
      result.renamed.version,
    )
    expect(refusalsOf(result.orphaning)).toContain('group-has-items')
    expect(refusalsOf(result.contradiction)).toContain('floor-above-cap')
    expect(refusalsOf(result.stray)).toContain('group-not-found')
  })

  it('demands a reason for scoring-semantic changes on a running round, and only those', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-reason')
          const assessment = yield* Assessment
          const { batch, groupId, groupsVersion } = yield* draftBatch(f, 'Round')
          // the round runs before anything is composed: a draft round asks
          // nobody for a reason, so an exemption tested under one would be
          // carried by the round's status instead of the question's
          const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
          yield* assessment.schedulePhase(
            f.tenant,
            batch.id,
            plan[0]!.id,
            Date.now() + 3_600_000,
            f.principal,
          )
          const running = yield* assessment.getBatch(f.tenant, batch.id, f.principal)
          const item = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: 'worth three',
              scoreGroupId: groupId,
              maxEntries: null,
              config: studentConfig(),
            },
            f.principal,
          )
          // the rule is about a question the round has already asked: one
          // still being composed has promised nobody anything (§32.60).
          // Worth three becomes worth four with nothing said.
          const composing = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              item.id,
              {
                config: studentConfig({
                  scoringConfig: {
                    calculator: { ref: 'fixed@1', config: { value: '4.00' } },
                    aggregator: { ref: 'sum@1', config: {} },
                  },
                }),
              },
              f.principal,
            ),
          )
          yield* assessment.setItemStatus(f.tenant, item.id, { status: 'active' }, f.principal)
          // worth four becomes worth five, silently: refused
          const silent = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              item.id,
              {
                config: studentConfig({
                  scoringConfig: {
                    calculator: { ref: 'fixed@1', config: { value: '5.00' } },
                    aggregator: { ref: 'sum@1', config: {} },
                  },
                }),
              },
              f.principal,
            ),
          )
          // the same change with a sentence attached: accepted
          const spoken = yield* assessment.updateItem(
            f.tenant,
            item.id,
            {
              config: studentConfig({
                scoringConfig: {
                  calculator: { ref: 'fixed@1', config: { value: '5.00' } },
                  aggregator: { ref: 'sum@1', config: {} },
                },
              }),
              reason: 'college adjusted the standard',
            },
            f.principal,
          )
          // a title is decoration; no reason needed even on a running round
          const renamed = yield* assessment.updateItem(
            f.tenant,
            item.id,
            { title: 'worth five' },
            f.principal,
          )
          // a cap moving on a running round without a reason: refused
          const capSilent = yield* Effect.exit(
            assessment.replaceScoreGroups(
              f.tenant,
              batch.id,
              {
                groups: [
                  { id: groupId, name: '文体', parentGroupId: null, cap: '6.00', floor: null },
                ],
                expectedVersion: groupsVersion,
              },
              f.principal,
            ),
          )
          const capSpoken = yield* assessment.replaceScoreGroups(
            f.tenant,
            batch.id,
            {
              groups: [
                { id: groupId, name: '文体', parentGroupId: null, cap: '6.00', floor: null },
              ],
              expectedVersion: groupsVersion,
              reason: 'ceiling lowered by the college',
            },
            f.principal,
          )
          return { running, composing, silent, spoken, renamed, capSilent, capSpoken }
        }),
      ),
    )

    const issuesOf = (exit: Exit.Exit<unknown, unknown>) =>
      (errorOf<{ issues?: readonly { reason: string }[] }>(exit)?.issues ?? []).map(
        (issue) => issue.reason,
      )
    // the exemption belongs to the question, so the round has to have been
    // running when the composing edit went through
    expect(result.running.status).toBe('active')
    // composing an unpublished question needs no explanation
    expect(result.composing._tag).toBe('Success')
    expect(issuesOf(result.silent)).toContain('reason-required')
    // the composing edit appended its own revision, so the spoken one is third
    expect(result.spoken.currentRevision?.revisionNo).toBe(3)
    expect(result.renamed.title).toBe('worth five')
    const refusalsOf = (exit: Exit.Exit<unknown, unknown>) =>
      (errorOf<{ refusals?: readonly { reason: string }[] }>(exit)?.refusals ?? []).map(
        (refusal) => refusal.reason,
      )
    expect(refusalsOf(result.capSilent)).toContain('reason-required')
    expect(result.capSpoken.groups[0]!.cap).toBe('6.0000')
  })

  it('freezes who may file once anything has been filed', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-source')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const item = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: 'student question',
              scoreGroupId: groupId,
              maxEntries: null,
              config: studentConfig(),
            },
            f.principal,
          )
          // with no entries, the source may still change
          const beforeEntries = yield* assessment.updateItem(
            f.tenant,
            item.id,
            { config: recordedConfig() },
            f.principal,
          )
          yield* assessment.updateItem(f.tenant, item.id, { config: studentConfig() }, f.principal)
          // one draft entry exists now - even a draft freezes the source,
          // because the policy layer reads it to decide who may act
          const participant = one<{ id: string }>(
            yield* runSql(sql`
              select id from batch_participants
              where batch_id = ${batch.id} and user_id = ${f.student}`),
          ).id
          yield* runSql(sql`
            insert into entries (tenant_id, batch_id, item_id, participant_id, source, status)
            values (${f.tenant}, ${batch.id}, ${item.id}, ${participant}, 'self', 'draft')`)
          const frozen = yield* Effect.exit(
            assessment.updateItem(f.tenant, item.id, { config: recordedConfig() }, f.principal),
          )
          return { beforeEntries, frozen }
        }),
      ),
    )

    expect(result.beforeEntries.currentRevision?.entryChannels).toEqual(['administrative'])
    const issues = errorOf<{ issues?: readonly { reason: string }[] }>(result.frozen)
    expect((issues?.issues ?? []).map((issue) => issue.reason)).toContain('entry-channels-frozen')
  })

  it('writes nothing down for a change that changed nothing', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-noop')
          const assessment = yield* Assessment
          const { batch, groupId, groupsVersion } = yield* draftBatch(f, 'Round')
          // one config value, used for both saves: the helper mints fresh
          // role ids per call, and "identical" must actually mean identical
          const config = studentConfig()
          const item = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: 'stable question',
              scoreGroupId: groupId,
              maxEntries: null,
              config,
            },
            f.principal,
          )
          const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
          yield* assessment.schedulePhase(
            f.tenant,
            batch.id,
            plan[0]!.id,
            Date.now() + 3_600_000,
            f.principal,
          )
          const activated = yield* assessment.getBatch(f.tenant, batch.id, f.principal)
          // the same configuration again, and the same groups again
          const resaved = yield* assessment.updateItem(f.tenant, item.id, { config }, f.principal)
          yield* assessment.replaceScoreGroups(
            f.tenant,
            batch.id,
            {
              groups: [
                { id: groupId, name: '文体', parentGroupId: null, cap: '10.00', floor: null },
              ],
              expectedVersion: groupsVersion,
            },
            f.principal,
          )
          const after = yield* assessment.getBatch(f.tenant, batch.id, f.principal)
          return { activated, resaved, after }
        }),
      ),
    )

    // no new revision, no counter movement, no event: nothing happened, and
    // the record says so by staying quiet
    expect(result.resaved.currentRevision?.revisionNo).toBe(1)
    expect(result.after.configRevision).toBe(result.activated.configRevision)
  })

  it('refuses to shrink the material window over what could not live inside it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-range')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const item = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: 'dated evidence',
              scoreGroupId: groupId,
              maxEntries: null,
              config: studentConfig({ formConfig: { validFrom: '2026-08-01' } }),
            },
            f.principal,
          )
          // live means published: a draft question is outside every window check
          yield* assessment.setItemStatus(f.tenant, item.id, { status: 'active' }, f.principal)
          // a live entry that the current form still reads
          const participant = one<{ id: string }>(
            yield* runSql(sql`
              select id from batch_participants
              where batch_id = ${batch.id} and user_id = ${f.student}`),
          ).id
          const entry = one<{ id: string }>(
            yield* runSql(sql`
              insert into entries (tenant_id, batch_id, item_id, participant_id, source, status)
              values (${f.tenant}, ${batch.id}, ${item.id}, ${participant}, 'self', 'draft')
              returning id`),
          ).id
          const revision = one<{ id: string }>(
            yield* runSql(sql`
              insert into entry_revisions (tenant_id, entry_id, item_id, item_revision_id, revision_no, payload, actor_id, subject_id, source)
              values (${f.tenant}, ${entry}, ${item.id}, ${item.currentRevision!.id}, 1,
                      '{}', ${f.student}, ${f.student}, 'self')
              returning id`),
          ).id
          // approved the way the service approves: a determination first,
          // then one statement that carries both the pointer and the status
          const recognition = one<{ id: string }>(
            yield* runSql(sql`
              insert into entry_recognitions
                (tenant_id, batch_id, entry_id, entry_revision_id, item_id, item_revision_id, values, source)
              values (${f.tenant}, ${batch.id}, ${entry}, ${revision}, ${item.id},
                      ${item.currentRevision!.id}, '{}'::jsonb, 'system')
              returning id`),
          ).id
          yield* runSql(
            sql`update entries
                set current_revision_id = ${revision},
                    last_submitted_revision_id = ${revision},
                    current_recognition_id = ${recognition},
                    status = 'approved'
                where id = ${entry}`,
          )

          // the item's own window dies before any payload does: a form that
          // needs days from august cannot live in a round that ends in july
          const emptied = yield* Effect.exit(
            assessment.updateBatch(
              f.tenant,
              batch.id,
              { materialRange: { start: '2026-03-01', end: '2026-07-01' } },
              f.principal,
            ),
          )
          // a shrink both the form and the payloads survive goes through
          const survivable = yield* assessment.updateBatch(
            f.tenant,
            batch.id,
            { materialRange: { start: '2026-03-02', end: '2026-09-01' } },
            f.principal,
          )
          // an item whose driver this assembly does not carry proves nothing
          // about any window, so the change is refused rather than waved past
          const ghostGroup = groupId
          const ghostItem = one<{ id: string }>(
            yield* runSql(sql`
              insert into assessment_items
                (tenant_id, batch_id, item_type, title, score_group_id, status)
              values (${f.tenant}, ${batch.id}, 'ghost', 'orphaned question', ${ghostGroup}, 'active')
              returning id`),
          ).id
          yield* runSql(sql`
            insert into assessment_item_revisions
              (tenant_id, item_id, revision_no, entry_channels, form_config, scoring_config, review_policy, display_config, created_by)
            values (${f.tenant}, ${ghostItem}, 1, '["participant"]', '{}', '{}', '{}', '{}', ${f.principal.userId})`)
          yield* runSql(sql`
            update assessment_items set current_revision_id =
              (select id from assessment_item_revisions where item_id = ${ghostItem})
            where id = ${ghostItem}`)
          const unprovable = yield* Effect.exit(
            assessment.updateBatch(
              f.tenant,
              batch.id,
              { materialRange: { start: '2026-03-03', end: '2026-09-01' } },
              f.principal,
            ),
          )
          return { item: item.id, ghostItem, emptied, survivable, unprovable }
        }),
      ),
    )

    expect(tagOf(result.emptied)).toBe('ASSESSMENT_MATERIAL_RANGE_INVALID')
    const emptiedError = errorOf<{ items: readonly { itemId: string; reason: string }[] }>(
      result.emptied,
    )!
    expect(emptiedError.items).toContainEqual({
      itemId: result.item,
      reason: 'date-window-empty',
    })
    expect(result.survivable.materialRange.start).toBe('2026-03-02')
    const unprovableError = errorOf<{ items: readonly { itemId: string; reason: string }[] }>(
      result.unprovable,
    )!
    expect(unprovableError.items).toContainEqual({
      itemId: result.ghostItem,
      reason: 'item-type-not-installed',
    })
  })

  it('keeps configuration management inside the batch boundary', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-authz')
          const stranger = yield* seed('item-authz-stranger')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const foreign = yield* Effect.exit(
            assessment.createItem(
              stranger.tenant,
              batch.id,
              {
                itemType: 'evidence',
                title: 'across the fence',
                scoreGroupId: groupId,
                maxEntries: null,
                config: studentConfig(),
              },
              stranger.principal,
            ),
          )
          const item = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: 'voidable',
              scoreGroupId: groupId,
              maxEntries: null,
              config: studentConfig(),
            },
            f.principal,
          )
          yield* runSql(sql`
            update assessment_items
            set status = 'voided', voided_at = now(), voided_by = ${f.principal.userId},
                void_reason = 'configured against the wrong rule'
            where id = ${item.id}`)
          const editVoided = yield* Effect.exit(
            assessment.updateItem(f.tenant, item.id, { title: 'renamed anyway' }, f.principal),
          )
          return { foreign, editVoided }
        }),
      ),
    )

    // another tenant's batch answers not-found, not forbidden: its existence
    // is nobody else's business
    expect(tagOf(result.foreign)).toBe('ASSESSMENT_BATCH_NOT_FOUND')
    const issues = errorOf<{ issues?: readonly { reason: string }[] }>(result.editVoided)
    expect((issues?.issues ?? []).map((issue) => issue.reason)).toContain('item-voided')
  })
})

// What a calculator needs, answered before anything is saved (§9.8).
//
// A preview is a real compile against the batch under its lock, which is
// what makes it worth asking: the same refusal a save would give, at the
// moment somebody can still do something about it. What it must never do is
// let the caller decide what history this question has - the previous
// runtime identity comes from the item's own frozen plan, and an item the
// caller names that is not in this batch is simply not one.
describe.runIf(postgresAvailable)('previewing a calculator contract', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-scoring-preview')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('answers the contract and the form fields a binding could read', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('preview-contract')
          const assessment = yield* Assessment
          const { batch } = yield* draftBatch(f, 'Round')
          const constant = yield* assessment.previewScoring(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              formConfig: { required: ['certificate'] },
              calculator: { ref: 'fixed@1', config: { value: '3.00' } },
            },
            f.principal,
          )
          const typed = yield* assessment.previewScoring(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              formConfig: { required: ['certificate'] },
              calculator: { ref: 'two-fact-test@1', config: {} },
            },
            f.principal,
          )
          return { constant, typed }
        }),
      ),
    )

    // an amount nobody has to be asked for: a contract with no parameters
    expect(result.constant.calculator.ref).toBe('fixed@1')
    expect(Object.keys((result.constant.inputSchema as { properties: object }).properties)).toEqual(
      [],
    )
    // and one that does ask, named parameter by parameter
    expect(
      Object.keys((result.typed.inputSchema as { properties: object }).properties).sort(),
    ).toEqual(['level', 'ordinal'])
    expect(result.typed.calculator.contractHash).toBe('test:two-fact')
    // what the FORM offers a binding, from this driver reading this config
    expect(result.typed.bindableFields.map((field) => field.fieldId)).toContain('claimed-level')
  })

  it('compiles the value its own codec produced, never the one submitted', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('preview-codec')
          const assessment = yield* Assessment
          const { batch } = yield* draftBatch(f, 'Round')
          return yield* assessment.previewScoring(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              formConfig: {},
              // a key this calculator's schema does not admit, riding along
              calculator: { ref: 'shaped-test@1', config: { program: 'p', junk: 'x' } },
            },
            f.principal,
          )
        }),
      ),
    )

    // the calculator saw exactly what its schema admits: a decoder is
    // allowed to transform, so whatever it produced is what must run
    expect(result.calculator.contractHash).toBe(shapeOf({ program: 'p' }))
  })

  it('takes the previous binding from the question, not from whoever asked', async () => {
    const withdrawn = { program: 'prog-preview', onlyAsContinuation: true }
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('preview-continuation')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const other = yield* draftBatch(f, 'Other round')
          // bound while the program was still offered
          const item = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: '续绑',
              scoreGroupId: groupId,
              maxEntries: 1,
              config: studentConfig({
                scoringConfig: {
                  version: 2,
                  calculator: { ref: 'stored-test@1', config: { program: 'prog-preview' } },
                  aggregator: { ref: 'sum@1', config: {} },
                  recognitions: {},
                  bindings: {},
                },
              }),
            },
            f.principal,
          )
          // the SAME program, bound in another round: only "not this
          // question" can stop it being read as this question's history
          const elsewhere = yield* assessment.createItem(
            f.tenant,
            other.batch.id,
            {
              itemType: 'evidence',
              title: '别处',
              scoreGroupId: other.groupId,
              maxEntries: 1,
              config: studentConfig({
                scoringConfig: {
                  version: 2,
                  calculator: { ref: 'stored-test@1', config: { program: 'prog-preview' } },
                  aggregator: { ref: 'sum@1', config: {} },
                  recognitions: {},
                  bindings: {},
                },
              }),
            },
            f.principal,
          )
          const preview = (itemId?: string) =>
            Effect.exit(
              assessment.previewScoring(
                f.tenant,
                batch.id,
                {
                  itemType: 'evidence',
                  formConfig: {},
                  calculator: { ref: 'stored-test@1', config: withdrawn },
                  ...(itemId === undefined ? {} : { itemId }),
                },
                f.principal,
              ),
            )
          return {
            continued: yield* preview(item.id),
            fresh: yield* preview(),
            foreign: yield* preview(elsewhere.id),
          }
        }),
      ),
    )

    // the question's own frozen identity carries it forward
    expect(Exit.isSuccess(result.continued)).toBe(true)
    // and without one, the same configuration is a new binding, refused by
    // the calculator's own present-day answer - the code it named, not a
    // generic unavailability
    const reasons = (exit: Exit.Exit<unknown, unknown>) =>
      (errorOf<{ issues?: readonly { reason: string }[] }>(exit)?.issues ?? []).map(
        (issue) => issue.reason,
      )
    expect(reasons(result.fresh)).toEqual(['test-program-not-bindable'])
    // a question of another round is not this question's history, and
    // naming one tells the caller nothing about whether it exists
    expect(reasons(result.foreign)).toEqual(['test-program-not-bindable'])
  })

  it('refuses arithmetic nobody installed rather than failing outright', async () => {
    const result = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('preview-unknown')
        const assessment = yield* Assessment
        const { batch } = yield* draftBatch(f, 'Round')
        return yield* assessment.previewScoring(
          f.tenant,
          batch.id,
          {
            itemType: 'evidence',
            formConfig: {},
            calculator: { ref: 'ghost@1', config: {} },
          },
          f.principal,
        )
      }),
    )

    // an answer, not a defect: the screen offers whatever the manifest
    // offers, and a stale one must not take the request down
    expect(tagOf(result)).toBe('ASSESSMENT_ITEM_CONFIG_INVALID')
    expect(
      (errorOf<{ issues?: readonly { reason: string }[] }>(result)?.issues ?? []).map(
        (issue) => issue.reason,
      ),
    ).toEqual(['calculator-not-installed'])
  })

  it('still names the parameters when its driver cannot read the form', async () => {
    // A question is composed by naming the arithmetic first: its parameters
    // are what the form is then built out of. So a form the driver cannot
    // read yet is reported, not refused - refusing it made the screen ask
    // for the parameters it needs in order to produce a legal form, and be
    // told to produce a legal form first.
    const preview = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('preview-form')
          const assessment = yield* Assessment
          const { batch } = yield* draftBatch(f, 'Round')
          return yield* assessment.previewScoring(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              // `required` is a list of names; a number is not a form
              formConfig: { required: 7 },
              calculator: { ref: 'fixed@1', config: { value: '1.00' } },
            },
            f.principal,
          )
        }),
      ),
    )

    expect(preview.calculator.ref).toBe('fixed@1')
    expect(preview.form.valid).toBe(false)
    expect(preview.form.issues.map((issue) => issue.path)).toEqual(['formConfig'])
    // nothing to bind against a form nobody can read
    expect(preview.bindableFields).toEqual([])
  })

  it('answers nobody who could not manage the round', async () => {
    const result = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('preview-authz')
        const assessment = yield* Assessment
        const { batch } = yield* draftBatch(f, 'Round')
        return yield* assessment.previewScoring(
          f.tenant,
          batch.id,
          {
            itemType: 'evidence',
            formConfig: {},
            calculator: { ref: 'fixed@1', config: { value: '1.00' } },
          },
          // the student on the roster, who administers nothing
          { tenantId: f.tenant, userId: f.student, sessionId: 's' },
        )
      }),
    )

    expect(tagOf(result)).toBe('ACCESS_DENIED')
  })
})

// The reading a save would get, with nothing written: the editor asks it as
// a composition settles, so a value outside its parameter or a
// determination nothing takes is said while it is still being typed.
describe.runIf(postgresAvailable)('reading a composition before it is saved', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-item-check')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  const base = studentConfig()
  const composed = (over: Partial<Record<string, unknown>> = {}) => ({
    ...base,
    scoringConfig: {
      version: 2,
      calculator: { ref: 'two-fact-test@1', config: {} },
      aggregator: { ref: 'sum@1', config: {} },
      recognitions: [{ handle: 'lvl', label: '级别', refinement: null, defaultFromFieldId: null }],
      bindings: {
        level: { kind: 'recognition', handle: 'lvl' },
        ordinal: { kind: 'constant', value: 3 },
      },
      ...over,
    },
  })

  it('finds what a save would refuse, names a new determination by its handle, and writes nothing', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-check')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const ask = (config: unknown) =>
            assessment.checkItem(
              f.tenant,
              batch.id,
              { itemType: 'evidence', scoreGroupId: groupId, config: config as never },
              f.principal,
            )
          const sound = yield* ask(composed())
          const outside = yield* ask(
            composed({
              bindings: {
                level: { kind: 'recognition', handle: 'lvl' },
                ordinal: { kind: 'constant', value: 11 },
              },
            }),
          )
          const spare = yield* ask(
            composed({
              recognitions: [
                { handle: 'lvl', label: '级别', refinement: null, defaultFromFieldId: null },
                { handle: 'spare', label: '多余', refinement: null, defaultFromFieldId: null },
              ],
            }),
          )
          const written = yield* Effect.promise(() =>
            db.row<{ items: string }>(
              `select count(*)::text as items from assessment_items where batch_id = $1`,
              [batch.id],
            ),
          )
          return { sound, outside, spare, written }
        }),
      ),
    )

    expect(result.sound.issues).toEqual([])
    // the parameter takes 1 to 10: the fault is pinned on the binding that broke it
    expect(result.outside.issues).toEqual([
      { path: 'scoringConfig.bindings.ordinal', reason: 'constant-maximum' },
    ])
    // an id was never minted for it, so the handle is how the editor finds the row
    expect(
      result.spare.issues.map((issue) => ({ reason: issue.reason, handle: issue.handle })),
    ).toEqual([{ reason: 'recognition-unbound', handle: 'spare' }])
    expect(result.written.items).toBe('0')
  })

  it('answers nobody who could not manage the round', async () => {
    const result = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('item-check-authz')
        const assessment = yield* Assessment
        const { batch, groupId } = yield* draftBatch(f, 'Round')
        return yield* assessment.checkItem(
          f.tenant,
          batch.id,
          { itemType: 'evidence', scoreGroupId: groupId, config: composed() },
          { tenantId: f.tenant, userId: f.student, sessionId: 's' },
        )
      }),
    )

    expect(tagOf(result)).toBe('ACCESS_DENIED')
  })
})

// A declaration is the press itself; its payload is empty. It used to store
// whatever arrived with the press, as large as the request, and serve it to
// every reviewer of the claim.
describe('a declaration', () => {
  const decode = (payload: unknown) =>
    Effect.runSyncExit(
      declarationDriver.decodePayload({}, payload, {
        materialRange: { start: '2026-03-01', end: '2026-09-01' },
      }),
    )

  it('reads the press as the empty claim it is', () => {
    expect(Exit.isSuccess(decode({}))).toBe(true)
    expect(Exit.isSuccess(decode(undefined))).toBe(true)
  })

  it('refuses anything sent along with it', () => {
    expect(Exit.isFailure(decode({ junk: 'x'.repeat(1000) }))).toBe(true)
    expect(Exit.isFailure(decode(['not', 'a', 'claim']))).toBe(true)
  })
})
