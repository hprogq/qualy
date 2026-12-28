import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Clause } from '../api.ts'
import { ClauseText } from '../kit/ClauseText.tsx'
import { clauseName } from './clause-names.ts'
import { textDiff } from '../kit/text-diff.ts'

// One clause that says something else than it did, with the words that went
// and the ones that came in their places.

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
    '::before': {
      content: '""',
      position: 'absolute',
      insetInlineStart: 0,
      insetBlock: 0,
      width: 3,
      backgroundColor: tokens.foreground,
    },
  },
  added: { '::before': { backgroundColor: marks.settled } },
  removed: { '::before': { backgroundColor: marks.past } },
  number: { maxWidth: 132, fontWeight: 600, overflowWrap: 'anywhere' },
  words: { minWidth: 0, overflowWrap: 'anywhere' },
  topic: { display: 'block', fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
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
  gone: { color: tokens.mutedForeground },
})

type Said = Pick<Clause, 'label' | 'path' | 'seat' | 'origin' | 'topic' | 'body'>

const labelOf = (was: Said | null, now: Said | null): ReactNode => {
  const [before, after] = [was, now].map((one) => (one === null ? '' : clauseName(one)))
  if (was === null || now === null || before === after) return after || before
  return (
    <>
      <s {...stylex.props(styles.was)}>{before}</s>
      <ins {...stylex.props(styles.now)}>{after}</ins>
    </>
  )
}

export function ChangeRow({
  was,
  now,
  end,
}: {
  /** null for one that is new */
  readonly was: Said | null
  /** null for one that is gone */
  readonly now: Said | null
  readonly end?: ReactNode
}) {
  const both = was !== null && now !== null
  return (
    <div
      data-testid="clause-change"
      {...stylex.props(styles.change, was === null && styles.added, now === null && styles.removed)}
    >
      <span {...stylex.props(styles.number)}>{labelOf(was, now)}</span>
      <span {...stylex.props(styles.words)}>
        <span {...stylex.props(styles.topic)}>{now?.topic || was?.topic}</span>
        {both ? (
          <span {...stylex.props(styles.text)}>
            {textDiff(was.body, now.body).map(({ kind, text }, at) =>
              kind === 'same' ? (
                <span key={at}>{text}</span>
              ) : kind === 'was' ? (
                <s key={at} {...stylex.props(styles.was)}>
                  {text}
                </s>
              ) : (
                <ins key={at} {...stylex.props(styles.now)}>
                  {text}
                </ins>
              ),
            )}
          </span>
        ) : (
          <span {...stylex.props(now === null && styles.gone)}>
            <ClauseText body={(now ?? was)?.body ?? ''} />
          </span>
        )}
      </span>
      {end}
    </div>
  )
}
