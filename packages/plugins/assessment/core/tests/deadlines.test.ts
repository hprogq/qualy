import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import { REVIEW_OPEN, submitted } from './support/review-rounds.ts'
import {
  decideReviewAtCurrentStage,
  errorOf,
  ok,
  one,
  refusalOf,
  requestSupplementAtCurrentStage,
  run,
  runningBatch,
  type Seeded,
  seed,
  THREE_DAYS,
  withoutDeadlines,
} from './support/round.ts'
import { schedulePhase } from '../src/testkit.ts'

// The time somebody is given to answer (assessment-design §32.120): who has to
// choose it, what may be done until it runs out whatever stage the round is
// in, and what becomes of a claim once it has.

const DAY = 24 * 60 * 60 * 1000

/** one step of the appeal route, held by the same reviewer */
const escalation = (f: Seeded) => [
  {
    id: 'esc',
    selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
    quorum: { type: 'any' },
  },
]

const ASK = {
  instructions: '请补充主办单位证明',
  requirements: [{ label: '证明', kind: 'text' as const, required: true }],
}

const APPEALS = [...REVIEW_OPEN, 'assessment.entry.appeal']

/** its time is up, as if the days had passed */
const askRanOut = (instanceId: string) =>
  runSql(sql`update review_supplement_requests set due_at = now() - interval '1 minute'
             where review_instance_id = ${instanceId} and status = 'open'`)
const claimRanOut = (entryId: string) =>
  runSql(sql`update entries set revise_by = now() - interval '1 minute' where id = ${entryId}`)

const claimOf = (entryId: string) =>
  Effect.map(
    runSql(sql`
      select status, current_revision_id as revision, last_submitted_revision_id as handed,
             current_recognition_id as recognition, current_review_instance_id as round,
             extract(epoch from revise_by) * 1000 as "reviseBy"
      from entries where id = ${entryId}`),
    (rows) =>
      one<{
        status: string
        revision: string
        handed: string
        recognition: string | null
        round: string | null
        reviseBy: number | null
      }>(rows),
  )

