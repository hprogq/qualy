import type { Look, Place } from '@qualy/plugin-documents/document'

// The lines of a file as the page has them, before anything is made of them.

export interface SourceLine {
  /** which page and which line of it, each from 1: `3-12` */
  readonly id: string
  readonly page: number
  readonly text: string
  readonly place: Place | null
  /** the cells of a row, where it is one */
  readonly cells?: readonly string[]
  /** how far down in the outline, from 1, where the file itself says it is a heading */
  readonly level?: number
  /** which of the columns or boxes of its page it stands in, where there are several */
  readonly column?: number
  /** how it is set, as far as the file says */
  readonly look?: Look
}

/** why a line is in none of the parts: the last of them is who sent it out and when, under its end */
export type LeftWhy = 'furniture' | 'contents' | 'closing'

/** the numbers a line may begin with, by their shapes; one that is apart has room after it */
type ShapesOf = (text: string) => readonly { readonly shape: string; readonly apart: boolean }[]

/** a figure with room after it and none before, where letters are set without any */
const ROOM =
  /(?<=(?:^|[^\s\d.,:：~～/\-–—])\d[\d.,:：%％~～/\-–—]*)[ \u00a0\u2009]+(?=\p{sc=Han})/gu

/**
 * A line without the room a printer left behind its figures: 2026 年1 月 is
 * 2026年1月. Whoever writes 加 1 分 puts it on both sides, and keeps it.
 */
export const tidied = (text: string): string => text.replace(ROOM, '')

const same = (text: string) => text.replace(/\d+/gu, '#').replace(/\s+/gu, '')

/** as near to its place on another page as to be the same line of the same print */
const NEAR = 12
/** the top and the bottom of a page, in thousandths */
const EDGE = 120

/**
 * What a printer puts on every page: a title at its head, a number at its
 * foot. Told by standing at the same place of nearly every page and saying
 * the same but for its numbers.
 */
const furnitureOf = (lines: readonly SourceLine[]): ReadonlySet<string> => {
  const pages = new Set(lines.map(({ page }) => page)).size
  const edges = lines.filter(
    ({ place }) => place !== null && (place[3] < EDGE || place[1] > 1000 - EDGE),
  )
  if (pages < 2) return new Set()
  const met = new Map<string, Set<number>>()
  const seats = (line: SourceLine) => {
    const seat = Math.round(line.place![1] / NEAR)
    return [seat - 1, seat, seat + 1].map((one) => `${same(line.text)}|${String(one)}`)
  }
  for (const line of edges) {
    for (const seat of seats(line)) met.set(seat, new Set([...(met.get(seat) ?? []), line.page]))
  }
  // the first page often goes without, and so does the last
  const most = Math.max(2, pages <= 3 ? pages - 1 : Math.ceil(pages * 0.6))
  return new Set(
    edges
      .filter((line) => seats(line).some((seat) => met.get(seat)!.size >= most))
      .map(({ id }) => id),
  )
}

/** words, then dots, then a number: a line that leads somewhere else */
const LEADS = /^(.*?)(?:[.．…·‧\u2024-\u2026_]{3,}|(?:\s[.．·…]){3,})\s*\d{1,4}\s*$/u
/** the same with nothing but room between, which a table may have as well */
const MAY_LEAD = /^(.*\S)\s{2,}\d{1,4}\s*$/u

/** what an entry of a table of contents is about, where a line looks like one */
const entryOf = ({ text, cells }: SourceLine): { title: string; sure: boolean } | null => {
  const dotted = LEADS.exec(text)?.[1]
  if (dotted !== undefined) return { title: dotted, sure: true }
  const last = cells?.at(-1)
  if (cells !== undefined && last !== undefined && /^\d{1,4}$/u.test(last.trim())) {
    return { title: cells.slice(0, -1).join(' '), sure: false }
  }
  const spaced = MAY_LEAD.exec(text)?.[1]
  return spaced === undefined ? null : { title: spaced, sure: false }
}

/** words by their letters alone, which is how they are the same in a list of them and where they stand */
export const plainWords = (text: string): string =>
  text
    .normalize('NFKC')
    .replace(/[\s\p{P}\p{S}]/gu, '')
    .toLowerCase()

