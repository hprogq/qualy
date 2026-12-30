import {
  closingsOf,
  HEADING_MOST,
  leftOut,
  type LeftWhy,
  opens,
  OVER,
  plainWords,
  ranksOf,
  setRight,
  soundsLikeHeading,
  type SourceLine,
  standingOut,
  wrapsIn,
} from './lines.ts'
import {
  begins,
  type Bullet,
  bulletOf,
  bulletsIn,
  follows,
  type Reading,
  readingsOf,
  type Shape,
  shapesIn,
  unitsIn,
} from './markers.ts'
import { gather, type Making } from './passages.ts'
import { type Homes, type Sheet, titlesOf, walk } from './walk.ts'

// A file taken apart into the pieces it is made of, each knowing the lines it
// came from, and every line in one of them or named as left out.
//
// The pieces nest as their markers do: what restarts between one article and
// the next belongs to the article. Text nobody numbered is cut where lines
// begin alike, under its headings, or by its paragraphs. No line is ever
// lost: what cannot be placed anywhere else goes on with the piece before it.

export interface Block {
  readonly parent: number | null
  readonly depth: number
  readonly kind: 'heading' | 'item' | 'passage' | 'table'
  /** which kind of number it has: the same for all of one list; null for what has none */
  readonly shape: string | null
  /** as it is written, and empty for what has none */
  readonly marker: string
  /** what a line of its own right above it says it is about: （目的） above 第1条 */
  readonly about: string
  /** without the marker; paragraphs on lines of their own */
  readonly text: string
  /** the rows of a table, all as wide as the widest */
  readonly rows: readonly (readonly string[])[] | null
  /** which lines each of the rows is on */
  readonly rowLines: readonly (readonly string[])[] | null
  /** the lines it came from; a paragraph too long for one piece is in several */
  readonly lines: readonly string[]
  /** the number before it is missing: something was not read, or was never there */
  readonly gap: boolean
}

export interface Cut {
  readonly blocks: readonly Block[]
  readonly left: ReadonlyMap<string, LeftWhy>
  /** what stands under each of its ends, of what is left out */
  readonly closings: readonly (readonly string[])[]
  /** the lines at its very beginning that only name it; they are among the blocks as well */
  readonly titles: readonly string[]
}

/** a number or a sign set far before what it numbers looks like a cell, and is none */
const hangs = ({ cells }: SourceLine): boolean => {
  if (cells?.length !== 2) return false
  const [first, rest] = [cells[0]!.trim(), cells[1]!.trim()]
  if (bulletOf(`${first} x`)?.length === first.length + 1) return true
  const whole = readingsOf(`${first} x`).find(({ length }) => length === first.length)
  if (whole === undefined) return false
  const [before = '', , after = ''] = whole.shape.split('|')
  // a number with nothing around it may be a cell like any other, and one with
  // a name may be what the row is about: 第一名, 3
  if (before === '' && after === '') return false
  return !/\p{L}/u.test(before + after) || (before !== '' && [...rest].length >= SAYS_LEAST)
}
/** as long as what is numbered is at least, where a table would have a figure or a word */
const SAYS_LEAST = 12

/** rows of a table: a single line with a wide gap in it is a line */
const rowsAt = (lines: readonly SourceLine[]): ReadonlySet<number> => {
  const rows = new Set<number>()
  for (let at = 0; at < lines.length;) {
    let end = at
    while (end < lines.length && lines[end]!.cells !== undefined && !hangs(lines[end]!)) end += 1
    if (end - at >= 2) for (let n = at; n < end; n++) rows.add(n)
    at = Math.max(end, at + 1)
  }
  return rows
}

const distinct = (readings: readonly Reading[]): readonly Reading[] => [
  ...new Map(readings.map((one) => [`${one.shape} ${one.path.join('.')}`, one])).values(),
]

/** whether something else may begin after a line: its sentence is over, or it says that something follows */
const ended = (text: string) => OVER.test(text) || opens(text)

/**
 * Which lines go on with the one before, but for those their numbers say do
 * not. Where nothing is set in, a line under a full one looks as if it went
 * on. It does not where the sentence was over and it begins with the very
 * number that is next, or with the first after a colon.
 */
const numberedOn = (
  lines: readonly SourceLine[],
  goesOn: readonly boolean[],
  written: readonly (readonly Reading[])[],
  /** what numbers something here */
  shapes: ReadonlyMap<string, Shape>,
): readonly boolean[] => {
  const last = new Map<string, readonly number[]>()
  return goesOn.map((one, at) => {
    const found = written[at]!.filter(({ shape }) => shapes.has(shape))
    const before = lines[at - 1]?.text ?? ''
    const isNext = ({ shape, path }: Reading) =>
      (OVER.test(before) && last.has(shape) && follows(path, last.get(shape)!)) ||
      (opens(before) && begins(path))
    const runsOn = one && !found.some(isNext)
    if (!runsOn) for (const { shape, path } of found) last.set(shape, path)
    return runsOn
  })
}

