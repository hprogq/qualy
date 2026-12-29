import * as stylex from '@stylexjs/stylex'

// How much room the text of a charter has: beside its file, by itself, and
// with room left over for who goes by a clause of it.

export const paper = stylex.defineConsts({
  name: 'charter-text',
  roomy: '@container charter-text (min-width: 1040px)',
  tight: '@container charter-text (max-width: 599.98px)',
})
