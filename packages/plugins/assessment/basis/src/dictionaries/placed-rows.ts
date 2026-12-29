import type { Place } from '@qualy/plugin-documents/document'
import type { ReadLine } from '../charters/scans.ts'

// The rows of a table out of its cells and where they stand.
//
// A reader who is asked for a row to a line writes one, or each of its cells
// on a line of its own, and may do the one on this page and the other on the
// next. Where the cells stand says what is a row all the same: those beside
// each other, however askew the page lies, in the columns all of them share.

interface Cell {
  readonly text: string
  readonly place: Place
}

/** as many rows of several cells make a table; fewer are words that stand beside each other */
const ROWS_LEAST = 3
/** and so much of what stands on the page has to be in them */
const MOST = 0.6
/** how far down a page goes for as much across, where the scanner took it askew: two degrees and more */
const SLOPES = Array.from({ length: 61 }, (_, n) => (n - 30) / 1_000)
/** as much of a line's height as two cells of one row may stand apart */
const BESIDE = 0.55
/** and as much as a cell that goes on in another line is under the line before */
const GOES_ON = 1.4
/** in so few of the rows something may reach over from one column into the next */
const OVER = 0.04

const middle = ([l, t, r, b]: Place): readonly [x: number, y: number] => [(l + r) / 2, (t + b) / 2]
const median = (all: readonly number[]): number =>
  all.toSorted((a, b) => a - b)[Math.floor(all.length / 2)] ?? 0
const around = (places: readonly Place[]): Place => [
  Math.min(...places.map(([l]) => l)),
  Math.min(...places.map(([, t]) => t)),
  Math.max(...places.map(([, , r]) => r)),
  Math.max(...places.map(([, , , b]) => b)),
]

interface Row {
  readonly cells: readonly Cell[]
  /** how far down it stands, once the page is straight */
  readonly at: number
}

/** cells beside each other on a page that lies as askew as that, from the top down */
const rowsAt = (cells: readonly Cell[], slope: number, height: number) => {
  const straight = cells
    .map((cell) => {
      const [x, y] = middle(cell.place)
      return { cell, y: y - slope * x }
    })
    .toSorted((a, b) => a.y - b.y)
  const rows: { cells: Cell[]; at: number }[] = []
  let spread = 0
  for (const { cell, y } of straight) {
    const last = rows.at(-1)
    if (last === undefined || y - last.at > height * BESIDE) {
      rows.push({ cells: [cell], at: y })
      continue
    }
    spread += Math.abs(y - last.at)
    last.at += (y - last.at) / (last.cells.length + 1)
    last.cells.push(cell)
  }
  return { rows, spread }
}

/** the rows of a page made straight: as few of them as there may be, and as even */
const straightened = (cells: readonly Cell[], height: number): readonly Row[] => {
  let best = rowsAt(cells, 0, height)
  for (const slope of SLOPES) {
    const one = rowsAt(cells, slope, height)
    const fewer = one.rows.length - best.rows.length
    if (fewer < 0 || (fewer === 0 && one.spread < best.spread)) best = one
  }
  return best.rows.map(({ cells: own, at }) => ({
    at,
    cells: own.toSorted((a, b) => a.place[0] - b.place[0]),
  }))
}

type Column = readonly [from: number, to: number]

/** what the rows have in common across the page: where hardly any of them has anything is between two */
const columnsOf = (rows: readonly Row[]): readonly Column[] => {
  const covered = Array.from({ length: 1_001 }, () => 0)
  for (const { cells } of rows) {
    for (const { place } of cells) {
      for (let x = Math.max(0, Math.round(place[0])); x <= Math.min(1_000, place[2]); x += 1) {
        covered[x]! += 1
      }
    }
  }
  const least = Math.floor(rows.length * OVER)
  const columns: [number, number][] = []
  covered.forEach((many, x) => {
    if (many <= least) return
    const last = columns.at(-1)
    if (last !== undefined && last[1] === x - 1) last[1] = x
    else columns.push([x, x])
  })
  return columns
}

const shared = ([from, to]: Column, [l, , r]: Place) =>
  Math.max(0, Math.min(to, r) - Math.max(from, l))
