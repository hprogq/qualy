import type { ScoreMove } from './moves.ts'

// A claim on the statement, the change that put it there and its place on the
// line of the total are one thing in three places: pointing at any of them
// shows the others.

export type Near = { readonly claim: string } | { readonly move: string }

export interface Tie {
  readonly claims: ReadonlySet<string>
  readonly moves: ReadonlySet<string>
}

const NOTHING: ReadonlySet<string> = new Set()
export const LOOSE: Tie = { claims: NOTHING, moves: NOTHING }

export const tieOf = (near: Near | null, moves: readonly ScoreMove[]): Tie => {
  if (near === null) return LOOSE
  if ('claim' in near)
    return {
      claims: new Set([near.claim]),
      moves: new Set(
        moves.flatMap((move) =>
          move.claims.some(({ entryId }) => entryId === near.claim) ? [move.position] : [],
        ),
      ),
    }
  const move = moves.find(({ position }) => position === near.move)
  return {
    claims: new Set(move?.claims.map(({ entryId }) => entryId) ?? []),
    moves: new Set([near.move]),
  }
}
