import * as stylex from '@stylexjs/stylex'

// The columns of the statement, the same in every kind of line: what it is
// about, how full it is, what it came to, and out of how much. Every amount
// stands in one column, so they are read down it; what belongs to what is told
// by where the names begin. A phone has no room for how full a group is.
export const statement = stylex.defineConsts({
  columns: 'minmax(0, 1fr) 132px 92px 60px',
  phone: 'minmax(0, 1fr) auto 58px',
  /** from where how the total came about stands beside the statement (AtWidth 1200) */
  beside: '@media (min-width: 1200px)',
  roomy: '@media (min-width: 1600px)',
  /** a line's ground reaches past its words on both sides */
  outset: '10px',
})
