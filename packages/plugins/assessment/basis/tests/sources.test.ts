import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { cellText, openWorkbook } from '@qualy/spreadsheet'
import { DRAW_SOURCE, drawSourceHandler } from '../src/dictionaries/drawing.ts'
import { offeredIn } from '../src/dictionaries/doubtful.ts'
import type { Column } from '../src/dictionaries/columns.ts'
import { readSourceHandler } from '../src/dictionaries/scanning.ts'
import { workbook } from './support/book.ts'
import { paper, scan, words } from './support/files.ts'
import { model, ok, refusalOf, run, type Script, world } from './support/world.ts'

// The files dictionaries are made of: a list on pages that are pictures, what
// stands on a page beside its row, and a dictionary as a workbook again.

type World = Effect.Success<ReturnType<typeof world>>

const said = (...lines: readonly string[]) =>
  JSON.stringify({
    lines: lines.map(
      (line, at) => `100,${String(100 + at * 40)},900,${String(130 + at * 40)} ${line}`,
    ),
  })

describe.runIf(postgresAvailable)('the files of a dictionary', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('basis-sources')
  })
  afterAll(() => db?.dispose())

  const inWorld = async <A, E>(
    slug: string,
    effect: (w: World) => Effect.Effect<A, E, any>,
    script?: Script,
  ) => ok(await run(db.url, Effect.flatMap(world(slug), effect), model(script)))

  /** a scanned file handed in for a unit, and waiting to be read */
  const handed = (w: World, pages: number, fileName = '机构名录（扫描件）.pdf') =>
    Effect.gen(function* () {
      const opened = yield* w.listed(scan(pages), fileName)
      const made = yield* w.dictionaries.make(w.admin, {
        orgNodeId: w.units.north,
        together: false,
        files: [{ importId: opened.importId, tables: [] }],
      })
      return { opened, made }
    })

  it('are read by two models where their pages are pictures, and what those read differently is left to decide', async () => {
    const page = [
      '机构名录',
      '序号 | 机构名称 | 等级',
      '1 | 澄州技术中心 | 甲级',
      '2 | 远江信息中心 | 乙级',
    ]
    const result = await inWorld(
      'bs-scan',
      (w) =>
        Effect.gen(function* () {
          yield* w.open
          const { opened, made } = yield* handed(w, 1)
          const waits = yield* w.dictionaries.pending(w.admin, {})
          const before = yield* w.dictionaries.overview(w.admin)
          yield* w.work(readSourceHandler, opened.importId)
          const pending = yield* w.dictionaries.pending(w.admin, {})
          const id = pending.items[0]!.id
          const sheet = yield* w.sheetOf(id)
          const detail = yield* w.dictionaries.detail(w.admin, id)
          const refused = yield* refusalOf(w.issue(id))
          return { opened, made, waits, before, pending, sheet, detail, refused }
        }),
      {
        read: () => said(...page, '3 | 海湾职业中心 | 甲级'),
        locate: () => said(...page.with(3, '2 | 远江信息中心 | 己级'), '3 | 海湾职业中心 | 甲级'),
      },
    )
    expect(result.opened).toMatchObject({ scanned: true, tables: [], unread: 0 })
    expect(result.made).toEqual({ dictionaryIds: [], reading: 1 })
    expect(result.waits.items).toMatchObject([
      {
        id: result.opened.importId,
        name: '机构名录（扫描件）.pdf',
        reading: { state: 'waiting', pagesRead: 0, pagesTotal: 1 },
      },
    ])
    // it waits for nobody while it is read
    expect(result.before.pending).toEqual({ all: 1, due: 0 })
    expect(result.pending.items).toMatchObject([{ reading: null, unit: { name: '北区' } }])
    const [name, grade] = result.sheet.columns
    expect([name!.name, grade!.name]).toEqual(['机构名称', '等级'])
    const row = result.sheet.rows.find(({ cells }) => cells[name!.key] === '远江信息中心')!
    expect([row.cells[grade!.key], row.offered?.[grade!.key]]).toEqual(['乙级', '己级'])
    expect(result.sheet.rows.filter(({ offered }) => offered !== undefined)).toHaveLength(1)
    expect(result.detail.draft?.files).toMatchObject([
      { name: '机构名录（扫描件）.pdf', file: { paged: true, read: true } },
    ])
    // nobody looks anything up in a reading nobody has settled
    expect(result.refused).toBe('ASSESSMENT_DICTIONARY_REFUSED')
  })

  it('go on from the page they were broken off at', async () => {
    let reads = 0
    const result = await inWorld(
      'bs-resume',
      (w) =>
        Effect.gen(function* () {
          yield* w.open
          const { opened } = yield* handed(w, 4)
          const first = yield* Effect.flip(w.work(readSourceHandler, opened.importId))
          const halfway = (yield* w.dictionaries.pending(w.admin, {})).items[0]!
          yield* w.work(readSourceHandler, opened.importId, 2)
          return { first, halfway, after: (yield* w.dictionaries.pending(w.admin, {})).items[0]! }
        }),
      {
        read: () => {
          reads += 1
          return reads === 4 ? null : said('机构名称 | 等级', `机构 ${String(reads)} | 甲级`)
        },
        locate: () => said('机构名称 | 等级'),
      },
    )
    expect(result.first).toMatchObject({ _tag: 'TaskFailed' })
    expect(result.halfway.reading).toMatchObject({ state: 'reading', pagesRead: 3, pagesTotal: 4 })
    // the fourth once more, and none of the others
    expect(reads).toBe(5)
    expect(result.after).toMatchObject({ reading: null, rows: 4 })
  })

  it('say why nothing was made of them, and may be read again or taken away', async () => {
    const result = await inWorld(
      'bs-none',
      (w) =>
        Effect.gen(function* () {
          yield* w.open
          yield* w.manages(w.users.reviewer, w.units.south)
          const south = w.principal(w.users.reviewer)
          const { opened } = yield* handed(w, 1)
          const { importId } = opened
          yield* w.work(readSourceHandler, importId)
          const list = () =>
            Effect.map(w.dictionaries.pending(w.admin, {}), ({ items }) =>
              items.map(({ reading }) => reading),
            )
          const refused = yield* list()
          const due = (yield* w.dictionaries.overview(w.admin)).pending
          const theirs = [
            (yield* w.dictionaries.pending(south, {})).total,
            yield* refusalOf(w.dictionaries.dropImport(south, importId)),
          ]
          yield* w.dictionaries.readAgain(w.admin, importId)
          const again = yield* list()
          yield* w.dictionaries.dropImport(w.admin, importId)
          return {
            refused,
            due,
            theirs,
            again,
            left: yield* list(),
            gone: yield* refusalOf(w.dictionaries.dropImport(w.admin, importId)),
          }
        }),
      { read: () => said('这一页只有一段说明。'), locate: () => said('这一页只有一段说明。') },
    )
    expect(result.refused).toMatchObject([{ state: 'unreadable', reason: 'no-table' }])
    expect(result.due).toEqual({ all: 1, due: 1 })
    expect(result.theirs).toEqual([0, 'ACCESS_DENIED'])
    expect(result.again).toMatchObject([{ state: 'waiting', reason: null }])
    expect(result.left).toEqual([])
    expect(result.gone).toBe('ASSESSMENT_DICTIONARY_NOT_FOUND')
  })

  it('are refused where nobody here can read a picture', async () => {
    const result = await inWorld('bs-closed', (w) =>
      Effect.map(Effect.flip(w.listed(scan(1), '扫描件.pdf')), (error) => error),
    )
    expect(result).toMatchObject({
      _tag: 'ASSESSMENT_DICTIONARY_IMPORT_REFUSED',
      reason: 'scan',
    })
  })

  it('are looked at page by page beside the rows, by whoever keeps the dictionary', async () => {
    const result = await inWorld('bs-pages', (w) =>
      Effect.gen(function* () {
        yield* w.manages(w.users.reviewer, w.units.south)
        const south = w.principal(w.users.reviewer)
        const id = yield* w
          .listedAs(
            w.units.root,
            paper(['Harbour Clinic', 'Riverside Clinic', 'Mill Road Clinic']),
            'clinics.pdf',
          )
          .pipe(Effect.orElseSucceed(() => null))
        const listed = yield* w.listedAs(
          w.units.root,
          words('名称,等级\n澄州技术中心,甲级\n远江信息中心,乙级'),
          '名录.csv',
        )
        yield* w.issue(listed)
        const { current } = yield* w.dictionaries.detail(w.admin, listed)
        const theirs = yield* w.dictionaries.detail(south, listed)
        const file = current!.files[0]!.file!
        return {
          id,
          file,
          theirs: theirs.current!.files,
          source: yield* w.dictionaries.source(w.admin, listed, file.id),
          strange: yield* refusalOf(w.dictionaries.source(south, listed, file.id)),
          own: yield* w.dictionaries.sourcesAmong(w.admin, listed, [file.id, w.batchId]),
          others: yield* w.dictionaries.sourcesAmong(south, listed, [file.id]),
        }
      }),
    )
    expect(result.file).toMatchObject({ paged: false, read: false, size: expect.any(Number) })
    // what the file is called is no secret, and what is in it is its keepers' alone
    expect(result.theirs).toEqual([{ name: '名录.csv', file: null }])
    expect(result.source).toEqual({ fileName: '名录.csv', pages: [] })
    expect(result.strange).toBe('ASSESSMENT_DICTIONARY_NOT_FOUND')
    expect(result.own).toEqual([result.file.id])
    expect(result.others).toEqual([])
  })

  it('have their pages drawn once something was made of them', async () => {
    const result = await inWorld(
      'bs-drawn',
      (w) =>
        Effect.gen(function* () {
          yield* w.open
          const { opened } = yield* handed(w, 2)
          yield* w.work(readSourceHandler, opened.importId)
          const waits = yield* w.waiting(DRAW_SOURCE as never, opened.importId)
          yield* w.work(drawSourceHandler, opened.importId)
          const { items } = yield* w.dictionaries.pending(w.admin, {})
          const id = items[0]!.id
          const { draft } = yield* w.dictionaries.detail(w.admin, id)
          const source = yield* w.dictionaries.source(w.admin, id, draft!.files[0]!.file!.id)
          const pictures = source.pages.flatMap(({ pictureId }) => pictureId ?? [])
          return { waits, source, own: yield* w.dictionaries.sourcesAmong(w.admin, id, pictures) }
        }),
      {
        read: () => said('机构名称 | 等级', '澄州技术中心 | 甲级'),
        locate: () => said('机构名称 | 等级', '澄州技术中心 | 甲级'),
      },
    )
    expect(result.waits).toBe(true)
    expect(result.source.pages.map(({ number, lines }) => [number, lines[1]?.cells])).toEqual([
      [1, ['澄州技术中心', '甲级']],
      [2, ['澄州技术中心', '甲级']],
    ])
    expect(result.own).toHaveLength(2)
  })

  it('come out again as a workbook, a number as a number and words as they were written', async () => {
    const book = workbook({
      名录: [
        ['名称', '编号', '人数'],
        ['澄州技术中心', '0012', '1,200'],
        ['=SUM(A1)', '0047', '不详'],
      ],
    })
    const bytes = await inWorld('bs-book', (w) =>
      Effect.gen(function* () {
        const id = yield* w.listedAs(w.units.north, book, '名录.xlsx')
        const sheet = yield* w.sheetOf(id)
        yield* w.dictionaries.save(w.admin, id, {
          editionId: sheet.edition.id,
          revision: sheet.edition.revision,
          columns: sheet.columns.map((column) =>
            column.name === '人数' ? { ...column, kind: 'number' as const } : column,
          ),
          rows: [],
          removed: [],
          imports: [],
        })
        return (yield* w.dictionaries.workbook(w.admin, id, undefined)).bytes
      }),
    )
    const [sheet] = (await openWorkbook(bytes)).worksheets
    const cells = [1, 2, 3].map((row) =>
      [1, 2, 3].map((at) => cellText(sheet!.getRow(row).getCell(at), row)),
    )
    expect(cells).toEqual([
      ['名称', '编号', '人数'],
      ['澄州技术中心', '0012', '1200'],
      ['=SUM(A1)', '0047', '不详'],
    ])
    expect(sheet!.getRow(2).getCell(3).value).toBe(1200)
  })
})

