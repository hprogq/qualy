import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import { columnsOf } from '../examples/columns.ts'
import type { ParameterMark } from '../parameters/ParameterLines.tsx'
import { TrialField } from './TrialField.tsx'
import type { Trial } from './use-trial.ts'
import * as m from '#messages'

// A try: to each parameter what people call it, what the source does, what is
// meant by it, and a place to put a value. What it all comes to stands at the
// foot, and nothing has to be pressed for it.

const styles = stylex.create({
  panel: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  head: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 52,
    flexShrink: 0,
    alignItems: 'center',
    paddingInline: '20px 12px',
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  title: { margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  clear: {
    height: 30,
    marginInlineStart: 'auto',
    paddingBlock: 0,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover:not(:disabled)': tokens.hoverSurface },
    fontFamily: 'inherit',
    fontSize: 13,
    color: { default: tokens.surfaceMutedForeground, ':hover:not(:disabled)': tokens.foreground },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'pointer', ':disabled': 'default' },
    opacity: { default: null, ':disabled': 0.45 },
  },
  // under the card, where no head says what it is
  clearBelow: {
    display: 'block',
    height: 44,
    marginBlockStart: 6,
    marginInline: 'auto',
    fontSize: 15,
  },
  body: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    paddingBlock: 14,
    paddingInline: 16,
  },
  card: {
    borderRadius: 12,
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px color-mix(in oklab, ${tokens.foreground} 7%, transparent), 0 1px 3px oklch(0 0 0 / 0.045)`,
  },
  none: {
    margin: 0,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  foot: {
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: 56,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 20,
    paddingBlock: 10,
    paddingInline: { default: 30, [breakpoints.phone]: 16 },
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
  },
  footPhone: { backgroundColor: tokens.surface },
  label: {
    flexShrink: 0,
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: '22px',
    fontWeight: 600,
  },
  amount: {
    fontSize: { default: 20, [breakpoints.phone]: 22 },
    lineHeight: '28px',
    fontWeight: 600,
    letterSpacing: '-0.01em',
    fontVariantNumeric: 'tabular-nums',
  },
  said: {
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    textAlign: 'end',
  },
  quiet: { color: tokens.mutedForeground },
  bad: { color: tokens.danger },
  stale: { opacity: 0.5 },
})

export function TrialPanel({
  trial,
  marked,
  lit,
  onLit,
  phone = false,
  titled = true,
}: {
  readonly trial: Trial
  /** what a proposal does with a parameter */
  readonly marked?: ReadonlyMap<string, ParameterMark> | undefined
  /** the parameter that is pointed at somewhere on the page */
  readonly lit: string | null
  readonly onLit?: ((name: string | null) => void) | undefined
  readonly phone?: boolean
  /** left out where the page over it says what it is */
  readonly titled?: boolean
}) {
  const locale = useLocale()
  const { parameters, result } = trial
  const columns = columnsOf(parameters, locale)
  const clear = (
    <button
      type="button"
      data-testid="formula-trial-clear"
      disabled={trial.clear === null}
      onClick={() => trial.clear?.()}
      {...stylex.props(styles.clear)}
    >
      {m.trial_clear()}
    </button>
  )
  return (
    <div data-testid="formula-trial" {...stylex.props(styles.panel)}>
      {titled && (
        <header {...stylex.props(styles.head)}>
          <h2 {...stylex.props(styles.title)}>{m.editor_tryTitle()}</h2>
          {columns.length > 0 && clear}
        </header>
      )}
      <div {...stylex.props(styles.body)}>
        {columns.length === 0 ? (
          <p {...stylex.props(styles.none)}>{m.try_noParameters()}</p>
        ) : (
          <div {...stylex.props(styles.card)}>
            {columns.map((column) => (
              <TrialField
                key={column.key}
                column={column}
                draft={trial.drafts[column.key]}
                onDraft={(draft) => trial.fill(column.key, draft)}
                wrong={trial.wrong.get(column.key)}
                mark={marked?.get(column.key)}
                lit={lit === column.key}
                onLit={onLit}
                phone={phone}
              />
            ))}
          </div>
        )}
        {!titled && trial.clear !== null && (
          <button
            type="button"
            data-testid="formula-trial-clear"
            onClick={trial.clear}
            {...stylex.props(styles.clear, styles.clearBelow)}
          >
            {m.trial_clear()}
          </button>
        )}
      </div>
      <div
        role="status"
        data-testid="formula-trial-result"
        data-kind={result.kind}
        data-stale={result.kind === 'amount' && !result.fresh ? '' : undefined}
        {...stylex.props(styles.foot, phone && styles.footPhone)}
      >
        <span {...stylex.props(styles.label)}>{m.editor_resultLabel()}</span>
        {result.kind === 'amount' ? (
          <span {...stylex.props(styles.amount, !result.fresh && styles.stale)}>
            {result.words}
          </span>
        ) : (
          <span {...stylex.props(styles.said, result.tone === 'bad' ? styles.bad : styles.quiet)}>
            {result.words}
          </span>
        )}
      </div>
    </div>
  )
}
