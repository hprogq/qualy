import * as stylex from '@stylexjs/stylex'
import { initialsOf } from '@qualy/ui/initials'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// Who somebody is at a glance: the first of their name, in a round.

const styles = stylex.create({
  face: {
    display: 'grid',
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: '50%',
    fontWeight: 600,
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  size: (size: number) => ({ width: size, height: size, fontSize: Math.round(size * 0.33) }),
})

export function PersonFigure({ name, size }: { name: string; size: number }) {
  return (
    <span aria-hidden {...stylex.props(styles.face, styles.size(size))}>
      {initialsOf(name)}
    </span>
  )
}
