import { sql } from 'kysely'
import { Effect, Exit } from 'effect'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closenessOf } from '../src/review/likeness.ts'
import { Assessment } from '../src/server/index.ts'
import { rewritableHistory } from './support/history.ts'
import { REVIEW_OPEN } from './support/review-rounds.ts'
import {
  decideReviewAtCurrentStage,
  errorOf,
  ok,
  requestSupplementAtCurrentStage,
  run,
  runningBatch,
  seed,
  type Seeded,
  staged,
} from './support/round.ts'

// What else the person whose claim is being judged has handed in: read by
// whoever judges it, while it is theirs to judge, to see whether one of them
// is the same activity handed in again.

const FORM = {
  fields: [
    { id: 'name', key: 'name', type: 'text', label: 'Name' },
    { id: 'org', key: 'org', type: 'text', label: 'Host' },
    {
      id: 'level',
      key: 'level',
      type: 'choice',
      label: 'Level',
      options: [
        { value: 'n', label: '国赛' },
        { value: 'p', label: '省赛' },
      ],
    },
    { id: 'rank', key: 'rank', type: 'integer', label: 'Place' },
  ],
}
/** claims are told apart by their name alone, so the rest is what tells two of one name apart */
const NAMED = { entrySummary: { fieldIds: ['name'] } }

describe('how close another claim stands', () => {
  const closest = (name: string, others: readonly string[]) => {
    const near = closenessOf(
      { name, said: [] },
      others.map((one) => [one]),
    )
    return others[near.indexOf(Math.max(...near))]
  }

  it('goes by what the names share, however they were typed', () => {
    const others = ['校园歌手大赛', '蓝桥杯程序设计竞赛（省赛）', '学科竞赛经验交流会']
    expect(closest('第十五届「蓝桥杯」程序设计大赛', others)).toBe(others[1])
    expect(closest('Robot  Contest', ['Choir evening', 'ROBOT-CONTEST 2026', 'Contest talk'])).toBe(
      'ROBOT-CONTEST 2026',
    )
  })

  it('weighs what most of them share less than what one of them alone does', () => {
    const said = (words: readonly string[]) =>
      closenessOf(
        { name: '机器人大赛', said: [] },
        words.map((one) => [one]),
      )
    const [shared, alone] = said(['朗诵大赛', '机器人讲座', '合唱大赛', '摄影大赛'])
    expect(alone).toBeGreaterThan(shared!)
    expect(said([])).toEqual([])
    // nothing in common, or nothing said, is no closeness at all
    expect(said(['', 'x'])).toEqual([0, 0])
  })
})

