import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, lineageBefore, postgresAvailable } from '@qualy/plugin-database/testkit'
import { MIGRATIONS_FOLDER, runMigrations } from '@qualy/plugin-database/migrator'
import { PRESET_REASONS, readReasons, type ReviewReason } from '../src/review/reasons.ts'

// What the migrations that carry data do to a database that has some.
//
// Replaying the lineage into an empty database proves nothing about them:
// each is given the shape it upgrades from, with rows in it, and only then
// runs.

/** the rows every round needs before a claim can be reviewed in it, in the shape of the first migration */
const roundBefore = async (db: Awaited<ReturnType<typeof createTestContext>>) => {
  const id = async (text: string, params: readonly unknown[] = []) =>
    (await db.row<{ id: string }>(`${text} returning id`, params)).id
  const tenant = await id(`insert into tenants (slug, name) values ('upgrade', 'Upgrade')`)
  const orgType = await id(`insert into org_types (tenant_id, name) values ($1, 'Class')`, [tenant])
  const node = await id(
    `insert into org_nodes (tenant_id, org_type_id, name, path) values ($1, $2, 'Class 1', 'c1')`,
    [tenant, orgType],
  )
  const userType = await id(
    `insert into user_types (tenant_id, code, name, placement_mode) values ($1, 'member', 'Member', 'unrestricted')`,
    [tenant],
  )
  const user = await id(
    `insert into users (tenant_id, display_name, user_type_id, primary_org_node_id) values ($1, 'Somebody', $2, $3)`,
    [tenant, userType, node],
  )

  /** a round with these reasons, and one claim of its own to review */
  const round = async (reasons: unknown) => {
    const batch = await id(
      `insert into assessment_batches (tenant_id, name, material_range, review_reasons)
       values ($1, 'Round', daterange('2026-03-01', '2026-09-01'), $2::jsonb)`,
      [tenant, JSON.stringify(reasons)],
    )
    const participant = await id(
      `insert into batch_participants
         (tenant_id, batch_id, user_id, assessment_anchor_node_id, anchor_path, anchor_lineage, user_type_id)
       values ($1, $2, $3, $4, 'c1', '[]', $5)`,
      [tenant, batch, user, node, userType],
    )
    const group = await id(
      `insert into score_groups (tenant_id, batch_id, name) values ($1, $2, 'Section')`,
      [tenant, batch],
    )
    const item = await id(
      `insert into assessment_items (tenant_id, batch_id, item_type, title, score_group_id, status)
       values ($1, $2, 'evidence', 'Question', $3, 'active')`,
      [tenant, batch, group],
    )
    const revision = await id(
      `insert into assessment_item_revisions
         (tenant_id, item_id, revision_no, entry_channels, form_config, scoring_config, scoring_plan,
          review_policy, display_config, created_by)
       values ($1, $2, 1, '["participant"]', '{}', '{}', '{}', '{}', '{}', $3)`,
      [tenant, item, user],
    )
    /** one review of a claim, with what was said in it */
    const reviewed = async (
      said: readonly { kind: string; reason: string | null }[],
      ballots: readonly (string | null)[] = [],
    ) => {
      const entry = await id(
        `insert into entries (tenant_id, batch_id, item_id, participant_id, source)
         values ($1, $2, $3, $4, 'self')`,
        [tenant, batch, item, participant],
      )
      const filing = await id(
        `insert into entry_revisions
           (tenant_id, entry_id, item_id, item_revision_id, revision_no, payload, actor_id, subject_id, source)
         values ($1, $2, $3, $4, 1, '{}', $5, $5, 'self')`,
        [tenant, entry, item, revision, user],
      )
      const instance = await id(
        `insert into review_instances
           (tenant_id, entry_id, revision_id, round_no, origin, initiator, policy_revision_id,
            recognition_revision_id, effective_policy, current_stage_id, current_role_ids,
            current_node_id, current_node_path)
         values ($1, $2, $3, 1, 'initial', 'participant', $4, $4, '{}', 'first', '{}', $5, 'c1')`,
        [tenant, entry, filing, revision, node],
      )
      for (const { kind, reason } of said) {
        await db.query(
          `insert into review_events (tenant_id, review_instance_id, kind, actor_id, reason)
           values ($1, $2, $3, $4, $5)`,
          [tenant, instance, kind, user, reason],
        )
      }
      if (ballots.length === 0) return
      const panel = await id(
        `insert into review_panels (tenant_id, review_instance_id, route, stage_id, seat_count)
         values ($1, $2, 'escalation', 'first', $3)`,
        [tenant, instance, ballots.length],
      )
      for (const [at, reason] of ballots.entries()) {
        const seat = await id(
          `insert into review_panel_assignments (tenant_id, panel_id, seat_no, user_id, ended_at, ended_reason)
           values ($1, $2, $3, $4, now(), 'eligibility-lost')`,
          [tenant, panel, at + 1, user],
        )
        await db.query(
          `insert into review_votes (tenant_id, panel_id, assignment_id, voter_user_id, decision, reason)
           values ($1, $2, $3, $4, $5, $6)`,
          [tenant, panel, seat, user, reason === null ? 'approve' : 'reject', reason],
        )
      }
    }
    return { batch, reviewed }
  }
  return { tenant, node, user, round }
}

