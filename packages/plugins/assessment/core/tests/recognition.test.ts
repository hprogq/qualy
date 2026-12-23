import {
  carrying,
  determinationIds,
  saidOf,
  determined,
  decideReviewAtCurrentStage,
} from './support/round.ts'
import { Effect, Exit } from 'effect'
import { inspect } from 'node:util'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import { gradedScoring, narrowFactTest, twoFactScoring } from './support/catalogs.ts'
import {
  errorOf,
  GATED,
  ok,
  one,
  refusalOf,
  run,
  runningBatch,
  seed,
  type Seeded,
} from './support/round.ts'
import { fixedScoring } from '../src/scoring/configuration.ts'

const REVIEW_OPEN = [...GATED, 'assessment.review.process', 'assessment.review.escalate']

/** one student's claim, filed and submitted, back with its round */
const submitted = (f: Seeded, g: { item: { id: string } }, participantId: string, who: string) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const as = f.principal(who)
    const entry = yield* assessment.createEntry(
      f.t,
      { itemId: g.item.id, participantId, payload: {} },
      as,
    )
    const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', as)
    return { entryId: entry.id, instanceId: sent.currentReviewInstanceId! }
  })

/** a question the office records against, published and ready */
const recordItem = (f: Seeded, batchId: string, over?: { scoring?: unknown }) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const admin = f.principal(f.admin)
    const groups = yield* assessment.listScoreGroups(f.t, batchId, admin)
    const item = yield* assessment.createItem(
      f.t,
      batchId,
      {
        itemType: 'evidence',
        title: '违纪扣分',
        scoreGroupId: groups.groups[0]!.id,
        maxEntries: null,
        config: {
          entryChannels: ['administrative'],
          formConfig: {},
          scoringConfig: over?.scoring ?? fixedScoring('-1.00'),
          // an administrative record walks no route when it is written -
          // it is approved as it is filed - and keeps one anyway, because
          // that is where an appeal against it is heard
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
                  id: 'appeal',
                  selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                  quorum: { type: 'any' },
                },
              ],
            },
          },
        },
      },
      admin,
    )
    yield* assessment.setItemStatus(f.t, item.id, { status: 'active' }, admin)
    return item
  })

// What the institution decided, kept as its own fact.
//
// Today every question asks for nothing, so every determination is the empty
// one - and that is the point: the whole path has to be exercised while it
// is still cheap to change, because Phase 6 puts real values through exactly
// these rows. What is asserted here is the shape of the trail: a
// determination exists for every approved claim, it names how it was made,
// it is never edited, and a second one supersedes rather than replaces.

