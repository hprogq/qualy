import * as stylex from '@stylexjs/stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Round } from './round.ts'
import * as m from '#messages'

// How much waits in a round, in two words with a figure each, and nothing
// where nothing does. What it is that waits is said in the round.

const styles = stylex.create({
  counts: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 18,
    marginBlockStart: 5,
    fontSize: 13.5,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  large: { justifyContent: 'center', columnGap: 26 },
  one: { display: 'flex', alignItems: 'center', whiteSpace: 'nowrap' },
  dot: { width: 6, height: 6, flexShrink: 0, marginInlineEnd: 7, borderRadius: '50%' },
  dotLarge: { width: 7, height: 7, marginInlineEnd: 8 },
  task: { backgroundColor: marks.due },
  unread: { backgroundColor: tokens.danger },
  many: {
    marginInlineStart: 6,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.foreground,
  },
  cell: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', fontWeight: 600 },
})

export function Counts({
  round: { tasks, unread },
  large = false,
  xstyle,
}: {
  round: Pick<Round, 'tasks' | 'unread'>
  large?: boolean
  xstyle?: stylex.StyleXStyles
}) {
  if (tasks === 0 && unread === 0) return null
  const one = (name: string, many: number, tone: stylex.StyleXStyles) =>
    many > 0 && (
      <span {...stylex.props(styles.one)}>
        <i aria-hidden {...stylex.props(styles.dot, large && styles.dotLarge, tone)} />
        {name}
        <b {...stylex.props(styles.many)}>{many}</b>
      </span>
    )
  return (
    <span
      data-tasks={tasks}
      data-unread={unread}
      {...stylex.props(styles.counts, large && styles.large, xstyle)}
    >
      {one(m.rounds_tasks(), tasks, styles.task)}
      {one(m.rounds_unread(), unread, styles.unread)}
    </span>
  )
}

/** one of the two under the name of its column, and nothing for none */
export function CountCell({ many, of }: { many: number; of: 'task' | 'unread' }) {
  if (many === 0) return null
  return (
    <span {...stylex.props(styles.cell)}>
      <i aria-hidden {...stylex.props(styles.dot, styles[of])} />
      {many}
    </span>
  )
}