describe('cells that were read in two ways', () => {
  const columns = ['名称', '等级'].map((name, at): Column => ({
    key: `c${String(at)}`,
    name,
    kind: 'text',
    prime: at === 0,
  }))
  const page = (number: number, lines: readonly (readonly string[])[], doubts: object[]) => ({
    number,
    width: 1,
    height: 1,
    lines: lines.map((cells) => ({ text: cells.join(' '), place: null, cells })),
    doubts: doubts as never,
  })
  const rows = [
    { c0: '澄州技术中心', c1: '甲级' },
    { c0: '远江信息中心', c1: '乙级' },
    { c0: '海湾职业中心', c1: '甲级' },
  ]

  it('are found in the row of the list their line became', () => {
    const offered = offeredIn(
      [
        page(
          1,
          [
            ['1', '澄州技术中心', '甲级'],
            ['2', '远江信息中心', '乙级'],
          ],
          [{ at: 1, before: '信息中心 ', after: '级', readings: ['乙', '己'] }],
        ),
        page(
          2,
          [['3', '海湾职业中心', '甲级']],
          [{ at: 0, before: '3 ', after: '湾职业中心 甲级'.slice(0, 8), readings: ['海', '河'] }],
        ),
      ],
      { columns, rows },
    )
    expect([...offered]).toEqual([
      [1, { c1: '己级' }],
      [2, { c0: '河湾职业中心' }],
    ])
  })

  it('are both the cells of a row between which the two readers do not agree', () => {
    const wide = [...columns, { ...columns[1]!, key: 'c2' }]
    const offered = offeredIn(
      [
        {
          ...page(
            1,
            [
              ['1', '澄州技术中心', '焊接', '甲级'],
              ['2', '远江信息中心', '', '乙级'],
            ],
            [],
          ),
          moved: [{ at: 1, cells: ['2', '远江信息中心', '乙级', ''] }],
        },
      ],
      {
        columns: wide,
        rows: [
          { c0: '澄州技术中心', c1: '焊接', c2: '甲级' },
          { c0: '远江信息中心', c1: '', c2: '乙级' },
        ],
      },
    )
    expect([...offered]).toEqual([[1, { c1: '乙级', c2: '' }]])
  })

  it('leave out the number of a page at the end of its last row', () => {
    const asked = (second: string) => [
      ...offeredIn(
        [
          page(
            1,
            [['1', '澄州技术中心', '甲级']],
            [{ at: 0, before: '中心 甲级', after: '', readings: ['', second] }],
          ),
        ],
        { columns, rows },
      ),
    ]
    expect(asked('- 3 -')).toEqual([])
    expect(asked('第 3 页')).toEqual([])
    // a figure of the row itself is still asked about
    expect(asked('2')).toEqual([[0, { c1: '甲级2' }]])
  })

  it('leave nothing to decide about where they are in no row', () => {
    const offered = offeredIn(
      [
        page(
          1,
          [['名称', '等级']],
          [{ at: 0, before: '', after: '称 等级', readings: ['名', '各'] }],
        ),
      ],
      { columns, rows },
    )
    expect([...offered]).toEqual([])
  })
})
