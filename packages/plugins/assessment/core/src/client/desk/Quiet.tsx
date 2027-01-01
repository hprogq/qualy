import type { ComponentPropsWithoutRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, HistoryIcon } from 'lucide-react'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// A part of the front page with nothing in it: a mark, that it is so, and what
// would be there. All of what waited being dealt with is an achievement and
// marked as one; a list nothing has come to yet is only quiet.

const styles = stylex.create({
  quiet: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 16,
    paddingBlockStart: 16,
    paddingBlockEnd: 12,
  },
  mark: {
    display: 'grid',
    width: 44,
    height: 44,
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: 22,
  },
  done: {
    color: marks.settled,
    backgroundColor: `color-mix(in oklab, ${tokens.success} 14%, transparent)`,
  },
  none: {
    color: tokens.mutedForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 6%, transparent)`,
  },
  glyph: { width: 22, height: 22 },
  glyphNone: { width: 20, height: 20, strokeWidth: 1.8 },
  words: { minWidth: 200, flexGrow: 1, flexBasis: '0%' },
  title: { fontWeight: 600, lineHeight: '22px' },
  says: {
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
})

export function Quiet({
  kind,
  title,
  says = null,
  xstyle,
  ...facts
}: Omit<ComponentPropsWithoutRef<'div'>, 'title' | 'className' | 'style' | 'children'> & {
  kind: 'done' | 'none'
  title: string
  says?: string | null
  xstyle?: stylex.StyleXStyles
}) {
  return (
    <div {...facts} {...stylex.props(styles.quiet, xstyle)}>
      <span {...stylex.props(styles.mark, styles[kind])}>
        {kind === 'done' ? (
          <CheckIcon aria-hidden {...stylex.props(styles.glyph)} />
        ) : (
          <HistoryIcon aria-hidden {...stylex.props(styles.glyphNone)} />
        )}
      </span>
      <div {...stylex.props(styles.words)}>
        <div {...stylex.props(styles.title)}>{title}</div>
        {says !== null && <div {...stylex.props(styles.says)}>{says}</div>}
      </div>
    </div>
  )
}
