import { type Block, type Cut } from '../server/structure/blocks.ts'
import { type LeftWhy, mayName, soundsLikeHeading, widthOf } from '../server/structure/lines.ts'

// The pieces of a file as the clauses an institution refers to.
//
// What somebody points to is an article and not one line of it: with its
// items under it, and the table it speaks of. What stands above articles -
// chapters, sections, anything that only names what follows - is where they
// are found. Which numbers are the articles' is told by what they do: they
// have a name of their own and go on through the whole of it. Where no
// numbers do, a thing that names is a section and one that says is a clause.

export interface ClauseDraft {
  readonly kind: 'section' | 'clause'
  /** how many sections it stands in */
  readonly depth: number
  /** its number as it is written; empty where it has none */
  readonly label: string
  /** what a section is called, or a clause says it is about */
  readonly topic: string
  /**
   * What it says: a paragraph to a line, and tables with strokes between
   * their cells. Nothing for a section.
   */
  readonly body: string
  /** every line of the file it came from */
  readonly lines: readonly string[]
  /** the number before it is missing */
  readonly gap: boolean
}

export interface LeftOut {
  readonly lines: readonly string[]
  readonly why: LeftWhy | 'title'
}

/** two letters set as wide as four have room between them that is no part of the word: 总 则 */
const tidyName = (name: string) =>
  /^\p{sc=Han}(?:[\s\u3000]+\p{sc=Han})+$/u.test(name) ? name.replace(/\s/gu, '') : name

const cellOf = (cell: string) => cell.replaceAll('|', '\\|').replaceAll('\n', '<br>').trim()

/** rows as they are kept in a clause, the first of them its head */
export const tableText = (rows: readonly (readonly string[])[]): string => {
  const [head = [], ...rest] = rows
  const line = (cells: readonly string[]) => `| ${cells.map(cellOf).join(' | ')} |`
  return [line(head), `|${' --- |'.repeat(head.length)}`, ...rest.map(line)].join('\n')
}

/** few enough letters for a cell to say what its row is about */
const CELL_MOST = 40

/**
 * A table too large to be referred to as one thing, as what each of its rows
 * is about: the rows with the same first cell together, under the head of the
 * table. Where that is a number it is what people call them by.
 */
const partsOfTable = ({ rows, rowLines }: Block): readonly Omit<ClauseDraft, 'depth'>[] => {
  if (rows === null || rowLines === null) return []
  const [first] = rows
  // a head of two rows has its first cell twice
  const heads = Math.max(
    1,
    rows.findIndex(([cell]) => cell !== first![0]),
  )
  const groups: { rows: (readonly string[])[]; lines: string[] }[] = []
  for (const [n, row] of rows.entries()) {
    if (n < heads) continue
    const last = groups.at(-1)
    const same = last !== undefined && (row[0] === '' || row[0] === last.rows[0]![0])
    if (same) last.rows.push(row)
    else groups.push({ rows: [row], lines: [] })
    groups.at(-1)!.lines.push(...rowLines[n]!)
  }
  // the head belongs to every one of them, and its lines to the first
  groups[0]?.lines.unshift(...rowLines.slice(0, heads).flat())
  return groups.map(({ rows: own, lines }) => {
    const [cell = '', next = ''] = own[0]!
    const plain = { kind: 'clause', lines, gap: false } as const
    // a remark set across the whole table is no row of it
    if (own.every((row) => row.length > 1 && row.every((one) => one === row[0]))) {
      const body = own.map(([said = '']) => said).join('\n')
      return { ...plain, label: '', topic: '', body }
    }
    const numbered = /^[\p{P}\s]*[\p{N}\p{L}]{0,3}\p{N}[\p{P}\s\p{N}]*$/u.test(cell)
    const about = numbered ? next : cell
    return {
      ...plain,
      label: numbered ? cell.trim() : '',
      topic: widthOf(about) <= CELL_MOST ? about.replaceAll('\n', ' ').trim() : '',
      body: tableText([...rows.slice(0, heads), ...own]),
    }
  })
}

