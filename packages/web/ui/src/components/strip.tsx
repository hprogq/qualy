import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'

import { marks } from '../theme/marks.stylex.ts'
import { tokens } from '../theme/tokens.stylex.ts'

// A length of something, in small upright pieces: how far along a stage is,
// where in it a deadline falls, how many are done.
//
// Pieces rather than a bar, because what is read off it is a share and a
// place, and a piece that is told apart - taller, in another colour - marks a
// place without a label of its own.

const REDUCE = '@media (prefers-reduced-motion: reduce)'
const breathing = stylex.keyframes({ '50%': { opacity: 0.35 } })

const styles = stylex.create({
  strip: { display: 'flex', height: 16, alignItems: 'flex-end', gap: 3, overflow: 'hidden' },
  piece: {
    height: 10,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    borderRadius: 1.5,
    transitionProperty: 'background-color',
    transitionDuration: '150ms',
  },
  tall: { height: 16 },
  busy: {
    animationName: { default: breathing, [REDUCE]: 'none' },
    animationDuration: '1.6s',
    animationTimingFunction: 'ease-in-out',
    animationIterationCount: 'infinite',
  },
  ink: { backgroundColor: tokens.foreground },
  settled: { backgroundColor: marks.settled },
  due: { backgroundColor: marks.due },
  past: { backgroundColor: marks.past },
  ahead: { backgroundColor: marks.ahead },
})

export type StripTone = 'ink' | 'settled' | 'due' | 'past' | 'ahead'

export interface StripPiece {
  readonly tone: StripTone
  /** stands out from the rest: the place the strip is about */
  readonly tall?: boolean
  /** it is being worked on just now */
  readonly busy?: boolean
}

export function Strip({
  pieces,
  label,
  xstyle,
}: {
  pieces: readonly StripPiece[]
  /** what it shows, for a reader who cannot see it; none where the words beside it say it all */
  label?: string
  xstyle?: StyleXStyles
}) {
  return (
    <div
      data-slot="strip"
      {...(label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
      {...stylex.props(styles.strip, xstyle)}
    >
      {pieces.map((piece, index) => (
        <span
          key={index}
          data-tone={piece.tone}
          {...stylex.props(
            styles.piece,
            piece.tall === true && styles.tall,
            piece.busy === true && styles.busy,
            styles[piece.tone],
          )}
        />
      ))}
    </div>
  )
}

/** a strip of `count` pieces with one place on it: what is before it, the place, and what is after */
export const stripWithMark = (
  count: number,
  /** how far along the place is, from 0 to 1 */
  share: number,
): readonly StripPiece[] => {
  const at = Math.min(count - 1, Math.max(0, Math.round(share * (count - 1))))
  return Array.from({ length: count }, (_, index) =>
    index === at
      ? { tone: 'due', tall: true }
      : { tone: index < at ? ('ink' as const) : ('ahead' as const) },
  )
}