/**
 * The table of contents: lines that lead somewhere, one after another, and
 * whose words are said again where they lead. Points in a table look the
 * same and are said nowhere else. With them comes what they name: whatever
 * else a heading looks like, one that is listed is one.
 */
const contentsOf = (
  lines: readonly SourceLine[],
): { readonly ids: ReadonlySet<string>; readonly named: ReadonlySet<string> } => {
  const found = new Set<string>()
  const named = new Set<string>()
  const said = lines.map(({ id, text }) => ({ id, words: plainWords(text) }))
  let run: { id: string; title: string; sure: boolean }[] = []
  const close = () => {
    // an entry leads to its heading: the same words once more, on a line that is no entry itself
    const own = new Set(run.map(({ id }) => id))
    const again = run.filter(({ title }) => {
      const words = plainWords(title)
      return (
        words.length > 1 &&
        said.some(
          (line) =>
            !own.has(line.id) &&
            (line.words === words || (words.length > 3 && line.words.startsWith(words))),
        )
      )
    })
    const sure = run.filter((one) => one.sure).length
    if (run.length >= 3 && (sure >= run.length / 2 || again.length >= run.length * 0.6)) {
      for (const { id, title } of run) {
        found.add(id)
        named.add(plainWords(title))
      }
    }
    run = []
  }
  for (const line of lines) {
    const entry = entryOf(line)
    if (entry === null) close()
    else run.push({ id: line.id, ...entry })
  }
  close()
  named.delete('')
  return { ids: found, named }
}

/** strokes, points and stars across a page: they part something from something, and say nothing */
const RULED = /^[\s\p{Pd}\p{Pc}=*~.·…•─━]{3,}$/u

export const leftOut = (
  lines: readonly SourceLine[],
): {
  readonly left: ReadonlyMap<string, LeftWhy>
  /** what the table of contents names, by its letters */
  readonly named: ReadonlySet<string>
} => {
  const furniture = new Set([
    ...furnitureOf(lines),
    ...lines.flatMap(({ id, text, cells }) =>
      cells === undefined && RULED.test(text) ? [id] : [],
    ),
  ])
  const { ids, named } = contentsOf(lines.filter(({ id }) => !furniture.has(id)))
  return {
    named,
    left: new Map<string, LeftWhy>([
      ...[...furniture].map((id) => [id, 'furniture'] as const),
      ...[...ids].map((id) => [id, 'contents'] as const),
    ]),
  }
}

