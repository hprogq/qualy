import type { ReactNode, Ref } from 'react'
import * as stylex from '@stylexjs/stylex'
import { AtWidth } from '@qualy/ui/at-width'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// One thing opened inside the round, with a column of its own beside it.
//
// The column stands where the shell's rail stood, which the shell stands
// down for as long as this one is in the page (`data-screen-aside`), so a
// screen that opens one person or one question has the rail's room for what
// belongs to it instead of adding a second column beside the first. Under a
// desk's width there is no column to lend, and the screen shows the same
// things some other way.
//
// Each side scrolls by itself, and says for itself how: the frame only gives
// both the height it is given.

const styles = stylex.create({
  root: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: { default: 'column', [breakpoints.desktop]: 'row' },
  },
  // as wide as the shell's own rail column is when it is lent
  column: {
    display: 'flex',
    width: 280,
    flexShrink: 0,
    flexDirection: 'column',
    borderRightWidth: 1,
    borderRightStyle: 'solid',
    borderRightColor: tokens.border,
  },
  // still there, with whatever was typed into it and how far it was read
  away: { display: 'none' },
})

export function AsideFrame({
  ref,
  aside,
  away = false,
  label,
  pending = false,
  testId,
  asideTestId,
  children,
}: {
  ref?: Ref<HTMLDivElement>
  /** what stands in the column; left out, the work has the whole width and the rail stays */
  aside?: ReactNode
  /** the column lends its room to the work for now, and the rail does not come back for it */
  away?: boolean
  /** the column's spoken name */
  label?: string | undefined
  /** the outline of a screen still on its way */
  pending?: boolean
  testId: string
  asideTestId: string
  children: ReactNode
}) {
  const column = aside !== undefined
  return (
    <div
      ref={ref}
      data-testid={testId}
      data-screen-aside={column ? '' : undefined}
      aria-busy={pending || undefined}
      {...stylex.props(styles.root)}
    >
      {column && (
        <AtWidth from={1024}>
          <aside
            data-testid={asideTestId}
            aria-label={label}
            {...stylex.props(styles.column, away && styles.away)}
          >
            {aside}
          </aside>
        </AtWidth>
      )}
      {children}
    </div>
  )
}
