import * as stylex from '@stylexjs/stylex'

/** how the panel and what is in it moves */
export const panel = stylex.defineConsts({
  /** where somebody has asked for things to keep still */
  still: '@media (prefers-reduced-motion: reduce)',
  /** how everything of it comes to rest */
  go: 'cubic-bezier(0.3, 0.8, 0.2, 1)',
})