/** as many lines as it takes to say who sent something out, to whom else, and when */
const CLOSING_MOST = 12
/** who it was, or a day, by how wide it is set without the room between its letters */
const CLOSING_WIDE = 60
/** a year as it is written in figures, in words or by the reign */
const YEAR = /(?:1[89]|20)\d{2}|[〇○零一二三四五六七八九]{4}年|(?:明治|大正|昭和|平成|令和)/u
/** a sentence that is over */
export const OVER = /[。.!?！？；;][”"』」)）】\]〕]?\s*$/u
/** 抄送：…, cc: … */
const LABELLED = /^\s*\p{L}[\p{L}\s]{0,14}[：:]/u
/** as many lines as whoever signs has a name of */
const SIGNERS_MOST = 4
/** the marks and letters a day is written with beside its figures, and one word at most: 3 August 2026 */
const DAY_MARKS = /[\d\s年月日号.,/\-–〇○零一二三四五六七八九十]|明治|大正|昭和|平成|令和|元/gu

/** a day, and nothing else on its line */
const dayAlone = ({ text, cells }: SourceLine): boolean => {
  const year = YEAR.exec(text)
  if (year === null || cells !== undefined || widthOf(text) > CLOSING_WIDE) return false
  const others = `${text.slice(0, year.index)} ${text.slice(year.index + year[0].length)}`
  return (
    /[\d一二三四五六七八九十]/u.test(others) &&
    /^(?:\p{Script=Latin}{3,10})?$/u.test(others.replace(DAY_MARKS, ''))
  )
}

/**
 * What stands under the end of a file and is none of it: who sent it out and
 * on which day, and whom else it went to. Told by a day that stands in no
 * sentence, with nothing beside it that is a sentence or has a number.
 */
const underTheEnd = (lines: readonly SourceLine[], shapesOf: ShapesOf): readonly string[] => {
  const numbered = (text: string) => shapesOf(text).some(({ apart }) => apart)
  const short = ({ text }: SourceLine) => widthOf(text.replace(/\s/gu, '')) <= CLOSING_WIDE
  const isDay = (line: SourceLine) => YEAR.test(line.text) && short(line) && !OVER.test(line.text)
  const fits = (from: number): boolean => {
    /** the line before belongs to somebody it went to, and is not over */
    let open = false
    for (const line of lines.slice(from)) {
      const labelled = LABELLED.test(line.text)
      if (!open && !labelled && !isDay(line)) {
        if (!short(line) || OVER.test(line.text) || numbered(line.text)) return false
      }
      open = (open || labelled) && !OVER.test(line.text) && !isDay(line)
    }
    return lines.slice(from).some(isDay)
  }
  for (let from = Math.max(1, lines.length - CLOSING_MOST); from < lines.length; from += 1) {
    if (OVER.test(lines[from - 1]!.text) && fits(from)) {
      return lines.slice(from).map(({ id }) => id)
    }
  }
  return []
}

/**
 * The same where something is appended to what was signed: the names under a
 * last sentence and a day by itself, with an annex or another page after
 * them. A letter in front of a regulation is signed as well, and keeps that:
 * it is told from what it sends by having no numbers.
 */
const beforeAnnexes = (
  lines: readonly SourceLine[],
  shapesOf: ShapesOf,
): readonly (readonly string[])[] => {
  const prominent = standingOut(lines)
  const signs = (at: number): boolean => {
    const { text, cells } = lines[at]!
    return (
      cells === undefined &&
      widthOf(text.replace(/\s/gu, '')) <= CLOSING_WIDE &&
      !OVER.test(text) &&
      !LABELLED.test(text) &&
      !prominent.has(at) &&
      shapesOf(text).length === 0
    )
  }
  const met = new Map<string, number>()
  let counted = false
  return lines.flatMap((line, at) => {
    for (const { shape } of shapesOf(line.text)) {
      met.set(shape, (met.get(shape) ?? 0) + 1)
      counted ||= met.get(shape)! > 1
    }
    if (!counted || !dayAlone(line)) return []
    const next = lines[at + 1]
    if (
      next === undefined ||
      (next.page === line.page &&
        !prominent.has(at + 1) &&
        !LABELLED.test(next.text) &&
        shapesOf(next.text).length === 0)
    ) {
      return []
    }
    for (let from = at - 1; from > 0 && at - from <= SIGNERS_MOST && signs(from); from -= 1) {
      if (OVER.test(lines[from - 1]!.text)) return [lines.slice(from, at + 1).map(({ id }) => id)]
    }
    return []
  })
}

/** what stands under the ends of a file, one after another */
export const closingsOf = (
  lines: readonly SourceLine[],
  /** the numbers a line may begin with */
  shapesOf: ShapesOf,
): readonly (readonly string[])[] => {
  const last = underTheEnd(lines, shapesOf)
  const held = new Set(last)
  return [
    ...beforeAnnexes(lines, shapesOf).filter((ids) => !ids.some((id) => held.has(id))),
    ...(last.length === 0 ? [] : [last]),
  ]
}

/** where a sentence ends, or a part of one that a line may end with */
export const ENDS = /[。；;！!？?：:.…"”」』）)】]\s*$/u

const WIDE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\u3000-\u303f\uff00-\uffef]/u
/** what never begins a line, and takes the letter before it along */
const HANGS = /^[，。；、：！？,.;:!?）)】\]」』”’》〉%％]$/u

/** how wide words are set, in halves of a letter as wide as it is high */
export const widthOf = (text: string) =>
  [...text].reduce((sum, letter) => sum + (WIDE.test(letter) ? 2 : 1), 0)

