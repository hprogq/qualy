import * as stylex from '@stylexjs/stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Decided } from './decided.ts'
import { runPieces } from './run-pieces.ts'

// How far a run has got: a piece for each claim while there is room for one
// each, a stretch of the run for each piece past that. The ones dealt with
// are told by what was decided of them, the one on the desk stands taller.

const styles = stylex.create({
  strip: {
    display: 'flex',
    minWidth: 0,
    height: 20,
    flexGrow: 0,
    flexShrink: 1,
    flexBasis: 440,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 3,
  },
  fill: { flexGrow: 1, flexBasis: '0%', gap: 2 },
  piece: {
    height: 11,
    minWidth: 1,
    maxWidth: 9,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    borderRadius: 1.5,
    backgroundColor: marks.ahead,
  },
  here: { height: 18, backgroundColor: tokens.foreground },
  approve: { backgroundColor: marks.settled },
  reject: { backgroundColor: marks.past },
  supplement: { backgroundColor: marks.due },
  escalate: { backgroundColor: tokens.surfaceMutedForeground },
  ahead: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 16%, transparent)` },
})

export function RunStrip({
  handled,
  at,
  total,
  room = 60,
  fill = false,
}: {
  /** what was decided in this sitting, in the order it was */
  handled: readonly Decided[]
  /** the place of the one on the desk, from nought */
  at: number
  total: number
  /** how many pieces there is room for */
  room?: number
  fill?: boolean
}) {
  return (
    <div aria-hidden data-testid="run-strip" {...stylex.props(styles.strip, fill && styles.fill)}>
      {runPieces(handled, at, total, room).map((tone, index) => (
        <span key={index} data-tone={tone} {...stylex.props(styles.piece, styles[tone])} />
      ))}
    </div>
  )
}
