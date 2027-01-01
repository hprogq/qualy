import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Mark } from './Mark.tsx'
import type { MarkKind } from './reads.ts'

// Something about somebody, or about a step of review, that has to be known
// before the rest of it: what waits for an answer, what was turned off, what
// runs out soon - and what may be done about it.

const styles = stylex.create({
  card: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 13,
    rowGap: 8,
    marginBlockStart: { default: 10, ':first-child': 9 },
    paddingBlock: 12,
    paddingInline: 15,
    borderRadius: tokens.radiusLg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.divider,
    backgroundColor: tokens.surfaceInset,
  },
  waits: {
    borderColor: `color-mix(in oklab, ${tokens.warning} 42%, transparent)`,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 8%, ${tokens.surface})`,
  },
  mark: { flexShrink: 0, alignSelf: 'flex-start' },
  words: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 260, [breakpoints.phone]: '70%' },
    lineHeight: '22px',
  },
  head: { display: 'flex', flexWrap: 'wrap', columnGap: 10 },
  name: { fontWeight: 600 },
  under: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 14,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  cut: { minWidth: 0, overflowWrap: 'anywhere', textWrap: 'var(--q-tidy-wrap)' },
  acts: {
    display: 'flex',
    flexShrink: 0,
    gap: 7,
    marginInlineStart: 'auto',
  },
})

export function NoteCard({
  mark,
  waits = false,
  name,
  what,
  says,
  by,
  extra,
  acts,
  testId = 'note-card',
}: {
  mark: MarkKind
  /** it asks something of whoever reads */
  waits?: boolean
  name: string
  what?: ReactNode
  says?: ReactNode
  /** when, and by whom */
  by?: string | null
  /** a line more: what follows from it, or why */
  extra?: ReactNode
  acts?: ReactNode
  testId?: string
}) {
  return (
    <section
      data-testid={testId}
      data-note={mark}
      {...stylex.props(styles.card, waits && styles.waits)}
    >
      <span {...stylex.props(styles.mark)}>
        <Mark kind={mark} size={24} />
      </span>
      <div {...stylex.props(styles.words)}>
        <div {...stylex.props(styles.head)}>
          <span {...stylex.props(styles.name)}>{name}</span>
          {what !== undefined && <span {...stylex.props(styles.cut)}>{what}</span>}
        </div>
        <div {...stylex.props(styles.under)}>
          {says !== undefined && <span {...stylex.props(styles.cut)}>{says}</span>}
          {by != null && by !== '' && <span>{by}</span>}
        </div>
        {extra}
      </div>
      {acts !== undefined && acts !== null && acts !== false && (
        <span {...stylex.props(styles.acts)}>{acts}</span>
      )}
    </section>
  )
}
