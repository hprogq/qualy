// How far a row of the table is set in, by how deep it sits.

export const INDENT = 20
export const INDENT_NARROW = 12

/** what stands before a name: the seat of the fold control or the grip, and the gap after each part (styles.ts) */
const SEAT = 22
const LEAD_GAP = 4

/** where a row's words begin once stacked, for the line of facts under them */
export const wordsFrom = (depth: number) =>
  (depth === 0 ? 0 : depth * INDENT_NARROW + LEAD_GAP) + SEAT + LEAD_GAP
