import * as stylex from '@stylexjs/stylex'

// Where a workbench changes shape, named once. The room is its own rather
// than the window's: the assistant beside it takes a third of the window or
// none of it.
export const bench = stylex.defineConsts({
  /** no room for a column of its own beside the work; what is in it is brought over the page instead */
  noSide: '@container bench (max-width: 1199.98px)',
  /** nor for the rail with its names beside their icons */
  slim: '@container bench (max-width: 979.98px)',
  /** the sheet's edge as it looks on the page, and opaque: the rail's chosen entry takes it away */
  edge: 'color-mix(in srgb, var(--q-foreground) 11%, var(--q-background))',
})
