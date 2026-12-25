import * as stylex from '@stylexjs/stylex'

// Where a paper changes shape. Its own room rather than the window's: the
// same paper is a page of its own, and stands beside the settings it is
// decided by.
export const paper = stylex.defineConsts({
  /**
   * Two lists beside each other, where each says no more than who and what. It
   * ends where three begin: of two rules that both hold, which one wins is not
   * the stylesheet's to say.
   */
  two: '@container paper (min-width: 760px) and (max-width: 1119.98px)',
  /** and three */
  three: '@container paper (min-width: 1120px)',
  /** two, where each says a little more */
  twoWider: '@container paper (min-width: 1076px)',
})
