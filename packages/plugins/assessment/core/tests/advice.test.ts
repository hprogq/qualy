import { Effect, Exit } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { QueryFailed } from '@qualy/plugin-database/server'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { AssessmentClaims, type Advice, type MaterialArrival } from '../src/plugin.ts'
import { Assessment } from '../src/server/index.ts'
import { followed } from './support/catalogs.ts'
import { accept, REVIEW_OPEN } from './support/review-rounds.ts'
import {
  advised,
  decideReviewAtCurrentStage,
  errorOf,
  ok,
  requestSupplementAtCurrentStage,
  run,
  runningBatch,
  seed,
  staged,
  type Seeded,
} from './support/round.ts'

// What the plugins beside this one are told of a claim: that material came,
// in the very transaction that brought it; what the claim is, as it stands;
// and that what they say of it reaches whoever judges it and nobody else.

const world = (f: Seeded) =>
  Effect.gen(function* () {
    const g = yield* runningBatch(f, {
      profile: [...REVIEW_OPEN, 'assessment.entry.appeal'],
      escalation: [
        {
          id: 'second',
          selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
          quorum: { type: 'any' },
        },
      ],
      display: { description: '附上能证明的材料。', basis: '参加一次计三分。' },
    })
    // somebody else for the step above: whoever judged once may not judge again
    const second = f.s2
    const grant = (yield* runSql<{ id: string }>(sql`
      insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
      values (${f.t}, ${second}, ${f.reviewRole}, ${f.classA}, 'self') returning id`)).rows[0]!
    yield* accept(f.t, g.batch.id, second, grant.id)
    const assessment = yield* Assessment
    const file = (payload: Record<string, unknown> = {}) =>
      Effect.gen(function* () {
        const as = f.principal(f.s1)
        const entry = yield* assessment.createEntry(
          f.t,
          { itemId: g.item.id, participantId: g.p1, payload },
          as,
        )
        const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', as)
        return { entryId: entry.id, instanceId: sent.currentReviewInstanceId! }
      })
    return { ...g, assessment, file, second: f.principal(second) }
  })

