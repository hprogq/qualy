import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { addClauses, clearEdition } from '../src/charters/db.ts'
import { clauseCounts } from '../src/charters/library.ts'
import { countOf, settled } from '../src/charters/tree.ts'
import { words } from './support/files.ts'
import { model, ok, refusalOf, run, type Script, world } from './support/world.ts'

// Who sees which regulations, who may change one, and what is found of them.

const about = (name: string, ...said: readonly string[]) =>
  words([name, ...said.map((one, n) => `第${'一二三四五六'[n]!}条 ${one}`)].join('\n'))

type World = Effect.Success<ReturnType<typeof world>>

describe.runIf(postgresAvailable)('who a regulation is there for', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('basis-reach')
  })
  afterAll(() => db?.dispose())

  const inWorld = async <A, E>(
    slug: string,
    effect: (w: World) => Effect.Effect<A, E, any>,
    script?: Script,
  ) => ok(await run(db.url, Effect.flatMap(world(slug), effect), model(script)))

  it('comes down from the units above, goes across where it is offered, and is changed where it is kept', async () => {
    const result = await inWorld('br-units', (w) =>
      Effect.gen(function* () {
        yield* w.manages(w.users.reviewer, w.units.south)
        const south = w.principal(w.users.reviewer)
        const [luo, stranger] = [w.principal(w.users.luo), w.principal(w.users.stranger)]
        const [top] = [yield* w.bring(w.units.root, about('全公司办法', '全体适用。'), 'a.txt')]
        const north = yield* w.bring(w.units.north, about('北区办法', '北区适用。'), 'b.txt')
        yield* w.publish(top.charterId)
        yield* w.publish(north.charterId)
        const own = yield* w.bring(w.units.south, about('南区办法', '南区适用。'), 'c.txt', south)
        const titles = (as: Parameters<World['charters']['list']>[0], more = {}) =>
          Effect.map(w.charters.list(as, more), ({ items }) => items.map(({ title }) => title))
        const seen = [yield* titles(south)]
        const others = yield* refusalOf(w.charters.detail(south, north.charterId))
        const above = yield* w.charters.detail(south, top.charterId)
        const change = yield* refusalOf(w.begin(top.charterId, south))
        const there = yield* refusalOf(
          w.charters.prepareUpload(south, {
            orgNodeId: w.units.north,
            fileName: 'x.txt',
            declaredMime: 'text/plain',
            size: 10n,
          }),
        )
        const nobody = yield* refusalOf(w.charters.list(luo, {}))
        const outsider = yield* refusalOf(w.charters.detail(stranger, top.charterId))

        const { token } = yield* w.charters.sharing(w.admin, north.charterId)
        const early = yield* refusalOf(
          w.charters.share(south, north.charterId, { token, unitIds: [w.units.south] }),
        )
        yield* w.charters.share(w.admin, north.charterId, { token, unitIds: [w.units.south] })
        const late = yield* refusalOf(
          w.charters.share(w.admin, north.charterId, { token, unitIds: [] }),
        )
        seen.push(yield* titles(south), yield* titles(south, { offered: true }))
        const offered = yield* w.charters.detail(south, north.charterId)
        const draft = yield* w.charters.detail(south, own.charterId)
        const overview = yield* w.charters.overview(south)
        return {
          seen,
          others,
          above,
          change,
          there,
          nobody,
          outsider,
          early,
          late,
          offered,
          draft,
          overview,
          units: yield* w.charters.sharable(south),
        }
      }),
    )
    // the one that was published last first
    expect(result.seen).toEqual([['全公司办法'], ['北区办法', '全公司办法'], ['北区办法']])
    expect(result.others).toBe('ASSESSMENT_CHARTER_NOT_FOUND')
    expect(result.above).toMatchObject({ keeps: false, draft: null, unit: { name: '示例公司' } })
    expect([result.change, result.there, result.nobody]).toEqual([
      'ACCESS_DENIED',
      'ACCESS_DENIED',
      'ACCESS_DENIED',
    ])
    expect(result.outsider).toBe('ASSESSMENT_CHARTER_NOT_FOUND')
    // what somebody may not see is not there for them, whatever they want with it
    expect(result.early).toBe('ASSESSMENT_CHARTER_NOT_FOUND')
    expect(result.late).toBe('ASSESSMENT_CHARTER_SHARING_CHANGED')
    expect(result.offered).toMatchObject({ keeps: false, shares: 1 })
    expect(result.draft).toMatchObject({ keeps: true, draft: { state: 'proofreading' } })
    expect(result.overview).toMatchObject({ offered: 1, pending: { all: 1, due: 1 } })
    expect(result.units.map(({ name }) => name)).toEqual(['南区'])
  })

  it('finds a clause by its letters, and by what it means where a model may be asked', async () => {
    const result = await inWorld(
      'br-find',
      (w) =>
        Effect.gen(function* () {
          const one = yield* w.bring(
            w.units.root,
            about(
              '考勤办法',
              '职工生育子女的，享受带薪假期。',
              '叉车作业须持证上岗。',
              '迟到三次记一次旷工。',
            ),
            'a.txt',
          )
          const editionId = yield* w.publish(one.charterId)
          const hidden = yield* w.bring(
            w.units.north,
            about('未发布', '叉车作业另行规定。'),
            'b.txt',
          )
          const letters = yield* w.charters.find(w.admin, w.batchId, '叉车')
          const nothing = yield* w.charters.find(w.admin, w.batchId, '产假')
          yield* w.open
          const waits = yield* w.waiting('assessment.charter.place', editionId)
          yield* w.place(editionId)
          const meant = yield* w.charters.find(w.admin, w.batchId, '产假')
          yield* w.charters.withdraw(w.admin, one.charterId, true)
          const gone = yield* w.charters.find(w.admin, w.batchId, '叉车')
          return { letters, nothing, waits, meant, gone, hidden }
        }),
      {
        // what it says of birth is near, the rest is far
        place: (text) => (/产假|生育/u.test(text) ? [1, 0, 0] : [0, 1, 0]),
        order: (_, documents) =>
          documents
            .map((_one, n) => n)
            .toSorted(
              (a, b) =>
                (documents[b]!.includes('生育') ? 1 : 0) - (documents[a]!.includes('生育') ? 1 : 0),
            ),
      },
    )
    expect(result.letters.map(({ label, charter }) => [label, charter])).toEqual([
      ['第二条', '考勤办法'],
    ])
    expect(result.nothing).toEqual([])
    expect(result.waits).toBe(true)
    expect(result.meant[0]).toMatchObject({ label: '第一条' })
    expect(result.gone).toEqual([])
  })

  it('finds what has every word that is looked for, in what a charter is called or in what it says', async () => {
    const result = await inWorld('br-seek', (w) =>
      Effect.gen(function* () {
        const rooms = yield* w.bring(
          w.units.root,
          about(
            '宿舍管理办法',
            '寝室每周检查，按学期计算平均分。',
            '寝室长负责登记。',
            '平均分公开。',
          ),
          'a.txt',
        )
        const score = yield* w.bring(
          w.units.north,
          about('北区评分细则', '寝室学期平均分在 90 分以上的加 1 分。', '其他事项另行规定。'),
          'b.txt',
        )
        const hidden = yield* w.bring(w.units.north, about('草稿', '寝室平均分。'), 'c.txt')
        yield* w.publish(rooms.charterId)
        yield* w.publish(score.charterId)
        const seek = (sought: string, more = {}) =>
          Effect.map(
            w.charters.seek(w.admin, { sought, ...more }),
            ({ items, total, clauses }) => ({
              total,
              clauses,
              items: items.map((one) => [
                one.title,
                one.many,
                one.clauses.map(({ label, words }) => [label, words]),
              ]),
            }),
          )
        return {
          both: yield* seek('平均分 寝室'),
          named: yield* seek('宿舍 平均分'),
          title: yield* seek('评分细则'),
          one: yield* seek('寝室', { unit: w.units.north }),
          paged: yield* seek('寝室', { limit: '1', page: '2' }),
          none: yield* seek('停车'),
          empty: yield* seek('  '),
          hidden,
        }
      }),
    )
    // the newest first, each with the clauses that have both words
    expect(result.both).toEqual({
      total: 2,
      clauses: 2,
      items: [
        ['北区评分细则', 1, [['第一条', '寝室学期平均分在 90 分以上的加 1 分。']]],
        ['宿舍管理办法', 1, [['第一条', '寝室每周检查，按学期计算平均分。']]],
      ],
    })
    // one word is in its name, and the other in what it says
    expect(result.named.items).toEqual([
      [
        '宿舍管理办法',
        2,
        [
          ['第一条', '寝室每周检查，按学期计算平均分。'],
          ['第三条', '平均分公开。'],
        ],
      ],
    ])
    // found by what it is called alone
    expect(result.title).toEqual({ total: 1, clauses: 0, items: [['北区评分细则', 0, []]] })
    expect(result.one.items.map(([title]) => title)).toEqual(['北区评分细则'])
    expect([result.paged.total, result.paged.items.map(([title]) => title)]).toEqual([
      2,
      ['宿舍管理办法'],
    ])
    expect([result.none.total, result.empty.total]).toEqual([0, 0])
  })

  it('counts in a list what is counted on the page of a charter, however its clauses stand', async () => {
    const result = await inWorld('br-count', (w) =>
      Effect.gen(function* () {
        const { editionId } = yield* w.bring(w.units.north, about('办法', '一。'), 'a.txt')
        // the same numbers every time it runs
        let seed = 7
        const next = (most: number) => {
          seed = (seed * 48_271) % 2_147_483_647
          return seed % most
        }
        const said: (readonly [number, number])[] = []
        for (let turn = 0; turn < 12; turn += 1) {
          const clauses = settled(
            Array.from({ length: 40 }, (_, position) => ({
              kind: next(4) === 0 ? ('section' as const) : ('clause' as const),
              depth: next(5),
              label: turn % 3 === 0 || next(3) === 0 ? '' : String(position + 1),
              topic: '',
              body: '说明。',
              lines: [],
              gap: false,
              position,
            })),
          )
          yield* clearEdition(w.t, editionId)
          yield* addClauses(w.t, editionId, clauses)
          const counts = yield* clauseCounts(w.t, [editionId])
          said.push([counts.get(editionId) ?? 0, countOf(clauses)])
        }
        return said
      }),
    )
    expect(result.map(([listed]) => listed)).toEqual(result.map(([, counted]) => counted))
    expect(new Set(result.map(([listed]) => listed)).size).toBeGreaterThan(3)
  })
})
