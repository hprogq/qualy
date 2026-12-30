import * as stylex from '@stylexjs/stylex'

// The room the page of rounds is laid out by: its paper, which is a container
// of this name (Paper.tsx). A window of a small laptop is as wide as any and
// has little height, so the ring and what stands under it are drawn smaller
// by the height, and the column beside them gives way by the width.
export const rounds = stylex.defineConsts({
  mid: '@container rounds (min-height: 660px) and (max-height: 759.98px)',
  low: '@container rounds (max-height: 659.98px)',
  /** a narrower column beside the round in front */
  close: '@container rounds (min-width: 900px) and (max-width: 1239.98px)',
  /** none: what stood in it goes under the round */
  under: '@container rounds (max-width: 899.98px)',
  /** a corner of the paper is free for a few others */
  corner: '@container rounds (min-width: 1396px)',
})

/** the paper's edge, opaque: where two pieces of it meet they are one line */
export const paper = stylex.defineConsts({
  edge: 'color-mix(in srgb, var(--q-foreground) 11%, var(--q-background))',
})
