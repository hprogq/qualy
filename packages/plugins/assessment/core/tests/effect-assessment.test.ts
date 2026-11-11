import { randomUUID } from 'node:crypto'
import { inspect } from 'node:util'
import { sql } from 'kysely'
import { Deferred, Effect, Exit, Fiber, Layer } from 'effect'
import { beforeAll, afterAll, describe, expect, it } from 'vitest'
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
import { transaction, type Orm } from '@qualy/plugin-database/server'
import { entities } from '../src/db/entities.ts'
import { permissions as assessmentPermissions } from '../src/permissions.ts'
import {
  Assessment,
  serviceLayer,
  type ActionDecision,
  type PhaseSpecInput,
} from '../src/server/index.ts'
import { participantEvents, type PhaseRow } from '../src/server/db.ts'
import { batchesAtNode } from '../src/server/node-usage.ts'
import { catalogLayers, storageForTest } from './support/catalogs.ts'
import { startBatch } from './support/lifecycle.ts'

// The service against a real database: batch lifecycle with the one-statement
// roster, plan edits landing as audited events, manual and forced advancement,
// idempotent ratification, and the gate over real scope rows. These are the
// acceptance items for the service layer.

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
  return serviceLayer.pipe(
    Layer.provideMerge(services),
    Layer.provide(catalogLayers),
    // one services value on purpose: the layer memo map shares it, so the
    // storage stack runs on the same database as everything else
    Layer.provide(storageForTest().pipe(Layer.provide(services))),
    // the boot-hook registry the service registers its backfill into
    Layer.provide(assembledLayer),
  )
}

const run = <A, E>(url: string, effect: Effect.Effect<A, E, Assessment | Rbac | Orm>) =>
  Effect.runPromiseExit(Effect.provide(effect, stack(url)))

const ok = <A, E>(exit: Exit.Exit<A, E>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${inspect(exit.cause, { depth: 10 })}`)
}

/** the cause's live entries; the object exposes `reasons`, its json `failures` */
const reasonsOf = (exit: Exit.Exit<unknown, unknown>): readonly { error?: unknown }[] =>
  Exit.isFailure(exit)
    ? ((exit.cause as { reasons?: readonly { error?: unknown }[] }).reasons ?? [])
    : []

const tagOf = (exit: Exit.Exit<unknown, unknown>): string | undefined =>
  reasonsOf(exit)
    .map((entry) => (entry.error as { _tag?: string } | undefined)?._tag)
    .find((tag) => tag !== undefined)

const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!

/** why a refused action was refused, for a suite that asserts on refusals */
const refusal = (decision: ActionDecision) => (decision.allowed ? null : decision)
const rowsOf = <T>(result: unknown) => (result as { rows: T[] }).rows

const HOUR = 3_600_000

/** a college with one grade of two classes, another grade, and the people */
const seed = (slug: string) =>
  Effect.gen(function* () {
    const tenant = one<{ id: string }>(
      yield* runSql(sql`insert into tenants (slug, name) values (${slug}, ${slug}) returning id`),
    ).id
    const type = (code: string) =>
      Effect.map(
        runSql(sql`
          insert into org_types (tenant_id, name)
          values (${tenant}, ${code}) returning id`),
        (result) => one<{ id: string }>(result).id,
      )
    const collegeType = yield* type('college')
    const gradeType = yield* type('grade')
    const classType = yield* type('class')
    const node = (
      typeId: string,
      parent: string | null,
      name: string,
      path: string,
      depth: number,
    ) =>
      Effect.map(
        runSql(sql`
          insert into org_nodes (tenant_id, org_type_id, parent_id, name, path, depth)
          values (${tenant}, ${typeId}, ${parent}, ${name}, ${path}, ${depth}) returning id`),
        (result) => one<{ id: string }>(result).id,
      )
    const root = yield* node(collegeType, null, 'College', 'r', 0)
    const gradeA = yield* node(gradeType, root, 'Grade A', 'r.a', 1)
    const gradeB = yield* node(gradeType, root, 'Grade B', 'r.b', 1)
    const class1 = yield* node(classType, gradeA, 'Class 1', 'r.a.c1', 2)
    const class2 = yield* node(classType, gradeA, 'Class 2', 'r.a.c2', 2)
    const class3 = yield* node(classType, gradeB, 'Class 3', 'r.b.c3', 2)

    const userType = (code: string) =>
      Effect.map(
        runSql(sql`
          insert into user_types (tenant_id, code, name, placement_mode)
          values (${tenant}, ${code}, ${code}, 'unrestricted') returning id`),
        (result) => one<{ id: string }>(result).id,
      )
    const studentType = yield* userType('student')
    const teacherType = yield* userType('teacher')
    const person = (name: string, typeId: string, nodeId: string, enabled = true) =>
      Effect.map(
        runSql(sql`
          insert into users (tenant_id, display_name, user_type_id, primary_org_node_id, enabled)
          values (${tenant}, ${name}, ${typeId}, ${nodeId}, ${enabled}) returning id`),
        (result) => one<{ id: string }>(result).id,
      )
    const s1 = yield* person('S1', studentType, class1)
    const s2 = yield* person('S2', studentType, class2)
    const s3 = yield* person('S3', studentType, class3)
    const t1 = yield* person('T1', teacherType, class1)
    yield* person('Gone', studentType, class1, false)

    const admin = yield* person('Admin', teacherType, root)
    const adminRole = one<{ id: string }>(
      yield* runSql(sql`
        insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
        values (${tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
        returning id`),
    ).id
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id)
      values (${tenant}, ${admin}, ${adminRole})`)

    const principal: Principal = { tenantId: tenant, userId: admin, sessionId: 's' }
    return {
      tenant,
      collegeType,
      gradeType,
      classType,
      root,
      gradeA,
      gradeB,
      class1,
      class2,
      class3,
      studentType,
      teacherType,
      s1,
      s2,
      s3,
      t1,
      admin,
      principal,
    }
  })

const phase = (over: Partial<PhaseSpecInput> & { phaseKey: string }): PhaseSpecInput => ({
  displayName: over.phaseKey,
  permissionProfile: [],
  ...over,
})

const toSpec = (row: PhaseRow): PhaseSpecInput => ({
  id: row.id,
  phaseKey: row.phaseKey,
  displayName: row.displayName,
  description: row.description,
  entryNote: row.entryNote,
  permissionProfile: row.permissionProfile,
})

