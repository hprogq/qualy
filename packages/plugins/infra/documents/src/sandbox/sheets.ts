import type { Opened, Piece, Remark } from '../document.ts'
import { archiveOf } from './archive.ts'
import { targetsOf } from './office.ts'
import { allOf, childOf, childrenOf, elementsOf, wordsIn, type Element } from './xml.ts'

// Workbooks as the tables they show. What a cell shows is not always what is
// in it: a day is a number of days, a share is a fraction, and what is
// worked out has whatever it came to when the file was last saved.

/** longer than this it is a database, and nobody reads it row by row */
const MOST_CELLS = 400_000

/** the formats every program knows by number and writes nowhere */
const DAYS = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 36, 50, 51, 52, 53, 54, 57, 58])
const HOURS = new Set([18, 19, 20, 21, 32, 33, 34, 35, 45, 46, 47, 55, 56])
const SHARES = new Set([9, 10])

type Shown = 'plain' | 'day' | 'hour' | 'share'

const shownAs = (id: number, code: string | undefined): Shown => {
  if (code === undefined) {
    return DAYS.has(id) ? 'day' : HOURS.has(id) ? 'hour' : SHARES.has(id) ? 'share' : 'plain'
  }
  // words in a format are written out, and colours and conditions are no part of it
  const bare = code.replace(/"[^"]*"|\\.|\[[^\]]*\]/gu, '')
  if (/[yd]|m(?!m?:)/iu.test(bare) && /[yd]/iu.test(bare)) return 'day'
  if (/[hs]/iu.test(bare)) return 'hour'
  return bare.includes('%') ? 'share' : 'plain'
}

const DAY = 24 * 60 * 60 * 1000
/** the day the count begins at, two days early for a leap year there never was */
const SINCE = Date.UTC(1899, 11, 30)

const two = (value: number) => String(value).padStart(2, '0')

const said = (value: string, shown: Shown, later: boolean): string => {
  const number = Number(value)
  if (value === '' || !Number.isFinite(number)) return value
  if (shown === 'share') return `${String(Number((number * 100).toFixed(6)))}%`
  if (shown === 'day' || shown === 'hour') {
    const moment = new Date(SINCE + Math.round(((later ? 1462 : 0) + number) * DAY))
    const time = `${two(moment.getUTCHours())}:${two(moment.getUTCMinutes())}`
    if (shown === 'hour' && number < 1) return time
    const day = `${String(moment.getUTCFullYear())}-${two(moment.getUTCMonth() + 1)}-${two(moment.getUTCDate())}`
    return number % 1 === 0 ? day : `${day} ${time}`
  }
  // what a fraction leaves behind when it is written in tens
  return String(Number(number.toPrecision(15)))
}

/** B12 as the second column of the twelfth row, each from 0 */
const seatOf = (name: string): readonly [column: number, row: number] => {
  const [, letters = 'A', digits = '1'] = /^([A-Z]+)(\d+)$/u.exec(name) ?? []
  const column = [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0)
  return [column - 1, Number(digits) - 1]
}

const textOf = (element: Element): string =>
  // how a word is read stands beside it and is not said
  childrenOf(element)
    .filter(({ name }) => name === 't' || name === 'r')
    .map((one) => (one.name === 't' ? wordsIn(one) : wordsIn(childOf(one, 't'))))
    .join('')

