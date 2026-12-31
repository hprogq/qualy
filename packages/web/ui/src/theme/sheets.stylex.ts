import * as stylex from '@stylexjs/stylex'

/**
 * From where a second sheet has room beside the first. The room is that of the
 * two of them and not the window's: a rail and the assistant beside it take
 * from the window whatever they take.
 */
export const sheets = stylex.defineConsts({
  /** beside a page with its contents, and a page wide enough to be read in two columns */
  wide: '@container sheets (min-width: 1404px)',
  /** beside a page that is worked on */
  near: '@container sheets (min-width: 1080px)',
  /** beside a page of short lines */
  close: '@container sheets (min-width: 820px)',
})