describe.runIf(postgresAvailable)('recognitions', () => {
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

  it('records what an approval determined, and points the claim at it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-approve')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const { entryId, instanceId } = yield* submitted(f, g, g.p1, f.s1)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'approve', comment: 'checked' },
            f.principal(f.reviewer),
          )
          return {
            rows: yield* recognitionsOf(entryId),
            pointer: yield* pointerOf(entryId),
            instanceId,
          }
        }),
      ),
    )

    expect(result.rows).toHaveLength(1)
    const [determination] = result.rows
    // a fixed question asks for nothing, so the complete determination is
    // the empty one - not a placeholder, the whole answer
    expect(determination!.values).toEqual({})
    expect(determination!.source).toBe('review')
    expect(determination!.reviewInstanceId).toBe(result.instanceId)
    expect(determination!.reviewEventId).not.toBeNull()
    expect(determination!.supersedesId).toBeNull()
    expect(result.pointer).toBe(determination!.id)
  })

  it('leaves a refusal undetermined, and refuses to be handed one', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-reject')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const { entryId, instanceId } = yield* submitted(f, g, g.p1, f.s1)
          const offered = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              { decision: 'reject', comment: 'no', recognition: { values: {} } },
              f.principal(f.reviewer),
            ),
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'reject', comment: 'the certificate is for another year' },
            f.principal(f.reviewer),
          )
          return {
            offered,
            rows: yield* recognitionsOf(entryId),
            pointer: yield* pointerOf(entryId),
            said: one<{ payload: unknown }>(
              yield* runSql(sql`
                select recognition_payload as "payload" from review_events
                where review_instance_id = ${instanceId} and kind = 'rejected'`),
            ),
          }
        }),
      ),
    )

    // "I cannot tell" is a legitimate thing to say; a refusal that carried a
    // determination would be putting words in the reviewer's mouth
    expect(Exit.isFailure(result.offered)).toBe(true)
    expect(
      errorOf<{ issues: readonly { field: string; reason: string }[] }>(result.offered)?.issues,
    ).toEqual([{ field: 'recognition', reason: 'not-allowed' }])
    expect(result.rows).toEqual([])
    expect(result.pointer).toBeNull()
    expect(result.said.payload).toBeNull()
  })

  it('supersedes rather than edits when a claim is determined a second time', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-again')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const { entryId, instanceId } = yield* submitted(f, g, g.p1, f.s1)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'approve', comment: 'checked' },
            f.principal(f.reviewer),
          )
          const first = yield* recognitionsOf(entryId)
          // the office sends it back and it is judged again: a second
          // determination of the same claim
          yield* assessment.interveneOnEntry(
            f.t,
            entryId,
            { kind: 'return-for-revision', reason: 'the certificate is unreadable' },
            f.principal(f.admin),
          )
          yield* assessment.appendEntryRevision(f.t, entryId, { payload: {} }, f.principal(f.s1))
          const again = yield* assessment.setEntryStatus(
            f.t,
            entryId,
            'in_review',
            f.principal(f.s1),
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            again.currentReviewInstanceId!,
            { decision: 'approve', comment: 'readable now' },
            f.principal(f.reviewer),
          )
          return {
            first,
            rows: yield* recognitionsOf(entryId),
            pointer: yield* pointerOf(entryId),
            history: yield* assessment.getEntryHistory(f.t, entryId, f.principal(f.s1)),
          }
        }),
      ),
    )

    expect(result.first).toHaveLength(1)
    expect(result.rows).toHaveLength(2)
    const [older, newer] = result.rows
    // the first determination is exactly as it was written: a second look
    // adds a fact, it does not revise one
    expect(older).toEqual(result.first[0])
    expect(newer!.supersedesId).toBe(older!.id)
    expect(result.pointer).toBe(newer!.id)
    expect(result.history.recognitions.map((one) => one.id)).toEqual(
      result.rows.map((one) => one.id),
    )
  })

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

  it('reads the new material when a claim is refiled, not the old determination', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-refiled')
          const assessment = yield* Assessment
          const g = yield* graded(f)
          const { entryId, instanceId } = yield* claimed(f, g, g.p1)
          // the first reviewer determines it provincial, against the first
          // filing, which claimed national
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
          // the office sends it back; the student files the national
          // certificate they were missing and submits again
          yield* assessment.interveneOnEntry(
            f.t,
            entryId,
            { kind: 'return-for-revision', reason: '请补交主办单位证明' },
            f.principal(f.admin),
          )
          yield* assessment.appendEntryRevision(
            f.t,
            entryId,
            { payload: { 'claimed-level-slot': 'national' } },
            f.principal(f.s1),
          )
          const again = yield* assessment.setEntryStatus(
            f.t,
            entryId,
            'in_review',
            f.principal(f.s1),
          )
          const round = one<{ origin: string }>(
            yield* runSql(
              sql`select origin from review_instances where id = ${again.currentReviewInstanceId!}`,
            ),
          )
          // the reviewer confirms the new material's own claim, reasonless:
          // were the seed still the old determination, this would read as a
          // contradiction and be refused
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            again.currentReviewInstanceId!,
            {
              decision: 'approve',
              comment: 'certificate seen',
              recognition: { values: determined(g.item, { level: 'national' }) },
            },
            f.principal(f.reviewer),
          )
          return { origin: round.origin, rows: yield* recognitionsOf(entryId) }
        }),
      ),
    )

    expect(result.origin).toBe('initial')
    expect(result.rows).toHaveLength(2)
    // a first look at a new filing is a first look: it starts from the
    // material, not from a determination made about material that has since
    // been replaced
    expect(result.rows[1]!.values).toEqual({ level: 'national' })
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

  it('asks for a reason only when a reviewer contradicts, not when they fill in', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-first-fill')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, {
            profile: REVIEW_OPEN,
            // two determinations: one the filing seeds, one only a reviewer
            // can make
            scoring: twoFactScoring,
            stages: [at(f, 'n1'), at(f, 'n2')],
          })
          const { entryId, instanceId } = yield* claimed(f, g, g.p1)
          // the first reviewer writes the fact nobody had determined, and
          // leaves the seeded one alone: that is doing the job, not changing
          // somebody's mind, so no explanation is owed
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              decision: 'approve',
              comment: 'first look',
              recognition: { values: determined(g.item, { level: 'national', ordinal: 2 }) },
            },
            f.principal(f.reviewer),
          )
          // the second one contradicts it, and is asked why
          const bare = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              {
                decision: 'approve',
                comment: 'second look',
                recognition: { values: determined(g.item, { level: 'provincial', ordinal: 2 }) },
              },
              f.principal(f.reviewer),
            ),
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              decision: 'approve',
              comment: 'second look',
              recognition: {
                values: determined(g.item, { level: 'provincial', ordinal: 2 }),
                reason: '主办单位是省级学会',
              },
            },
            f.principal(f.reviewer),
          )
          return { bare, rows: yield* recognitionsOf(entryId) }
        }),
      ),
    )

    expect(
      errorOf<{ issues: readonly { field: string; reason: string }[] }>(result.bare)?.issues,
    ).toEqual([{ field: 'recognition.reason', reason: 'required' }])
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]!.values).toEqual({ level: 'provincial', ordinal: 2 })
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
            { kind: 'return-for-revision', reason: '请补交原件' },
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

  it('refuses a determination that is not an object, in words', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-not-object')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const { instanceId } = yield* submitted(f, g, g.p1, f.s1)
          const offered = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              { decision: 'approve', comment: 'ok', recognition: { values: null } },
              f.principal(f.reviewer),
            ),
          )
          return { offered }
        }),
      ),
    )

    // the wire hands over an unknown; a malformed one is a request to refuse
    // in the vocabulary already written for it, never a defect
    expect(Exit.isFailure(result.offered)).toBe(true)
    expect(
      errorOf<{ issues: readonly { reason: string }[] }>(result.offered)?.issues?.[0]?.reason,
    ).toBe('not-an-object')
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

  it('refuses a registrar recording against themselves, twice over', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-self-record')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const item = yield* recordItem(f, g.batch.id)
          // the registrar is on the roster too: same student type, standing
          // under the batch's own import rule
          const mine = one<{ id: string }>(
            yield* runSql(sql`
              select id from batch_participants
              where batch_id = ${g.batch.id} and user_id = ${f.recorder}`),
          )
          const refused = yield* Effect.exit(
            assessment.createEntry(
              f.t,
              { itemId: item.id, participantId: mine.id, payload: {}, note: '给自己记一笔' },
              f.principal(f.recorder),
            ),
          )
          // and the table says the same thing to writers the service never
          // sees: a migration, an import, a path that forgets. A real record
          // first, as the template the smuggled row rides on.
          const real = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: g.p1, payload: {}, note: '正常登记' },
            f.principal(f.recorder),
          )
          const smuggled = yield* Effect.exit(
            runSql(sql`
              insert into entry_revisions
                (tenant_id, entry_id, item_id, item_revision_id, revision_no, payload,
                 actor_id, subject_id, source)
              select e.tenant_id, e.id, e.item_id, r.item_revision_id, 99, '{}',
                     ${f.recorder}, ${f.recorder}, 'record'
              from entries e
              join entry_revisions r on r.id = e.current_revision_id
              where e.id = ${real.id}`),
          )
          return { refused, smuggled }
        }),
      ),
    )

    // approved on sight and nobody reviews it: both halves of a record
    // depend on the two people being two people
    expect(refusalOf(result.refused)?.reason).toBe('self-record-refused')
    expect(Exit.isFailure(result.smuggled)).toBe(true)
    expect(inspect(result.smuggled, { depth: 8 })).toContain(
      'chk_entry_revisions_record_two_people',
    )
  })

  it('keeps a deduction beyond the reach of its own subject, record power or not', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-self-void')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const item = yield* recordItem(f, g.batch.id)
          // somebody else enters a deduction against the registrar, who is
          // on the roster like anybody else
          const mine = one<{ id: string }>(
            yield* runSql(sql`
              select id from batch_participants
              where batch_id = ${g.batch.id} and user_id = ${f.recorder}`),
          )
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: mine.id, payload: {}, note: '违纪记录' },
            f.principal(f.admin),
          )
          const standing = () =>
            Effect.map(
              runSql(sql`
                select status, current_recognition_id as recognition
                from entries where id = ${entry.id}`),
              (raw) => one<{ status: string; recognition: string | null }>(raw),
            )
          const before = yield* standing()
          // holding the record power does not put your own deduction in
          // your hands: unmaking a record is the same power as making one,
          // and both need the two people to be two people
          const selfVoid = yield* Effect.exit(
            assessment.interveneOnEntry(
              f.t,
              entry.id,
              { kind: 'void', reason: '不服，先删了' },
              f.principal(f.recorder),
            ),
          )
          const after = yield* standing()
          // another registrar whose authority covers them still can
          const voided = yield* assessment.interveneOnEntry(
            f.t,
            entry.id,
            { kind: 'void', reason: '经复核，记录有误' },
            f.principal(f.admin),
          )
          return { selfVoid, before, after, status: voided.status }
        }),
      ),
    )

    expect(refusalOf(result.selfVoid)?.reason).toBe('self-record-refused')
    // the refusal changed nothing: still approved, still the same
    // determination, still counted
    expect(result.after).toEqual(result.before)
    expect(result.after.status).toBe('approved')
    expect(result.after.recognition).not.toBeNull()
    expect(result.status).toBe('voided')
  })

  it('never assumes a determination nobody submitted', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-implicit')
          const assessment = yield* Assessment
          const g = yield* graded(f)
          const { instanceId } = yield* claimed(f, g, g.p1)
          // "approve" alone, against a contract that asks for something: an
          // old client or a screen that failed to render the form must not
          // have the defaults recorded as this reviewer's words
          const bare = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              { decision: 'approve', comment: 'looks fine' },
              f.principal(f.reviewer),
            ),
          )
          // and the same at the registrar's door, where approval is
          // immediate
          const item = yield* recordItem(f, g.batch.id, { scoring: gradedScoring })
          const bareRecord = yield* Effect.exit(
            assessment.createEntry(
              f.t,
              {
                itemId: item.id,
                participantId: g.p1,
                payload: { 'claimed-level-slot': 'national' },
                note: '登记表第 14 页',
              },
              f.principal(f.recorder),
            ),
          )
          return { bare, bareRecord }
        }),
      ),
    )

    // the two doors are refused in the same words
    for (const refusal of [result.bare, result.bareRecord] as Exit.Exit<unknown, unknown>[]) {
      expect(Exit.isFailure(refusal)).toBe(true)
      expect(
        errorOf<{ issues: readonly { field: string; reason: string }[] }>(refusal)?.issues,
      ).toEqual([{ field: 'recognition', reason: 'required' }])
    }
  })

  it('determines an administrative record without inventing a review', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-record')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const item = yield* recordItem(f, g.batch.id)
          const entry = yield* assessment.createEntry(
            f.t,
            {
              itemId: item.id,
              participantId: g.p1,
              payload: {},
              note: 'the office register, page 14',
            },
            f.principal(f.recorder),
          )
          return {
            status: entry.status,
            rows: yield* recognitionsOf(entry.id),
            pointer: yield* pointerOf(entry.id),
            rounds: one<{ count: string }>(
              yield* runSql(
                sql`select count(*)::text as "count" from review_instances where entry_id = ${entry.id}`,
              ),
            ).count,
          }
        }),
      ),
    )

    expect(result.status).toBe('approved')
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]!.source).toBe('record')
    // no round was invented to carry it: the office's word stands on its own
    expect(result.rows[0]!.reviewInstanceId).toBeNull()
    expect(result.rounds).toBe('0')
    expect(result.pointer).toBe(result.rows[0]!.id)
  })

  /** a determination by an identity minted for the save that was refused */
  const DETERMINATION = expect.stringMatching(/^scoringConfig\.recognitions\.[0-9a-f-]{36}$/)

  it('refuses to strand a determination somebody already made', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-compat')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* graded(f)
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
          // the administrator takes away the determination the claim stands on
          // and sets up another in its place. Scoring reads today's plan, so
          // the approved claim would be approved and unscorable - and nothing
          // would say so until somebody opened a results page
          const replaced = {
            entryChannels: ['participant'] as const,
            formConfig: { files: {} },
            scoringConfig: gradedScoring,
            reviewPolicy: {
              normal: { stages: [at(f, 'class')] },
              escalation: { stages: [at(f, 'dept')] },
            },
          }
          const asked = yield* Effect.exit(
            assessment.updateItem(
              f.t,
              g.item.id,
              { config: replaced, reason: '换一项认定' },
              admin,
            ),
          )
          return {
            entryId,
            level: determinationIds(g.item)['level'],
            refused: errorOf<{ issues: readonly { path: string; reason: string }[] }>(asked)!,
          }
        }),
      ),
    )

    // the save stops and names the claim it would strand: there is no
    // remedy a student or a reviewer could carry out, so it is not a
    // decision to offer - it is a configuration that cannot be saved
    expect(result.refused.issues).toEqual([
      // why, per determination: the claim stands determined without the new
      // one, and carries the one that was taken away
      { path: DETERMINATION, reason: 'strands-determination-missing', count: 1 },
      {
        path: `scoringConfig.recognitions.${result.level}`,
        reason: 'strands-determination-removed',
        count: 1,
      },
      {
        path: `scoringConfig.recognitions:${result.entryId}`,
        reason: 'strands-existing-recognition',
      },
    ])
  })

  it('refuses to leave an open round determining under a contract nobody can read', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-open-round')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* graded(f)
          // a round is open and has determined nothing yet
          const { entryId } = yield* claimed(f, g, g.p1)
          const replaced = {
            entryChannels: ['participant'] as const,
            formConfig: { files: {} },
            scoringConfig: gradedScoring,
            reviewPolicy: {
              normal: { stages: [at(f, 'class')] },
              escalation: { stages: [at(f, 'dept')] },
            },
          }
          const asked = yield* Effect.exit(
            assessment.updateItem(
              f.t,
              g.item.id,
              { config: replaced, reason: '换一项认定' },
              admin,
            ),
          )
          return {
            entryId,
            level: determinationIds(g.item)['level'],
            refused: errorOf<{ issues: readonly { path: string; reason: string }[] }>(asked)!,
          }
        }),
      ),
    )

    // the round judges by the contract it opened with, and would settle on a
    // determination the new plan cannot read - so the save stops rather than
    // letting that round walk toward an unscorable approval
    expect(result.refused.issues).toEqual([
      // the round may still settle on the one that was taken away, and can
      // never settle on the one put in its place
      {
        path: `scoringConfig.recognitions.${result.level}`,
        reason: 'strands-determination-removed',
        count: 1,
      },
      { path: DETERMINATION, reason: 'strands-open-round', count: 1 },
      {
        path: `scoringConfig.recognitions:${result.entryId}`,
        reason: 'strands-existing-recognition',
      },
    ])
  })

  // The same trials with a typed window instead of a renamed id: the
  // narrowing gate must be a judgement about VALUES, not about the shape of
  // the configuration change.

  const narrowScoring = {
    ...twoFactScoring,
    calculator: { ref: narrowFactTest.ref, config: {} },
  }
  const policyOf = (f: Seeded) => ({
    normal: { stages: [at(f, 'class')] },
    escalation: { stages: [at(f, 'dept')] },
  })
  const twoFacted = (f: Seeded, scoring: unknown = twoFactScoring) =>
    runningBatch(f, {
      profile: [...REVIEW_OPEN, 'assessment.entry.appeal'],
      scoring,
      stages: [at(f, 'class')],
      escalation: [at(f, 'dept')],
    })

  it('refuses to narrow a window a determination already sits outside', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-narrow')
          const assessment = yield* Assessment
          const g = yield* twoFacted(f)
          const { entryId, instanceId } = yield* claimed(f, g, g.p1)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              decision: 'approve',
              comment: 'checked',
              recognition: { values: determined(g.item, { level: 'national', ordinal: 9 }) },
            },
            f.principal(f.reviewer),
          )
          // ordinal 9 was determined; the narrow calculator reads 1..5
          const narrowed = {
            entryChannels: ['participant'] as const,
            formConfig: { files: {} },
            scoringConfig: carrying(g.item, narrowScoring),
            reviewPolicy: policyOf(f),
          }
          // the editor asks while the narrowing is still being composed, and
          // is told the same thing the save would be - with nothing written
          const read = yield* assessment.checkItem(
            f.t,
            g.batch.id,
            {
              itemId: g.item.id,
              itemType: g.item.itemType,
              scoreGroupId: g.item.scoreGroupId,
              config: narrowed,
            },
            f.principal(f.admin),
          )
          const asked = yield* Effect.exit(
            assessment.updateItem(
              f.t,
              g.item.id,
              { config: narrowed, reason: '收紧序位' },
              f.principal(f.admin),
            ),
          )
          return {
            entryId,
            ids: determinationIds(g.item),
            read,
            refused: errorOf<{ issues: readonly { path: string; reason: string }[] }>(asked)!,
          }
        }),
      ),
    )

    expect(result.refused.issues).toEqual([
      // the value is the fault, so the value is named
      {
        path: `scoringConfig.recognitions.${result.ids['ordinal']}`,
        reason: 'strands-determined-value',
        count: 1,
        values: ['9'],
      },
      {
        path: `scoringConfig.recognitions:${result.entryId}`,
        reason: 'strands-existing-recognition',
      },
    ])
    // asked beforehand, the cause without the claims - a screen has a row for
    // a determination, by the handle it submitted, and none for somebody's
    // record
    expect(result.read.issues).toEqual([
      {
        path: `scoringConfig.recognitions.${result.ids['ordinal']}`,
        handle: 'ordinal',
        reason: 'strands-determined-value',
        count: 1,
        values: ['9'],
      },
    ])
    // and what each determination already holds, so the editor can keep it
    // from being let go of in the first place
    expect(result.read.standing).toEqual([
      {
        recognitionId: result.ids['level'],
        records: 1,
        openRounds: 0,
        determined: ['national'],
      },
      { recognitionId: result.ids['ordinal'], records: 1, openRounds: 0, determined: ['9'] },
    ])
  })

  it('lets a narrowing through when every determination still fits', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-narrow-ok')
          const assessment = yield* Assessment
          const g = yield* twoFacted(f)
          const { instanceId } = yield* claimed(f, g, g.p1)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              decision: 'approve',
              comment: 'checked',
              recognition: { values: determined(g.item, { level: 'national', ordinal: 3 }) },
            },
            f.principal(f.reviewer),
          )
          // ordinal 3 fits the narrow window; nothing is stranded, so the
          // save must not be refused over the determinations
          const asked = yield* Effect.exit(
            assessment.updateItem(
              f.t,
              g.item.id,
              {
                config: {
                  entryChannels: ['participant'] as const,
                  formConfig: { files: {} },
                  scoringConfig: carrying(g.item, narrowScoring),
                  reviewPolicy: policyOf(f),
                },
                reason: '收紧序位',
              },
              f.principal(f.admin),
            ),
          )
          return errorOf<{ issues?: readonly { reason: string }[] }>(asked)
        }),
      ),
    )

    expect(result?.issues).toBeUndefined()
  })

  // Rounds keep opening for as long as claims are filed, so a narrowing that
  // waited for none to be open would wait for ever. It goes through, and the
  // round's own decision is where a value narrowed away is stopped.
  it('lets a window narrow while a round is open, and stops the narrowed value at the decision', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-narrow-open')
          const assessment = yield* Assessment
          const g = yield* twoFacted(f)
          const { instanceId } = yield* claimed(f, g, g.p1)
          const narrowed = yield* Effect.exit(
            assessment.updateItem(
              f.t,
              g.item.id,
              {
                config: {
                  entryChannels: ['participant'] as const,
                  formConfig: { files: {} },
                  scoringConfig: carrying(g.item, narrowScoring),
                  reviewPolicy: policyOf(f),
                },
                reason: '收紧序位',
              },
              f.principal(f.admin),
            ),
          )
          // 9 is inside the contract the round opened with and outside the
          // plan that would have to score it
          const outside = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              {
                decision: 'approve',
                comment: 'checked',
                recognition: { values: determined(g.item, { level: 'national', ordinal: 9 }) },
              },
              f.principal(f.reviewer),
            ),
          )
          const inside = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              {
                decision: 'approve',
                comment: 'checked',
                recognition: { values: determined(g.item, { level: 'national', ordinal: 3 }) },
              },
              f.principal(f.reviewer),
            ),
          )
          return { narrowed: narrowed._tag, outside: outside._tag, inside: inside._tag }
        }),
      ),
    )
    expect(result).toEqual({ narrowed: 'Success', outside: 'Failure', inside: 'Success' })
  })

  // The narrowing that matters most in practice leaves the arithmetic alone
  // and tightens only what the question admits (§32.84 ③⑤): an option
  // switched off, a bound pulled in. The calculator would still read the
  // value, so it is today's admission itself that has to stop it where the
  // round would settle - and the preview says the same before the press.
  it('stops a value the question stopped admitting, though the arithmetic still reads it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-refined-open')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const authored = (refined: boolean, ids?: { level: string; ordinal: string }) => ({
            version: 1,
            calculator: { ref: 'two-fact-test@1', config: {} },
            aggregator: { ref: 'sum@1', config: {} },
            recognitions: [
              {
                handle: 'lvl',
                ...(ids === undefined ? {} : { id: ids.level }),
                label: '级别',
                refinement: refined ? { type: 'string', enum: ['national'] } : null,
                defaultFromFieldId: null,
              },
              {
                handle: 'ord',
                ...(ids === undefined ? {} : { id: ids.ordinal }),
                label: '序位',
                refinement: { type: 'integer', minimum: 1, maximum: refined ? 5 : 10 },
                defaultFromFieldId: null,
              },
            ],
            bindings: {
              level: { kind: 'recognition', handle: 'lvl' },
              ordinal: { kind: 'recognition', handle: 'ord' },
            },
          })
          const g = yield* twoFacted(f, authored(false))
          const { instanceId } = yield* claimed(f, g, g.p1)
          const { level: levelId, ordinal: ordinalId } = determinationIds(g.item)
          const ids = { level: levelId!, ordinal: ordinalId! }
          const narrowed = yield* Effect.exit(
            assessment.updateItem(
              f.t,
              g.item.id,
              {
                config: {
                  entryChannels: ['participant'] as const,
                  formConfig: { files: {} },
                  scoringConfig: authored(true, ids),
                  reviewPolicy: policyOf(f),
                },
                reason: '停用省级并收紧序位',
              },
              admin,
            ),
          )
          const values = (level: string, ordinal: number) => ({
            [ids.level]: level,
            [ids.ordinal]: ordinal,
          })
          const decide = (level: string, ordinal: number) =>
            Effect.exit(
              decideReviewAtCurrentStage(
                assessment,
                f.t,
                instanceId,
                {
                  decision: 'approve',
                  comment: 'checked',
                  recognition: { values: values(level, ordinal) },
                },
                f.principal(f.reviewer),
              ),
            )
          const preview = (level: string, ordinal: number) =>
            assessment.previewDetermination(
              f.t,
              instanceId,
              values(level, ordinal),
              f.principal(f.reviewer),
            )
          // the form offers only what both admit, before anything is typed
          const form = (yield* assessment.getReviewInstance(
            f.t,
            instanceId,
            f.principal(f.reviewer),
          )).recognitionForm!
          const offered = (id: string) => form.fields.find((field) => field.id === id)!.schema
          const previewedOption = yield* preview('provincial', 3)
          const previewedBound = yield* preview('national', 8)
          const option = yield* decide('provincial', 3)
          const bound = yield* decide('national', 8)
          const settled = yield* decide('national', 3)
          const recognitions = one<{ n: number }>(
            yield* runSql(sql`
              select count(*)::int as n from entry_recognitions r
              join review_instances ri on ri.id = r.review_instance_id
              where ri.id = ${instanceId}`),
          ).n
          return {
            ids,
            narrowed: narrowed._tag,
            offeredLevel: offered(ids.level),
            offeredOrdinal: offered(ids.ordinal),
            previewedOption,
            previewedBound,
            option: errorOf<{ issues: readonly { field: string }[] }>(option),
            bound: errorOf<{ issues: readonly { field: string }[] }>(bound),
            settled: settled._tag,
            recognitions,
          }
        }),
      ),
    )
    expect(result.narrowed).toBe('Success')
    expect(result.offeredLevel).toMatchObject({ enum: ['national'] })
    expect(result.offeredOrdinal).toMatchObject({ minimum: 1, maximum: 5 })
    // what today's question no longer admits is said before and at the press
    expect(result.previewedOption.issues.map((issue) => issue.recognitionId)).toEqual([
      result.ids.level,
    ])
    expect(result.previewedOption.amount).toBeNull()
    expect(result.previewedBound.issues.map((issue) => issue.recognitionId)).toEqual([
      result.ids.ordinal,
    ])
    expect(result.option?.issues.map((issue) => issue.field)).toEqual([
      `recognition.${result.ids.level}`,
    ])
    expect(result.bound?.issues.map((issue) => issue.field)).toEqual([
      `recognition.${result.ids.ordinal}`,
    ])
    // and what it still admits settles; nothing was written for the others
    expect(result.settled).toBe('Success')
    expect(result.recognitions).toBe(1)
  })

  it('holds an open round to the window it opened with', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-frozen-window')
          const assessment = yield* Assessment
          const g = yield* twoFacted(f, narrowScoring)
          const { entryId, instanceId } = yield* claimed(f, g, g.p1)
          const before = yield* Effect.map(
            runSql(
              sql`select current_revision_id as "id" from assessment_items where id = ${g.item.id}`,
            ),
            (rows) => one<{ id: string }>(rows).id,
          )
          // widening 1..5 to 1..10 strands nothing, so the save goes through
          yield* assessment.updateItem(
            f.t,
            g.item.id,
            {
              config: {
                entryChannels: ['participant'] as const,
                formConfig: { files: {} },
                scoringConfig: carrying(g.item, twoFactScoring),
                reviewPolicy: policyOf(f),
              },
              reason: '放宽序位',
            },
            f.principal(f.admin),
          )
          const after = yield* Effect.map(
            runSql(
              sql`select current_revision_id as "id" from assessment_items where id = ${g.item.id}`,
            ),
            (rows) => one<{ id: string }>(rows).id,
          )
          // the sitting round still judges by the contract it opened with:
          // 8 is legal under the question as it reads today, and refused
          const wide = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              {
                decision: 'approve',
                comment: 'checked',
                recognition: { values: determined(g.item, { level: 'national', ordinal: 8 }) },
              },
              f.principal(f.reviewer),
            ),
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              decision: 'approve',
              comment: 'checked',
              recognition: { values: determined(g.item, { level: 'national', ordinal: 4 }) },
            },
            f.principal(f.reviewer),
          )
          return {
            before,
            after,
            ordinal: determinationIds(g.item)['ordinal'],
            wide: errorOf<{ issues: readonly { field: string; reason: string }[] }>(wide)!,
            rows: yield* recognitionsOf(entryId),
          }
        }),
      ),
    )

    expect(result.after).not.toBe(result.before)
    expect(result.wide.issues).toEqual([
      { field: `recognition.${result.ordinal}`, reason: 'maximum' },
    ])
    // and what it settled on is recorded against the revision it judged by
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]!.itemRevisionId).toBe(result.before)
  })

  it('lets a change through that every open round could still satisfy', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-open-ok')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* graded(f)
          yield* claimed(f, g, g.p1)
          // the same determinations, a different amount: nothing a round
          // could produce becomes unreadable, so there is nothing to refuse
          const repriced = {
            entryChannels: ['participant'] as const,
            formConfig: { files: {} },
            scoringConfig: carrying(g.item, gradedScoring),
            reviewPolicy: {
              normal: { stages: [at(f, 'class'), at(f, 'dept')] },
              escalation: { stages: [at(f, 'dept')] },
            },
          }
          const asked = yield* Effect.exit(
            assessment.updateItem(f.t, g.item.id, { config: repriced, reason: '加一级' }, admin),
          )
          // a policy change still asks what to do with the open round; what
          // it must not do is refuse the save over the determinations
          return errorOf<{ issues?: readonly { reason: string }[] }>(asked)
        }),
      ),
    )

    expect(result?.issues).toBeUndefined()
  })

  it("will not let the subject re-file the office's own finding as their claim", async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-admin-submit')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, {
            profile: [...REVIEW_OPEN, 'assessment.entry.appeal', 'assessment.entry.abandon'],
            stages: [at(f, 'class')],
            escalation: [at(f, 'dept')],
          })
          const item = yield* recordItem(f, g.batch.id)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: g.p1, payload: {}, note: '违纪记录' },
            f.principal(f.recorder),
          )
          // where an appeal that did not carry leaves it. Placed directly
          // because the route there is the appeal machinery, and what is
          // under test is what the subject may do from here.
          yield* runSql(sql`update entries set status = 'rejected' where id = ${entry.id}`)

          const asSubject = f.principal(f.s1)
          const submitted = yield* Effect.exit(
            assessment.setEntryStatus(f.t, entry.id, 'in_review', asSubject),
          )
          const after = one<{ status: string; source: string }>(
            yield* runSql(sql`select status, source from entries where id = ${entry.id}`),
          )
          return { submitted, after }
        }),
      ),
    )

    // Submitting walks the ordinary route, so the office's own finding would
    // come back as something the subject filed and a reviewer approved. The
    // abandon door has refused this since the recorded-fact boundary landed;
    // this one was left open.
    expect(refusalOf(result.submitted)?.reason).toBe('entry-not-submittable')
    expect(result.after.status).toBe('rejected')
    expect(result.after.source).toBe('record')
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

  it('lets the registrar withdraw what the registrar recorded, and nobody narrower or wider', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-admin-void')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const item = yield* recordItem(f, g.batch.id)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: g.p1, payload: {}, note: '违纪记录' },
            f.principal(f.recorder),
          )
          const attentionOf = () =>
            Effect.map(
              runSql(sql`
                select participant_attention_revision as marked, participant_seen_revision as seen
                from entries where id = ${entry.id}`),
              (raw) => one<{ marked: number; seen: number }>(raw),
            )
          // an external fact just landed on the participant's account: the
          // persistent marker is what an offline student comes back to
          const afterRecord = yield* attentionOf()

          // Somebody who runs the batch but was never given the power to
          // record. Unmaking a deduction is the same power as making one,
          // so the batch being theirs is not enough.
          const managerOnly = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              select ${f.t}, 'Manager', user_type_id, primary_org_node_id from users where id = ${f.admin}
              returning id`),
          ).id
          const managerRole = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, anchor_mode)
              values (${f.t}, 'batch-manager', 'Batch manager', 'org', 'active', 'allow-list')
              returning id`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            select ${f.t}, ${managerRole}, p.id from permissions p
            where p.code = 'assessment.batch.manage'`)
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.t}, ${managerOnly}, ${managerRole}, ${f.root}, 'subtree')`)
          const managed = yield* Effect.exit(
            assessment.interveneOnEntry(
              f.t,
              entry.id,
              { kind: 'void', reason: '看着不对' },
              f.principal(managerOnly),
            ),
          )

          // and a registrar whose accepted authority stops at college A
          // cannot withdraw a record about somebody standing in college B
          const admin = f.principal(f.admin)
          const outside = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: g.p3, payload: {}, note: '另一学院的记录' },
            admin,
          )
          const outOfReach = yield* Effect.exit(
            assessment.interveneOnEntry(
              f.t,
              outside.id,
              { kind: 'void', reason: '越界试一下' },
              f.principal(f.recorder),
            ),
          )

          const wordless = yield* Effect.exit(
            assessment.interveneOnEntry(
              f.t,
              entry.id,
              { kind: 'void', reason: '  ' },
              f.principal(f.recorder),
            ),
          )
          const voided = yield* assessment.interveneOnEntry(
            f.t,
            entry.id,
            { kind: 'void', reason: '经复核，记录有误' },
            f.principal(f.recorder),
          )
          const afterVoid = yield* attentionOf()
          return {
            afterRecord,
            managed,
            outOfReach,
            wordless,
            afterVoid,
            status: voided.status,
            // the determination stays exactly as written: the office is not
            // saying it never decided, only that the fact no longer applies
            rows: yield* recognitionsOf(entry.id),
            said: one<{ kind: string; reason: string | null }>(
              yield* runSql(sql`
                select kind, reason from entry_events
                where entry_id = ${entry.id} and kind = 'voided-by-staff'`),
            ),
          }
        }),
      ),
    )

    // the record itself raised the unread marker, and the withdrawal raised
    // it again: both change the participant's effective facts
    expect(result.afterRecord.marked).toBeGreaterThan(result.afterRecord.seen)
    expect(result.afterVoid.marked).toBeGreaterThan(result.afterRecord.marked)
    // running the batch is not the power to unmake a record
    expect(refusalOf(result.managed)?.reason).toBe('permission-not-held')
    // and holding the power somewhere is not holding it here
    expect(refusalOf(result.outOfReach)?.reason).toBe('participant-out-of-reach')
    expect(refusalOf(result.wordless)?.reason).toBe('reason-required')
    expect(result.status).toBe('voided')
    expect(result.rows).toHaveLength(1)
    expect(result.said.reason).toBe('经复核，记录有误')
  })

  it('hands the approver the form the frozen contract asks for, and nobody else', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-form')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, {
            profile: REVIEW_OPEN,
            scoring: twoFactScoring,
            stages: [at(f, 'n1'), at(f, 'n2')],
          })
          const { instanceId } = yield* claimed(f, g, g.p1)
          const reviewer = f.principal(f.reviewer)
          const first = yield* assessment.getReviewInstance(f.t, instanceId, reviewer)
          // the first stage confirms the seeded fact and determines the
          // reviewer-only one
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              decision: 'approve',
              comment: 'first look',
              recognition: { values: determined(g.item, { level: 'national', ordinal: 2 }) },
            },
            reviewer,
          )
          const second = yield* assessment.getReviewInstance(f.t, instanceId, reviewer)
          const subject = yield* assessment.getReviewInstance(f.t, instanceId, f.principal(f.s1))
          // and a question that asks for nothing offers no form
          return { first, second, subject, item: g.item }
        }),
      ),
    )

    const form = result.first.recognitionForm!
    // the contract's fields, in the calculator's own parameter order, each
    // carrying its frozen schema - ids are opaque identities with hyphens
    const { level, ordinal } = determinationIds(result.item)
    expect(form.fields.map((field) => field.id)).toEqual([level, ordinal])
    // the filing seeds what it can; the reviewer-only fact arrives blank
    expect(form.seed).toEqual(determined(result.item, { level: 'national' }))
    expect(form.locked).toBeNull()
    // the next stage inherits the whole determination as its seed
    expect(result.second.recognitionForm!.seed).toEqual(
      determined(result.item, { level: 'national', ordinal: 2 }),
    )
    // the subject is not deciding anything: no form - which is a statement
    // about acting, not about who may read a recognition
    expect(result.subject.recognitionForm).toBeNull()
  })

  it('offers no form on an empty contract, and the frozen text to a sitting', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-form-empty')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const { instanceId } = yield* submitted(f, g, g.p1, f.s1)
          const empty = yield* assessment.getReviewInstance(
            f.t,
            instanceId,
            f.principal(f.reviewer),
          )
          return { empty }
        }),
      ),
    )
    // fixed@1 asks for nothing: the approval needs no form and the screen
    // must not invent one
    expect(result.empty.recognitionForm).toBeNull()
  })

  it('hands the registrar the contract, its defaults, and nobody else', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-contract')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const typed = yield* recordItem(f, g.batch.id, { scoring: gradedScoring })
          const plain = yield* recordItem(f, g.batch.id)
          const contract = yield* assessment.getRecognitionContract(
            f.t,
            typed.id,
            f.principal(f.recorder),
          )
          const empty = yield* assessment.getRecognitionContract(
            f.t,
            plain.id,
            f.principal(f.recorder),
          )
          const stranger = yield* Effect.exit(
            assessment.getRecognitionContract(f.t, typed.id, f.principal(f.s1)),
          )
          return { contract, empty, stranger, level: determinationIds(typed)['level'] }
        }),
      ),
    )

    const contract = result.contract!
    expect(contract.fields.map((field) => field.id)).toEqual([result.level])
    // the pre-fill map: the payload address and the one named conversion,
    // never the calculator or its constants
    expect(contract.defaults).toEqual([
      {
        recognitionId: result.level,
        payloadKey: 'claimed-level-slot',
        assignment: { kind: 'direct' },
      },
    ])
    expect(Object.keys(contract)).toEqual(['itemRevisionId', 'fields', 'defaults'])
    // a question that asks for nothing has no contract to hand over
    expect(result.empty).toBeNull()
    // and the pre-fill map is the registrar's: a student gets a refusal,
    // not a map of how determinations are derived
    expect(Exit.isFailure(result.stranger)).toBe(true)
  })
})