export const openSheets = (file: Uint8Array): Opened => {
  const archive = archiveOf(file)
  const remarks = new Set<Remark>()
  const book = elementsOf(archive.text('xl/workbook.xml'))
  const sheets = allOf(book, 'sheet')
  if (sheets.length === 0) return { _tag: 'broken' }
  const later = allOf(book, 'workbookPr')[0]?.attributes['date1904'] === '1'
  const places = targetsOf(archive, 'xl/workbook.xml')
  const strings = allOf(elementsOf(archive.text('xl/sharedStrings.xml')), 'si').map(textOf)
  const styles = elementsOf(archive.text('xl/styles.xml'))
  const codes = new Map(
    allOf(styles, 'numFmt').map(({ attributes }) => [
      Number(attributes['numFmtId']),
      attributes['formatCode'] ?? '',
    ]),
  )
  const formats = childrenOf(allOf(styles, 'cellXfs')[0]).map(({ attributes }) => {
    const id = Number(attributes['numFmtId'] ?? 0)
    return shownAs(id, codes.get(id))
  })

  const pieces: Piece[] = []
  const shown = sheets.filter(({ attributes }) => (attributes['state'] ?? 'visible') === 'visible')
  if (shown.length < sheets.length) remarks.add('hidden-parts-left-out')
  let cells = 0
  for (const [n, sheet] of shown.entries()) {
    const part = places.get(sheet.attributes['r:id'] ?? '')
    const [page] = part === undefined ? [] : elementsOf(archive.text(part))
    if (page === undefined) continue
    const { rows, hidden, many } = rowsOf(page, { strings, formats, later })
    cells += many
    if (cells > MOST_CELLS) return { _tag: 'tooLong' }
    if (hidden) remarks.add('hidden-parts-left-out')
    let at = 0
    const add = (piece: Omit<Piece, 'part' | 'at'>) => {
      at += 1
      pieces.push({ part: n + 1, at, ...piece })
    }
    if (shown.length > 1 && rows.length > 0) {
      add({ text: (sheet.attributes['name'] ?? '').trim(), level: 1 })
    }
    // what stands alone over a table or under it is said about it; between its
    // rows it is one of them
    const alone = rows.map((row) => new Set(row.filter((cell) => cell !== '')).size === 1)
    const [first, last] = [alone.indexOf(false), alone.lastIndexOf(false)]
    for (const [r, row] of rows.entries()) {
      if (first === -1 || r < first || r > last) add({ text: row.find((cell) => cell !== '')! })
      else if (r === first) add({ text: '', rows: rows.slice(first, last + 1) })
    }
  }
  return { _tag: 'flow', pieces, remarks: [...remarks] }
}

const rowsOf = (
  page: Element,
  {
    strings,
    formats,
    later,
  }: {
    readonly strings: readonly string[]
    readonly formats: readonly Shown[]
    readonly later: boolean
  },
) => {
  const grid = new Map<number, Map<number, string>>()
  const passed = new Set<number>()
  let hidden = false
  let many = 0
  let below = 0
  const away = new Set(
    allOf([page], 'col').flatMap(({ attributes }) => {
      if (attributes['hidden'] !== '1') return []
      const [from, to] = [Number(attributes['min']), Number(attributes['max'])]
      return Array.from({ length: Math.min(to - from + 1, 1_000) }, (_, k) => from - 1 + k)
    }),
  )
  for (const row of childrenOf(childOf(page, 'sheetData'))) {
    const at = row.attributes['r'] ? Number(row.attributes['r']) - 1 : below
    below = at + 1
    if (row.attributes['hidden'] === '1') {
      passed.add(at)
      hidden = true
      continue
    }
    let next = 0
    for (const cell of childrenOf(row)) {
      const [column] = cell.attributes['r'] ? seatOf(cell.attributes['r']) : [next]
      next = column + 1
      const value = wordsIn(childOf(cell, 'v'))
      const kind = cell.attributes['t']
      const words =
        kind === 's'
          ? (strings[Number(value)] ?? '')
          : kind === 'inlineStr'
            ? textOf(childOf(cell, 'is') ?? cell)
            : kind === 'str' || kind === 'e' || kind === 'd'
              ? value
              : kind === 'b'
                ? value === '1'
                  ? 'TRUE'
                  : 'FALSE'
                : said(value, formats[Number(cell.attributes['s'] ?? 0)] ?? 'plain', later)
      if (words.trim() === '') continue
      if (away.has(column)) {
        hidden = true
        continue
      }
      many += 1
      grid.set(at, (grid.get(at) ?? new Map<number, string>()).set(column, words.trim()))
    }
  }
  // a cell that spans several stands in each of them
  for (const { attributes } of allOf([page], 'mergeCell')) {
    const [from, to = from] = (attributes['ref'] ?? '').split(':')
    const [[left, top], [right, bottom]] = [seatOf(from ?? ''), seatOf(to ?? '')]
    const words = grid.get(top)?.get(left)
    if (words === undefined || (right - left + 1) * (bottom - top + 1) > 10_000) continue
    for (let r = top; r <= bottom; r++) {
      if (passed.has(r)) continue
      for (let c = left; c <= right; c++) {
        if (away.has(c)) continue
        grid.set(r, (grid.get(r) ?? new Map<number, string>()).set(c, words))
      }
    }
  }
  const used = [...new Set([...grid.values()].flatMap((row) => [...row.keys()]))].toSorted(
    (a, b) => a - b,
  )
  const rows = [...grid]
    .toSorted(([a], [b]) => a - b)
    .map(([, row]) => used.map((column) => row.get(column) ?? ''))
  return { rows, hidden, many }
}
