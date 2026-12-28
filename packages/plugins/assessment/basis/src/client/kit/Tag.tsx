import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

const styles = stylex.create({
  tag: {
    display: 'inline-block',
    flexShrink: 0,
    paddingInline: 7,
    borderRadius: 6,
    fontSize: 12,
    lineHeight: '21px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  due: {
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${marks.due} 20%, transparent)`,
  },
  ok: {
    color: tokens.successForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.success} 13%, transparent)`,
  },
  line: {
    backgroundColor: 'transparent',
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
})

/** a word on how something stands */
export function Tag({
  children,
  tone,
}: {
  readonly children: ReactNode
  readonly tone?: 'due' | 'ok' | 'line' | undefined
}) {
  return <span {...stylex.props(styles.tag, tone !== undefined && styles[tone])}>{children}</span>
}
