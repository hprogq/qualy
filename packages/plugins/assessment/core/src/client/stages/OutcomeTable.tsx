import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { spanWord } from '../claims/words.ts'
import type { Outcome } from './arranging.ts'
import { useStageTimes } from './words.ts'
import * as m from '#messages'

// What the stages become: each with when it was to begin and will, and how
// long it was and will be. Shown before any of it is done.

const styles = stylex.create({
  table: {
    width: '100%',
    borderCollapse: 'separate',
    borderSpacing: 0,
    fontSize: 14,
    fontVariantNumeric: 'tabular-nums',
  },
  head: {
    paddingBlock: '0 7px',
    paddingInlineEnd: 12,
    textAlign: 'start',
    fontSize: 13,
    fontWeight: 500,
    color: tokens.mutedForeground,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  cell: {
    height: 36,
    paddingBlock: 4,
    paddingInlineEnd: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    lineHeight: '20px',
  },
  end: { paddingInlineEnd: 0, textAlign: 'end' },
  name: {
    display: 'flex',
    maxWidth: { default: 150, [breakpoints.phone]: 'none' },
    alignItems: 'center',
    gap: 9,
  },
  words: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  stripe: { width: 12, height: 4, flexShrink: 0, borderRadius: 2 },
  current: { backgroundColor: `color-mix(in oklab, ${tokens.success} 60%, ${tokens.surface})` },
  marked: { backgroundColor: tokens.warning },
  one: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 32%, transparent)` },
  other: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 17%, transparent)` },
  still: { color: tokens.mutedForeground },
  moved: { fontWeight: 600 },
  // what it was, and what it will be on the next line where there is no room beside it
  whole: { display: 'inline-block', whiteSpace: 'nowrap' },
  arrow: { marginInline: 7, color: tokens.mutedForeground },
})

export type StageTone = 'current' | 'marked' | 'one' | 'other'

export function OutcomeTable({
  rows,
  toneOf,
}: {
  rows: readonly Outcome[]
  /** the stripe before a stage, where the same one stands on a calendar beside this */
  toneOf?: (row: Outcome) => StageTone
}) {
  const { moment } = useStageTimes()
  const longWord = (long: number | null, last: boolean) =>
    long === null ? (last ? '' : m.stages_notSet()) : spanWord(long)
  return (
    <table aria-label={m.stages_outcome()} {...stylex.props(styles.table)}>
      <thead>
        <tr>
          <th scope="col" {...stylex.props(styles.head)}>
            {m.stages_stage()}
          </th>
          <th scope="col" {...stylex.props(styles.head)}>
            {m.stages_begins()}
          </th>
          <th scope="col" {...stylex.props(styles.head, styles.end)}>
            {m.stages_lasts()}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => {
          const { id, name, was, at, moved, wasLong, long } = row
          const other = wasLong !== long && wasLong !== null
          return (
            <tr key={id ?? 'new'} data-moved={moved || undefined}>
              <td {...stylex.props(styles.cell, moved && styles.moved)}>
                <span {...stylex.props(styles.name)}>
                  {toneOf !== undefined && (
                    <span aria-hidden {...stylex.props(styles.stripe, styles[toneOf(row)])} />
                  )}
                  <span {...stylex.props(styles.words)}>{name}</span>
                </span>
              </td>
              <td {...stylex.props(styles.cell)}>
                {moved && was !== null && (
                  <>
                    <span {...stylex.props(styles.whole, styles.still)}>
                      {moment(was)}
                      <span aria-hidden {...stylex.props(styles.arrow)}>
                        →
                      </span>
                    </span>
                  </>
                )}
                <span {...stylex.props(styles.whole, moved ? styles.moved : styles.still)}>
                  {moment(at)}
                </span>
              </td>
              <td {...stylex.props(styles.cell, styles.end)}>
                {other && (
                  <>
                    <span {...stylex.props(styles.whole, styles.still)}>
                      {spanWord(wasLong)}
                      <span aria-hidden {...stylex.props(styles.arrow)}>
                        →
                      </span>
                    </span>
                  </>
                )}
                <span {...stylex.props(styles.whole, !other && styles.still)}>
                  {longWord(long, index === rows.length - 1)}
                </span>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
