import type { FoundAt } from '../finding.ts'
import { bare } from './letters.ts'
import { type Located, named, type Sheet, type SheetLine } from './sheets.ts'

// From what an answer rests on to a place somebody can be shown.

/** how wide a letter is beside one that fills its square, as far as that can be said of any typeface */
const widthOf = (letter: string): number =>
  /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\u3000-\u303f\uff00-\uff60]/u.test(letter)
    ? 1
    : /\s/u.test(letter)
      ? 0.35
      : 0.55

/** as few letters as are worth pointing at by themselves */
const PART_LEAST = 2
/** and as much of a line that pointing at the line says the same */
const PART_MOST = 0.85

/**
 * Where in a line some words of it stand, by how wide the letters before them
 * are. A line is read from one end to the other; the cells of a table are not,
 * and of those the whole row is shown.
 */
export const placeWithin = (
  { text, place }: SheetLine,
  words: readonly string[],
): SheetLine['place'] => {
  if (place === null || text.includes(' | ')) return place
  const [l, t, r, b] = place
  const letters = [...text]
  // which letter of the line each one that counts is
  const from: number[] = []
  let own = ''
  for (const [at, letter] of letters.entries()) {
    const said = bare(letter)
    for (let n = 0; n < said.length; n++) from.push(at)
    own += said
  }
  for (const one of words.map(bare)) {
    const at = [...one].length < PART_LEAST ? -1 : own.indexOf(one)
    if (at === -1 || one.length > own.length * PART_MOST) continue
    const [first, last] = [from[at]!, from[at + one.length - 1]!]
    const wide = (until: number) =>
      letters.slice(0, until).reduce((sum, letter) => sum + widthOf(letter), 0)
    const share = (r - l) / wide(letters.length)
    return [Math.round(l + wide(first) * share), t, Math.round(l + wide(last + 1) * share), b]
  }
  return place
}

/** as much of a line as is any use beside a mark */
const WORDS_MOST = 200
/** as many letters as are looked for on lines nobody named */
const WHOLE = 4
/** more places than this are no longer a place */
const SPOTS_MOST = 6

const partsOf = (words: string) =>
  words
    .split(/[；;、，,|/\s]|\.{3}|…/u)
    .map(bare)
    .filter((part) => part.length > 1)

/**
 * The lines an answer names, or, where it names none that hold what it says
 * it read, the ones that do.
 */
export const spotsOf = (
  sheets: readonly Sheet[],
  lines: readonly string[],
  words: string,
  /** what of it is to be pointed at, the first of these that stands there */
  about: readonly string[] = [words],
): readonly FoundAt[] => {
  const parts = partsOf(words)
  const holds = ({ line }: Located) => {
    const text = bare(line.text)
    return parts.some((part) => text.includes(part))
  }
  const given = named(sheets, lines)
  const held = given.filter(holds)
  // two letters stand on every other line, and say nothing of where
  const whole = parts.filter((part) => [...part].length >= WHOLE)
  const everywhere =
    held.length === 0 && whole.length > 0
      ? sheets
          .flatMap((sheet) => sheet.lines.map((line) => ({ sheet, line })))
          .filter(({ line }) => whole.some((part) => bare(line.text).includes(part)))
      : []
  const at = held.length > 0 ? held : everywhere.length > 0 ? everywhere : given
  return at.slice(0, SPOTS_MOST).map(({ sheet, line }) => ({
    attachmentId: sheet.attachmentId,
    page: sheet.page,
    place: placeWithin(line, about),
    words: line.text.slice(0, WORDS_MOST),
  }))
}
