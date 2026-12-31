import type { ComponentProps, ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { SparkleIcon } from 'lucide-react'
import { generated } from '@qualy/ui/generated'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

const styles = stylex.create({
  glyph: { flexShrink: 0 },
  sized: (size: number) => ({ width: size, height: size }),
  key: {
    display: 'inline-flex',
    height: { default: 32, [breakpoints.phone]: 40 },
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    paddingInline: 9,
    borderWidth: 0,
    borderRadius: 8,
    fontSize: 14,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'pointer', ':disabled': 'default' },
    opacity: { default: 1, ':disabled': 0.5 },
  },
})

/** what a model wrote, and nobody has looked over */
export function Sparkle({ size = 15, says = true }: { readonly size?: number; says?: boolean }) {
  return (
    <SparkleIcon
      {...(says ? { role: 'img', 'aria-label': m.generated() } : { 'aria-hidden': true })}
      {...stylex.props(generated.mark, styles.glyph, styles.sized(size))}
    />
  )
}

/** asks a model for something */
export function AiKey({
  children,
  xstyle,
  ...key
}: Omit<ComponentProps<'button'>, 'className' | 'style'> & {
  readonly children: ReactNode
  readonly xstyle?: stylex.StyleXStyles
}) {
  return (
    <button type="button" {...key} {...stylex.props(styles.key, xstyle)}>
      <Sparkle says={false} />
      <span {...stylex.props(generated.ink)}>{children}</span>
    </button>
  )
}
