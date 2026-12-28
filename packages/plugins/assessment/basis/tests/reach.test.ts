import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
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
        const change = yield* refusalOf(w.charters.revise(south, top.charterId))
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
    expect(result.seen).toEqual([['全公司办法'], ['全公司办法', '北区办法'], ['北区办法']])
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
    expect(result.overview).toMatchObject({ offered: 1, inHand: { all: 1, ready: 1 } })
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
          const letters = yield* w.charters.search(w.admin, '叉车')
          const nothing = yield* w.charters.search(w.admin, '产假')
          yield* w.open
          const waits = yield* w.waiting('assessment.charter.place', editionId)
          yield* w.place(editionId)
          const meant = yield* w.charters.find(w.admin, w.batchId, '产假')
          yield* w.charters.withdraw(w.admin, one.charterId, true)
          const gone = yield* w.charters.search(w.admin, '叉车')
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
})
