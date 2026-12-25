import * as stylex from '@stylexjs/stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { type Claims, piecesOf } from './standing.ts'

const styles = stylex.create({
  pieces: { display: 'inline-flex', flexShrink: 0, gap: 1.5 },
  piece: { width: 4, height: 10, borderRadius: 1 },
  settled: { backgroundColor: marks.settled },
  ink: { backgroundColor: tokens.foreground },
  past: { backgroundColor: marks.past },
  faint: { backgroundColor: marks.past },
  due: { backgroundColor: marks.due },
  soon: { backgroundColor: marks.due },
  halted: { backgroundColor: tokens.warningForeground },
  none: { backgroundColor: marks.ahead },
})

/** what somebody filed, a piece to a claim in the ink of how it stands */
export function ClaimPieces({ claims, room = 7 }: { claims: Claims; room?: number }) {
  const pieces = piecesOf(claims, room)
  return pieces.length === 0 ? null : (
    <span aria-hidden {...stylex.props(styles.pieces)}>
      {pieces.map((tone, at) => (
        <span key={at} {...stylex.props(styles.piece, styles[tone])} />
      ))}
    </span>
  )
}
