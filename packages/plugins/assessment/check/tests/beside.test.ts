import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Tasks } from '@qualy/plugin-tasks/server'
import { nearestFirst } from '../src/server/beside/nearest.ts'
import { numbersIn, numbersShared } from '../src/server/beside/numbers.ts'
import { NEAREST } from '../src/server/beside/repeats.ts'
import { tellingLines, type Told } from '../src/server/beside/told.ts'
import { REFRESH } from '../src/server/refreshing.ts'
import {
  failing,
  LOCALE,
  model,
  ok,
  photo,
  run,
  type Script,
  wordsOf,
  world,
  type World,
} from './support/world.ts'

// A claim held beside what else its person handed in: which of it comes near,
// what stands in both, and which rounds have to do with one another at all.

const told = (title: string, filed: Readonly<Record<string, string>>, lines: string[] = []) =>
  ({
    title,
    filed: Object.entries(filed).map(([name, value]) => ({ name, value })),
    note: null,
    lines,
  }) satisfies Told

describe('the numbers two documents have in common', () => {
  it('are read however they are written, and are no days and no counts', () => {
    expect([...numbersIn(['证书编号：LJ-2025-0371', '编号 lj20250371', '第 0371 号'])]).toEqual([
      'LJ20250371',
    ])
    expect([...numbersIn(['2025-03-08', '2025.3.8', '20250308', '2025/03/08-2025/03/10'])]).toEqual(
      [],
    )
    expect([...numbersIn(['共 12 学时', '400毫升', 'IELTS 7.0'])]).toEqual([])
  })

  it('are none that everything of theirs has on it', () => {
    const claim = told('a', { number: 'LJ20250371' }, ['电话 13800001234', 'H0231755'])
    const others = [
      told('b', {}, ['LJ-2025-0371', '13800001234', 'H0231755']),
      told('c', {}, ['13800001234']),
      told('d', {}, ['13800001234']),
    ]
    // the person's own number, and the one that stands on all of them
    expect(numbersShared(claim, others, ['H0231755'])).toEqual([['LJ20250371'], [], []])
  })
})

describe('which of the others come near', () => {
  const claim = told('技能竞赛获奖', { 竞赛名称: '第九届全市叉车技能比武' })
  const others = [
    told('参加培训', { 培训名称: '消防安全培训' }),
    told('个人荣誉', { 荣誉名称: '叉车比武市二等奖' }),
    told('Languages', { name: 'Goethe-Zertifikat B2' }),
  ]

  it('goes by the letters, and by what they mean where that is known', () => {
    expect(nearestFirst(claim, others, null)[0]).toBe(1)
    // the same thing in another language has no letter in common
    const german = told('语言能力', { 证书名称: '歌德学院德语证书' })
    const vectors = [
      [1, 0],
      [0, 1],
      [0.1, 1],
      [0.9, 0.1],
    ]
    expect(nearestFirst(german, others, vectors)[0]).toBe(2)
  })

  it('takes the lines that tell something out of a long list', () => {
    const lines = Array.from({ length: 200 }, (_, n) => `甲${n} | 二车间 | 合格`)
    lines[150] = '罗禾 | 装配二班 | 一等奖'
    const taken = tellingLines(lines, { name: '罗禾', number: null })
    expect(taken.length).toBeLessThan(30)
    expect(taken).toContain(lines[150])
    expect(taken[0]).toBe(lines[0])
  })
})

const PAGE = { what: '', clear: 'all', lines: ['100,100,900,140 罗禾 叉车操作培训'], marks: [] }
const script = (over: Script = {}): Script => ({
  read: () => PAGE,
  values: () => ({
    person: { written: '罗禾', lines: ['1-1'], relation: 'same' },
    fields: [],
  }),
  conditions: () => ({ points: [], notices: [] }),
  repeats: () => ({ others: [{ id: 'K1', why: '同一次培训，日期相同', relation: 'same' }] }),
  ...over,
})

