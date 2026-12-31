import * as stylex from '@stylexjs/stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PaperQuestion } from './tree.ts'
import * as m from '#messages'

// The small things that stand beside the name of a question: that it is not in
// use yet or not any more, and that something about it wants to be seen to.

const styles = stylex.create({
  tag: {
    flexShrink: 0,
    paddingInline: 7,
    borderRadius: 6,
    fontSize: 12,
    lineHeight: '20px',
    fontWeight: 500,
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  waits: {
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${marks.due} 16%, transparent)`,
  },
  dot: {
    width: 7,
    height: 7,
    flexShrink: 0,
    borderRadius: '50%',
    backgroundColor: marks.due,
  },
})

/** how it stands, for one that is not simply in use */
export function StandingTag({ question: { item } }: { question: Pick<PaperQuestion, 'item'> }) {
  if (item?.status === 'active') return null
  const stopped = item?.status === 'voided'
  return (
    <span {...stylex.props(styles.tag, !stopped && styles.waits)}>
      {stopped ? m.items_statusVoided() : m.items_statusDraft()}
    </span>
  )
}

export function DueDot({ says }: { says: string }) {
  return <span role="img" aria-label={says} title={says} {...stylex.props(styles.dot)} />
}
