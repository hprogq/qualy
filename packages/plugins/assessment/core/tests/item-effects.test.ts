import { randomUUID } from 'node:crypto'
import { Effect, Exit } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import { rewritableHistory } from './support/history.ts'
import { draftBatch, recordedConfig, seed, studentConfig, tagOf } from './support/item-saves.ts'
import { errorOf, ok, one, run, withoutDeadlines } from './support/round.ts'

// What a save of the configuration does to claims already filed.

describe.runIf(postgresAvailable)('what a save disturbs', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-item-config')
    await rewritableHistory(db)
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('hands back what a save would disturb, and carries out the answer', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-compat')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          yield* withoutDeadlines(assessment, f.tenant, batch.id, f.principal)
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
          yield* withoutDeadlines(assessment, f.tenant, batch.id, f.principal)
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
              (tenant_id, item_id, revision_no, entry_channels, form_config, scoring_config, scoring_plan, review_policy, display_config, created_by)
            select tenant_id, ${ghostItem}, 1, entry_channels, '{}', scoring_config, scoring_plan, review_policy, display_config, created_by
              from assessment_item_revisions where id = ${item.currentRevision!.id}`)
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
})
