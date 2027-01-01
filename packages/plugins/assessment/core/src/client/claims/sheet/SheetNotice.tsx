import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'

// What has to be known of a claim before anything else is read of it, at the
// top of the drawer it is open in.

const styles = stylex.create({
  notice: {
    marginBlockStart: 12,
    marginBlockEnd: 10,
    paddingBlock: 16,
    paddingInline: { default: 18, [breakpoints.phone]: 16 },
    borderRadius: tokens.radiusLg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.divider,
    backgroundColor: tokens.surfaceInset,
    lineHeight: '22px',
  },
  // it waits on the reader
  waits: {
    borderColor: `color-mix(in oklab, ${tokens.warning} 30%, transparent)`,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 9%, ${tokens.surface})`,
  },
  head: { display: 'flex', alignItems: 'baseline', gap: 12, fontWeight: 600 },
  at: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  says: {
    margin: 0,
    marginBlockStart: 4,
    overflowWrap: 'anywhere',
    whiteSpace: 'pre-wrap',
    textWrap: 'var(--q-tidy-wrap)',
  },
})

export function SheetNotice({
  kind,
  head,
  at = null,
  says = [],
  waits = false,
  children,
}: {
  kind: string
  head: string
  at?: string | null
  /** what is said under it, a line each; one that says nothing is left out */
  says?: readonly (string | null)[]
  waits?: boolean
  children?: ReactNode
}) {
  const { moment } = useWhen()
  return (
    <section
      data-testid="claim-notice"
      data-kind={kind}
      {...stylex.props(styles.notice, waits && styles.waits)}
    >
      <div {...stylex.props(styles.head)}>
        {head}
        {at !== null && <span {...stylex.props(styles.at)}>{moment(Date.parse(at))}</span>}
      </div>
      {says.map(
        (one) =>
          one !== null &&
          one.trim() !== '' && (
            <p key={one} {...stylex.props(styles.says)}>
              {one}
            </p>
          ),
      )}
      {children}
    </section>
  )
}
