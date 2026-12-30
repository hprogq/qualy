// Where the name of a round may be broken over two lines: between its words,
// never inside one, and never between a number and what it counts.
//
// Chinese is written without spaces, and a browser left to itself breaks it
// between any two characters: "综合素 / 质测评". The words are told by the
// platform's own dictionary, and dictionaries differ - between a server and a
// browser as between two browsers - so a page a server drew says what it was
// drawn by, and the browser takes that over with the page (Broken.tsx).

const HAN = /\p{Script=Han}/u
/** what opens belongs to the word after it */
const OPENS = /[\p{Ps}\p{Pi}]$/u
/** every other mark belongs to the word before it */
const CLINGS = /^[^\p{L}\p{N}\p{Ps}\p{Pi}\s]/u

/** what a unit of any organization is: its own name comes before it, and is one with it */
const UNIT = /(?:学院|大学|学校|学部|研究院|研究所|医院|公司|集团|中心|委员会|协会)$/
/** the longest a name of one is before it may be broken like any other words */
const UNIT_MOST = 10
/** what stands between two words of one name */
const JOINS = /^[与和及或的之兼暨]$/

const segmenter =
  typeof Intl === 'object' && 'Segmenter' in Intl
    ? new Intl.Segmenter('zh', { granularity: 'word' })
    : undefined

const alone = (word: string) => [...word].length === 1 && HAN.test(word)

/** the places a line may end, in order: at a space, or before the word that begins there */
export const cutsOf = (name: string): readonly number[] => {
  if (segmenter === undefined) {
    return [...name.matchAll(/ /g)].map(({ index }) => index)
  }
  const words = [...segmenter.segment(name)].map(({ segment, index }) => ({ segment, index }))
  const cuts: number[] = []
  // where what stands together now began
  let from = 0
  for (const [at, { segment, index }] of words.entries()) {
    if (at === 0) continue
    const before = words[at - 1]!.segment
    if (/^\s+$/.test(segment)) {
      const next = words[at + 1]?.segment ?? ''
      // "2024 级": a number and the one character it counts by
      if (alone(next) && /\d$/.test(before)) continue
      cuts.push(index)
      from = index + segment.length
      continue
    }
    if (/^\s+$/.test(before) || OPENS.test(before) || CLINGS.test(segment)) continue
    if (JOINS.test(before)) continue
    // a single character is no word to begin a line with, nor to leave behind on one
    if (alone(segment) || [...name.slice(from, index)].length < 2) continue
    // only a script that has no spaces is broken where there is none
    if (!HAN.test(before.at(-1)!) && !HAN.test(segment)) continue
    cuts.push(index)
    from = index
  }
  // from the last place that is no word of the name: the beginning, a space or a bracket
  let begins = 0
  const kept = new Set(cuts)
  for (const { segment, index } of words) {
    const end = index + segment.length
    if (/^\s+$/.test(segment)) begins = end
    else if (OPENS.test(segment) || CLINGS.test(segment)) begins = end
    else if (UNIT.test(segment)) {
      if (end - begins <= UNIT_MOST) {
        for (const at of cuts) if (at > begins && at < end) kept.delete(at)
      }
      begins = end
    }
  }
  return cuts.filter((at) => kept.has(at))
}

export interface Piece {
  readonly text: string
  /** short, and with something in it a browser would break at by itself */
  readonly whole: boolean
  /** what stands after it: a space, or nothing where the line may end all the same */
  readonly after: ' ' | '' | null
}

/** a name as the pieces a line is made of; put together again they are the name */
export const piecesOf = (name: string, cuts: readonly number[]): readonly Piece[] => {
  const pieces: Piece[] = []
  let from = 0
  for (const at of [...cuts, name.length]) {
    const text = name.slice(from, at)
    const space = name[at] === ' '
    pieces.push({
      text,
      whole: /[\d-]| /.test(text) && text.length <= 16,
      after: at === name.length ? null : space ? ' ' : '',
    })
    from = space ? at + 1 : at
  }
  return pieces
}
