import * as stylex from '@stylexjs/stylex'
import { ShareRing } from '@qualy/ui/ring'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Safety } from './safety.ts'
import * as m from '#messages'

// How well an account is kept: the figure, in a ring of what it is made of.

const styles = stylex.create({
  seat: { position: 'relative', display: 'grid', flexShrink: 0, placeItems: 'center' },
  figure: {
    position: 'absolute',
    fontWeight: 600,
    letterSpacing: '-0.02em',
    fontVariantNumeric: 'tabular-nums',
    color: tokens.foreground,
  },
  size: (size: number) => ({ fontSize: Math.round(size * 0.3) }),
})

export function SafetyRing({ safety, size }: { safety: Safety; size: number }) {
  return (
    <span data-testid="safety-ring" data-score={safety.score} {...stylex.props(styles.seat)}>
      <ShareRing
        shares={safety.shares}
        size={size}
        label={m.safety_scoreOf({ score: safety.score })}
      />
      <span aria-hidden {...stylex.props(styles.figure, styles.size(size))}>
        {safety.score}
      </span>
    </span>
  )
}