/** everything that can be told of the lines before they are gone through one by one */
const sheetOf = (lines: readonly SourceLine[], named: ReadonlySet<string>): Sheet => {
  const tabled = rowsAt(lines)
  const texts = lines.flatMap(({ text }, at) => (tabled.has(at) ? [] : [text]))
  const units = unitsIn(texts)
  const signs = bulletsIn(texts)
  const signed = lines.map(({ text }, at): Bullet | null => {
    const bullet = tabled.has(at) ? null : bulletOf(text)
    return bullet !== null && signs.has(bullet.sign) ? bullet : null
  })
  const listed = lines.map(({ text }, at) => !tabled.has(at) && named.has(plainWords(text)))
  const read = (text: string) => readingsOf(text, units)
  const written = lines.map(({ text }, at) => (tabled.has(at) ? [] : read(text)))
  // a line that goes on with a sentence begins with a number only by chance,
  // unless the number stands by itself
  const readingsWhere = (goesOn: readonly boolean[]) =>
    written.map((found, at) => found.filter(({ apart }) => apart || !goesOn[at]))
  const shapesOf = (some: readonly (readonly Reading[])[]) =>
    shapesIn(
      lines.flatMap(({ text }, at) => {
        // an article and its first paragraph may be numbered on one line
        const seconds = some[at]!.flatMap(({ length }) => read(text.slice(length)))
        const both = distinct([...some[at]!, ...seconds])
        return both.length === 0 ? [] : [{ at, readings: both }]
      }),
    )
  const set = wrapsIn(
    lines,
    (at) => tabled.has(at) || lines[at]!.level !== undefined,
    (at) => signed[at] !== null || written[at]!.length > 0,
  ).map((one, at) => one && signed[at]?.sure !== true && !listed[at] && listed[at - 1] !== true)
  // what may be a number is told from the lines a sentence is over before
  const midSentence = set.map((one, at) => one && !ended(lines[at - 1]!.text))
  const wraps = numberedOn(lines, set, written, shapesOf(readingsWhere(midSentence)))
  const bullets = signed.map((one, at) => (wraps[at] ? null : one))
  const readings = readingsWhere(wraps)
  const shapes = shapesOf(readings)
  const orderly = (given: readonly Reading[]) =>
    given.filter(({ shape, apart }) => {
      const known = shapes.get(shape)
      return known !== undefined && (apart || !known.apart)
    })
  const standing = new Set([
    ...standingOut(lines),
    ...listed.flatMap((one, at) => (one ? [at] : [])),
  ])
  const brief = lines.map(
    ({ text }, at) =>
      !tabled.has(at) &&
      !wraps[at] &&
      bullets[at] === null &&
      orderly(readings[at]!).length === 0 &&
      (listed[at]! || (soundsLikeHeading(text.trim()) && !setRight(lines[at]!))),
  )
  // where the file says how its lines are set, few words set like the rest are few words
  const headed = lines.map(({ look }, at) => brief[at]! && (standing.has(at) || look === undefined))
  const captions = captionsOf(brief, (at) => orderly(readings[at] ?? [])[0]?.shape ?? null)
  const words = new Set(
    lines.flatMap(({ text }) => (text.toLowerCase().match(/\p{L}+/gu) ?? []).slice(0, 200)),
  )
  return {
    lines,
    tabled,
    wraps,
    readings,
    shapes,
    bullets,
    orderly,
    read,
    standing,
    listed,
    captions,
    ranks: ranksOf(lines, headed),
    brief,
    headed,
    words,
  }
}

/** as many numbers of one kind have a line of few words right above them for it to be their own */
const CAPTIONS_LEAST = 2

/**
 * The lines that say what the number right under each of them is about. Where
 * most numbers of a kind have one, each is its number's own; where a few do,
 * they are the headings of several.
 */
const captionsOf = (
  brief: readonly boolean[],
  /** the kind of number a line begins with */
  shapeAt: (at: number) => string | null,
): ReadonlySet<number> => {
  const kinds = new Map<string, { all: number; above: number[] }>()
  for (const at of brief.keys()) {
    const shape = shapeAt(at)
    if (shape === null) continue
    const found = kinds.get(shape) ?? { all: 0, above: [] }
    found.all += 1
    if (brief[at - 1]) found.above.push(at - 1)
    kinds.set(shape, found)
  }
  return new Set(
    [...kinds.values()].flatMap(({ all, above }) =>
      above.length >= CAPTIONS_LEAST && above.length * 2 >= all ? above : [],
    ),
  )
}

export const cut = (all: readonly SourceLine[]): Cut => {
  const { left: around, named } = leftOut(all)
  const within = all.filter(({ id }) => !around.has(id))
  const closings = closingsOf(within, readingsOf)
  const left = new Map([...around, ...closings.flat().map((id) => [id, 'closing'] as const)])
  const sheet = sheetOf(
    all.filter(({ id }) => !left.has(id)),
    named,
  )
  // once to see which kinds of numbers stand under which, and once more knowing it
  const homes: Homes = new Map()
  walk(sheet, homes)
  const told = sheet.lines.some(({ look }) => look !== undefined)
  const aside = new Set(sheet.lines.flatMap((line) => (setRight(line) ? [line.id] : [])))
  return {
    left,
    closings,
    titles: sheet.lines.slice(0, titlesOf(sheet)).map(({ id }) => id),
    blocks: finished(gather(walk(sheet, homes), told, aside)),
  }
}

const finished = (blocks: readonly Making[]): readonly Block[] => {
  const parents = new Set(blocks.map(({ parent }) => parent))
  const depths: number[] = []
  return blocks.map((block, at) => {
    const depth = block.parent === null ? 0 : depths[block.parent]! + 1
    depths.push(depth)
    const wide = Math.max(0, ...(block.rows ?? []).map((row) => row.length))
    const short = [...block.text].length <= HEADING_MOST && soundsLikeHeading(block.text)
    return {
      ...block,
      depth,
      kind:
        block.kind === 'item' && short && parents.has(at)
          ? 'heading'
          : // few words with nothing under them were no heading
            block.kind === 'heading' && block.marker === '' && !parents.has(at)
            ? 'passage'
            : block.kind,
      rows:
        block.rows?.map((row) => [...row, ...Array<string>(wide - row.length).fill('')]) ?? null,
    }
  })
}