/** what never ends a line, and takes the letter after it along */
const OPENS = /^[（(【[「『“‘《〈]$/u

/** what of a line could not have been left on the line before it: its first word, or its first letter */
const firstWord = (text: string): string => {
  const letters = [...text.trimStart()]
  if (letters.length === 0) return ''
  if (OPENS.test(letters[0]!)) return letters[0]! + firstWord(letters.slice(1).join(''))
  if (WIDE.test(letters[0]!)) {
    const hanging = letters.slice(1).findIndex((letter) => !HANGS.test(letter))
    return letters.slice(0, hanging === -1 ? letters.length : hanging + 1).join('')
  }
  const end = letters.findIndex((letter) => /\s/u.test(letter) || WIDE.test(letter))
  return letters.slice(0, end === -1 ? letters.length : end).join('')
}

const share = (sorted: readonly number[], of: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * of))] ?? 0
const sorted = (numbers: readonly number[]) => numbers.toSorted((a, b) => a - b)

/** nobody measures a line to the letter: what was set to fill it may still end a little short */
const SLACK = 6
/** as far in as a line may begin and still go on with the one before it */
const IN_BY = 28
/** as far in as the words after a number are set under one another */
const HANGING_MOST = 160
/** as far in as the first line of a paragraph is set: one farther in is set to the right */
const FIRST_BY = 200
/** so much farther down than lines usually are, something else begins */
const WIDER = 1.45
/** a text whose lines are longer than this was broken by nobody, and one with shorter ones is a list */
const TYPED_MOST = 130
const TYPED_LEAST = 36
/** as many of its lines have to be full for a text to have been broken by hand */
const TYPED_SHARE = 0.4

/** a line that begins small after one that ended nothing: no paragraph does, wherever it is set */
const inMidSentence = (before: SourceLine, line: SourceLine) =>
  /^\p{Ll}/u.test(line.text) && !ENDS.test(before.text) && widthOf(before.text) >= TYPED_LEAST

/**
 * Two lines set differently: in another size always, and heavier or in other
 * letters where a sentence had ended or the later one is a heading by its
 * words as well. Part of a sentence may be set apart, and run over a line.
 */
const setApart = (before: SourceLine, line: SourceLine): boolean => {
  const [one, other] = [before.look, line.look]
  const [large = 0, small = 0] = [one?.size, other?.size]
  if (large > 0 && small > 0 && Math.abs(large - small) > Math.min(large, small) * 0.08) return true
  const heavier = (one?.bold ?? false) !== (other?.bold ?? false)
  const lettered = one?.face !== undefined && other?.face !== undefined && one.face !== other.face
  if (!heavier && !lettered) return false
  return (
    ENDS.test(before.text) || (!/^\p{Ll}/u.test(line.text) && soundsLikeHeading(line.text.trim()))
  )
}

/** so few lines begin farther out than the rest that they are no margin */
const STRAY = 0.03

/** where lines begin that go on with a paragraph: as far out as any but a stray few */
const marginOf = (lefts: readonly number[]): number => {
  const all = sorted(lefts)
  const many = (left: number) => all.filter((one) => one >= left && one <= left + SLACK).length
  return all.find((left) => many(left) > all.length * STRAY) ?? all[0] ?? 0
}

/** as wide as a line of a paragraph is at least, where a list has things of a few words */
const FULL_LEAST = 24

/**
 * The edge the lines around each run to, where they are set narrower than
 * the rest of the file: a box, a quotation, a page of another size. Lines
 * right under one another, as far apart each time, two of them as long as
 * each other and long enough to be no list of names, one of which ends in the
 * middle of a sentence.
 */
const ownEdges = (
  lines: readonly SourceLine[],
  skipped: (at: number) => boolean,
): readonly (number | undefined)[] => {
  const edges = lines.map((): number | undefined => undefined)
  const close = (from: number, to: number) => {
    const some = lines.slice(from, to)
    const right = Math.max(...some.map(({ place }) => place![2]))
    const full = some.filter(({ place, text }) => {
      const letter = (place![2] - place![0]) / Math.max(1, widthOf(text))
      return place![2] >= right - 2 * letter - SLACK && widthOf(text) >= FULL_LEAST
    })
    const runsOn = full.some((line) => !ENDS.test(line.text))
    if (some.length >= 3 && full.length >= 2 && runsOn) edges.fill(right, from, to)
  }
  let from = 0
  /** how far apart the lines are that stand together */
  let step = 0
  for (const [at, line] of lines.entries()) {
    const before = lines[at - 1]
    const down = (line.place?.[1] ?? 0) - (before?.place?.[1] ?? 0)
    const under =
      before !== undefined &&
      !skipped(at) &&
      !skipped(at - 1) &&
      line.place !== null &&
      before.place !== null &&
      line.page === before.page &&
      line.column === before.column &&
      down > 0 &&
      (at - from === 1 || Math.abs(down - step) <= step * 0.15) &&
      down <= (line.place[3] - line.place[1]) * 2.6 &&
      Math.abs(line.place[0] - before.place[0]) < HANGING_MOST
    if (under) {
      step = down
      continue
    }
    if (at - from >= 3) close(from, at)
    from = at
  }
  if (lines.length - from >= 3) close(from, lines.length)
  return edges
}

