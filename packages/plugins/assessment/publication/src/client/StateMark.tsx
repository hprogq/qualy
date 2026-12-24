import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { PublicationSummary } from './api.ts'

// Where a publication stands, drawn as the bar over the round draws where the
// round does: green while people can see it, amber while it is on its way.

const styles = stylex.create({
  mark: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    borderRadius: 9999,
    paddingInline: 9,
    paddingBlock: 3,
    fontSize: 12,
    lineHeight: 1.2,
    fontWeight: 500,
    whiteSpace: 'nowrap',
  },
  quiet: { backgroundColor: tokens.surfaceMuted, color: tokens.mutedForeground },
  waiting: {
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 15%, transparent)`,
    color: tokens.warningForeground,
  },
  open: {
    backgroundColor: `color-mix(in oklab, ${tokens.success} 15%, transparent)`,
    color: tokens.successForeground,
  },
  dot: { width: 6, height: 6, borderRadius: 9999, backgroundColor: 'currentColor' },
})

export function StateMark({ state }: { state: PublicationSummary['state'] }) {
  return (
    <span
      data-testid="publication-state"
      data-state={state}
      {...stylex.props(
        styles.mark,
        state === 'open' ? styles.open : state === 'scheduled' ? styles.waiting : styles.quiet,
      )}
    >
      <span aria-hidden {...stylex.props(styles.dot)} />
      {m.state({ state })}
    </span>
  )
}
