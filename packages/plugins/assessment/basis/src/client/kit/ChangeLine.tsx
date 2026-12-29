import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { shortened, textDiff } from './text-diff.ts'

// One thing that is otherwise than it was before: what it is called, and the
// words that went and the ones that came in their places.

const styles = stylex.create({
  change: {
    display: 'grid',
    gridTemplateColumns: {
      default: '170px minmax(0, 1fr) auto',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 14,
    paddingBlock: 14,
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '24px',
  },
  // in a window, which has its own margins
  flush: { paddingInline: 0 },
  // rows of a list are called by longer names than clauses of a charter
  roomy: {
    gridTemplateColumns: {
      default: '230px minmax(0, 1fr) auto',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
  },
  name: { display: 'block', fontWeight: 600, overflowWrap: 'anywhere' },
  under: {
    display: 'block',
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.surfaceMutedForeground,
  },
  due: { color: tokens.warningForeground },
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
    boxDecorationBreak: 'clone',
    WebkitBoxDecorationBreak: 'clone',
  },
})

export type How = 'added' | 'changed' | 'removed' | 'same'

export const Was = ({ children }: { readonly children: ReactNode }) => (
  <s {...stylex.props(styles.was)}>{children}</s>
)
export const Now = ({ children }: { readonly children: ReactNode }) => (
  <ins {...stylex.props(styles.now)}>{children}</ins>
)

/** a text as it is now, with what it said before where that was something else */
export function Differs({
  was,
  now,
  brief = false,
  alone = false,
}: {
  readonly was: string
  readonly now: string
  /** what stayed is only read as far as it takes to know where the change is */
  readonly brief?: boolean
  /** what it said before stands beside it already */
  readonly alone?: boolean
}) {
  const pieces = textDiff(was, now)
  return (
    <span {...stylex.props(styles.text)}>
      {(brief ? shortened(pieces) : pieces).map(({ kind, text }, at) =>
        kind === 'same' ? (
          <span key={at}>{text}</span>
        ) : kind === 'was' ? (
          !alone && <Was key={at}>{text}</Was>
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
  under,
  due = false,
  end,
  testId,
  roomy = false,
  flush = false,
  children,
}: {
  readonly how: How
  /** what it is called */
  readonly name: ReactNode
  /** what it is about, or what became of it, in a few words */
  readonly under?: ReactNode
  /** what stands under its name is what somebody has to look at */
  readonly due?: boolean
  readonly end?: ReactNode
  readonly testId: string
  readonly roomy?: boolean
  readonly flush?: boolean
  readonly children: ReactNode
}) {
  return (
    <div
      data-testid={testId}
      data-how={how}
      {...stylex.props(styles.change, roomy && styles.roomy, flush && styles.flush)}
    >
      <div>
        <span {...stylex.props(styles.name)}>{name}</span>
        {under !== undefined && under !== '' && (
          <span {...stylex.props(styles.under, due && styles.due)}>{under}</span>
        )}
      </div>
      <div {...stylex.props(styles.words)}>{children}</div>
      {end}
    </div>
  )
}