const placed = (
  lines: readonly SourceLine[],
  skipped: (at: number) => boolean,
  begins: (at: number) => boolean,
): readonly boolean[] => {
  const goesOn = lines.map(() => false)
  const set = lines.filter(({ place }, at) => place !== null && !skipped(at))
  if (set.length < 3) return goesOn
  const margin = marginOf(set.map(({ place }) => place![0]))
  const steps = lines.flatMap(({ place, page }, at) => {
    const before = lines[at - 1]
    const step = (place?.[1] ?? 0) - (before?.place?.[1] ?? 0)
    return place === null || before?.place == null || before.page !== page || step <= 0
      ? []
      : [step]
  })
  const usual = share(sorted(steps), 0.5)
  const own = ownEdges(lines, skipped)
  for (const [at, line] of lines.entries()) {
    const before = lines[at - 1]
    if (before === undefined || skipped(at) || skipped(at - 1)) continue
    if (line.place === null || before.place === null) continue
    // the edge its own column runs to, where a page has several
    const [l, t, r] = line.place
    const [beforeLeft, beforeTop, beforeRight] = before.place
    const beside = set.filter(
      ({ place, page, column }) =>
        place![0] < beforeRight - SLACK &&
        place![2] > beforeLeft + SLACK &&
        (before.column === undefined || (page === before.page && column === before.column)),
    )
    const together = own[at] !== undefined && own[at - 1] === own[at]
    const edge = Math.min(
      share(sorted(beside.map(({ place }) => place![2])), 0.95),
      together ? own[at]! : 1000,
    )
    // and the one it begins at, where it is not the first
    const left =
      beforeLeft < margin + FIRST_BY ? margin : marginOf(beside.map(({ place }) => place![0]))
    const letter = (r - l) / Math.max(1, widthOf(line.text))
    const word = firstWord(line.text)
    const gap = WIDE.test(word) ? 0 : 1
    const wide = before.page === line.page && t > beforeTop && t - beforeTop > usual * WIDER
    if (wide && !together) continue
    if (setApart(before, line)) continue
    // what stands in brackets by itself after the end of a sentence is a remark on what follows
    if (ENDS.test(before.text) && BRACKETED.test(line.text.trim())) continue
    if (inMidSentence(before, line) && !begins(at)) {
      goesOn[at] = true
      continue
    }
    if (beforeRight + (widthOf(word) + gap) * letter <= edge - SLACK) continue
    // one column goes on in the next where its last line is full and ends nothing
    if (line.column !== undefined && line.page === before.page && line.column !== before.column) {
      goesOn[at] = !ENDS.test(before.text) && !begins(at)
      continue
    }
    const ran = goesOn[at - 1]! || beforeLeft < left + FIRST_BY
    const outer = ran && (l < left + IN_BY || l < beforeLeft - SLACK)
    const under = goesOn[at - 1]! && Math.abs(l - beforeLeft) <= SLACK
    const hanging =
      !goesOn[at - 1]! && begins(at - 1) && l > beforeLeft + SLACK && l < beforeLeft + HANGING_MOST
    goesOn[at] = outer || under || hanging
  }
  return goesOn
}

