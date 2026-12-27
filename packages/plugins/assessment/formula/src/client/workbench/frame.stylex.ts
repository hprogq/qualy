import * as stylex from '@stylexjs/stylex'

// Where the editor of a formula changes shape, named once. The room is its
// own rather than the window's: the assistant beside it takes a third of the
// window or none of it.
export const bench = stylex.defineConsts({
  /** no room for a try beside the work; it is brought over the page instead */
  noSide: '@container bench (max-width: 1199.98px)',
  /** nor for the rail with its names beside their icons */
  slim: '@container bench (max-width: 979.98px)',
})