describe.runIf(postgresAvailable)('what others are told of a claim', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('assessment-advice')
  })
  afterAll(() => db?.dispose())

  /** keeps what is told while the effect runs, for one tenant: suites share the catalogs */
  const listening = <A, E, R>(tenantId: string, effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const told: MaterialArrival[] = []
      followed.by = (arrival) =>
        Effect.sync(() => {
          if (arrival.tenantId === tenantId) told.push(arrival)
        })
      yield* effect.pipe(Effect.ensuring(Effect.sync(() => (followed.by = () => Effect.void))))
      return told
    })

  it('that it was filed, added to, passed on with a word, and contested', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('ad-arrivals')
          const { assessment, file, second } = yield* world(f)
          const s1 = f.principal(f.s1)
          const reviewer = f.principal(f.reviewer)
          return yield* listening(
            f.t,
            Effect.gen(function* () {
              const { entryId, instanceId } = yield* file()
              const asked = yield* requestSupplementAtCurrentStage(
                assessment,
                f.t,
                instanceId,
                {
                  instructions: '请补充说明',
                  requirements: [{ label: '说明', kind: 'text', required: true }],
                },
                reviewer,
              )
              const { key } = asked.supplements[0]!.requirements[0]!
              yield* assessment.answerSupplement(
                f.t,
                asked.supplements[0]!.id,
                { payload: { [key]: '是我本人' } },
                s1,
              )
              yield* decideReviewAtCurrentStage(
                assessment,
                f.t,
                instanceId,
                { decision: 'escalate', comment: '看不清日期' },
                reviewer,
              )
              yield* decideReviewAtCurrentStage(
                assessment,
                f.t,
                instanceId,
                { decision: 'reject', comment: '日期不符' },
                second,
              )
              yield* assessment.appealEntry(f.t, entryId, { reason: '日期在背面' }, s1)
            }),
          )
        }),
      ),
    )
    // the word that ended the round sends it to nobody
    expect(told.map(({ because }) => because)).toEqual(['filed', 'added', 'remarked', 'contested'])
    expect(new Set(told.slice(0, 3).map(({ instanceId }) => instanceId)).size).toBe(1)
    expect(told[3]!.instanceId).not.toBe(told[0]!.instanceId)
  })

  it('in the act itself: what cannot be written down beside it is not filed', async () => {
    const { exit, status } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('ad-together')
          const { assessment, item, p1 } = yield* world(f)
          const as = f.principal(f.s1)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: p1, payload: {} },
            as,
          )
          followed.by = () => Effect.fail(new QueryFailed(new Error('no room')))
          const exit = yield* Effect.exit(
            assessment.setEntryStatus(f.t, entry.id, 'in_review', as),
          ).pipe(Effect.ensuring(Effect.sync(() => (followed.by = () => Effect.void))))
          return { exit, status: (yield* assessment.getEntry(f.t, entry.id, as)).status }
        }),
      ),
    )
    expect(Exit.isFailure(exit)).toBe(true)
    expect(status).toBe('draft')
  })

  it('what was asked, by whom it was filed, with what, and what was said of it before', async () => {
    const { first, again, contested, attachment } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('ad-claim')
          const { assessment, file } = yield* world(f)
          const claims = yield* AssessmentClaims
          const s1 = f.principal(f.s1)
          const reviewer = f.principal(f.reviewer)
          yield* runSql(sql`update users set business_no = 'H02317' where id = ${f.s1}`)
          const { entryId, instanceId } = yield* file()
          const attachment = yield* staged(f.t, f.s1)
          const asked = yield* requestSupplementAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              instructions: '请补充',
              requirements: [
                { label: '说明', kind: 'text', required: true },
                { label: '照片', kind: 'file', required: true },
              ],
            },
            reviewer,
          )
          const [words, photo] = asked.supplements[0]!.requirements
          yield* assessment.answerSupplement(
            f.t,
            asked.supplements[0]!.id,
            { payload: { [words!.key]: '在背面', [photo!.key]: [attachment] } },
            s1,
          )
          const first = (yield* claims.atHand(f.t, instanceId))!
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            { decision: 'reject', comment: '日期不符' },
            reviewer,
          )
          // here again after the refusal, and moved in the meantime
          yield* runSql(sql`update users set primary_org_node_id = ${f.root} where id = ${f.s1}`)
          const sent = yield* assessment.setEntryStatus(f.t, entryId, 'in_review', s1)
          const again = (yield* claims.atHand(f.t, sent.currentReviewInstanceId!))!
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            sent.currentReviewInstanceId!,
            { decision: 'reject', comment: '仍然不符' },
            reviewer,
          )
          const appeal = yield* assessment.appealEntry(f.t, entryId, { reason: '背面有日期' }, s1)
          const contested = (yield* claims.atHand(f.t, appeal.id))!
          expect(yield* claims.atHand(crypto.randomUUID(), instanceId)).toBeNull()
          return { first, again, contested, attachment }
        }),
      ),
    )
    expect(first).toMatchObject({
      batchName: 'Round',
      open: true,
      contested: false,
      range: { start: '2026-03-01', end: '2026-09-01' },
      question: {
        title: '退役复学',
        groups: ['文体'],
        guidance: '附上能证明的材料。',
        rule: '参加一次计三分。',
      },
      subject: {
        name: 'Zhang San',
        businessNo: 'H02317',
        kind: 'Student',
        units: [
          { name: 'Root', kind: 'College' },
          { name: 'College A', kind: 'College' },
          { name: 'Class A1', kind: 'Class' },
        ],
        movedTo: null,
      },
      files: [{ attachmentId: attachment, field: null, answers: 1 }],
    })
    expect(first.said).toMatchObject([
      {
        kind: 'asked',
        words: '请补充',
        pieces: [
          { label: '说明', answer: '在背面' },
          { label: '照片', answer: null },
        ],
      },
    ])
    // a new round answers why the last one refused it, and nothing older
    expect(again.said).toMatchObject([{ kind: 'refused', words: '日期不符' }])
    expect(again.subject.movedTo).toEqual([{ name: 'Root', kind: 'College' }])
    expect(contested.contested).toBe(true)
    expect(contested.said).toMatchObject([
      { kind: 'refused', words: '仍然不符' },
      { kind: 'contested', words: '背面有日期' },
    ])
  })

  it('and says it only to whoever may judge the claim, or runs the round', async () => {
    const said: Advice = {
      source: 'test',
      name: 'Test',
      caution: null,
      state: 'ready',
      progress: null,
      mark: '1',
      note: null,
      fields: [{ field: 'subject', says: 'same', found: null, note: null, at: [] }],
      conditions: [],
      answers: [],
      notices: [],
      repeats: [],
      compared: null,
      values: [],
      unread: [],
    }
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('ad-readers')
          const { assessment, file } = yield* world(f)
          const { instanceId } = yield* file()
          advised.of = (tenantId) => Effect.succeed(tenantId === f.t ? said : null)
          const read = (userId: string) =>
            Effect.exit(assessment.reviewAdvice(f.t, instanceId, 'zh-CN', f.principal(userId)))
          const answers = {
            reviewer: yield* read(f.reviewer),
            admin: yield* read(f.admin),
            subject: yield* read(f.s1),
            stranger: yield* read(f.s3),
          }
          yield* assessment.wantAdvice(f.t, instanceId, f.principal(f.reviewer))
          const refused = yield* Effect.exit(
            assessment.wantAdvice(f.t, instanceId, f.principal(f.s1)),
          )
          return { answers, refused, wanted: advised.wanted.filter((id) => id === instanceId) }
        }).pipe(Effect.ensuring(Effect.sync(() => (advised.of = () => Effect.succeed(null))))),
      ),
    )
    const { answers } = result
    expect(Exit.isSuccess(answers.reviewer) && answers.reviewer.value).toEqual([said])
    expect(Exit.isSuccess(answers.admin) && answers.admin.value).toEqual([said])
    // and to them it is not even a round there is
    const refused: readonly Exit.Exit<unknown, unknown>[] = [
      answers.subject,
      answers.stranger,
      result.refused,
    ]
    for (const nobody of refused) {
      expect(errorOf<{ _tag: string }>(nobody)?._tag).toBe('ASSESSMENT_REVIEW_NOT_FOUND')
    }
    expect(result.wanted).toHaveLength(1)
  })
})
