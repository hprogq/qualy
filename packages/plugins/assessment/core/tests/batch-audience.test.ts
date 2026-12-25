import { randomUUID } from 'node:crypto'
import { Effect, Exit } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { participantEvents } from '../src/roster/db.ts'
import { Assessment } from '../src/server/index.ts'
import { HOUR, phase, refusal, rowsOf, seed, tagOf, toSpec } from './support/batches.ts'
import { ok, one, run } from './support/round.ts'

// Who sees a round, and what a stage opens to whom.

describe.runIf(postgresAvailable).concurrent('who a round is open to', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-service')
  })

  afterAll(async () => {
    await db?.dispose()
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
        yield* assessment.removeParticipants(
          f.tenant,
          batch.id,
          { whom: { participantIds: [mine.id] }, reason: 'transferred out' },
          f.principal,
        )
        const outside = yield* Effect.forEach(codes, (code) =>
          assessment.authorizeEntryAction(student, code, batch.id),
        )
        const whileOut = yield* assessment.listBatches(f.tenant, { limit: 20 }, student)
        const readWhileOut = yield* Effect.exit(assessment.getBatch(f.tenant, batch.id, student))
        // and back on the list, the entitlements come back with the membership
        yield* assessment.readmitParticipants(
          f.tenant,
          batch.id,
          { participantIds: [mine.id] },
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
            assessment.addParticipants(f.tenant, batch.id, { userIds: [f.s1] }, theirs),
          ),
          // the tenant's own administrator can still pick it up and repair it
          seenByTenant: yield* assessment.listBatches(f.tenant, { limit: 20 }, f.principal),
          repaired: yield* Effect.exit(
            assessment.addParticipants(f.tenant, batch.id, { userIds: [f.s1] }, f.principal),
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
})
