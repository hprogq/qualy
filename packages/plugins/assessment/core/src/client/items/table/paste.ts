import { isAmount } from '../../../scoring/amount.ts'

// Reading a table somebody copied out of a document.
//
// Rules are written in Word and kept in Excel, so the table a question is
// scored by nearly always exists already. What arrives is a block of cells
// with nothing said about them; what is wanted is which words are names,
// which are conditions, and which cells are amounts. Merged cells, a heading
// over the columns, a running number in front and a remark behind are all
// ordinary in such tables, so each of them is read for what it is.
//
// Nothing is made up. A cell that should be an amount and is not one is
// carried over as it was written, for whoever pasted it to put right, and a
// block that is no such table is refused rather than guessed at.

/** cells as they were copied, a row at a time */
export type Block = readonly (readonly string[])[]

/** a whole table as it was read: what it asks, and the amount for every answer */
export interface Reading {
  readonly axes: readonly { readonly title: string; readonly labels: readonly string[] }[]
  readonly amounts: readonly (readonly string[])[]
  /** whether the block named its conditions or its columns, or was rows alone */
  readonly headed: boolean
  /** columns that said nothing about an amount and were left behind, by their headings */
  readonly leftOut: readonly string[]
}

// ---- cells --------------------------------------------------------------

const plain = (text: string): string =>
  text
    .normalize('NFKC')
    .replaceAll(/[\u2010-\u2015\u2212]/g, '-')
    .replaceAll(/\s+/g, ' ')
    .trim()

/**
 * One cell read as an amount, or null where it is not one.
 *
 * A plus sign, digits as wide as the letters beside them and a unit behind,
 * with or without what it is counted per, all belong to plain numbers.
 * `unit` is what an amount is counted in, in the words of the page.
 */
export const amountIn = (cell: string, unit: string): string | null => {
  const words = plain(cell)
  const said = /^([+-]?)\s*(\d+(?:\.\d+)?|\.\d+)\s*(.*)$/.exec(words)
  if (said === null) return null
  const [, sign, digits, behind] = said
  const counted = behind!.split('/')[0]!.trim()
  if (behind !== '' && counted.toLowerCase() !== unit.toLowerCase()) return null
  const amount = `${sign === '-' ? '-' : ''}${digits!.startsWith('.') ? '0' : ''}${digits}`
  return isAmount(amount) ? amount : null
}

/** a cell where an amount belongs: the amount, nothing for a dash, or the words as they were */
export const amountOrWords = (cell: string, unit: string): string => {
  const words = plain(cell)
  return amountIn(cell, unit) ?? (/^[-/\\]*$/.test(words) ? '' : words)
}

// ---- blocks -------------------------------------------------------------

/**
 * Text cells the way a sheet puts them on the clipboard: tabs between them, a
 * line for each row, and quotes around a cell that holds either.
 */
export const blockOfText = (text: string): Block => {
  const rows: string[][] = [[]]
  let cell = ''
  let quoted = false
  const source = text.replaceAll(/\r\n?/g, '\n').replace(/\n+$/, '')
  for (let at = 0; at < source.length; at += 1) {
    const sign = source[at]!
    if (quoted) {
      if (sign !== '"') cell += sign
      else if (source[at + 1] === '"') {
        cell += '"'
        at += 1
      } else quoted = false
    } else if (sign === '"' && cell === '') quoted = true
    else if (sign === '\t' || sign === '\n') {
      rows.at(-1)!.push(cell)
      cell = ''
      if (sign === '\n') rows.push([])
    } else cell += sign
  }
  rows.at(-1)!.push(cell)
  return rows
}

/** every row as wide as the widest, and no blank rows or columns around or between */
const squared = (block: Block): string[][] => {
  const width = Math.max(0, ...block.map((row) => row.length))
  const rows = block
    .map((row) => Array.from({ length: width }, (_, at) => (row[at] ?? '').trim()))
    .filter((row) => row.some((cell) => cell !== ''))
  const kept = Array.from({ length: width }, (_, at) => at).filter((at) =>
    rows.some((row) => row[at] !== ''),
  )
  return rows.map((row) => kept.map((at) => row[at]!))
}

// ---- tables -------------------------------------------------------------

const distinct = (words: readonly string[]): readonly string[] => [...new Set(words)]

/** names one beside the other as one name, each word of them once */
const joined = (words: readonly string[]): string =>
  distinct(words.filter((one) => one !== '')).join(' ')

/** a run of cells that is one heading: said once with nothing after it, or the same throughout */
const oneHeading = (cells: readonly string[]): string | null => {
  const [first, ...rest] = cells
  return first !== undefined && rest.every((one) => one === '' || one === first) ? first : null
}

/** a merged cell that only the first of its places carries, said in all of them */
const carried = (cells: readonly string[]): readonly string[] => {
  let last = ''
  return cells.map((cell) => {
    if (cell !== '') last = cell
    return last
  })
}

/** a line merged from edge to edge, which is a remark and no row of the table */
const remark = (row: readonly string[]): boolean =>
  row[0] !== '' && row.every((cell) => cell === row[0])

