import * as stylex from '@stylexjs/stylex'

// Where the bench changes shape, by the room it has itself: the assistant may
// stand beside it, and a window of one width leaves two very different rooms.
export const bench = stylex.defineConsts({
  /** no room for the rules beside the claim and its papers: they come out over them */
  narrow: '@container bench (max-width: 1179.98px)',
})

// And where the claim's own lines do, by the room its column has: the reader
// draws it as wide as they like.
export const filed = stylex.defineConsts({
  tight: '@container filed (max-width: 471.98px)',
})

// How wide its two outer columns are: as the reader left them on this device
// (`@qualy/ui/column-handle`), and their share of the bench where they never
// moved them. What the papers need between them is taken from the claim's
// before it is taken from theirs, and from neither below what can be read.
export const columns = stylex.defineConsts({
  filed: 'var(--q-lead-column-width, clamp(424px, 29.6%, 512px))',
  side: 'min(var(--q-side-column-width, clamp(334px, 22.5%, 388px)), 45%)',
  papers: '320px',
})
