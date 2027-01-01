import type { ReactNode } from 'react'

import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'
import { tokens } from '../../theme/tokens.stylex.ts'
import { breakpoints } from '../../theme/breakpoints.stylex.ts'

const styles = stylex.create({
  facts: {
    display: 'grid',
    minWidth: 0,
    columnGap: 24,
    rowGap: 12,
  },
  // One fact a line, each beside its name: for a narrow place, such as a card.
  // The names have a width in common, so that lists one below another line up.
  factsOne: {
    gridTemplateColumns: 'minmax(4.5em, max-content) minmax(0, 1fr)',
    columnGap: 12,
    rowGap: 6,
    margin: 0,
    fontSize: 13,
    lineHeight: 1.6,
  },
  factLine: { display: 'contents' },
  factName: { color: tokens.mutedForeground },
  factSaid: { minWidth: 0, margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  factsTwo: {
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  },
  factsThree: {
    gridTemplateColumns: {
      default: 'repeat(3, minmax(0, 1fr))',
      [breakpoints.phone]: 'repeat(2, minmax(0, 1fr))',
    },
  },
  factsFour: {
    gridTemplateColumns: {
      default: 'repeat(4, minmax(0, 1fr))',
      [breakpoints.phone]: 'repeat(2, minmax(0, 1fr))',
    },
  },
  fact: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 2,
  },
  factLabel: {
    fontSize: '0.75rem',
    lineHeight: '1rem',
    color: tokens.mutedForeground,
  },
  factValue: {
    minWidth: 0,
    fontSize: '0.875rem',
    lineHeight: '1.25rem',
    textWrap: 'var(--q-tidy-wrap)',
  },
})

/**
 * What is true about the open thing, as a row of short label-value pairs, or
 * as one line each in a place too narrow for a row.
 */
export function Facts({
  columns = 4,
  items,
  xstyle,
}: {
  columns?: 1 | 2 | 3 | 4
  items: readonly { label: string; value: ReactNode }[]
  xstyle?: StyleXStyles
}) {
  return (
    <dl
      {...stylex.props(
        styles.facts,
        columns === 1 && styles.factsOne,
        columns === 2 && styles.factsTwo,
        columns === 3 && styles.factsThree,
        columns === 4 && styles.factsFour,
        xstyle,
      )}
    >
      {items.map((item) => (
        <div key={item.label} {...stylex.props(columns === 1 ? styles.factLine : styles.fact)}>
          <dt {...stylex.props(columns === 1 ? styles.factName : styles.factLabel)}>
            {item.label}
          </dt>
          <dd {...stylex.props(columns === 1 ? styles.factSaid : styles.factValue)}>
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}
