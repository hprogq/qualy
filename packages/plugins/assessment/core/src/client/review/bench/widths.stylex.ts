import * as stylex from '@stylexjs/stylex'

// Where the bench changes shape, by the room it has itself: the assistant may
// stand beside it, and a window of one width leaves two very different rooms.
export const bench = stylex.defineConsts({
  /** no room for the rules beside the claim and its papers: they come out over them */
  narrow: '@container bench (max-width: 1179.98px)',
})
