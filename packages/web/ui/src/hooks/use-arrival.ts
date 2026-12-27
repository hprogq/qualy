import * as stylex from '@stylexjs/stylex'

import { useArrives } from '../components/outline/standing.ts'

const sharpen = stylex.keyframes({ from: { opacity: 0.2 } })

const styles = stylex.create({
  arrives: {
    animationName: { default: sharpen, '@media (prefers-reduced-motion: reduce)': 'none' },
    animationDuration: '220ms',
    animationTimingFunction: 'ease-out',
  },
})

/**
 * What takes the place of an outline comes in over it: the grey turns into the
 * words it stood for. Nothing where no outline was - what the page came with,
 * or what was there at once, is simply there.
 */
export const useArrival = (): stylex.StyleXStyles => useArrives() && styles.arrives
