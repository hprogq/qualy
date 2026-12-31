import * as stylex from '@stylexjs/stylex'

/** how much of a list is faded at either end, as a length a browser can take from one to another */
export const ends = stylex.defineVars({
  above: stylex.types.length('0px'),
  below: stylex.types.length('0px'),
})
