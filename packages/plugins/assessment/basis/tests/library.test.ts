import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { pagesReadBy } from '../src/charters/db.ts'
import { readHandler } from '../src/charters/reading.ts'
import { lockedPaper, scan, words } from './support/files.ts'
import { model, ok, refusalOf, run, type Script, world } from './support/world.ts'

// A file from its upload to the clauses a round goes by, with everything
// between the two as the product has it. The model is made up; most of this
// is done without any.

const RULES = `
仓库安全管理办法
第一章 总则
第一条 为保障仓库安全，制定本办法。
第二条 本办法适用于全体员工。
第二章 作业
第三条 叉车作业须持有效证件，并佩戴安全帽。
第四条 作业时长按下列标准计算：
（一）半天计四小时；
（二）全天计八小时。
第五条 违反本办法的，暂停作业。
`

type World = Effect.Success<ReturnType<typeof world>>

describe.runIf(postgresAvailable)('the library of regulations', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('basis-library')
  })
  afterAll(() => db?.dispose())

  const inWorld = async <A, E>(
    slug: string,
    effect: (w: World) => Effect.Effect<A, E, any>,
    script?: Script,
  ) => {
    const provider = model(script)
    const result = ok(await run(db.url, Effect.flatMap(world(slug), effect), provider))
    return { result, asked: provider.asked() }
  }

  it('reads a file that brings its words by programs alone', async () => {
    const { result, asked } = await inWorld('bl-words', (w) =>
      Effect.gen(function* () {
        const { charterId } = yield* w.bring(w.units.north, words(RULES), '仓库 2025.txt')
        const content = yield* w.draftOf(charterId)
        const list = yield* w.charters.imports(w.admin, { need: 'ready' })
        const early = yield* w.charters.list(w.admin, {})
        yield* w.publish(charterId)
        const after = yield* w.charters.list(w.admin, {})
        const overview = yield* w.charters.overview(w.admin)
        return { content, list, early, after, overview }
      }),
    )
    const { content, list, early, after, overview } = result
    expect(asked).toEqual([])
    expect(content.edition).toMatchObject({
      state: 'proofreading',
      title: '仓库安全管理办法',
      paged: false,
      drafted: ['title'],
      tidying: null,
    })
    expect(
      content.clauses.map(({ kind, depth, label, topic, body }) => [
        kind,
        depth,
        label,
        topic || body,
      ]),
    ).toEqual([
      ['section', 0, '第一章', '总则'],
      ['clause', 1, '第一条', '为保障仓库安全，制定本办法。'],
      ['clause', 1, '第二条', '本办法适用于全体员工。'],
      ['section', 0, '第二章', '作业'],
      ['clause', 1, '第三条', '叉车作业须持有效证件，并佩戴安全帽。'],
      [
        'clause',
        1,
        '第四条',
        '作业时长按下列标准计算：\n（一）半天计四小时；\n（二）全天计八小时。',
      ],
      ['clause', 1, '第五条', '违反本办法的，暂停作业。'],
    ])
    expect(content.edition.dropped).toEqual([
      { lines: ['1-1'], text: '仓库安全管理办法', why: 'title' },
    ])
    expect(list.items[0]).toMatchObject({ need: 'ready', doubts: 0, pagesLeft: 0, likely: null })
    // nothing of it is there for anybody until it is published
    expect(early.total).toBe(0)
    expect(after.items).toMatchObject([
      { title: '仓库安全管理办法', unit: { name: '北区' }, offered: false, uses: 0 },
    ])
    expect(overview).toMatchObject({
      all: 1,
      units: [{ name: '北区', many: 1 }],
      offered: 0,
      inHand: { all: 0 },
    })
  })

  it('has a model say what it is called, and takes nothing it cannot find in it', async () => {
    const { result, asked } = await inWorld(
      'bl-named',
      (w) =>
        Effect.gen(function* () {
          yield* w.open
          const text = `示例公司文件\n示司发〔2025〕7号\n${RULES}\n第六条 本办法自2025年3月1日起施行。`
          const { charterId } = yield* w.bring(w.units.north, words(text), 'a.txt')
          return yield* w.draftOf(charterId)
        }),
      {
        name: () => ({
          title: '仓库安全管理办法',
          titled: true,
          code: '示司发〔2025〕7号',
          // nobody of that name is in the file
          issuer: '示例集团安全部',
          effective: '2025-03-01',
          summary: '规定仓库作业的安全要求',
        }),
        topics: () => ({
          topics: [
            { id: 'C1', topic: '目的' },
            { id: 'C3', topic: '叉车作业要求。' },
            { id: 'C99', topic: '没有这一条' },
          ],
        }),
      },
    )
    expect(asked.toSorted()).toEqual(['name', 'topics'])
    expect(result.edition).toMatchObject({
      title: '仓库安全管理办法',
      code: '示司发〔2025〕7号',
      issuer: null,
      effectiveOn: '2025-03-01',
      summary: '规定仓库作业的安全要求',
      drafted: ['title', 'code', 'effectiveOn', 'summary'],
    })
    const topics = result.clauses.filter(({ kind }) => kind === 'clause').map(({ topic }) => topic)
    expect(topics).toEqual(['目的', '', '叉车作业要求', '', '', ''])
    expect(result.clauses.find(({ topic }) => topic === '目的')?.topicDrafted).toBe(true)
  })

  it('reads a scan twice, and asks somebody about what was read apart', async () => {
    const seen = (days: string, extra: readonly string[] = []) =>
      JSON.stringify({
        lines: [
          '300,80,700,110 仓库安全管理办法',
          '100,150,900,180 第一条 为保障仓库安全，制定本办法。',
          `100,200,900,230 第二条 事故发生之日起${days}个工作日内上报。`,
          '100,250,900,280 第三条 逾期不报的，暂停作业。',
          ...extra,
        ],
      })
    const { result, asked } = await inWorld(
      'bl-scan',
      (w) =>
        Effect.gen(function* () {
          yield* w.open
          const { charterId } = yield* w.bring(w.units.north, scan(1), '扫描件.pdf')
          const before = yield* w.draftOf(charterId)
          const lines = yield* w.charters.lines(w.admin, charterId, before.edition.id, undefined)
          const early = yield* refusalOf(
            w.charters.publish(w.admin, charterId, before.edition.revision, false),
          )
          const [doubt, foot] = before.doubts
          yield* w.charters.settle(w.admin, charterId, { doubtIds: [foot!.id], settled: '' })
          const settled = yield* w.charters.settle(w.admin, charterId, {
            doubtIds: [doubt!.id],
            settled: '15',
          })
          const unseen = yield* refusalOf(
            w.charters.publish(w.admin, charterId, settled.revision, false),
          )
          const { revision } = yield* w.charters.confirm(w.admin, charterId, 1, true)
          const after = yield* w.draftOf(charterId)
          yield* w.charters.publish(w.admin, charterId, revision, true)
          const picture = yield* w.charters.picture(w.admin, charterId, before.edition.id, 1, 600)
          return { before, lines, early, settled, unseen, after, picture }
        }),
      { read: () => seen('13'), locate: () => seen('15', ['480,940,520,960 — 1 —']) },
    )
    expect(asked).toEqual(expect.arrayContaining(['read', 'locate']))
    const { before, lines, after } = result
    expect(before.doubts).toMatchObject([
      { page: 1, line: '1-3', readings: ['13', '15'], settled: null },
      // only one of them saw it, at the foot of the page
      { page: 1, readings: ['', '— 1 —'], settled: null },
    ])
    expect(before.pages).toMatchObject([{ number: 1, read: true, confirmedAt: null }])
    expect(lines[0]!.lines[2]!.place).toEqual([100, 200, 900, 230])
    expect(result.early).toBe('ASSESSMENT_CHARTER_REFUSED')
    expect(result.settled.placed).toBe(true)
    expect(result.unseen).toBe('ASSESSMENT_CHARTER_REFUSED')
    expect(after.clauses[1]).toMatchObject({
      label: '第二条',
      body: '事故发生之日起15个工作日内上报。',
      readBody: '事故发生之日起13个工作日内上报。',
    })
    expect(Buffer.from(result.picture, 'base64').subarray(0, 2).toString('hex')).toBe('ffd8')
  })

  it('takes a scan in all the same where there is nobody to read it', async () => {
    const { result, asked } = await inWorld('bl-unread', (w) =>
      Effect.gen(function* () {
        const { charterId } = yield* w.bring(w.units.north, scan(2), '扫描件.pdf')
        const before = yield* w.draftOf(charterId)
        // somebody writes down what is on it
        const { revision } = yield* w.charters.change(w.admin, charterId, before.edition.revision, {
          kind: 'add',
          after: null,
          as: 'clause',
          label: '第一条',
          topic: '',
          body: '本办法由办公室解释。',
        })
        yield* w.charters.confirm(w.admin, charterId, 1, true)
        const { revision: last } = yield* w.charters.confirm(w.admin, charterId, 2, true)
        const late = yield* refusalOf(w.charters.publish(w.admin, charterId, revision, false))
        yield* w.charters.publish(w.admin, charterId, last, false)
        return { before, late, after: yield* w.charters.list(w.admin, {}) }
      }),
    )
    expect(asked).toEqual([])
    expect(result.before.edition).toMatchObject({
      state: 'proofreading',
      title: '扫描件',
      remarks: ['pages-not-read'],
    })
    expect(result.before.clauses).toEqual([])
    // the edition was changed since that number was read
    expect(result.late).toBe('ASSESSMENT_CHARTER_CHANGED')
    expect(result.after.total).toBe(1)
  })

  it('says what keeps a file from being read, and reads it once it can', async () => {
    const { result } = await inWorld('bl-locked', (w) =>
      Effect.gen(function* () {
        const { charterId, editionId } = yield* w.bring(
          w.units.north,
          lockedPaper('open sesame', ['Article 1 Helmets are worn.', 'Article 2 Gates are shut.']),
        )
        const states = [yield* w.charters.imports(w.admin, { need: 'attention' })]
        yield* w.charters.unlock(w.admin, charterId, 'wrong')
        yield* w.work(readHandler, editionId)
        states.push(yield* w.charters.imports(w.admin, {}))
        yield* w.charters.unlock(w.admin, charterId, 'open sesame')
        const waits = yield* w.waiting('assessment.charter.read', editionId)
        yield* w.work(readHandler, editionId)
        const content = yield* w.draftOf(charterId)
        // the password is still what the file opens with, and is nowhere in the open
        const picture = yield* w.charters.picture(w.admin, charterId, editionId, 1, 600)
        const { rows } = yield* runSql<{ n: number }>(
          sql`select count(*)::int as n from secrets where tenant_id = ${w.t}`,
        )
        const other = yield* w.bring(w.units.north, words('\u0000\u0001 nothing'), 'x.bin')
        const odd = yield* w.charters.detail(w.admin, other.charterId)
        return { states, waits, content, picture, secrets: rows[0]!.n, odd }
      }),
    )
    const [first, second] = result.states.map(({ items }) => items[0]!)
    expect([first!.state, first!.reason]).toEqual(['locked', null])
    expect([second!.state, second!.reason]).toEqual(['locked', 'wrong-password'])
    expect(result.waits).toBe(true)
    expect(result.content.clauses.map(({ label, body }) => [label, body])).toEqual([
      ['Article 1', 'Helmets are worn.'],
      ['Article 2', 'Gates are shut.'],
    ])
    expect(result.picture.length).toBeGreaterThan(100)
    expect(result.secrets).toBe(1)
    expect(result.odd.draft).toMatchObject({ state: 'unreadable', reason: 'kind:unknown' })
  })

  it('lists the one that was brought last first, whatever has to be done about any of them', async () => {
    const { result } = await inWorld('bl-order', (w) =>
      Effect.gen(function* () {
        const came = [
          yield* w.bring(
            w.units.north,
            lockedPaper('open sesame', ['Article 1 Helmets are worn.']),
          ),
          yield* w.bring(
            w.units.north,
            words('第一条 须戴安全帽。\n第二条 须关闭大门。'),
            'one.txt',
          ),
          yield* w.bring(
            w.units.north,
            words('第一条 须穿工作鞋。\n第二条 须锁好柜门。'),
            'two.txt',
          ),
        ]
        const { items } = yield* w.charters.imports(w.admin, {})
        return { came: came.map(({ editionId }) => editionId), items }
      }),
    )
    expect(result.items.map(({ editionId }) => editionId)).toEqual(result.came.toReversed())
    // they are not all waited for by the same thing, and are in no groups for it
    expect(new Set(result.items.map(({ need }) => need)).size).toBeGreaterThan(1)
  })

  it('never says fewer pages are read than there were, in whatever order they come', async () => {
    const seen = await inWorld('bl-counted', (w) =>
      Effect.gen(function* () {
        const reservationId = yield* w.put(w.admin, w.units.north, scan(3), 'three.pdf')
        const { editionId } = yield* w.charters.arrive(w.admin, {
          reservationId,
          orgNodeId: w.units.north,
        })
        // read side by side, and the one that was done first written last
        const said: number[] = []
        for (const read of [2, 1, 3, 2]) {
          yield* pagesReadBy(w.t, editionId, read, 3)
          said.push((yield* w.charters.imports(w.admin, {})).items[0]!.pagesRead)
        }
        return said
      }),
    )
    expect(seen.result).toEqual([2, 2, 3, 3])
  })

  it('reads on where it was broken off, and no page a second time', async () => {
    const pages = ['第一条 说明一。', '第二条 说明二。', '第三条 说明三。']
    let reads = 0
    const said = (text: string) => JSON.stringify({ lines: [`100,100,900,130 ${text}`] })
    const { result, asked } = await inWorld(
      'bl-resume',
      (w) =>
        Effect.gen(function* () {
          yield* w.open
          const reservationId = yield* w.put(w.admin, w.units.north, scan(3), 'three.pdf')
          const { charterId, editionId } = yield* w.charters.arrive(w.admin, {
            reservationId,
            orgNodeId: w.units.north,
          })
          const first = yield* Effect.flip(w.work(readHandler, editionId))
          const halfway = yield* w.charters.imports(w.admin, {})
          yield* w.work(readHandler, editionId, 2)
          return { first, halfway, content: yield* w.draftOf(charterId) }
        }),
      {
        // the third to be asked about cannot be read this time
        read: () => {
          reads += 1
          return reads === 3 ? null : said(pages[Math.min(reads, 4) - 1 - (reads > 3 ? 1 : 0)]!)
        },
        locate: () => said(pages[0]!),
      },
    )
    expect(result.first).toMatchObject({ _tag: 'TaskFailed' })
    expect(result.halfway.items[0]).toMatchObject({
      state: 'reading',
      need: 'reading',
      pagesRead: 2,
      pagesTotal: 3,
    })
    expect(asked.filter((kind) => kind === 'read')).toHaveLength(4)
    expect(result.content.pages).toHaveLength(3)
    expect(result.content.edition.state).toBe('proofreading')
  })
})
