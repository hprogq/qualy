import * as stylex from '@stylexjs/stylex'

// Where the sheet of the statistics changes shape: by its own room, whatever
// stands beside it. No two of them hold at once, since which of two rules
// that both hold would win is not the stylesheet's to say.
export const sheet = stylex.defineConsts({
  /** every column of every table, and the largest pieces */
  wide: '@container statistics (min-width: 1144px)',
  /** the same columns, drawn smaller */
  usual: '@container statistics (min-width: 924px) and (max-width: 1143.98px)',
  /** the columns nobody looks for first give way, and what stood beside a chart goes under it */
  tight: '@container statistics (max-width: 923.98px)',
})
