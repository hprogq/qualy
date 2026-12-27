import * as stylex from '@stylexjs/stylex'
import type { ComponentProps, ReactNode } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

const styles = stylex.create({
  key: {
    position: 'relative',
    zIndex: 1,
    display: 'inline-grid',
    width: 27,
    height: 28,
    flexShrink: 0,
    placeItems: 'center',
    padding: 0,
    borderWidth: 0,
    borderRadius: 7,
    backgroundColor: {
      default: 'transparent',
      ':hover:not(:disabled)': tokens.hoverSurface,
    },
    color: { default: tokens.mutedForeground, ':hover:not(:disabled)': tokens.foreground },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'pointer', ':disabled': 'default' },
    opacity: { default: null, ':disabled': 0.45 },
  },
})

/** a key drawn as a mark alone; what it is called is said beside it (`@qualy/ui/hints`) */
export function IconKey({
  label,
  hint = label,
  xstyle,
  children,
  ...rest
}: Omit<ComponentProps<'button'>, 'aria-label' | 'className' | 'style'> & {
  readonly label: string
  /** where more is to be said than what it is called */
  readonly hint?: string
  readonly xstyle?: stylex.StyleXStyles
  readonly children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      data-hint={hint}
      {...rest}
      {...stylex.props(styles.key, xstyle)}
    >
      {children}
    </button>
  )
}
