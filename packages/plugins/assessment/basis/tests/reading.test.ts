import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { finderOver } from '../src/keeper.ts'
import { words } from './support/files.ts'
import { ok, refusalOf, run, world } from './support/world.ts'

// What somebody who files, and somebody who judges, is told of what a
// question is judged by.

const RULES = `培训管理办法
第一条 参加培训的，按培训证明上的学时计分。
第二条 学时不足八小时的，不予计分。
第三条 本办法由人力部门负责解释。`
const LIST = `名称,别名,级别
叉车操作培训,叉车培训,甲类
高处作业培训,高处培训,乙类
起重作业培训,起重培训,甲类`

type World = Effect.Success<ReturnType<typeof world>>

describe.runIf(postgresAvailable)('what a question is judged by', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('basis-reading')
  })
  afterAll(() => db?.dispose())

  const inWorld = async <A, E>(slug: string, effect: (w: World) => Effect.Effect<A, E, any>) =>
    ok(await run(db.url, Effect.flatMap(world(slug), effect)))

  /** a charter of the round's unit, and a question that goes by its first clause */
  const goesBy = (w: World, opened: boolean) =>
    Effect.gen(function* () {
      const { charterId } = yield* w.bring(w.units.north, words(RULES), '办法.txt')
      yield* w.publish(charterId)
      const clauses = yield* w.charters.clausesFor(w.admin, w.batchId, charterId)
      const first = clauses.find(({ label }) => label === '第一条')!
      yield* w.goesBy(w.items.training, {
        clauses: [first.id],
        open: opened ? [charterId] : [],
      })
      return { charterId, first }
    })

  it('is read by whoever the question is there for, and of the file only what is open', async () => {
    const result = await inWorld('rd-clauses', (w) =>
      Effect.gen(function* () {
        const { first } = yield* goesBy(w, false)
        yield* w.filed
        const [luo, reviewer, stranger] = [
          w.principal(w.users.luo),
          w.principal(w.users.reviewer),
          w.principal(w.users.stranger),
        ]
        const item = w.items.training
        const before = yield* refusalOf(w.reading.original(luo, item, first.id))
        const clauses = (as: typeof luo, of: string) =>
          Effect.map(w.reading.ofQuestion(as, of), (basis) => basis.clauses)
        const kept = yield* clauses(w.admin, item)
        return {
          before,
          kept,
          filed: yield* clauses(luo, item),
          judged: yield* clauses(reviewer, item),
          none: yield* clauses(luo, w.items.contest),
          outside: yield* refusalOf(clauses(stranger, item)),
          whole: yield* w.reading.original(w.admin, item, first.id),
        }
      }),
    )
    for (const read of [result.filed, result.judged]) {
      expect(read.map(({ label, body, charter, opens }) => [label, body, charter, opens])).toEqual([
        ['第一条', '参加培训的，按培训证明上的学时计分。', '培训管理办法', false],
      ])
    }
    // whoever keeps the charter may look at all of it, whatever was said at its publishing
    expect(result.kept.map(({ opens }) => opens)).toEqual([true])
    expect(result.whole.lines.filter(({ own }) => own).map(({ text }) => text)).toEqual([
      '第一条 参加培训的，按培训证明上的学时计分。',
    ])
    expect(result.none).toEqual([])
    expect(result.outside).toBe('ASSESSMENT_ITEM_NOT_FOUND')
    expect(result.before).toBe('ASSESSMENT_CHARTER_NOT_FOUND')
  })

  it('shows the file with the clause marked in it where the question opens it', async () => {
    const result = await inWorld('rd-original', (w) =>
      Effect.gen(function* () {
        const { first } = yield* goesBy(w, true)
        yield* w.filed
        const luo = w.principal(w.users.luo)
        const { clauses: all } = yield* w.reading.ofQuestion(luo, w.items.training)
        return {
          all,
          original: yield* w.reading.original(luo, w.items.training, first.id),
          // a clause the question does not go by is not opened by the question
          other: yield* refusalOf(w.reading.original(luo, w.items.contest, first.id)),
          // and another one that goes by the same clause says for itself what of it is there
          beside: yield* Effect.gen(function* () {
            yield* w.goesBy(w.items.contest, { clauses: [first.id] })
            const { clauses } = yield* w.reading.ofQuestion(luo, w.items.contest)
            return {
              opens: clauses.map(({ opens }) => opens),
              original: yield* refusalOf(w.reading.original(luo, w.items.contest, first.id)),
            }
          }),
        }
      }),
    )
    expect(result.all.map(({ opens }) => opens)).toEqual([true])
    expect(result.original.fileName).toBe('办法.txt')
    expect(result.original.pages).toEqual([])
    expect(result.original.lines.map(({ text, own }) => [text.slice(0, 3), own])).toEqual([
      ['培训管', false],
      ['第一条', true],
      ['第二条', false],
      ['第三条', false],
    ])
    expect(result.other).toBe('ASSESSMENT_CHARTER_NOT_FOUND')
    expect(result.beside).toEqual({ opens: [false], original: 'ASSESSMENT_CHARTER_NOT_FOUND' })
  })

  it('shows whoever runs a round the file of a clause before a question goes by it', async () => {
    const result = await inWorld('rd-choosing', (w) =>
      Effect.gen(function* () {
        const { charterId } = yield* w.bring(w.units.north, words(RULES), '办法.txt')
        yield* w.publish(charterId)
        const clauses = yield* w.charters.clausesFor(w.admin, w.batchId, charterId)
        const second = clauses.find(({ label }) => label === '第二条')!
        const of = (clauseId: string, as = w.admin) =>
          w.charters.originalFor(as, w.batchId, clauseId)
        return {
          read: yield* of(second.id),
          pictures: yield* w.charters.picturesFor(w.admin, w.batchId, second.id),
          outside: yield* refusalOf(of(second.id, w.principal(w.users.luo))),
          strange: yield* refusalOf(of(crypto.randomUUID())),
          hidden: yield* w.charters.picturesFor(w.principal(w.users.luo), w.batchId, second.id),
        }
      }),
    )
    expect(result.read.lines.filter(({ own }) => own).map(({ text }) => text)).toEqual([
      '第二条 学时不足八小时的，不予计分。',
    ])
    expect([result.pictures, result.hidden]).toEqual([[], []])
    expect(result.outside).toBe('ACCESS_DENIED')
    expect(result.strange).toBe('ASSESSMENT_CHARTER_NOT_FOUND')
  })

  it('has its lists looked up by whoever files and by whoever judges, each by a way of their own', async () => {
    const result = await inWorld('rd-lists', (w) =>
      Effect.gen(function* () {
        const dictionaryId = yield* w.listedAs(w.units.north, words(LIST), '培训目录.csv')
        yield* w.issue(dictionaryId)
        yield* w.goesBy(w.items.training, { dictionaries: [yield* w.inForce(dictionaryId)] })
        const instanceId = yield* w.filed
        const [luo, reviewer, stranger] = [
          w.principal(w.users.luo),
          w.principal(w.users.reviewer),
          w.principal(w.users.stranger),
        ]
        const asked = { words: '叉车培训' }
        const near = finderOver(w.dictionaries).near
        return {
          filed: yield* w.reading.ofQuestion(luo, w.items.training),
          filedFound: yield* w.reading.lookUpFor(luo, w.items.training, asked),
          elsewhere: yield* w.reading.lookUpFor(luo, w.items.contest, asked),
          outside: yield* refusalOf(w.reading.lookUpFor(stranger, w.items.training, asked)),
          basis: yield* w.reading.ofClaim(reviewer, instanceId),
          own: yield* refusalOf(w.reading.ofClaim(luo, instanceId)),
          runs: (yield* w.reading.ofClaim(w.admin, instanceId)).manages,
          found: yield* w.reading.lookUp(reviewer, instanceId, asked),
          other: yield* w.reading.lookUp(reviewer, instanceId, {
            ...asked,
            dictionaryId: crypto.randomUUID(),
          }),
          refused: yield* refusalOf(w.reading.lookUp(luo, instanceId, asked)),
          read: yield* w.reading.rows(reviewer, instanceId, dictionaryId, {
            limit: '2',
            page: '2',
          }),
          sought: yield* w.reading.rows(reviewer, instanceId, dictionaryId, { search: '高处' }),
          unread: [
            yield* refusalOf(w.reading.rows(luo, instanceId, dictionaryId, {})),
            yield* refusalOf(w.reading.rows(reviewer, instanceId, crypto.randomUUID(), {})),
          ],
          told: yield* near(w.t, w.batchId, w.items.training, ['叉车培训']),
        }
      }),
    )
    expect(result.basis.dictionaries.map(({ name, rows }) => [name, rows])).toEqual([
      ['培训目录', 3],
    ])
    expect(result.filed.dictionaries).toEqual(result.basis.dictionaries)
    expect(result.filedFound).toEqual(result.found)
    // whoever judges reads the list itself, a page at a time, and nobody else does by the claim
    const names = ({ items, columns }: typeof result.read) =>
      items.map(({ number, cells }) => [number, cells[columns[0]!.key]])
    expect([result.read.total, names(result.read)]).toEqual([3, [[3, '起重作业培训']]])
    expect(names(result.sought)).toEqual([[2, '高处作业培训']])
    expect(result.unread).toEqual([
      'ASSESSMENT_REVIEW_NOT_FOUND',
      'ASSESSMENT_DICTIONARY_NOT_FOUND',
    ])
    // a question without a list has nothing to look up, and one that is not there says so
    expect(result.elsewhere).toEqual({ dictionaries: [], rows: [] })
    expect(result.outside).toBe('ASSESSMENT_ITEM_NOT_FOUND')
    // what a claim is judged by is not told to whoever filed it
    expect(result.basis.manages).toBe(false)
    expect(result.runs).toBe(true)
    expect(result.own).toBe('ASSESSMENT_REVIEW_NOT_FOUND')
    expect(result.refused).toBe('ASSESSMENT_REVIEW_NOT_FOUND')
    const [first] = result.found.rows
    expect(Object.values(first!.cells)).toContain('叉车操作培训')
    expect(first!.why.how).toBe('same')
    expect(result.other).toEqual({ dictionaries: [], rows: [] })
    // and what a program is told of it, in words
    expect(result.told[0]).toMatchObject({
      kind: 'entry',
      source: '培训目录',
      text: '名称: 叉车操作培训; 别名: 叉车培训; 级别: 甲类',
    })
  })
})
