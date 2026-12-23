import * as stylex from '@stylexjs/stylex'

/**
 * The room the round's paper is given, which is what its head folds by: the
 * rail and the assistant beside it take from the window whatever they take.
 */
export const paperPage = stylex.defineConsts({
  name: 'paper-page',
  /** finding goes under the page's name; a thumb's screen, or a desk with much beside it */
  narrow: '@container paper-page (max-width: 679.98px)',
})
