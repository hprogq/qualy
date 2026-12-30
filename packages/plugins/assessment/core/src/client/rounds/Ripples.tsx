import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// Circles going out from the ring in the middle of the page, each paler than
// the one inside it, and gone before the words under it begin.

/** how far out each of them is, and how much of it is left there */
const DESK = [
  [194, 0.1],
  [250, 0.085],
  [318, 0.072],
  [398, 0.06],
  [492, 0.05],
  [600, 0.042],
  [724, 0.036],
  [866, 0.03],
] as const
const HAND = [
  [140, 0.1],
  [182, 0.085],
  [232, 0.07],
  [292, 0.058],
] as const

const styles = stylex.create({
  ripples: {
    position: 'absolute',
    insetBlockStart: '50%',
    insetInlineStart: '50%',
    translate: '-50% -50%',
    pointerEvents: 'none',
    fill: 'none',
    stroke: tokens.foreground,
    maskImage: 'linear-gradient(to bottom, #000 calc(50% + 6px), transparent calc(50% + 222px))',
  },
  // the page begins under a bar there, and they are gone before it as well
  hand: {
    maskImage:
      'linear-gradient(to bottom, transparent calc(50% - 158px), #000 calc(50% - 112px), #000 calc(50% - 8px), transparent calc(50% + 138px))',
  },
})

export function Ripples({ hand = false }: { hand?: boolean }) {
  const circles = hand ? HAND : DESK
  const most = circles.at(-1)![0] + 1
  return (
    <svg
      aria-hidden
      width={most * 2}
      height={most * 2}
      viewBox={`${String(-most)} ${String(-most)} ${String(most * 2)} ${String(most * 2)}`}
      {...stylex.props(styles.ripples, hand && styles.hand)}
    >
      {circles.map(([radius, left]) => (
        <circle key={radius} r={radius} strokeOpacity={left} />
      ))}
    </svg>
  )
}
