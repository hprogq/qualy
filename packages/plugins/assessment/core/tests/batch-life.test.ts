import { Deferred, Effect, Exit, Fiber } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { transaction } from '@qualy/plugin-database/server'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { render } from '@qualy/text'
import { Assessment } from '../src/server/index.ts'
import { batchesAtNode, batchesInMove } from '../src/server/node-usage.ts'
import { HOUR, phase, refusal, rowsOf, seed, tagOf, toSpec } from './support/batches.ts'
import { startBatch } from './support/lifecycle.ts'
import { ok, one, reasonsOf, run } from './support/round.ts'
import { schedulePhase } from '../src/testkit.ts'

// A round begun, archived and opened again, and what is written down of it.

describe.runIf(postgresAvailable).concurrent('the life of a round', () => {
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
        return yield* schedulePhase(f.tenant, batch.id, plan[0]!.id, Date.now() + HOUR, f.principal)
      }),
    )
    expect(tagOf(exit)).toBe('ASSESSMENT_BATCH_NO_PARTICIPANTS')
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
        yield* schedulePhase(f.tenant, batch.id, plan[0]!.id, Date.now() + HOUR, f.principal)
        const committed = {
          status: (yield* assessment.getBatch(f.tenant, batch.id, f.principal)).status,
          roster: yield* rosterSize(),
        }

        // and a batch that has started cannot be deleted... except this one
        // never actually entered a phase, so withdrawing releases the promise
        const whileCommitted = yield* Effect.exit(
          assessment.deleteBatch(f.tenant, batch.id, f.principal),
        )
        yield* schedulePhase(f.tenant, batch.id, plan[0]!.id, null, f.principal)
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
        yield* schedulePhase(f.tenant, batch.id, plan[0]!.id, Date.now() + HOUR, f.principal)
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
        const added = yield* assessment.addParticipants(
          f.tenant,
          batch.id,
          { userIds: [f.s1] },
          f.principal,
        )
        const imported = yield* assessment.addParticipants(
          f.tenant,
          batch.id,
          { units: [{ unitId: f.class2, whole: true }], userTypeIds: [f.studentType] },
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
          schedulePhase(f.tenant, batch.id, plan[0]!.id, Date.now() + HOUR, f.principal),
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
            assessment.addParticipants(f.tenant, batch.id, { userIds: [f.s3] }, other),
          ),
          // and the owner can still fill their own round
          filledByOwner: yield* Effect.exit(
            assessment.addParticipants(f.tenant, batch.id, { userIds: [f.s1] }, mine),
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
        yield* schedulePhase(f.tenant, batch.id, plan[0]!.id, Date.now() + HOUR, f.principal)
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

  // A unit is binned under the tenant's lock after asking, under it, what
  // stands there. A round created meanwhile read its units before that lock
  // and anchored itself to one the delete had already found empty.
  it('says which rounds under way notice units that move', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('moving')
        const assessment = yield* Assessment
        const round = (name: string, orgNodeIds: string[]) =>
          assessment.createBatch(
            f.tenant,
            {
              name,
              materialRange: { start: '2026-03-01', end: '2026-09-01' },
              import: { orgNodeIds, userTypeIds: [f.studentType] },
            },
            f.principal,
          )
        yield* round('Here', [f.class1])
        yield* round('Elsewhere', [f.class3])
        const old = yield* round('Closed', [f.class1])
        yield* runSql(sql`
          update assessment_batches set status = 'archived' where id = ${old.id}`)
        const reporter = yield* batchesInMove.bind
        // the grade over the class: whoever is under what moves goes with it
        const [moving] = yield* reporter(f.tenant, { nodeIds: [f.gradeA], toParentId: f.gradeB })
        const nobody = yield* runSql<{ id: string }>(sql`
          insert into org_nodes (tenant_id, org_type_id, parent_id, name, path, depth)
          values (${f.tenant}, ${f.classType}, ${f.gradeB}, 'Bare', 'r.b.bare', 2) returning id`)
        const none = yield* reporter(f.tenant, {
          nodeIds: [nobody.rows[0]!.id],
          toParentId: f.gradeA,
        })
        return {
          names: moving?.lines[0]?.names.map((name) => render(name, { locale: 'en-US' })),
          none,
        }
      }),
    )
    expect(ok(exit)).toEqual({ names: ['Here'], none: [] })
  })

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
        yield* schedulePhase(f.tenant, batch.id, plan[1]!.id, Date.now() + 86_400_000, f.principal)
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
})
