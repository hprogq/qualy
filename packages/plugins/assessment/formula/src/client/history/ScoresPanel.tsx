import * as stylex from '@stylexjs/stylex'
import { Nothing } from '@qualy/ui/nothing'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Scores } from './use-scores.ts'
import * as m from '#messages'

// What two states of a formula make of the same examples, side by side; what
// does not come to the same stands out from the rest.

const styles = stylex.create({
  scroll: { minHeight: 0, flexGrow: 1, overflowY: 'auto' },
  table: { width: '100%', borderCollapse: 'separate', borderSpacing: 0 },
  head: {
    position: 'sticky',
    insetBlockStart: 0,
    boxSizing: 'border-box',
    height: 36,
    paddingBlock: 0,
    paddingInline: 8,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    backgroundColor: tokens.surface,
    fontSize: 12.5,
    fontWeight: 400,
    textAlign: 'end',
    color: tokens.mutedForeground,
  },
  cell: {
    boxSizing: 'border-box',
    height: { default: 42, [breakpoints.phone]: 48 },
    paddingBlock: 6,
    paddingInline: 8,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    textAlign: 'end',
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  first: {
    width: '100%',
    maxWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    paddingInlineStart: { default: 24, [breakpoints.phone]: 16 },
    textAlign: 'start',
  },
  last: { paddingInlineEnd: { default: 24, [breakpoints.phone]: 16 } },
  // a version may be called anything
  version: { maxWidth: 104, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  moved: { fontWeight: 500, color: tokens.foreground },
  now: { fontWeight: 600 },
  plain: { color: tokens.foreground },
})

export function ScoresPanel({
  scores,
  names,
}: {
  readonly scores: Scores
  /** what the two are called; one alone is only shown, not compared */
  readonly names: readonly [before: string, after: string] | readonly [only: string]
}) {
  const [first, second] = names
  const both = second !== undefined
  if (scores.rows.length === 0) return <Nothing small fills title={m.review_noExamples()} />
  return (
    <div {...stylex.props(styles.scroll)}>
      <table data-testid="formula-scores" {...stylex.props(styles.table)}>
        <thead>
          <tr>
            <th scope="col" {...stylex.props(styles.head, styles.first)}>
              {m.editor_tests()}
            </th>
            {both && (
              <th scope="col" title={first} {...stylex.props(styles.head, styles.version)}>
                {first}
              </th>
            )}
            <th
              scope="col"
              title={second ?? first}
              {...stylex.props(styles.head, styles.version, styles.last)}
            >
              {second ?? first}
            </th>
          </tr>
        </thead>
        <tbody>
          {scores.rows.map(({ key, name, before, after, moved }) => (
            <tr key={key} data-testid="formula-score" data-moved={moved || undefined}>
              <td
                title={name}
                {...stylex.props(
                  styles.cell,
                  styles.first,
                  !both && styles.plain,
                  moved && styles.moved,
                )}
              >
                {name}
              </td>
              {both && <td {...stylex.props(styles.cell)}>{before ?? m.score_none()}</td>}
              <td
                {...stylex.props(
                  styles.cell,
                  styles.last,
                  !both && styles.plain,
                  moved && [styles.moved, styles.now],
                )}
              >
                {after ?? (scores.working ? '' : m.score_none())}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
