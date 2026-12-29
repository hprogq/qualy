import type { Column } from '../../../dictionaries/columns.ts'
import { cellWords } from '../../words/dictionary-words.ts'
import type { Row } from '../sheet/state.ts'

// How wide a column is by itself: as what stands in it, held between what can
// be read and what leaves room for the others. What the rows are known by
// takes whatever is left.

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
  [...text.slice(0, 60)].reduce((sum, letter) => sum + letterWidth(letter), 0)

/** the room around the words of a cell, and what else stands in the head of a column */
const AROUND = 28
const BESIDE = 74

const ROOM: Readonly<Record<Column['kind'], readonly [number, number]>> = {
  text: [128, 264],
  number: [104, 168],
  date: [128, 168],
  choice: [112, 200],
  flag: [96, 160],
}
/** where there are only a few, each has the room to be read at a glance */
const FEW = 4
const FEW_LEAST = 190
export const MAIN_LEAST = 280
/** as many rows as say how wide a column is */
const LOOKED_AT = 200

export const widthsOf = (
  columns: readonly Column[],
  rows: readonly Row[],
  main: string,
): ReadonlyMap<string, number> => {
  const some = rows.slice(0, LOOKED_AT)
  return new Map(
    columns.map((column) => {
      if (column.key === main) return [column.key, MAIN_LEAST]
      const [least, most] = ROOM[column.kind]
      const head = wordsWidth(column.name) + BESIDE
      const cells = some.map(({ cells: own }) =>
        wordsWidth(cellWords(column, own[column.key] ?? '')),
      )
      const asked = Math.max(head, Math.ceil(Math.max(0, ...cells) + AROUND))
      const own = Math.min(most, Math.max(least, asked))
      return [column.key, columns.length <= FEW ? Math.max(FEW_LEAST, own) : own]
    }),
  )
}