describe.runIf(postgresAvailable).concurrent('the assessment service', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-service')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('runs a batch from template to activation and freezes the roster in one statement', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('life')
        const assessment = yield* Assessment

        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: '2026 spring',
            // two classes from different grades: the "classes 1 and 3 report,
            // class 2 does not" shape a single subtree cannot express
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1, f.class3], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        const template = yield* assessment.createTemplate(
          f.tenant,
          {
            name: 'default',
            phases: [
              phase({
                phaseKey: 'entry',
                permissionProfile: ['assessment.entry.create', 'assessment.entry.submit'],
              }),
              phase({ phaseKey: 'review', permissionProfile: ['assessment.review.process'] }),
              phase({ phaseKey: 'archive' }),
            ],
          },
          f.principal,
        )
        const applied = yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          { fromTemplateId: template.id },
          f.principal,
        )
        // committing the first phase is what starts the batch, and what
        // freezes the roster as of that transaction
        yield* startBatch(f.tenant, batch.id, f.principal)
        const activated = yield* assessment.getBatch(f.tenant, batch.id, f.principal)
        const roster = rowsOf<{
          user_id: string
          anchor_path: string
          anchor_lineage: readonly { nodeId: string; nodeTypeId: string }[]
        }>(
          yield* runSql(sql`
            select user_id, anchor_path, anchor_lineage from batch_participants
            where batch_id = ${batch.id} order by anchor_path`),
        )
        return { batch, applied, activated, roster, f }
      }),
    )
    const { batch, applied, activated, roster, f } = ok(exit)
    expect(batch.status).toBe('draft')
    expect(batch.materialRange).toEqual({ start: '2026-03-01', end: '2026-09-01' })
    // provenance lands with the copy
    expect(applied.phases.map((row) => row.sourceTemplateVersion)).toEqual([1, 1, 1])
    expect(activated.status).toBe('active')
    // enrolled students under any scope node only: the unselected class, the
    // teacher and the disabled account stay out
    expect(roster.map((row) => row.user_id).sort()).toEqual([f.s1, f.s3].sort())
    const s1Row = roster.find((row) => row.user_id === f.s1)!
    expect(s1Row.anchor_lineage).toEqual([
      { nodeId: f.class1, nodeTypeId: f.classType },
      { nodeId: f.gradeA, nodeTypeId: f.gradeType },
      { nodeId: f.root, nodeTypeId: f.collegeType },
    ])
  })

  it('refuses to start a batch with nobody in it', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('nobody')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Empty',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            // a selection that matches nobody: the round is created, and it
            // is empty
            import: { orgNodeIds: [f.root], userTypeIds: [] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          { specs: [phase({ phaseKey: 'archive' })] },
          f.principal,
        )
        // starting is committing the first phase to a time, and a round with
        // nobody in it has nothing to start
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        return yield* assessment.schedulePhase(
          f.tenant,
          batch.id,
          plan[0]!.id,
          Date.now() + HOUR,
          f.principal,
        )
      }),
    )
    expect(tagOf(exit)).toBe('ASSESSMENT_BATCH_NO_PARTICIPANTS')
  })

  it('commits times from the top down, withdraws them from the bottom up', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('edits')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Edits',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          {
            specs: [
              phase({ phaseKey: 'entry', permissionProfile: ['assessment.entry.submit'] }),
              phase({ phaseKey: 'review' }),
              phase({ phaseKey: 'archive' }),
            ],
          },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)

        // the second phase cannot take a time while the first has none
        const outOfOrder = yield* Effect.exit(
          assessment.schedulePhase(f.tenant, batch.id, plan[1]!.id, Date.now() + HOUR, f.principal),
        )
        // in order, it is accepted, and the audit says so
        yield* assessment.schedulePhase(
          f.tenant,
          batch.id,
          plan[0]!.id,
          Date.now() + HOUR,
          f.principal,
        )
        yield* assessment.schedulePhase(
          f.tenant,
          batch.id,
          plan[1]!.id,
          Date.now() + 3 * HOUR,
          f.principal,
        )
        const audited = rowsOf<{ kind: string }>(
          yield* runSql(sql`
            select kind from phase_events where phase_id = ${plan[0]!.id} and kind = 'scheduled'`),
        )

        // and a time comes back off the end, never out of the middle
        const middle = yield* Effect.exit(
          assessment.schedulePhase(f.tenant, batch.id, plan[0]!.id, null, f.principal),
        )
        yield* assessment.schedulePhase(f.tenant, batch.id, plan[1]!.id, null, f.principal)
        const after = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        return { outOfOrder, audited, middle, after }
      }),
    )
    const { outOfOrder, audited, middle, after } = ok(exit)
    const refusalsIn = (result: typeof outOfOrder) =>
      reasonsOf(result)
        .flatMap(
          (entry) =>
            (entry.error as { refusals?: readonly { reason: string }[] } | undefined)?.refusals ??
            [],
        )
        .map((entry) => entry.reason)
    expect(refusalsIn(outOfOrder)).toContain('schedule-out-of-order')
    expect(audited).toHaveLength(1)
    expect(refusalsIn(middle)).toContain('unschedule-not-from-tail')
    expect(after.map((row) => row.plannedEntryAt)).toEqual([after[0]!.plannedEntryAt, null, null])
    expect(after[0]!.plannedEntryAt).not.toBeNull()
  })

  it('grows a running plan past its last phase, even when that phase runs', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('append')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Append',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        // the trap case: one phase, activated, and that phase is in progress -
        // "current" and "last" are the same row
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          { specs: [phase({ phaseKey: 'entry', permissionProfile: ['assessment.entry.submit'] })] },
          f.principal,
        )
        let plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        // entering the first phase is how a batch starts: no separate act
        yield* assessment.advancePhase(f.tenant, batch.id, { to: plan[0]!.id }, f.principal)
        plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          {
            specs: [
              ...plan.map(toSpec),
              phase({
                phaseKey: 'review',
              }),
            ],
          },
          f.principal,
        )
        return yield* assessment.getPlan(f.tenant, batch.id, f.principal)
      }),
    )
    const grown = ok(exit)
    expect(grown.map((row) => row.phaseKey)).toEqual(['entry', 'review'])
    expect(grown[0]!.actualEntryAt).not.toBeNull()
    expect(grown[1]!.plannedEntryAt).toBeNull()
  })

  it('still asks for the forcing permission when the round has nobody left on it', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('force-empty')
        const assessment = yield* Assessment
        const round = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Emptied',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          round.id,
          { specs: [phase({ phaseKey: 'entry' }), phase({ phaseKey: 'review' })] },
          f.principal,
        )
        const timetable = yield* assessment.getPlan(f.tenant, round.id, f.principal)
        yield* assessment.advancePhase(f.tenant, round.id, { to: timetable[0]!.id }, f.principal)
        // the second boundary has promised a time, so entering it is forced
        yield* assessment.schedulePhase(
          f.tenant,
          round.id,
          timetable[1]!.id,
          Date.now() + 3 * HOUR,
          f.principal,
        )
        // everybody leaves the round. It is still an active round with a
        // timetable somebody can override.
        yield* runSql(sql`
          update batch_participants set status = 'excluded'
           where tenant_id = ${f.tenant} and batch_id = ${round.id}`)

        // somebody who may manage rounds over the whole tree but was never
        // given the authority to override a boundary
        const manager = one<{ id: string }>(
          yield* runSql(sql`
            insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
            values (${f.tenant}, 'Manager', ${f.teacherType}, ${f.root}) returning id`),
        ).id
        const office = one<{ id: string }>(
          yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
            values (${f.tenant}, 'rounds', 'Rounds', 'org', 'active', 'explicit', 'unrestricted')
            returning id`),
        ).id
        const manage = one<{ id: string }>(
          yield* runSql(sql`
            insert into permissions (code, plugin, name, target_kind)
            values ('assessment.batch.manage', 'assessment', 'manage', 'org-node')
            on conflict (code) do update set code = excluded.code returning id`),
        ).id
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          values (${f.tenant}, ${office}, ${manage})`)
        yield* runSql(sql`
          insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
          values (${f.tenant}, ${manager}, ${office}, ${f.root}, 'subtree')`)
        const asManager = { tenantId: f.tenant, userId: manager, sessionId: 's' }

        // they really can manage this round, which is what makes the next
        // answer about the forcing permission rather than about reach
        const manages = yield* Effect.exit(assessment.getPlan(f.tenant, round.id, asManager))
        const refused = yield* Effect.exit(
          assessment.advancePhase(
            f.tenant,
            round.id,
            { to: timetable[1]!.id, force: true, reason: 'nobody is left anyway' },
            asManager,
          ),
        )
        const after = yield* assessment.getPlan(f.tenant, round.id, f.principal)
        return {
          manages: manages._tag,
          refused: tagOf(refused),
          entered: after[1]!.actualEntryAt,
        }
      }),
    )
    const answer = ok(exit)
    // Asking once per unit somebody stands in asks nothing at all when
    // nobody does, and the round becomes forceable by anyone who can merely
    // manage it.
    expect(answer.manages).toBe('Success')
    expect(answer.refused).toBe('ACCESS_DENIED')
    // and the boundary is still where it was
    expect(answer.entered).toBeNull()
  })

  // Who runs a round is measured over where its people stood when they were
  // taken on; forcing a boundary was measured over where their units stand
  // today. One class moved to another grade mid-round, and the grade's own
  // administrators, who still ran the round, could no longer force it.
  it('lets the administrators who run a round force it after one of its units moves', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('force-moved')
        const assessment = yield* Assessment
        const round = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Moved',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.gradeA], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          round.id,
          { specs: [phase({ phaseKey: 'entry' }), phase({ phaseKey: 'review' })] },
          f.principal,
        )
        const timetable = yield* assessment.getPlan(f.tenant, round.id, f.principal)
        yield* assessment.advancePhase(f.tenant, round.id, { to: timetable[0]!.id }, f.principal)
        yield* assessment.schedulePhase(
          f.tenant,
          round.id,
          timetable[1]!.id,
          Date.now() + 3 * HOUR,
          f.principal,
        )

        // the grade's administrator, who may run and force its rounds
        const lead = one<{ id: string }>(
          yield* runSql(sql`
            insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
            values (${f.tenant}, 'Lead', ${f.teacherType}, ${f.gradeA}) returning id`),
        ).id
        const office = one<{ id: string }>(
          yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
            values (${f.tenant}, 'grade-lead', 'Grade lead', 'org', 'active', 'explicit',
                    'unrestricted')
            returning id`),
        ).id
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${f.tenant}, ${office}, id from permissions
          where code in ('assessment.batch.manage', 'assessment.batch.force-advance')`)
        yield* runSql(sql`
          insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
          values (${f.tenant}, ${lead}, ${office}, ${f.gradeA}, 'subtree')`)
        const asLead = { tenantId: f.tenant, userId: lead, sessionId: 's' }

        // one class moves to the other grade; the roster keeps where its
        // students stood
        yield* runSql(sql`
          update org_nodes set parent_id = ${f.gradeB}, path = 'r.b.c1'
          where id = ${f.class1}`)

        const manages = yield* Effect.exit(assessment.getPlan(f.tenant, round.id, asLead))
        const forced = yield* Effect.exit(
          assessment.advancePhase(
            f.tenant,
            round.id,
            { to: timetable[1]!.id, force: true, reason: 'review starts early' },
            asLead,
          ),
        )
        return { manages: manages._tag, forced }
      }),
    )
    const { manages, forced } = ok(exit)
    expect(manages).toBe('Success')
    expect(tagOf(forced)).toBeUndefined()
    expect(Exit.isSuccess(forced)).toBe(true)
  })

  it('advances manually, demands force and a reason for early boundaries, and archives at the terminal', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('advance')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Advance',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          {
            specs: [
              phase({ phaseKey: 'entry' }),
              phase({ phaseKey: 'review' }),
              phase({ phaseKey: 'archive' }),
            ],
          },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        // an unscheduled phase promised nobody a time, so entering it by
        // hand is simply how a batch is moved along
        yield* assessment.advancePhase(f.tenant, batch.id, { to: plan[0]!.id }, f.principal)

        const wrongTarget = yield* Effect.exit(
          assessment.advancePhase(f.tenant, batch.id, { to: plan[2]!.id }, f.principal),
        )
        // once a phase has a time, entering it early overrides that promise
        yield* assessment.schedulePhase(
          f.tenant,
          batch.id,
          plan[1]!.id,
          Date.now() + 3 * HOUR,
          f.principal,
        )
        const unforced = yield* Effect.exit(
          assessment.advancePhase(f.tenant, batch.id, { to: plan[1]!.id }, f.principal),
        )
        const unreasoned = yield* Effect.exit(
          assessment.advancePhase(
            f.tenant,
            batch.id,
            { to: plan[1]!.id, force: true },
            f.principal,
          ),
        )
        const forced = yield* assessment.advancePhase(
          f.tenant,
          batch.id,
          { to: plan[1]!.id, force: true, reason: 'deadline moved by the college' },
          f.principal,
        )
        const audit = one<{ reason: string; actor_id: string }>(
          yield* runSql(sql`
            select reason, actor_id from phase_events
            where phase_id = ${plan[1]!.id} and kind = 'entered'`),
        )
        yield* assessment.advancePhase(f.tenant, batch.id, { to: plan[2]!.id }, f.principal)
        const archived = yield* assessment.setBatchStatus(
          f.tenant,
          batch.id,
          { status: 'archived' },
          f.principal,
        )
        const readOnly = yield* Effect.exit(
          assessment.updateBatch(f.tenant, batch.id, { name: 'nope' }, f.principal),
        )
        return { wrongTarget, unforced, unreasoned, forced, audit, archived, readOnly, f }
      }),
    )
    const { wrongTarget, unforced, unreasoned, forced, audit, archived, readOnly, f } = ok(exit)
    expect(tagOf(wrongTarget)).toBe('ASSESSMENT_ADVANCE_INVALID')
    expect(tagOf(unforced)).toBe('ASSESSMENT_ADVANCE_INVALID')
    expect(tagOf(unreasoned)).toBe('ASSESSMENT_ADVANCE_INVALID')
    expect(forced.find((row) => row.phaseKey === 'review')!.actualEntryAt).not.toBeNull()
    expect(audit.reason).toBe('deadline moved by the college')
    expect(audit.actor_id).toBe(f.principal.userId)
    expect(archived.status).toBe('archived')
    expect(tagOf(readOnly)).toBe('ASSESSMENT_BATCH_READ_ONLY')
  })

  it('starts by scheduling, unstarts by withdrawing, and deletes only what never ran', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('lifecycle')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Lifecycle',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          { specs: [phase({ phaseKey: 'entry' }), phase({ phaseKey: 'archive' })] },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        const rosterSize = () =>
          runSql<{ count: string }>(
            sql`select count(*)::text as count from batch_participants where batch_id = ${batch.id}`,
          ).pipe(Effect.map((rows) => Number(one<{ count: string }>(rows).count)))

        // a draft has promised nothing, but its roster exists: it was drawn
        // when the batch was created, so somebody can check it before it runs
        const asDraft = {
          status: (yield* assessment.getBatch(f.tenant, batch.id, f.principal)).status,
          roster: yield* rosterSize(),
        }

        // the first commitment: the batch runs from here, and the roster is
        // frozen as of this transaction
        yield* assessment.schedulePhase(
          f.tenant,
          batch.id,
          plan[0]!.id,
          Date.now() + HOUR,
          f.principal,
        )
        const committed = {
          status: (yield* assessment.getBatch(f.tenant, batch.id, f.principal)).status,
          roster: yield* rosterSize(),
        }

        // and a batch that has started cannot be deleted... except this one
        // never actually entered a phase, so withdrawing releases the promise
        const whileCommitted = yield* Effect.exit(
          assessment.deleteBatch(f.tenant, batch.id, f.principal),
        )
        yield* assessment.schedulePhase(f.tenant, batch.id, plan[0]!.id, null, f.principal)
        const withdrawn = {
          status: (yield* assessment.getBatch(f.tenant, batch.id, f.principal)).status,
          roster: yield* rosterSize(),
        }

        // archiving is refused until the last phase has actually been entered
        yield* assessment.advancePhase(f.tenant, batch.id, { to: plan[0]!.id }, f.principal)
        const tooEarly = yield* Effect.exit(
          assessment.setBatchStatus(f.tenant, batch.id, { status: 'archived' }, f.principal),
        )
        // and once something has run, the batch is history rather than setup
        const afterRunning = yield* Effect.exit(
          assessment.deleteBatch(f.tenant, batch.id, f.principal),
        )
        return { asDraft, committed, whileCommitted, withdrawn, tooEarly, afterRunning, f, batch }
      }),
    )
    const { asDraft, committed, whileCommitted, withdrawn, tooEarly, afterRunning } = ok(exit)
    expect(asDraft.status).toBe('draft')
    expect(asDraft.roster).toBeGreaterThan(0)
    expect(committed.status).toBe('active')
    expect(committed.roster).toBe(asDraft.roster)
    expect(tagOf(whileCommitted)).toBe('ASSESSMENT_BATCH_STATUS_INVALID')
    // back to a draft, and the roster stays: the promise was released, not
    // the preparation
    expect(withdrawn).toEqual({ status: 'draft', roster: asDraft.roster })
    expect(tagOf(tooEarly)).toBe('ASSESSMENT_BATCH_STATUS_INVALID')
    expect(tagOf(afterRunning)).toBe('ASSESSMENT_BATCH_STATUS_INVALID')
  })

  it('reads an emptied roster as nothing to compare, not as everything withdrawn', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('sync-empty')
        const assessment = yield* Assessment
        const round = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Emptied',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.gradeA], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        const before = yield* assessment.listAccess(f.tenant, round.id, {}, f.principal)
        // everybody leaves the round; nobody withdrew anybody's authority
        yield* runSql(sql`
          update batch_participants set status = 'excluded'
           where tenant_id = ${f.tenant} and batch_id = ${round.id}`)
        const plan = yield* assessment.previewAccessSync(f.tenant, round.id, {}, f.principal)
        return { accepted: before.staff.length, changes: plan.items.length }
      }),
    )
    const answer = ok(exit)
    // Authority over a round comes from the units its people stand in, so an
    // emptied roster has nowhere to ask. Read as lapses, every accepted
    // source was offered to the reader under the button that puts the whole
    // baseline down.
    expect(answer.accepted).toBeGreaterThan(0)
    expect(answer.changes).toBe(0)
  })

  it('accepts what the tenant offers when the batch is created, and no more after', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('acceptance')
        const assessment = yield* Assessment
        // a tutor with two of the capabilities a batch may carry
        const role = one<{ id: string }>(
          yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
        values (${f.tenant}, 'tutor', 'Tutor', 'org', 'active', 'explicit', 'allow-list') returning id`),
        ).id
        const permissionId = (code: string) =>
          Effect.map(
            runSql(sql`select id from permissions where code = ${code}`),
            (result) => one<{ id: string }>(result).id,
          )
        const carry = (code: string) =>
          Effect.gen(function* () {
            const id = yield* permissionId(code)
            yield* runSql(sql`insert into role_permissions (tenant_id, role_id, permission_id)
              values (${f.tenant}, ${role}, ${id})`)
          })
        yield* carry('assessment.review.process')
        yield* carry('assessment.entry.record')
        const tutor = one<{ id: string }>(
          yield* runSql(sql`
            insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
            values (${f.tenant}, 'Tutor', ${f.teacherType}, ${f.gradeA}) returning id`),
        ).id
        const assignment = one<{ id: string }>(
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.tenant}, ${tutor}, ${role}, ${f.gradeA}, 'subtree') returning id`),
        ).id

        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Acceptance',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.gradeA], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        // the batch took the tutor's two capabilities on when it was created
        const atCreation = yield* assessment.listAccess(f.tenant, batch.id, {}, f.principal)

        // the tenant now widens the role and narrows the assignment's reach in
        // one go: a capability added, a capability taken away
        yield* carry('assessment.review.reopen')
        yield* runSql(sql`
          delete from role_permissions rp using permissions p
          where p.id = rp.permission_id and rp.role_id = ${role}
            and p.code = 'assessment.entry.record'`)
        const afterTenantEdit = yield* assessment.listAccess(f.tenant, batch.id, {}, f.principal)
        const plan = yield* assessment.previewAccessSync(f.tenant, batch.id, {}, f.principal)

        // taking one back is this batch's own decision, and it outlives a sync
        yield* assessment.setAccessDeny(
          f.tenant,
          batch.id,
          { userId: tutor, permission: 'assessment.review.process', denied: true },
          f.principal,
        )
        const afterDeny = yield* assessment.listAccess(f.tenant, batch.id, {}, f.principal)
        // only what was chosen: the widening is taken, and a second change
        // nobody ticked would stay where it is
        const merged = yield* assessment.applyAccessSync(
          f.tenant,
          batch.id,
          {
            accept: plan.items
              .filter((change) => change.kind === 'widened')
              .map((change) => ({
                kind: 'widened' as const,
                id: change.id,
                permissions: change.permissions,
              })),
          },
          f.principal,
        )
        const afterSync = yield* assessment.listAccess(f.tenant, batch.id, {}, f.principal)
        // and the withdrawal is gone from the comparison: it was news once,
        // and news that cannot be put down is a notice nobody can close
        const afterPlan = yield* assessment.previewAccessSync(f.tenant, batch.id, {}, f.principal)

        // and revoking the assignment takes everything it carried with it
        yield* runSql(sql`update role_grants set revoked_at = now() where id = ${assignment}`)
        const afterRevoke = yield* assessment.listAccess(f.tenant, batch.id, {}, f.principal)

        return {
          atCreation,
          afterTenantEdit,
          plan,
          afterDeny,
          merged,
          afterSync,
          afterPlan,
          afterRevoke,
          tutor,
        }
      }),
    )
    const {
      atCreation,
      afterTenantEdit,
      plan,
      afterDeny,
      merged,
      afterSync,
      afterPlan,
      afterRevoke,
      tutor,
    } = ok(exit)
    const kind = (want: 'new' | 'widened' | 'lapsed') =>
      plan.items.filter((change) => change.kind === want).flatMap((change) => change.permissions)
    const of = (access: { staff: readonly { userId: string; effective: readonly string[] }[] }) =>
      access.staff.find((row) => row.userId === tutor)?.effective ?? []

    expect(of(atCreation)).toEqual(['assessment.entry.record', 'assessment.review.process'])
    // withdrawing takes effect at once; widening does not arrive on its own
    expect(of(afterTenantEdit)).toEqual(['assessment.review.process'])
    expect(kind('widened')).toEqual(['assessment.review.reopen'])
    expect(kind('lapsed')).toEqual(['assessment.entry.record'])
    // a withdrawal is reported but never offered for approval, so the counts
    // separate the errand that needs a decision from the one that does not
    expect(plan.pendingTotal).toBe(1)
    expect(plan.lapsedTotal).toBe(1)
    expect(of(afterDeny)).toEqual([])
    // the synchronisation accepts the new capability, and leaves the refusal
    expect(merged).toEqual({ merged: 1, cleared: 1 })
    expect(of(afterSync)).toEqual(['assessment.review.reopen'])
    expect(afterPlan.lapsedTotal).toBe(0)
    expect(afterPlan.pendingTotal).toBe(0)
    expect(of(afterRevoke)).toEqual([])
  })

  it('reads a code the product stopped offering as neither a withdrawal nor something to clear', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('unoffered-acceptance')
        const assessment = yield* Assessment
        const tutorRole = one<{ id: string }>(
          yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, permission_mode,
                               assignable, eligibility_mode, anchor_mode)
            values (${f.tenant}, 'tutor', 'Tutor', 'org', 'active', 'explicit', true,
                    'unrestricted', 'unrestricted')
            returning id`),
        ).id
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${f.tenant}, ${tutorRole}, id from permissions
           where code in ('assessment.review.process', 'assessment.entry.record')`)
        const tutor = one<{ id: string }>(
          yield* runSql(sql`
            insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
            values (${f.tenant}, 'Tutor', ${f.teacherType}, ${f.gradeA}) returning id`),
        ).id
        yield* runSql(sql`
          insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
          values (${f.tenant}, ${tutor}, ${tutorRole}, ${f.gradeA}, 'subtree')`)
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Older round',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.gradeA], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        // somebody the batch appointed itself, whose record was left holding
        // nothing but a code no longer offered
        yield* assessment.addStaff(
          f.tenant,
          batch.id,
          { userIds: [f.t1], orgNodeIds: [f.class1], roleId: tutorRole },
          f.principal,
        )
        const sourceOf = (userId: string) =>
          Effect.map(
            runSql(sql`
              select id, role_assignment_id from batch_access_sources
               where batch_id = ${batch.id} and subject_id = ${userId}`),
            (result) => one<{ id: string; role_assignment_id: string }>(result),
          )
        const adminSource = yield* sourceOf(f.admin)
        const appointed = yield* sourceOf(f.t1)
        // what a batch accepted before the two codes left the catalog: the
        // canonical administrator carried publication.manage in, and the
        // appointment carried nothing else
        yield* runSql(sql`
          insert into batch_access_source_permissions (tenant_id, source_id, permission_code)
          values (${f.tenant}, ${adminSource.id}, 'assessment.publication.manage')`)
        yield* runSql(sql`
          delete from batch_access_source_permissions where source_id = ${appointed.id}`)
        yield* runSql(sql`
          insert into batch_access_source_permissions (tenant_id, source_id, permission_code)
          values (${f.tenant}, ${appointed.id}, 'assessment.entry.proxy')`)
        const untouched = yield* assessment.previewAccessSync(f.tenant, batch.id, {}, f.principal)

        // and a real withdrawal beside them, so clearing actually runs
        yield* runSql(sql`
          delete from role_permissions rp using permissions p
          where p.id = rp.permission_id and rp.role_id = ${tutorRole}
            and p.code = 'assessment.entry.record'`)
        const withdrawn = yield* assessment.previewAccessSync(f.tenant, batch.id, {}, f.principal)
        const cleared = yield* assessment.applyAccessSync(
          f.tenant,
          batch.id,
          { accept: [] },
          f.principal,
        )
        const after = yield* assessment.previewAccessSync(f.tenant, batch.id, {}, f.principal)
        const kept = rowsOf<{ permission_code: string }>(
          yield* runSql(sql`
            select sp.permission_code from batch_access_source_permissions sp
              join batch_access_sources s on s.id = sp.source_id
             where s.batch_id = ${batch.id}
               and sp.permission_code in ('assessment.publication.manage', 'assessment.entry.proxy')
             order by sp.permission_code`),
        ).map((row) => row.permission_code)
        const appointment = one<{ revoked: boolean }>(
          yield* runSql(sql`
            select revoked_at is not null as revoked from role_grants
             where id = ${appointed.role_assignment_id}`),
        )
        return { untouched, withdrawn, cleared, after, kept, appointment }
      }),
    )
    const { untouched, withdrawn, cleared, after, kept, appointment } = ok(exit)
    expect(untouched.lapsedTotal).toBe(0)
    expect(untouched.items.filter((change) => change.kind === 'lapsed')).toEqual([])
    // the withdrawal names only what the organization took back
    expect(withdrawn.lapsedTotal).toBe(1)
    expect(
      withdrawn.items
        .filter((change) => change.kind === 'lapsed')
        .flatMap((change) => change.permissions),
    ).toEqual(['assessment.entry.record'])
    expect(cleared.cleared).toBe(1)
    expect(after.lapsedTotal).toBe(0)
    // the inert rows stay, and the appointment that holds only one stands
    expect(kept).toEqual(['assessment.entry.proxy', 'assessment.publication.manage'])
    expect(appointment.revoked).toBe(false)
  })

  it('keeps what a stage is waiting for, and drops it once the stage has a time', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('entry-note')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'entry note',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          { specs: [phase({ phaseKey: 'entry' }), phase({ phaseKey: 'appeal' })] },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        // an edit of an existing phase, which is the path a screen takes
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          {
            specs: plan.map((row, index) =>
              index === 1 ? { ...toSpec(row), entryNote: '待学院审批名单后确定' } : toSpec(row),
            ),
          },
          f.principal,
        )
        const noted = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        const waiting = yield* assessment.timeline(f.tenant, batch.id)
        // and once the stage has a time, the sentence has been answered
        yield* assessment.advancePhase(f.tenant, batch.id, { to: plan[0]!.id }, f.principal)
        yield* assessment.schedulePhase(
          f.tenant,
          batch.id,
          plan[1]!.id,
          Date.now() + 86_400_000,
          f.principal,
        )
        const scheduled = yield* assessment.timeline(f.tenant, batch.id)
        return { noted, waiting, scheduled }
      }),
    )
    const { noted, waiting, scheduled } = ok(exit)
    expect(noted[1]!.entryNote).toBe('待学院审批名单后确定')
    expect(waiting[1]!.entryNote).toBe('待学院审批名单后确定')
    expect(scheduled[1]!.entryNote).toBe('')
  })

  // The hostile cases: every one of these was a way in that the ordinary
  // paths never take, and every one of them is somebody's mistake away from
  // being a real request.

  it("takes a participant's actions away the moment they leave the roster", async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('excluded-actions')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Excluded',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          {
            specs: [
              phase({
                phaseKey: 'entry',
                permissionProfile: [
                  'assessment.entry.create',
                  'assessment.entry.edit',
                  'assessment.entry.submit',
                  'assessment.entry.withdraw',
                ],
              }),
            ],
          },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        yield* assessment.schedulePhase(
          f.tenant,
          batch.id,
          plan[0]!.id,
          Date.now() + HOUR,
          f.principal,
        )
        yield* assessment.advancePhase(
          f.tenant,
          batch.id,
          { to: plan[0]!.id, force: true, reason: 'starting now' },
          f.principal,
        )
        const student: Principal = { tenantId: f.tenant, userId: f.s1, sessionId: 's' }
        const codes = [
          'assessment.entry.create',
          'assessment.entry.edit',
          'assessment.entry.submit',
          'assessment.entry.withdraw',
          // gated but not opened by this stage, and ungated: one is refused
          // by the gate, the other passes it whatever the stage says
          'assessment.entry.appeal',
          'assessment.result.view-self',
        ] as const
        const inside = yield* Effect.forEach(codes, (code) =>
          assessment.authorizeEntryAction(student, code, batch.id),
        )
        const roster = yield* assessment.listParticipants(
          f.tenant,
          batch.id,
          { limit: 50 },
          f.principal,
        )
        const mine = roster.find((row) => row.userId === f.s1)!
        yield* assessment.setParticipantStatus(
          f.tenant,
          batch.id,
          mine.id,
          'excluded',
          'transferred out',
          f.principal,
        )
        const outside = yield* Effect.forEach(codes, (code) =>
          assessment.authorizeEntryAction(student, code, batch.id),
        )
        const whileOut = yield* assessment.listBatches(f.tenant, { limit: 20 }, student)
        const readWhileOut = yield* Effect.exit(assessment.getBatch(f.tenant, batch.id, student))
        // and back on the list, the entitlements come back with the membership
        yield* assessment.setParticipantStatus(
          f.tenant,
          batch.id,
          mine.id,
          'active',
          undefined,
          f.principal,
        )
        const again = yield* assessment.authorizeEntryAction(
          student,
          'assessment.entry.create',
          batch.id,
        )
        const history = yield* participantEvents(f.tenant, mine.id).pipe(Effect.orDie)
        return { inside, outside, again, whileOut, readWhileOut, history }
      }),
    )
    const { inside, outside, again, whileOut, readWhileOut, history } = ok(exit)
    // four opened by the stage, plus the one no stage governs; resubmit is
    // gated and this stage did not open it, so the gate refuses it - not
    // authority, which is what being on the roster answers
    expect(inside.filter((decision) => decision.allowed)).toHaveLength(5)
    expect(refusal(inside.find((decision) => !decision.allowed)!)?.layer).toBe('gate')
    // off the list, every one of them is refused at the authority layer
    expect(outside.every((decision) => !decision.allowed)).toBe(true)
    expect([...new Set(outside.map((decision) => refusal(decision)?.reason))]).toEqual([
      'not-participant',
    ])
    expect(again.allowed).toBe(true)
    // being taken off the list ends what they may do, not that they were in
    // it: the round stays theirs to look at (§32.56)
    expect(whileOut.map((row) => row.name)).toEqual(['Excluded'])
    expect(Exit.isSuccess(readWhileOut)).toBe(true)
    // and both halves of the story survive the round trip
    expect(history.map((event) => event.kind)).toEqual(['included', 'excluded', 'readmitted'])
    expect(history[1]!.reason).toBe('transferred out')
  })

  it("holds a batch's own staff to the role's own rules", async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('staff-rules')
        const assessment = yield* Assessment
        const role = (code: string, extra: string) =>
          Effect.gen(function* () {
            const id = one<{ id: string }>(
              yield* runSql(sql`
                insert into roles (tenant_id, code, name, kind, status, permission_mode,
                                   assignable, eligibility_mode, anchor_mode)
                values (${f.tenant}, ${code}, ${code}, 'org', 'active', 'explicit', ${sql.raw(extra)})
                returning id`),
            ).id
            yield* runSql(sql`
              insert into role_permissions (tenant_id, role_id, permission_id)
              select ${f.tenant}, ${id}, id from permissions
               where code = 'assessment.review.process'`)
            return id
          })
        const open = yield* role('open', `true, 'unrestricted', 'unrestricted'`)
        const teachersOnly = yield* role('teachers', `true, 'allow-list', 'unrestricted'`)
        yield* runSql(sql`
          insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
          values (${f.tenant}, ${teachersOnly}, ${f.teacherType})`)
        const classesOnly = yield* role('classes', `true, 'unrestricted', 'allow-list'`)
        yield* runSql(sql`
          insert into role_allowed_org_types (tenant_id, role_id, org_type_id)
          values (${f.tenant}, ${classesOnly}, ${f.classType})`)
        const shelved = yield* role('shelved', `false, 'unrestricted', 'unrestricted'`)

        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Staff rules',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        const student = { userIds: [f.s1], orgNodeIds: [f.class1] }
        const attempt = (roleId: string, at: string[] = [f.class1]) =>
          Effect.exit(
            assessment.addStaff(
              f.tenant,
              batch.id,
              { ...student, orgNodeIds: at, roleId },
              f.principal,
            ),
          )
        return {
          // a student given a role only teachers may hold
          wrongUserType: yield* attempt(teachersOnly),
          // a class role hung on the college above it
          wrongOrgType: yield* attempt(classesOnly, [f.root]),
          // a role its owner has taken out of circulation
          notAssignable: yield* attempt(shelved),
          // the administrator staffing THEMSELVES: allowed since the
          // 2026-08-20 re-ruling - the canonical administrator already holds
          // every capability, so the role adds identity and no authority,
          // and shedding it again is an ordinary self-revocation
          themselves: yield* Effect.exit(
            assessment.addStaff(
              f.tenant,
              batch.id,
              { userIds: [f.principal.userId], orgNodeIds: [f.class1], roleId: open },
              f.principal,
            ),
          ),
          // and the one that breaks none of those rules
          allowed: yield* attempt(open),
        }
      }),
    )
    const { wrongUserType, wrongOrgType, notAssignable, themselves, allowed } = ok(exit)
    expect(tagOf(wrongUserType)).toBe('ACCESS_DENIED')
    expect(tagOf(wrongOrgType)).toBe('ACCESS_DENIED')
    expect(tagOf(notAssignable)).toBe('ACCESS_DENIED')
    expect(Exit.isSuccess(themselves)).toBe(true)
    expect(Exit.isSuccess(allowed)).toBe(true)
  })

  it('closes every gated action when a round is archived, and again while a reopening waits', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('archived-gate')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Archived',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        // a terminal stage that happens to leave filing open
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          {
            specs: [phase({ phaseKey: 'entry', permissionProfile: ['assessment.entry.create'] })],
          },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        yield* assessment.schedulePhase(
          f.tenant,
          batch.id,
          plan[0]!.id,
          Date.now() + HOUR,
          f.principal,
        )
        yield* assessment.advancePhase(
          f.tenant,
          batch.id,
          { to: plan[0]!.id, force: true, reason: 'starting now' },
          f.principal,
        )
        const student: Principal = { tenantId: f.tenant, userId: f.s1, sessionId: 's' }
        const running = yield* assessment.authorizeEntryAction(
          student,
          'assessment.entry.create',
          batch.id,
        )
        yield* assessment.setBatchStatus(f.tenant, batch.id, { status: 'archived' }, f.principal)
        const archived = yield* assessment.authorizeEntryAction(
          student,
          'assessment.entry.create',
          batch.id,
        )
        const afterArchive = yield* assessment.getBatch(f.tenant, batch.id, f.principal)
        const timelineArchived = yield* assessment.timeline(f.tenant, batch.id)
        // reopening onto a moment already gone: refused in the word the
        // screen has a sentence for, never a second spelling of it that
        // reaches the reader as the machine key itself
        const backwards = yield* Effect.exit(
          assessment.setBatchStatus(
            f.tenant,
            batch.id,
            {
              status: 'active',
              reason: 'again',
              phase: { displayName: 'Late', permissionProfile: ['assessment.entry.create'] },
              plannedEntryAt: Date.now() - HOUR,
            },
            f.principal,
          ),
        )
        // reopened for next week: active again, but nothing is in effect yet
        yield* assessment.setBatchStatus(
          f.tenant,
          batch.id,
          {
            status: 'active',
            reason: 'appeals arrived late',
            phase: { displayName: 'Appeals', permissionProfile: ['assessment.entry.create'] },
            plannedEntryAt: Date.now() + 24 * HOUR,
          },
          f.principal,
        )
        const waiting = yield* assessment.authorizeEntryAction(
          student,
          'assessment.entry.create',
          batch.id,
        )
        return { running, archived, waiting, afterArchive, timelineArchived, backwards }
      }),
    )
    const { running, archived, waiting, afterArchive, timelineArchived, backwards } = ok(exit)
    expect(running.allowed).toBe(true)
    expect(archived.allowed).toBe(false)
    expect(refusal(archived)?.layer).toBe('gate')
    // the projection goes with it, which is what a reopening would revive
    expect(afterArchive.currentPhaseId).toBeNull()
    expect(timelineArchived.every((entry) => entry.status === 'ended')).toBe(true)
    expect(
      reasonsOf(backwards)
        .flatMap(
          (entry) => (entry.error as { refusals?: readonly { reason: string }[] }).refusals ?? [],
        )
        .map((one) => one.reason),
    ).toEqual(['planned-not-in-future'])
    // and a stage in next week's diary opens nothing today
    expect(waiting.allowed).toBe(false)
  })

  it('shows an empty round to nobody, and a batch to no former member of staff', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('batch-visibility-paths')
        const assessment = yield* Assessment
        const rbac = yield* Rbac
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Empty',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class3], userTypeIds: [f.teacherType] },
          },
          f.principal,
        )
        // nobody was imported: a roster with nothing in it contains everybody's
        // reach vacuously, which used to make the batch everybody's to read
        const roster = yield* assessment.listParticipants(
          f.tenant,
          batch.id,
          { limit: 50 },
          f.principal,
        )
        const stranger: Principal = { tenantId: f.tenant, userId: f.s1, sessionId: 's' }
        const seenByStranger = yield* assessment.listBatches(f.tenant, { limit: 20 }, stranger)
        const openedByStranger = yield* Effect.exit(
          assessment.getBatch(f.tenant, batch.id, stranger),
        )

        // and somebody brought in and then taken off the job
        const reviewer = one<{ id: string }>(
          yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, permission_mode,
                               assignable, eligibility_mode, anchor_mode)
            values (${f.tenant}, 'reviewer', 'reviewer', 'org', 'active', 'explicit', true,
                    'unrestricted', 'unrestricted')
            returning id`),
        ).id
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${f.tenant}, ${reviewer}, id from permissions
           where code = 'assessment.review.process'`)
        const staffed = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Staffed',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.addStaff(
          f.tenant,
          staffed.id,
          { userIds: [f.s2], orgNodeIds: [f.class1], roleId: reviewer },
          f.principal,
        )
        const worker: Principal = { tenantId: f.tenant, userId: f.s2, sessionId: 's' }
        const whileStaff = yield* assessment.listBatches(f.tenant, { limit: 20 }, worker)
        const grants = rowsOf<{ id: string }>(
          yield* runSql(sql`select id from role_grants where user_id = ${f.s2}`),
        )
        for (const grant of grants) {
          yield* rbac.revokeAssignment({
            tenantId: f.tenant,
            assignmentId: grant.id,
            resource: { namespace: 'assessment', type: 'batch', id: staffed.id },
            actor: f.principal,
            authority: 'appointment',
          })
        }
        const afterRevoke = yield* assessment.listBatches(f.tenant, { limit: 20 }, worker)
        return { roster, seenByStranger, openedByStranger, whileStaff, afterRevoke }
      }),
    )
    const { roster, seenByStranger, openedByStranger, whileStaff, afterRevoke } = ok(exit)
    expect(roster).toEqual([])
    expect(seenByStranger).toEqual([])
    expect(tagOf(openedByStranger)).toBe('ASSESSMENT_BATCH_NOT_FOUND')
    expect(whileStaff.map((row) => row.name)).toEqual(['Staffed'])
    // the acceptance record outlives the assignment on purpose; reading the
    // round does not
    expect(afterRevoke).toEqual([])
  })

  it('lets a draft be brought up to strength before it starts', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('draft-roster')
        const assessment = yield* Assessment
        // an import that finds nobody: the batch exists with an empty roster
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Empty draft',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class3], userTypeIds: [f.teacherType] },
          },
          f.principal,
        )
        const empty = yield* assessment.listParticipants(
          f.tenant,
          batch.id,
          { limit: 50 },
          f.principal,
        )
        // adding by hand, and importing, both while it is still a draft
        const added = yield* assessment.addParticipants(f.tenant, batch.id, [f.s1], f.principal)
        const imported = yield* assessment.importParticipants(
          f.tenant,
          batch.id,
          { orgNodeIds: [f.class2], userTypeIds: [f.studentType] },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          { specs: [phase({ phaseKey: 'entry' })] },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        // and with somebody on it, the round can start
        const started = yield* Effect.exit(
          assessment.schedulePhase(f.tenant, batch.id, plan[0]!.id, Date.now() + HOUR, f.principal),
        )
        return { empty, added, imported, started }
      }),
    )
    const { empty, added, imported, started } = ok(exit)
    expect(empty).toEqual([])
    expect(added.added).toBe(1)
    expect(imported.added).toBe(1)
    expect(Exit.isSuccess(started)).toBe(true)
  })

  it('keeps an empty round inside the boundary it was created in', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('management-boundary')
        const assessment = yield* Assessment
        // two administrators, each over one grade and neither over the other
        const roleFor = (code: string) =>
          Effect.gen(function* () {
            const id = one<{ id: string }>(
              yield* runSql(sql`
                insert into roles (tenant_id, code, name, kind, status, permission_mode,
                                   assignable, eligibility_mode, anchor_mode)
                values (${f.tenant}, ${code}, ${code}, 'org', 'active', 'explicit', true,
                        'unrestricted', 'unrestricted')
                returning id`),
            ).id
            yield* runSql(sql`
              insert into role_permissions (tenant_id, role_id, permission_id)
              select ${f.tenant}, ${id}, id from permissions
               where code = 'assessment.batch.manage'`)
            return id
          })
        const gradeRole = yield* roleFor('grade-admin')
        const person = (name: string, nodeId: string) =>
          Effect.gen(function* () {
            const id = one<{ id: string }>(
              yield* runSql(sql`
                insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
                values (${f.tenant}, ${name}, ${f.teacherType}, ${nodeId}) returning id`),
            ).id
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.tenant}, ${id}, ${gradeRole}, ${nodeId}, 'subtree')`)
            return id
          })
        const ours = yield* person('Grade A admin', f.gradeA)
        const theirs = yield* person('Grade B admin', f.gradeB)
        const mine: Principal = { tenantId: f.tenant, userId: ours, sessionId: 's' }
        const other: Principal = { tenantId: f.tenant, userId: theirs, sessionId: 's' }

        // a round drawn from grade A that happens to find nobody: the type it
        // asks for has no members there yet
        const visiting = one<{ id: string }>(
          yield* runSql(sql`
            insert into user_types (tenant_id, code, name, placement_mode)
            values (${f.tenant}, 'visiting', 'visiting', 'unrestricted') returning id`),
        ).id
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'A grade round',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.gradeA], userTypeIds: [visiting] },
          },
          mine,
        )
        const roster = yield* assessment.listParticipants(f.tenant, batch.id, { limit: 50 }, mine)
        return {
          roster,
          seenByOwner: yield* assessment.listBatches(f.tenant, { limit: 20 }, mine),
          seenByOther: yield* assessment.listBatches(f.tenant, { limit: 20 }, other),
          openedByOther: yield* Effect.exit(assessment.getBatch(f.tenant, batch.id, other)),
          // the takeover the boundary exists to refuse
          takenByOther: yield* Effect.exit(
            assessment.addParticipants(f.tenant, batch.id, [f.s3], other),
          ),
          // and the owner can still fill their own round
          filledByOwner: yield* Effect.exit(
            assessment.addParticipants(f.tenant, batch.id, [f.s1], mine),
          ),
        }
      }),
    )
    const { roster, seenByOwner, seenByOther, openedByOther, takenByOther, filledByOwner } =
      ok(exit)
    expect(roster).toEqual([])
    expect(seenByOwner.map((row) => row.name)).toEqual(['A grade round'])
    // an empty roster contains everybody's reach vacuously; the frozen anchors
    // are what still says whose round this is
    expect(seenByOther).toEqual([])
    expect(tagOf(openedByOther)).toBe('ASSESSMENT_BATCH_NOT_FOUND')
    expect(tagOf(takenByOther)).toBe('ACCESS_DENIED')
    expect(Exit.isSuccess(filledByOwner)).toBe(true)
  })

  it('answers a round with no boundary and nobody on it only to tenant-wide authority', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('boundaryless')
        const assessment = yield* Assessment
        // a scoped administrator, the way an upgraded deployment has them
        const gradeRole = one<{ id: string }>(
          yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, permission_mode,
                               assignable, eligibility_mode, anchor_mode)
            values (${f.tenant}, 'grade-admin', 'grade-admin', 'org', 'active', 'explicit', true,
                    'unrestricted', 'unrestricted')
            returning id`),
        ).id
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${f.tenant}, ${gradeRole}, id from permissions
           where code = 'assessment.batch.manage'`)
        const scoped = one<{ id: string }>(
          yield* runSql(sql`
            insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
            values (${f.tenant}, 'Grade A admin', ${f.teacherType}, ${f.gradeA}) returning id`),
        ).id
        yield* runSql(sql`
          insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
          values (${f.tenant}, ${scoped}, ${gradeRole}, ${f.gradeA}, 'subtree')`)
        const theirs: Principal = { tenantId: f.tenant, userId: scoped, sessionId: 's' }

        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Boundaryless',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        // the state an upgrade can leave behind: the units it was created
        // from are gone from the boundary, and nobody is on the list
        yield* runSql(sql`delete from batch_management_anchors where batch_id = ${batch.id}`)
        yield* runSql(sql`delete from batch_participants where batch_id = ${batch.id}`)
        return {
          seenByScoped: yield* assessment.listBatches(f.tenant, { limit: 20 }, theirs),
          takenByScoped: yield* Effect.exit(
            assessment.addParticipants(f.tenant, batch.id, [f.s1], theirs),
          ),
          // the tenant's own administrator can still pick it up and repair it
          seenByTenant: yield* assessment.listBatches(f.tenant, { limit: 20 }, f.principal),
          repaired: yield* Effect.exit(
            assessment.addParticipants(f.tenant, batch.id, [f.s1], f.principal),
          ),
        }
      }),
    )
    const { seenByScoped, takenByScoped, seenByTenant, repaired } = ok(exit)
    // nobody's is not everybody's: holding the permission somewhere is what
    // let one college pick up another's empty round
    expect(seenByScoped).toEqual([])
    expect(tagOf(takenByScoped)).toBe('ACCESS_DENIED')
    expect(seenByTenant.map((row) => row.name)).toEqual(['Boundaryless'])
    expect(Exit.isSuccess(repaired)).toBe(true)
  })

  it('opens a round to the people in it the moment the clock says so, and keeps it after it ends', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('clock-visibility')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'By the clock',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          { specs: [phase({ phaseKey: 'entry' })] },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        yield* assessment.schedulePhase(
          f.tenant,
          batch.id,
          plan[0]!.id,
          Date.now() + HOUR,
          f.principal,
        )
        const student: Principal = { tenantId: f.tenant, userId: f.s1, sessionId: 's' }
        const beforeIt = yield* assessment.listBatches(f.tenant, { limit: 20 }, student)
        // the hour arrives and nobody has swept yet: the projection still says
        // no phase, and the gate is already open
        yield* runSql(sql`
          update batch_phases set planned_entry_at = now() - interval '1 minute'
           where batch_id = ${batch.id}`)
        const whenDue = yield* assessment.listBatches(f.tenant, { limit: 20 }, student)
        const detail = yield* assessment.getBatch(f.tenant, batch.id, f.principal)
        // the column the sweeper maintains has not been written yet, which is
        // the whole point: nothing a reader sees may depend on it
        const projection = one<{ current_phase_id: string | null }>(
          yield* runSql(sql`
            select current_phase_id from assessment_batches where id = ${batch.id}`),
        )
        // and after the round is over, the people in it keep their history
        yield* assessment.setBatchStatus(f.tenant, batch.id, { status: 'archived' }, f.principal)
        const afterwards = yield* assessment.listBatches(f.tenant, { limit: 20 }, student)
        const opened = yield* Effect.exit(assessment.getBatch(f.tenant, batch.id, student))
        return { beforeIt, whenDue, detail, projection, afterwards, opened }
      }),
    )
    const { beforeIt, whenDue, detail, projection, afterwards, opened } = ok(exit)
    expect(beforeIt).toEqual([])
    // visible from the instant itself, not from whenever the sweeper ran
    expect(whenDue.map((row) => row.name)).toEqual(['By the clock'])
    expect(projection.current_phase_id).toBeNull()
    // and every reader is told the stage the clock says, in the list and on
    // the round's own page alike
    expect(detail.currentPhaseId).not.toBeNull()
    expect(whenDue[0]!.currentPhaseId).toBe(detail.currentPhaseId)
    expect(afterwards.map((row) => row.name)).toEqual(['By the clock'])
    expect(Exit.isSuccess(opened)).toBe(true)
  })

  it('leaves a reopened round with nothing in hand until its new stage arrives', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('reopen-timeline')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Reopened',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          { specs: [phase({ phaseKey: 'entry' })] },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        yield* assessment.schedulePhase(
          f.tenant,
          batch.id,
          plan[0]!.id,
          Date.now() + HOUR,
          f.principal,
        )
        yield* assessment.advancePhase(
          f.tenant,
          batch.id,
          { to: plan[0]!.id, force: true, reason: 'starting now' },
          f.principal,
        )
        yield* assessment.setBatchStatus(f.tenant, batch.id, { status: 'archived' }, f.principal)
        yield* assessment.setBatchStatus(
          f.tenant,
          batch.id,
          {
            status: 'active',
            reason: 'appeals arrived late',
            phase: { displayName: 'Appeals' },
            plannedEntryAt: Date.now() + 24 * HOUR,
          },
          f.principal,
        )
        return yield* assessment.timeline(f.tenant, batch.id)
      }),
    )
    const timeline = ok(exit)
    // what ran is over, what is coming is still to come, and nothing is now
    expect(timeline.map((entry) => entry.status)).toEqual(['ended', 'future'])
  })

  it('syncs an office that carries more than the batch, and refuses to appoint one', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('staff-two-doors')
        const assessment = yield* Assessment
        // a counsellor-shaped office: real organizational authority, of
        // which only one capability means anything to a round
        const counsellor = one<{ id: string }>(
          yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, permission_mode,
                               assignable, eligibility_mode, anchor_mode)
            values (${f.tenant}, 'counsellor', 'counsellor', 'org', 'active', 'explicit', true,
                    'unrestricted', 'unrestricted')
            returning id`),
        ).id
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${f.tenant}, ${counsellor}, id from permissions
           where code in ('assessment.review.process', 'iam.grant.manage')`)
        yield* runSql(sql`
          insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage, created_by)
          values (${f.tenant}, ${f.t1}, ${counsellor}, ${f.class1}, 'subtree', ${f.admin})`)

        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Two doors',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        // the sync door: the office is read as it stands, and the round
        // accepts only the part it understands - no refusal for the rest
        const teacher: Principal = { tenantId: f.tenant, userId: f.t1, sessionId: 's' }
        const synced = yield* assessment.listBatches(f.tenant, { limit: 20 }, teacher)
        const accepted = yield* runSql(sql`
          select sp.permission_code from batch_access_sources s
          join batch_access_source_permissions sp
            on sp.tenant_id = s.tenant_id and sp.source_id = s.id
          where s.batch_id = ${batch.id} and s.subject_id = ${f.t1}
          order by sp.permission_code`)
        // the appointment door: the same office cannot be handed out inside
        // the batch, whole or trimmed - a grant that carried less than its
        // role says would make "is this person a counsellor" unanswerable
        const appointed = yield* Effect.exit(
          assessment.addStaff(
            f.tenant,
            batch.id,
            { userIds: [f.s2], orgNodeIds: [f.class1], roleId: counsellor },
            f.principal,
          ),
        )
        const offered = yield* assessment.staffOptions(
          f.tenant,
          batch.id,
          { userIds: [f.s2], orgNodeIds: [f.class1] },
          f.principal,
        )
        return {
          synced,
          accepted: (accepted as { rows: { permission_code: string }[] }).rows.map(
            (row) => row.permission_code,
          ),
          appointed,
          refusal: offered.roles.find((role) => role.id === counsellor)?.refusal,
        }
      }),
    )
    const { synced, accepted, appointed, refusal } = ok(exit)
    // the counsellor is in: the batch appears in their working list
    expect(synced.map((row) => row.name)).toContain('Two doors')
    // and what was accepted is the intersection, not the office
    expect(accepted).toEqual(['assessment.review.process'])
    expect(tagOf(appointed)).toBe('ASSESSMENT_ACCESS_INVALID')
    expect(refusal).toBe('beyond-batch')
  })

  it('takes a batch back from staff whose role no longer carries anything it accepted', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('staff-authority')
        const assessment = yield* Assessment
        const reviewer = one<{ id: string }>(
          yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, permission_mode,
                               assignable, eligibility_mode, anchor_mode)
            values (${f.tenant}, 'reviewer', 'reviewer', 'org', 'active', 'explicit', true,
                    'unrestricted', 'unrestricted')
            returning id`),
        ).id
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${f.tenant}, ${reviewer}, id from permissions
           where code = 'assessment.review.process'`)
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Staffed round',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.addStaff(
          f.tenant,
          batch.id,
          { userIds: [f.s2], orgNodeIds: [f.class1], roleId: reviewer },
          f.principal,
        )
        const worker: Principal = { tenantId: f.tenant, userId: f.s2, sessionId: 's' }
        const whileCarrying = yield* assessment.listBatches(f.tenant, { limit: 20 }, worker)
        // the role keeps existing and the grant keeps standing; what it
        // carries is what goes
        yield* runSql(sql`
          delete from role_permissions where role_id = ${reviewer}`)
        const afterStripping = yield* assessment.listBatches(f.tenant, { limit: 20 }, worker)
        // and a role taken out of service takes the round with it
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${f.tenant}, ${reviewer}, id from permissions
           where code = 'assessment.review.process'`)
        const restored = yield* assessment.listBatches(f.tenant, { limit: 20 }, worker)
        yield* runSql(sql`update roles set status = 'disabled' where id = ${reviewer}`)
        const afterDisabling = yield* assessment.listBatches(f.tenant, { limit: 20 }, worker)
        // and the batch's own refusal counts the same: authority is what is
        // accepted, minus what this round has taken back
        yield* runSql(sql`update roles set status = 'active' where id = ${reviewer}`)
        yield* assessment.setAccessDeny(
          f.tenant,
          batch.id,
          { userId: f.s2, permission: 'assessment.review.process', denied: true },
          f.principal,
        )
        const afterDenying = yield* assessment.listBatches(f.tenant, { limit: 20 }, worker)
        return { whileCarrying, afterStripping, restored, afterDisabling, afterDenying }
      }),
    )
    const { whileCarrying, afterStripping, restored, afterDisabling, afterDenying } = ok(exit)
    expect(whileCarrying.map((row) => row.name)).toEqual(['Staffed round'])
    expect(afterStripping).toEqual([])
    expect(restored.map((row) => row.name)).toEqual(['Staffed round'])
    expect(afterDisabling).toEqual([])
    expect(afterDenying).toEqual([])
  })

  it('will not let somebody be readmitted at a unit their readmitter cannot reach', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('readmit-scope')
        const assessment = yield* Assessment
        const classRole = one<{ id: string }>(
          yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, permission_mode,
                               assignable, eligibility_mode, anchor_mode)
            values (${f.tenant}, 'class-admin', 'class-admin', 'org', 'active', 'explicit', true,
                    'unrestricted', 'unrestricted')
            returning id`),
        ).id
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${f.tenant}, ${classRole}, id from permissions
           where code = 'assessment.batch.manage'`)
        const teacher = one<{ id: string }>(
          yield* runSql(sql`
            insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
            values (${f.tenant}, 'Class 1 admin', ${f.teacherType}, ${f.class1}) returning id`),
        ).id
        yield* runSql(sql`
          insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
          values (${f.tenant}, ${teacher}, ${classRole}, ${f.class1}, 'subtree')`)
        const mine: Principal = { tenantId: f.tenant, userId: teacher, sessionId: 's' }

        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Class 1 round',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          mine,
        )
        const roster = yield* assessment.listParticipants(f.tenant, batch.id, { limit: 50 }, mine)
        const s1 = roster.find((row) => row.userId === f.s1)!
        yield* assessment.setParticipantStatus(
          f.tenant,
          batch.id,
          s1.id,
          'excluded',
          'transferring',
          mine,
        )
        // and the student moves to a class this administrator has nothing to
        // do with
        yield* runSql(sql`
          update users set primary_org_node_id = ${f.class3} where id = ${f.s1}`)
        const readmitted = yield* Effect.exit(
          assessment.setParticipantStatus(f.tenant, batch.id, s1.id, 'active', undefined, mine),
        )
        // the row is still excluded, and its anchor was not rewritten
        const after = yield* assessment.listParticipants(
          f.tenant,
          batch.id,
          { limit: 50, status: 'excluded' },
          mine,
        )
        return { readmitted, after }
      }),
    )
    const { readmitted, after } = ok(exit)
    expect(tagOf(readmitted)).toBe('ASSESSMENT_PARTICIPANT_INVALID')
    expect(
      reasonsOf(readmitted).map((entry) => (entry.error as { reason?: string }).reason),
    ).toEqual(['user-out-of-scope'])
    expect(after).toHaveLength(1)
  })

  it('says the same thing about a reopened round in the list as on its own page', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('list-detail-agreement')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Waiting',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        // a draft with a plan and no times at all
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          { specs: [phase({ phaseKey: 'entry' })] },
          f.principal,
        )
        const asDraft = yield* assessment.listBatches(f.tenant, { limit: 20 }, f.principal)
        const draftDetail = yield* assessment.timeline(f.tenant, batch.id)
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        yield* assessment.schedulePhase(
          f.tenant,
          batch.id,
          plan[0]!.id,
          Date.now() + HOUR,
          f.principal,
        )
        yield* assessment.advancePhase(
          f.tenant,
          batch.id,
          { to: plan[0]!.id, force: true, reason: 'starting now' },
          f.principal,
        )
        yield* assessment.setBatchStatus(f.tenant, batch.id, { status: 'archived' }, f.principal)
        yield* assessment.setBatchStatus(
          f.tenant,
          batch.id,
          {
            status: 'active',
            reason: 'appeals arrived late',
            phase: { displayName: 'Appeals' },
            plannedEntryAt: Date.now() + 24 * HOUR,
          },
          f.principal,
        )
        const asList = yield* assessment.listBatches(f.tenant, { limit: 20 }, f.principal)
        const detail = yield* assessment.timeline(f.tenant, batch.id)
        return { asDraft, draftDetail, asList, detail }
      }),
    )
    const { asDraft, draftDetail, asList, detail } = ok(exit)
    const statuses = (rows: readonly { status: string }[]) => rows.map((row) => row.status)
    // a plan nobody has scheduled has not happened: it is ahead, not behind
    expect(statuses(asDraft[0]!.timeline)).toEqual(['future'])
    expect(statuses(draftDetail)).toEqual(['future'])
    // and a round waiting on next week's stage says so in both places
    expect(statuses(asList[0]!.timeline)).toEqual(['ended', 'future'])
    expect(statuses(detail)).toEqual(['ended', 'future'])
  })

  it('offers only roles a batch may carry, at units the batch actually covers', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('staff-options')
        const assessment = yield* Assessment
        const role = (code: string, codes: readonly string[]) =>
          Effect.gen(function* () {
            const id = one<{ id: string }>(
              yield* runSql(sql`
                insert into roles (tenant_id, code, name, kind, status, permission_mode,
                                   assignable, eligibility_mode, anchor_mode)
                values (${f.tenant}, ${code}, ${code}, 'org', 'active', 'explicit', true,
                        'unrestricted', 'unrestricted')
                returning id`),
            ).id
            for (const permission of codes) {
              yield* runSql(sql`
                insert into role_permissions (tenant_id, role_id, permission_id)
                select ${f.tenant}, ${id}, id from permissions where code = ${permission}`)
            }
            return id
          })
        // one a batch may carry, one that reaches beyond it
        const reviewer = yield* role('reviewer', ['assessment.review.process'])
        yield* role('boss', ['assessment.review.process', 'assessment.batch.manage'])
        const teacher = one<{ id: string }>(
          yield* runSql(sql`
            insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
            values (${f.tenant}, 'Teacher', ${f.teacherType}, ${f.class1}) returning id`),
        ).id

        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Staffing',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* runSql(sql`update org_nodes set sort_order = 9 where id = ${f.class1}`)
        const units = yield* assessment.staffOptions(f.tenant, batch.id, {}, f.principal)
        const here = yield* assessment.staffOptions(
          f.tenant,
          batch.id,
          { userIds: [teacher], orgNodeIds: [f.class1] },
          f.principal,
        )
        // a unit this round has nobody in is not a place to hand out authority
        const elsewhere = yield* assessment.staffOptions(
          f.tenant,
          batch.id,
          { userIds: [teacher], orgNodeIds: [f.class3] },
          f.principal,
        )
        // and the write refuses it too, not only the list
        const written = yield* Effect.exit(
          assessment.addStaff(
            f.tenant,
            batch.id,
            { userIds: [teacher], orgNodeIds: [f.class3], roleId: reviewer },
            f.principal,
          ),
        )
        return { units, here, elsewhere, reviewer, written }
      }),
    )
    const { units, here, elsewhere, reviewer, written } = ok(exit)
    // where the people stand, and every unit above them: a college reviewer
    // has to be appointable once rather than class by class
    expect(units.nodes.map((node) => node.name)).toEqual(['College', 'Grade A', 'Class 1'])
    expect(units.nodes.find((node) => node.name === 'Class 1')!.sortOrder).toBe(9)
    expect(units.roles).toEqual([])
    // the role carrying batch administration is shown and refused, not hidden:
    // "reaches beyond this batch" is something somebody can act on
    expect(here.roles.filter((role) => role.refusal === null).map((role) => role.id)).toEqual([
      reviewer,
    ])
    expect(here.roles.find((role) => role.id !== reviewer)?.refusal).toBe('beyond-batch')
    expect(elsewhere.roles).toEqual([])
    expect(reasonsOf(written).map((entry) => (entry.error as { reason?: string }).reason)).toEqual([
      'node-out-of-batch',
    ])
  })

  it('counts and jumps directly to numbered batch pages within the visible search', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('batch-numbered')
          const assessment = yield* Assessment
          for (const name of ['One', 'Two', 'Three']) {
            yield* assessment.createBatch(
              f.tenant,
              {
                name,
                materialRange: { start: '2026-03-01', end: '2026-09-01' },
                import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
              },
              f.principal,
            )
          }
          yield* runSql(
            sql`update assessment_batches set created_at = '2026-03-01 10:00:00.123456+00' where tenant_id = ${f.tenant}`,
          )
          const first = yield* assessment.pageBatches(f.tenant, { limit: 1, page: 1 }, f.principal)
          const middle = yield* assessment.pageBatches(f.tenant, { limit: 1, page: 2 }, f.principal)
          const last = yield* assessment.pageBatches(f.tenant, { limit: 1, page: 99 }, f.principal)
          const searched = yield* assessment.pageBatches(
            f.tenant,
            { limit: 1, page: 99, q: 'Two' },
            f.principal,
          )
          const empty = yield* assessment.pageBatches(
            f.tenant,
            { limit: 1, page: 99, status: 'archived' },
            f.principal,
          )
          return { first, middle, last, searched, empty }
        }),
      ),
    )
    expect(result.first).toMatchObject({
      total: 3,
      page: 1,
      pageSize: 1,
      statusCounts: { draft: 3, active: 0, archived: 0 },
    })
    expect(result.last).toMatchObject({ total: 3, page: 3, pageSize: 1 })
    expect(
      [result.first, result.middle, result.last]
        .flatMap((page) => page.items.map((row) => row.name))
        .sort(),
    ).toEqual(['One', 'Three', 'Two'])
    expect(result.searched).toMatchObject({
      total: 1,
      page: 1,
      items: [{ name: 'Two' }],
      statusCounts: { draft: 1, active: 0, archived: 0 },
    })
    expect(result.empty).toMatchObject({
      total: 0,
      page: 1,
      items: [],
      statusCounts: { draft: 3, active: 0, archived: 0 },
    })
  })

  it('lists the people who work a round in the order it pages them', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('access-order')
        const assessment = yield* Assessment
        const role = one<{ id: string }>(
          yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
            values (${f.tenant}, 'tutor', 'Tutor', 'org', 'active', 'explicit', 'unrestricted')
            returning id`),
        ).id
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${f.tenant}, ${role}, id from permissions
          where code = 'assessment.review.process'`)
        // three people whose acceptance order is the reverse of their names
        const person = (name: string) =>
          Effect.gen(function* () {
            const id = one<{ id: string }>(
              yield* runSql(sql`
                insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
                values (${f.tenant}, ${name}, ${f.teacherType}, ${f.gradeA}) returning id`),
            ).id
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.tenant}, ${id}, ${role}, ${f.gradeA}, 'subtree')`)
            return id
          })
        const zoe = yield* person('Zoe')
        const ada = yield* person('Ada')
        void zoe
        void ada
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Ordered',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.gradeA], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        const listed = yield* assessment.listAccess(f.tenant, batch.id, {}, f.principal)
        return listed.staff.map((row) => row.displayName)
      }),
    )
    const names = ok(exit)
    // the page is chosen by name and its cursor is minted from one, so the
    // rows have to arrive in that order or the boundary reads as rows going
    // missing
    expect(names).toEqual([...names].sort())
  })

  it('answers a page past the last person on a round with the last page, not a blank', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('access-past-end')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Past the end',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.gradeA], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        // a page after the last one: what a reader lands on after the only
        // person of the page they were reading has gone
        const everyone = yield* assessment.listAccess(f.tenant, batch.id, {}, f.principal)
        const far = yield* assessment.listAccess(
          f.tenant,
          batch.id,
          { page: 9, limit: 1 },
          f.principal,
        )
        return { everyone, far }
      }),
    )
    const { everyone, far } = ok(exit)
    expect(everyone.total).toBeGreaterThan(0)
    expect(far.page).toBe(everyone.total)
    expect(far.staff.map((row) => row.userId)).toEqual([everyone.staff.at(-1)!.userId])
  })

  it('says a person is already staffed rather than refusing the administrator', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('staff-again')
        const assessment = yield* Assessment
        const reviewer = one<{ id: string }>(
          yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, permission_mode,
                               assignable, eligibility_mode, anchor_mode)
            values (${f.tenant}, 'reviewer', 'Reviewer', 'org', 'active', 'explicit', true,
                    'unrestricted', 'unrestricted')
            returning id`),
        ).id
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${f.tenant}, ${reviewer}, id from permissions
          where code = 'assessment.review.process'`)
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Again',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        const add = () =>
          Effect.exit(
            assessment.addStaff(
              f.tenant,
              batch.id,
              { userIds: [f.t1], orgNodeIds: [f.class1], roleId: reviewer },
              f.principal,
            ),
          )
        const first = yield* add()
        const again = yield* add()
        // a second unit alongside the one already held is the same request to
        // an administrator, and it is refused whole rather than half written
        const alongside = yield* Effect.exit(
          assessment.addStaff(
            f.tenant,
            batch.id,
            { userIds: [f.t1], orgNodeIds: [f.class1, f.gradeA], roleId: reviewer },
            f.principal,
          ),
        )
        return { first, again, alongside }
      }),
    )
    const { first, again, alongside } = ok(exit)
    expect(Exit.isSuccess(first)).toBe(true)
    const reasonOf = (failed: Exit.Exit<unknown, unknown>) =>
      reasonsOf(failed).map((entry) => (entry.error as { reason?: string }).reason)
    expect(reasonOf(again)).toEqual(['already-staffed'])
    expect(reasonOf(alongside)).toEqual(['already-staffed'])
  })

  // A unit is binned under the tenant's lock after asking, under it, what
  // stands there. A round created meanwhile read its units before that lock
  // and anchored itself to one the delete had already found empty.
  it('anchors a round behind a unit being binned, never on the binned unit', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('anchor-under-lock')
        const assessment = yield* Assessment
        const empty = one<{ id: string }>(
          yield* runSql(sql`
            insert into org_nodes (tenant_id, org_type_id, parent_id, name, path, depth)
            values (${f.tenant}, ${f.classType}, ${f.gradeB}, 'Empty', 'r.b.e', 2)
            returning id`),
        ).id
        const reporter = yield* batchesAtNode.bind
        const locked = yield* Deferred.make<void>()
        // what org's delete does once it holds the lock: ask what stands on
        // the unit, and bin it when nothing does
        const binning = yield* Effect.forkChild(
          transaction(
            Effect.gen(function* () {
              yield* runSql(sql`select 1 from tenants where id = ${f.tenant} for update`)
              yield* Deferred.succeed(locked, undefined)
              let queued = false
              for (let waited = 0; waited < 200 && !queued; waited += 1) {
                yield* runSql(sql`select pg_stat_clear_snapshot()`)
                queued =
                  one<{ n: number }>(
                    yield* runSql(sql`
                      select count(*)::int as n from pg_stat_activity
                       where datname = current_database()
                         and pg_backend_pid() = any(pg_blocking_pids(pid))`),
                  ).n > 0
                if (!queued) yield* Effect.sleep('20 millis')
              }
              const usage = yield* reporter(f.tenant, empty)
              const held = usage.some((one) => one.clearable && one.count > 0)
              if (!held) {
                yield* runSql(sql`update org_nodes set deleted_at = now() where id = ${empty}`)
              }
              return queued
            }),
          ),
        )
        yield* Deferred.await(locked)
        const created = yield* Effect.exit(
          assessment.createBatch(
            f.tenant,
            {
              name: 'Racing',
              materialRange: { start: '2026-03-01', end: '2026-09-01' },
              import: { orgNodeIds: [empty], userTypeIds: [f.studentType] },
            },
            f.principal,
          ),
        )
        const queued = yield* Fiber.join(binning)
        const stranded = one<{ n: number }>(
          yield* runSql(sql`
            select count(*)::int as n from batch_management_anchors a
              join org_nodes n on n.tenant_id = a.tenant_id and n.id = a.org_node_id
             where a.tenant_id = ${f.tenant} and n.deleted_at is not null`),
        ).n
        return { queued, created: tagOf(created) ?? 'created', stranded }
      }),
    )
    expect(ok(exit)).toEqual({
      queued: true,
      created: 'ASSESSMENT_BATCH_REFERENCE_INVALID',
      stranded: 0,
    })
  })

  // Appointing somebody again after their appointment ran out used to leave
  // the old record beside the new one: a lapsed source with no role, under
  // the same person, that an administrator had to find and clear by hand.
  it('renews a lapsed appointment in place of its record', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('staff-renewal')
        const assessment = yield* Assessment
        const reviewer = one<{ id: string }>(
          yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, permission_mode,
                               assignable, eligibility_mode, anchor_mode)
            values (${f.tenant}, 'reviewer', 'Reviewer', 'org', 'active', 'explicit', true,
                    'unrestricted', 'unrestricted')
            returning id`),
        ).id
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${f.tenant}, ${reviewer}, id from permissions
          where code = 'assessment.review.process'`)
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Renewal',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        const add = () =>
          assessment.addStaff(
            f.tenant,
            batch.id,
            { userIds: [f.t1], orgNodeIds: [f.class1], roleId: reviewer },
            f.principal,
          )
        yield* add()
        // the appointment runs out
        yield* runSql(sql`
          update role_grants set valid_until = now() - interval '1 minute'
          where tenant_id = ${f.tenant} and user_id = ${f.t1} and resource_id = ${batch.id}`)
        // and somebody appoints the same person to the same place again, next
        // to an appointment of theirs at another unit that still stands
        yield* assessment.addStaff(
          f.tenant,
          batch.id,
          { userIds: [f.t1], orgNodeIds: [f.gradeA], roleId: reviewer },
          f.principal,
        )
        yield* add()
        const listed = yield* assessment.listAccess(f.tenant, batch.id, {}, f.principal)
        return listed.staff.find((subject) => subject.userId === f.t1)
      }),
    )
    const subject = ok(exit)
    // the unit held beside it, and the renewal - nothing lapsed between them
    expect(subject?.sources).toHaveLength(2)
    expect(subject?.sources.every((source) => source.active)).toBe(true)
  })

  // A grant bound to a batch can only be revoked through the batch's own
  // record of it; the general revocation refuses it. Deleting a draft and
  // clearing a lapsed record both removed that record and left the grant in
  // force, where it kept its role from being deleted and nobody could revoke
  // it again.
  it('revokes what a batch appointed when its record of the appointment goes', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('staff-orphans')
        const assessment = yield* Assessment
        const reviewer = one<{ id: string }>(
          yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, permission_mode,
                               assignable, eligibility_mode, anchor_mode)
            values (${f.tenant}, 'reviewer', 'Reviewer', 'org', 'active', 'explicit', true,
                    'unrestricted', 'unrestricted')
            returning id`),
        ).id
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${f.tenant}, ${reviewer}, id from permissions
          where code = 'assessment.review.process'`)
        const draft = (name: string) =>
          assessment.createBatch(
            f.tenant,
            {
              name,
              materialRange: { start: '2026-03-01', end: '2026-09-01' },
              import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
            },
            f.principal,
          )
        const staff = (batchId: string) =>
          assessment.addStaff(
            f.tenant,
            batchId,
            { userIds: [f.t1], orgNodeIds: [f.class1], roleId: reviewer },
            f.principal,
          )
        const grantsOn = (batchId: string) =>
          Effect.map(
            runSql(sql`
              select revoked_at is not null as revoked from role_grants
              where tenant_id = ${f.tenant} and resource_id = ${batchId}`),
            (result) => rowsOf<{ revoked: boolean }>(result).map((row) => row.revoked),
          )

        // a draft deleted with somebody appointed on it
        const dropped = yield* draft('Dropped')
        yield* staff(dropped.id)
        yield* assessment.deleteBatch(f.tenant, dropped.id, f.principal)
        const afterDelete = yield* grantsOn(dropped.id)

        // a temporary appointment that ran out, cleared from the batch
        const kept = yield* draft('Kept')
        yield* staff(kept.id)
        yield* runSql(sql`
          update role_grants set valid_until = now() - interval '1 day'
          where tenant_id = ${f.tenant} and resource_id = ${kept.id}`)
        const cleared = yield* assessment.applyAccessSync(
          f.tenant,
          kept.id,
          { accept: [] },
          f.principal,
        )
        const afterSync = yield* grantsOn(kept.id)
        const sources = rowsOf<{ id: string }>(
          yield* runSql(sql`
            select id from batch_access_sources
            where batch_id = ${kept.id} and origin = 'explicit'`),
        )
        return { afterDelete, cleared, afterSync, sources }
      }),
    )
    const { afterDelete, cleared, afterSync, sources } = ok(exit)
    expect(afterDelete).toEqual([true])
    expect(cleared.cleared).toBe(1)
    expect(afterSync).toEqual([true])
    expect(sources).toEqual([])
  })

  // An archived round is read-only, and who may work on it is part of what
  // it holds: appointing somebody, accepting more of what the organization
  // offers or lifting a deny would all stand ready for the day it reopens.
  // Taking authority away stays open - an appointment the batch made can be
  // revoked nowhere else.
  it('appoints nobody and widens nothing on an archived round, and still lets staff go', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('staff-archived')
        const assessment = yield* Assessment
        const reviewer = one<{ id: string }>(
          yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, permission_mode,
                               assignable, eligibility_mode, anchor_mode)
            values (${f.tenant}, 'reviewer', 'Reviewer', 'org', 'active', 'explicit', true,
                    'unrestricted', 'unrestricted')
            returning id`),
        ).id
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${f.tenant}, ${reviewer}, id from permissions
          where code = 'assessment.review.process'`)
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Closed',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.addStaff(
          f.tenant,
          batch.id,
          { userIds: [f.t1], orgNodeIds: [f.class1], roleId: reviewer },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          { specs: [phase({ phaseKey: 'review' })] },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        yield* assessment.schedulePhase(
          f.tenant,
          batch.id,
          plan[0]!.id,
          Date.now() + HOUR,
          f.principal,
        )
        yield* assessment.advancePhase(
          f.tenant,
          batch.id,
          { to: plan[0]!.id, force: true, reason: 'starting now' },
          f.principal,
        )
        yield* assessment.setBatchStatus(f.tenant, batch.id, { status: 'archived' }, f.principal)

        const appoint = yield* Effect.exit(
          assessment.addStaff(
            f.tenant,
            batch.id,
            { userIds: [f.s2], orgNodeIds: [f.class1], roleId: reviewer },
            f.principal,
          ),
        )
        const accept = yield* Effect.exit(
          assessment.applyAccessSync(
            f.tenant,
            batch.id,
            {
              accept: [
                {
                  kind: 'new',
                  id: randomUUID(),
                  permissions: ['assessment.review.process'],
                },
              ],
            },
            f.principal,
          ),
        )
        const deny = (denied: boolean) =>
          Effect.exit(
            assessment.setAccessDeny(
              f.tenant,
              batch.id,
              { userId: f.t1, permission: 'assessment.review.process', denied },
              f.principal,
            ),
          )
        const imposed = yield* deny(true)
        const lifted = yield* deny(false)
        const clearing = yield* Effect.exit(
          assessment.applyAccessSync(f.tenant, batch.id, { accept: [] }, f.principal),
        )
        const before = yield* assessment.listAccess(f.tenant, batch.id, {}, f.principal)
        const source = before.staff
          .find((row) => row.userId === f.t1)!
          .sources.find((one) => one.origin === 'explicit')!
        const removed = yield* Effect.exit(
          assessment.removeStaff(f.tenant, batch.id, source.sourceId, f.principal),
        )
        const appointed = rowsOf<{ revoked: boolean }>(
          yield* runSql(sql`
            select revoked_at is not null as revoked from role_grants
            where tenant_id = ${f.tenant} and resource_id = ${batch.id}`),
        ).map((row) => row.revoked)
        return { appoint, accept, imposed, lifted, clearing, removed, appointed }
      }),
    )
    const { appoint, accept, imposed, lifted, clearing, removed, appointed } = ok(exit)
    expect(tagOf(appoint)).toBe('ASSESSMENT_BATCH_READ_ONLY')
    expect(tagOf(accept)).toBe('ASSESSMENT_BATCH_READ_ONLY')
    expect(tagOf(lifted)).toBe('ASSESSMENT_BATCH_READ_ONLY')
    expect(Exit.isSuccess(imposed)).toBe(true)
    expect(Exit.isSuccess(clearing)).toBe(true)
    expect(Exit.isSuccess(removed)).toBe(true)
    // the one appointment made while the round ran, revoked with its record
    expect(appointed).toEqual([true])
  })

  // Appointing somebody to a round asks whether the office is the caller's
  // to fill; taking them off asked only whether the caller ran the roster,
  // so a roster administrator could empty offices nobody let them fill.
  // Closing the batch's own records - a deleted draft, an acceptance the
  // organization has emptied - is the batch's housekeeping and asks nothing.
  it('takes somebody off a round only with the authority to have appointed them', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('staff-appointer')
        const assessment = yield* Assessment
        const office = (code: string, codes: readonly string[]) =>
          Effect.gen(function* () {
            const id = one<{ id: string }>(
              yield* runSql(sql`
                insert into roles (tenant_id, code, name, kind, status, permission_mode,
                                   assignable, eligibility_mode, anchor_mode)
                values (${f.tenant}, ${code}, ${code}, 'org', 'active', 'explicit', true,
                        'unrestricted', 'unrestricted')
                returning id`),
            ).id
            yield* runSql(sql`
              insert into role_permissions (tenant_id, role_id, permission_id)
              select ${f.tenant}, ${id}, id from permissions where code in (${sql.join([...codes])})`)
            return id
          })
        const reviewer = yield* office('reviewer', ['assessment.review.process'])
        // both run rosters and administer grants over the whole college;
        // only the second's office appoints reviewers
        const runsRosters = ['assessment.batch.manage', 'iam.grant.manage']
        const clerkRole = yield* office('clerk', runsRosters)
        const appointerRole = yield* office('appointer', runsRosters)
        yield* runSql(sql`
          insert into role_grant_rules (tenant_id, granter_role_id, target_role_id)
          values (${f.tenant}, ${appointerRole}, ${reviewer})`)
        const holder = (name: string, roleId: string) =>
          Effect.gen(function* () {
            const userId = one<{ id: string }>(
              yield* runSql(sql`
                insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
                values (${f.tenant}, ${name}, ${f.teacherType}, ${f.root}) returning id`),
            ).id
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.tenant}, ${userId}, ${roleId}, ${f.root}, 'subtree')`)
            const principal: Principal = { tenantId: f.tenant, userId, sessionId: 's' }
            return principal
          })
        const clerk = yield* holder('Clerk', clerkRole)
        const appointer = yield* holder('Appointer', appointerRole)

        const draft = (name: string) =>
          assessment.createBatch(
            f.tenant,
            {
              name,
              materialRange: { start: '2026-03-01', end: '2026-09-01' },
              import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
            },
            f.principal,
          )
        const staff = (batchId: string, userIds: string[]) =>
          assessment.addStaff(
            f.tenant,
            batchId,
            { userIds, orgNodeIds: [f.class1], roleId: reviewer },
            f.principal,
          )
        const sourceOf = (batchId: string, userId: string) =>
          Effect.map(
            assessment.listAccess(f.tenant, batchId, {}, f.principal),
            (listed) =>
              listed.staff
                .find((row) => row.userId === userId)
                ?.sources.find((source) => source.origin === 'explicit')?.sourceId,
          )
        const grantsOn = (batchId: string, userId: string) =>
          Effect.map(
            runSql(sql`
              select revoked_at is not null as revoked from role_grants
              where tenant_id = ${f.tenant} and resource_id = ${batchId} and user_id = ${userId}`),
            (result) => rowsOf<{ revoked: boolean }>(result).map((row) => row.revoked),
          )
        const remove = (batchId: string, sourceId: string, as: Principal) =>
          Effect.exit(assessment.removeStaff(f.tenant, batchId, sourceId, as))

        const batch = yield* draft('Staffed')
        yield* staff(batch.id, [f.t1, f.s2])
        const t1Source = (yield* sourceOf(batch.id, f.t1))!
        const s2Source = (yield* sourceOf(batch.id, f.s2))!
        const byClerk = yield* remove(batch.id, t1Source, clerk)
        const afterClerk = {
          grant: yield* grantsOn(batch.id, f.t1),
          source: yield* sourceOf(batch.id, f.t1),
        }
        const byAppointer = yield* remove(batch.id, t1Source, appointer)
        const byAdministrator = yield* remove(batch.id, s2Source, f.principal)

        // the batch's own records closing, pressed by the same clerk
        const dropped = yield* draft('Dropped')
        yield* staff(dropped.id, [f.t1])
        const deleted = yield* Effect.exit(assessment.deleteBatch(f.tenant, dropped.id, clerk))
        const emptied = yield* draft('Emptied')
        yield* staff(emptied.id, [f.t1])
        // the organization takes back what the batch accepted from the office
        yield* runSql(sql`delete from role_permissions where role_id = ${reviewer}`)
        const synced = yield* Effect.exit(
          assessment.applyAccessSync(f.tenant, emptied.id, { accept: [] }, clerk),
        )
        return {
          byClerk,
          afterClerk,
          byAppointer,
          afterAppointer: yield* grantsOn(batch.id, f.t1),
          byAdministrator,
          afterAdministrator: yield* grantsOn(batch.id, f.s2),
          deleted,
          afterDelete: yield* grantsOn(dropped.id, f.t1),
          synced,
          afterSync: yield* grantsOn(emptied.id, f.t1),
          t1Source,
        }
      }),
    )
    const answer = ok(exit)
    expect(tagOf(answer.byClerk)).toBe('ACCESS_DENIED')
    // refused whole: the appointment stands and the round still lists it
    expect(answer.afterClerk).toEqual({ grant: [false], source: answer.t1Source })
    expect(Exit.isSuccess(answer.byAppointer)).toBe(true)
    expect(answer.afterAppointer).toEqual([true])
    expect(Exit.isSuccess(answer.byAdministrator)).toBe(true)
    expect(answer.afterAdministrator).toEqual([true])
    expect(Exit.isSuccess(answer.deleted)).toBe(true)
    expect(answer.afterDelete).toEqual([true])
    expect(Exit.isSuccess(answer.synced)).toBe(true)
    expect(answer.afterSync).toEqual([true])
  })

  // The removal press follows the same question the removal asks: running
  // the roster and administering grants is not enough to take off somebody
  // appointed to an office one does not appoint, so the page must not offer it.
  it('offers a removal only to whoever could have made the appointment', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('staff-removable')
        const assessment = yield* Assessment
        const office = (code: string, codes: readonly string[]) =>
          Effect.gen(function* () {
            const id = one<{ id: string }>(
              yield* runSql(sql`
                insert into roles (tenant_id, code, name, kind, status, permission_mode,
                                   assignable, eligibility_mode, anchor_mode)
                values (${f.tenant}, ${code}, ${code}, 'org', 'active', 'explicit', true,
                        'unrestricted', 'unrestricted')
                returning id`),
            ).id
            yield* runSql(sql`
              insert into role_permissions (tenant_id, role_id, permission_id)
              select ${f.tenant}, ${id}, id from permissions where code in (${sql.join([...codes])})`)
            return id
          })
        const reviewer = yield* office('reviewer', ['assessment.review.process'])
        const runsRosters = ['assessment.batch.manage', 'iam.grant.manage']
        const clerkRole = yield* office('clerk', runsRosters)
        const appointerRole = yield* office('appointer', runsRosters)
        yield* runSql(sql`
          insert into role_grant_rules (tenant_id, granter_role_id, target_role_id)
          values (${f.tenant}, ${appointerRole}, ${reviewer})`)
        const holder = (name: string, roleId: string) =>
          Effect.gen(function* () {
            const userId = one<{ id: string }>(
              yield* runSql(sql`
                insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
                values (${f.tenant}, ${name}, ${f.teacherType}, ${f.root}) returning id`),
            ).id
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
              values (${f.tenant}, ${userId}, ${roleId}, ${f.root}, 'subtree')`)
            const principal: Principal = { tenantId: f.tenant, userId, sessionId: 's' }
            return principal
          })
        const clerk = yield* holder('Clerk', clerkRole)
        const appointer = yield* holder('Appointer', appointerRole)

        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Offered',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.addStaff(
          f.tenant,
          batch.id,
          { userIds: [f.t1, appointer.userId], orgNodeIds: [f.class1], roleId: reviewer },
          f.principal,
        )
        // this round's own appointments as one reader sees them, and whether
        // each offers the removal; what the organization hands the round
        // never does
        const offered = (as: Principal) =>
          Effect.map(assessment.listAccess(f.tenant, batch.id, {}, as), (listed) => {
            const sources = listed.staff.flatMap((row) =>
              row.sources.map((source) => ({ who: row.userId, source })),
            )
            return {
              appointed: new Map(
                sources
                  .filter(({ source }) => source.origin === 'explicit')
                  .map(({ who, source }) => [who, source.removable]),
              ),
              inherited: sources
                .filter(({ source }) => source.origin === 'inherited')
                .some(({ source }) => source.removable),
            }
          })
        const before = {
          byClerk: yield* offered(clerk),
          byAppointer: yield* offered(appointer),
          byAdministrator: yield* offered(f.principal),
        }
        const t1Source = (yield* assessment.listAccess(f.tenant, batch.id, {}, clerk)).staff
          .find((row) => row.userId === f.t1)!
          .sources.find((source) => source.origin === 'explicit')!.sourceId
        // what a write hands back is the same projection, for whoever wrote
        const after = yield* assessment.removeStaff(f.tenant, batch.id, t1Source, appointer)
        return {
          ...before,
          after: after.staff.flatMap((row) =>
            row.sources
              .filter((source) => source.origin === 'explicit')
              .map((source) => [row.userId, source.removable] as const),
          ),
          t1: f.t1,
          appointer: appointer.userId,
        }
      }),
    )
    const answer = ok(exit)
    const { t1, appointer } = answer
    // runs the roster and administers grants, but does not appoint reviewers
    expect(answer.byClerk.appointed).toEqual(
      new Map([
        [t1, false],
        [appointer, false],
      ]),
    )
    // appoints reviewers, and is one: their own row offers nothing
    expect(answer.byAppointer.appointed).toEqual(
      new Map([
        [t1, true],
        [appointer, false],
      ]),
    )
    expect(answer.byAdministrator.appointed).toEqual(
      new Map([
        [t1, true],
        [appointer, true],
      ]),
    )
    for (const reader of [answer.byClerk, answer.byAppointer, answer.byAdministrator]) {
      expect(reader.inherited).toBe(false)
    }
    expect(answer.after).toEqual([[appointer, false]])
  })

  it('takes a change named twice in one sync once', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('sync-twice')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Twice',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.gradeA], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        // an office handed out after the batch was created: news to it
        const role = one<{ id: string }>(
          yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
            values (${f.tenant}, 'tutor', 'Tutor', 'org', 'active', 'explicit', 'unrestricted')
            returning id`),
        ).id
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${f.tenant}, ${role}, id from permissions
          where code = 'assessment.review.process'`)
        yield* runSql(sql`
          insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
          values (${f.tenant}, ${f.t1}, ${role}, ${f.gradeA}, 'subtree')`)
        const plan = yield* assessment.previewAccessSync(f.tenant, batch.id, {}, f.principal)
        const offered = plan.items.find((change) => change.kind === 'new')!
        const choice = {
          kind: 'new' as const,
          id: offered.id,
          permissions: offered.permissions,
        }
        return yield* assessment.applyAccessSync(
          f.tenant,
          batch.id,
          { accept: [choice, choice] },
          f.principal,
        )
      }),
    )
    expect(ok(exit)).toEqual({ merged: 1, cleared: 0 })
  })

  // Every person-by-unit pair is an assignment, and all of them go in one
  // transaction so half a request never stands. The two lists are bounded
  // separately at the contract, which says nothing about their product: a
  // request naming a lot of both was attempted, and held the tenant against
  // everybody else for as long as it took to fail.
  it('refuses a staffing request larger than it can finish, before reading anything', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('staff-too-many')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Crowded',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        // ids nobody owns and a role that does not exist: the refusal has to
        // come before any of it is looked up, which is the whole point
        const many = (count: number) => Array.from({ length: count }, () => randomUUID())
        return yield* Effect.exit(
          assessment.addStaff(
            f.tenant,
            batch.id,
            { userIds: many(50), orgNodeIds: many(50), roleId: randomUUID() },
            f.principal,
          ),
        )
      }),
    )
    const refused = ok(exit)
    expect(reasonsOf(refused).map((entry) => (entry.error as { reason?: string }).reason)).toEqual([
      'too-many',
    ])
  })

  // The options for a selection ask the same questions the write does, one
  // pair at a time, and asked them for any selection at all - thousands of
  // authorization reads for a selection the write would then refuse.
  it('refuses to price a staffing selection larger than the write takes', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('staff-options-too-many')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Crowded options',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        const many = (count: number) => Array.from({ length: count }, () => randomUUID())
        return yield* Effect.exit(
          assessment.staffOptions(
            f.tenant,
            batch.id,
            { userIds: many(50), orgNodeIds: many(50) },
            f.principal,
          ),
        )
      }),
    )
    const refused = ok(exit)
    expect(reasonsOf(refused).map((entry) => (entry.error as { reason?: string }).reason)).toEqual([
      'too-many',
    ])
  })

  it('offers a role only where it holds for every person and unit chosen', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('staff-selection')
        const assessment = yield* Assessment
        // a role only teachers may hold, which is the ordinary shape: the
        // offer is true of one chosen person and false of another
        const counsellor = one<{ id: string }>(
          yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, permission_mode,
                               assignable, eligibility_mode, anchor_mode)
            values (${f.tenant}, 'counsellor', 'Counsellor', 'org', 'active', 'explicit', true,
                    'allow-list', 'unrestricted')
            returning id`),
        ).id
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          select ${f.tenant}, ${counsellor}, id from permissions
          where code = 'assessment.review.process'`)
        yield* runSql(sql`
          insert into role_allowed_user_types (tenant_id, role_id, user_type_id)
          values (${f.tenant}, ${counsellor}, ${f.teacherType})`)

        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Selection',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        const ask = (userIds: readonly string[]) =>
          assessment.staffOptions(
            f.tenant,
            batch.id,
            { userIds, orgNodeIds: [f.class1] },
            f.principal,
          )
        const teacherOnly = yield* ask([f.t1])
        const withAStudent = yield* ask([f.t1, f.s1])
        // and the write is the same answer, which is what the list is for
        const written = yield* Effect.exit(
          assessment.addStaff(
            f.tenant,
            batch.id,
            { userIds: [f.t1, f.s1], orgNodeIds: [f.class1], roleId: counsellor },
            f.principal,
          ),
        )
        return { counsellor, teacherOnly, withAStudent, written }
      }),
    )
    const { counsellor, teacherOnly, withAStudent, written } = ok(exit)
    const refusalOf = (offered: { roles: readonly { id: string; refusal: string | null }[] }) =>
      offered.roles.find((role) => role.id === counsellor)?.refusal
    expect(refusalOf(teacherOnly)).toBe(null)
    // the second person is the one it does not hold for, and an offer that is
    // true of one pair and false of another is not an answer
    expect(refusalOf(withAStudent)).toBe('user-type')
    expect(Exit.isFailure(written)).toBe(true)
  })

  it('shows a participant their own running batch and nobody else\u2019s draft', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('visibility')
        const assessment = yield* Assessment
        const student: Principal = { tenantId: f.tenant, userId: f.s1, sessionId: 's' }
        const page = { limit: 20 }

        const running = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Running',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          running.id,
          { specs: [phase({ phaseKey: 'entry' })] },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, running.id, f.principal)
        // scheduling the first stage is what starts a batch, but a date in
        // the diary is not the round beginning: until it does, the people in
        // it have not been told about it
        yield* assessment.schedulePhase(
          f.tenant,
          running.id,
          plan[0]!.id,
          Date.now() + HOUR,
          f.principal,
        )
        const asStudentWhileScheduled = yield* assessment.listBatches(f.tenant, page, student)
        // and now it actually begins
        yield* assessment.advancePhase(
          f.tenant,
          running.id,
          { to: plan[0]!.id, force: true, reason: 'starting the round early' },
          f.principal,
        )
        // a second one, left as a draft: its people have not been told about it
        yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Draft',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )

        const asAdmin = yield* assessment.listBatches(f.tenant, page, f.principal)
        const asStudent = yield* assessment.listBatches(f.tenant, page, student)
        const stranger: Principal = { tenantId: f.tenant, userId: f.s3, sessionId: 's' }
        const asStranger = yield* assessment.listBatches(f.tenant, page, stranger)
        const opened = yield* assessment.getBatch(f.tenant, running.id, student)
        const refused = yield* Effect.exit(assessment.getBatch(f.tenant, running.id, stranger))
        // what an id that names nothing at all is answered with, to compare
        const nowhere = yield* Effect.exit(
          assessment.getBatch(f.tenant, '0190ffff-ffff-7fff-bfff-ffffffffffff', stranger),
        )
        // the desk every screen of the round opens with, asked by the stranger
        const desk = yield* Effect.exit(assessment.getMyOverview(f.tenant, running.id, stranger))
        const story = yield* Effect.exit(
          assessment.listMyActivity(f.tenant, running.id, {}, stranger),
        )
        return {
          asAdmin,
          asStudent,
          asStudentWhileScheduled,
          asStranger,
          opened,
          refused,
          nowhere,
          desk,
          story,
        }
      }),
    )
    const {
      asAdmin,
      asStudent,
      asStudentWhileScheduled,
      asStranger,
      opened,
      refused,
      nowhere,
      desk,
      story,
    } = ok(exit)
    const names = (rows: readonly { name: string }[]) => rows.map((row) => row.name).sort()

    // the administrator sees the round being written as well as the one running
    expect(names(asAdmin)).toEqual(['Draft', 'Running'])
    // a date in the diary tells the people in the round nothing
    expect(asStudentWhileScheduled).toEqual([])
    // once it has begun the student sees the one they are actually in, and
    // reads it without holding any permission over batches at all
    expect(names(asStudent)).toEqual(['Running'])
    expect(asStudent[0]!.manageable).toBe(false)
    expect(opened.name).toBe('Running')
    // and somebody in neither sees nothing, by id or otherwise: the round
    // they cannot see answers exactly as an id that names nothing (§32.96),
    // so knowing the id does not tell them the round exists
    expect(asStranger).toEqual([])
    expect(tagOf(refused)).toBe('ASSESSMENT_BATCH_NOT_FOUND')
    expect(tagOf(nowhere)).toBe('ASSESSMENT_BATCH_NOT_FOUND')
    expect(tagOf(desk)).toBe('ASSESSMENT_BATCH_NOT_FOUND')
    expect(tagOf(story)).toBe('ASSESSMENT_BATCH_NOT_FOUND')
  })

  it('reopens an archived batch into a new phase, and says why in the record', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('reopen')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Reopen',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          { specs: [phase({ phaseKey: 'entry' })] },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        yield* assessment.advancePhase(f.tenant, batch.id, { to: plan[0]!.id }, f.principal)
        yield* assessment.setBatchStatus(
          f.tenant,
          batch.id,
          { status: 'archived', reason: 'the year is over' },
          f.principal,
        )

        // reopening without saying why is exactly what must not be possible
        const silent = yield* Effect.exit(
          assessment.setBatchStatus(
            f.tenant,
            batch.id,
            {
              status: 'active',
              reason: '   ',
              phase: { displayName: 'Supplementary' },
              plannedEntryAt: null,
            },
            f.principal,
          ),
        )
        const reopened = yield* assessment.setBatchStatus(
          f.tenant,
          batch.id,
          {
            status: 'active',
            reason: 'materials were missed',
            phase: { displayName: 'Supplementary submission' },
            plannedEntryAt: null,
          },
          f.principal,
        )
        const after = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        const events = rowsOf<{ kind: string; reason: string | null }>(
          yield* runSql(sql`
            select kind, reason from batch_lifecycle_events
            where batch_id = ${batch.id} order by occurred_at`),
        )
        return { silent, reopened, after, events, f }
      }),
    )
    const { silent, reopened, after, events } = ok(exit)
    expect(tagOf(silent)).toBe('ASSESSMENT_BATCH_STATUS_INVALID')
    expect(reopened.status).toBe('active')
    // the phases that ran are untouched; what reopening adds is a new one,
    // running from the moment the batch was opened again
    expect(after).toHaveLength(2)
    expect(after[0]!.actualEntryAt).not.toBeNull()
    expect(after[1]!.displayName).toBe('Supplementary submission')
    expect(after[1]!.actualEntryAt).not.toBeNull()
    expect(reopened.currentPhaseId).toBe(after[1]!.id)
    expect(events.map((row) => row.kind)).toEqual(['archived', 'reopened'])
    expect(events[1]!.reason).toBe('materials were missed')
  })

  it('ratifies a due boundary once, with its planned instant, however late', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('ratify')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Ratify',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        const planned = Date.now() + 1_200
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          {
            specs: [
              phase({
                phaseKey: 'entry',
                permissionProfile: ['assessment.entry.submit'],
              }),
              phase({ phaseKey: 'archive', permissionProfile: ['assessment.review.process'] }),
            ],
          },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        yield* assessment.schedulePhase(f.tenant, batch.id, plan[0]!.id, planned, f.principal)

        // before the boundary: no phase in effect, the gate fails closed
        const before = yield* assessment.gate(f.tenant, batch.id, 'assessment.entry.submit')

        yield* Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 1_400)))

        // after it: the clock says entered, materialized or not
        const after = yield* assessment.gate(f.tenant, batch.id, 'assessment.entry.submit')

        // advancing to the archive ratifies the crossed boundary first
        yield* assessment.advancePhase(f.tenant, batch.id, { to: plan[1]!.id }, f.principal)
        const entered = rowsOf<{ kind: string }>(
          yield* runSql(sql`
            select kind from phase_events where phase_id = ${plan[0]!.id} and kind = 'entered'`),
        )
        const actual = one<{ at: number }>(
          yield* runSql(sql`
            select (extract(epoch from actual_entry_at) * 1000)::float8 as at
            from batch_phases where id = ${plan[0]!.id}`),
        )
        const again = yield* Effect.exit(
          assessment.advancePhase(f.tenant, batch.id, { to: plan[1]!.id }, f.principal),
        )
        return { before, after, entered, actual, planned, again }
      }),
    )
    const { before, after, entered, actual, planned, again } = ok(exit)
    expect(before).toEqual({ allowed: false, reason: 'no-active-phase' })
    expect(after).toEqual({ allowed: true })
    expect(entered).toHaveLength(1)
    // the semantic instant is the planned one, not when anybody got there
    expect(actual.at).toBe(planned)
    expect(tagOf(again)).toBe('ASSESSMENT_ADVANCE_INVALID')
  })

  it('narrows a scoped supplementary phase by item and participant over real rows', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('scoped')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Scoped',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.gradeA], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          {
            specs: [
              phase({
                phaseKey: 'supplementary',
                permissionProfile: [
                  'assessment.entry.create',
                  'assessment.entry.submit',
                  'assessment.entry.appeal',
                  'assessment.review.process',
                ],
              }),
              phase({ phaseKey: 'archive' }),
            ],
          },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        yield* assessment.advancePhase(f.tenant, batch.id, { to: plan[0]!.id }, f.principal)

        // the roster rows are inputs here, read only; the allowance itself is
        // written through the service, the way the phase editor will
        const participants = rowsOf<{ id: string; user_id: string }>(
          yield* runSql(
            sql`select id, user_id from batch_participants where batch_id = ${batch.id}`,
          ),
        )
        const p1 = participants.find((row) => row.user_id === f.s1)!.id
        const p2 = participants.find((row) => row.user_id === f.s2)!.id
        // a real item: the allowance now refuses ids that are not this
        // batch's questions, so the fixture has to have one
        const groupId = one<{ id: string }>(
          yield* runSql(
            sql`insert into score_groups (tenant_id, batch_id, name) values (${f.tenant}, ${batch.id}, 'general') returning id`,
          ),
        ).id
        const itemA = one<{ id: string }>(
          yield* runSql(
            sql`insert into assessment_items (tenant_id, batch_id, item_type, title, score_group_id)
                values (${f.tenant}, ${batch.id}, 'evidence', 'evidence item', ${groupId}) returning id`,
          ),
        ).id
        // a real item of a different round: exists in the tenant, so only
        // the service's same-batch line refuses it
        const otherBatch = one<{ id: string }>(
          yield* runSql(
            sql`insert into assessment_batches (tenant_id, name, material_range)
                values (${f.tenant}, 'another round', daterange('2026-03-01', '2026-09-01')) returning id`,
          ),
        ).id
        const otherGroup = one<{ id: string }>(
          yield* runSql(
            sql`insert into score_groups (tenant_id, batch_id, name) values (${f.tenant}, ${otherBatch}, 'general') returning id`,
          ),
        ).id
        const foreignItem = one<{ id: string }>(
          yield* runSql(
            sql`insert into assessment_items (tenant_id, batch_id, item_type, title, score_group_id)
                values (${f.tenant}, ${otherBatch}, 'evidence', 'foreign item', ${otherGroup}) returning id`,
          ),
        ).id
        const crossBatchItem = yield* Effect.exit(
          assessment.replacePlan(
            f.tenant,
            batch.id,
            {
              specs: plan.map((row) =>
                row.phaseKey === 'supplementary'
                  ? { ...toSpec(row), itemScope: [foreignItem] }
                  : toSpec(row),
              ),
            },
            f.principal,
          ),
        )
        // an allowance naming a made-up item is refused the same way a
        // stranger on the participant side is
        const strayItem = yield* Effect.exit(
          assessment.replacePlan(
            f.tenant,
            batch.id,
            {
              specs: plan.map((row) =>
                row.phaseKey === 'supplementary'
                  ? { ...toSpec(row), itemScope: [randomUUID()] }
                  : toSpec(row),
              ),
            },
            f.principal,
          ),
        )
        const stranger = yield* Effect.exit(
          assessment.replacePlan(
            f.tenant,
            batch.id,
            {
              specs: plan.map((row) =>
                row.phaseKey === 'supplementary'
                  ? { ...toSpec(row), participantScope: [randomUUID()] }
                  : toSpec(row),
              ),
            },
            f.principal,
          ),
        )
        const scoped = yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          {
            specs: plan.map((row) =>
              row.phaseKey === 'supplementary'
                ? { ...toSpec(row), itemScope: [itemA], participantScope: [p1] }
                : toSpec(row),
            ),
          },
          f.principal,
        )

        const gate = (code: string, ctx?: { itemId?: string; participantId?: string }) =>
          assessment.gate(f.tenant, batch.id, code, ctx)
        return {
          stranger,
          strayItem,
          crossBatchItem,
          scoped,
          inScope: yield* gate('assessment.entry.create', { itemId: itemA, participantId: p1 }),
          wrongItem: yield* gate('assessment.entry.create', {
            itemId: randomUUID(),
            participantId: p1,
          }),
          wrongParticipant: yield* gate('assessment.entry.submit', {
            itemId: itemA,
            participantId: p2,
          }),
          appealCrossItem: yield* gate('assessment.entry.appeal', { participantId: p1 }),
          appealBlocked: yield* gate('assessment.entry.appeal', { participantId: p2 }),
          review: yield* gate('assessment.review.process'),
          itemA,
          p1,
        }
      }),
    )
    const decisions = ok(exit)
    // an allowance naming a stranger's row is refused before anything writes
    expect(tagOf(decisions.stranger)).toBe('ASSESSMENT_PLAN_INVALID')
    expect(tagOf(decisions.strayItem)).toBe('ASSESSMENT_PLAN_INVALID')
    expect(tagOf(decisions.crossBatchItem)).toBe('ASSESSMENT_PLAN_INVALID')
    const supplementary = decisions.scoped.phases.find((row) => row.phaseKey === 'supplementary')!
    expect(supplementary.itemScope).toEqual([decisions.itemA])
    expect(supplementary.participantScope).toEqual([decisions.p1])
    expect(decisions.inScope).toEqual({ allowed: true })
    expect(decisions.wrongItem).toEqual({ allowed: false, reason: 'item-out-of-scope' })
    expect(decisions.wrongParticipant).toEqual({
      allowed: false,
      reason: 'participant-out-of-scope',
    })
    // resubmit is item-agnostic but participant-bound; review is untouched
    expect(decisions.appealCrossItem).toEqual({ allowed: true })
    expect(decisions.appealBlocked).toEqual({
      allowed: false,
      reason: 'participant-out-of-scope',
    })
    expect(decisions.review).toEqual({ allowed: true })
  })

  it('activates a plan that has no times yet, and shows nobody a batch that has not begun', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('stale')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Stale',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          { specs: [phase({ phaseKey: 'entry' })] },
          f.principal,
        )
        // structure is enough to commit: when it begins is decided after
        yield* startBatch(f.tenant, batch.id, f.principal)
        return yield* assessment.getBatch(f.tenant, batch.id, f.principal)
      }),
    )
    const activated = ok(exit)
    expect(activated.status).toBe('active')
    // nothing is running, so the batch has not begun for anyone
    expect(activated.currentPhaseId).toBeNull()
  })

  it('composes authority, the gate and the policy slot in the authorize facade', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('facade')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Facade',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.gradeA], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          {
            specs: [
              phase({ phaseKey: 'entry', permissionProfile: ['assessment.entry.submit'] }),
              phase({ phaseKey: 'archive' }),
            ],
          },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        yield* assessment.advancePhase(f.tenant, batch.id, { to: plan[0]!.id }, f.principal)

        // A participant needs no grant of any kind: what makes them one is the
        // roster, drawn when the batch was created. Somebody outside the units
        // this batch faces is on nobody's roster and can do nothing here,
        // whatever the tenant thinks of them in general.
        const holder: Principal = { tenantId: f.tenant, userId: f.s1, sessionId: 's' }
        const stranger: Principal = { tenantId: f.tenant, userId: f.s3, sessionId: 's' }
        return {
          allowed: yield* assessment.authorizeEntryAction(
            holder,
            'assessment.entry.submit',
            batch.id,
          ),
          gateClosed: yield* assessment.authorizeEntryAction(
            holder,
            'assessment.entry.create',
            batch.id,
          ),
          notHeld: yield* assessment.authorizeEntryAction(
            stranger,
            'assessment.entry.submit',
            batch.id,
          ),
        }
      }),
    )
    const decisions = ok(exit)
    expect(decisions.allowed).toEqual({ allowed: true })
    expect(decisions.gateClosed).toEqual({
      allowed: false,
      layer: 'gate',
      reason: 'phase-closed',
    })
    // somebody who is not on the roster is refused by authority, and the
    // reason says which kind: they were never going to be granted this
    expect(decisions.notHeld).toEqual({
      allowed: false,
      layer: 'authority',
      reason: 'not-participant',
    })
  })

  it('logs one config event per save with the diff and bumps the counter', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('config')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Config',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        // a draft changes with zero ceremony: no counter, no event
        const drafted = yield* assessment.updateBatch(
          f.tenant,
          batch.id,
          { name: 'Renamed', reason: 'still drafting' },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          {
            specs: [
              phase({ phaseKey: 'entry', permissionProfile: ['assessment.entry.submit'] }),
              phase({ phaseKey: 'archive' }),
            ],
          },
          f.principal,
        )
        yield* startBatch(f.tenant, batch.id, f.principal)

        // running: an actual change is one event and one counter move
        const changed = yield* assessment.updateBatch(
          f.tenant,
          batch.id,
          { name: 'Renamed again', reason: 'college asked' },
          f.principal,
        )
        // a no-op save moves nothing
        const noop = yield* assessment.updateBatch(
          f.tenant,
          batch.id,
          { name: 'Renamed again' },
          f.principal,
        )
        // and a plan change on an active batch is a config change too
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          {
            specs: plan.map((row) =>
              row.phaseKey === 'entry'
                ? { ...toSpec(row), permissionProfile: ['assessment.entry.create'] }
                : toSpec(row),
            ),
          },
          f.principal,
        )
        const events = rowsOf<{
          revision: number
          reason: string | null
          diff: Record<string, unknown>
        }>(
          yield* runSql(sql`
            select revision, reason, diff from batch_config_revisions
            where batch_id = ${batch.id} order by revision`),
        )
        const finished = yield* assessment.getBatch(f.tenant, batch.id, f.principal)
        return { drafted, changed, noop, events, finished }
      }),
    )
    const { drafted, changed, noop, events, finished } = ok(exit)
    expect(drafted.configRevision).toBe(0)
    expect(changed.configRevision).toBe(1)
    expect(noop.configRevision).toBe(1)
    expect(finished.configRevision).toBe(2)
    expect(events).toHaveLength(2)
    expect(events[0]!.reason).toBe('college asked')
    expect(Object.keys(events[0]!.diff)).toEqual(['name'])
    expect(Object.keys(events[1]!.diff)).toEqual(['phasePlan'])
  })

  // The zone is bound into AT TIME ZONE when a reviewer's day is counted, so
  // the database is the one whose reading counts. A name the platform
  // resolves and PostgreSQL does not used to be stored as given, and every
  // reviewer inbox of the round then answered 500.
  it('keeps a zone the database does not know off the batch', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('zones')
        const assessment = yield* Assessment
        const create = (timezone: string) =>
          assessment.createBatch(
            f.tenant,
            {
              name: `Zone ${timezone}`,
              materialRange: { start: '2026-03-01', end: '2026-09-01' },
              timezone,
              import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
            },
            f.principal,
          )
        const unknownAtCreate = yield* Effect.exit(create('US/Pacific-New'))
        const batch = yield* create('Etc/GMT-8')
        const unknownAtUpdate = yield* Effect.exit(
          assessment.updateBatch(f.tenant, batch.id, { timezone: 'SystemV/AST4' }, f.principal),
        )
        const moved = yield* assessment.updateBatch(
          f.tenant,
          batch.id,
          { timezone: 'UTC' },
          f.principal,
        )
        const created = rowsOf<{ name: string }>(
          yield* runSql(sql`select name from assessment_batches where tenant_id = ${f.tenant}`),
        )
        return { unknownAtCreate, unknownAtUpdate, moved, created, batch }
      }),
    )
    const { unknownAtCreate, unknownAtUpdate, moved, created, batch } = ok(exit)
    expect(tagOf(unknownAtCreate)).toBe('BAD_REQUEST')
    expect(tagOf(unknownAtUpdate)).toBe('BAD_REQUEST')
    expect(batch.timezone).toBe('Etc/GMT-8')
    expect(moved.timezone).toBe('UTC')
    expect(created.map((row) => row.name)).toEqual(['Zone Etc/GMT-8'])
  })

  it('changes a running batch time zone without moving its planned or actual stage instants', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('zone-change')
        const assessment = yield* Assessment
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Time zone change',
            timezone: 'Asia/Shanghai',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          {
            specs: [
              phase({ phaseKey: 'entry', permissionProfile: ['assessment.entry.submit'] }),
              phase({ phaseKey: 'review', permissionProfile: ['assessment.review.process'] }),
            ],
          },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        yield* assessment.advancePhase(f.tenant, batch.id, { to: plan[0]!.id }, f.principal)
        yield* assessment.schedulePhase(
          f.tenant,
          batch.id,
          plan[1]!.id,
          Date.now() + 86_400_000,
          f.principal,
        )
        const before = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        const changed = yield* assessment.updateBatch(
          f.tenant,
          batch.id,
          { timezone: 'America/New_York' },
          f.principal,
        )
        const after = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        return { before, changed, after }
      }),
    )
    const { before, changed, after } = ok(exit)
    expect(before[0]!.actualEntryAt).not.toBeNull()
    expect(before[1]!.plannedEntryAt).not.toBeNull()
    expect(changed.timezone).toBe('America/New_York')
    const boundaries = (plan: typeof before) =>
      plan.map(({ id, plannedEntryAt, actualEntryAt }) => ({ id, plannedEntryAt, actualEntryAt }))
    expect(boundaries(after)).toEqual(boundaries(before))
  })

  it('keeps the tenant timetable out of one unit administrator hands', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('template-reach')
        const assessment = yield* Assessment
        const mine = yield* assessment.createTemplate(
          f.tenant,
          { name: 'shared', phases: [phase({ phaseKey: 'entry' })] },
          f.principal,
        )

        // somebody who administers rounds in one part of the tree and
        // nowhere else
        const local = one<{ id: string }>(
          yield* runSql(sql`
            insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
            values (${f.tenant}, 'College head', ${f.teacherType}, ${f.gradeA}) returning id`),
        ).id
        const office = one<{ id: string }>(
          yield* runSql(sql`
            insert into roles (tenant_id, code, name, kind, status, permission_mode, anchor_mode)
            values (${f.tenant}, 'college', 'College', 'org', 'active', 'explicit', 'unrestricted')
            returning id`),
        ).id
        const manage = one<{ id: string }>(
          yield* runSql(sql`
            insert into permissions (code, plugin, name, target_kind)
            values ('assessment.batch.manage', 'assessment', 'manage', 'org-node')
            on conflict (code) do update set code = excluded.code returning id`),
        ).id
        yield* runSql(sql`
          insert into role_permissions (tenant_id, role_id, permission_id)
          values (${f.tenant}, ${office}, ${manage})`)
        yield* runSql(sql`
          insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
          values (${f.tenant}, ${local}, ${office}, ${f.gradeA}, 'subtree')`)
        const asLocal = { tenantId: f.tenant, userId: local, sessionId: 's' }

        const written = yield* Effect.exit(
          assessment.createTemplate(f.tenant, { name: 'theirs', phases: [] }, asLocal),
        )
        const removed = yield* Effect.exit(assessment.deleteTemplate(f.tenant, mine.id, asLocal))
        const still = yield* assessment.listTemplates(f.tenant, { limit: 50 }, f.principal)

        // and everything building a round of their own needs is still theirs
        // to read: the units they run, the kinds of people, the templates
        const units = (yield* assessment.scopeOptions(f.tenant, asLocal)).nodes
        const kinds = yield* assessment.userTypeOptions(f.tenant, asLocal)
        const offered = yield* assessment.listTemplates(f.tenant, { limit: 50 }, asLocal)
        const theirs = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Grade A round',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.gradeA], userTypeIds: [f.studentType] },
          },
          asLocal,
        )
        // somebody who runs no round anywhere is still refused
        const outsider = { tenantId: f.tenant, userId: f.t1, sessionId: 's' }
        const nobody = yield* Effect.exit(assessment.scopeOptions(f.tenant, outsider))
        return {
          written: tagOf(written),
          removed: tagOf(removed),
          names: still.map((row) => row.name),
          units: units.map((unit) => unit.id),
          kinds: kinds.length,
          offered: offered.map((row) => row.name),
          theirs: theirs.name,
          nobody: tagOf(nobody),
          gradeA: f.gradeA,
          gradeB: f.gradeB,
        }
      }),
    )
    const answer = ok(exit)
    // A template belongs to the tenant: no owner, no organizational scope,
    // and every round in the tenant can be built from it. Held-anywhere let
    // one college's administrator edit and delete what every other college
    // builds from.
    expect(answer.written).toBe('ACCESS_DENIED')
    expect(answer.removed).toBe('ACCESS_DENIED')
    expect(answer.names).toContain('shared')
    // Reading was caught in the same narrowing, which left every unit-level
    // administrator a new-batch form with nothing to choose from.
    expect(answer.units).toContain(answer.gradeA)
    expect(answer.units).not.toContain(answer.gradeB)
    expect(answer.kinds).toBeGreaterThan(0)
    expect(answer.offered).toContain('shared')
    expect(answer.theirs).toBe('Grade A round')
    expect(answer.nobody).toBe('ACCESS_DENIED')
  })

  it('holds templates to their structural rules and versions their edits', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('templates')
        const assessment = yield* Assessment
        const created = yield* assessment.createTemplate(
          f.tenant,
          {
            name: 'default',
            phases: [phase({ phaseKey: 'entry' }), phase({ phaseKey: 'archive' })],
          },
          f.principal,
        )
        const duplicate = yield* Effect.exit(
          assessment.createTemplate(f.tenant, { name: 'default', phases: [] }, f.principal),
        )
        // a template names business states, so a phase still needs a name
        const runaway = yield* Effect.exit(
          assessment.createTemplate(
            f.tenant,
            { name: 'runaway', phases: [phase({ phaseKey: 'entry', displayName: '  ' })] },
            f.principal,
          ),
        )
        // a tenant-level template cannot carry batch-local allowances
        const scoped = yield* Effect.exit(
          assessment.createTemplate(
            f.tenant,
            {
              name: 'scoped',
              phases: [
                phase({ phaseKey: 'entry', itemScope: [randomUUID()] }),
                phase({ phaseKey: 'archive' }),
              ],
            },
            f.principal,
          ),
        )
        const versioned = yield* assessment.updateTemplate(
          f.tenant,
          created.id,
          { phases: [phase({ phaseKey: 'archive' })] },
          f.principal,
        )
        return { created, duplicate, runaway, scoped, versioned }
      }),
    )
    const { created, duplicate, runaway, scoped, versioned } = ok(exit)
    expect(created.version).toBe(1)
    expect(tagOf(duplicate)).toBe('ASSESSMENT_TEMPLATE_CONFLICT')
    expect(tagOf(runaway)).toBe('ASSESSMENT_PLAN_INVALID')
    expect(tagOf(scoped)).toBe('ASSESSMENT_PLAN_INVALID')
    expect(versioned.version).toBe(2)
  })

  it('keeps timeline and phase templates apart', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('template-kinds')
        const assessment = yield* Assessment
        // a phase template is one phase's options: a name and a profile, no
        // times, no trigger of its own (manual by convention)
        const profile = yield* assessment.createTemplate(
          f.tenant,
          {
            name: 'entry defaults',
            kind: 'phase',
            phases: [phase({ phaseKey: 'entry', permissionProfile: ['assessment.entry.submit'] })],
          },
          f.principal,
        )
        const timed = yield* Effect.exit(
          assessment.createTemplate(
            f.tenant,
            {
              name: 'timed phase',
              kind: 'phase',
              phases: [
                phase({
                  phaseKey: 'entry',
                }),
                phase({ phaseKey: 'archive' }),
              ],
            },
            f.principal,
          ),
        )
        yield* assessment.createTemplate(
          f.tenant,
          { name: 'whole plan', phases: [phase({ phaseKey: 'archive' })] },
          f.principal,
        )
        // the timeline picker must not see phase templates, and vice versa
        const timelines = yield* assessment.listTemplates(
          f.tenant,
          { kind: 'timeline', limit: 10 },
          f.principal,
        )
        const profiles = yield* assessment.listTemplates(
          f.tenant,
          { kind: 'phase', limit: 10 },
          f.principal,
        )
        // a phase template is not a plan, so it cannot replace one
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'kinds',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class1], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        const misapplied = yield* Effect.exit(
          assessment.replacePlan(f.tenant, batch.id, { fromTemplateId: profile.id }, f.principal),
        )
        // the list search matches a name substring, pushed into the query
        yield* assessment.createBatch(
          f.tenant,
          {
            name: 'unrelated spring round',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.class3], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        const searched = yield* assessment.listBatches(
          f.tenant,
          { q: 'kind', limit: 10 },
          f.principal,
        )
        // the count answers the same filter as the page, which is what makes
        // "page 2 of 5" true rather than decorative
        const searchedTotal = yield* assessment.countBatches(f.tenant, { q: 'kind' }, f.principal)
        const allTotal = yield* assessment.countBatches(f.tenant, {}, f.principal)
        return {
          profile,
          timed,
          timelines,
          profiles,
          misapplied,
          searched,
          searchedTotal,
          allTotal,
        }
      }),
    )
    const { profile, timed, timelines, profiles, misapplied, searched, searchedTotal, allTotal } =
      ok(exit)
    expect(profile.kind).toBe('phase')
    const timedReasons = reasonsOf(timed).flatMap(
      (entry) =>
        (entry.error as { refusals?: readonly { reason: string }[] } | undefined)?.refusals ?? [],
    )
    expect(timedReasons.map((entry) => entry.reason)).toContain('phase-template-shape')
    expect(timelines.map((row) => row.name)).toEqual(['whole plan'])
    expect(profiles.map((row) => row.name)).toEqual(['entry defaults'])
    const misappliedReasons = reasonsOf(misapplied).flatMap(
      (entry) =>
        (entry.error as { refusals?: readonly { reason: string }[] } | undefined)?.refusals ?? [],
    )
    expect(misappliedReasons.map((entry) => entry.reason)).toContain('template-not-a-timeline')
    expect(searched.map((row) => row.name)).toEqual(['kinds'])
    expect(searchedTotal).toBe(1)
    expect(allTotal).toBe(2)
  })
})
