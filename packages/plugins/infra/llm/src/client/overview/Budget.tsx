import * as stylex from '@stylexjs/stylex'
import { Words } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import type { UseView } from '../../api.ts'
import type { Stage } from '../stage.ts'
import * as m from '#messages'

// How much of what may be spent is gone, as a share: what it comes to in
// money is between the institution and whoever runs the system.

const PIECES = 24

const styles = stylex.create({
  said: { display: 'flex', alignItems: 'baseline', marginBlockEnd: 9 },
  what: { color: tokens.mutedForeground },
  share: {
    marginInlineStart: 'auto',
    fontSize: 20,
    lineHeight: '26px',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  unit: { marginInlineStart: 3, fontSize: 13, fontWeight: 400, color: tokens.mutedForeground },
  pieces: { display: 'flex', gap: 2 },
  piece: {
    height: 9,
    flexGrow: 1,
    borderRadius: 1.5,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 9%, ${tokens.surfaceInset})`,
  },
  gone: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 52%, ${tokens.surface})` },
  spent: { backgroundColor: tokens.warning },
  says: {
    margin: 0,
    marginBlockStart: 9,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
})

export function Budget({ budget, stage }: { budget: UseView['budget'] | undefined; stage: Stage }) {
  const when = useWhen()
  const used = budget?.used ?? 0
  const gone = used === 0 ? 0 : Math.max(1, Math.round((used / 100) * PIECES))
  return (
    <>
      <div {...stylex.props(styles.said)}>
        <span {...stylex.props(styles.what)}>{m.budget_used()}</span>
        <span {...stylex.props(styles.share)}>
          {budget === undefined ? (
            <Words w={36} h={14} />
          ) : (
            <>
              {m.figure({ count: used })}
              <span {...stylex.props(styles.unit)}>%</span>
            </>
          )}
        </span>
      </div>
      <div aria-hidden {...stylex.props(styles.pieces)}>
        {Array.from({ length: PIECES }, (_, at) => (
          <span
            key={at}
            {...stylex.props(
              styles.piece,
              at < gone && styles.gone,
              at < gone && budget?.spent === true && styles.spent,
            )}
          />
        ))}
      </div>
      <p {...stylex.props(styles.says)}>
        {budget?.spent === true
          ? budget.backOn === null
            ? m.budget_full()
            : m.budget_back({ day: when.day(Date.parse(budget.backOn)) })
          : stage === 'off'
            ? m.budget_off()
            : m.budget_says()}
      </p>
    </>
  )
}
