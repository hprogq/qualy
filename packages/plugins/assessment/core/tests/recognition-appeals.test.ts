import { Effect, Exit } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import { gradedScoring } from './support/catalogs.ts'
import { recordItem, REVIEW_OPEN } from './support/determinations.ts'
import {
  carrying,
  decideReviewAtCurrentStage,
  determined,
  errorOf,
  ok,
  one,
  refusalOf,
  run,
  runningBatch,
  saidOf,
  seed,
  type Seeded,
  THREE_DAYS,
} from './support/round.ts'

// A determination contested, and what a new round starts from.

describe.runIf(postgresAvailable)('a determination under appeal', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-recognition')
  }, 120_000)
  afterAll(async () => {
    await db.dispose()
  })

  interface RecognitionRow {
    id: string
    entryId: string
    values: Record<string, unknown>
    source: string
    supersedesId: string | null
    reviewInstanceId: string | null
    reviewEventId: string | null
    itemRevisionId: string
    createdBy: string | null
  }

  const recognitionsOf = (entryId: string) =>
    Effect.map(
      runSql(sql`
        select r.id as "id", r.entry_id as "entryId", r.values as "values", r.source as "source",
               r.supersedes_id as "supersedesId", r.review_instance_id as "reviewInstanceId",
               r.review_event_id as "reviewEventId", r.item_revision_id as "itemRevisionId",
               r.created_by as "createdBy", v.scoring_config as "scoringConfig"
        from entry_recognitions r join assessment_item_revisions v on v.id = r.item_revision_id
        where r.entry_id = ${entryId} order by r.created_at`),
      // the values by what each of them determines, under the version that asked for them
      (result) =>
        (result as { rows: (RecognitionRow & { scoringConfig: unknown })[] }).rows.map(
          ({ scoringConfig, ...row }): RecognitionRow => ({
            ...row,
            values: saidOf({ currentRevision: { scoringConfig } }, row.values),
          }),
        ),
    )

  const pointerOf = (entryId: string) =>
    Effect.map(
      runSql(sql`select current_recognition_id as "id" from entries where id = ${entryId}`),
      (result) => one<{ id: string | null }>(result).id,
    )

  // Where the next reviewer starts from.
  //
  // A round that re-read the student's claim would quietly undo every
  // correction made below it: the whole reason a claim reaches an appeal is
  // that somebody disagreed with what it was recognised as. These two use a
  // question whose score actually depends on the determination - national
  // pays 10.00, provincial pays 4.00 - because with the empty determination
  // production has today, "carried forward" and "read off the filing again"
  // are the same object and neither test would fail.

  const at = (f: Seeded, id: string) => ({
    id,
    selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
    quorum: { type: 'any' },
  })

  const graded = (f: Seeded) =>
    runningBatch(f, {
      profile: [...REVIEW_OPEN, 'assessment.entry.appeal'],
      scoring: gradedScoring,
      stages: [at(f, 'class')],
      // an appeal needs somewhere to be heard
      escalation: [at(f, 'dept')],
    })

  /** the claim as filed: the student says it was a national award */
  const claimed = (f: Seeded, g: { item: { id: string } }, participantId: string) =>
    Effect.gen(function* () {
      const assessment = yield* Assessment
      const as = f.principal(f.s1)
      const entry = yield* assessment.createEntry(
        f.t,
        { itemId: g.item.id, participantId, payload: { 'claimed-level-slot': 'national' } },
        as,
      )
      const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', as)
      return { entryId: entry.id, instanceId: sent.currentReviewInstanceId! }
    })

  it('opens an appeal on the determination it contests, not on the claim', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-appeal')
          const assessment = yield* Assessment
          const g = yield* graded(f)
          const { entryId, instanceId } = yield* claimed(f, g, g.p1)
          // the first reviewer corrects the level down
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              decision: 'approve',
              comment: 'checked',
              recognition: {
                values: determined(g.item, { level: 'provincial' }),
                reason: '证书落款为省级主办单位',
              },
            },
            f.principal(f.reviewer),
          )
          const appealed = yield* assessment.appealEntry(
            f.t,
            entryId,
            { reason: '主办单位为全国学会' },
            f.principal(f.s1),
          )
          // the appeal reviewer confirms exactly what they were shown - no
          // reason given, so if the seed were the filing's claim instead of
          // the correction, this would be a contradiction and refused
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            appealed.id,
            {
              decision: 'approve',
              comment: 'upheld',
              recognition: { values: determined(g.item, { level: 'provincial' }) },
            },
            f.principal(f.reviewer),
          )
          return { rows: yield* recognitionsOf(entryId), pointer: yield* pointerOf(entryId) }
        }),
      ),
    )

    expect(result.rows).toHaveLength(2)
    const [corrected, upheld] = result.rows
    expect(corrected!.values).toEqual({ level: 'provincial' })
    // the appeal upheld the correction it was opened against; re-reading the
    // filing would have handed back 'national' and silently overturned it
    expect(upheld!.values).toEqual({ level: 'provincial' })
    expect(upheld!.supersedesId).toBe(corrected!.id)
    expect(result.pointer).toBe(upheld!.id)
  })

  it('carries a determination across a round the administrator re-routed', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-reroute')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          // two steps, so the first reviewer's word does not end the round:
          // the round is still open, holding a determination, when the
          // administrator moves it
          const g = yield* runningBatch(f, {
            profile: [...REVIEW_OPEN, 'assessment.entry.appeal'],
            scoring: gradedScoring,
            stages: [at(f, 'n1'), at(f, 'n2')],
          })
          const { entryId, instanceId } = yield* claimed(f, g, g.p1)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              decision: 'approve',
              comment: 'checked',
              recognition: {
                values: determined(g.item, { level: 'provincial' }),
                reason: '证书落款为省级主办单位',
              },
            },
            f.principal(f.reviewer),
          )
          // the administrator renames the second step, which moves every
          // open round onto the new chain
          const swapped = {
            entryChannels: ['participant'] as const,
            formConfig: { files: {} },
            scoringConfig: carrying(g.item, gradedScoring),
            reviewPolicy: {
              normal: { stages: [at(f, 'n1'), at(f, 'n2-renamed')] },
              escalation: { stages: [] },
            },
          }
          const asked = yield* Effect.exit(
            assessment.updateItem(f.t, g.item.id, { config: swapped }, admin),
          )
          const report = errorOf<{ impactToken: string }>(asked)!
          yield* assessment.updateItem(
            f.t,
            g.item.id,
            {
              config: swapped,
              reason: '改环节名',
              effects: {
                impactToken: report.impactToken,
                review: {
                  open: 'reroute-all',
                  missingCurrentStage: 'refuse',
                  landing: 'route-start',
                },
              },
            },
            admin,
          )
          const rerouted = one<{ id: string; origin: string }>(
            yield* runSql(sql`
              select id, origin from review_instances
              where entry_id = ${entryId} and state = 'active'`),
          )
          // the round starts over on the new chain; both steps confirm the
          // inherited correction, reasonless - a wrong seed would make this
          // a contradiction and refuse it
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            rerouted.id,
            {
              decision: 'approve',
              comment: 'first step',
              recognition: { values: determined(g.item, { level: 'provincial' }) },
            },
            f.principal(f.reviewer),
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            rerouted.id,
            {
              decision: 'approve',
              comment: 'second step',
              recognition: { values: determined(g.item, { level: 'provincial' }) },
            },
            f.principal(f.reviewer),
          )
          return { origin: rerouted.origin, rows: yield* recognitionsOf(entryId) }
        }),
      ),
    )

    expect(result.origin).toBe('reroute')
    expect(result.rows).toHaveLength(1)
    // the student's filing says national and the round restarted on a new
    // chain, but a reviewer had already determined provincial in the round
    // this one replaced - renaming a step is not a reason to unmake that
    expect(result.rows[0]!.values).toEqual({ level: 'provincial' })
  })

  it('hands an appeal exactly what the office determined, and nothing else', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-appeal-record')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, {
            profile: [...REVIEW_OPEN, 'assessment.entry.appeal'],
          })
          const item = yield* recordItem(f, g.batch.id, { scoring: gradedScoring })
          // the filing claims national; the office, who is the author of the
          // determination, writes it down as provincial
          const entry = yield* assessment.createEntry(
            f.t,
            {
              itemId: item.id,
              participantId: g.p1,
              payload: { 'claimed-level-slot': 'national' },
              note: '登记表第 14 页',
              recognition: { values: determined(item, { level: 'provincial' }) },
            },
            f.principal(f.recorder),
          )
          yield* assessment.appealEntry(
            f.t,
            entry.id,
            { reason: '主办单位为全国学会' },
            f.principal(f.s1),
          )
          // the appeal reviewer confirms what they were shown, reasonless:
          // if the seed were the filing's claim rather than the office's
          // word, this would be a contradiction and refused
          const round = one<{ id: string }>(
            yield* runSql(
              sql`select id from review_instances where entry_id = ${entry.id} and state = 'active'`,
            ),
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            round.id,
            {
              decision: 'approve',
              comment: 'upheld',
              recognition: { values: determined(item, { level: 'provincial' }) },
            },
            f.principal(f.reviewer),
          )
          return { rows: yield* recognitionsOf(entry.id) }
        }),
      ),
    )

    expect(result.rows).toHaveLength(2)
    // upholding inherits the determination under appeal - the one the round
    // wrote down as contested - not the filing's own claim. Re-reading the
    // material would hand back 'national' and quietly overturn the office.
    expect(result.rows[0]!.values).toEqual({ level: 'provincial' })
    expect(result.rows[1]!.values).toEqual({ level: 'provincial' })
    expect(result.rows[1]!.source).toBe('review')
  })

  it("does not carry an old filing's determination onto new material through an appeal", async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-appeal-refiled')
          const assessment = yield* Assessment
          const g = yield* graded(f)
          const { entryId, instanceId } = yield* claimed(f, g, g.p1)
          // the first filing is determined provincial and approved
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              decision: 'approve',
              comment: 'checked',
              recognition: {
                values: determined(g.item, { level: 'provincial' }),
                reason: '证书落款为省级主办单位',
              },
            },
            f.principal(f.reviewer),
          )
          // sent back; new material filed and rejected without determining
          yield* assessment.interveneOnEntry(
            f.t,
            entryId,
            { kind: 'return-for-revision', reason: '请补交原件', within: THREE_DAYS },
            f.principal(f.admin),
          )
          yield* assessment.appendEntryRevision(
            f.t,
            entryId,
            { payload: { 'claimed-level-slot': 'national' } },
            f.principal(f.s1),
          )
          yield* assessment.setEntryStatus(f.t, entryId, 'in_review', f.principal(f.s1))
          const second = one<{ id: string }>(
            yield* runSql(
              sql`select id from review_instances where entry_id = ${entryId} and state = 'active'`,
            ),
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            second.id,
            { decision: 'reject', comment: '仍有疑问' },
            f.principal(f.reviewer),
          )
          // the student contests the rejection of the NEW material
          const appealed = yield* assessment.appealEntry(
            f.t,
            entryId,
            { reason: '原件已附上' },
            f.principal(f.s1),
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            appealed.id,
            {
              decision: 'approve',
              comment: 'the original checks out',
              recognition: { values: determined(g.item, { level: 'national' }) },
            },
            f.principal(f.reviewer),
          )
          return { rows: yield* recognitionsOf(entryId) }
        }),
      ),
    )

    // The contested rejection determined nothing, and the determination the
    // claim still points at was made about the OLD filing. Inheriting it
    // would write the old material's conclusion onto the new; the seed falls
    // through to the new filing instead.
    const latest = result.rows[result.rows.length - 1]!
    expect(latest.values).toEqual({ level: 'national' })
  })

  it('closes the appeal a withdrawn record was carrying', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-void-round')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, {
            profile: [...REVIEW_OPEN, 'assessment.entry.appeal'],
          })
          const item = yield* recordItem(f, g.batch.id)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: g.p1, payload: {}, note: '违纪记录' },
            f.principal(f.recorder),
          )
          const appealed = yield* assessment.appealEntry(
            f.t,
            entry.id,
            { reason: '当天我在校外实习' },
            f.principal(f.s1),
          )
          // the office withdraws the record while the appeal is open
          const voided = yield* assessment.interveneOnEntry(
            f.t,
            entry.id,
            { kind: 'void', reason: '经复核，记录有误' },
            f.principal(f.admin),
          )
          // and the round closed with it: a reviewer arriving late finds a
          // concluded round, not a live queue item about a withdrawn fact
          const decided = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              appealed.id,
              { decision: 'approve', comment: 'too late' },
              f.principal(f.reviewer),
            ),
          )
          return {
            status: voided.status,
            round: one<{ state: string; outcome: string | null }>(
              yield* runSql(
                sql`select state, outcome from review_instances where id = ${appealed.id}`,
              ),
            ),
            pointer: one<{ current: string | null }>(
              yield* runSql(
                sql`select current_review_instance_id as current from entries where id = ${entry.id}`,
              ),
            ).current,
            decided,
          }
        }),
      ),
    )

    expect(result.status).toBe('voided')
    expect(result.round).toEqual({ state: 'completed', outcome: 'cancelled' })
    expect(result.pointer).toBeNull()
    expect(Exit.isFailure(result.decided)).toBe(true)
  })

  it('keeps what an appeal contests across a re-route', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-appeal-rerouted')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, {
            profile: [...REVIEW_OPEN, 'assessment.entry.appeal'],
          })
          const item = yield* recordItem(f, g.batch.id, { scoring: gradedScoring })
          const entry = yield* assessment.createEntry(
            f.t,
            {
              itemId: item.id,
              participantId: g.p1,
              payload: { 'claimed-level-slot': 'national' },
              note: '登记表第 14 页',
              recognition: { values: determined(item, { level: 'provincial' }) },
            },
            f.principal(f.recorder),
          )
          yield* assessment.appealEntry(
            f.t,
            entry.id,
            { reason: '主办单位为全国学会' },
            f.principal(f.s1),
          )
          // the administrator renames the appeal step, which moves the open
          // appeal onto a new chain
          const renamed = {
            entryChannels: ['administrative'] as const,
            formConfig: {},
            scoringConfig: carrying(item, gradedScoring),
            reviewPolicy: {
              normal: {
                stages: [
                  {
                    id: 's1',
                    selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                    quorum: { type: 'any' },
                  },
                ],
              },
              escalation: {
                stages: [
                  {
                    id: 'appeal-2',
                    selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                    quorum: { type: 'any' },
                  },
                ],
              },
            },
          }
          const asked = yield* Effect.exit(
            assessment.updateItem(f.t, item.id, { config: renamed, reason: '改环节名' }, admin),
          )
          const report = errorOf<{ impactToken: string }>(asked)!
          yield* assessment.updateItem(
            f.t,
            item.id,
            {
              config: renamed,
              reason: '改环节名',
              effects: {
                impactToken: report.impactToken,
                review: {
                  open: 'reroute-all',
                  missingCurrentStage: 'refuse',
                  landing: 'route-start',
                },
              },
            },
            admin,
          )
          const moved = one<{ id: string; appealed_recognition_id: string | null }>(
            yield* runSql(sql`
              select id, appealed_recognition_id from review_instances
              where entry_id = ${entry.id} and state = 'active'`),
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            moved.id,
            {
              decision: 'approve',
              comment: 'upheld',
              recognition: { values: determined(item, { level: 'provincial' }) },
            },
            f.principal(f.reviewer),
          )
          return { moved, rows: yield* recognitionsOf(entry.id) }
        }),
      ),
    )

    // the pointer travelled with the round, and upholding on the new chain
    // still inherits the office's determination rather than the filing's
    // claim
    expect(result.moved.appealed_recognition_id).not.toBeNull()
    const latest = result.rows[result.rows.length - 1]!
    expect(latest.values).toEqual({ level: 'provincial' })
  })

  it('goes on counting a deduction while its appeal is argued', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-appeal-scores')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, {
            profile: [...REVIEW_OPEN, 'assessment.entry.appeal'],
            stages: [at(f, 'class')],
            escalation: [at(f, 'dept')],
          })
          const item = yield* recordItem(f, g.batch.id)
          yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: g.p1, payload: {}, note: '违纪记录' },
            f.principal(f.recorder),
          )
          const asSubject = f.principal(f.s1)
          const settled = (yield* assessment.getMyResult(f.t, g.batch.id, asSubject)).total

          const entry = one<{ id: string }>(
            yield* runSql(sql`select id from entries
                               where tenant_id = ${f.t} and item_id = ${item.id}`),
          ).id
          yield* assessment.appealEntry(f.t, entry, { reason: '当天我在校外实习' }, asSubject)
          const during = (yield* assessment.getMyResult(f.t, g.batch.id, asSubject)).total
          const status = one<{ status: string }>(
            yield* runSql(sql`select status from entries where id = ${entry}`),
          ).status
          return { settled, during, status }
        }),
      ),
    )
    // §32.21: a round is a reconsideration of a settled decision, not a
    // withdrawal of it, and the 「分数悬置」 reading is void. Moving the
    // entry out of `approved` made contesting a deduction the way to make
    // the deduction stop counting for as long as the argument lasted.
    expect(result.status).toBe('approved')
    expect(result.during).toBe(result.settled)
    // and it is a real deduction, not two zeroes agreeing
    expect(result.settled).not.toBe('0')
  })

  it("keeps a recorded fact out of its subject's hands, and open to their argument", async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-admin-boundary')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, {
            profile: [
              ...REVIEW_OPEN,
              'assessment.entry.appeal',
              'assessment.entry.abandon',
              // the phase a student files in: what makes the editing doors a
              // real question rather than one the plan closes anyway
              'assessment.entry.edit',
              'assessment.entry.submit',
            ],
            stages: [at(f, 'class')],
            escalation: [at(f, 'dept')],
          })
          const item = yield* recordItem(f, g.batch.id)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: g.p1, payload: {}, note: '违纪记录' },
            f.principal(f.recorder),
          )
          const asSubject = f.principal(f.s1)
          // the student cannot make the office's deduction stop counting
          const abandoned = yield* Effect.exit(
            assessment.setEntryStatus(f.t, entry.id, 'voided', asSubject),
          )
          const card = yield* Effect.map(assessment.getEntry(f.t, entry.id, asSubject), (view) => ({
            abandon: view.capabilities.abandon.state,
            appeal: view.capabilities.appeal.state,
            // nor rewrite it: correcting an administrative fact is voiding
            // it, and the write has always said so
            edit: view.capabilities.edit.state,
          }))
          // but they can say they disagree with it, which is the whole point
          const appealed = yield* assessment.appealEntry(
            f.t,
            entry.id,
            { reason: '当天我在校外实习' },
            asSubject,
          )
          const round = one<{
            origin: string
            appealed_instance_id: string | null
            appealed_recognition_id: string | null
          }>(
            yield* runSql(sql`
              select origin, appealed_instance_id, appealed_recognition_id
              from review_instances where id = ${appealed.id}`),
          )
          // the appeal is heard and the office's finding is overturned, so
          // the fact ends up `rejected` - the one state an administrative
          // entry reaches where the ordinary editing doors look open
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            appealed.id,
            { decision: 'reject', comment: '不予更正' },
            f.principal(f.reviewer),
          )
          const afterAppeal = yield* Effect.map(
            assessment.getEntry(f.t, entry.id, asSubject),
            (view) => ({
              status: view.status,
              edit: view.capabilities.edit.state,
              submit: view.capabilities.submit.state,
            }),
          )
          return {
            abandoned,
            card,
            round,
            afterAppeal,
            recognitionId: yield* pointerOf(entry.id),
            status: (yield* assessment.getEntry(f.t, entry.id, asSubject)).status,
          }
        }),
      ),
    )

    // a penalty the office recorded is not the student's to delete
    expect(refusalOf(result.abandoned)?.reason).toBe('entry-not-abandonable')
    expect(result.card.abandon).toBe('hidden')
    expect(result.card.edit).toBe('hidden')
    // and the appeal names the determination itself: there is no round that
    // made it, which is exactly why the old door could not be opened here
    expect(result.card.appeal).toBe('available')
    expect(result.round.origin).toBe('appeal')
    expect(result.round.appealed_instance_id).toBeNull()
    expect(result.round.appealed_recognition_id).toBe(result.recognitionId)
    // and the deduction goes on counting while it is argued about: a round
    // is a reconsideration of a settled decision, not a withdrawal of it
    // (§32.21, which voids the 「分数悬置」 reading in as many words). Moving
    // it here made appealing a penalty the way to make the penalty stop.
    expect(result.status).toBe('rejected')
    // and once it lands there, the subject is offered neither of the doors
    // the write has always refused them: rewriting the office's own finding,
    // or re-filing it as their own claim
    expect(result.afterAppeal.status).toBe('rejected')
    expect(result.afterAppeal.edit).toBe('hidden')
    expect(result.afterAppeal.submit).toBe('hidden')
  })
})
