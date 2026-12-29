import { type Cells, type Column, kindOf, plainName, withKey } from './columns.ts'
import { keyAmong, naming } from './keys.ts'
import { alike, ordinal } from './matching.ts'
import { type FoundTable, headOf } from './tables.ts'

// The list somebody means by the tables of a file.
//
// One list is often several tables: a table for each kind of thing, each
// under a title of its own that says which kind it is. As one list they have
// the columns of all of them, and what only the titles said becomes a column.

/** a table with its head taken off, and the numbers it is counted with */
export interface ReadTable {
  readonly name: string
  readonly heads: readonly string[]
  readonly rows: readonly (readonly string[])[]
  readonly pages?: readonly [from: number, to: number]
}

const columnAt = (rows: readonly (readonly string[])[], at: number) => rows.map((row) => row[at]!)

export const readTable = (
  { name, rows, pages }: FoundTable,
  /** its first row names the columns, wherever no other can be told to */
  headed = false,
): ReadTable => {
  const head = headOf(rows) ?? (headed ? 0 : null)
  const wide = rows[0]?.length ?? 0
  const under = rows.slice(head === null ? 0 : head + 1)
  const kept = Array.from({ length: wide }, (_, at) => at).filter(
    (at) => wide === 1 || !ordinal(columnAt(under, at)),
  )
  // a list of nothing but numbers is a list of numbers
  const ats = kept.length === 0 ? [0] : kept
  return {
    name,
    heads: ats.map((at) => (head === null ? '' : rows[head]![at]!.replace(/\s+/gu, ' ').trim())),
    rows: under.map((row) => ats.map((at) => row[at]!)),
    ...(pages === undefined ? {} : { pages }),
  }
}

/** as alike as the heads of two columns have to be to be one */
const ONE = 0.75

/** which column of one table goes into which of a list, by the heads; by its place where neither has one */
const placesIn = (
  names: readonly string[],
  heads: readonly string[],
): readonly (number | null)[] => {
  const pairs = heads.flatMap((head, at) =>
    names.map((name, to) => ({
      at,
      to,
      worth: head === '' || name === '' ? (at === to ? ONE : 0) : alike(head, name),
    })),
  )
  const places = new Map<number, number>()
  const taken = new Set<number>()
  for (const { at, to, worth } of pairs.toSorted((a, b) => b.worth - a.worth || a.at - b.at)) {
    if (worth < ONE || places.has(at) || taken.has(to)) continue
    places.set(at, to)
    taken.add(to)
  }
  return heads.map((_, at) => places.get(at) ?? null)
}

/** whether several tables are one list: they have most of their columns in common */
export const oneList = (tables: readonly ReadTable[]): boolean => {
  const [first, ...others] = tables
  if (first === undefined || others.length === 0) return false
  return others.every(({ heads }) => {
    const common = placesIn(first.heads, heads).filter((place) => place !== null).length
    return common * 2 >= Math.min(first.heads.length, heads.length)
  })
}

/** what a list is parted by, by the letter that says so behind it */
const PARTED: Readonly<Record<string, string>> = {
  类: '分类',
  級: '級別',
  级: '级别',
  组: '组别',
  組: '組別',
  批: '批次',
  年: '年份',
  期: '期次',
  届: '届次',
  区: '赛区',
}
const PART_LONGEST = 20
const joined = (text: string) =>
  text.replace(/(?<=[^\p{Script=Latin}\s])\s+|\s+(?=[^\p{Script=Latin}\s])/gu, '')

/** which annex of something it is, before what it is called */
const ANNEX =
  /^\s*(?:(?:附件|附表|附录)\s*[\d一二三四五六七八九十]*|(?:Annex|Appendix)\s+[\dA-Z]{1,3}(?![\p{L}\p{N}]))\s*[:：、.．]?\s*/u

export interface Parts {
  /** what each title says that the others do not */
  readonly said: readonly string[]
  /** what that is a kind of, by a word of the titles' own language */
  readonly name: string
  /** what all of them say */
  readonly common: string
}

/**
 * What tells the titles of several tables apart: “A 类目录” and “B 类目录”
 * differ in “A 类” and “B 类”. Null where they do not, or in too much.
 */