/** the column a cell stands in: the one it has most in common with */
const columnFor = (columns: readonly Column[], place: Place): number => {
  const widths = columns.map((column) => shared(column, place))
  const most = Math.max(...widths)
  if (most > 0) return widths.indexOf(most)
  const [x] = middle(place)
  const away = columns.map(([from, to]) => Math.min(Math.abs(x - from), Math.abs(x - to)))
  return away.indexOf(Math.min(...away))
}
/** two cells that say they stand in the same place, which no two do */
const onEachOther = (cells: readonly Cell[]): boolean =>
  cells.some(({ place: [l, t, r, b] }, n) =>
    cells.slice(n + 1).some(({ place: [l2, t2, r2, b2] }) => {
      const both =
        Math.max(0, Math.min(r, r2) - Math.max(l, l2)) *
        Math.max(0, Math.min(b, b2) - Math.max(t, t2))
      return both > Math.min((r - l) * (b - t), (r2 - l2) * (b2 - t2)) / 2
    }),
  )
/** it stands over several of the columns, as a heading does */
const spans = (columns: readonly Column[], place: Place): boolean =>
  columns.filter((column) => shared(column, place) > (column[1] - column[0]) * 0.4).length > 1

/**
 * The lines of a page with the cells of a table as rows of it, each a line
 * with strokes between its cells. A page whose rows are lines already, and one
 * that is no table, stay as they were read.
 */
export const inRows = (lines: readonly ReadLine[]): readonly ReadLine[] => {
  if (lines.filter(({ text }) => text.includes('|')).length > 1) return lines
  const cells = lines.flatMap(({ text, place }): Cell[] =>
    place === null || text.trim() === '' ? [] : [{ text: text.trim(), place }],
  )
  if (cells.length < ROWS_LEAST * 2 || cells.length < lines.length * MOST) return lines
  const height = median(cells.map(({ place }) => place[3] - place[1]))
  const rows = straightened(cells, height)
  const several = rows.filter((row) => row.cells.length > 1)
  const held = several.reduce((sum, row) => sum + row.cells.length, 0)
  if (several.length < ROWS_LEAST || held < cells.length * MOST) return lines
  const columns = columnsOf(several)
  if (columns.length < 2) return lines

  const [first, last] = [rows.indexOf(several[0]!), rows.indexOf(several.at(-1)!)]
  const table = new Map<Row, string[][]>(
    several.map((row) => {
      const filled = columns.map((): string[] => [])
      // one that was written down in the place of another is still between its neighbours
      const inOrder = row.cells.length === columns.length && onEachOther(row.cells)
      row.cells.forEach(({ text, place }, n) =>
        filled[inOrder ? n : columnFor(columns, place)]!.push(text),
      )
      return [row, filled]
    }),
  )
  const places = new Map<Row, Place[]>(
    several.map((row) => [row, row.cells.map(({ place }) => place)]),
  )
  const alone: { readonly at: number; readonly line: ReadLine }[] = []
  rows.forEach((row, n) => {
    if (table.has(row)) return
    const [cell] = row.cells
    if (cell === undefined) return
    const inside = n > first && n < last + 2 && !spans(columns, cell.place)
    // a cell that goes on under itself, or begins over the middle of its row
    const near = inside
      ? several
          .map((one) => ({ one, away: Math.abs(one.at - row.at) }))
          .filter(({ away }) => away < height * GOES_ON)
          .toSorted((a, b) => a.away - b.away)[0]?.one
      : undefined
    if (near !== undefined) {
      const own = table.get(near)![columnFor(columns, cell.place)]!
      if (row.at < near.at) own.unshift(cell.text)
      else own.push(cell.text)
      places.get(near)!.push(cell.place)
      return
    }
    if (inside && n < last) {
      const filled = columns.map((): string[] => [])
      filled[columnFor(columns, cell.place)]!.push(cell.text)
      table.set(row, filled)
      places.set(row, [cell.place])
      return
    }
    alone.push({ at: row.at, line: { text: cell.text, place: cell.place } })
  })
  return [
    ...alone,
    ...[...table].map(([row, filled]) => ({
      at: row.at,
      line: {
        text: filled.map((own) => own.join('')).join(' | '),
        place: around(places.get(row)!),
      },
    })),
  ]
    .toSorted((a, b) => a.at - b.at)
    .map(({ line }) => line)
}
