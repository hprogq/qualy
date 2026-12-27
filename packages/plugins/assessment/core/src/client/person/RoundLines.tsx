import * as stylex from '@stylexjs/stylex'
import { linkStyles } from '@qualy/ui/link-styles'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink } from '@qualy/web-runtime'
import { membershipWords } from './membership-words.ts'
import type { Membership } from './RoundsTable.tsx'
import * as m from '#messages'

// The latest rounds somebody takes part in, in the column at the side.

const styles = stylex.create({
  line: {
    paddingBlock: 8,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '20px',
  },
  under: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 12,
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  name: { overflowWrap: 'anywhere', textUnderlineOffset: 3 },
})

export function RoundLines({ items }: { items: readonly Membership[] }) {
  return items.map(({ batch, membership }) => (
    <div key={batch.id} {...stylex.props(styles.line)}>
      <PageLink
        page="assessment/batch"
        params={{ batchId: batch.id }}
        className={stylex.props(linkStyles.link, styles.name).className}
      >
        {batch.name}
      </PageLink>
      <span {...stylex.props(styles.under)}>
        <span>{membership.anchorNodeName ?? m.person_anchorGone()}</span>
        <span>{membershipWords(membership.status)}</span>
      </span>
    </div>
  ))
}
