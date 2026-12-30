import * as stylex from '@stylexjs/stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// How a ring of pieces comes onto a page that is come to: full, and then running
// down to what is left, as the time it tells of did. One that nothing runs out of
// gets its tone round the same way, and so does one that takes the place of a
// faint one, which stood there until it was known.

const REDUCE = '@media (prefers-reduced-motion: reduce)'
/** how long the last piece waits for its turn, and how long each takes */
const RUN_MS = 620
const PIECE_MS = 140

const dark = stylex.keyframes({ from: { stroke: tokens.foreground } })
const due = stylex.keyframes({ from: { stroke: marks.due } })
const faint = stylex.keyframes({
  from: { stroke: `color-mix(in oklab, ${tokens.foreground} 12%, transparent)` },
})

const styles = stylex.create({
  turn: (delay: string) => ({
    animationDuration: `${String(PIECE_MS)}ms`,
    animationDelay: delay,
    animationTimingFunction: 'ease-out',
    animationFillMode: 'backwards',
  }),
  dark: { animationName: { default: dark, [REDUCE]: 'none' } },
  due: { animationName: { default: due, [REDUCE]: 'none' } },
  faint: { animationName: { default: faint, [REDUCE]: 'none' } },
})

/** the pieces go quickly at first, and come to rest where the ring stands now */
const turnAt = (piece: number, of: number) =>
  `${String(Math.round(RUN_MS * (1 - (1 - (piece + 1) / of) ** (1 / 2.2))))}ms`

export type RingComes = 'full' | 'faint' | false

/** the entrance of one piece of a ring; `gone` of its `pieces` have run out, or null where none do */
export const runningDown = (
  piece: number,
  {
    from,
    gone,
    pieces,
    isDue,
  }: { from: RingComes; gone: number | null; pieces: number; isDue: boolean },
) => {
  if (from === false) return null
  if (gone === null) return [styles.turn(turnAt(piece, pieces)), styles.faint]
  if (from === 'faint')
    return piece < gone ? null : [styles.turn(turnAt(piece - gone, pieces - gone)), styles.faint]
  return piece < gone ? [styles.turn(turnAt(piece, gone)), isDue ? styles.due : styles.dark] : null
}

/** it is there already, and does nothing of what it was going to come with */
export const standsAlready = (thing: Element | null): void => {
  for (const one of thing?.getAnimations({ subtree: true }) ?? [])
    if (one instanceof CSSAnimation) one.cancel()
}

/** how much of its width the ring in the overview takes, which is drawn with room around it */
export const DIAL_SHARE = 220 / 252

/** the ring of a round, which goes with its reader from one page to the next (use-carried.ts) */
export const ringOf = (batchId: string): string => `round:${batchId}`
