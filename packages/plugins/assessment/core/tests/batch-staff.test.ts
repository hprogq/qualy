import { randomUUID } from 'node:crypto'
import { Effect, Exit } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { Assessment } from '../src/server/index.ts'
import { HOUR, phase, rowsOf, seed, tagOf } from './support/batches.ts'
import { ok, one, reasonsOf, run } from './support/round.ts'

// The staff of a round: what they may be given there, and who appoints whom.

describe.runIf(postgresAvailable).concurrent('what staff may be given in a round', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-service')
  })

  afterAll(async () => {
    await db?.dispose()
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
        // what a batch accepted before the code left the catalog: the
        // canonical administrator carried it in beside the rest, and the
        // appointment carried nothing else
        yield* runSql(sql`
          insert into batch_access_source_permissions (tenant_id, source_id, permission_code)
          values (${f.tenant}, ${adminSource.id}, 'assessment.entry.proxy')`)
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
               and sp.permission_code = 'assessment.entry.proxy'`),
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
    expect(kept).toEqual(['assessment.entry.proxy', 'assessment.entry.proxy'])
    expect(appointment.revoked).toBe(false)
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
})

describe.runIf(postgresAvailable).concurrent('the staff a round appoints', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-service')
  })

  afterAll(async () => {
    await db?.dispose()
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
        yield* person('Zoe')
        yield* person('Ada')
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
})
