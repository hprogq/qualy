import * as stylex from '@stylexjs/stylex'

// Where a list of claims has room for a column to each thing it says of one,
// by the room the list itself has: beside its contents and a question's
// requirements the same window leaves it half as much.
export const list = stylex.defineConsts({
  wide: '@container claims (min-width: 600px)',
})
