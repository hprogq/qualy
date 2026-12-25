import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { points } from '../../claims/words.ts'
import type { ReviewDto } from '../dto.ts'
import * as m from '#messages'

// What the claim is judged by: the rule its question states, and the limits
// it stands under - how many a person may file, and how much their group
// counts for.

const styles = stylex.create({
  tab: { paddingBlockStart: 16, paddingBlockEnd: 16 },
  title: { margin: 0, fontSize: 13, lineHeight: '20px', fontWeight: 600 },
  rule: {
    margin: 0,
    marginBlockStart: 6,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    // a rule keeps the lines it was written in
    whiteSpace: 'pre-line',
    overflowWrap: 'anywhere',
    textWrap: 'pretty',
  },
  none: { color: tokens.mutedForeground },
  limits: { margin: 0, marginBlockStart: 18 },
  limit: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 14,
    paddingBlock: 8,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: { default: 13.5, [breakpoints.phone]: 14 },
    lineHeight: '20px',
  },
  name: { flexShrink: 0, maxWidth: '55%', color: tokens.mutedForeground },
  says: { minWidth: 0, margin: 0, marginInlineStart: 'auto', textAlign: 'end' },
  full: { color: tokens.warningForeground },
})

function Limit({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div {...stylex.props(styles.limit)}>
      <dt {...stylex.props(styles.name)}>{name}</dt>
      <dd {...stylex.props(styles.says)}>{children}</dd>
    </div>
  )
}

export function BasisTab({ review }: { review: ReviewDto }) {
  const { context } = review
  if (context === null) return null
  const { worth, basis } = context
  const { materialRange: range, maxEntries, approved } = worth
  // approving this one would take the last of them
  const last = maxEntries !== null && approved >= maxEntries - 1
  return (
    <div data-testid="bench-basis" {...stylex.props(styles.tab)}>
      <h3 {...stylex.props(styles.title)}>{m.entry_basis()}</h3>
      <p {...stylex.props(styles.rule, basis === null && styles.none)}>
        {basis ?? m.bench_noBasis()}
      </p>
      <dl {...stylex.props(styles.limits)}>
        <Limit name={m.bench_range()}>
          {m.table_between({ least: range.start, most: range.end })}
        </Limit>
        <Limit name={m.bench_mostClaims()}>
          {maxEntries === null ? (
            m.bench_noLimit()
          ) : (
            <span {...stylex.props(last && styles.full)}>
              {m.bench_mostClaimsSaid({ most: maxEntries, approved })}
            </span>
          )}
        </Limit>
        {worth.groups.map(({ name, cap }, index) => (
          <Limit key={index} name={m.bench_groupMost({ group: name })}>
            {cap === null ? m.bench_noLimit() : m.entries_points({ value: points(cap) })}
          </Limit>
        ))}
      </dl>
    </div>
  )
}
