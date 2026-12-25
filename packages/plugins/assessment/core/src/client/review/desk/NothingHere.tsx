import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

const styles = stylex.create({
  none: {
    position: 'sticky',
    insetInlineStart: 0,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 2,
    paddingBlock: { default: 84, [breakpoints.phone]: 56 },
    paddingInline: 28,
    textAlign: 'center',
  },
  title: { margin: 0, fontSize: 16, lineHeight: '24px', fontWeight: 600 },
  says: { margin: 0, maxWidth: 420, color: tokens.surfaceMutedForeground, textWrap: 'pretty' },
  act: { marginBlockStart: 14 },
})

/** a list with nothing in it: that it is so, what comes next, and the one thing to do about it */
export function NothingHere({
  title,
  says,
  state,
  children,
}: {
  title: string
  says: string
  /** which kind of nothing this is */
  state: string
  children?: ReactNode
}) {
  return (
    <div role="status" data-testid="desk-empty" data-empty={state} {...stylex.props(styles.none)}>
      <p {...stylex.props(styles.title)}>{title}</p>
      <p {...stylex.props(styles.says)}>{says}</p>
      {children !== undefined && <div {...stylex.props(styles.act)}>{children}</div>}
    </div>
  )
}
