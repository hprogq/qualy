import * as stylex from '@stylexjs/stylex'

// When the front page has room for the time beside what waits, by the room the
// page itself has: the shell's rail beside it is folded or not.
export const desk = stylex.defineConsts({
  beside: '@container desk (min-width: 900px)',
})
