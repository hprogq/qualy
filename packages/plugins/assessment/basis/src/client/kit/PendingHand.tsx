import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { NamespacedId } from '@qualy/ui-contract'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink } from '@qualy/web-runtime'

const styles = stylex.create({
  one: {
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
    paddingBlock: '12px 13px',
    paddingInline: 16,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    listStyle: 'none',
  },
  way: {
    position: 'relative',
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 2,
    borderRadius: 6,
    color: 'inherit',
    textDecoration: 'none',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  name: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 16,
    lineHeight: '24px',
    fontWeight: 600,
  },
  under: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
    fontSize: 14,
    lineHeight: '21px',
    color: tokens.surfaceMutedForeground,
  },
  brought: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  acts: { display: 'flex', marginBlockStart: { default: 7, ':empty': 0 } },
})

/** one thing that waits, as a phone has it: what it is, how it stands, and what is to be done */
export function PendingHand({
  name,
  state,
  brought,
  acts,
  link,
  testId,
}: {
  readonly name: string
  readonly state: ReactNode
  readonly brought: string | null
  readonly acts: ReactNode
  /** the page it opens; missing where there is none of it yet */
  readonly link:
    | { readonly page: NamespacedId; readonly params: Readonly<Record<string, string>> }
    | undefined
  readonly testId: string
}) {
  const said = (
    <>
      <span {...stylex.props(styles.name)}>{name}</span>
      <span {...stylex.props(styles.under)}>
        {state}
        {brought !== null && <span {...stylex.props(styles.brought)}>{brought}</span>}
      </span>
    </>
  )
  return (
    <li data-testid={testId} {...stylex.props(styles.one)}>
      {link === undefined ? (
        <div {...stylex.props(styles.way)}>{said}</div>
      ) : (
        <PageLink {...link} className={stylex.props(styles.way).className}>
          {said}
        </PageLink>
      )}
      <div {...stylex.props(styles.acts)}>{acts}</div>
    </li>
  )
}
