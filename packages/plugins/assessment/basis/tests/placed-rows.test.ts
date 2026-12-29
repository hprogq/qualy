import { describe, expect, it } from 'vitest'
import type { ReadLine } from '../src/charters/scans.ts'
import { inRows } from '../src/dictionaries/placed-rows.ts'

// Rows of a table out of its cells and where they stand on a page.

const COLUMNS = [100, 190, 530, 670, 765]
const WIDTHS = [20, 140, 60, 30, 60]
const HEADS = ['序号', '机构名称', '类别', '等级', '有效期至']
const rowOf = (n: number) => [
  String(n),
  `澄州第${String(n)}培训中心`,
  n % 2 === 0 ? '焊接' : '信息技术',
  n % 3 === 0 ? '甲级' : '乙级',
  `20${String(27 + (n % 3))}年6月`,
]

/** every cell on a line of its own, on a page that lies as askew as that */
const loose = (rows: readonly (readonly string[])[], slope = 0): readonly ReadLine[] =>
  rows.flatMap((cells, down) =>
    cells.flatMap((text, at): ReadLine[] => {
      if (text === '') return []
      const [l, top] = [COLUMNS[at]!, 130 + down * 21 + slope * COLUMNS[at]!]
      return [{ text, place: [l, Math.round(top), l + WIDTHS[at]!, Math.round(top + 12)] }]
    }),
  )
const cellsOf = (lines: readonly ReadLine[]) =>
  lines.map(({ text }) => text.split('|').map((cell) => cell.trim()))

describe('cells that were read one by one', () => {
  const rows = [HEADS, ...Array.from({ length: 12 }, (_, n) => rowOf(n + 1))]

  it('are rows again by where they stand, however askew the page lies', () => {
    for (const slope of [0, 0.009, -0.012, 0.024]) {
      expect(cellsOf(inRows(loose(rows, slope)))).toEqual(rows)
    }
  })

  it('leave what stands over the table and under it by itself, and in its place', () => {
    const title: ReadLine = { text: '机构名录（2027）', place: [330, 85, 660, 110] }
    const foot: ReadLine = { text: '- 1 -', place: [480, 930, 520, 942] }
    const lines = inRows([foot, ...loose(rows), title])
    expect(lines[0]).toEqual(title)
    expect(lines.at(-1)).toEqual(foot)
    expect(lines).toHaveLength(rows.length + 2)
    // a row stands where all of its cells do
    expect(lines[1]!.place).toEqual([100, 130, 825, 142])
  })

  it('keep a cell that is empty empty', () => {
    const some = rows.map((row, n) => (n === 4 ? row.with(2, '') : row))
    expect(cellsOf(inRows(loose(some)))).toEqual(some)
  })

  it('stay in their order where one was written down in the place of another', () => {
    const lines = loose(rows).map((line) =>
      // the kind in the head of the table, at the place of the grade beside it
      line.text === '类别' ? { ...line, place: [670, 130, 700, 142] as const } : line,
    )
    expect(cellsOf(inRows(lines))).toEqual(rows)
  })

  it('are one where a cell goes on under itself', () => {
    const lines: readonly ReadLine[] = [
      ...loose(rows.slice(0, 6)),
      // the name of the fifth goes on in a second line, close under the first
      {
        text: '（东区）',
        place: [190, 130 + 5 * 21 + 13, 250, 130 + 5 * 21 + 25],
      } satisfies ReadLine,
      ...loose(rows.slice(6)).map(({ text, place }): ReadLine => {
        const [l, t, r, b] = place!
        return { text, place: [l, t + 6 * 21 + 14, r, b + 6 * 21 + 14] }
      }),
    ]
    const found = cellsOf(inRows(lines))
    expect(found).toHaveLength(rows.length)
    expect(found[5]![1]).toBe(`${rows[5]![1]!}（东区）`)
  })
})

describe('a page that needs none of it', () => {
  it('stays as it was read where its rows are lines already', () => {
    const lines: readonly ReadLine[] = [
      { text: '1|澄州培训中心|甲级', place: [80, 90, 900, 110] },
      { text: '2|远江培训中心|乙级', place: [80, 112, 900, 132] },
    ]
    expect(inRows(lines)).toBe(lines)
  })

  it('stays as it was read where it is lines of words under each other', () => {
    const lines = Array.from({ length: 20 }, (_, n): ReadLine => ({
      text: `第${String(n + 1)}条 说明文字从左边写到右边。`,
      place: [100, 100 + n * 24, 890, 116 + n * 24],
    }))
    expect(inRows(lines)).toBe(lines)
  })
})
