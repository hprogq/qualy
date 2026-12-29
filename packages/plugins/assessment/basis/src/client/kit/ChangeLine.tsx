import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Tag } from './Tag.tsx'
import { textDiff } from './text-diff.ts'
import * as m from '#messages'

// One thing that is otherwise than it was before: what it is called, and the
// words that went and the ones that came in their places.

const styles = stylex.create({
  change: {
    position: 'relative',
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(72px, max-content) minmax(0, 1fr) auto',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 8,
    paddingBlock: 14,
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '24px',
  },
  number: { maxWidth: 220, fontWeight: 600, overflowWrap: 'anywhere' },
  how: { marginInlineStart: 8, fontWeight: 400, verticalAlign: 1 },
  words: { minWidth: 0, overflowWrap: 'anywhere' },
  text: { whiteSpace: 'pre-wrap' },
  was: {
    marginInlineEnd: 4,
    color: tokens.mutedForeground,
    textDecorationLine: 'line-through',
    textDecorationColor: marks.past,
  },
  now: {
    paddingInline: 2,
    borderRadius: 3,
    textDecorationLine: 'none',
    backgroundColor: `color-mix(in oklab, ${tokens.success} 16%, transparent)`,
  },
})

export const Was = ({ children }: { readonly children: ReactNode }) => (
  <s {...stylex.props(styles.was)}>{children}</s>
)
export const Now = ({ children }: { readonly children: ReactNode }) => (
  <ins {...stylex.props(styles.now)}>{children}</ins>
)

/** a text as it is now, with what it said before where that was something else */
export function Differs({ was, now }: { readonly was: string; readonly now: string }) {
  return (
    <span {...stylex.props(styles.text)}>
      {textDiff(was, now).map(({ kind, text }, at) =>
        kind === 'same' ? (
          <span key={at}>{text}</span>
        ) : kind === 'was' ? (
          <Was key={at}>{text}</Was>
        ) : (
          <Now key={at}>{text}</Now>
        ),
      )}
    </span>
  )
}

export function ChangeLine({
  how,
  name,
  end,
  testId,
  children,
}: {
  readonly how: 'added' | 'changed' | 'removed'
  /** what it is called */
  readonly name: ReactNode
  readonly end?: ReactNode
  readonly testId: string
  readonly children: ReactNode
}) {
  return (
    <div data-testid={testId} data-how={how} {...stylex.props(styles.change)}>
      <span {...stylex.props(styles.number)}>
        {name}
        {how !== 'changed' && (
          <span {...stylex.props(styles.how)}>
            <Tag {...(how === 'added' ? { tone: 'ok' as const } : {})}>
              {how === 'added' ? m.change_added() : m.change_removed()}
            </Tag>
          </span>
        )}
      </span>
      <span {...stylex.props(styles.words)}>{children}</span>
      {end}
    </div>
  )
}
