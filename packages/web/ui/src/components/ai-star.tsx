import { useId } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '../theme/tokens.stylex.ts'

const turning = stylex.keyframes({
  '50%': { transform: 'rotate(90deg) scale(0.82)' },
  to: { transform: 'rotate(180deg)' },
})
const styles = stylex.create({
  star: { display: 'block', flexShrink: 0 },
  sized: (size: number) => ({ width: size, height: size }),
  from: { stopColor: tokens.generatedFrom },
  to: { stopColor: tokens.generatedTo },
  works: {
    animationName: { default: turning, '@media (prefers-reduced-motion: reduce)': 'none' },
    animationDuration: '1.8s',
    animationTimingFunction: 'cubic-bezier(0.5, 0, 0.3, 1)',
    animationIterationCount: 'infinite',
  },
})

/**
 * The assistant itself: one star, filled. Wherever it speaks, waits or is
 * called for it is this one, so that it is known again at any size. What a
 * model does or wrote on a page has the open star instead (`AiMark`): there
 * are many of those, and filled ones would weigh too much.
 */
export function AiStar({
  size = 16,
  working = false,
}: {
  readonly size?: number
  /** it turns for as long as the assistant is at work */
  readonly working?: boolean
}) {
  const id = useId()
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      {...stylex.props(styles.star, styles.sized(size), working && styles.works)}
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" {...stylex.props(styles.from)} />
          <stop offset="1" {...stylex.props(styles.to)} />
        </linearGradient>
      </defs>
      <path
        fill={`url(#${id})`}
        d="M12 2.2c.5 5.3 4.3 9.2 9.8 9.8-5.5.6-9.3 4.5-9.8 9.8-.5-5.3-4.3-9.2-9.8-9.8 5.5-.6 9.3-4.5 9.8-9.8Z"
      />
    </svg>
  )
}
