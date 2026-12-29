import { distinctGrams, gramsOf } from '../search/grams.ts'
import { type Column, initialsOf, mainColumn, namesIn, plainName, wordsIn } from './columns.ts'

// Which rows of a dictionary come nearest to some words.
//
// People write the name of a thing in full, short, with the year before it
// and what came of it behind it, and whoever kept the list wrote it in yet
// another way. So a row is found by what its names and the words have in
// common, however either is written, and each says why it is there. Which of
// them it is, if any, is for whoever looks to say: nothing is counted by it.

export type How =
  /** letter for letter */
  | 'same'
  /** the whole name is in the words */
  | 'inside'
  /** the words are a part of the name */
  | 'part'
  /** the words are the name cut short: some of its letters in their order, or its initials */
  | 'short'
  /** they have letters in common */
  | 'letters'

export interface Why {
  /** which of the words that were asked about */
  readonly word: string
  /** the name or other name of the row they were held against, and its column */
  readonly name: string
  readonly column: string
  readonly how: How
}

export interface Near {
  readonly key: string
  /** how near it is, from 0 to 1 */
  readonly near: number
  readonly why: Why
}

/** something said, as it is held against something else */
interface Said {
  /** without its spaces, marks and capitals */
  readonly plain: string
  readonly letters: number
  /** its words, where a script that writes without room has one to each letter */
  readonly words: readonly string[]
  /** the same with room around each, so that no word begins inside another */
  readonly apart: string
  readonly initials: string
  readonly grams: readonly string[]
}

const saidOf = (text: string): Said => {
  const [plain, words] = [plainName(text), wordsIn(text)]
  return {
    plain,
    letters: [...plain].length,
    words,
    apart: ` ${words.join(' ')} `,
    initials: initialsOf(text),
    grams: distinctGrams(text),
  }
}

/** whether some words stand among others in their order, from the first of them on */
const inOrder = (short: readonly string[], long: readonly string[]): boolean => {
  if (short[0] !== long[0]) return false
  let at = 0
  for (const word of short) {
    at = long.indexOf(word, at) + 1
    if (at === 0) return false
  }
  return true
}

/** so few letters are in anything, and so few words in any order */
const LETTERS_LEAST = 2
const INITIALS_LEAST = 3
const ORDER_LEAST = 3

type Found = { readonly near: number; readonly how: How }

/** what a name and some words, with these pairs of letters in them, have to do with each other as a whole */
const meeting = (word: Said, pairs: ReadonlySet<string>, name: Said): Found | null => {
  if (word.plain === name.plain) return { near: 1, how: 'same' }
  const ways: Found[] = []
  if (
    name.letters >= LETTERS_LEAST &&
    // so few names have all their pairs in a text that the rest need not be looked for in it
    name.grams.every((gram) => pairs.has(gram)) &&
    word.apart.includes(name.apart)
  ) {
    // a name with more letters in it is less likely to be there by chance
    const long = Math.min(0.22, name.letters / 40)
    ways.push({ near: 0.7 + long + 0.05 * (name.letters / word.letters), how: 'inside' })
  }
  if (
    word.letters >= LETTERS_LEAST &&
    word.letters < name.letters &&
    name.apart.includes(word.apart)
  ) {
    ways.push({ near: 0.6 + 0.3 * (word.letters / name.letters), how: 'part' })
  }
  if (name.initials.length >= LETTERS_LEAST && word.plain === name.initials) {
    ways.push({ near: 0.85, how: 'short' })
  } else if (name.initials.length >= INITIALS_LEAST && word.apart.includes(` ${name.initials} `)) {
    ways.push({ near: 0.75, how: 'short' })
  }
  if (
    word.words.length >= ORDER_LEAST &&
    word.words.length < name.words.length &&
    inOrder(word.words, name.words)
  ) {
    ways.push({ near: 0.5 + 0.3 * (word.letters / name.letters), how: 'short' })
  }
  return ways.toSorted((one, other) => other.near - one.near)[0] ?? null
}

/**
 * Whether one name may be another cut short. Two letters of a name in their
 * order are enough: by themselves they say little, and this is asked of a
 * whole column of them at a time.
 */
export const shortens = (short: string, long: string): boolean => {
  const [word, name] = [saidOf(short), saidOf(long)]
  if (word.plain === '') return false
  const how = meeting(word, new Set(word.grams), name)?.how
  if (how === 'part' || how === 'short') return true
  const { words } = word
  return (
    words.length >= LETTERS_LEAST && words.length < name.words.length && inOrder(words, name.words)
  )
}

/** a name of a row, where it stands, and how sure it is that the row is meant by it */
interface Name {
  readonly key: string
  readonly column: string
  readonly name: string
  readonly sure: number
  readonly said: Said
  /** how much all its pairs of letters tell together */
  readonly worth: number
}

/** the names of a dictionary, read so that it can be asked many times */
export interface NameList {
  readonly names: readonly Name[]
  /** which of the names have a pair of letters in them */
  readonly having: ReadonlyMap<string, readonly number[]>
  /** how much a pair of letters tells, from 0 to 1: one that every name has tells nothing */
  readonly telling: (gram: string) => number
}

/** a name somebody else gave it is a little less sure than its own */
const OTHERS = 0.98
const TELLING_LEAST = 0.05

/** the columns a name may stand in: words, and whatever is a part of what tells the rows apart */
export const wordColumns = (columns: readonly Column[]): readonly Column[] =>
  columns.filter(({ kind, prime }) => kind === 'text' || prime)

/** as many rows as show what a column is for, and as few as show nothing */
const SHOWN = 2_000
const TELLING = 3

/**
 * Whether a column has what the things are called besides, each in a cell of
 * its own or several in one: short for most of them, and not the same for
 * many of them.
 */