export const partsOf = (titles: readonly string[]): Parts | null => {
  // compared as they are read, and kept as they were written
  const all = titles.map((title) => [...title.replace(ANNEX, '').replace(/\s+/gu, ' ').trim()])
  if (all.length < 2 || all.some((title) => title.length === 0)) return null
  const same = (one: string | undefined, other: string | undefined) =>
    one?.normalize('NFKC') === other?.normalize('NFKC')
  const shortest = Math.min(...all.map((title) => title.length))
  let from = 0
  while (from < shortest && all.every((title) => same(title[from], all[0]![from]))) from += 1
  let end = 0
  while (
    end < shortest - from &&
    all.every((title) => same(title.at(-1 - end), all[0]!.at(-1 - end)))
  ) {
    end += 1
  }
  // half of a word or of a number says nothing
  const inWord = (letter: string | undefined) =>
    letter !== undefined && /[\p{Script=Latin}\p{N}]/u.test(letter)
  const cut = () => all.map((title) => title.slice(from, title.length - end))
  while (from > 0 && inWord(all[0]![from - 1]) && cut().some((part) => inWord(part[0]))) from -= 1
  while (end > 0 && inWord(all[0]!.at(-end)) && cut().some((part) => inWord(part.at(-1)))) end -= 1
  // and what it is a kind of belongs to it: the letter behind it, or the last of its own
  const behind = all[0]!.slice(all[0]!.length - end).join('')
  const unit = /^\s?(.)/u.exec(behind)?.[1] ?? ''
  const said = cut().map((part) => part.join(''))
  const parted = PARTED[unit]
  if (parted !== undefined) end -= behind.indexOf(unit) + 1
  const whole = said.map((part) =>
    joined(`${part}${parted === undefined ? '' : ` ${unit}`}`).trim(),
  )
  if (
    whole.some((part) => part === '' || [...part].length > PART_LONGEST) ||
    new Set(whole).size !== whole.length
  ) {
    return null
  }
  const last = whole.map((part) => PARTED[[...part].at(-1)!])
  const latin = titles.every(
    (title) => !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(title),
  )
  return {
    said: whole,
    name:
      parted ??
      (last.every((one) => one === last[0]) ? last[0] : undefined) ??
      (latin ? 'Group' : '分类'),
    common: `${all[0]!.slice(0, from).join('')}${all[0]!.slice(all[0]!.length - end).join('')}`
      .replace(/\s+/gu, ' ')
      .trim(),
  }
}

/** a file's name as the name of what is in it: without its ending, its copies and its brackets */
export const nameOfFile = (fileName: string): string => {
  const bare = fileName
    .replace(/\.[A-Za-z0-9]{1,5}$/u, '')
    .replace(/(?:\s*[(（]\d{1,3}[)）]|\s*[-–—]?\s*(?:副本|copy))+$/iu, '')
    .replace(ANNEX, '')
    .trim()
  const inside = /^《(.+)》$/u.exec(bare)?.[1] ?? bare
  return inside.trim() || fileName
}

export interface MadeList {
  readonly name: string
  readonly columns: readonly Column[]
  readonly rows: readonly Cells[]
}

/** so few letters are no title of a list */
const TITLE_LEAST = 4

/** what one or several tables come to as one list; `fileName` names it where nothing in it does */
export const listOf = (
  tables: readonly ReadTable[],
  fileName: string,
  newKey: () => string,
): MadeList => {
  const names: string[] = []
  const rows: string[][] = []
  const starts: number[] = []
  for (const { heads, rows: own } of tables) {
    const places = placesIn(names, heads).map((place, at) => {
      if (place !== null) {
        if (names[place] === '') names[place] = heads[at]!
        return place
      }
      names.push(heads[at]!)
      return names.length - 1
    })
    starts.push(rows.length)
    for (const row of own) {
      if (row.every((cell) => cell === '')) continue
      const line: string[] = []
      places.forEach((place, at) => {
        line[place] = row[at]!
      })
      rows.push(line)
    }
  }
  const parts = tables.length > 1 ? partsOf(tables.map(({ name }) => name)) : null
  const wide = names.length
  let cells = rows.map((row) => Array.from({ length: wide }, (_, at) => row[at] ?? ''))
  let heads = names
  if (parts !== null) {
    const whose = cells.map((_, row) => parts.said[starts.findLastIndex((start) => start <= row)]!)
    // beside what the things are called, which is where somebody would have written it
    const named = Array.from({ length: wide }, (_, at) => at).find((at) =>
      naming(columnAt(cells, at)),
    )
    const at = (named ?? -1) + 1
    heads = heads.toSpliced(at, 0, parts.name)
    cells = cells.map((row, n) => row.toSpliced(at, 0, whose[n]!))
  }
  const primes = new Set(keyAmong(cells))
  const columns = withKey(
    heads.map((head, at): Column => ({
      key: newKey(),
      name: head || String(at + 1),
      prime: primes.has(at),
      ...kindOf(columnAt(cells, at)),
    })),
  )
  const titled = parts?.common ?? (tables.length === 1 ? tables[0]!.name : '')
  return {
    name: ([...plainName(titled)].length >= TITLE_LEAST ? titled : nameOfFile(fileName)).slice(
      0,
      255,
    ),
    columns,
    rows: cells.map((row) =>
      Object.fromEntries(
        columns.flatMap(({ key }, at) => (row[at] === '' ? [] : [[key, row[at]!] as const])),
      ),
    ),
  }
}