/**
 * Two conditions written one under the other, as a table across, or null
 * where most of that table would have nothing in it: then the second column
 * only goes into detail about the first, and the two are one condition.
 */
const crossed = (
  downwards: readonly string[],
  across: readonly string[],
  amounts: readonly string[],
): (Pick<Reading, 'amounts'> & { rows: readonly string[]; columns: readonly string[] }) | null => {
  const rows = distinct(downwards)
  const columns = distinct(across)
  const pairs = new Map(amounts.map((one, at) => [`${downwards[at]}\n${across[at]}`, one]))
  if (rows.length < 2 || columns.length < 2 || pairs.size !== amounts.length) return null
  if (pairs.size < rows.length * columns.length * 0.6) return null
  return {
    rows,
    columns,
    amounts: rows.map((row) => columns.map((column) => pairs.get(`${row}\n${column}`) ?? '')),
  }
}

/** the block as a score table, or null where it is not one */
export const readTable = (block: Block, unit: string): Reading | null => {
  let rows = squared(block)
  let width = rows[0]?.length ?? 0
  const amountAt = (cell: string | undefined) => amountIn(cell ?? '', unit)
  const headed = () => {
    const first = rows.findIndex((row) => row.slice(1).some((cell) => amountAt(cell) !== null))
    return first === -1 ? rows.length : first
  }
  // the table's own title, merged across the whole of it
  while (headed() > 1 && oneHeading(rows[0]!) !== null && rows[0]![0] !== '') rows = rows.slice(1)
  // a running number in front says nothing the row does not
  const numbered = rows.slice(headed()).map((row) => row[0])
  if (
    width > 2 &&
    numbered.length > 1 &&
    numbered.every((cell, at) => cell === String(at + 1)) &&
    rows.slice(headed()).every((row) => amountAt(row[1]) === null)
  ) {
    rows = rows.map((row) => row.slice(1))
    width -= 1
  }
  const heads = rows.slice(0, headed())
  const body = rows.slice(headed()).filter((row) => !remark(row))
  if (body.length === 0 || width < 2) return null

  const holds = (column: number) => body.some((row) => amountAt(row[column]) !== null)
  const silent = (column: number) => body.every((row) => amountOrWords(row[column]!, unit) === '')
  const columns = Array.from({ length: width }, (_, at) => at)
  const holding = columns.filter((column) => column > 0 && holds(column))
  const [first] = holding
  if (first === undefined) return null
  const names = columns.slice(0, first)
  // a column with a heading and nothing under it is one still to be filled
  // in, where the table has several of them; beside a single one it is a
  // remark nobody made
  const priced =
    holding.length === 1
      ? holding
      : columns.filter((column) => holding.includes(column) || (column > first && silent(column)))
  const leftOut = columns
    .filter((column) => column > first && !priced.includes(column) && !silent(column))
    .map((column) => heads.at(-1)?.[column] ?? '')

  const headOf = (column: number) => heads.findLast((row) => row[column] !== '')?.[column] ?? ''
  const amounts = body.map((row) => priced.map((column) => amountOrWords(row[column]!, unit)))
  const down = names.map((column) => carried(body.map((row) => row[column]!)))
  const labels = body.map((_, row) => joined(down.map((column) => column[row]!)))
  const title = joined(names.map(headOf))

  if (priced.length === 1) {
    const prices = amounts.map((row) => row[0]!)
    const table =
      names.length > 1
        ? crossed(
            body.map((_, row) => joined(down.slice(0, -1).map((column) => column[row]!))),
            down.at(-1)!,
            prices,
          )
        : null
    return table === null
      ? { axes: [{ title, labels }], amounts, headed: heads.length > 0, leftOut }
      : {
          axes: [
            { title: joined(names.slice(0, -1).map(headOf)), labels: table.rows },
            { title: headOf(names.at(-1)!), labels: table.columns },
          ],
          amounts: table.amounts,
          headed: heads.length > 0,
          leftOut,
        }
  }

  const said = heads.map((row, at) => {
    const cells = priced.map((column) => row[column]!)
    return at < heads.length - 1 ? carried(cells) : cells
  })
  // one row of names lying on its side: the amounts under them
  if (
    body.length === 1 &&
    said.length === 1 &&
    (labels[0] === '' || labels[0]!.toLowerCase().includes(unit.toLowerCase()))
  ) {
    return {
      axes: [{ title, labels: said[0]! }],
      amounts: amounts[0]!.map((amount) => [amount]),
      headed: true,
      leftOut,
    }
  }
  const above = said.slice(0, -1)
  const over =
    above.length > 0
      ? oneHeading(priced.map((_, at) => joined(above.map((row) => row[at]!))))
      : null
  // a corner that names both ways, the rows' name first
  const corner = title.split(/\s*[\\/|]\s*/).filter((one) => one !== '')
  const both = over === null && corner.length === 2
  return {
    axes: [
      { title: both ? corner[0]! : title, labels },
      {
        title: both ? corner[1]! : (over ?? ''),
        labels:
          over === null ? priced.map((_, at) => joined(said.map((row) => row[at]!))) : said.at(-1)!,
      },
    ],
    amounts,
    headed: heads.length > 0,
    leftOut,
  }
}
