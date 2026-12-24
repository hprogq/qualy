import { randomUUID } from 'node:crypto'
import { Effect, Exit } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import { HOUR, phase, rowsOf, seed, tagOf, toSpec } from './support/batches.ts'
import { startBatch } from './support/lifecycle.ts'
import { ok, one, reasonsOf, run } from './support/round.ts'

// The plan of a round: its stages, their times and the templates they come from.

describe.runIf(postgresAvailable).concurrent('the plan of a round', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-service')
  })

  afterAll(async () => {
    await db?.dispose()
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