describe.runIf(postgresAvailable)('a claim beside the others of its person', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('check-beside')
  })
  afterAll(() => db?.dispose())

  const inWorld = async <A, E>(
    slug: string,
    provider: ReturnType<typeof model>,
    effect: (w: World) => Effect.Effect<A, E, any>,
    repeats = true,
  ) => ok(await run(db.url, provider, Effect.flatMap(world(slug, { repeats }), effect)))

  it('says which of them it is again, and what that one is', async () => {
    const provider = model(script())
    await inWorld('cb-again', provider, (w) =>
      Effect.gen(function* () {
        yield* w.agree(w.users.luo)
        const first = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        yield* w.look(first.instanceId)
        // the first of them has nothing beside it, and nobody is asked
        expect(yield* w.advice(first.instanceId)).toMatchObject({ repeats: [], compared: 0 })
        expect(provider.asked()).not.toContain('repeats')

        const second = yield* w.file(
          w.users.luo,
          [yield* w.upload(w.users.luo, photo(800, 600, 200))],
          { name: '叉车培训', hours: '9' },
        )
        yield* w.look(second.instanceId)
        const said = (yield* w.advice(second.instanceId))!
        // and of how many it was held against
        expect(said.compared).toBe(1)
        expect(said.repeats).toMatchObject([
          {
            says: 'same',
            note: '同一次培训，日期相同',
            claim: { entryId: first.entryId, itemTitle: '参加培训', batch: null, state: 'review' },
          },
        ])
        const asked = wordsOf(provider.questions('repeats')[0]!)
        // both as they were filed, and what the material of both says
        expect(asked).toContain('培训名称：叉车培训')
        expect(asked).toContain('培训名称：叉车操作培训')
        expect(asked.match(/- 罗禾 叉车操作培训/g)).toHaveLength(2)

        // whoever opens the first by now is told as well, and only that is asked anew
        const before = provider.asked().length
        yield* w.assessment.wantAdvice(w.t, first.instanceId, w.principal(w.users.reviewer))
        yield* w.look(first.instanceId)
        expect(provider.asked().slice(before)).toEqual(['repeats'])
        expect((yield* w.advice(first.instanceId))!.repeats).toHaveLength(1)

        // one that is taken back is nobody's to be shown any more
        yield* w.assessment.setEntryStatus(w.t, second.entryId, 'draft', w.principal(w.users.luo))
        expect((yield* w.advice(first.instanceId))!.repeats).toEqual([])
      }),
    )
  })

  it('looks into no round it was not told of, and into those it was', async () => {
    const provider = model(script())
    await inWorld(
      'cb-rounds',
      provider,
      (w) =>
        Effect.gen(function* () {
          yield* w.agree(w.users.luo)
          const last = yield* w.roundOf('上一年度')
          yield* last.begin
          const before = yield* w.file(
            w.users.luo,
            [yield* w.upload(w.users.luo, photo())],
            {},
            last,
          )
          const now = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo(640, 480))])
          const decide = (repeats: { readonly batchIds: readonly string[] } | null) =>
            w.decisions.decide(w.admin, w.batchId, { enabled: true, repeats }, LOCALE)
          const found = Effect.gen(function* () {
            yield* w.look(now.instanceId)
            return (yield* w.advice(now.instanceId))!.repeats.map(({ claim }) => claim.entryId)
          })

          // nothing of this unless whoever runs the round wants it
          expect(yield* found).toEqual([])
          expect((yield* w.advice(now.instanceId))!.compared).toBeNull()
          expect((yield* decide({ batchIds: [] })).repeats).toEqual({ rounds: [], open: true })
          expect(yield* found).toEqual([])
          expect(provider.asked()).not.toContain('repeats')

          // which rounds there are to choose from, and how many people they share
          expect(
            yield* w.decisions.rounds(w.admin, w.batchId, { search: '', page: 1, limit: 30 }),
          ).toEqual({ items: [{ id: last.batchId, name: '上一年度', people: 4 }], total: 1 })
          expect(
            yield* w.decisions.rounds(w.admin, w.batchId, { search: '没有', page: 1, limit: 30 }),
          ).toEqual({ items: [], total: 0 })

          const chosen = yield* decide({ batchIds: [last.batchId, w.batchId] })
          expect(chosen.repeats).toEqual({
            rounds: [{ id: last.batchId, name: '上一年度' }],
            open: true,
          })
          // the claims still waiting are taken up again for it
          const tasks = yield* Tasks
          expect((yield* tasks.standing(REFRESH, [w.batchId])).get(w.batchId)).toBe('waiting')
          expect(yield* found).toEqual([before.entryId])
          expect(wordsOf(provider.questions('repeats')[0]!)).toContain('批次：上一年度')

          // and said to have nothing to do with it, it is gone at once
          yield* decide(null)
          expect(yield* w.advice(now.instanceId)).toMatchObject({ repeats: [], compared: null })

          const { rows } = yield* runSql<{ repeats: unknown }>(sql`
            select details->'repeats' as repeats from audit_events
            where tenant_id = ${w.t} and action_code = 'assessment.check.policy'
            order by occurred_at, id`)
          expect(rows.map(({ repeats }) => repeats)).toEqual([null, [], ['上一年度'], null])
        }),
      false,
    )
  })

  it('leaves the others alone for whoever agreed before there was any of that', async () => {
    const provider = model(script())
    await inWorld('cb-kept', provider, (w) =>
      Effect.gen(function* () {
        yield* w.agree(w.users.luo)
        // what they were shown then said nothing of what they had handed in before
        yield* runSql(sql`
          update agreement_answers
          set conditions = array_remove(conditions, 'data:check.history:personal')
          where tenant_id = ${w.t}`)
        expect(yield* w.asks(w.users.luo)).toMatchObject({ holds: true, due: true })
        const first = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        const now = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo(640, 480))])
        const found = Effect.gen(function* () {
          yield* w.look(now.instanceId)
          const said = (yield* w.advice(now.instanceId))!
          expect(said.state).toBe('ready')
          return said.repeats.map(({ claim }) => claim.entryId)
        })
        const people = Effect.map(
          w.decisions.policy(w.admin, w.batchId, LOCALE),
          ({ agreed, declined }) => [agreed, declined],
        )
        expect(yield* found).toEqual([])

        // no to what is new leaves it so, and is no to nothing else
        expect(yield* w.keep(w.users.luo)).toMatchObject({ answer: 'kept', holds: true })
        expect(yield* found).toEqual([])
        expect(yield* people).toEqual([1, 0])
        expect(provider.asked()).not.toContain('repeats')
        // not even where they stand to one another was asked of anybody
        expect(provider.placed()).toBe(0)

        yield* w.agree(w.users.luo)
        expect(yield* found).toEqual([first.entryId])
        expect(yield* people).toEqual([1, 0])
      }),
    )
  })

  it('reads the material of one that was never read, once it comes near', async () => {
    const provider = model(script())
    await inWorld('cb-unread', provider, (w) =>
      Effect.gen(function* () {
        // filed before they agreed to anything: nobody has looked at it
        const quiet = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        yield* w.agree(w.users.luo)
        const now = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo(640, 480))])
        yield* w.look(now.instanceId)
        expect(provider.questions('read')).toHaveLength(2)
        expect((yield* w.advice(now.instanceId))!.repeats).toMatchObject([
          { claim: { entryId: quiet.entryId } },
        ])
      }),
    )
  })

  it('goes on without a model by what stands in both, and says no more of it', async () => {
    const long = { content: '{"others":[', incomplete: 'length' as const }
    const provider = model(
      script({ repeats: () => failing({ ...long, usage: { prompt: 1, completion: 1 } }) }),
    )
    await inWorld('cb-facts', provider, (w) =>
      Effect.gen(function* () {
        yield* w.agree(w.users.luo)
        const same = yield* w.upload(w.users.luo, photo())
        const copy = yield* w.upload(w.users.luo, photo())
        const first = yield* w.file(w.users.luo, [same])
        yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo(640, 480))])
        const now = yield* w.file(w.users.luo, [copy])
        yield* w.look(now.instanceId)
        expect(yield* w.advice(now.instanceId)).toMatchObject({
          state: 'ready',
          repeats: [
            { says: 'unclear', note: null, claim: { entryId: first.entryId, sameFile: true } },
          ],
        })
      }),
    )
  })

  it('takes the nearest of many, and asks where they stand for that', async () => {
    const provider = model(script({ repeats: () => ({ others: [] }) }))
    await inWorld('cb-many', provider, (w) =>
      Effect.gen(function* () {
        for (let n = 0; n < NEAREST + 3; n += 1) {
          yield* w.file(w.users.luo, [], { name: `例会记录第${n}次` })
        }
        yield* w.file(w.users.luo, [], { name: '叉车操作培训（复训）' })
        yield* w.agree(w.users.luo)
        const now = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        yield* w.look(now.instanceId)
        const asked = wordsOf(provider.questions('repeats')[0]!)
        expect(asked.match(/### K\d+/g)).toHaveLength(NEAREST)
        expect(asked).toContain('叉车操作培训（复训）')
        // the letters do it alone where no model places them
        expect(provider.placed()).toBeGreaterThan(0)
        expect((yield* w.advice(now.instanceId))!.state).toBe('ready')
      }),
    )
  })

  it('has something to say of a claim without files where it is one again', async () => {
    const provider = model(script())
    await inWorld('cb-bare', provider, (w) =>
      Effect.gen(function* () {
        yield* w.agree(w.users.luo)
        const first = yield* w.file(w.users.luo, [])
        yield* w.look(first.instanceId)
        expect(yield* w.advice(first.instanceId)).toBeNull()
        const again = yield* w.file(w.users.luo, [])
        yield* w.look(again.instanceId)
        expect(yield* w.advice(again.instanceId)).toMatchObject({
          state: 'ready',
          fields: [],
          repeats: [{ claim: { entryId: first.entryId } }],
        })
      }),
    )
  })
})
