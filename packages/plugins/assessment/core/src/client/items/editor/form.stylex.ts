import * as stylex from '@stylexjs/stylex'

// The widths the form answers to are its own, never the window's.
//
// It stands between a list of questions and a panel, and the assistant may
// be docked beside all of it, so a wide window says nothing about how much
// room is left for a row of three things. The column the form is laid out in
// is a named container, and what has to fold folds by that.
export const form = stylex.defineConsts({
  name: 'question-form',
  /** too narrow for a label beside its control, or for a table's columns */
  narrow: '@container question-form (max-width: 559.98px)',
})

/**
 * The bar over the form, which is as wide as the form and its panel are
 * together: what it can say in full depends on that and on nothing else.
 */
export const bar = stylex.defineConsts({
  name: 'question-work',
  /** the version and when it was saved give way first */
  tight: '@container question-work (max-width: 899.98px)',
  /** a phone, or a desk with the assistant beside it: one key in words, the rest in the menu */
  narrow: '@container question-work (max-width: 619.98px)',
  /** the panel beside the form gives some of its width up */
  snug: '@container question-work (max-width: 1119.98px)',
  /** no room for the panel beside the form, unless somebody asks for it */
  single: '@container question-work (max-width: 979.98px)',
  /** nor then: it is laid over the form instead */
  laid: '@container question-work (max-width: 859.98px)',
})
