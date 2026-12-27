import * as stylex from '@stylexjs/stylex'

// Where a rail changes shape: too narrow for a name beside its icon, it has
// the name under it. The rail's own width decides, whoever made it so - a
// reader who folded it, a page that has no room for more - so nothing drawn in
// it has to know which.
export const rail = stylex.defineConsts({
  slim: '@container rail (max-width: 139.98px)',
})
