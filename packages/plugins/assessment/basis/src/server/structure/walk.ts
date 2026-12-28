import { BRACKETED, inMiddle, joined, opens, soundsLikeHeading, type SourceLine } from './lines.ts'
import {
  begins,
  type Bullet,
  comesAfter,
  follows,
  leapsTo,
  type Reading,
  type Shape,
  worded,
} from './markers.ts'
import type { Making } from './passages.ts'

// The lines gone through once, from the first to the last, with what is open
// at each of them: which lists, under which headings.

export interface Sheet {
  readonly lines: readonly SourceLine[]
  /** the rows of tables */
  readonly tabled: ReadonlySet<number>
  /** which lines go on with the sentence before them */
  readonly wraps: readonly boolean[]
  /** every way each of them may begin with a number */
  readonly readings: readonly (readonly Reading[])[]
  /** the numbers that number something here */
  readonly shapes: ReadonlyMap<string, Shape>
  /** the sign a line begins with, where it makes a list */
  readonly bullets: readonly (Bullet | null)[]
  /** those of some readings that do */
  readonly orderly: (given: readonly Reading[]) => readonly Reading[]
  readonly read: (text: string) => readonly Reading[]
  /** the lines set to stand out */
  readonly standing: ReadonlySet<number>
  /** the lines a table of contents names */
  readonly listed: readonly boolean[]
  /** the lines that say what the number right under each of them is about */
  readonly captions: ReadonlySet<number>
  /** how the lines rank by how they are set, the higher the farther out; 0 where nothing says it */
  readonly ranks: readonly number[]
  /** the lines of few words that end no sentence */
  readonly brief: readonly boolean[]
  /** those of them that may be headings: by how they are set, or because nothing says how they are */
  readonly headed: readonly boolean[]
  /** every word of an alphabet in it */
  readonly words: ReadonlySet<string>
}

/** under which kinds of numbers a kind of number was found to begin, and how often */
export type Homes = Map<string, Map<string | null, number>>

/** a list that is open, or a heading that what follows stands under */
interface Level {
  /** the shape of its numbers; null for a heading that has none */
  readonly shape: string | null
  readonly path: readonly number[]
  /** how a heading ranks among those without numbers: the higher, the farther out */
  readonly rank: number
  readonly block: number
}

interface Found {
  readonly reading: Reading
  /** how many of the open levels it leaves open */
  readonly keep: number
  readonly gap: boolean
  /** how many letters before it repeat the number of what is already open */
  readonly repeated: number
}

/** what the shape of a sign ends with, which no number's does */
const SIGNED = '|sign'
/** so many lines of few words one after another may still be headings of one another */
const RUN_MOST = 2
/** so much of where a kind of list is found most is often enough to be no slip */
const OFTEN = 0.34
const samePath = (one: readonly number[], other: readonly number[]) =>
  one.join('.') === other.join('.')
/** the list a number belongs to, whatever stands between its lines */
const seatOf = ({ shape, path }: Reading) =>
  `${shape} ${path.length} ${path.slice(0, -1).join('.')}`

const remember = (homes: Homes, shape: string, home: string | null) => {
  const found = homes.get(shape) ?? new Map<string | null, number>()
  homes.set(shape, found.set(home, (found.get(home) ?? 0) + 1))
}

/** where among the open lists 3.2 belongs: under 3 */
const ownerOf = (stack: readonly Level[], path: readonly number[]): number => {
  const at = stack.findLastIndex((level) => samePath(level.path, path.slice(0, -1)))
  return at === -1 ? stack.length : at + 1
}

/** a number that comes with a name of two letters or more: Annex 1, 附件一 */
const named = ({ shape }: Reading) =>
  [...(shape.split('|')[0] ?? '').replace(/[^\p{L}]/gu, '')].length >= 2

/** what says that more is to come: the few words of a heading, or a colon at its end */
const introduces = ({ text }: Making) => text === '' || opens(text) || soundsLikeHeading(text)

/**
 * How many lines there are before the first that says something: what the
 * file is called, and by whom. All of them are on one page, and none is a
 * heading of what follows by what else is known of it: that it is listed, or
 * that it stands right above a list as others set like it do.
 */
