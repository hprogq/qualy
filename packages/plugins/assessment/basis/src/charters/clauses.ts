import { type Block, type Cut } from '../structure/blocks.ts'
import {
  joined,
  type LeftWhy,
  mayName,
  plainWords,
  soundsLikeHeading,
  widthOf,
} from '../structure/lines.ts'
import { readOut } from './tree.ts'

// The pieces of a file as the clauses an institution refers to, each of them
// down to the last number: 第五条, （四）in it, and （2）in that.
//
// What stands above articles - chapters, sections, anything that only names
// what follows - is where they are found. Which numbers are the articles' is
// told by what they do: they have a name of their own and go on through the
// whole of it. Where no numbers do, a thing that names is a section and one
// that says is a clause.

export interface ClauseDraft {
  readonly kind: 'section' | 'clause'
  /** how many sections and clauses it stands in */
  readonly depth: number
  /** its number as it is written; empty where it has none */
  readonly label: string
  /** what a section is called, or a clause says it is about */
  readonly topic: string
  /**
   * What it says itself, without what stands under it: a paragraph to a line,
   * and tables with strokes between their cells. Nothing for a section.
   */
  readonly body: string
  /** every line of the file these words came from */
  readonly lines: readonly string[]
  /** the number before it is missing */
  readonly gap: boolean
}

