import * as stylex from '@stylexjs/stylex'

// Where a page a question is set up on changes shape. Its own room says so and
// not the window: a sheet may lie beside it, or the rail be folded.
export const setupPage = stylex.defineConsts({
  name: 'setup',
  middling: '@container setup (min-width: 900px) and (max-width: 1129.98px)',
  narrow: '@container setup (max-width: 899.98px)',
  /** too narrow for lists beside one another: one at a time */
  single: '@container setup (max-width: 999.98px)',
  /** three of them stand there, closer the less room there is */
  tight: '@container setup (min-width: 1000px) and (max-width: 1129.98px)',
  snug: '@container setup (min-width: 1130px) and (max-width: 1309.98px)',
  /** what reviewers keep in mind stands beside the document with little room for either */
  notesClose: '@container setup (min-width: 900px) and (max-width: 1299.98px)',
  /** in the hand, whichever way the window is turned */
  hand: '@container setup (max-width: 719.98px)',
})