describe.runIf(postgresAvailable)('the reasons of a round, told by an identity', () => {
  const TARGET = '20261225061836_review-reason-identity.sql'
  let db: Awaited<ReturnType<typeof createTestContext>>
  /** the rounds as they stood, by what is asked of each */
  const rounds: Record<string, string> = {}

  beforeAll(async () => {
    db = await createTestContext('reason-identity', {
      migrationsFolder: lineageBefore(TARGET, 'reason-identity'),
    })
    const { round } = await roundBefore(db)
    // as every round was made: the product's words, in its order
    const words = (list: readonly ReviewReason[]) => list.map((one) => one.label)
    const asMade = {
      reject: words(PRESET_REASONS.reject),
      escalate: words(PRESET_REASONS.escalate),
    }
    const untouched = await round(asMade)
    rounds['untouched'] = untouched.batch

    // one an administrator kept: two taken out, one of them the open one, one
    // added, and one more that was used and then taken out again
    const kept = await round({
      reject: ['申报信息不完整', '未加盖公章', '与已有申报重复'],
      escalate: ['材料真实性存疑', '其他原因'],
    })
    rounds['kept'] = kept.batch
    await kept.reviewed([
      { kind: 'submitted', reason: null },
      { kind: 'escalated', reason: '材料真实性存疑' },
      { kind: 'opinion-rejected', reason: '未加盖公章' },
      { kind: 'rejected', reason: '不符合评选办法' },
    ])
    await kept.reviewed([{ kind: 'rejected', reason: '与已有申报重复' }], ['未加盖公章', null])

    const never = await round({})
    rounds['never set'] = never.batch
    await db.query(`update assessment_batches set updated_at = '2026-01-01'`)

    const { applied } = await runMigrations(db.url, { folder: MIGRATIONS_FOLDER, entities: [] })
    expect(applied).toBeGreaterThan(0)
  })
  afterAll(async () => {
    await db?.dispose()
  })

  const reasonsOf = async (batch: string) =>
    readReasons(
      (
        await db.row<{ review_reasons: unknown }>(
          `select review_reasons from assessment_batches where id = $1`,
          [batch],
        )
      ).review_reasons,
    )

  it('makes the words a round was made with the product’s own reasons', async () => {
    expect(await reasonsOf(rounds['untouched']!)).toEqual(PRESET_REASONS)
    // a round whose lists were never written had nothing taken out of them
    expect(await reasonsOf(rounds['never set']!)).toEqual(PRESET_REASONS)
  })

  it('keeps what an administrator chose, and whatever a reviewer used', async () => {
    const { reject, escalate } = await reasonsOf(rounds['kept']!)
    const shown = (list: readonly ReviewReason[]) =>
      list.map((one) => [one.kind, one.label, one.enabled])
    expect(shown(reject)).toEqual([
      ['preset', '申报信息不完整', true],
      ['preset', '证明材料无法清晰辨识', false],
      ['preset', '申报内容与证明材料不一致', false],
      ['preset', '现有材料不足以支持申报内容', false],
      ['preset', '不符合本项认定条件', false],
      ['preset', '相关时间不在有效范围内', false],
      ['preset', '与已有申报重复', true],
      // the open one is always there, though this round had taken it out
      ['preset', '其他原因', true],
      ['custom', '未加盖公章', true],
      ['custom', '不符合评选办法', false],
    ])
    expect(shown(escalate)).toEqual([
      ['preset', '材料真实性存疑', true],
      ['preset', '认定标准存在争议', false],
      ['preset', '超出当前审核范围', false],
      ['preset', '其他原因', true],
    ])
    const own = reject.filter((one) => one.kind === 'custom').map((one) => one.id)
    expect(new Set(own).size).toBe(own.length)
  })

  it('writes the identity beside every reason given, and leaves the words', async () => {
    const { reject } = await reasonsOf(rounds['kept']!)
    const own = new Map(reject.map((one) => [one.label, one.id]))
    const said = await db.query<{ kind: string; reason: string | null; reason_id: string | null }>(
      `select re.kind, re.reason, re.reason_id from review_events re order by re.id`,
    )
    expect(said.rows).toEqual([
      { kind: 'submitted', reason: null, reason_id: null },
      { kind: 'escalated', reason: '材料真实性存疑', reason_id: 'authenticity' },
      { kind: 'opinion-rejected', reason: '未加盖公章', reason_id: own.get('未加盖公章') },
      { kind: 'rejected', reason: '不符合评选办法', reason_id: own.get('不符合评选办法') },
      { kind: 'rejected', reason: '与已有申报重复', reason_id: 'duplicate' },
    ])
    const ballots = await db.query<{ reason: string | null; reason_id: string | null }>(
      `select reason, reason_id from review_votes order by id`,
    )
    expect(ballots.rows).toEqual([
      { reason: '未加盖公章', reason_id: own.get('未加盖公章') },
      { reason: null, reason_id: null },
    ])
  })

  it('leaves the record of what was said as closed as it was', async () => {
    for (const table of ['review_events', 'review_votes']) {
      await expect(db.query(`update ${table} set reason_id = 'other'`)).rejects.toThrow(
        /history is not rewritten/,
      )
    }
  })
})

