import * as stylex from '@stylexjs/stylex'

// The colours the figures of a round are drawn in. What has a place, or is
// still out, is in ink; what stands close to a line is in the colour of what
// is worth a look; everything else is one of a few greys, by how much of it
// there is.
export const tones = stylex.defineConsts({
  ink: 'var(--q-foreground)',
  near: 'var(--q-warning)',
  passed: 'color-mix(in oklab, var(--q-success) 78%, var(--q-surface))',
  passedAhead: 'color-mix(in oklab, var(--q-success) 28%, var(--q-surface))',
  grey6: 'color-mix(in oklab, var(--q-foreground) 60%, var(--q-surface))',
  grey5: 'color-mix(in oklab, var(--q-foreground) 48%, var(--q-surface))',
  grey4: 'color-mix(in oklab, var(--q-foreground) 38%, var(--q-surface))',
  grey3: 'color-mix(in oklab, var(--q-foreground) 28%, var(--q-surface))',
  grey2: 'color-mix(in oklab, var(--q-foreground) 19%, var(--q-surface))',
  grey1: 'color-mix(in oklab, var(--q-foreground) 13%, var(--q-surface))',
  bare: 'color-mix(in oklab, var(--q-foreground) 6%, var(--q-surface))',
  nearAhead: 'color-mix(in oklab, var(--q-warning) 38%, var(--q-surface))',
})
