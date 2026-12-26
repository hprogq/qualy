import type { StripPiece } from '@qualy/ui/strip'

// How full a group is, in pieces. A share that is there shows as one piece at
// the least, and what is missing from the whole as one: neither rounds away.

/** so many of `many` for a share, with neither some nor nearly all rounded to nothing or to all */
export const countOf = (share: number, many: number): number =>
  share <= 0 ? 0 : share >= 1 ? many : Math.min(many - 1, Math.max(1, Math.round(share * many)))

export const piecesOf = (
  {
    full,
    beyond = 0,
  }: {
    /** how much of what may count does */
    readonly full: number
    /** how much of all of it went past the limit, and counts for nothing */
    readonly beyond?: number
  },
  many: number,
): readonly StripPiece[] => {
  const over = countOf(beyond, many)
  const ink = countOf(full, many - over)
  return Array.from({ length: many }, (_, at) => ({
    tone: at < ink ? 'ink' : at < many - over ? 'ahead' : 'due',
  }))
}
