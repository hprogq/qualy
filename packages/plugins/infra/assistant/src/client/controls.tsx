import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { shared } from './shared.styles.ts'

/** a key that is only its drawing, as large as a hand or a pointer needs it */
export function IconAct({
  label,
  onPress,
  disabled = false,
  small = false,
  xstyle,
  children,
  ...rest
}: {
  label: string
  onPress: () => void
  disabled?: boolean
  /** beside something, rather than in a head */
  small?: boolean
  xstyle?: stylex.StyleXStyles
  children: ReactNode
  'aria-expanded'?: boolean
  'data-testid'?: string
}) {
  return (
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      title={label}
      aria-label={label}
      disabled={disabled}
      {...rest}
      {...stylex.props(small ? shared.smallKey : shared.key, xstyle)}
      onClick={onPress}
    >
      {children}
    </Button>
  )
}
