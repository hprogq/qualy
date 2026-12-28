import type { DictionaryColumn, DictionaryRow } from '../../api.ts'
import { cellWords } from '../../words/dictionary-words.ts'

// How wide a column is by itself: as what stands in it, held between what can
// be read and what leaves room for the others. It only grows as pages are
// turned, so that nothing moves back and forth under the hand.

const WIDE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\u3000-\u303f\uff00-\uffef]/u

/** about how wide a letter is set, near enough to tell a column by */
const letterWidth = (letter: string): number => {
  if (WIDE.test(letter)) return 14
  if (/[%@MWmw]/u.test(letter)) return 13
  // figures are set in columns, and so is the stroke between them
  if (/[\p{Nd}-]/u.test(letter)) return 9.1
  if (/\p{Lu}/u.test(letter)) return 10
  return /[\p{P}\s]/u.test(letter) ? 5.4 : 7.8
}
const wordsWidth = (text: string): number =>
  [...text].reduce((sum, letter) => sum + letterWidth(letter), 0)

/** the room around the words of a cell, and before the name of a column with its drawing */
const AROUND = 24
const BEFORE = 20
const TAG = 42

const ROOM: Readonly<Record<DictionaryColumn['kind'], readonly [number, number]>> = {
  text: [96, 264],
  number: [84, 168],
  date: [120, 168],
  choice: [84, 200],
  flag: [76, 160],
}
const NAME_ROOM = [180, 320] as const

export const widthsOf = (
  columns: readonly DictionaryColumn[],
  rows: readonly DictionaryRow[],
  before: ReadonlyMap<string, number>,
): ReadonlyMap<string, number> =>
  new Map(
    columns.map((column) => {
      const [least, most] = column.role === 'name' ? NAME_ROOM : ROOM[column.kind]
      const head = wordsWidth(column.name) + BEFORE + (column.role === null ? 0 : TAG)
      const cells = rows.map((row) => wordsWidth(cellWords(column, row.cells[column.key] ?? '')))
      const asked = Math.ceil(Math.max(head, ...cells) + AROUND)
      return [
        column.key,
        Math.max(before.get(column.key) ?? 0, Math.min(most, Math.max(least, asked))),
      ]
    }),
  )

/** whether any column is wider in one than in the other, or only in one of them */
export const sameWidths = (
  one: ReadonlyMap<string, number>,
  other: ReadonlyMap<string, number>,
): boolean => one.size === other.size && [...one].every(([key, width]) => other.get(key) === width)
