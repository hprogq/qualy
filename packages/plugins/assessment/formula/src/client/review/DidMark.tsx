import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { ReviewRow } from './candidate-review.ts'
import * as m from '#messages'

const styles = stylex.create({
  did: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    fontSize: { default: 12.5, [breakpoints.phone]: 14 },
    lineHeight: '18px',
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
  },
  piece: { width: 8, height: 8, flexShrink: 0, borderRadius: 2 },
  change: { backgroundColor: tokens.foreground },
  remove: { backgroundColor: marks.past },
  add: { backgroundColor: marks.settled },
})

const KINDS = {
  change: m.review_parameterChanged,
  remove: m.review_parameterRemoved,
  add: m.review_parameterAdded,
} as const

/** what the proposal does with an example */
export function DidMark({ kind }: { readonly kind: Exclude<ReviewRow['kind'], 'keep'> }) {
  return (
    <span data-testid="formula-review-kind" data-kind={kind} {...stylex.props(styles.did)}>
      <span aria-hidden {...stylex.props(styles.piece, styles[kind])} />
      {KINDS[kind]()}
    </span>
  )
}
