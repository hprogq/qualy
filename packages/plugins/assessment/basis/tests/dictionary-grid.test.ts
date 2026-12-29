import { describe, expect, it } from 'vitest'
import type { Column } from '../src/dictionaries/columns.ts'
import {
  blockOf,
  nextLine,
  one,
  partsOfBlock,
  placesOf,
} from '../src/client/dictionaries/grid/choice.ts'
import {
  drawnOn,
  filled,
  filledDown,
  pasted,
  textOf,
} from '../src/client/dictionaries/grid/commands.ts'
import {
  type Filter,
  heightsOf,
  keysIn,
  type Line,
  linesOf,
  WHOLE,
} from '../src/client/dictionaries/grid/view.ts'
import { findingsOf } from '../src/client/dictionaries/sheet/findings.ts'
import { blankRows, type Row, type Sheet } from '../src/client/dictionaries/sheet/state.ts'

// What is in sight of a list, which cells of it are chosen, and what is done
// to a block of them.

const COLUMNS: readonly Column[] = [
  { key: 'n', name: '名称', kind: 'text', prime: true },
  { key: 'l', name: '级别', kind: 'choice', prime: false, options: ['一级', '二级'] },
  { key: 'd', name: '截止', kind: 'date', prime: false },
]
const row = (key: string, position: number, n: string, l = '', d = ''): Row => {
  const cells = Object.fromEntries(Object.entries({ n, l, d }).filter(([, cell]) => cell !== ''))
  return { key, position, cells, was: cells }
}
const SHEET: Sheet = {
  columns: COLUMNS,
  rows: [
    row('a', 1, '晨星杯', '二级', '2027.3.8'),
    row('b', 2, '海湾赛', '', '2027-10-1'),
    row('c', 3, '晨星 杯', '二级', '2027-3-9'),
    row('d', 4, '远江赛', '一级', '不限'),
    row('e', 5, '北区赛', '一级', ''),
  ],
  imports: [],
}
const lines = (sheet: Sheet = SHEET, view: Partial<typeof WHOLE> = {}) => {
  const found = findingsOf(sheet)
  const whole = { ...WHOLE, ...view }
  return linesOf(
    sheet,
    keysIn(sheet, whole, found, 'zh-CN'),
    whole.filter === 'repeated' ? found.repeated : null,
    ({ cells }) => cells['n'] ?? '',
  )
}
const seen = (all: readonly Line[]) =>
  all.map((line) => ('row' in line ? `${String(line.number)} ${line.row.key}` : line.band))

describe('what is in sight of a list', () => {
  it('is all of it, or what was asked for with the numbers it has', () => {
    expect(seen(lines())).toEqual(['1 a', '2 b', '3 c', '4 d', '5 e'])
    expect(seen(lines(SHEET, { search: ' 赛' }))).toEqual(['2 b', '4 d', '5 e'])
    // a day is found as it is read, however it was written
    expect(seen(lines(SHEET, { search: '2027-03' }))).toEqual(['1 a', '3 c'])
    const ask = (filter: Filter, column: string | null = null) =>
      seen(lines(SHEET, { filter, column }))
    expect(ask('blank')).toEqual(['2 b', '5 e'])
    expect(ask('blank', 'd')).toEqual(['5 e'])
    expect(ask('odd')).toEqual(['4 d'])
    expect(ask('changed')).toEqual([])
  })

  it('stands in the order of a column, with nothing said at the end of either', () => {
    const by = (column: string, down: boolean) => seen(lines(SHEET, { sort: { column, down } }))
    expect(by('d', false)).toEqual(['1 a', '3 c', '2 b', '4 d', '5 e'])
    expect(by('d', true).slice(0, 1)).toEqual(['4 d'])
    // what is one of a few stands as somebody put them, and words by their alphabet
    expect(by('l', false)).toEqual(['4 d', '5 e', '1 a', '3 c', '2 b'])
    expect(by('l', true).at(-1)).toBe('2 b')
    expect(by('n', false)).toEqual(['5 e', '3 c', '1 a', '2 b', '4 d'])
  })

  it('is in groups where the key is there more than once, each with what it is', () => {
    const all = lines(SHEET, { filter: 'repeated' })
    expect(seen(all)).toEqual(['晨星杯', '1 a', '3 c'])
    expect(all[0]).toMatchObject({ many: 2, same: false })
    const { whole, topOf, at } = heightsOf(all)
    expect([whole, topOf(1), topOf(2), at(0), at(33), at(34), at(9_999)]).toEqual([
      108, 34, 71, 0, 0, 1, 2,
    ])
    expect(heightsOf(lines()).at(75)).toBe(2)
  })
})

