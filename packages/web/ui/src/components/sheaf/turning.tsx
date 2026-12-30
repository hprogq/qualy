import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'

const turn = stylex.keyframes({ to: { transform: 'rotate(360deg)' } })
const styles = stylex.create({
  ring: {
    display: 'inline-block',
    flexShrink: 0,
    boxSizing: 'border-box',
    width: 17,
    height: 17,
    borderWidth: 2,
    borderStyle: 'solid',
    borderColor: 'color-mix(in oklab, currentColor 26%, transparent)',
    borderTopColor: 'currentColor',
    borderRadius: '50%',
    animationName: turn,
    animationDuration: '700ms',
    animationTimingFunction: 'linear',
    animationIterationCount: 'infinite',
  },
})

/** a plain ring that turns, in the ink of the key it stands in: what was pressed is being waited for */
export function Turning({ xstyle }: { readonly xstyle?: StyleXStyles }) {
  return <span aria-hidden data-turning="" {...stylex.props(styles.ring, xstyle)} />
}