export const callsThem = (names: readonly string[], cells: readonly string[]): boolean => {
  const pairs = cells
    .slice(0, SHOWN)
    .flatMap((cell, n) => (cell === '' || !names[n] ? [] : [[cell, names[n]] as const]))
  if (pairs.length < TELLING) return false
  const own = new Set(pairs.map(([cell]) => cell)).size
  const short = pairs.filter(([cell, name]) => namesIn(cell).some((one) => shortens(one, name)))
  return own >= pairs.length * 0.8 && short.length >= pairs.length * 0.5
}

/**
 * The names of a list: what stands in the columns of its key that are words,
 * and what else the things are called where a column says that. Nobody marks
 * such a column; it is told by what stands in it, once for every edition.
 */
export const listNames = (
  /** as `wordColumns` has them */
  columns: readonly Column[],
  rows: readonly { readonly key: string; readonly said: readonly string[] }[],
): NameList => {
  const having = new Map<string, number[]>()
  const main = mainColumn(
    columns,
    rows
      .slice(0, SHOWN)
      .map(({ said }) => Object.fromEntries(columns.map(({ key }, at) => [key, said[at] ?? '']))),
  )
  const mainAt = columns.findIndex((column) => column === main)
  const under = (at: number) => rows.slice(0, SHOWN).map(({ said }) => said[at] ?? '')
  const names = columns.flatMap((column, at) => {
    if (at === mainAt || (column.prime && column.kind === 'text')) return [{ at, own: true }]
    if (column.kind !== 'text' || column.prime) return []
    return callsThem(under(mainAt), under(at)) ? [{ at, own: false }] : []
  })
  // its own name comes first, wherever it stands
  const ordered = names.toSorted(
    (a, b) => Number(b.at === mainAt) - Number(a.at === mainAt) || Number(b.own) - Number(a.own),
  )
  const all = rows.flatMap(({ key, said }) =>
    ordered.flatMap(({ at, own }) =>
      (own ? [said[at] ?? ''] : namesIn(said[at] ?? '')).flatMap((name) => {
        const read = saidOf(name)
        if (read.plain === '') return []
        return [{ key, column: columns[at]!.key, name, sure: own ? 1 : OTHERS, said: read }]
      }),
    ),
  )
  all.forEach(({ said }, at) => {
    for (const gram of said.grams) {
      const there = having.get(gram)
      if (there) there.push(at)
      else having.set(gram, [at])
    }
  })
  const most = Math.log(1 + (all.length + 0.5) / 0.5)
  const telling = (gram: string) => {
    const many = having.get(gram)?.length ?? 0
    const rare = Math.log(1 + (all.length - many + 0.5) / (many + 0.5)) / most
    return Math.max(TELLING_LEAST, rare)
  }
  return {
    having,
    telling,
    names: all.map((one) => ({
      ...one,
      worth: one.said.grams.reduce((sum, gram) => sum + telling(gram), 0),
    })),
  }
}

/**
 * How near each name is to some words by the letters they share, in the
 * stretch of the words that has the most of them: what stands around it in a
 * long text says nothing about the name.
 */
const byLetters = (list: NameList, text: string): ReadonlyMap<number, number> => {
  const grams = gramsOf(text)
  const worth = grams.map(list.telling)
  /** what all before a place is worth */
  const before = [0]
  for (const one of worth) before.push(before.at(-1)! + one)
  const all = before.at(-1)!
  const hits = new Map<number, number[]>()
  grams.forEach((gram, at) => {
    for (const name of list.having.get(gram) ?? []) {
      const there = hits.get(name)
      if (there) there.push(at)
      else hits.set(name, [at])
    }
  })
  const near = new Map<number, number>()
  for (const [name, places] of hits) {
    const own = list.names[name]!.worth
    // a stretch shorter than the name, or than all there is, is not all that was said
    const least = Math.min(all, own)
    let best = 0
    for (let from = 0; from < places.length; from++) {
      const seen = new Set<string>()
      let both = 0
      for (let to = from; to < places.length; to++) {
        const at = places[to]!
        if (!seen.has(grams[at]!)) both += worth[at]!
        seen.add(grams[at]!)
        const stretch = Math.max(least, before[at + 1]! - before[places[from]!]!)
        best = Math.max(best, (both / stretch) * (both / own))
      }
    }
    near.set(name, 0.75 * Math.sqrt(best))
  }
  return near
}

/** below this a row has no more in common with the words than most rows have */
const NEAR_LEAST = 0.05
/** as much of what somebody wrote as is looked at */
const TEXT_MOST = 600
/** as many rows as are worth looking through */
export const NEAREST = 10

/** the rows nearest to any of some words, the nearest first */
export const nearest = (
  list: NameList,
  words: readonly string[],
  most = NEAREST,
): readonly Near[] => {
  const best = new Map<string, Near>()
  for (const word of words) {
    const text = [...word].slice(0, TEXT_MOST).join('')
    const said = saidOf(text)
    if (said.plain === '') continue
    const pairs = new Set(said.grams)
    const letters = byLetters(list, text)
    list.names.forEach(({ key, column, name, sure, said: own }, at) => {
      const whole = meeting(said, pairs, own)
      const shared = letters.get(at) ?? 0
      const found: Found =
        whole !== null && whole.near >= shared ? whole : { near: shared, how: 'letters' }
      const near = found.near * sure
      if (near < NEAR_LEAST || near <= (best.get(key)?.near ?? 0)) return
      best.set(key, { key, near, why: { word, name, column, how: found.how } })
    })
  }
  return [...best.values()].toSorted((a, b) => b.near - a.near).slice(0, most)
}
