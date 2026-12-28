import type { FoundAt } from '../finding.ts'
import { bare } from './letters.ts'
import { type Located, named, type Sheet } from './sheets.ts'

// From what an answer rests on to a place somebody can be shown.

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
    place: line.place,
    words: line.text.slice(0, WORDS_MOST),
  }))
}