describe.runIf(postgresAvailable)('the other claims beside one being judged', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-review-others')
    await rewritableHistory(db)
  })
  afterAll(async () => {
    await db?.dispose()
  })

  /** a round whose question asks for the form above and takes any number of claims */
  const round = (f: Seeded, name: string) =>
    Effect.gen(function* () {
      const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
      yield* runSql(sql`update assessment_batches set name = ${name} where id = ${g.batch.id}`)
      yield* runSql(sql`update assessment_items set max_entries = null where id = ${g.item.id}`)
      yield* runSql(sql`
        update assessment_item_revisions
           set form_config = ${JSON.stringify(FORM)}::jsonb,
               display_config = ${JSON.stringify(NAMED)}::jsonb
         where item_id = ${g.item.id}`)
      return g
    })
  type Round = Effect.Success<ReturnType<typeof round>>

  /** a claim with these answers, handed in with these files */
  const claim = (
    f: Seeded,
    g: Round,
    answers: Record<string, unknown>,
    over: { files?: readonly string[]; draft?: boolean; as?: 's1' | 's2' } = {},
  ) =>
    Effect.gen(function* () {
      const assessment = yield* Assessment
      const who = over.as === 's2' ? f.s2 : f.s1
      const entry = yield* assessment.createEntry(
        f.t,
        {
          itemId: g.item.id,
          participantId: over.as === 's2' ? g.p2 : g.p1,
          payload: { files: over.files ?? [] },
        },
        f.principal(who),
      )
      yield* runSql(sql`
        update entry_revisions set payload = payload || ${JSON.stringify(answers)}::jsonb
        where entry_id = ${entry.id}`)
      if (over.draft === true) return { entryId: entry.id, instanceId: '' }
      const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', f.principal(who))
      return { entryId: entry.id, instanceId: sent.currentReviewInstanceId! }
    })

  it('lists them from every question and earlier rounds too, the closest first', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('others-list')
          const assessment = yield* Assessment
          const reviewer = f.principal(f.reviewer)
          const last = yield* round(f, '上学期')
          const before = yield* claim(f, last, { name: '蓝桥杯程序设计竞赛', level: 'p', rank: 2 })
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            before.instanceId,
            { decision: 'approve' },
            reviewer,
          )
          const now = yield* round(f, '本学期')
          const singing = yield* claim(f, now, { name: '校园歌手大赛', org: '校团委' })
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            singing.instanceId,
            { decision: 'reject', comment: 'not this one' },
            reviewer,
          )
          const judged = yield* claim(f, now, {
            name: '第十五届「蓝桥杯」程序设计大赛',
            level: 'n',
          })
          const list = (request: object) =>
            assessment.listOtherClaims(f.t, judged.instanceId, request, reviewer)
          return {
            before,
            singing,
            near: yield* list({}),
            latest: yield* list({ order: 'latest' }),
            byRound: yield* list({ search: '上学期' }),
            within: yield* list({ place: 'item' }),
            elsewhere: yield* list({ place: 'elsewhere' }),
            besides: yield* list({ place: 'round' }),
            byAnswer: yield* list({ search: '校团委' }),
            nothing: yield* list({ search: '校学生会' }),
            second: yield* list({ page: '2', limit: '1' }),
          }
        }),
      ),
    )
    const ids = (page: { items: readonly { entryId: string }[] }) =>
      page.items.map(({ entryId }) => entryId)
    expect(ids(result.near)).toEqual([result.before.entryId, result.singing.entryId])
    expect(ids(result.latest)).toEqual([result.singing.entryId, result.before.entryId])
    expect(result.near.items[0]).toMatchObject({
      batch: { name: '上学期' },
      name: [{ label: null, value: '蓝桥杯程序设计竞赛' }],
      telling: [
        { label: null, value: '省赛' },
        { label: 'Place', value: '2' },
      ],
      state: 'settled',
      worth: '3.00',
      done: 1,
      total: 1,
      sameFile: false,
    })
    // one that counts for nothing says no amount, and one of this round names none
    expect(result.near.items[1]).toMatchObject({ batch: null, state: 'refused', worth: null })
    expect([ids(result.byRound), ids(result.byAnswer), ids(result.nothing)]).toEqual([
      [result.before.entryId],
      [result.singing.entryId],
      [],
    ])
    expect([ids(result.within), ids(result.elsewhere), ids(result.besides)]).toEqual([
      [result.singing.entryId],
      [result.before.entryId],
      [],
    ])
    // how many stand where is said of all of them, whichever are asked for
    for (const page of [result.near, result.within, result.nothing])
      expect(page.many).toEqual({ item: 1, round: 0, elsewhere: 1 })
    // what was searched for never changes how many there are
    expect(result.nothing).toMatchObject({ total: 0, all: 2 })
    expect(ids(result.second)).toEqual([result.singing.entryId])
  })

  it('leaves out what was never filed, was taken back, or is somebody else’s', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('others-out')
          const assessment = yield* Assessment
          const s1 = f.principal(f.s1)
          const g = yield* round(f, 'Round')
          yield* claim(f, g, { name: 'a draft' }, { draft: true })
          const back = yield* claim(f, g, { name: 'taken back' })
          yield* assessment.setEntryStatus(f.t, back.entryId, 'draft', s1)
          const gone = yield* claim(f, g, { name: 'given up' })
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            gone.instanceId,
            { decision: 'reject', comment: 'no' },
            f.principal(f.reviewer),
          )
          yield* assessment.setEntryStatus(f.t, gone.entryId, 'voided', s1)
          const recorded = yield* claim(f, g, { name: 'recorded by the office' })
          yield* runSql(sql`update entries set source = 'record' where id = ${recorded.entryId}`)
          yield* claim(f, g, { name: 'somebody else’s' }, { as: 's2' })
          const judged = yield* claim(f, g, { name: 'judged' })
          const kept = yield* claim(f, g, { name: 'kept' })
          const page = yield* assessment.listOtherClaims(
            f.t,
            judged.instanceId,
            {},
            f.principal(f.reviewer),
          )
          const opened = (entryId: string) =>
            Effect.map(
              Effect.exit(
                assessment.getOtherClaim(f.t, judged.instanceId, entryId, f.principal(f.reviewer)),
              ),
              Exit.isSuccess,
            )
          return {
            ids: page.items.map(({ entryId }) => entryId),
            kept: kept.entryId,
            opened: {
              kept: yield* opened(kept.entryId),
              back: yield* opened(back.entryId),
              gone: yield* opened(gone.entryId),
              recorded: yield* opened(recorded.entryId),
              // the judged one is on the desk already, not beside it
              judged: yield* opened(judged.entryId),
            },
          }
        }),
      ),
    )
    expect(result.ids).toEqual([result.kept])
    expect(result.opened).toEqual({
      kept: true,
      back: false,
      gone: false,
      recorded: false,
      judged: false,
    })
  })

  it('says which came with the same file, whatever it was called, and puts them first', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('others-file')
          const assessment = yield* Assessment
          const reviewer = f.principal(f.reviewer)
          const g = yield* round(f, 'Round')
          const file = (bytes: number) => staged(f.t, f.s1, bytes)
          const [own, again, added, different] = [
            yield* file(200),
            yield* file(200),
            yield* file(300),
            yield* file(90),
          ]
          const same = yield* claim(f, g, { name: '合唱比赛' }, { files: [again] })
          const near = yield* claim(f, g, { name: '机器人大赛' }, { files: [different] })
          // the file came later here, when more was asked for
          const asked = yield* claim(f, g, { name: '朗诵比赛' })
          yield* requestSupplementAtCurrentStage(
            assessment,
            f.t,
            asked.instanceId,
            {
              instructions: '请补充证书',
              requirements: [{ label: '证书', kind: 'file', required: true }],
            },
            reviewer,
          )
          const request = (yield* assessment.getEntry(f.t, asked.entryId, f.principal(f.s1)))
            .supplement!
          yield* assessment.answerSupplement(
            f.t,
            request.requestId,
            { payload: { f1: [added] } },
            f.principal(f.s1),
          )
          const last = yield* file(300)
          const judged = yield* claim(f, g, { name: '机器人大赛' }, { files: [own, last] })
          const page = yield* assessment.listOtherClaims(f.t, judged.instanceId, {}, reviewer)
          const read = (entryId: string) =>
            assessment.getOtherClaim(f.t, judged.instanceId, entryId, reviewer)
          return {
            own,
            last,
            again,
            added,
            same: same.entryId,
            near: near.entryId,
            asked: asked.entryId,
            page,
            sameRead: yield* read(same.entryId),
            askedRead: yield* read(asked.entryId),
            nearRead: yield* read(near.entryId),
          }
        }),
      ),
    )
    const { page } = result
    expect(page.items.map(({ sameFile }) => sameFile)).toEqual([true, true, false])
    expect(page.items.at(-1)!.entryId).toBe(result.near)
    // told by the judged claim's own copy, for its own list of files
    expect(page.shared).toHaveLength(2)
    expect(page.shared).toEqual(
      expect.arrayContaining([
        { attachmentId: result.own, entryId: result.same },
        { attachmentId: result.last, entryId: result.asked },
      ]),
    )
    expect(result.sameRead.files).toEqual([
      { attachmentId: result.again, added: false, same: true },
    ])
    expect(result.askedRead.files).toEqual([
      { attachmentId: result.added, added: true, same: true },
    ])
    // what came for an ask is told by what it was asked as
    expect(result.askedRead.later).toEqual([{ label: '证书', text: null, files: [result.added] }])
    expect(result.sameRead.later).toEqual([])
    expect(result.nearRead.files.map(({ same }) => same)).toEqual([false])
    expect(result.nearRead.sameFile).toBe(false)
  })

  it('looks no further than the round for whoever runs it, and nowhere for its owner', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('others-reach')
          const assessment = yield* Assessment
          const last = yield* round(f, 'Before')
          const before = yield* claim(f, last, { name: 'before' })
          const now = yield* round(f, 'Now')
          const beside = yield* claim(f, now, { name: 'beside' })
          const judged = yield* claim(f, now, { name: 'judged' })
          const list = (who: string) =>
            Effect.exit(assessment.listOtherClaims(f.t, judged.instanceId, {}, f.principal(who)))
          const idsOf = (exit: Effect.Success<ReturnType<typeof list>>) =>
            Exit.isSuccess(exit)
              ? exit.value.items.map(({ entryId }) => entryId).toSorted()
              : errorOf<{ _tag: string }>(exit)?._tag
          const during = {
            reviewer: idsOf(yield* list(f.reviewer)),
            admin: idsOf(yield* list(f.admin)),
            owner: idsOf(yield* list(f.s1)),
            stranger: idsOf(yield* list(f.s2)),
          }
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            judged.instanceId,
            { decision: 'approve' },
            f.principal(f.reviewer),
          )
          return {
            both: [before.entryId, beside.entryId].toSorted(),
            beside: beside.entryId,
            during,
            after: idsOf(yield* list(f.reviewer)),
          }
        }),
      ),
    )
    expect(result.during).toEqual({
      reviewer: result.both,
      admin: [result.beside],
      owner: 'ASSESSMENT_REVIEW_NOT_FOUND',
      stranger: 'ASSESSMENT_REVIEW_NOT_FOUND',
    })
    // the claim dealt with, what else the person filed is nobody's business here
    expect(result.after).toBe('ASSESSMENT_REVIEW_NOT_FOUND')
  })
})
