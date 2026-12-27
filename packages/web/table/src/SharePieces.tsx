import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

const styles = stylex.create({
  pieces: { display: 'flex', minWidth: 0, gap: 2 },
  piece: {
    flexGrow: 1,
    height: 9,
    borderRadius: 1.5,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 9%, ${tokens.surface})`,
    transitionProperty: 'background-color',
    transitionDuration: '200ms',
  },
  on: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 52%, ${tokens.surface})` },
})

/** how much of a whole something is, in a few pieces; what there is any of is never drawn as none */
export function SharePieces({ share, of = 14 }: { share: number; of?: number }) {
  const on = Math.max(share > 0 ? 1 : 0, Math.round(share * of))
  return (
    <span aria-hidden {...stylex.props(styles.pieces)}>
      {Array.from({ length: of }, (_, at) => (
        <span key={at} {...stylex.props(styles.piece, at < on && styles.on)} />
      ))}
    </span>
  )
}
