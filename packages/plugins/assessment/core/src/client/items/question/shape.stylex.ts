import * as stylex from '@stylexjs/stylex'

/**
 * How the page of one question folds, by the room its sheet has: the rail, the
 * contents and the preview beside it take from the window whatever they take.
 */
export const questionSheet = stylex.defineConsts({
  name: 'question-sheet',
  // the two never hold at once: which of two such rules wins is nobody's to say
  middling: '@container question-sheet (min-width: 720px) and (max-width: 1059.98px)',
  narrow: '@container question-sheet (max-width: 719.98px)',
})
