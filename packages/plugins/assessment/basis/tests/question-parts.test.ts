import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import type { ItemConfigInvalid } from '@qualy/plugin-assessment/errors'
import { readHandler } from '../src/charters/reading.ts'
import { ReviewPoints } from '../src/points/service.ts'
import { basisNews } from '../src/question/news.ts'
import { words } from './support/files.ts'
import { ok, run, world } from './support/world.ts'

// What a question goes by is a part of the question: it is saved with it, a
// version of it says what it was, and an earlier version can be put back.

const RULES = `培训管理办法
第一条 参加培训的，按培训证明上的学时计分。
第二条 学时不足八小时的，不予计分。
第三条 本办法由人力部门负责解释。`
const LATER = `培训管理办法
第一条 参加培训的，按培训证明上的学时计分，每学时一分。
第二条 学时不足八小时的，不予计分。`
const LIST = `名称,级别
叉车操作培训,甲类
高处作业培训,乙类`

type World = Effect.Success<ReturnType<typeof world>>

describe.runIf(postgresAvailable)('what a question goes by', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('basis-question-parts')
  })
  afterAll(() => db?.dispose())

  const inWorld = async <A, E>(slug: string, effect: (w: World) => Effect.Effect<A, E, any>) =>
    ok(await run(db.url, Effect.flatMap(world(slug), effect)))

  /** a charter in force and a list, both of the round's unit */
  const library = (w: World) =>
    Effect.gen(function* () {
      const { charterId } = yield* w.bring(w.units.north, words(RULES), '办法.txt')
      yield* w.publish(charterId)
      const clauses = yield* w.charters.clausesFor(w.admin, w.batchId, charterId)
      const dictionaryId = yield* w.listedAs(w.units.north, words(LIST), '培训目录.csv')
      yield* w.issue(dictionaryId)
      const { current } = yield* w.dictionaries.detail(w.admin, dictionaryId)
      return {
        charterId,
        clauseOf: (label: string) => clauses.find((one) => one.label === label)!.id,
        list: { id: dictionaryId, editionId: current!.id },
      }
    })

  it('is saved with it, and told once however much of it is different', async () => {
    const result = await inWorld('qp-saved', (w) =>
      Effect.gen(function* () {
        const { charterId, clauseOf, list } = yield* library(w)
        const item = w.items.training
        const all = {
          clauses: [clauseOf('第二条'), clauseOf('第一条')],
          open: [charterId],
          dictionaries: [list],
          points: [
            { kind: 'condition' as const, text: '证明上有学时' },
            { kind: 'method' as const, text: '半天按四学时' },
          ],
        }
        const saved = yield* w.goesBy(item, all)
        const told = w.changed().filter(({ itemId }) => itemId === item).length
        const [now] = yield* w.versionsOf(item)
        // the same once more is no version of anything
        const again = yield* w.goesBy(item, { ...all, points: now!.basis!.points })
        return {
          saved,
          told,
          again,
          versions: yield* w.versionsOf(item),
          read: yield* w.reading.ofQuestion(w.admin, item),
          points: (yield* (yield* ReviewPoints).list(w.admin, w.batchId)).questions,
          toldAfter: w.changed().filter(({ itemId }) => itemId === item).length,
        }
      }),
    )
    expect(result.saved.currentRevision?.revisionNo).toBe(2)
    expect([result.told, result.toldAfter]).toEqual([1, 1])
    expect(result.again.currentRevision?.id).toBe(result.saved.currentRevision?.id)
    const [now, first] = result.versions
    expect(first!.basis).toBeNull()
    expect(now!.basis).toMatchObject({
      clauses: [
        { label: '第二条', charter: '培训管理办法', edition: { number: 1 }, open: true },
        { label: '第一条', open: true },
      ],
      dictionaries: [{ rows: 2, edition: { number: 1 } }],
      points: [
        { kind: 'condition', text: '证明上有学时' },
        { kind: 'method', text: '半天按四学时' },
      ],
    })
    expect(result.read.clauses.map(({ label }) => label)).toEqual(['第二条', '第一条'])
    expect(result.points.map(({ points }) => points.map(({ text }) => text))).toEqual([
      ['证明上有学时', '半天按四学时'],
    ])
  })

  it('is a version of the question by whoever changes it anywhere else', async () => {
    const versions = await inWorld('qp-elsewhere', (w) =>
      Effect.gen(function* () {
        const { clauseOf } = yield* library(w)
        const item = w.items.training
        yield* w.goesBy(item, {
          clauses: [clauseOf('第一条')],
          points: [{ kind: 'condition', text: '证明上有学时' }],
        })
        const service = yield* ReviewPoints
        const { questions } = yield* service.list(w.admin, w.batchId)
        const { points, token } = questions[0]!
        yield* service.replace(w.admin, w.batchId, item, {
          token,
          points: [
            ...points.map(({ id, kind, text }) => ({ id, kind, text })),
            { kind: 'condition', text: '证明上有盖章' },
          ],
        })
        // and what is saved of the question alone leaves it as it is
        const { currentRevision } = yield* w.assessment.getItem(w.t, item, w.admin)
        yield* w.assessment.updateItem(
          w.t,
          item,
          { config: { ...currentRevision!, displayConfig: { description: '请上传证明' } } },
          w.admin,
        )
        return yield* w.versionsOf(item)
      }),
    )
    expect(
      versions.map(({ revisionNo, basis }) => [revisionNo, basis?.points.length ?? 0]),
    ).toEqual([
      [4, 2],
      [3, 2],
      [2, 1],
      [1, 0],
    ])
    expect(versions.every(({ authorName }) => authorName === '管理员')).toBe(true)
    expect(versions[0]!.basis!.clauses).toHaveLength(1)
  })

  it('can be put back as an earlier version had it, and otherwise go only by what is there for it', async () => {
    const result = await inWorld('qp-back', (w) =>
      Effect.gen(function* () {
        const { charterId, clauseOf, list } = yield* library(w)
        const item = w.items.training
        const third = clauseOf('第三条')
        yield* w.goesBy(item, {
          clauses: [third],
          dictionaries: [list],
          points: [{ kind: 'condition', text: '证明上有学时' }],
        })
        const [before] = yield* w.versionsOf(item)
        yield* w.goesBy(item, {})
        // by now another edition is in force, which does not have that clause any more
        const file = yield* w.put(w.admin, w.units.north, words(LATER), '办法.txt')
        const { editionId } = yield* w.charters.arriveFor(w.admin, charterId, file)
        yield* w.work(readHandler, editionId)
        yield* w.publish(charterId, '第二次发布')
        const { clauses, dictionaries, points } = before!.basis!
        const back = yield* w.goesBy(item, {
          clauses: clauses.map(({ id }) => id),
          dictionaries: dictionaries.map(({ id, editionId: edition }) => ({
            id,
            editionId: edition,
          })),
          points,
        })
        const refused = (sent: Parameters<typeof w.goesBy>[1], of = w.items.contest) =>
          Effect.map(
            Effect.flip(w.goesBy(of, sent)),
            (error) => (error as ItemConfigInvalid).issues,
          )
        const nobodys = '00000000-0000-7000-8000-000000000001'
        return {
          before: before!.basis!,
          after: (yield* w.versionsOf(item))[0]!.basis!,
          number: back.currentRevision?.revisionNo,
          // a question that never went by it may not go by it now
          elsewhere: yield* refused({ clauses: [clauseOf('第一条'), third] }),
          list: yield* refused({ dictionaries: [{ ...list, editionId: nobodys }] }),
          point: yield* refused({ points: [{ ...points[0]!, text: '别处的要点' }] }),
          shape: yield* refused({ points: [{ kind: 'condition', text: ' ' }] }),
        }
      }),
    )
    expect(result.number).toBe(4)
    // the point is the one it was, for whoever was judged by it
    expect(result.after).toEqual(result.before)
    const about = (path: string, reason: string) => [
      { path: `parts.@qualy/plugin-assessment-basis${path}`, reason },
    ]
    // all of them are named, each by where it stands in what was sent
    expect(result.elsewhere).toEqual([
      ...about('.clauses.0', 'clause-not-usable'),
      ...about('.clauses.1', 'clause-not-usable'),
    ])
    expect(result.list).toEqual(about('.dictionaries.0', 'dictionary-not-usable'))
    expect(result.point).toEqual(about('.points.0', 'point-not-of-question'))
    expect(result.shape).toEqual(about('', 'basis-invalid'))
  })

  it('goes with a question that is made from it, under points of its own', async () => {
    const result = await inWorld('qp-copy', (w) =>
      Effect.gen(function* () {
        const { charterId, clauseOf, list } = yield* library(w)
        yield* w.goesBy(w.items.training, {
          clauses: [clauseOf('第二条')],
          open: [charterId],
          dictionaries: [list],
          points: [{ kind: 'condition', text: '证明上有学时' }],
        })
        const copy = yield* w.copied(w.items.training, '培训（二）')
        return {
          original: (yield* w.versionsOf(w.items.training))[0]!.basis!,
          copy: yield* w.versionsOf(copy.id),
        }
      }),
    )
    expect(result.copy).toHaveLength(1)
    const { points, ...rest } = result.copy[0]!.basis!
    const { points: before, ...same } = result.original
    expect(rest).toEqual(same)
    expect(points).toEqual([{ id: expect.any(String), kind: 'condition', text: '证明上有学时' }])
    expect(points[0]!.id).not.toBe(before[0]!.id)
  })

  it('is told of where somebody says something else by now, and where it is in force no more', async () => {
    const result = await inWorld('qp-news', (w) =>
      Effect.gen(function* () {
        const { charterId, clauseOf, list } = yield* library(w)
        // one of them reads the same in the next edition, and the other does not
        yield* w.goesBy(w.items.training, { clauses: [clauseOf('第一条')], dictionaries: [list] })
        yield* w.goesBy(w.items.contest, { clauses: [clauseOf('第二条')] })
        const told = (of: Parameters<typeof basisNews>[0]) =>
          Effect.gen(function* () {
            const found = yield* (yield* basisNews(of)).of(w.t, w.batchId, w.admin)
            return [...new Set(found)].map((id) =>
              id === w.items.training ? 'training' : 'contest',
            )
          })
        const all = Effect.all({
          clauses: told('clauses'),
          charters: told('charters'),
          dictionaries: told('dictionaries'),
          lists: told('lists'),
        })
        const before = yield* all
        const file = yield* w.put(w.admin, w.units.north, words(LATER), '办法.txt')
        const { editionId } = yield* w.charters.arriveFor(w.admin, charterId, file)
        yield* w.work(readHandler, editionId)
        yield* w.publish(charterId, '第二次发布')
        const later = yield* all
        yield* w.charters.withdraw(w.admin, charterId, true)
        yield* w.dictionaries.withdraw(w.admin, list.id, true)
        return { before, later, gone: yield* all }
      }),
    )
    const none = { clauses: [], charters: [], dictionaries: [], lists: [] }
    expect(result.before).toEqual(none)
    expect(result.later).toEqual({ ...none, clauses: ['training'] })
    expect(result.gone).toMatchObject({ lists: ['training'] })
    expect(result.gone.charters.toSorted()).toEqual(['contest', 'training'])
  })
})