/** a text broken by whoever typed it, at the same width all the way */
const typed = (
  lines: readonly SourceLine[],
  skipped: (at: number) => boolean,
): readonly boolean[] => {
  const none = lines.map(() => false)
  const widths = lines.map(({ text }) => widthOf(text.trimEnd()))
  const edge = share(sorted(widths), 0.95)
  if (lines.length < 6 || edge > TYPED_MOST || edge < TYPED_LEAST) return none
  const goesOn = lines.map((line, at) => {
    if (at === 0 || skipped(at) || skipped(at - 1)) return false
    const word = firstWord(line.text)
    return widths[at - 1]! + widthOf(word) + (WIDE.test(word) ? 0 : 1) > edge
  })
  const run = goesOn.flatMap((one, at) => (one ? [lines[at - 1]!.text] : []))
  // whoever breaks lines by hand breaks them in the middle of sentences
  const broken = run.filter((text) => !ENDS.test(text)).length
  return run.length >= lines.length * TYPED_SHARE && broken >= run.length * 0.6 ? goesOn : none
}

/**
 * Which lines go on with the sentence of the line before them.
 *
 * A line that had room for the first word of the next one ended there. One
 * that had none ran on, unless the next begins farther in or farther down
 * than lines of one paragraph do.
 */
export const wrapsIn = (
  lines: readonly SourceLine[],
  /** rows and headings, which nothing runs on from or into */
  skipped: (at: number) => boolean,
  /** whether a line begins with a number, and may have its words hanging under one another */
  begins: (at: number) => boolean,
): readonly boolean[] =>
  lines.some(({ place }) => place !== null) ? placed(lines, skipped, begins) : typed(lines, skipped)

/**
 * Two lines of one sentence as one: letters of an alphabet need the space the
 * break stood for, and a word may have been broken itself. Whether a stroke
 * at the end of a line is the word's own is told by the rest of the text.
 */
export const joined = (one: string, other: string, words: ReadonlySet<string>): string => {
  const [last, first] = [[...one].at(-1) ?? '', [...other][0] ?? '']
  if (one === '' || other === '') return one + other
  const spaced = /[\p{sc=Hangul}]/u
  if (!spaced.test(last) && !spaced.test(first) && (WIDE.test(last) || WIDE.test(first))) {
    return one + other
  }
  const [start, end] = [/\p{L}+(?=-$)/u.exec(one)?.[0], /^\p{Ll}+/u.exec(other)?.[0]]
  if (start !== undefined && end !== undefined) {
    return words.has((start + end).toLowerCase()) ? one.slice(0, -1) + other : one + other
  }
  return `${one.trimEnd()} ${other.trimStart()}`
}

/** a heading says what follows and is no sentence of its own */
export const HEADING_MOST = 40

/** what a heading does not end with; a question may be one, and so may what ends in a bracket */
const GOES_ON = /[。；;！!：:，,、.…]\s*$/u

/** words that stand in one pair of brackets, and nothing else */
export const BRACKETED = /^[（(【[]\s*([^（(【[）)】\]]+)[）)】\]]$/u

/** a day or a number by itself names nothing that follows it */
const ONLY_FIGURES = /^[\p{N}\p{P}\p{S}\s年月日号]*$/u
/** neither does an address of the network */
const ADDRESS = /^\S*(?:www\.|:\/\/|@\w)\S*$/iu

/** whether words alone may be a heading: few of them, and no end or middle of a sentence */
export const soundsLikeHeading = (text: string): boolean => {
  // capitals say it already, whatever point is put after them
  const plain = inCapitals(text) ? text.replace(/[.]\s*$/u, '') : text
  return (
    !ONLY_FIGURES.test(plain) &&
    !ADDRESS.test(plain) &&
    widthOf(plain) <= HEADING_MOST * 2 &&
    !GOES_ON.test(plain) &&
    !/[，,；;。]/u.test(plain)
  )
}

/**
 * Whether words may name what follows them where others in their place do:
 * two or three things with a comma between them, more than a heading that
 * stands by itself would have.
 */
export const mayName = (text: string): boolean =>
  !ONLY_FIGURES.test(text) &&
  !text.includes('\n') &&
  widthOf(text) <= HEADING_MOST * 2 &&
  !/[。；;！!？?：:]|[.](?:\s|$)/u.test(text)

/** a line set in the middle of its page, with room on both sides of it */
export const inMiddle = ({ place, look }: SourceLine): boolean =>
  look?.centred === true ||
  (place !== null && Math.abs(place[0] + place[2] - 1000) < 24 && place[0] > 160)

/** a line set to the right side of its page: who wrote it, and when */
export const setRight = ({ place }: SourceLine): boolean =>
  place !== null && place[0] > 480 && place[0] + place[2] > 1_080

