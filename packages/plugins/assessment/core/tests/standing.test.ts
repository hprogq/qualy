import {
  decideReviewAtCurrentStage,
  requestSupplementAtCurrentStage,
  THREE_DAYS,
  withoutDeadlines,
} from './support/round.ts'
import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { MAX_RUNNING_BATCH_CARDS } from '../src/api/batches.ts'
import { Assessment } from '../src/server/index.ts'
import type { MyStanding } from '../src/standing/service.ts'
import { GATED, ok, phase, run, runningBatch, seed } from './support/round.ts'

// What a reader has to do in the rounds under way, asked of every round at
// once.
//
// The two facts the card above the batch list stands on: how much of this
// reader's own filing is waiting on them, and how much of other people's is.
// Either is null for somebody it is not about - one who does not judge in
// that round, one who is not on its roster - because "not your job" and
// "your job, nothing pending" are different answers, and only the first one
// means there is no line to draw. The fixture gives both readers in one
// round: the student holds no reviewing authority, the reviewer holds a
// role that carries it.

const PROFILE = [...GATED, 'assessment.review.process']

describe.runIf(postgresAvailable)('the standing of a reader across the rounds under way', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-standing')
  }, 120_000)

  afterAll(async () => {
    await db?.dispose()
  })

  it('counts the reader’s own filing by what it waits for, and answers null to whoever does not judge', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('standing')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: PROFILE })
          const s1 = f.principal(f.s1)
          const judge = f.principal(f.reviewer)
          const admin = f.principal(f.admin)

          // The home projection uses the clock-authoritative stage, not the
          // sweeper-maintained column. Reproduce the short projection lag a
          // real boundary can have, read it, then restore the stored pointer
          // for the rest of this workflow.
          const plan = yield* assessment.getPlan(f.t, g.batch.id, admin)
          yield* runSql(sql`
            update assessment_batches set current_phase_id = null
            where tenant_id = ${f.t} and id = ${g.batch.id}`)
          const lagged = yield* assessment.listMyStanding(f.t, s1)
          yield* runSql(sql`
            update assessment_batches set current_phase_id = ${plan[0]!.id}
            where tenant_id = ${f.t} and id = ${g.batch.id}`)

          // filed and not yet sent: the owner's own, nothing anybody else
          // is waiting on
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const drafted = yield* assessment.listMyStanding(f.t, s1)

          // sent: it leaves the owner's hands and arrives in the queue
          const submitted = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          const sent = yield* assessment.listMyStanding(f.t, s1)
          const waiting = yield* assessment.listMyStanding(f.t, judge)

          // sent back: in the owner's hands again, and out of the queue
          yield* assessment.interveneOnEntry(
            f.t,
            entry.id,
            { kind: 'return-for-revision', reason: '证书等级与填写不符', within: THREE_DAYS },
            admin,
          )
          const returned = yield* assessment.listMyStanding(f.t, s1)
          const emptied = yield* assessment.listMyStanding(f.t, judge)

          // somebody who administers the round without taking part in it.
          // The fixture's import sweeps every user type into every round,
          // so the roster row is taken away rather than never made.
          yield* runSql(sql`
            delete from batch_participants
            where tenant_id = ${f.t} and batch_id = ${g.batch.id} and user_id = ${f.admin}`)
          const outside = yield* assessment.listMyStanding(f.t, admin)

          // More running rounds than the home card can draw stay bounded at
          // the database boundary. Leave their materialized phase pointers
          // null as a projection-lag check: the clock query still finds them.
          yield* runSql(sql`
            insert into assessment_batches (
              id, tenant_id, name, description_md, material_range, timezone,
              status, config_revision, score_groups_version, current_phase_id,
              review_reasons, created_at, updated_at
            )
            select
              uuidv7(), tenant_id, 'Bounded running ' || n, description_md,
              material_range, timezone, 'active', config_revision,
              score_groups_version, null, review_reasons,
              now() + n * interval '1 second', now()
            from assessment_batches
            cross join generate_series(1, ${MAX_RUNNING_BATCH_CARDS + 1}) n
            where tenant_id = ${f.t} and id = ${g.batch.id}`)
          yield* runSql(sql`
            insert into batch_phases (
              id, tenant_id, batch_id, ordinal, phase_key, display_name,
              description, planned_entry_at, entry_note, actual_entry_at,
              permission_profile, source_template_id, source_template_version,
              created_at, updated_at
            )
            select
              uuidv7(), tenant_id, id, 0, 'bounded', 'Bounded phase', '',
              now() - interval '1 day', '', now() - interval '1 day',
              '[]'::jsonb, null, null, now(), now()
            from assessment_batches
            where tenant_id = ${f.t} and name like 'Bounded running %'`)
          const bounded = yield* assessment.listMyStanding(f.t, admin)

          return {
            batchId: g.batch.id,
            drafted,
            sent,
            waiting,
            returned,
            emptied,
            outside,
            submitted,
            lagged,
            bounded,
          }
        }),
      ),
    )

    const row = (standing: MyStanding) =>
      standing.items.find((item) => item.batchId === result.batchId)!
    const open = {
      toAnswer: 0,
      toFix: 0,
      draft: 0,
      rejected: 0,
      submitted: 0,
      approved: 0,
      filing: 'open',
      continuable: { draft: false, toFix: false },
    }

    // the round under way is there for both readers, and it is the only one
    expect(result.drafted.items).toHaveLength(1)
    expect(result.waiting.items).toHaveLength(1)
    expect(result.lagged.running.items.map((batch) => batch.id)).toEqual([result.batchId])
    expect(result.lagged.running.hasMore).toBe(false)
    expect(result.bounded.running.items).toHaveLength(MAX_RUNNING_BATCH_CARDS)
    expect(result.bounded.items).toHaveLength(MAX_RUNNING_BATCH_CARDS)
    expect(result.bounded.running.hasMore).toBe(true)

    // the student: their own filing moves between the buckets, and
    // nobody's work ever waits on them
    expect(row(result.drafted).myEntries).toEqual({
      ...open,
      draft: 1,
      continuable: { draft: true, toFix: false },
    })
    expect(row(result.sent).myEntries).toEqual({ ...open, submitted: 1 })
    expect(row(result.returned).myEntries).toEqual({
      ...open,
      toFix: 1,
      continuable: { draft: false, toFix: true },
    })
    for (const reading of [result.drafted, result.sent, result.returned]) {
      expect(row(reading).reviewsWaiting).toBeNull()
    }

    // the reviewer: a number, not null - and it follows the queue rather
    // than the standing, so being caught up still leaves the line drawn
    expect(row(result.waiting).reviewsWaiting).toBe(1)
    expect(row(result.emptied).reviewsWaiting).toBe(0)
    // the fixture's org-scope import sweeps the reviewer onto the roster
    // too, so their own filing exists and is simply empty
    expect(row(result.waiting).myEntries).toEqual(open)

    // off the roster is not the same as on it with nothing filed: the first
    // has no line to draw, the second has one that says so
    expect(row(result.outside).myEntries).toBeNull()
  }, 120_000)

  it('tells a filing that waits on its author, and one that was settled, from nothing filed', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('standing-settled')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: PROFILE })
          const judge = f.principal(f.reviewer)
          const sent = (userId: string, participantId: string) =>
            Effect.gen(function* () {
              const entry = yield* assessment.createEntry(
                f.t,
                { itemId: g.item.id, participantId, payload: {} },
                f.principal(userId),
              )
              const out = yield* assessment.setEntryStatus(
                f.t,
                entry.id,
                'in_review',
                f.principal(userId),
              )
              return out.currentReviewInstanceId!
            })

          // the reviewer reaches the first two students' class: one filing
          // is accepted, the other is asked for more, answered, and refused
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            yield* sent(f.s1, g.p1),
            { decision: 'approve' },
            judge,
          )
          const round = yield* sent(f.s2, g.p2)
          yield* requestSupplementAtCurrentStage(
            assessment,
            f.t,
            round,
            {
              instructions: '请补充活动说明',
              requirements: [{ label: '说明', kind: 'text', required: true }],
            },
            judge,
          )
          const asked = yield* assessment.listMyStanding(f.t, f.principal(f.s2))
          const view = yield* assessment.getReviewInstance(f.t, round, f.principal(f.s2))
          yield* assessment.answerSupplement(
            f.t,
            view.supplements.find((one) => one.status === 'open')!.id,
            { payload: { f1: '已补充活动说明' } },
            f.principal(f.s2),
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            round,
            { decision: 'reject', comment: 'not enough' },
            judge,
          )
          const accepted = yield* assessment.listMyStanding(f.t, f.principal(f.s1))
          const refused = yield* assessment.listMyStanding(f.t, f.principal(f.s2))
          // a student in the other college's class, with nothing filed:
          // filing is open to them
          const open = yield* assessment.listMyStanding(f.t, f.principal(f.s3))
          // The fixture sweeps the administrator onto the roster too, with
          // nothing filed. They stand at the root, under no class, and the
          // round's one question is reviewed at the class: the stage opens
          // it to them, and there is still nothing they could start, which
          // is said rather than an invitation to file (§32.93③). Then
          // filing is over for them as for everybody.
          const rooted = yield* assessment.listMyStanding(f.t, f.principal(f.admin))
          const plan = yield* assessment.getPlan(f.t, g.batch.id, f.principal(f.admin))
          yield* assessment.advancePhase(
            f.t,
            g.batch.id,
            { to: plan[1]!.id, force: true, reason: 'test closes filing' },
            f.principal(f.admin),
          )
          const over = yield* assessment.listMyStanding(f.t, f.principal(f.admin))
          const settled = yield* assessment.listMyStanding(f.t, f.principal(f.s1))
          return { batchId: g.batch.id, asked, accepted, refused, open, rooted, over, settled }
        }),
      ),
    )

    const mine = (standing: MyStanding) =>
      standing.items.find((item) => item.batchId === result.batchId)!.myEntries
    const none = {
      toAnswer: 0,
      toFix: 0,
      draft: 0,
      rejected: 0,
      submitted: 0,
      approved: 0,
      continuable: { draft: false, toFix: false },
    }

    expect(mine(result.asked)).toEqual({ ...none, toAnswer: 1, filing: 'open' })
    expect(mine(result.accepted)).toEqual({ ...none, approved: 1, filing: 'open' })
    expect(mine(result.refused)).toEqual({ ...none, rejected: 1, filing: 'open' })
    expect(mine(result.open)).toEqual({ ...none, filing: 'open' })
    expect(mine(result.rooted)).toEqual({ ...none, filing: 'unreachable' })
    expect(mine(result.over)).toEqual({ ...none, filing: 'closed' })
    // a settled filing stays counted once filing is over
    expect(mine(result.settled)).toEqual({ ...none, approved: 1, filing: 'closed' })
  }, 120_000)

  // The card, the batch desk and the queue are three readings of one queue:
  // while the phase keeps judging closed the queue is empty, and the two
  // counts of it say so rather than promising work the queue will not show.
  it('counts the queue under the queue’s own gate', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('standing-gate')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: PROFILE })
          const judge = f.principal(f.reviewer)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            f.principal(f.s1),
          )
          yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', f.principal(f.s1))
          const reading = Effect.gen(function* () {
            const card = yield* assessment.listMyStanding(f.t, judge)
            const desk = yield* assessment.getMyOverview(f.t, g.batch.id, judge)
            const queue = yield* assessment.listReviewQueue(f.t, g.batch.id, {}, judge)
            const reviews = yield* assessment.getReviewDesk(f.t, g.batch.id, judge)
            return {
              card: card.items.find((item) => item.batchId === g.batch.id)!.reviewsWaiting,
              desk: desk.reviewer!.pendingCount,
              steps: desk.reviewer!.steps.length,
              queue: queue.items.length,
              waiting: reviews.waiting,
              judging: reviews.judging,
            }
          })
          const open = yield* reading
          const plan = yield* assessment.getPlan(f.t, g.batch.id, f.principal(f.admin))
          yield* assessment.advancePhase(
            f.t,
            g.batch.id,
            { to: plan[1]!.id, force: true, reason: 'test closes judging' },
            f.principal(f.admin),
          )
          const closed = yield* reading
          return { open, closed }
        }),
      ),
    )
    expect(result.open).toEqual({ card: 1, desk: 1, steps: 1, queue: 1, waiting: 1, judging: true })
    // the queue says why it is empty: the phase keeps judging shut
    expect(result.closed).toEqual({
      card: 0,
      desk: 0,
      steps: 0,
      queue: 0,
      waiting: 0,
      judging: false,
    })
  }, 120_000)

  // An appeal leaves the claim approved while its round runs, and an ask on
  // that round is the author's to answer all the same: the card says so,
  // as the batch's own to-do list does.
  it('counts an ask on an appeal round as waiting on its author', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('standing-appeal-ask')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, {
            profile: [...PROFILE, 'assessment.entry.appeal'],
            escalation: [
              {
                id: 'esc',
                selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                quorum: { type: 'any' },
              },
            ],
          })
          const s1 = f.principal(f.s1)
          const judge = f.principal(f.reviewer)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            sent.currentReviewInstanceId!,
            { decision: 'approve' },
            judge,
          )
          const appealed = yield* assessment.appealEntry(
            f.t,
            entry.id,
            { reason: '认定等级有误' },
            s1,
          )
          yield* requestSupplementAtCurrentStage(
            assessment,
            f.t,
            appealed.id,
            {
              instructions: '请补充获奖证书',
              requirements: [{ label: '证书', kind: 'file', required: true }],
            },
            judge,
          )
          const card = yield* assessment.listMyStanding(f.t, s1)
          const desk = (yield* assessment.getMyOverview(f.t, g.batch.id, s1)).participant!
          return { batchId: g.batch.id, card, desk }
        }),
      ),
    )
    const none = {
      toAnswer: 0,
      toFix: 0,
      draft: 0,
      rejected: 0,
      submitted: 0,
      approved: 0,
      continuable: { draft: false, toFix: false },
    }
    expect(result.desk.actions.map((one) => one.kind)).toEqual(['supplement'])
    expect(result.card.items.find((item) => item.batchId === result.batchId)!.myEntries).toEqual({
      ...none,
      toAnswer: 1,
      filing: 'open',
    })
  }, 120_000)

  // A refused claim under appeal is not a refusal waiting on its author: the
  // round is running and its outcome is out of their hands. With no ask on
  // it the card counts it with what is under review, not as a to-do.
  it('counts a refused claim under appeal as under review, not as a to-do', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('standing-appeal-refused')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, {
            profile: [...PROFILE, 'assessment.entry.appeal'],
            escalation: [
              {
                id: 'esc',
                selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                quorum: { type: 'any' },
              },
            ],
          })
          const s1 = f.principal(f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            sent.currentReviewInstanceId!,
            { decision: 'reject', comment: '材料不足' },
            f.principal(f.reviewer),
          )
          const refused = yield* assessment.listMyStanding(f.t, s1)
          yield* assessment.appealEntry(f.t, entry.id, { reason: '请复核' }, s1)
          const appealing = yield* assessment.listMyStanding(f.t, s1)
          const mine = (card: typeof refused) =>
            card.items.find((item) => item.batchId === g.batch.id)!.myEntries
          return { refused: mine(refused), appealing: mine(appealing) }
        }),
      ),
    )
    const none = {
      toAnswer: 0,
      toFix: 0,
      draft: 0,
      rejected: 0,
      submitted: 0,
      approved: 0,
      continuable: { draft: false, toFix: false },
    }
    expect(result.refused).toEqual({ ...none, rejected: 1, filing: 'open' })
    expect(result.appealing).toEqual({ ...none, submitted: 1, filing: 'open' })
  }, 120_000)

  // Getting on with a draft or a claim sent back is not starting a new
  // filing: a stage may open editing and submitting and not creating, or the
  // other way round. The card offers to continue on the same question each
  // write asks, not on whether a new filing would go through: a draft is
  // finished by sending it, a claim sent back by sending a new version.
  it('offers to continue only what its own write would take, whatever filing says', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('standing-continue')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: PROFILE })
          // the stage alone answers: with time given it is not asked at all
          yield* withoutDeadlines(assessment, f.t, g.batch.id, admin)
          // one student with a draft, the other with a claim sent back
          yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            f.principal(f.s1),
          )
          const sent = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p2, payload: {} },
            f.principal(f.s2),
          )
          yield* assessment.setEntryStatus(f.t, sent.id, 'in_review', f.principal(f.s2))
          yield* assessment.interveneOnEntry(
            f.t,
            sent.id,
            { kind: 'return-for-revision', reason: '请补充证明' },
            admin,
          )
          const profiled = (permissionProfile: readonly string[]) =>
            Effect.gen(function* () {
              const plan = yield* assessment.getPlan(f.t, g.batch.id, admin)
              yield* assessment.replacePlan(
                f.t,
                g.batch.id,
                {
                  specs: plan.map((row, at) => ({
                    id: row.id,
                    phaseKey: row.phaseKey,
                    displayName: row.displayName,
                    permissionProfile: at === 0 ? [...permissionProfile] : row.permissionProfile,
                  })),
                },
                admin,
              )
            })
          const mine = (userId: string) =>
            Effect.map(
              assessment.listMyStanding(f.t, f.principal(userId)),
              (standing) => standing.items.find((item) => item.batchId === g.batch.id)!.myEntries!,
            )
          // a stage for finishing what was started: no new filings
          yield* profiled([
            'assessment.entry.edit',
            'assessment.entry.submit',
            'assessment.review.process',
          ])
          const finishing = { draft: yield* mine(f.s1), toFix: yield* mine(f.s2) }
          // new filings, and nothing already started may be sent
          yield* profiled(['assessment.entry.create', 'assessment.review.process'])
          const starting = { draft: yield* mine(f.s1), toFix: yield* mine(f.s2) }
          // sending what is written, with no writing: a draft goes as it
          // stands, a claim sent back needs a new version first
          yield* profiled(['assessment.entry.submit', 'assessment.review.process'])
          const sending = { draft: yield* mine(f.s1), toFix: yield* mine(f.s2) }
          // writing, with no sending: nothing can be finished
          yield* profiled(['assessment.entry.edit', 'assessment.review.process'])
          const writing = { draft: yield* mine(f.s1), toFix: yield* mine(f.s2) }
          return { finishing, starting, sending, writing }
        }),
      ),
    )
    expect(result.finishing.draft).toEqual(
      expect.objectContaining({
        draft: 1,
        filing: 'closed',
        continuable: { draft: true, toFix: false },
      }),
    )
    expect(result.finishing.toFix).toEqual(
      expect.objectContaining({
        toFix: 1,
        filing: 'closed',
        continuable: { draft: false, toFix: true },
      }),
    )
    expect(result.starting.draft).toEqual(
      expect.objectContaining({
        draft: 1,
        filing: 'open',
        continuable: { draft: false, toFix: false },
      }),
    )
    expect(result.starting.toFix).toEqual(
      expect.objectContaining({
        toFix: 1,
        filing: 'open',
        continuable: { draft: false, toFix: false },
      }),
    )
    expect(result.sending.draft).toEqual(
      expect.objectContaining({ draft: 1, continuable: { draft: true, toFix: false } }),
    )
    expect(result.sending.toFix).toEqual(
      expect.objectContaining({ toFix: 1, continuable: { draft: false, toFix: false } }),
    )
    expect(result.writing.draft).toEqual(
      expect.objectContaining({ draft: 1, continuable: { draft: false, toFix: false } }),
    )
    expect(result.writing.toFix).toEqual(
      expect.objectContaining({ toFix: 1, continuable: { draft: false, toFix: false } }),
    )
  }, 120_000)

  // Whether filing is open, still to come or over is read off the stages
  // themselves, and it has to agree with what a create would meet: a stage
  // whose gate shuts this participant out opens nothing for them, a stage
  // with no question they could file opens nothing either, and stages the
  // round has already left behind are not still to come.
  it('says filing is open or still to come only where a create would go through', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('standing-filing')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const filingOf = (batchId: string, userId: string) =>
            Effect.map(
              assessment.listMyStanding(f.t, f.principal(userId), [batchId]),
              (standing) =>
                standing.items.find((item) => item.batchId === batchId)?.myEntries?.filing,
            )

          // a supplementary stage for one student only, after the round
          // has moved past its filing stage
          const scoped = yield* runningBatch(f, { profile: PROFILE })
          const plan = yield* assessment.getPlan(f.t, scoped.batch.id, admin)
          yield* assessment.replacePlan(
            f.t,
            scoped.batch.id,
            {
              specs: [
                ...plan.map((row) => ({
                  id: row.id,
                  phaseKey: row.phaseKey,
                  displayName: row.displayName,
                  permissionProfile: row.permissionProfile,
                })),
                phase({
                  phaseKey: 'supplement',
                  permissionProfile: ['assessment.entry.create'],
                  participantScope: [scoped.p2],
                }),
              ],
            },
            admin,
          )
          yield* assessment.advancePhase(
            f.t,
            scoped.batch.id,
            { to: plan[1]!.id, force: true, reason: 'test closes filing' },
            admin,
          )
          const leftOut = yield* filingOf(scoped.batch.id, f.s1)
          const namedIn = yield* filingOf(scoped.batch.id, f.s2)

          // a filing stage whose only question has been withdrawn
          const emptied = yield* runningBatch(f, { profile: PROFILE })
          yield* assessment.setItemStatus(
            f.t,
            emptied.item.id,
            { status: 'voided', reason: 'asked by mistake' },
            admin,
          )
          const nothingToFile = yield* filingOf(emptied.batch.id, f.s1)

          // archived after filing, then reopened for review work next week
          const reopened = yield* runningBatch(f, { profile: PROFILE })
          const stages = yield* assessment.getPlan(f.t, reopened.batch.id, admin)
          yield* assessment.advancePhase(
            f.t,
            reopened.batch.id,
            { to: stages[1]!.id, force: true, reason: 'test closes filing' },
            admin,
          )
          yield* assessment.setBatchStatus(f.t, reopened.batch.id, { status: 'archived' }, admin)
          yield* assessment.setBatchStatus(
            f.t,
            reopened.batch.id,
            {
              status: 'active',
              reason: 'late appeals',
              phase: { displayName: 'Review', permissionProfile: ['assessment.review.process'] },
              plannedEntryAt: Date.now() + 24 * 3_600_000,
            },
            admin,
          )
          // the administrator is on the roster too, and sees a round waiting
          // to resume, which its participants do not yet
          const behind = yield* filingOf(reopened.batch.id, f.admin)

          return { leftOut, namedIn, nothingToFile, behind }
        }),
      ),
    )
    expect(result.leftOut).toBe('closed')
    expect(result.namedIn).toBe('upcoming')
    expect(result.nothingToFile).toBe('closed')
    expect(result.behind).toBe('closed')
  }, 120_000)
})