describe('a block of cells', () => {
  it('is known by its corners, and by its rows whatever comes between them', () => {
    const all = lines(SHEET, { filter: 'repeated' })
    const places = placesOf(all)
    const choice = { from: { row: 'c', column: 'd' }, to: { row: 'a', column: 'l' } }
    const block = blockOf(choice, places, all, COLUMNS)!
    expect(block).toEqual({ top: 1, bottom: 2, left: 1, right: 2, at: { line: 2, column: 2 } })
    const rows = blockOf({ ...choice, whole: 'rows' }, places, all, COLUMNS)!
    expect([rows.left, rows.right]).toEqual([0, 2])
    const columns = blockOf({ ...choice, whole: 'columns' }, places, all, COLUMNS)!
    expect(partsOfBlock(columns, all, COLUMNS).rows.map(({ key }) => key)).toEqual(['a', 'c'])
    // one whose row is gone is none
    expect(blockOf(one({ row: 'zz', column: 'd' }), places, all, COLUMNS)).toBeNull()
    expect([nextLine(all, 2, -1), nextLine(all, 1, -1), nextLine(all, 1, 5)]).toEqual([1, null, 2])
  })

  it('is filled, emptied, filled down and drawn on', () => {
    const [a, b, c, d] = SHEET.rows as [Row, Row, Row, Row]
    const level = [COLUMNS[1]!]
    const levels = ({ rows }: Sheet) => rows.map(({ cells }) => cells['l'] ?? '')
    expect(levels(filled(SHEET, [b, c], level, '三级'))).toEqual([
      '二级',
      '三级',
      '三级',
      '一级',
      '一级',
    ])
    expect(levels(filled(SHEET, [a, b], level, ''))).toEqual(['', '', '二级', '一级', '一级'])
    expect(levels(filledDown(SHEET, [a, b, c, d], level))).toEqual([
      '二级',
      '二级',
      '二级',
      '二级',
      '一级',
    ])
    const drawn = (from: readonly Row[], to: readonly Row[], up = false) =>
      [...drawnOn(from, to, level, up)].map(([key, cells]) => `${key}:${cells['l'] ?? ''}`)
    expect(drawn([a, b], [c, d, SHEET.rows[4]!])).toEqual(['c:二级', 'd:', 'e:二级'])
    // going up, the pattern ends at the block
    expect(drawn([c, d], [a, b], true)).toEqual(['a:二级', 'b:一级'])
    expect(drawn([c, d], [b], true)).toEqual(['b:一级'])
  })

  it('is copied as tables are', () => {
    const odd = { ...SHEET.rows[0]!, cells: { n: '甲\n"乙"', l: '一级' } }
    expect(textOf([odd, SHEET.rows[1]!], COLUMNS)).toBe('"甲\n""乙"""\t一级\t\n海湾赛\t\t2027-10-1')
  })
})

describe('what is pasted', () => {
  const nameOf = (number: number) => `列 ${String(number)}`
  const paste = (
    block: readonly (readonly string[])[],
    more: Partial<Parameters<typeof pasted>[1]> = {},
    sheet = SHEET,
  ) =>
    pasted(sheet, {
      block,
      rows: sheet.rows,
      columns: [sheet.columns[0]!],
      chosen: 1,
      nameOf,
      adds: true,
      ...more,
    })

  it('goes over what is there, and on into new rows and columns', () => {
    const { sheet, keys, columns, left } = paste(
      [
        ['甲', '三级', '2028-1-1', '备注一'],
        ['乙', '', ''],
        ['丙', '一级'],
      ],
      { rows: SHEET.rows.slice(3) },
    )
    expect(sheet.rows.map(({ cells }) => cells['n'])).toEqual([
      '晨星杯',
      '海湾赛',
      '晨星 杯',
      '甲',
      '乙',
      '丙',
    ])
    expect(sheet.rows[4]!.cells).toEqual({ n: '乙' })
    expect(sheet.columns.at(-1)).toMatchObject({ name: '列 4', kind: 'text' })
    expect(sheet.columns[1]!.options).toEqual(['一级', '二级', '三级'])
    expect([keys.length, columns.length, left]).toEqual([3, 4, 0])
  })

  it('goes into each of the chosen cells where it is one word', () => {
    const { sheet } = paste([['一级']], { columns: [COLUMNS[1]!], chosen: 3 })
    expect(sheet.rows.map(({ cells }) => cells['l'] ?? '')).toEqual([
      '一级',
      '一级',
      '一级',
      '一级',
      '一级',
    ])
  })

  it('is the list itself where there is none yet, with the names of its columns', () => {
    const empty: Sheet = {
      columns: [{ key: 'x', name: '列 1', kind: 'text', prime: true }],
      rows: blankRows(5),
      imports: [],
    }
    const { sheet } = paste(
      [
        ['序号', '机构', '所在地区'],
        ['1', '甲中心', '东区'],
        ['2', '乙中心', '西区'],
        ['3', '丙中心', '东区'],
      ],
      { columns: empty.columns },
      empty,
    )
    expect(sheet.columns.map(({ name, prime }) => [name, prime])).toEqual([
      ['机构', true],
      ['所在地区', false],
    ])
    expect(sheet.rows).toHaveLength(3)
    // where no row names them, they are called by their places
    const bare = paste(
      [
        ['甲中心', '东区'],
        ['乙中心', '东区'],
        ['丙中心', '东区'],
      ],
      { columns: empty.columns },
      empty,
    )
    expect(bare.sheet.columns.map(({ name }) => name)).toEqual(['列 1', '列 2'])
    expect(bare.sheet.rows).toHaveLength(3)
  })

  it('adds nothing where only some of the rows are in sight', () => {
    const { sheet, left } = paste([['甲'], ['乙'], ['丙']], {
      rows: SHEET.rows.slice(4),
      adds: false,
    })
    expect(sheet.rows).toHaveLength(5)
    expect(left).toBe(2)
  })
})