export interface LeftOut {
  readonly lines: readonly string[]
  /** the last of them is the letter a file was sent out with, in front of it */
  readonly why: LeftWhy | 'title' | 'letter'
  /** what it would be among the clauses, where that is known */
  readonly clauses?: readonly ClauseDraft[]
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

/** as many of them make a series somebody would refer to by number */
const SERIES_LEAST = 4
/** few enough words under a heading to be one clause and not a section of several, by how wide they are set */
const WHOLE_MOST = 2_400
/** a list longer than this is several clauses, one to each thing in it */
const LIST_MOST = 4_000
/** as far in as a clause may stand */
export const DEEPEST = 12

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

/** a name of fewer letters than this is found in any words */
const NAME_LEAST = 4
/** what a regulation is called, which is often set wide or over two lines where it is printed large */
const calledBy = (printed: string): string =>
  printed
    .split('\n')
    .map((line) => line.trim())
    .reduce((all, line) => joined(all, line, new Set()))
    .replace(/(?<=\p{sc=Han})\s+(?=\p{sc=Han})/gu, '')

/** as much of a name as has to stand in the letter: it may be called there without who issued it */
const NAMED_LEAST = 0.6
/** as much of a file stands under a heading that is set over all of it */
const OVER_ALL = 0.8
/** as wide as what stands under a name where somebody signs, a day and an address */
const SIGNED_MOST = 80
/** as wide as what is written over a name and is no part of it: 附件1, Annex A */
const OVER_NAME = 12

/** whether words speak of a thing by its name, in the marks names are put in: 《…》, “…”, „…“ */
const quoted = (name: string, words: string): boolean => {
  const [one, all] = [name.replace(/\s/gu, ''), words.replace(/\s/gu, '')]
  if ([...one].length < NAME_LEAST) return false
  for (let at = all.indexOf(one); at !== -1; at = all.indexOf(one, at + 1)) {
    if (
      /[《〈「『“"„«‹'‘]/u.test(all[at - 1] ?? '') &&
      /[》〉」』”"“»›'’]/u.test(all[at + one.length] ?? '')
    )
      return true
  }
  return false
}

/** the longest run of letters two of them have in common */
const inCommon = (one: string, other: string): number => {
  let most = 0
  let before = new Uint16Array(other.length + 1)
  for (let at = 1; at <= one.length; at += 1) {
    const now = new Uint16Array(other.length + 1)
    for (let to = 1; to <= other.length; to += 1) {
      if (one[at - 1] === other[to - 1]) {
        now[to] = before[to - 1]! + 1
        if (now[to]! > most) most = now[to]!
      }
    }
    before = now
  }
  return most
}

export const clausesOf = ({
  blocks,
  titles,
  left,
  closings,
}: Cut): {
  readonly clauses: readonly ClauseDraft[]
  readonly left: readonly LeftOut[]
  /** what the regulation calls itself where a letter stands in front of it */
  readonly name: string | null
} => {
  const children = new Map<number | null, number[]>()
  for (const [at, { parent }] of blocks.entries()) {
    children.set(parent, [...(children.get(parent) ?? []), at])
  }
  const below = (at: number | null) => children.get(at) ?? []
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
      below(at).length > 0 &&
      (soundsLikeHeading(block.text) ||
        (nameful.get(seatOf(block)) === true && mayName(block.text)))
    )
  }
  /** whether something further down is one of the articles */
  const above = (at: number): boolean =>
    below(at).some((child) => blocks[child]!.shape === articles || above(child))
  const isSection = (at: number): boolean => {
    const block = blocks[at]!
    if (articles !== null && block.shape === articles) return false
    if (articles !== null && above(at)) return true
    if (block.kind === 'heading' && block.shape === null) return true
    return namesBelow(at) && nameful.get(seatOf(block)) === true
  }
  /** a sign says that something is one of several, and not which */
  const signed = ({ shape }: Block) => shape?.endsWith('|sign') === true

  const saidIn = ({ marker, text, rows }: Block): string =>
    rows !== null ? tableText(rows) : readOut({ label: marker, topic: '', body: text, depth: 0 })
  /** one of them and everything under it, as it stands there */
  const under = (at: number): { readonly said: string[]; readonly lines: string[] } => {
    const all = below(at).map(under)
    return {
      said: [saidIn(blocks[at]!), ...all.flatMap(({ said }) => said)],
      lines: [...blocks[at]!.lines, ...all.flatMap(({ lines }) => lines)],
    }
  }
  const wide = (said: readonly string[]) => said.reduce((sum, one) => sum + widthOf(one), 0)

  /** a heading with nothing under it that has a number, and not much either */
  const isWhole = (at: number): boolean =>
    below(at).length > 0 &&
    below(at).every((child) => {
      const block = blocks[child]!
      const plain = block.kind === 'passage' || block.kind === 'table' || signed(block)
      return plain && below(child).length === 0
    }) &&
    wide(below(at).flatMap((child) => under(child).said)) <= WHOLE_MOST

  const naming = new Set(titles)
  const onlyNames = (at: number) =>
    below(at).length === 0 &&
    blocks[at]!.lines.length > 0 &&
    blocks[at]!.lines.every((id) => naming.has(id))

  const clauses: ClauseDraft[] = []
  /** more words of the clause that was put there last */
  const goesOn = (said: readonly string[], lines: readonly string[]) => {
    const last = clauses.at(-1)!
    clauses[clauses.length - 1] = {
      ...last,
      body: [last.body, ...said].filter((one) => one !== '').join('\n'),
      lines: [...last.lines, ...lines],
    }
  }
  const put = (
    at: number,
    depth: number,
    own: { readonly topic?: string; readonly body: string },
  ) => {
    const block = blocks[at]!
    clauses.push({
      kind: 'clause',
      depth: Math.min(depth, DEEPEST),
      label: signed(block) ? '' : block.marker,
      topic: tidyName(own.topic ?? block.about),
      body: own.body,
      lines: block.lines,
      gap: block.gap,
    })
  }

  const visit = (at: number, depth: number, inside: number | null): void => {
    const block = blocks[at]!
    if (onlyNames(at)) return
    if (inside === null && isSection(at)) {
      if (namesBelow(at) && isWhole(at)) {
        put(at, depth, { topic: block.text, body: '' })
        for (const child of below(at)) goesOn(under(child).said, under(child).lines)
        return
      }
      clauses.push({
        kind: 'section',
        depth: Math.min(depth, DEEPEST),
        label: block.marker,
        topic: tidyName(block.text),
        body: '',
        lines: block.lines,
        gap: block.gap,
      })
      for (const child of below(at)) visit(child, depth + 1, null)
      return
    }
    const last = clauses.at(-1)
    // a table nobody numbered belongs to the words right before it, and so does
    // what a list of signs has in it
    if ((block.kind === 'table' || signed(block)) && last?.kind === 'clause') {
      const { said, lines } = under(at)
      if (block.kind === 'table' || widthOf(last.body) + wide(said) <= LIST_MOST) {
        return goesOn(said, lines)
      }
    }
    if (block.kind === 'table') {
      const parts = widthOf(tableText(block.rows!)) > LIST_MOST ? partsOfTable(block) : []
      if (parts.length > 1) clauses.push(...parts.map((part) => ({ ...part, depth })))
      else put(at, depth, { body: tableText(block.rows!) })
      return
    }
    if (signed(block)) {
      put(at, depth, { body: '' })
      const { said, lines } = under(at)
      clauses[clauses.length - 1] = { ...clauses.at(-1)!, body: said.join('\n'), lines }
      return
    }
    // what nobody numbered goes on with the words of the clause it stands in
    if (inside === clauses.length - 1 && block.shape === null && below(at).length === 0) {
      return goesOn([block.text], block.lines)
    }
    // one that begins by saying what it is about
    if (namesBelow(at) && (block.shape === articles || soundsLikeHeading(block.text))) {
      put(at, depth, { topic: block.text, body: '' })
    } else put(at, depth, { body: block.text })
    const own = clauses.length - 1
    for (const child of below(at)) visit(child, depth + 1, own)
  }

  // ---- a regulation that was sent out with a letter in front of it ----
  const roots = below(null)
  const linesUnder = (at: number): number => under(at).lines.length
  /** whether it has a number, or anything under it has */
  const counts = (at: number): boolean => blocks[at]!.shape !== null || below(at).some(counts)
  /** whether it is a heading with more under it than a signature and a day */
  const isChapter = (at: number): boolean =>
    blocks[at]!.kind === 'heading' &&
    wide(below(at).flatMap((child) => under(child).said)) > SIGNED_MOST

  /** what stands before one of them, and whether the regulation may begin there by its name */
  const mayBegin = (level: readonly number[], n: number, over: readonly number[]): boolean => {
    const [at, block] = [level[n]!, blocks[level[n]!]!]
    const before = level.slice(0, n)
    if (before.length + over.length === 0) return false
    if (block.shape !== null || onlyNames(at)) return false
    // a letter has no numbers of its own
    if (before.some(counts)) return false
    // the rest of the file, or most of it, is what the name stands over
    const after = level.slice(n + 1).reduce((sum, one) => sum + linesUnder(one), 0)
    if (below(at).length > 0 && linesUnder(at) < after) return false
    const words = [
      ...over.map((one) => blocks[one]!.text),
      ...before.flatMap((one) => under(one).said),
    ].join(' ')
    // a few letters over a name are no letter, and name nothing either
    const alone = before.length + over.length === 1 && widthOf(words) <= OVER_NAME
    if (block.kind === 'heading' && alone && below(at).length > 0) return true
    if (quoted(block.text, words)) return true
    // what is not named as a thing by itself may be a chapter among others
    if (before.some(isChapter)) return false
    const [name, letter] = [plainWords(block.text), plainWords(words)]
    if (block.kind === 'heading') {
      return (
        name.length >= NAME_LEAST &&
        (letter.includes(name) || inCommon(name, letter) >= name.length * NAMED_LEAST)
      )
    }
    // words that are set as all others are have to stand there in full, right over the first number
    const next = level[n + 1]
    return (
      soundsLikeHeading(block.text) &&
      name.length >= NAME_LEAST &&
      letter.includes(name) &&
      next !== undefined &&
      blocks[next]!.shape !== null
    )
  }

  /** the one the regulation begins with, what stands beside it, and what stands before all of these */
  const begun = (
    level: readonly number[],
    over: readonly number[],
  ): {
    readonly at: number
    readonly level: readonly number[]
    readonly over: readonly number[]
  } | null => {
    const begins = level.filter((_, n) => mayBegin(level, n, over))
    const headed = begins.filter((at) => blocks[at]!.kind === 'heading')
    const [first, ...others] = headed.length > 0 ? headed : begins
    // two of them are two regulations that were sent out with one letter, and neither is what it is called
    if (others.length > 0) return null
    if (first !== undefined) return { at: first, level, over }
    // the name of whoever sent it may be set over all of it
    const all = level.reduce((sum, at) => sum + linesUnder(at), 0)
    const head = level.findIndex(
      (at) =>
        blocks[at]!.kind === 'heading' &&
        blocks[at]!.shape === null &&
        linesUnder(at) >= all * OVER_ALL,
    )
    if (head === -1 || level.slice(0, head).some((at) => below(at).length > 0)) return null
    return begun(below(level[head]!), [...over, ...level.slice(0, head + 1)])
  }

  const sent = begun(roots, [])
  const own = sent === null ? null : blocks[sent.at]!
  const letter: ClauseDraft[] = []
  const over: string[] = []
  if (sent === null) for (const at of roots) visit(at, 0, null)
  else {
    const before = sent.level.slice(0, sent.level.indexOf(sent.at))
    const each = (at: number, whole: boolean) => {
      put(at, 0, { body: saidIn(blocks[at]!) })
      if (whole) for (const child of below(at)) each(child, true)
    }
    const all = [...sent.over, ...before]
    if (all.length === 1 && widthOf(blocks[all[0]!]!.text) <= OVER_NAME) {
      over.push(...blocks[all[0]!]!.lines)
    } else {
      for (const at of sent.over) each(at, false)
      for (const at of before) each(at, true)
      letter.push(...clauses.splice(0))
    }
    for (const child of below(sent.at)) visit(child, 0, null)
    for (const at of sent.level.slice(sent.level.indexOf(sent.at) + 1)) visit(at, 0, null)
  }

  const held = new Set([...clauses, ...letter].flatMap(({ lines }) => lines))
  const names = own === null ? titles.filter((id) => !held.has(id)) : [...over, ...own.lines]
  const around: LeftOut[] = []
  // what it is called is one thing, however many lines it takes
  if (names.length > 0) around.push({ lines: names, why: 'title' })
  if (letter.length > 0) {
    around.push({ lines: letter.flatMap(({ lines }) => lines), why: 'letter', clauses: letter })
  }
  for (const lines of closings) around.push({ lines, why: 'closing' })
  return {
    clauses,
    left: [
      ...around,
      ...[...left].flatMap(([id, why]) => (why === 'closing' ? [] : [{ lines: [id], why }])),
    ],
    name: own === null ? null : calledBy(own.text),
  }
}
