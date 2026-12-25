import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Ring } from '@qualy/ui/ring'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

const styles = stylex.create({
  head: { paddingInline: { default: 0, [breakpoints.phone]: layout.pageGutter } },
  title: { margin: 0, fontSize: 17, lineHeight: '26px', fontWeight: 600 },
  says: {
    margin: 0,
    marginBlockStart: 2,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'pretty',
  },
  under: { marginBlockStart: 14 },
  fine: {
    display: 'flex',
    alignItems: 'center',
    gap: 14,
    marginBlockStart: 20,
    marginInline: { default: 0, [breakpoints.phone]: layout.pageGutter },
    paddingBlock: 18,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
})

/** what the open kind is about, over what it found */
export function CheckHead({
  title,
  says,
  children,
}: {
  title: string
  says: string
  children?: ReactNode
}) {
  return (
    <div {...stylex.props(styles.head)}>
      <h3 {...stylex.props(styles.title)}>{title}</h3>
      <p {...stylex.props(styles.says)}>{says}</p>
      {children !== undefined && <div {...stylex.props(styles.under)}>{children}</div>}
    </div>
  )
}

/** nothing was found, or nothing of it is left to look at */
export function Fine({ children, clear = true }: { children: ReactNode; clear?: boolean }) {
  return (
    <div role="status" data-testid="check-fine" {...stylex.props(styles.fine)}>
      <Ring
        pieces={clear ? ['settled'] : ['past']}
        size={40}
        {...(clear ? { mark: 'check' as const } : {})}
      />
      <span>{children}</span>
    </div>
  )
}
