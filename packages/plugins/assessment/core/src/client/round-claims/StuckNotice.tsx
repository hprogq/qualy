import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

const styles = stylex.create({
  notice: {
    marginBlockStart: 12,
    marginBlockEnd: 10,
    paddingBlock: 14,
    paddingInline: { default: 18, [breakpoints.phone]: 16 },
    borderRadius: tokens.radiusLg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: `color-mix(in oklab, ${tokens.warning} 30%, transparent)`,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 9%, ${tokens.surface})`,
    lineHeight: '22px',
  },
  head: { fontWeight: 600 },
  says: { margin: 0, marginBlockStart: 4, textWrap: 'var(--q-tidy-wrap)' },
})

/** the claim stands at a step nobody can judge, and what gets it going again */
export function StuckNotice({ step }: { step: string | null }) {
  return (
    <section data-testid="claim-stuck" {...stylex.props(styles.notice)}>
      <div {...stylex.props(styles.head)}>{m.records_stateStuck()}</div>
      <p {...stylex.props(styles.says)}>
        {step === null ? m.records_stuckSays() : m.records_stuckAt({ step })}
      </p>
    </section>
  )
}
