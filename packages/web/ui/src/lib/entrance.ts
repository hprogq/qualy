import * as stylex from '@stylexjs/stylex'

// How things come onto a page that is there already (use-enters.ts asks
// whether it is): a strip is drawn out from its beginning, columns grow out of
// the line they stand on, the lines of a list follow one another, and so do the
// parts of a page that is come to. The first screen of a document has none of it, and neither has a reader who
// wants less motion.
//
// The keyframes stand in the stylesheet, under names every component shares.

const REDUCE = '@media (prefers-reduced-motion: reduce)'
const OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
/** how long the last of several waits for its turn, however many there are */
const SPREAD_MS = 240
/** lines past the first screenful have no need to be waited for */
const LINES = 10
/** from one part of a page to the next */
const PART_MS = 45

const turn = (at: number, of: number) =>
  `${String(Math.round((SPREAD_MS * at) / Math.max(1, of)))}ms`

export const entrance = stylex.create({
  /** a strip or a bar, from its beginning to its end */
  drawn: {
    animationName: { default: 'q-draw-out', [REDUCE]: 'none' },
    animationDuration: '420ms',
    animationTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
    animationFillMode: 'backwards',
  },
  /** one of several columns, out of the line they stand on */
  grows: (at: number, of: number) => ({
    transformOrigin: 'bottom',
    animationName: { default: 'q-grow-up', [REDUCE]: 'none' },
    animationDuration: '360ms',
    animationDelay: turn(at, of),
    animationTimingFunction: OUT,
    animationFillMode: 'backwards',
  }),
  /** one line of a list after another */
  comes: (at: number) => ({
    animationName: { default: 'q-come-up', [REDUCE]: 'none' },
    animationDuration: '240ms',
    animationDelay: turn(Math.min(at, LINES), LINES),
    animationTimingFunction: OUT,
    animationFillMode: 'backwards',
  }),
  /** one part of a page after another, the first of them so long after the page */
  rises: (at: number, after: string) => ({
    animationName: { default: 'q-rise-in', [REDUCE]: 'none' },
    animationDuration: '380ms',
    animationDelay: `calc(${after} + ${String(at * PART_MS)}ms)`,
    animationTimingFunction: OUT,
    animationFillMode: 'backwards',
  }),
})
