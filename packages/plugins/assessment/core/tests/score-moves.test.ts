import { sql } from 'kysely'
import { Effect, Exit } from 'effect'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fixedScoring } from '../src/scoring/configuration.ts'
import { Assessment } from '../src/server/index.ts'
import type { ScoreMove } from '../src/standing/score-moves.ts'
import { probeScoring } from './support/catalogs.ts'
import {
  carrying,
  decideReviewAtCurrentStage,
  determined,
  errorOf,
  GATED,
  ok,
  refusalOf,
  run,
  runningBatch,
  seed,
  type Seeded,
  type StoredQuestion,
} from './support/round.ts'

// How somebody's total came about is told from the round's own notes, after
// the fact. What holds it to the truth is what they were shown at the time:
// their account is read after every step, and the line of totals has to be
// that line.

const OPEN = [...GATED, 'assessment.entry.appeal', 'assessment.review.process']

const classStep = (f: Seeded, id: string) => ({
  id,
  selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
  quorum: { type: 'any' },
})

const route = (f: Seeded, id = 's1') => ({
  normal: { stages: [classStep(f, id)] },
  escalation: { stages: [classStep(f, 'a1')] },
})

const passed = (
  f: Seeded,
  item: StoredQuestion & { readonly id: string },
  participantId: string,
  values: Record<string, unknown> = {},
) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const own = f.principal(f.s1)
    const entry = yield* assessment.createEntry(
      f.t,
      { itemId: item.id, participantId, payload: {} },
      own,
    )
    const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', own)
    yield* decideReviewAtCurrentStage(
      assessment,
      f.t,
      sent.currentReviewInstanceId!,
      { decision: 'approve', recognition: { values: determined(item, values) } },
      f.principal(f.reviewer),
    )
    return entry
  })

const drawn = (moves: readonly ScoreMove[]) =>
  moves.map((move) => `${move.kind} ${move.by}${move.held === null ? '' : ` ${move.held}`}`)

