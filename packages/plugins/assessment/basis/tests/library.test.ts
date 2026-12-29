import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { pagesReadBy } from '../src/charters/db.ts'
import { drawHandler } from '../src/charters/drawing.ts'
import { readHandler } from '../src/charters/reading.ts'
import { lockedPaper, scan, words } from './support/files.ts'
import { model, ok, refusalOf, run, type Script, world, standOf } from './support/world.ts'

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
        const list = yield* w.charters.pending(w.admin, {})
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
      ['clause', 1, '第四条', '作业时长按下列标准计算：'],
      ['clause', 2, '（一）', '半天计四小时；'],
      ['clause', 2, '（二）', '全天计八小时。'],
      ['clause', 1, '第五条', '违反本办法的，暂停作业。'],
    ])
    expect(content.edition.dropped).toEqual([
      { lines: ['1-1'], text: '仓库安全管理办法', why: 'title' },
    ])
    expect(list.items).toMatchObject([
      { title: '仓库安全管理办法', state: 'proofreading', doubts: 0, likely: null },
    ])
    // nothing of it is there for anybody until it is published
    expect(early.total).toBe(0)
    expect(after.items).toMatchObject([
      {
        title: '仓库安全管理办法',
        unit: { name: '北区' },
        withdrawn: false,
        revising: false,
        // its articles, and not what stands under them
        clauses: 5,
        uses: 0,
        publishedAt: expect.anything(),
      },
    ])
    expect(overview).toMatchObject({
      all: 1,
      units: [{ name: '北区', depth: 0, many: 1 }],
      offered: 0,
      pending: { all: 0, due: 0 },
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
    // what stands under an article is about what that is about
    const topics = result.clauses
      .filter(({ kind, depth }) => kind === 'clause' && depth < 2)
      .map(({ topic }) => topic)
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
            w.charters.publish(w.admin, charterId, standOf(before.edition), '首次发布'),
          )
          const [doubt] = before.doubts
          const settled = yield* w.charters.settle(w.admin, charterId, {
            doubtIds: [doubt!.id],
            settled: '15',
          })
          const after = yield* w.draftOf(charterId)
          // nothing else of a scan is asked than what could not be read for sure
          yield* w.charters.publish(
            w.admin,
            charterId,
            { editionId: before.edition.id, revision: settled.revision },
            '首次发布',
          )
          return { before, lines, early, settled, after }
        }),
      { read: () => seen('13'), locate: () => seen('15', ['480,940,520,960 — 1 —']) },
    )
    expect(asked).toEqual(expect.arrayContaining(['read', 'locate']))
    const { before, lines, after } = result
    expect(before.doubts).toMatchObject([
      // the number at the foot of the page only one of them saw is nothing it says
      { page: 1, line: '1-3', readings: ['13', '15'], settled: null },
    ])
    expect(before.pages).toMatchObject([{ number: 1, read: true, pictureId: null }])
    expect(lines[0]!.lines[2]!.place).toEqual([100, 200, 900, 230])
    expect(result.early).toBe('ASSESSMENT_CHARTER_REFUSED')
    expect(result.settled.placed).toBe(true)
    expect(after.clauses[1]).toMatchObject({
      label: '第二条',
      body: '事故发生之日起15个工作日内上报。',
      readBody: '事故发生之日起13个工作日内上报。',
    })
  })

  it('draws the pages of a file once, as files for whoever may read what stands on them', async () => {
    const { result } = await inWorld('bl-drawn', (w) =>
      Effect.gen(function* () {
        const { charterId, editionId } = yield* w.bring(w.units.north, scan(2), '扫描件.pdf')
        const waits = yield* w.waiting('assessment.charter.draw', editionId)
        yield* w.work(drawHandler, editionId)
        const { edition, pages } = yield* w.draftOf(charterId)
        yield* w.work(drawHandler, editionId)
        const again = yield* w.draftOf(charterId)
        const { rows } = yield* runSql<{ made: boolean; status: string; mime: string }>(
          sql`select a.made, a.status, a.declared_mime as mime from charter_pictures p
              join storage_attachments a on a.id = p.picture_id
              where p.attachment_id = ${edition.attachmentId}::uuid order by p.number`,
        )
        const drawn = pages.map(({ pictureId }) => pictureId!)
        const apart = yield* w.bring(w.units.north, words('第一条 另一份文件。'), '另一份.txt')
        const copy = yield* w.charters.copy(w.admin, charterId, {
          editionId,
          title: '另一份',
          orgNodeId: w.units.north,
          text: null,
        })
        return {
          waits,
          pages,
          again: again.pages,
          rows,
          copy: (yield* w.draftOf(copy.charterId)).pages,
          own: yield* w.charters.pictures(w.admin, charterId, drawn),
          // by the charter it is a page of, and no other
          copied: yield* w.charters.pictures(w.admin, copy.charterId, drawn),
          apart: yield* w.charters.pictures(w.admin, apart.charterId, drawn),
          other: yield* w.charters.pictures(w.principal(w.users.luo), charterId, drawn),
          picture: w.bytesOf(pages[0]!.pictureId!),
        }
      }),
    )
    expect(result.waits).toBe(true)
    const ids = result.pages.map(({ pictureId }) => pictureId)
    expect(new Set(ids).size).toBe(2)
    expect(ids).not.toContain(null)
    // drawn once, however often the file is gone through
    expect(result.again).toEqual(result.pages)
    expect(result.rows).toEqual(Array(2).fill({ made: true, status: 'bound', mime: 'image/jpeg' }))
    // it is the file that has them, and every charter that came out of it
    expect(result.copy.map(({ pictureId }) => pictureId)).toEqual(ids)
    expect(new Set(result.own)).toEqual(new Set(ids))
    expect(new Set(result.copied)).toEqual(new Set(ids))
    expect(result.apart).toEqual([])
    expect(result.other).toEqual([])
    expect(Buffer.from(result.picture!).subarray(0, 2).toString('hex')).toBe('ffd8')
  })

  it('takes a scan in all the same where there is nobody to read it', async () => {
    const { result, asked } = await inWorld('bl-unread', (w) =>
      Effect.gen(function* () {
        const { charterId } = yield* w.bring(w.units.north, scan(2), '扫描件.pdf')
        const before = yield* w.draftOf(charterId)
        // somebody writes down what is on it
        const empty = yield* refusalOf(
          w.charters.publish(w.admin, charterId, standOf(before.edition), '首次发布'),
        )
        const { revision } = yield* w.charters.save(w.admin, charterId, standOf(before.edition), {
          dropped: before.edition.dropped,
          clauses: [
            {
              id: null,
              kind: 'clause',
              depth: 0,
              label: '第一条',
              topic: '',
              topicDrafted: false,
              body: '本办法由办公室解释。',
              lines: [],
              gap: false,
            },
          ],
        })
        const late = yield* refusalOf(
          w.charters.publish(w.admin, charterId, standOf(before.edition), '首次发布'),
        )
        yield* w.charters.publish(
          w.admin,
          charterId,
          { editionId: before.edition.id, revision },
          '首次发布',
        )
        return { before, empty, late, after: yield* w.charters.list(w.admin, {}) }
      }),
    )
    expect(asked).toEqual([])
    expect(result.before.edition).toMatchObject({
      state: 'proofreading',
      title: '扫描件',
      remarks: ['pages-not-read'],
    })
    expect(result.before.clauses).toEqual([])
    // there is nothing in it anybody could refer to
    expect(result.empty).toBe('ASSESSMENT_CHARTER_REFUSED')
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
        const states = [yield* w.charters.pending(w.admin, {})]
        yield* w.charters.unlock(w.admin, charterId, 'wrong')
        yield* w.work(readHandler, editionId)
        states.push(yield* w.charters.pending(w.admin, {}))
        yield* w.charters.unlock(w.admin, charterId, 'open sesame')
        const waits = yield* w.waiting('assessment.charter.read', editionId)
        yield* w.work(readHandler, editionId)
        const content = yield* w.draftOf(charterId)
        // the password is still what the file opens with, and is nowhere in the open
        yield* w.work(drawHandler, editionId)
        const pictures = (yield* w.draftOf(charterId)).pages.map(({ pictureId }) => pictureId)
        const { rows } = yield* runSql<{ n: number }>(
          sql`select count(*)::int as n from secrets where tenant_id = ${w.t}`,
        )
        const other = yield* w.bring(w.units.north, words('\u0000\u0001 nothing'), 'x.bin')
        const odd = yield* w.charters.detail(w.admin, other.charterId)
        return { states, waits, content, pictures, secrets: rows[0]!.n, odd }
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
    expect(result.pictures).toEqual([expect.any(String)])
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
        const listed = (more = {}) =>
          Effect.map(w.charters.pending(w.admin, more), ({ items }) =>
            items.map(({ charterId, state }) => ({ charterId, state })),
          )
        return {
          came: came.map(({ charterId }) => charterId),
          newest: yield* listed(),
          oldest: yield* listed({ order: 'oldest' }),
          sought: yield* listed({ search: 'TWO txt' }),
        }
      }),
    )
    const ids = (some: readonly { readonly charterId: string }[]) =>
      some.map(({ charterId }) => charterId)
    expect(ids(result.newest)).toEqual(result.came.toReversed())
    expect(ids(result.oldest)).toEqual(result.came)
    // they are not all waited for by the same thing, and are in no groups for it
    expect(new Set(result.newest.map(({ state }) => state)).size).toBeGreaterThan(1)
    // every word of what is looked for, in what it is called or in what its file is
    expect(ids(result.sought)).toEqual([result.came[2]])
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
          said.push((yield* w.charters.pending(w.admin, {})).items[0]!.pagesRead)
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
          const halfway = yield* w.charters.pending(w.admin, {})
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
      pagesRead: 2,
      pagesTotal: 3,
    })
    expect(asked.filter((kind) => kind === 'read')).toHaveLength(4)
    expect(result.content.pages).toHaveLength(3)
    expect(result.content.edition.state).toBe('proofreading')
  })
})
