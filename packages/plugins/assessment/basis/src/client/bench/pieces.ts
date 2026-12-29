// How the things of this plugin are called where they lie open beside a
// claim: other plugins open things of their own there.

const CLAUSE = 'assessment-basis/clause/'
const DICTIONARY = 'assessment-basis/dictionary/'

const within = (kind: string, piece: string): string | null =>
  piece.startsWith(kind) ? piece.slice(kind.length) : null

export const clausePiece = ({ id }: { readonly id: string }): string => `${CLAUSE}${id}`
/** the clause a piece is, or null for one that is something else */
export const clauseOfPiece = (piece: string): string | null => within(CLAUSE, piece)

export const dictionaryPiece = ({ id }: { readonly id: string }): string => `${DICTIONARY}${id}`
export const dictionaryOfPiece = (piece: string): string | null => within(DICTIONARY, piece)
