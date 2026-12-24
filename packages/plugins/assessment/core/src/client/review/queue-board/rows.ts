import { SUMMARY_FIELDS_MOST } from '../../../entry/summary.ts'
import type { InboxItemDto } from '../model.ts'

// How the rows of the queue divide the room they have.

/** the columns a row's parts stand in, shared by the head over the rows */
export const tracksOf = (count: number) =>
  [
    'minmax(9rem, 1.1fr)',
    ...['minmax(0, 1.3fr)', 'minmax(0, 1fr)', 'minmax(0, 1fr)'].slice(0, count),
    'min-content 7rem 14px',
  ].join(' ')

/** The server supplies the item's summary, in configured order, with blanks. */
export const answersOf = (row: InboxItemDto) =>
  row.values.filter((pair) => pair.files === null).slice(0, SUMMARY_FIELDS_MOST)

// Keep the preview small, and don't draw more rows than the known total.
export function skeletonRowsOf(total: number | undefined, scoped: boolean): readonly number[] {
  const preview = Math.min(3, Math.max(1, total ?? 3))
  return scoped || preview === 1 ? [preview] : [1, preview - 1]
}
