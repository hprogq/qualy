import * as stylex from '@stylexjs/stylex'

// The columns of the statement, the same in every kind of line: what it is
// about, then the amount of a claim, of a question and of a group, each in a
// column of its own. A phone has room for one amount beside the name.
export const statement = stylex.defineConsts({
  columns: 'minmax(0, 1fr) minmax(78px, max-content) 78px 124px',
  phone: 'minmax(0, 1fr) auto',
  /** a line's ground reaches past its words on both sides */
  outset: '10px',
})
