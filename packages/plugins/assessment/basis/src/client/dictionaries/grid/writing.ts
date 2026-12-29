import type { Column } from '../../../dictionaries/columns.ts'
import type { Pick } from './Picks.tsx'
import type { Spot } from './choice.ts'
import * as m from '#messages'

/** a cell somebody is writing in */
export interface Writing extends Spot {
  readonly text: string
  /** begun by typing over what is there, or opened to go on with it */
  readonly how: 'typed' | 'opened'
  /** which of the choices the hand is at, where it is one of a few */
  readonly at: number
}

/** what may be chosen for a cell of a column; null for one that is written freely */
export const picksOf = (
  column: { readonly kind: Column['kind']; readonly options?: readonly string[] },
  { text, how }: { readonly text: string; readonly how: Writing['how'] },
): readonly Pick[] | null => {
  const all: readonly Pick[] | null =
    column.kind === 'flag'
      ? [
          { value: 'true', label: m.rows_yes() },
          { value: 'false', label: m.rows_no() },
        ]
      : column.kind === 'choice'
        ? (column.options ?? []).map((value) => ({ value, label: value }))
        : null
  if (all === null) return null
  const sought = text.trim().toLowerCase()
  // one that was only opened shows all there are, whatever the cell says
  if (how === 'opened' || sought === '') return all
  const found = all.filter(({ label }) => label.toLowerCase().includes(sought))
  const there = all.some(({ label }) => label.toLowerCase() === sought)
  return column.kind === 'choice' && !there
    ? [...found, { value: text.trim(), label: text.trim(), fresh: true }]
    : found
}

/** what a cell comes to say once it is left as it was written */
export const writtenOf = (column: Column, writing: Writing): string => {
  const picks = picksOf(column, writing)
  if (picks === null) return writing.text.trim()
  if (writing.how === 'opened' && writing.at < 0) return writing.text.trim()
  if (writing.text.trim() === '' && writing.at < 0) return ''
  return picks[Math.max(0, writing.at)]?.value ?? writing.text.trim()
}
