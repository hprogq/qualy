import * as stylex from '@stylexjs/stylex'

// How many columns the front page has room for under what waits, by the room
// the page itself has: the shell's rail beside it is folded or not.
export const desk = stylex.defineConsts({
  two: '@container desk (min-width: 680px)',
  three: '@container desk (min-width: 960px)',
})