/** a number that closes itself needs no room after it: （一）, ① */
const tight = (marker: string) =>
  /[）】〕、．]$|^[^\p{L}\p{N}]?\p{No}$/u.test(marker) || /^（.*）$/u.test(marker)

/** as many of them make a series somebody would refer to by number */
const SERIES_LEAST = 4
/** few enough words under a heading to be one clause and not a section of several, by how wide they are set */
const WHOLE_MOST = 2_400
/** as wide as something that says a thing by itself, and does not only name one */
const STATEMENT = 60
/** a list longer than this is several clauses, one to each thing in it */
const LIST_MOST = 4_000

/** the kind of number the articles have, where there is one: named, and never beginning again */
const articlesOf = (blocks: readonly Block[]): string | null => {
  const series = new Map<string, { many: number; labels: Set<string> }>()
  for (const { shape, marker } of blocks) {
    if (shape === null) continue
    const found = series.get(shape) ?? { many: 0, labels: new Set<string>() }
    found.many += 1
    found.labels.add(marker)
    series.set(shape, found)
  }
  const named = [...series].filter(([shape, { many, labels }]) => {
    const [before = '', , after = ''] = shape.split('|')
    return many >= SERIES_LEAST && labels.size === many && /[\p{L}§]/u.test(before + after)
  })
  return named.toSorted(([, a], [, b]) => b.many - a.many)[0]?.[0] ?? null
}

