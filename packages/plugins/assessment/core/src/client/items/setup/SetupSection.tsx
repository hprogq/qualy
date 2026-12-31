import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

const styles = stylex.create({
  part: { marginBlockStart: { default: 38, [breakpoints.phone]: 32, ':first-child': 0 } },
  heading: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 12,
    margin: 0,
    fontSize: 16,
    lineHeight: '24px',
    fontWeight: 600,
  },
  owes: { fontSize: 13, fontWeight: 400, color: tokens.warningForeground },
  aside: {
    marginInlineStart: 'auto',
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  card: {
    marginBlockStart: 14,
    borderRadius: 18,
    boxShadow: `0 0 0 1px ${tokens.border}`,
  },
})

/** a part of a page, under a name of its own */
export function SetupSection({
  name,
  owes,
  aside,
  children,
}: {
  name: string
  /** what is wanting of it, or wrong with it */
  owes?: string | undefined
  /** at the far end of the line it is named in */
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <section data-enters="" {...stylex.props(styles.part)}>
      <h2 {...stylex.props(styles.heading)}>
        {name}
        {owes !== undefined && (
          <span data-slot="setup-owes" {...stylex.props(styles.owes)}>
            {owes}
          </span>
        )}
        {aside !== undefined && <span {...stylex.props(styles.aside)}>{aside}</span>}
      </h2>
      {children}
    </section>
  )
}

/** what is set in a part, with an edge around it */
export function SetupCard({ children }: { children: ReactNode }) {
  return <div {...stylex.props(styles.card)}>{children}</div>
}
