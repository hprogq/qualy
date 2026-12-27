import * as stylex from '@stylexjs/stylex'
import { Skeleton as MSkeleton, type SkeletonProps } from '@mantine/core'
import { clsx } from 'clsx'

import { tokens } from '../theme/tokens.stylex.ts'

// A piece of grey of any size, in the look every outline is drawn in
// (outline/bone.tsx). Size stays the consumer's business - callers shape it
// with classes (or StyleX) exactly as before. No size props are exposed
// beyond the widget's own, so there is no second, stronger channel for a
// class to lose against.

const breathe = stylex.keyframes({
  '0%': { opacity: 1 },
  '50%': { opacity: 0.42 },
  '100%': { opacity: 1 },
})

const styles = stylex.create({
  // the widget paints two layers over whatever it holds; only the grey one is wanted
  look: {
    '::before': { display: 'none' },
    '::after': {
      backgroundColor: `color-mix(in oklab, ${tokens.foreground} 9%, transparent)`,
      animationName: { default: breathe, '@media (prefers-reduced-motion: reduce)': 'none' },
      animationDuration: '1900ms',
      animationDelay: 'var(--bone-at, 0ms)',
      animationTimingFunction: 'ease-in-out',
    },
  },
})

function Skeleton({
  className,
  ...props
}: React.ComponentProps<'div'> &
  Pick<SkeletonProps, 'height' | 'width' | 'radius' | 'circle' | 'animate' | 'visible'>) {
  return (
    <MSkeleton
      data-slot="skeleton"
      className={clsx(stylex.props(styles.look).className, className)}
      {...props}
    />
  )
}

export { Skeleton }
