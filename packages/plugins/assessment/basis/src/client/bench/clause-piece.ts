// How a clause is called where it lies open beside a claim: other plugins
// open things of their own there.

const OURS = 'assessment-basis/clause/'

export const clausePiece = ({ id }: { readonly id: string }): string => `${OURS}${id}`

/** the clause a piece is, or null for one that is somebody else's */
export const clauseOfPiece = (piece: string): string | null =>
  piece.startsWith(OURS) ? piece.slice(OURS.length) : null