describe.runIf(postgresAvailable)('what a role had lost after a round accepted it', () => {
  const TARGET = '20261225193617_access-handling.sql'
  let db: Awaited<ReturnType<typeof createTestContext>>
  let withdrawn: readonly { role: string; code: string; by: string | null }[] = []

  beforeAll(async () => {
    db = await createTestContext('access-handling', {
      migrationsFolder: lineageBefore(TARGET, 'access-handling'),
    })
    const { tenant, node, user, round } = await roundBefore(db)
    const id = async (text: string, params: readonly unknown[]) =>
      (await db.row<{ id: string }>(`${text} returning id`, params)).id
    const { batch } = await round({})
    const codes = ['assessment.review.process', 'assessment.review.reopen']
    for (const code of codes) {
      await db.query(
        `insert into permissions (code, plugin, name, target_kind)
         values ($1, 'assessment', $1, 'tenant')
         on conflict (code) do nothing`,
        [code],
      )
    }
    /** a role that carries these, held by somebody and taken on by the round with both */
    const role = async (code: string, status: string, carries: readonly string[]) => {
      const roleId = await id(
        `insert into roles (tenant_id, code, name, kind, status, anchor_mode)
         values ($1, $2, $2, 'org', $3, 'allow-list')`,
        [tenant, code, status],
      )
      for (const one of carries) {
        await db.query(
          `insert into role_permissions (tenant_id, role_id, permission_id)
           select $1, $2, id from permissions where code = $3`,
          [tenant, roleId, one],
        )
      }
      const grant = await id(
        `insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
         values ($1, $2, $3, $4, 'self')`,
        [tenant, user, roleId, node],
      )
      const source = await id(
        `insert into batch_access_sources (tenant_id, batch_id, role_assignment_id, subject_id, origin)
         values ($1, $2, $3, $4, 'inherited')`,
        [tenant, batch, grant, user],
      )
      for (const one of codes) {
        await db.query(
          `insert into batch_access_source_permissions (tenant_id, source_id, permission_code)
           values ($1, $2, $3)`,
          [tenant, source, one],
        )
      }
    }
    await role('whole', 'active', codes)
    await role('less', 'active', ['assessment.review.process'])
    await role('closed', 'disabled', codes)
    await runMigrations(db.url, { folder: MIGRATIONS_FOLDER, entities: [] })
    withdrawn = (
      await db.query<(typeof withdrawn)[number]>(
        `select r.code as role, w.permission_code as code, w.withdrawn_by as by
         from role_permission_withdrawals w join roles r on r.id = w.role_id
        order by r.code, w.permission_code`,
      )
    ).rows
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('is written down as withdrawn, and what stands is not', () => {
    expect(withdrawn).toEqual([
      { role: 'closed', code: 'assessment.review.process', by: null },
      { role: 'closed', code: 'assessment.review.reopen', by: null },
      { role: 'less', code: 'assessment.review.reopen', by: null },
    ])
  })
})
