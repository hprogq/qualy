import * as stylex from '@stylexjs/stylex'

// The colours a mark says something with, as against the ones a surface or a
// word is drawn in: a segment of a claim's ring, a piece of a strip, a bar.
//
// Four of them and no more, and each means one thing on every page of a
// round: settled is done and counts, due waits on whoever is reading, past
// is behind, ahead has not come yet. A refusal is past, not red: red is left
// for what is unread and for points taken away.
export const marks = stylex.defineConsts({
  settled: 'color-mix(in oklab, var(--q-success) 45%, var(--q-success-foreground))',
  due: 'var(--q-warning)',
  past: 'color-mix(in oklab, var(--q-foreground) 38%, transparent)',
  ahead: 'color-mix(in oklab, var(--q-foreground) 9%, transparent)',
})