export const titlesOf = (sheet: Sheet): number => {
  const { lines, headed, listed, captions, ranks, readings, orderly } = sheet
  const end = Math.max(
    0,
    lines.findIndex(
      ({ page }, at) => !headed[at] || listed[at] || captions.has(at) || page !== lines[0]!.page,
    ),
  )
  const heads = (at: number) =>
    headed[at]! &&
    !BRACKETED.test(lines[at]!.text.trim()) &&
    orderly(readings[at + 1] ?? []).length > 0
  const last = end - 1
  const another =
    last > 0 && heads(last)
      ? lines.some((_, at) => at > last && ranks[at] === ranks[last] && heads(at))
      : false
  return another ? last : end
}

/** words that stand in brackets for being a caption are the caption without them */
const captionOf = (text: string) => BRACKETED.exec(text.trim())?.[1]?.trim() ?? text.trim()

export const walk = (sheet: Sheet, homes: Homes): readonly Making[] => {
  const { lines, tabled, wraps, readings, shapes, orderly, read } = sheet
  const { bullets, standing, captions, ranks, brief, headed, words } = sheet
  const titles = titlesOf(sheet)
  const blocks: Making[] = []
  let stack: readonly Level[] = []
  /** the last number of every list, which may go on from one chapter to the next */
  const memory = new Map<string, readonly number[]>()

  const put = (block: Partial<Making> & Pick<Making, 'kind'>): number => {
    const parent = stack.at(-1)?.block ?? null
    blocks.push({
      shape: null,
      marker: '',
      about: '',
      text: '',
      rows: null,
      rowLines: null,
      lines: [],
      gap: false,
      ...block,
      parent,
    })
    return blocks.length - 1
  }
  const open = (level: Level) => {
    stack = [...stack, level]
  }

  /**
   * Whether a list goes on after a line: its next number comes before it
   * begins again. A number that fits neither only looks the same: the i. of
   * i., ii., iii. is no ninth letter.
   */
  const goesOn = (shape: string | null, path: readonly number[], from: number): boolean => {
    for (let at = from; at < lines.length; at++) {
      const same = readings[at]!.filter((one) => one.shape === shape)
      if (same.some((one) => follows(one.path, path))) return true
      if (same.some((one) => begins(one.path) && one.path.length === path.length)) return false
    }
    return false
  }

  /**
   * Whether a list goes on with a number although some before it are missing:
   * struck out, or on a page nobody could read. After more than a few it does
   * only where the number says what it is, and the list goes on from there.
   */
  const resumes = (one: Reading, before: readonly number[], at: number): boolean =>
    !wraps[at] &&
    orderly([one]).length > 0 &&
    (leapsTo(one.path, before) ||
      (worded(one.shape) && comesAfter(one.path, before) && goesOn(one.shape, one.path, at + 1)))

  /**
   * Under how many of the open levels lists like this one begin, if one of
   * them is open: the deepest of those where they often do. A list that stands
   * under chapters here and under articles there is the article's where one is
   * open.
   */
  const usualHome = ({ shape: of }: Reading): number | null => {
    const known = homes.get(of)
    const seats = [
      { keep: 0, many: known?.get(null) ?? 0 },
      ...stack.map(({ shape }, d) => ({
        keep: d + 1,
        many: shape === null ? 0 : (known?.get(shape) ?? 0),
      })),
    ].filter(({ many }) => many > 0)
    const most = Math.max(0, ...seats.map(({ many }) => many))
    return seats.findLast(({ many }) => many >= most * OFTEN)?.keep ?? null
  }

  /** whether what was said last says that more is to come */
  const introduced = (): boolean => {
    const last = blocks.at(-1)
    const level = stack.at(-1)
    if (last === undefined || level?.block !== blocks.length - 1) return false
    // a thing of a list is few words more often than not
    return level.shape?.endsWith(SIGNED) ? opens(last.text) : introduces(last)
  }

  /**
   * How many of the open levels a list that begins leaves open.
   *
   * Under a heading it is what the heading speaks of. Anywhere else it stands
   * where lists of its kind usually do. Where none has been seen yet it is the
   * child of whatever was said last, unless it has a name of its own and
   * everything before it has come to its end.
   */
  const homeFor = (reading: Reading, at: number): number => {
    if (introduced()) return stack.length
    const usual = usualHome(reading)
    if (usual === null) {
      const over = stack.every(({ shape, path }) => shape === null || !goesOn(shape, path, at))
      return !homes.has(reading.shape) && named(reading) && over ? 0 : stack.length
    }
    let keep = usual
    // what has no number and stands right under it is the heading of what begins
    while (keep < stack.length && stack[keep]!.shape === null) keep += 1
    return keep
  }

  /** which of the ways to read its beginning fits what is open, and what it closes */
  const fitting = (at: number, given: readonly Reading[]): Omit<Found, 'repeated'> | null => {
    // the deepest list that goes on with it is the one it belongs to, and one
    // number of a list may have been written without the room the others have
    const known = given.filter(({ shape, apart }) => shapes.has(shape) && (apart || !wraps[at]))
    for (let d = stack.length - 1; d >= 0; d--) {
      const level = stack[d]!
      const next = known.find((one) => one.shape === level.shape && follows(one.path, level.path))
      if (next !== undefined) return { reading: next, keep: d, gap: false }
    }
    for (const one of known) {
      // without the room the others have, it begins a list only where one goes on from it
      if (orderly([one]).length === 0 && !goesOn(one.shape, one.path, at + 1)) continue
      const before = memory.get(seatOf(one))
      const same = stack.findIndex(
        ({ shape, path }) => shape === one.shape && path.length === one.path.length,
      )
      // the list of the chapter before goes on in this one, and what was between them is missing
      const missed =
        before !== undefined &&
        same === -1 &&
        !follows(one.path, before) &&
        resumes(one, before, at) &&
        (worded(one.shape) || goesOn(one.shape, one.path, at + 1))
      const anew =
        begins(one.path) ||
        (before !== undefined && follows(one.path, before)) ||
        missed ||
        // a part of a book begins where it begins
        (before === undefined && same === -1 && goesOn(one.shape, one.path, at + 1))
      if (!anew) continue
      const keep =
        // a list that begins again stands beside the one it repeats, not inside it
        same !== -1 ? same : one.path.length > 1 ? ownerOf(stack, one.path) : homeFor(one, at)
      return { reading: one, keep, gap: missed }
    }
    for (let d = stack.length - 1; d >= 0; d--) {
      const level = stack[d]!
      const missed = known.find((one) => one.shape === level.shape && resumes(one, level.path, at))
      if (missed !== undefined) return { reading: missed, keep: d, gap: true }
    }
    return null
  }

  const markerAt = (at: number): Found | null => {
    // the number of the open article said once more, and then the next of its
    // paragraphs: 第2条 ② after 第2条 ①
    for (const one of readings[at]!) {
      const seated = stack.findIndex(
        ({ shape, path }) => shape === one.shape && samePath(path, one.path),
      )
      if (seated === -1) continue
      const next = fitting(at, read(lines[at]!.text.slice(one.length)))
      if (next !== null && next.keep > seated && !begins(next.reading.path)) {
        return { ...next, repeated: one.length }
      }
    }
    const found = fitting(at, readings[at]!)
    return found === null ? null : { ...found, repeated: 0 }
  }

  const enter = (reading: Reading, block: number, goesOn: boolean) => {
    const { shape, path } = reading
    // under a heading without a number it says nothing of what it belongs to elsewhere
    const above = stack.at(-1)
    if (!goesOn && above?.shape !== null) remember(homes, shape, above?.shape ?? null)
    open({ shape, path, rank: 0, block })
    memory.set(seatOf(reading), path)
  }

  const number = (at: number, { reading, keep, gap, repeated }: Found): void => {
    const { id, text } = lines[at]!
    const length = repeated + reading.length
    const goesOn = stack[keep]?.shape === reading.shape && !begins(reading.path)
    stack = stack.slice(0, keep)
    const marker = text.slice(0, length).trim()
    let block = put({ kind: 'item', shape: reading.shape, marker, lines: [id], gap })
    enter(reading, block, goesOn)
    let rest = text.slice(length)
    // and the first of its paragraphs on the same line
    const inner = fitting(
      at,
      read(rest).filter(({ path }) => begins(path)),
    )
    if (inner !== null && inner.keep === stack.length) {
      const own = rest.slice(0, inner.reading.length).trim()
      block = put({ kind: 'item', shape: inner.reading.shape, marker: own })
      enter(inner.reading, block, false)
      rest = rest.slice(inner.reading.length)
    }
    blocks[block]!.text = rest.trim()
  }

  /** a heading without a number, and how much of what is open it closes */
  const head = (at: number): void => {
    const { id, text } = lines[at]!
    const rank = ranks[at]!
    let after = at + 1
    while (after < lines.length && headed[after]) after += 1
    // where a list goes on right after it, it is the heading of what goes on
    const goingOn =
      after < lines.length
        ? stack.findIndex(({ shape, path }) =>
            readings[after]!.some((one) => one.shape === shape && follows(one.path, path)),
          )
        : -1
    let keep = goingOn
    if (goingOn !== -1) {
      while (keep > 0 && stack[keep - 1]!.shape === null && stack[keep - 1]!.rank <= rank) keep -= 1
    } else {
      const above = blocks.at(-1)?.kind === 'heading' ? stack.at(-1) : undefined
      const under = introduced() && !(above !== undefined && rank !== 0 && rank >= above.rank)
      // a list that has come to its end has nothing more to say about what
      // follows, and what is around one that has not is not over either
      keep = under
        ? stack.length
        : stack.findLastIndex(({ shape, path }) => shape !== null && goesOn(shape, path, at + 1)) +
          1
      // unless what begins under it is of a kind that stands under what is open
      const [next] = after < lines.length ? orderly(readings[after]!) : []
      if (next !== undefined && begins(next.path)) keep = Math.max(keep, usualHome(next) ?? 0)
      while (keep < stack.length && stack[keep]!.shape === null && stack[keep]!.rank > rank)
        keep += 1
    }
    stack = stack.slice(0, keep)
    const block = put({ kind: 'heading', text: text.trim(), lines: [id] })
    open({ shape: null, path: [], rank, block })
  }

  /** a heading the file itself names, with its number where it has one */
  const outline = (at: number, level: number): void => {
    const { id, text } = lines[at]!
    const beside = stack.findIndex((one) => one.shape !== null || one.rank <= -level)
    if (beside !== -1) stack = stack.slice(0, beside)
    const [reading] = orderly(readings[at]!)
    if (reading !== undefined) memory.set(seatOf(reading), reading.path)
    const length = reading?.length ?? 0
    const block = put({
      kind: 'heading',
      marker: text.slice(0, length).trim(),
      text: text.slice(length).trim(),
      lines: [id],
    })
    open({ shape: null, path: [], rank: -level, block })
  }

  const row = (at: number): void => {
    const { id, page, cells = [] } = lines[at]!
    const table = blocks.at(-1)
    if (!tabled.has(at - 1) || table?.kind !== 'table') {
      leaveSigns(at)
      put({ kind: 'table', rows: [[...cells]], rowLines: [[id]], lines: [id] })
      return
    }
    // the head of a table is printed again on every page it runs over
    const again = page !== lines[at - 1]!.page && table.rows![0]!.join('|') === cells.join('|')
    if (again) table.rowLines!.at(-1)!.push(id)
    else {
      table.rows!.push([...cells])
      table.rowLines!.push([id])
    }
    table.lines.push(id)
  }

  /** whether a list or a table begins on a line */
  const lists = (at: number): boolean =>
    tabled.has(at) || bullets[at] !== null || orderly(readings[at]!).length > 0

  /**
   * Whether a line is the rest of the heading before it: set just like it, and
   * either in brackets or, like the heading, in the middle of the page.
   */
  const goesWith = (at: number): boolean => {
    const heading = blocks.at(-1)
    const [before, line] = [lines[at - 1], lines[at]!]
    if (heading?.kind !== 'heading' || heading.marker !== '' || before === undefined) return false
    if (heading.lines.at(-1) !== before.id || before.page !== line.page) return false
    if (ranks[at] !== ranks[at - 1] || before.look?.face !== line.look?.face) return false
    return BRACKETED.test(line.text.trim()) || (inMiddle(before) && inMiddle(line))
  }

  /** the word a line begins with */
  const firstWord = (at: number) => /^[\p{L}\p{N}]+/u.exec(lines[at]!.text.trim())?.[0] ?? ''

  /**
   * Whether few words are a heading by what comes after them: a list or a
   * table under them, or anything at all among the parts of a list. Several of
   * their kind one after another are a list of few words, and only the last
   * two may head something. None does that a line before them opened, or that
   * begins like the one beside it.
   */
  const leads = (at: number): boolean => {
    if (!headed[at]) return at + 1 < lines.length && lists(at + 1)
    let next = at + 1
    while (next < lines.length && headed[next]) next += 1
    if (next === lines.length || next - at > RUN_MOST) return false
    let from = at
    while (from > titles && headed[from - 1]) from -= 1
    if (from > 0 && !tabled.has(from - 1) && opens(lines[from - 1]!.text)) return false
    const word = firstWord(at)
    const alike = [at - 1, at + 1].some((n) => n >= from && n < next && firstWord(n) === word)
    if (alike && word !== '') return false
    return stack.length > 0 || lists(next)
  }

  /** a thing of a list whose things have a sign and no number */
  const sign = (at: number, { sign: of, length }: Bullet): void => {
    const { id, text } = lines[at]!
    const shape = `${of}${SIGNED}`
    const same = stack.findIndex((level) => level.shape === shape)
    if (same !== -1) stack = stack.slice(0, same)
    const block = put({
      kind: 'item',
      shape,
      marker: of,
      text: text.slice(length).trim(),
      lines: [id],
    })
    open({ shape, path: [], rank: 0, block })
  }

  /** a paragraph after a list of signs is not the last thing's, unless it stands in under it */
  const leaveSigns = (at: number): void => {
    while (stack.at(-1)?.shape?.endsWith(SIGNED)) {
      const { block } = stack.at(-1)!
      const own = lines.find(({ id }) => id === blocks[block]!.lines[0])?.place
      const place = lines[at]!.place
      if (own && place && place[0] > own[0] + 8) return
      stack = stack.slice(0, -1)
    }
  }

  for (const [at, line] of lines.entries()) {
    if (tabled.has(at)) {
      row(at)
      continue
    }
    if (line.level !== undefined) {
      outline(at, line.level)
      continue
    }
    const caption = captions.has(at - 1) ? lines[at - 1]! : undefined
    const found = markerAt(at)
    if (found !== null) {
      const block = blocks.length
      number(at, found)
      if (caption) {
        blocks[block]!.about = captionOf(caption.text)
        blocks[block]!.lines.unshift(caption.id)
      }
      continue
    }
    // the number under it was none after all
    if (caption) put({ kind: 'passage', text: caption.text.trim(), lines: [caption.id] })
    if (captions.has(at)) continue
    const text = line.text.trim()
    const current = blocks.at(-1)
    if (current !== undefined && current.kind !== 'table' && wraps[at]) {
      const paragraphs = current.text.split('\n')
      const whole = joined(paragraphs.at(-1)!, text, words)
      current.text = [...paragraphs.slice(0, -1), whole].join('\n')
      current.lines.push(line.id)
      continue
    }
    const bullet = bullets[at]
    if (bullet) {
      sign(at, bullet)
      continue
    }
    if (brief[at] && at >= titles && goesWith(at)) {
      const heading = blocks.at(-1)!
      heading.text = joined(heading.text, text, words)
      heading.lines.push(line.id)
      continue
    }
    if (brief[at] && at >= titles && !BRACKETED.test(text) && (standing.has(at) || leads(at))) {
      head(at)
      continue
    }
    leaveSigns(at)
    // a paragraph of its own under an article is still the article's
    const inside = stack.at(-1)?.block === blocks.length - 1 ? blocks.at(-1) : undefined
    if (inside?.kind === 'item' && !(inside.text !== '' && soundsLikeHeading(inside.text))) {
      inside.text = inside.text === '' ? text : `${inside.text}\n${text}`
      inside.lines.push(line.id)
      continue
    }
    put({ kind: 'passage', text, lines: [line.id] })
  }
  return blocks
}
