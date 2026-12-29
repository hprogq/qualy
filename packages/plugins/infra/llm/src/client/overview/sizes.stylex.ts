import * as stylex from '@stylexjs/stylex'

/** what the page and its outline have in common, so that one takes the place of the other */
export const sizes = stylex.defineConsts({
  /** an ability with nothing in it that takes a line more than two */
  tall: '84px',
  gap: '10px',
})

/** where there is room for one column only: by the sheet's own width, an open assistant takes some of it */
export const room = stylex.defineConsts({
  narrow: '@container overview (max-width: 759.98px)',
})