describe.runIf(postgresAvailable)('time given to answer', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-deadlines')
  }, 120_000)

  afterAll(async () => {
    await db?.dispose()
  })

  it('is on in a new round, is changed in its settings, and says so in its record', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('dl-terms')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const read = Effect.map(
            assessment.getBatch(f.t, g.batch.id, admin),
            (batch) => batch.response,
          )
          const fresh = yield* read
          yield* assessment.updateBatch(
            f.t,
            g.batch.id,
            { responseTerms: { min: 2, max: 10, preset: 5 } },
            admin,
          )
          const longer = yield* read
          // the same again is no change
          yield* assessment.updateBatch(
            f.t,
            g.batch.id,
            { responseTerms: { min: 2, max: 10, preset: 5 } },
            admin,
          )
          yield* withoutDeadlines(assessment, f.t, g.batch.id, admin)
          const off = yield* read
          const changes = yield* assessment.listBatchChanges(f.t, g.batch.id, { limit: 20 }, admin)
          return { fresh, longer, off, edits: changes.items.flatMap((change) => change.edits) }
        }),
      ),
    )
    // the stage after reviewing has no time yet, so nobody knows when it ends
    expect(result.fresh).toEqual({
      terms: { min: 1, max: 7, preset: 3 },
      until: null,
      over: false,
    })
    expect(result.longer?.terms).toEqual({ min: 2, max: 10, preset: 5 })
    expect(result.off).toBeNull()
    expect(result.edits).toEqual([
      { of: 'terms', from: { min: 2, max: 10, preset: 5 }, to: null },
      { of: 'terms', from: { min: 1, max: 7, preset: 3 }, to: { min: 2, max: 10, preset: 5 } },
    ])
  })

  it('has to be chosen by whoever asks, within what the round allows', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('dl-ask')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const reviewer = f.principal(f.reviewer)
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const { entryId, instanceId } = yield* submitted(f, g, g.p1, f.s1)
          const ask = (within: Parameters<typeof requestSupplementAtCurrentStage>[3]['within']) =>
            Effect.exit(
              requestSupplementAtCurrentStage(
                assessment,
                f.t,
                instanceId,
                { ...ASK, within: within ?? null },
                reviewer,
              ),
            )
          const none = yield* ask(null)
          const long = yield* ask({ kind: 'days', days: 8 })
          const giveBack = yield* Effect.exit(
            assessment.interveneOnEntry(
              f.t,
              entryId,
              { kind: 'return-for-revision', reason: '请修改' },
              admin,
            ),
          )
          const at = Date.now()
          const asked = yield* ask({ kind: 'days', days: 2 })
          const mine = yield* assessment.getMyOverview(f.t, g.batch.id, f.principal(f.s1))
          const next = yield* assessment.nextDeadline
          // read over every round there is, so nothing is left running behind
          yield* assessment.cancelSupplement(f.t, ok(asked).supplements[0]!.id, reviewer)
          // a round that sets none takes none, and has none
          const plain = yield* runningBatch(f, { profile: REVIEW_OPEN })
          yield* withoutDeadlines(assessment, f.t, plain.batch.id, admin)
          const other = yield* submitted(f, plain, plain.p1, f.s1)
          const surplus = yield* Effect.exit(
            requestSupplementAtCurrentStage(
              assessment,
              f.t,
              other.instanceId,
              { ...ASK, within: THREE_DAYS },
              reviewer,
            ),
          )
          const free = yield* requestSupplementAtCurrentStage(
            assessment,
            f.t,
            other.instanceId,
            { ...ASK, within: null },
            reviewer,
          )
          return { none, long, giveBack, at, asked, mine, next, surplus, free }
        }),
      ),
    )
    const issues = (exit: Parameters<typeof errorOf>[0]) =>
      errorOf<{ issues?: unknown }>(exit)?.issues
    expect(issues(result.none)).toEqual([{ field: 'within', reason: 'required' }])
    expect(issues(result.giveBack)).toEqual([{ field: 'within', reason: 'required' }])
    expect(issues(result.long)).toEqual([{ field: 'within', reason: 'out-of-range' }])
    expect(issues(result.surplus)).toEqual([{ field: 'within', reason: 'not-allowed' }])
    const due = ok(result.asked).supplements[0]!.dueAt!
    expect(due).toBeGreaterThanOrEqual(result.at + 2 * DAY)
    expect(due).toBeLessThan(result.at + 2 * DAY + 60_000)
    expect(Date.parse(result.mine.participant!.actions[0]!.dueAt!)).toBe(due)
    expect(result.next).toBe(due)
    expect(result.free.supplements[0]!.dueAt).toBeNull()
  })

  it('cannot be given once too little is left of the reviewing', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('dl-late')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const reviewer = f.principal(f.reviewer)
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const { entryId, instanceId } = yield* submitted(f, g, g.p1, f.s1)
          const plan = yield* assessment.getPlan(f.t, g.batch.id, admin)
          const ends = (at: number) => schedulePhase(f.t, g.batch.id, plan[1]!.id, at, admin)
          // two days and a bit: the end of reviewing is offered beside the days
          const later = Date.now() + 2 * DAY + 3_600_000
          yield* ends(later)
          const rule = (yield* assessment.getBatch(f.t, g.batch.id, admin)).response
          const three = yield* Effect.exit(
            requestSupplementAtCurrentStage(assessment, f.t, instanceId, ASK, reviewer),
          )
          const toTheEnd = yield* requestSupplementAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { ...ASK, within: { kind: 'review-end' } },
            reviewer,
          )
          yield* assessment.cancelSupplement(f.t, toTheEnd.supplements[0]!.id, reviewer)
          // less than a day: nobody can be asked for anything any more
          yield* ends(Date.now() + DAY - 60_000)
          const ask = yield* Effect.exit(
            requestSupplementAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              { ...ASK, within: { kind: 'days', days: 1 } },
              reviewer,
            ),
          )
          const giveBack = yield* Effect.exit(
            assessment.interveneOnEntry(
              f.t,
              entryId,
              {
                kind: 'return-for-revision',
                reason: '请修改',
                within: { kind: 'days', days: 1 },
              },
              admin,
            ),
          )
          const offered = (yield* assessment.listParticipantEntries(
            f.t,
            g.batch.id,
            g.p1,
            {},
            admin,
          )).entries[0]!.corrections.returnForRevision
          return { later, rule, three, toTheEnd, ask, giveBack, offered }
        }),
      ),
    )
    expect(result.rule).toMatchObject({ until: result.later, over: false })
    expect(errorOf<{ issues?: unknown }>(result.three)?.issues).toEqual([
      { field: 'within', reason: 'out-of-range' },
    ])
    expect(result.toTheEnd.supplements[0]!.dueAt).toBe(result.later)
    expect(refusalOf(result.ask)?.reason).toBe('no-time-to-answer')
    expect(refusalOf(result.giveBack)?.reason).toBe('no-time-to-answer')
    expect(result.offered).toEqual({ state: 'blocked', reason: 'no-time-to-answer' })
  })

  it('refuses a claim whose first review was left without its answer, and leaves it one appeal', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('dl-first')
          const assessment = yield* Assessment
          const reviewer = f.principal(f.reviewer)
          const student = f.principal(f.s1)
          const g = yield* runningBatch(f, { profile: APPEALS, escalation: escalation(f) })
          const { entryId, instanceId } = yield* submitted(f, g, g.p1, f.s1)
          const asked = yield* requestSupplementAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            ASK,
            reviewer,
          )
          // before its time is up nothing is ended
          const early = yield* assessment.sweepOverdue
          yield* askRanOut(instanceId)
          const late = yield* Effect.exit(
            assessment.answerSupplement(
              f.t,
              asked.supplements[0]!.id,
              { payload: { f1: '附上证明' } },
              student,
            ),
          )
          const swept = yield* assessment.sweepOverdue
          const again = yield* assessment.sweepOverdue
          const entry = yield* assessment.getEntry(f.t, entryId, student)
          const history = yield* assessment.getEntryHistory(f.t, entryId, student)
          const settings = yield* assessment.getBatchSettings(f.t, g.batch.id, f.principal(f.admin))
          const next = yield* assessment.nextDeadline
          const appealed = yield* assessment.appealEntry(
            f.t,
            entryId,
            { reason: '当时在外实习，未看到通知' },
            student,
          )
          return { early, late, swept, again, entry, history, settings, next, appealed }
        }),
      ),
    )
    expect(result.early).toEqual({ asks: 0, claims: 0 })
    expect(refusalOf(result.late)?.reason).toBe('request-overdue')
    expect(result.swept).toEqual({ asks: 1, claims: 0 })
    expect(result.again).toEqual({ asks: 0, claims: 0 })
    expect(result.entry.status).toBe('rejected')
    expect(result.entry.refusal).toMatchObject({
      kind: 'rejected',
      reason: '逾期未处理',
      actorName: null,
    })
    const round = result.history.rounds[0]!
    expect(round).toMatchObject({ state: 'completed', outcome: 'rejected' })
    expect(round.supplements[0]).toMatchObject({ status: 'overdue', answeredAt: null })
    // counted under the reason that is the system's own
    expect(result.settings.reasons.reject.find((one) => one.id === 'overdue')?.used).toBe(1)
    expect(result.settings.ending.unsettled).toBe(0)
    expect(result.next).toBeNull()
    expect(result.appealed.state).toBe('active')
  })

  it('leaves an approval standing when the appeal of it went unanswered, and the appeal is spent', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('dl-appeal')
          const assessment = yield* Assessment
          const reviewer = f.principal(f.reviewer)
          const student = f.principal(f.s1)
          const g = yield* runningBatch(f, { profile: APPEALS, escalation: escalation(f) })
          const { entryId, instanceId } = yield* submitted(f, g, g.p1, f.s1)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'approve' },
            reviewer,
          )
          const before = yield* claimOf(entryId)
          const total = Effect.map(
            assessment.getMyResult(f.t, g.batch.id, student),
            (paper) => paper.total,
          )
          const worth = yield* total
          const appeal = yield* assessment.appealEntry(
            f.t,
            entryId,
            { reason: '认定等级有误' },
            student,
          )
          yield* requestSupplementAtCurrentStage(assessment, f.t, appeal.id, ASK, reviewer)
          yield* askRanOut(appeal.id)
          const swept = yield* assessment.sweepOverdue
          const after = yield* claimOf(entryId)
          const history = yield* assessment.getEntryHistory(f.t, entryId, student)
          const again = yield* Effect.exit(
            assessment.appealEntry(f.t, entryId, { reason: '再次申诉' }, student),
          )
          return { before, worth, swept, after, history, again, stillWorth: yield* total }
        }),
      ),
    )
    expect(result.swept).toEqual({ asks: 1, claims: 0 })
    expect(result.after.status).toBe('approved')
    expect(result.stillWorth).toEqual(result.worth)
    // the same determination, written down as what this round left standing
    expect(result.after.recognition).not.toBe(result.before.recognition)
    const values = result.history.recognitions.map((one) => one.values)
    expect(values).toHaveLength(2)
    expect(values[1]).toEqual(values[0])
    expect(result.history.rounds.at(-1)).toMatchObject({
      origin: 'appeal',
      outcome: 'approved',
      effect: 'upheld',
    })
    expect(refusalOf(result.again)?.reason).toBe('appeal-exhausted')
  })

  it('leaves a refusal standing the same way', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('dl-appeal-refused')
          const assessment = yield* Assessment
          const reviewer = f.principal(f.reviewer)
          const student = f.principal(f.s1)
          const g = yield* runningBatch(f, { profile: APPEALS, escalation: escalation(f) })
          const { entryId, instanceId } = yield* submitted(f, g, g.p1, f.s1)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'reject', comment: '材料不足' },
            reviewer,
          )
          const appeal = yield* assessment.appealEntry(f.t, entryId, { reason: '请复核' }, student)
          yield* requestSupplementAtCurrentStage(assessment, f.t, appeal.id, ASK, reviewer)
          yield* askRanOut(appeal.id)
          yield* assessment.sweepOverdue
          return {
            claim: yield* claimOf(entryId),
            history: yield* assessment.getEntryHistory(f.t, entryId, student),
          }
        }),
      ),
    )
    expect(result.claim).toMatchObject({ status: 'rejected', recognition: null })
    expect(result.history.rounds.at(-1)).toMatchObject({ outcome: 'rejected', effect: 'upheld' })
  })

  it('lets a claim sent back be put right in any stage, until it runs out', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('dl-return')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const reviewer = f.principal(f.reviewer)
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const claims = [
            { ...(yield* submitted(f, g, g.p1, f.s1)), who: f.principal(f.s1) },
            { ...(yield* submitted(f, g, g.p2, f.s2)), who: f.principal(f.s2) },
          ] as const
          // an approved claim goes back as well, though the stage takes no edits
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            claims[0].instanceId,
            { decision: 'approve' },
            reviewer,
          )
          const plan = yield* assessment.getPlan(f.t, g.batch.id, admin)
          yield* assessment.replacePlan(
            f.t,
            g.batch.id,
            {
              specs: plan.map((row, at) => ({
                id: row.id,
                phaseKey: row.phaseKey,
                displayName: row.displayName,
                // reviewing goes on, and filing is over
                permissionProfile: at === 0 ? ['assessment.review.process'] : row.permissionProfile,
              })),
            },
            admin,
          )
          for (const claim of claims) {
            yield* assessment.interveneOnEntry(
              f.t,
              claim.entryId,
              { kind: 'return-for-revision', reason: '证书需要重新上传', within: THREE_DAYS },
              admin,
            )
          }
          const [first, second] = claims
          const capabilities = (claim: (typeof claims)[number]) =>
            Effect.map(
              assessment.listMyEntries(f.t, g.batch.id, {}, claim.who),
              (page) => page.entries[0]!.capabilities,
            )
          const back = yield* capabilities(first)
          // written, and not handed in yet: still waiting on its owner
          const draft = yield* assessment.appendEntryRevision(
            f.t,
            first.entryId,
            { payload: {} },
            first.who,
          )
          const kept = yield* claimOf(first.entryId)
          const waiting = yield* assessment.getMyOverview(f.t, g.batch.id, first.who)
          const card = (yield* assessment.listMyStanding(f.t, first.who)).items[0]!.myEntries!
          const drafted = yield* capabilities(first)
          const sent = yield* assessment.setEntryStatus(f.t, first.entryId, 'in_review', first.who)
          const handed = yield* claimOf(first.entryId)
          // the other is given up instead, which the time covers as well
          const gone = yield* assessment.setEntryStatus(f.t, second.entryId, 'voided', second.who)
          return { back, draft, kept, waiting, card, drafted, sent, handed, gone }
        }),
      ),
    )
    const open = { state: 'available', reason: null }
    expect(result.back).toMatchObject({
      edit: open,
      submit: { state: 'blocked', reason: 'must-revise-first' },
      abandon: open,
    })
    expect(result.draft.status).toBe('draft')
    expect(result.kept.reviseBy).not.toBeNull()
    expect(result.waiting.participant!.actions).toMatchObject([
      { kind: 'revision', summary: '证书需要重新上传', dueAt: expect.any(String) },
    ])
    expect(result.card).toMatchObject({
      toFix: 1,
      draft: 0,
      filing: 'closed',
      continuable: { toFix: true, draft: false },
    })
    expect(result.drafted).toMatchObject({ edit: open, submit: open, abandon: open })
    expect(result.sent.status).toBe('in_review')
    expect(result.handed.reviseBy).toBeNull()
    expect(result.gone.status).toBe('voided')
  })

  it('refuses a claim sent back that did not come in again, as it was last handed in', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('dl-return-late')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const reviewer = f.principal(f.reviewer)
          const student = f.principal(f.s1)
          const g = yield* runningBatch(f, { profile: APPEALS, escalation: escalation(f) })
          const { entryId } = yield* submitted(f, g, g.p1, f.s1)
          yield* assessment.interveneOnEntry(
            f.t,
            entryId,
            { kind: 'return-for-revision', reason: '证书需要重新上传', within: THREE_DAYS },
            admin,
          )
          yield* assessment.appendEntryRevision(f.t, entryId, { payload: {} }, student)
          const drafted = yield* claimOf(entryId)
          yield* claimRanOut(entryId)
          // too late, though the stage itself still takes both
          const edit = yield* Effect.exit(
            assessment.appendEntryRevision(f.t, entryId, { payload: {} }, student),
          )
          const send = yield* Effect.exit(
            assessment.setEntryStatus(f.t, entryId, 'in_review', student),
          )
          const offered = (yield* assessment.listMyEntries(f.t, g.batch.id, {}, student))
            .entries[0]!
          const settledBefore = (yield* assessment.getBatchSettings(f.t, g.batch.id, admin)).ending
          const swept = yield* assessment.sweepOverdue
          const claim = yield* claimOf(entryId)
          const entry = yield* assessment.getEntry(f.t, entryId, student)
          const settings = yield* assessment.getBatchSettings(f.t, g.batch.id, admin)
          const feed = yield* assessment.listMyActivity(f.t, g.batch.id, {}, student)
          // contested once, and overturned
          const appeal = yield* assessment.appealEntry(f.t, entryId, { reason: '请复核' }, student)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            appeal.id,
            { decision: 'approve' },
            reviewer,
          )
          const history = yield* assessment.getEntryHistory(f.t, entryId, student)
          return {
            drafted,
            edit,
            send,
            offered,
            settledBefore,
            swept,
            claim,
            entry,
            settings,
            feed: feed.items,
            history,
          }
        }),
      ),
    )
    expect(refusalOf(result.edit)?.reason).toBe('revision-overdue')
    expect(refusalOf(result.send)?.reason).toBe('revision-overdue')
    expect(result.offered.capabilities.edit).toEqual({
      state: 'blocked',
      reason: 'revision-overdue',
    })
    expect(result.settledBefore.unsettled).toBe(1)
    expect(result.swept).toEqual({ asks: 0, claims: 1 })
    expect(result.claim).toMatchObject({ status: 'rejected', round: null, reviseBy: null })
    expect(result.drafted.revision).not.toBe(result.drafted.handed)
    expect(result.claim.revision).toBe(result.claim.handed)
    expect(result.entry.refusal).toMatchObject({ kind: 'revision-overdue', reason: '逾期未处理' })
    expect(result.settings.ending.unsettled).toBe(0)
    expect(result.settings.reasons.reject.find((one) => one.id === 'overdue')?.used).toBe(1)
    expect(result.feed[0]).toMatchObject({ kind: 'review-rejected', reason: '逾期未处理' })
    expect(result.history.rounds.at(-1)).toMatchObject({ origin: 'appeal', effect: 'overturned' })
  })

  it('is given with what a changed question sends back, and has to be chosen there too', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('dl-changed')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const { entryId } = yield* submitted(f, g, g.p1, f.s1)
          const item = (yield* assessment.listItems(f.t, g.batch.id, admin)).items.find(
            (one) => one.id === g.item.id,
          )!
          const current = item.currentRevision!
          const save = (effects?: Parameters<typeof assessment.updateItem>[2]['effects']) =>
            Effect.exit(
              assessment.updateItem(
                f.t,
                g.item.id,
                {
                  config: {
                    entryChannels: ['participant'],
                    formConfig: { required: ['certificate'] },
                    scoringConfig: current.scoringConfig,
                    reviewPolicy: current.reviewPolicy,
                  } as never,
                  ...(effects === undefined ? {} : { effects }),
                },
                admin,
              ),
            )
          const asked = yield* save()
          const { impactToken } = errorOf<{ impactToken: string }>(asked)!
          const form = { inReview: 'return', approved: 'keep' } as const
          const none = yield* save({ impactToken, form })
          const at = Date.now()
          const saved = yield* save({
            impactToken,
            form: { ...form, within: { kind: 'days', days: 4 } },
          })
          const claim = yield* claimOf(entryId)
          // the next deadline is read over every round: nothing is left running behind
          yield* claimRanOut(entryId)
          yield* assessment.sweepOverdue
          return { none, saved, at, claim }
        }),
      ),
    )
    expect(errorOf<{ issues?: unknown }>(result.none)?.issues).toEqual([
      { path: 'effects.form.within', reason: 'deadline-required' },
    ])
    expect(result.saved._tag).toBe('Success')
    expect(result.claim.status).toBe('needs_revision')
    expect(Number(result.claim.reviseBy)).toBeGreaterThanOrEqual(result.at + 4 * DAY)
  })

  it('keeps a round from ending while somebody still has time', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('dl-ending')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const { entryId } = yield* submitted(f, g, g.p1, f.s1)
          yield* assessment.interveneOnEntry(
            f.t,
            entryId,
            { kind: 'return-for-revision', reason: '请修改', within: THREE_DAYS },
            admin,
          )
          const plan = yield* assessment.getPlan(f.t, g.batch.id, admin)
          yield* assessment.advancePhase(
            f.t,
            g.batch.id,
            { to: plan[1]!.id, force: true, reason: 'test reaches the end' },
            admin,
          )
          const end = Effect.exit(
            assessment.setBatchStatus(f.t, g.batch.id, { status: 'archived' }, admin),
          )
          const waiting = yield* end
          yield* claimRanOut(entryId)
          yield* assessment.sweepOverdue
          const ended = yield* end
          return { waiting, ended }
        }),
      ),
    )
    expect(errorOf<{ refusal?: string; openRounds?: number }>(result.waiting)).toMatchObject({
      refusal: 'rounds-open',
      openRounds: 1,
    })
    expect(result.ended._tag).toBe('Success')
  })

  it('is taken back from somebody taken off the roster, and does not run out behind them', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('dl-excluded')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const { entryId } = yield* submitted(f, g, g.p1, f.s1)
          yield* assessment.interveneOnEntry(
            f.t,
            entryId,
            { kind: 'return-for-revision', reason: '请修改', within: THREE_DAYS },
            admin,
          )
          yield* assessment.removeParticipants(
            f.t,
            g.batch.id,
            { whom: { participantIds: [g.p1] } },
            admin,
          )
          const next = yield* assessment.nextDeadline
          const out = yield* claimOf(entryId)
          const swept = yield* assessment.sweepOverdue
          return { next, out, swept }
        }),
      ),
    )
    expect(result.next).toBeNull()
    expect(result.out).toMatchObject({ status: 'needs_revision', reviseBy: null })
    expect(result.swept).toEqual({ asks: 0, claims: 0 })
  })
})
