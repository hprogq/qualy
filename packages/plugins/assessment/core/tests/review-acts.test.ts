import { sql } from 'kysely'
import { Effect } from 'effect'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PRESET_REASONS } from '../src/review/reasons.ts'
import { Assessment } from '../src/server/index.ts'
import { rewritableHistory } from './support/history.ts'
import { REVIEW_OPEN, submitted } from './support/review-rounds.ts'
import {
  decideReviewAtCurrentStage,
  errorOf,
  ok,
  requestSupplementAtCurrentStage,
  run,
  runningBatch,
  seed,
} from './support/round.ts'

// What a reviewer did with the claims of a round, for them to look back on:
// every act of theirs, the latest first, with what became of it.

const DOUBTS = PRESET_REASONS.escalate
const escalation = (f: { root: string; classType: string; reviewRole: string }) => [
  {
    id: 'second',
    selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
    quorum: { type: 'any' },
  },
]

describe.runIf(postgresAvailable)('the record of a reviewer’s acts', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-review-acts')
    await rewritableHistory(db)
  })
  afterAll(async () => {
    await db?.dispose()
  })

  /** one claim passed, one refused, one asked about and one handed on, in this order */
  const worked = (slug: string) =>
    Effect.gen(function* () {
      const f = yield* seed(slug)
      const assessment = yield* Assessment
      const reviewer = f.principal(f.reviewer)
      const g = yield* runningBatch(f, { profile: REVIEW_OPEN, escalation: escalation(f) })
      yield* runSql(sql`update assessment_items set max_entries = null where id = ${g.item.id}`)
      const claim = (mine: boolean) => submitted(f, g, mine ? g.p1 : g.p2, mine ? f.s1 : f.s2)
      const [passed, refused, asked, raised] = [
        yield* claim(true),
        yield* claim(false),
        yield* claim(true),
        yield* claim(false),
      ]
      const decide = (
        instanceId: string,
        input: Parameters<typeof decideReviewAtCurrentStage>[3],
      ) => decideReviewAtCurrentStage(assessment, f.t, instanceId, input, reviewer)
      yield* decide(passed.instanceId, { decision: 'approve', comment: 'in order' })
      yield* decide(refused.instanceId, { decision: 'reject', comment: 'too blurry' })
      yield* requestSupplementAtCurrentStage(
        assessment,
        f.t,
        asked.instanceId,
        {
          instructions: 'the other side, please',
          requirements: [{ label: 'photo', kind: 'file', required: true }],
        },
        reviewer,
      )
      yield* decide(raised.instanceId, {
        decision: 'escalate',
        comment: 'not sure it counts',
        reasonId: DOUBTS[0]!.id,
      })
      const acts = (request: object = {}, who = f.reviewer) =>
        assessment.listReviewActs(f.t, g.batch.id, request, f.principal(who))
      return { f, g, assessment, reviewer, acts, passed: passed, asked: asked, raised: raised }
    })

  it('tells each act once, the latest first, with its words and what became of it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, acts, raised } = yield* worked('acts-list')
          return {
            page: yield* acts(),
            itemId: g.item.id,
            raised: raised.instanceId,
            // whoever judged nothing has nothing to look back on
            others: yield* acts({}, f.admin),
          }
        }),
      ),
    )
    const { items, itemIds, nextCursor, days } = result.page
    expect(items.map(({ act }) => act)).toEqual(['raise', 'ask', 'refuse', 'pass'])
    expect(items[0]).toMatchObject({
      reason: DOUBTS[0]!.label,
      comment: 'not sure it counts',
      outcome: null,
      route: 'escalation',
      // whoever hands a claim on is not the one to settle it (§32.66)
      opens: false,
      worth: null,
      ask: null,
    })
    expect(items[1]).toMatchObject({
      comment: 'the other side, please',
      ask: { state: 'open', dueAt: expect.any(Number) as number },
      opens: true,
    })
    expect(items[2]).toMatchObject({ comment: 'too blurry', outcome: 'rejected', opens: false })
    expect(items[3]).toMatchObject({
      comment: 'in order',
      outcome: 'approved',
      worth: '3.00',
      opens: false,
    })
    expect(itemIds).toEqual([result.itemId])
    expect(nextCursor).toBeNull()
    expect(days).toEqual([
      { day: expect.any(String) as string, counts: { raise: 1, ask: 1, refuse: 1, pass: 1 } },
    ])
    expect(result.others).toMatchObject({ items: [], days: [], itemIds: [] })
  })

  it('tells the points only to whoever settled them, for as long as that stands', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('acts-points')
          const assessment = yield* Assessment
          const step = (id: string) => ({
            id,
            selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
            quorum: { type: 'any' },
          })
          const g = yield* runningBatch(f, {
            profile: REVIEW_OPEN,
            stages: [step('first'), step('last')],
          })
          const claim = yield* submitted(f, g, g.p1, f.s1)
          const reviewer = f.principal(f.reviewer)
          const acts = () =>
            Effect.map(assessment.listReviewActs(f.t, g.batch.id, {}, reviewer), ({ items }) =>
              items.map(({ act, outcome, settled, worth }) => ({ act, outcome, settled, worth })),
            )
          const pass = () =>
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              claim.instanceId,
              { decision: 'approve' },
              reviewer,
            )
          yield* pass()
          const between = yield* acts()
          yield* pass()
          const ended = yield* acts()
          // determined anew since, by somebody else: what it came to is theirs to tell
          yield* runSql(sql`
            with anew as (
              insert into entry_recognitions
                (tenant_id, batch_id, entry_id, entry_revision_id, item_id, item_revision_id,
                 values, source, supersedes_id, created_by)
              select tenant_id, batch_id, entry_id, entry_revision_id, item_id, item_revision_id,
                     values, 'redetermination', id, ${f.admin}
                from entry_recognitions where entry_id = ${claim.entryId}
              returning id, entry_id)
            update entries set current_recognition_id = anew.id
              from anew where entries.id = anew.entry_id`)
          return { between, ended, since: yield* acts() }
        }),
      ),
    )
    const before = { act: 'pass', settled: false, worth: null }
    expect(result.between).toEqual([{ ...before, outcome: null }])
    expect(result.ended).toEqual([
      { act: 'pass', outcome: 'approved', settled: true, worth: '3.00' },
      { ...before, outcome: 'approved' },
    ])
    expect(result.since.map(({ worth }) => worth)).toEqual([null, null])
  })

  it('says what became of an ask', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, assessment, reviewer, acts, asked } = yield* worked('acts-ask')
          const stateNow = () =>
            Effect.map(acts({ act: 'ask' }), ({ items }) => items.map(({ ask }) => ask!.state))
          const request = (yield* assessment.getEntry(f.t, asked.entryId, f.principal(f.s1)))
            .supplement!
          const open = yield* stateNow()
          yield* assessment.cancelSupplement(f.t, request.requestId, reviewer)
          const cancelled = yield* stateNow()
          // every state the table may hold is one the list can tell
          const others: string[][] = []
          for (const state of ['answered', 'superseded', 'overdue']) {
            yield* runSql(sql`
              update review_supplement_requests
                 set status = ${state},
                     answered_at = ${state === 'answered' ? sql`now()` : sql`null`},
                     cancelled_at = ${state === 'superseded' ? sql`now()` : sql`null`},
                     cancelled_by = null
               where id = ${request.requestId}`)
            others.push([...(yield* stateNow())])
          }
          return { open, cancelled, others }
        }),
      ),
    )
    expect(result).toEqual({
      open: ['open'],
      cancelled: ['cancelled'],
      others: [['answered'], ['superseded'], ['overdue']],
    })
  })

  it('is narrowed by act, question, time and words, and read on from where a page ended', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, acts, passed } = yield* worked('acts-narrowed')
          // the first of them the day before the others
          yield* runSql(sql`
            update review_events set created_at = created_at - interval '1 day'
             where review_instance_id = ${passed.instanceId} and kind = 'approved'`)
          const kinds = (request: object) =>
            Effect.map(acts(request), ({ items }) => items.map(({ act }) => act))
          const first = yield* acts({ limit: '3' })
          const second = yield* acts({ limit: '3', cursor: first.nextCursor! })
          return {
            first,
            second,
            refused: yield* kinds({ act: 'refuse' }),
            here: yield* kinds({ itemId: g.item.id }),
            elsewhere: yield* kinds({ itemId: g.batch.id }),
            lately: yield* kinds({ since: Date.now() - 3_600_000 }),
            found: yield* kinds({ search: 'Zhang San' }),
            nobody: yield* kinds({ search: 'nobody of this name' }),
            // a place in one list is no place in another
            foreign: errorOf<{ _tag: string }>(
              yield* Effect.exit(acts({ act: 'pass', cursor: first.nextCursor! })),
            )?._tag,
            broken: errorOf<{ _tag: string }>(yield* Effect.exit(acts({ cursor: 'x' })))?._tag,
            stranger: errorOf<{ _tag: string }>(yield* Effect.exit(acts({}, f.reviewer)))?._tag,
          }
        }),
      ),
    )
    expect(result.first.items.map(({ act }) => act)).toEqual(['raise', 'ask', 'refuse'])
    expect(result.second.items.map(({ act }) => act)).toEqual(['pass'])
    // the questions are told once, with the first page
    expect(result.second.itemIds).toBeNull()
    expect(result.first.days).toHaveLength(1)
    expect(result.second.days).toEqual([{ day: expect.any(String) as string, counts: { pass: 1 } }])
    expect(result.refused).toEqual(['refuse'])
    expect(result.here).toHaveLength(4)
    expect(result.elsewhere).toEqual([])
    expect(result.lately).toEqual(['raise', 'ask', 'refuse'])
    expect(result.found).toEqual(['ask', 'pass'])
    expect(result.nobody).toEqual([])
    expect([result.foreign, result.broken, result.stranger]).toEqual([
      'BAD_REQUEST',
      'BAD_REQUEST',
      undefined,
    ])
  })
})
