import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

const styles = stylex.create({
  state: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 8 },
  dot: { width: 7, height: 7, flexShrink: 0, borderRadius: 4, backgroundColor: marks.past },
  ok: { backgroundColor: marks.settled },
  due: { backgroundColor: marks.due },
  bad: { backgroundColor: tokens.danger },
  words: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  // where there is a line of its own for it, and none beside it
  whole: { whiteSpace: 'normal' },
})

export type StateTone = 'ok' | 'due' | 'bad' | 'past'

/** how something of the library stands: a dot by its colour, and a word */
export function StateWord({
  tone = 'past',
  whole = false,
  children,
}: {
  readonly tone?: StateTone | undefined
  /** it may go on to another line */
  readonly whole?: boolean
  readonly children: ReactNode
}) {
  return (
    <span {...stylex.props(styles.state)}>
      <span aria-hidden {...stylex.props(styles.dot, tone !== 'past' && styles[tone])} />
      <span
        title={typeof children === 'string' ? children : undefined}
        {...stylex.props(styles.words, whole && styles.whole)}
      >
        {children}
      </span>
    </span>
  )
}