describe.runIf(postgresAvailable)('how a total came about', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-score-moves')
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('is the line of totals somebody was shown, with what moved each', async () => {
    const { shown, told, first, pages } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('sm-line')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const own = f.principal(f.s1)
          const g = yield* runningBatch(f, { profile: OPEN, scoring: probeScoring() })

          const shown: string[] = []
          const look = Effect.gen(function* () {
            const { total } = yield* assessment.getMyResult(f.t, g.batch.id, own)
            if (shown.at(-1) !== total) shown.push(total)
          })
          yield* look

          const ask = (title: string, itemType: string, amount: string, channels: string[]) =>
            Effect.gen(function* () {
              const { groups } = yield* assessment.listScoreGroups(f.t, g.batch.id, admin)
              const item = yield* assessment.createItem(
                f.t,
                g.batch.id,
                {
                  itemType,
                  title,
                  scoreGroupId: groups[0]!.id,
                  maxEntries: null,
                  config: {
                    entryChannels: channels as never,
                    formConfig: itemType === 'constant' ? {} : { files: {} },
                    scoringConfig: fixedScoring(amount),
                    reviewPolicy: itemType === 'constant' ? { mode: 'none' } : route(f),
                  },
                },
                admin,
              )
              yield* assessment.setItemStatus(f.t, item.id, { status: 'active' }, admin)
              yield* look
              return item
            })

          yield* ask('基础分', 'constant', '2.00', [])
          const first = yield* passed(f, g.item, g.p1, { level: 'national', ordinal: 3 })
          yield* look
          const penalty = yield* ask('扣分', 'evidence', '-1.50', ['administrative'])
          const recorded = yield* assessment.createEntry(
            f.t,
            { itemId: penalty.id, participantId: g.p1, payload: {}, note: '缺勤' },
            f.principal(f.recorder),
          )
          yield* look

          const limit = (cap: string) =>
            Effect.gen(function* () {
              const { groups, version } = yield* assessment.listScoreGroups(f.t, g.batch.id, admin)
              yield* assessment.replaceScoreGroups(
                f.t,
                g.batch.id,
                {
                  groups: [{ ...groups[0]!, cap }],
                  expectedVersion: version,
                  reason: 'another ceiling',
                },
                admin,
              )
              yield* look
            })
          yield* limit('3.00')

          // past the ceiling it is approved all the same, and adds nothing
          const extra = yield* ask('志愿服务', 'evidence', '1.00', ['participant'])
          yield* passed(f, extra, g.p1)
          yield* look
          yield* limit('20.00')

          const save = (impactToken?: string) =>
            assessment.updateItem(
              f.t,
              g.item.id,
              {
                config: {
                  entryChannels: ['participant'],
                  formConfig: { files: {} },
                  scoringConfig: carrying(g.item, probeScoring({ bonus: 1 })),
                  reviewPolicy: route(f, 'class'),
                },
                reason: 'worth more',
                ...(impactToken === undefined ? {} : { effects: { impactToken } }),
              },
              admin,
            )
          const asked = yield* Effect.exit(save())
          if (Exit.isFailure(asked))
            yield* save(errorOf<{ impactToken?: string }>(asked)?.impactToken)
          yield* look

          yield* assessment.setItemStatus(
            f.t,
            g.item.id,
            { status: 'voided', reason: 'withdrawn' },
            admin,
          )
          yield* look
          yield* assessment.setItemStatus(f.t, g.item.id, { status: 'active' }, admin)
          yield* look
          yield* assessment.interveneOnEntry(
            f.t,
            recorded.id,
            { kind: 'void', reason: '录错了' },
            f.principal(f.recorder),
          )
          yield* look
          yield* assessment.setEntryStatus(f.t, first.id, 'voided', own)
          yield* look

          const pages: ScoreMove[][] = []
          let cursor: string | undefined
          do {
            const page = yield* assessment.listMyScoreMoves(
              f.t,
              g.batch.id,
              { cursor, limit: '5' },
              own,
            )
            pages.push([...page.items])
            cursor = page.nextCursor ?? undefined
          } while (cursor !== undefined)
          return {
            shown,
            first,
            pages,
            told: yield* assessment.listMyScoreMoves(f.t, g.batch.id, {}, own),
          }
        }),
      ),
    )
    // what they were shown, step by step, and nothing they were not
    expect(told.points!.map((point) => point.total)).toEqual(shown)
    expect(told.items[0]!.total).toBe(shown.at(-1))
    const oldest = told.items.toReversed()
    // each says what it added; where a group was at its limit, that it was
    expect(drawn(oldest)).toEqual([
      'item-granted 2.00',
      'approved 8.00 limit',
      'recorded 0.00 limit',
      'group-limited -7.00',
      'approved 0.00 limit',
      'group-limited 8.50',
      'item-rescored 1.00',
      'item-stopped -11.00',
      'item-restored 11.00',
      'revoked 1.50',
      'given-up -11.00',
    ])
    // by the names of what it was about
    expect(oldest[0]).toMatchObject({ by: '2.00', named: [{ name: '基础分' }], claims: [] })
    expect(oldest[1]!.claims).toMatchObject([{ entryId: first.id, itemTitle: '退役复学' }])
    expect(oldest[3]).toMatchObject({ named: [{ name: '文体' }] })
    // and comes a page at a time without losing or repeating one
    expect(pages.map((page) => page.length)).toEqual([5, 5, 1])
    expect(drawn(pages.flat())).toEqual(drawn(told.items))
  })

  it('begins with what everybody was granted, and for a latecomer when they came', async () => {
    const { absent, early, late, unusable } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('sm-start')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f)
          // the round as it is while somebody is not in it
          yield* runSql(sql`delete from batch_participants where id = ${g.p2}`)
          const of = (user: string) =>
            assessment.listMyScoreMoves(f.t, g.batch.id, {}, f.principal(user))
          const absent = yield* Effect.exit(of(f.s2))
          const { groups } = yield* assessment.listScoreGroups(f.t, g.batch.id, admin)
          const base = yield* assessment.createItem(
            f.t,
            g.batch.id,
            {
              itemType: 'constant',
              title: '基础分',
              scoreGroupId: groups[0]!.id,
              maxEntries: null,
              config: {
                entryChannels: [],
                formConfig: {},
                scoringConfig: fixedScoring('2.00'),
                reviewPolicy: { mode: 'none' },
              },
            },
            admin,
          )
          yield* assessment.setItemStatus(f.t, base.id, { status: 'active' }, admin)
          yield* assessment.addParticipants(f.t, g.batch.id, { userIds: [f.s2] }, admin)
          return {
            absent,
            early: yield* of(f.s1),
            late: yield* of(f.s2),
            unusable: yield* Effect.exit(
              assessment.listMyScoreMoves(
                f.t,
                g.batch.id,
                { cursor: 'not-one-of-ours' },
                f.principal(f.s1),
              ),
            ),
          }
        }),
      ),
    )
    // told to whoever is on the roster, and to nobody else
    expect(refusalOf(absent)?._tag).toMatch(/NOT_FOUND|ACCESS_DENIED/)
    expect(early.points!.map((point) => point.total)).toEqual(['0.00', '2.00'])
    expect(drawn(early.items)).toEqual(['item-granted 2.00'])
    expect(late.points!.map((point) => point.total)).toEqual(['2.00'])
    expect(drawn(late.items)).toEqual(['joined 2.00'])
    expect(refusalOf(unusable)?._tag).toBe('BAD_REQUEST')
  })
})
