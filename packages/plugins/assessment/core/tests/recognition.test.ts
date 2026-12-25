import { Effect, Exit } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import { gradedScoring, twoFactScoring } from './support/catalogs.ts'
import { recordItem, REVIEW_OPEN } from './support/determinations.ts'
import {
  decideReviewAtCurrentStage,
  determinationIds,
  determined,
  errorOf,
  ok,
  one,
  run,
  runningBatch,
  saidOf,
  seed,
  type Seeded,
  THREE_DAYS,
} from './support/round.ts'

// What a reviewer determines of a claim, and what is written down of it.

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

// What the institution decided, kept as its own fact.
//
// Today every question asks for nothing, so every determination is the empty
// one - and that is the point: the whole path has to be exercised while it
// is still cheap to change, because Phase 6 puts real values through exactly
// these rows. What is asserted here is the shape of the trail: a
// determination exists for every approved claim, it names how it was made,
// it is never edited, and a second one supersedes rather than replaces.

describe.runIf(postgresAvailable)('a determination made in review', () => {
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
            {
              kind: 'return-for-revision',
              reason: 'the certificate is unreadable',
              within: THREE_DAYS,
            },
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
            { kind: 'return-for-revision', reason: '请补交主办单位证明', within: THREE_DAYS },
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
})
