import {
  decideReviewAtCurrentStage,
  requestSupplementAtCurrentStage,
  THREE_DAYS,
} from './support/round.ts'
import { Deferred, Effect, Fiber } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sql } from 'kysely'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { transaction } from '@qualy/plugin-database/server'
import { Assessment } from '../src/server/index.ts'
import { bumpParticipantAttention } from '../src/entry/attention-db.ts'
import { GATED, ok, one, run, runningBatch, seed, staged } from './support/round.ts'
import { rewritableHistory } from './support/history.ts'
import { fixedScoring } from '../src/scoring/configuration.ts'

// The unread dot's whole contract (§32.72): external changes ring the bell,
// the owner's own acts never do, looking silences exactly what was looked
// at, and a change racing the look stays unread. Stage handovers are not
// news - only the verdict is.

const PROFILE = [...GATED, 'assessment.review.process']

describe.runIf(postgresAvailable)('the participant attention model', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-attention')
    await rewritableHistory(db)
  })

  afterAll(async () => {
    await db?.dispose()
  })

  // A page resumes at the exact row the one before it ended on: PostgreSQL's
  // precision and the deterministic tie-breakers hold when several events
  // land within the same millisecond.
  it('pages the story without dropping rows that share an instant', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('at-paging')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: PROFILE })
          const s1 = f.principal(f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          yield* assessment.appendEntryRevision(f.t, entry.id, { payload: {} }, s1)
          yield* assessment.appendEntryRevision(f.t, entry.id, { payload: {} }, s1)
          const submitted = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          yield* requestSupplementAtCurrentStage(
            assessment,
            f.t,
            submitted.currentReviewInstanceId!,
            {
              instructions: '请补充现场照片',
              requirements: [{ label: '照片', kind: 'file', required: true }],
            },
            f.principal(f.reviewer),
          )
          // every row of this story into one millisecond, a microsecond
          // apart: the shape a burst of writes really has, and the shape a
          // truncated cursor cannot page through
          yield* runSql(sql`
            with ordered as (
              select id, row_number() over (order by created_at, id) as n
              from entry_revisions where entry_id = ${entry.id}
            )
            update entry_revisions t
               set created_at = timestamptz '2026-08-01 10:00:00.500100+00'
                                + (o.n * interval '1 microsecond')
              from ordered o where o.id = t.id and t.tenant_id = ${f.t}`)
          for (const table of ['review_events', 'review_instances']) {
            yield* runSql(sql`
              update ${sql.raw(table)} set created_at = timestamptz '2026-08-01 10:00:00.500800+00'
              where tenant_id = ${f.t}`)
          }

          const read = (asked: Parameters<typeof assessment.listMyActivity>[2]) =>
            assessment.listMyActivity(f.t, g.batch.id, asked, s1)
          const whole = yield* read({ limit: '50' })
          const paged: string[] = []
          let cursor: string | undefined
          for (let turn = 0; turn < 20; turn += 1) {
            const page = yield* read({ limit: '2', ...(cursor === undefined ? {} : { cursor }) })
            paged.push(...page.items.map((one) => one.id))
            if (page.nextCursor === null) break
            cursor = page.nextCursor
          }
          // a cursor is a place in one question's answer and no other's
          const elsewhere = yield* Effect.exit(read({ about: 'own', cursor: cursor! }))
          return { whole, paged, elsewhere }
        }),
      ),
    )
    // two drafts, the one that was handed in, and the ask
    expect(result.whole.items.map((one) => one.kind)).toEqual([
      'supplement-requested',
      'entry-submitted',
      'entry-revised',
      'entry-created',
    ])
    expect(result.whole.nextCursor).toBeNull()
    // and walking it two at a time reads the same story, in the same order
    expect(result.paged).toEqual(result.whole.items.map((one) => one.id))
    expect(result.elsewhere._tag).toBe('Failure')
  })

  it('tells whose doing each row is, on one question, from a day on, or once a claim', async () => {
    const FORM = {
      fields: [
        { id: 'f-title', key: 'title', type: 'text', label: '活动名称', required: true },
        { id: 'f-hours', key: 'hours', type: 'integer', label: '时长', required: true },
      ],
    }
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('at-filters')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: PROFILE, form: FORM })
          const s1 = f.principal(f.s1)
          const judge = f.principal(f.reviewer)
          const claim = yield* assessment.createEntry(
            f.t,
            {
              itemId: g.item.id,
              participantId: g.p1,
              payload: { title: '社区图书整理', hours: 3 },
            },
            s1,
          )
          const first = yield* assessment.setEntryStatus(f.t, claim.id, 'in_review', s1)
          yield* requestSupplementAtCurrentStage(
            assessment,
            f.t,
            first.currentReviewInstanceId!,
            {
              instructions: '请说明时长',
              requirements: [{ label: '说明', kind: 'text', required: true }],
              within: THREE_DAYS,
            },
            judge,
          )
          const ask = (yield* assessment.getEntry(f.t, claim.id, s1)).supplement!
          yield* assessment.answerSupplement(
            f.t,
            ask.requestId,
            { payload: { [ask.requirements[0]!.key]: '每周两次' } },
            s1,
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            first.currentReviewInstanceId!,
            { decision: 'reject', comment: '时长不符' },
            judge,
          )
          yield* assessment.appendEntryRevision(
            f.t,
            claim.id,
            { payload: { title: '社区图书整理', hours: 4 } },
            s1,
          )
          const second = yield* assessment.setEntryStatus(f.t, claim.id, 'in_review', s1)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            second.currentReviewInstanceId!,
            { decision: 'approve' },
            judge,
          )
          const read = (asked: Parameters<typeof assessment.listMyActivity>[2], who = s1) =>
            Effect.map(assessment.listMyActivity(f.t, g.batch.id, asked, who), (page) => page.items)
          return {
            whole: yield* read({}),
            own: yield* read({ about: 'own' }),
            asked: yield* read({ about: 'asked' }),
            results: yield* read({ about: 'result' }),
            news: yield* read({ about: 'result', latest: 'claim' }),
            here: yield* read({ itemId: g.item.id }),
            nowhere: yield* read({ itemId: claim.id }),
            later: yield* read({ since: Date.now() + 60_000 }),
            judged: yield* read({ perspective: 'reviewer', about: 'own' }, judge),
            answeredTo: yield* read({ perspective: 'reviewer', about: 'asked' }, judge),
          }
        }),
      ),
    )
    const kinds = (rows: typeof result.whole) => rows.map((row) => row.kind)
    // one line for each act: what was written and handed in at once is one
    expect(kinds(result.whole)).toEqual([
      'review-approved',
      'entry-submitted',
      'review-rejected',
      'supplement-submitted',
      'supplement-requested',
      'entry-submitted',
    ])
    expect(kinds(result.own)).toEqual([
      'entry-submitted',
      'supplement-submitted',
      'entry-submitted',
    ])
    expect(kinds(result.asked)).toEqual(['supplement-requested'])
    expect(kinds(result.results)).toEqual(['review-approved', 'review-rejected'])
    expect(kinds(result.news)).toEqual(['review-approved'])
    expect(result.here).toEqual(result.whole)
    expect(result.nowhere).toEqual([])
    expect(result.later).toEqual([])
    // handed in again, it says what it answers differently; the first time there is nothing to say
    expect(result.own.map((row) => row.changed)).toEqual([['时长'], null, null])
    expect(result.own[1]!.answer).toEqual([{ kind: 'text', text: '每周两次' }])
    expect(result.asked[0]!.dueAt).not.toBeNull()
    expect(result.whole[0]!.name).toEqual([
      { label: null, value: '社区图书整理' },
      { label: '时长', value: '4' },
    ])
    // the reviewer's own doing, and what was sent back to them
    expect(kinds(result.judged)).toEqual([
      'review-approved',
      'review-rejected',
      'supplement-requested',
    ])
    expect(kinds(result.answeredTo)).toEqual(['supplement-answered'])
  })

  it('rings on the verdict, not on the stage handover, and a look silences it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('at-verdict')
          const assessment = yield* Assessment
          // two stages, so a mid-chain approval exists to NOT ring on
          const g = yield* runningBatch(f, {
            profile: PROFILE,
            stages: [
              {
                id: 'class',
                selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                quorum: { type: 'any' },
              },
              {
                id: 'class-again',
                selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                quorum: { type: 'any' },
              },
            ],
          })
          const s1 = f.principal(f.s1)
          const unread = () =>
            Effect.map(
              assessment.listMyEntries(f.t, g.batch.id, {}, s1),
              (page) => page.attention.unreadEntryIds,
            )

          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const submitted = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)
          // own acts ring nothing
          const afterOwn = yield* unread()

          // the first stage confirms; the round moves on - still no news
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            submitted.currentReviewInstanceId!,
            { decision: 'approve' },
            f.principal(f.reviewer),
          )
          const afterHandover = yield* unread()

          // the second reviewer is excluded? same reviewer holds both class
          // stages - same-round independence only binds the escalation
          // route, so the same judge may take the second step here
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            submitted.currentReviewInstanceId!,
            { decision: 'approve' },
            f.principal(f.reviewer),
          )
          const afterVerdict = yield* unread()

          yield* assessment.markMyEntryRead(f.t, g.batch.id, entry.id, s1)
          const afterLook = yield* unread()
          // idempotent: looking twice is still just looked
          const again = yield* assessment.markMyEntryRead(f.t, g.batch.id, entry.id, s1)
          return { afterOwn, afterHandover, afterVerdict, afterLook, again, entryId: entry.id }
        }),
      ),
    )

    expect(result.afterOwn).toEqual([])
    expect(result.afterHandover).toEqual([])
    expect(result.afterVerdict).toEqual([result.entryId])
    expect(result.afterLook).toEqual([])
    expect(result.again).toEqual({ ok: true })
  })

  // Reading is by the claim (ruling of 2026-09-26): news on one claim is
  // read by opening that claim, and its neighbours under the same question
  // keep theirs until they are opened too.
  it('reads one claim at a time, and never somebody else’s', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('at-per-claim')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: PROFILE })
          const s1 = f.principal(f.s1)
          // two claims under the one question: the first given up to make
          // room for the second, then news on both
          const first = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          yield* assessment.setEntryStatus(f.t, first.id, 'voided', s1)
          const second = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          yield* transaction(
            Effect.gen(function* () {
              yield* bumpParticipantAttention(f.t, first.id)
              yield* bumpParticipantAttention(f.t, second.id)
            }),
          )
          const unread = () =>
            Effect.map(
              assessment.listMyEntries(f.t, g.batch.id, {}, s1),
              (page) => page.attention.unreadEntryIds,
            )
          const before = yield* unread()
          // somebody else in the round names this reader's claim: nothing moves,
          // and the answer is the one their own claim would get
          const stranger = yield* assessment.markMyEntryRead(
            f.t,
            g.batch.id,
            second.id,
            f.principal(f.s2),
          )
          const afterStranger = yield* unread()
          yield* assessment.markMyEntryRead(f.t, g.batch.id, first.id, s1)
          const afterFirst = yield* unread()
          const desk = (yield* assessment.getMyOverview(f.t, g.batch.id, s1)).participant!
          return {
            before,
            stranger,
            afterStranger,
            afterFirst,
            desk: desk.unreadEntryIds,
            first: first.id,
            second: second.id,
          }
        }),
      ),
    )

    expect(result.before).toEqual([result.first, result.second])
    expect(result.stranger).toEqual({ ok: true })
    expect(result.afterStranger).toEqual([result.first, result.second])
    // the claim read is read; its neighbour under the same question is not
    expect(result.afterFirst).toEqual([result.second])
    expect(result.desk).toEqual([result.second])
  })

  // What somebody is asked for is told by the claim that waits for them, and
  // no look at it ends that (§32.120 ④): the mark is for results alone.
  it('never marks an ask, and tells the story in order', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('at-race')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: PROFILE })
          const s1 = f.principal(f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const submitted = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)

          yield* requestSupplementAtCurrentStage(
            assessment,
            f.t,
            submitted.currentReviewInstanceId!,
            {
              instructions: '请补充现场照片',
              requirements: [{ label: '照片', kind: 'file', required: true }],
            },
            f.principal(f.reviewer),
          )
          // looked at, it goes on waiting
          yield* assessment.markMyEntryRead(f.t, g.batch.id, entry.id, s1)
          const waiting = (yield* assessment.getMyOverview(f.t, g.batch.id, s1)).participant!
          const mine = yield* assessment.getEntry(f.t, entry.id, s1)
          yield* assessment.cancelSupplement(
            f.t,
            mine.supplement!.requestId,
            f.principal(f.reviewer),
          )

          // the desk knows what needs a hand, and the activity tells the
          // story newest first in business words
          const overview = yield* assessment.getMyOverview(f.t, g.batch.id, s1)
          const activity = yield* assessment.listMyActivity(f.t, g.batch.id, {}, s1)
          return {
            waiting,
            entryId: entry.id,
            summary: overview.participant!,
            kinds: activity.items.map((one) => one.kind),
            ats: activity.items.map((one) => one.at),
          }
        }),
      ),
    )

    expect(result.waiting.actions.map((one) => one.entryId)).toEqual([result.entryId])
    expect(result.waiting.unreadEntryIds).toEqual([])
    // the ask was cancelled, so nothing needs the owner's hand any more
    expect(result.summary.actions).toEqual([])
    expect(result.summary.unreadEntryIds).toEqual([])
    // newest first: cancel, ask, submit - and no raw event kinds
    expect(result.kinds).toEqual([
      'supplement-cancelled',
      'supplement-requested',
      'entry-submitted',
    ])
    // the wire speaks ISO, not postgres text: the browser parses it as-is
    for (const at of result.ats) {
      expect(at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    }
  })

  // The same rule as above, but with the two genuinely overlapping rather
  // than one after the other. The look queues on the row the bump holds, and
  // the database runs read committed: a statement that reads the attention
  // off the row it is writing re-reads it once the lock frees, so the look
  // marked the very change it was racing and the dot never came back.
  it('keeps a bump that lands while the look is waiting on the row', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('at-lock-race')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: PROFILE })
          const s1 = f.principal(f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )

          // the bump, held open on its own connection until the look is seen
          // queueing on the entry row it locked
          const queued = yield* Deferred.make<void>()
          const holder = yield* Effect.forkChild(
            transaction(
              Effect.gen(function* () {
                yield* bumpParticipantAttention(f.t, entry.id)
                yield* Deferred.succeed(queued, undefined)
                for (let waited = 0; waited < 300; waited += 1) {
                  // a transaction keeps its first look at the activity table
                  // unless told to look again
                  yield* runSql(sql`select pg_stat_clear_snapshot()`)
                  const waiting = one<{ n: number }>(
                    yield* runSql(sql`
                      select count(*)::int as n from pg_stat_activity
                       where datname = current_database() and wait_event_type = 'Lock'`),
                  ).n
                  if (waiting > 0) return true
                  yield* Effect.sleep('50 millis')
                }
                return false
              }),
            ),
          )
          yield* Deferred.await(queued)
          yield* assessment.markMyEntryRead(f.t, g.batch.id, entry.id, s1)
          const waited = yield* Fiber.join(holder)

          const row = one<{ marked: number; seen: number }>(
            yield* runSql(sql`
              select participant_attention_revision as marked, participant_seen_revision as seen
              from entries where id = ${entry.id}`),
          )
          return {
            waited,
            row,
            unread: (yield* assessment.listMyEntries(f.t, g.batch.id, {}, s1)).attention
              .unreadEntryIds,
            entryId: entry.id,
          }
        }),
      ),
    )

    // the look really did queue on the lock; without that this proves nothing
    expect(result.waited).toBe(true)
    expect(result.row.marked).toBeGreaterThan(result.row.seen)
    expect(result.unread).toEqual([result.entryId])
  })

  it('lists the open ask and the return mark as the two things to handle', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('at-actions')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: PROFILE })
          const s1 = f.principal(f.s1)
          const admin = f.principal(f.admin)
          const first = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          const sent = yield* assessment.setEntryStatus(f.t, first.id, 'in_review', s1)
          // approved by the round, then sent back by the administrator:
          // that is the return mark the summary must carry
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            sent.currentReviewInstanceId!,
            { decision: 'approve' },
            f.principal(f.reviewer),
          )
          yield* assessment.interveneOnEntry(
            f.t,
            first.id,
            { kind: 'return-for-revision', reason: '证书等级与填写不符', within: THREE_DAYS },
            admin,
          )
          // read while the claim is still in the owner's hands: the return
          // mark only exists between the sending back and the answer, so a
          // desk read after the resubmission cannot see it at all
          const returned = (yield* assessment.getMyOverview(f.t, g.batch.id, s1)).participant!
          // and a fresh round on the same claim carrying an open ask -
          // a returned claim answers with a new version first (§32.65)
          yield* assessment.appendEntryRevision(f.t, first.id, { payload: {} }, s1)
          const resent = yield* assessment.setEntryStatus(f.t, first.id, 'in_review', s1)
          yield* requestSupplementAtCurrentStage(
            assessment,
            f.t,
            resent.currentReviewInstanceId!,
            {
              instructions: '请补充证书原件',
              requirements: [{ label: '证书', kind: 'file', required: true }],
            },
            f.principal(f.reviewer),
          )
          return {
            returned,
            entryId: first.id,
            summary: (yield* assessment.getMyOverview(f.t, g.batch.id, s1)).participant!,
          }
        }),
      ),
    )

    // sent back: one thing to handle, and it is the return
    expect(result.returned.actions.map((action) => action.kind)).toEqual(['revision'])
    expect(result.returned.actions[0]).toMatchObject({
      kind: 'revision',
      entryId: result.entryId,
      summary: '证书等级与填写不符',
    })
    // answered: the return is done and the open ask takes its place
    const kinds = result.summary.actions.map((action) => action.kind)
    expect(kinds).toEqual(['supplement'])
    expect(result.summary.actions.find((one) => one.kind === 'supplement')?.summary).toBe(
      '请补充证书原件',
    )
  })

  // A draft waits on its owner until it is handed in or given up; one written
  // over a claim sent back with a deadline goes on being that claim (§32.120).
  it('lists what was begun and not handed in, with how much is still blank', async () => {
    const FORM = {
      fields: [
        { id: 'f-title', key: 'title', type: 'text', label: '活动名称', required: true },
        {
          id: 'f-proof',
          key: 'proof',
          type: 'attachment',
          label: '证明',
          required: true,
          maxCount: 3,
        },
        { id: 'f-note', key: 'note', type: 'text', label: '备注' },
      ],
    }
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('at-drafts')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: PROFILE, form: FORM })
          const s1 = f.principal(f.s1)
          const desk = () =>
            Effect.map(assessment.getMyOverview(f.t, g.batch.id, s1), (read) => read.participant!)
          const file = yield* staged(f.t, f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            {
              itemId: g.item.id,
              participantId: g.p1,
              payload: { title: '社区图书整理', proof: [file] },
            },
            s1,
          )
          // the question then asks for one thing more than it did
          const admin = f.principal(f.admin)
          const asked = (yield* assessment.getItem(f.t, g.item.id, admin)).currentRevision!
          yield* assessment.updateItem(
            f.t,
            g.item.id,
            {
              config: {
                entryChannels: ['participant'],
                formConfig: {
                  fields: [
                    ...FORM.fields,
                    { id: 'f-date', key: 'date', type: 'date', label: '日期', required: true },
                  ],
                },
                scoringConfig: asked.scoringConfig,
                reviewPolicy: asked.reviewPolicy,
              } as never,
              reason: '增加日期',
            },
            admin,
          )
          const begun = yield* desk()
          yield* assessment.setEntryStatus(f.t, entry.id, 'voided', s1)
          const given = yield* desk()
          return { begun, given, entryId: entry.id, itemId: g.item.id }
        }),
      ),
    )
    expect(result.begun.actions).toEqual([])
    expect(result.begun.drafts).toEqual([
      {
        entryId: result.entryId,
        itemId: result.itemId,
        itemTitle: '退役复学',
        name: [{ label: null, value: '社区图书整理' }],
        savedAt: expect.any(String),
        missing: 1,
      },
    ])
    expect(result.given.drafts).toEqual([])
  })

  it('reads every result at once, and nobody else’s', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('at-read-all')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: PROFILE })
          const s1 = f.principal(f.s1)
          const s2 = f.principal(f.s2)
          const mine = [] as string[]
          for (let turn = 0; turn < 2; turn += 1) {
            const entry = yield* assessment.createEntry(
              f.t,
              { itemId: g.item.id, participantId: g.p1, payload: {} },
              s1,
            )
            yield* assessment.setEntryStatus(f.t, entry.id, 'voided', s1)
            mine.push(entry.id)
          }
          const theirs = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p2, payload: {} },
            s2,
          )
          yield* transaction(
            Effect.forEach([...mine, theirs.id], (id) => bumpParticipantAttention(f.t, id)),
          )
          const unread = (as: typeof s1) =>
            Effect.map(
              assessment.getMyOverview(f.t, g.batch.id, as),
              (desk) => desk.participant!.unreadEntryIds,
            )
          const before = yield* unread(s1)
          yield* assessment.markMyEntriesRead(f.t, g.batch.id, s1)
          return {
            before,
            mine,
            after: yield* unread(s1),
            theirs: yield* unread(s2),
            id: theirs.id,
          }
        }),
      ),
    )
    expect([...result.before].sort()).toEqual([...result.mine].sort())
    expect(result.after).toEqual([])
    expect(result.theirs).toEqual([result.id])
  })

  it('gives the reviewer a desk of their own: the queue count, and their acts in their voice', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('at-reviewer')
          const assessment = yield* Assessment
          // two stages, so one approval hands on and the next one settles
          const g = yield* runningBatch(f, {
            profile: PROFILE,
            stages: [
              {
                id: 'class',
                selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                quorum: { type: 'any' },
              },
              {
                id: 'class-again',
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
          const submitted = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', s1)

          // one claim waiting, nothing done yet: the desk counts, the feed is quiet
          const before = yield* assessment.getMyOverview(f.t, g.batch.id, judge)
          const quiet = yield* assessment.listMyActivity(f.t, g.batch.id, {}, judge)

          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            submitted.currentReviewInstanceId!,
            { decision: 'approve' },
            judge,
          )
          const midway = yield* assessment.listMyActivity(f.t, g.batch.id, {}, judge)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            submitted.currentReviewInstanceId!,
            { decision: 'approve' },
            judge,
          )
          const after = yield* assessment.getMyOverview(f.t, g.batch.id, judge)
          const story = yield* assessment.listMyActivity(f.t, g.batch.id, {}, judge)
          // each lane alone: the reviewer lane also walks the query shape
          // where the reviewer piece leads the union
          const reviewerLane = yield* assessment.listMyActivity(
            f.t,
            g.batch.id,
            { perspective: 'reviewer' },
            judge,
          )
          const filtered = yield* assessment.listMyActivity(
            f.t,
            g.batch.id,
            { perspective: 'participant' },
            judge,
          )
          return { before, quiet, midway, after, story, reviewerLane, filtered }
        }),
      ),
    )

    // the fixture's org-scope import sweeps the reviewer into the roster
    // too, so their participant branch exists and is simply empty
    expect(result.before.participant).toEqual({ unreadEntryIds: [], actions: [], drafts: [] })
    // one line for the step it waits at, naming the question it answers
    expect(result.before.reviewer).toMatchObject({
      pendingCount: 1,
      steps: [
        {
          step: { label: null, nodeName: expect.any(String), roleNames: [expect.any(String)] },
          count: 1,
          items: [{ count: 1 }],
          itemCount: 1,
        },
      ],
      answered: [],
      judgedToday: 0,
    })
    expect(result.quiet.items).toEqual([])
    // a mid-chain approval is a handover in the reviewer's own story too
    expect(result.midway.items.map((one) => one.kind)).toEqual(['review-stage-approved'])
    expect(result.after.reviewer).toMatchObject({ pendingCount: 0, steps: [], judgedToday: 2 })
    const settled = result.story.items[0]!
    expect(result.story.items.map((one) => one.kind)).toEqual([
      'review-approved',
      'review-stage-approved',
    ])
    expect(settled.perspective).toBe('reviewer')
    expect(settled.subjectName).not.toBeNull()
    // the door closed with the round: the server hands out no way back
    // into a finished instance this reader could no longer open (§32.74)
    expect(settled.instanceId).toBeNull()
    // mid-chain the round was still this judge's to open
    expect(result.midway.items[0]!.instanceId).not.toBeNull()
    expect(result.reviewerLane.items.map((one) => one.kind)).toEqual([
      'review-approved',
      'review-stage-approved',
    ])
    expect(result.filtered.items).toEqual([])
  })

  it('only shows the submitted revision of another person’s claim in reviewer activity', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('at-private-summary')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: PROFILE })
          const owner = f.principal(f.s1)
          const judge = f.principal(f.reviewer)
          const item = yield* assessment.createItem(
            f.t,
            g.batch.id,
            {
              itemType: 'evidence',
              title: 'Claim',
              scoreGroupId: g.item.scoreGroupId,
              maxEntries: 1,
              config: {
                entryChannels: ['participant'],
                formConfig: { fields: [{ key: 'summary', type: 'text', label: 'Summary' }] },
                scoringConfig: fixedScoring('1.00'),
                reviewPolicy: {
                  normal: {
                    stages: [
                      {
                        id: 'class',
                        selector: {
                          kind: 'roleAt',
                          nodeTypeId: f.classType,
                          roleIds: [f.reviewRole],
                        },
                        quorum: { type: 'any' },
                      },
                    ],
                  },
                  escalation: { stages: [] },
                },
              },
            },
            f.principal(f.admin),
          )
          yield* assessment.setItemStatus(f.t, item.id, { status: 'active' }, f.principal(f.admin))
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: g.p1, payload: { summary: 'submitted' } },
            owner,
          )
          const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', owner)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            sent.currentReviewInstanceId!,
            { decision: 'reject', comment: 'revise' },
            judge,
          )
          yield* assessment.appendEntryRevision(
            f.t,
            entry.id,
            { payload: { summary: 'private draft' } },
            owner,
          )
          const ownerDraft = yield* assessment.listMyActivity(f.t, g.batch.id, {}, owner)
          const reviewerDraft = yield* assessment.listMyActivity(f.t, g.batch.id, {}, judge)
          yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', owner)
          const reviewerSubmitted = yield* assessment.listMyActivity(f.t, g.batch.id, {}, judge)
          return { entry, ownerDraft, reviewerDraft, reviewerSubmitted }
        }),
      ),
    )
    const summaries = (activity: typeof result.ownerDraft) =>
      activity.items.filter((row) => row.entryId === result.entry.id).map((row) => row.name)
    expect(summaries(result.ownerDraft)).not.toEqual([])
    expect(
      summaries(result.ownerDraft).every((summary) => summary[0]?.value === 'private draft'),
    ).toBe(true)
    expect(summaries(result.reviewerDraft)).not.toEqual([])
    expect(
      summaries(result.reviewerDraft).every((summary) => summary[0]?.value === 'submitted'),
    ).toBe(true)
    expect(summaries(result.reviewerSubmitted)).not.toEqual([])
    expect(
      summaries(result.reviewerSubmitted).every((summary) => summary[0]?.value === 'private draft'),
    ).toBe(true)
  })
})