export const clausesOf = ({
  blocks,
  titles,
  left,
}: Cut): { readonly clauses: readonly ClauseDraft[]; readonly left: readonly LeftOut[] } => {
  const children = new Map<number | null, number[]>()
  for (const [at, { parent }] of blocks.entries()) {
    children.set(parent, [...(children.get(parent) ?? []), at])
  }
  const articles = articlesOf(blocks)

  /** whether most of the numbers like this one, side by side with it, only name what follows */
  const nameful = new Map<string, boolean>()
  const seatOf = ({ parent, shape }: Block) => `${String(parent)} ${shape ?? ''}`
  for (const siblings of children.values()) {
    const groups = new Map<string, Block[]>()
    for (const at of siblings) {
      const block = blocks[at]!
      if (block.shape !== null) {
        groups.set(seatOf(block), [...(groups.get(seatOf(block)) ?? []), block])
      }
    }
    for (const [seat, group] of groups) {
      const naming = group.filter(({ kind, text }) => kind === 'heading' || soundsLikeHeading(text))
      nameful.set(seat, naming.length * 2 >= group.length)
    }
  }
  /** whether its words name what stands under it, by themselves or as those of its kind do */
  const namesBelow = (at: number): boolean => {
    const block = blocks[at]!
    return (
      (children.get(at) ?? []).length > 0 &&
      (soundsLikeHeading(block.text) ||
        (nameful.get(seatOf(block)) === true && mayName(block.text)))
    )
  }
  /** whether something further down is one of the articles, or a section of them */
  const above = (at: number): boolean =>
    (children.get(at) ?? []).some((child) => blocks[child]!.shape === articles || above(child))
  /**
   * Whether an article only names what its paragraphs say, each a statement of
   * its own: § 4 (1) and § 4 (2) are two things to refer to. Where it says
   * itself what they are, they are parts of what it says.
   */
  const divides = (at: number): boolean => {
    const paragraphs = (children.get(at) ?? []).filter(
      (child) => blocks[child]!.shape !== null && !blocks[child]!.shape!.endsWith('|sign'),
    )
    if (paragraphs.length < 2 || !namesBelow(at)) return false
    const long = under(at).said.reduce((sum, one) => sum + widthOf(one), 0)
    return long >= paragraphs.length * STATEMENT || long > WHOLE_MOST
  }
  const isSection = (at: number): boolean => {
    const block = blocks[at]!
    if (articles !== null && block.shape === articles) return divides(at)
    if (articles !== null && above(at)) return true
    if (block.kind === 'heading' && block.shape === null) return true
    return namesBelow(at) && nameful.get(seatOf(block)) === true
  }

  const saidIn = ({ marker, text, rows }: Block): string =>
    rows !== null
      ? tableText(rows)
      : marker === ''
        ? text
        : `${marker}${tight(marker) ? '' : ' '}${text}`

  /** everything under one of them, as it stands there */
  const under = (at: number): { readonly said: string[]; readonly lines: string[] } => {
    const said: string[] = []
    const lines: string[] = []
    for (const child of children.get(at) ?? []) {
      const below = under(child)
      said.push(saidIn(blocks[child]!), ...below.said)
      lines.push(...blocks[child]!.lines, ...below.lines)
    }
    return { said, lines }
  }

  /** a heading with nothing under it that has a number, and not much either */
  const isWhole = (at: number): boolean => {
    const below = children.get(at) ?? []
    return (
      below.length > 0 &&
      below.every((child) => {
        const { kind, shape } = blocks[child]!
        const plain = kind === 'passage' || kind === 'table' || shape?.endsWith('|sign') === true
        return plain && (children.get(child) ?? []).length === 0
      }) &&
      under(at).said.reduce((sum, one) => sum + widthOf(one), 0) <= WHOLE_MOST
    )
  }

  const named = new Set(titles)
  const clauses: ClauseDraft[] = []
  const add = (at: number, depth: number, topic: string, own: string) => {
    const block = blocks[at]!
    const below = under(at)
    // a sign says that it is one of several, and not which
    const signed = block.shape?.endsWith('|sign') === true
    clauses.push({
      kind: 'clause',
      depth,
      label: signed ? '' : block.marker,
      topic: tidyName(topic || block.about),
      body: [signed && own !== '' ? saidIn(block) : own, ...below.said]
        .filter((one) => one !== '')
        .join('\n'),
      lines: [...block.lines, ...below.lines],
      gap: block.gap,
    })
  }

  const visit = (at: number, depth: number): void => {
    const block = blocks[at]!
    const below = children.get(at) ?? []
    if (block.lines.length > 0 && block.lines.every((id) => named.has(id)) && below.length === 0) {
      return
    }
    const names = namesBelow(at)
    if (isSection(at)) {
      if (names && isWhole(at)) return add(at, depth, block.text, '')
      clauses.push({
        kind: 'section',
        depth,
        label: block.marker,
        topic: tidyName(block.text),
        body: '',
        lines: block.lines,
        gap: block.gap,
      })
      for (const child of below) visit(child, depth + 1)
      return
    }
    const before = clauses.at(-1)
    // a table nobody numbered belongs to the words right before it, and so does
    // what a list of signs has in it
    const loose = block.kind === 'table' || block.shape?.endsWith('|sign') === true
    if (loose && before?.kind === 'clause' && before.depth === depth) {
      const inside = under(at)
      const said = [saidIn(block), ...inside.said].join('\n')
      if (block.kind === 'table' || widthOf(before.body) + widthOf(said) <= LIST_MOST) {
        clauses[clauses.length - 1] = {
          ...before,
          body: `${before.body}\n${said}`,
          lines: [...before.lines, ...block.lines, ...inside.lines],
        }
        return
      }
    }
    if (block.kind === 'table') {
      const parts = widthOf(tableText(block.rows!)) > LIST_MOST ? partsOfTable(block) : []
      if (parts.length > 1) clauses.push(...parts.map((part) => ({ ...part, depth })))
      else add(at, depth, '', tableText(block.rows!))
    }
    // an article that begins by saying what it is about
    else if (names && block.shape === articles) add(at, depth, block.text, '')
    else add(at, depth, '', block.text)
  }
  for (const at of children.get(null) ?? []) visit(at, 0)

  const held = new Set(clauses.flatMap(({ lines }) => lines))
  const naming = titles.filter((id) => !held.has(id))
  const runs: { lines: string[]; why: LeftOut['why'] }[] = [...left].map(([id, why]) => ({
    lines: [id],
    why,
  }))
  // what it is called is one thing, however many lines it takes
  if (naming.length > 0) runs.unshift({ lines: [...naming], why: 'title' })
  return { clauses, left: runs }
}
