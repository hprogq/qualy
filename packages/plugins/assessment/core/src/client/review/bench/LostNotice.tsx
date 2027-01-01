import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// A claim that stopped being the reader's to decide while they were at it.
// Nothing is taken away under them: what was written stays, and going on is
// their own press.

const styles = stylex.create({
  band: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 16,
    rowGap: 8,
    paddingBlock: 10,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: `color-mix(in oklab, ${tokens.warning} 30%, transparent)`,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 9%, ${tokens.surface})`,
  },
  words: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: 240 },
  title: { margin: 0, fontWeight: 600 },
  says: { margin: 0, color: tokens.surfaceMutedForeground, textWrap: 'var(--q-tidy-wrap)' },
})

export function LostNotice({
  outcome,
  because,
  onNext,
  onBack,
}: {
  outcome: string | null
  because: string
  /** to the next one that waits; undefined where none does */
  onNext: (() => void) | undefined
  onBack: () => void
}) {
  return (
    <div
      role="status"
      data-testid="review-gone"
      data-lost={outcome ?? 'unreadable'}
      {...stylex.props(styles.band)}
    >
      <div {...stylex.props(styles.words)}>
        <p {...stylex.props(styles.title)}>{m.review_goneTitle()}</p>
        <p {...stylex.props(styles.says)}>{because}</p>
      </div>
      <Button onClick={onNext ?? onBack}>
        {(onNext === undefined ? m.bench_endBack : m.review_goneNext)()}
      </Button>
    </div>
  )
}