/** whether it ends in saying that something follows */
export const opens = (text: string): boolean => /[：:]\s*$/u.test(text)

/** words in capitals throughout, in a script that has them */
const inCapitals = (text: string) =>
  (text.match(/\p{Lu}/gu)?.length ?? 0) >= 4 && !/\p{Ll}/u.test(text)

/** so much larger than the rest, it was set to be seen */
const LARGER = 1.12
/** letters other than those of the rest set a line apart where few lines have them */
const OTHER_FACE = 0.3

/** the lines set to stand out as headings do: larger, heavier or in the middle of the page */
export const standingOut = (lines: readonly SourceLine[]): ReadonlySet<number> => {
  const sizes = sorted(
    lines.flatMap(({ look, text }) =>
      look?.size === undefined ? [] : [...text].map(() => look.size!),
    ),
  )
  const body = share(sizes, 0.5)
  const heavy = lines.filter(({ look }) => look?.bold).length > lines.length * 0.5
  const loud = lines.filter(({ text }) => inCapitals(text)).length > lines.length * 0.5
  const left = share(sorted(lines.flatMap(({ place }) => (place === null ? [] : [place[0]]))), 0.2)
  // which letters the file is set in, and how much of it in each
  const faces = new Map<string, number>()
  let all = 0
  for (const { look, text } of lines) {
    if (look?.face === undefined) continue
    faces.set(look.face, (faces.get(look.face) ?? 0) + text.length)
    all += text.length
  }
  return new Set(
    lines.flatMap((line, at) => {
      const { look, place, text } = line
      if (!soundsLikeHeading(text.trim())) return []
      const larger = look?.size !== undefined && look.size > body * LARGER
      const bold = look?.bold === true && !heavy
      const middle = inMiddle(line) && (place === null || place[0] > left + 60)
      const capitals = !loud && inCapitals(text)
      const smaller = look?.size !== undefined && look.size < body
      const other = !smaller && look?.face !== undefined && faces.get(look.face)! < all * OTHER_FACE
      return larger || bold || middle || capitals || other ? [at] : []
    }),
  )
}

/** how a line is set, but for its size */
const styleOf = ({ look, text }: SourceLine): string =>
  [
    look?.face ?? '',
    look?.bold ? 'b' : '',
    look?.centred ? 'c' : '',
    inCapitals(text) ? 'C' : '',
  ].join('|')

/** sizes a printer rounds differently are the same to whoever reads */
const sizeStep = (size: number) => Math.round(size * 2) / 2

/**
 * How lines rank as headings: by their size first. Of two ways of setting
 * them in one size, the one that stands right above the other more often than
 * under it is the outer one.
 */
export const ranksOf = (
  lines: readonly SourceLine[],
  headed: readonly boolean[],
): readonly number[] => {
  const above = new Map<string, Map<string, number>>()
  const keys = lines.map((line) => {
    const size = line.look?.size
    return size === undefined ? null : `${String(sizeStep(size))} ${styleOf(line)}`
  })
  const sizeOf = (key: string) => Number(key.split(' ')[0])
  for (const [at, key] of keys.entries()) {
    const next = keys[at + 1]
    if (key === null || next == null || key === next || !headed[at] || !headed[at + 1]) continue
    if (sizeOf(key) !== sizeOf(next)) continue
    const known = above.get(key) ?? new Map<string, number>()
    above.set(key, known.set(next, (known.get(next) ?? 0) + 1))
  }
  const under = (key: string) =>
    [...(above.get(key) ?? [])].flatMap(([other, many]) =>
      many > (above.get(other)?.get(key) ?? 0) ? [other] : [],
    )
  /** how many of them stand one under another below it */
  const height = (key: string, seen: ReadonlySet<string>): number =>
    seen.has(key)
      ? 0
      : Math.max(0, ...under(key).map((other) => 1 + height(other, new Set([...seen, key]))))
  const heights = new Map<string, number>()
  return keys.map((key) => {
    if (key === null) return 0
    const known = heights.get(key) ?? height(key, new Set())
    heights.set(key, known)
    // never as much as half a point, whatever stands under it
    return sizeOf(key) + Math.min(known, 9) / 100
  })
}
