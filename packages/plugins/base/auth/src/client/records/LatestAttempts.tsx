import * as stylex from '@stylexjs/stylex'
import { deviceWords } from '@qualy/auth-contract/user-agent'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import { type Attempt, attemptWords } from './attempts.ts'
import * as m from '#messages'

// The latest attempts to come in as somebody, in the column at the side.

const styles = stylex.create({
  line: {
    paddingBlock: 8,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '20px',
  },
  top: { display: 'flex', justifyContent: 'space-between', gap: 10 },
  quiet: { color: tokens.mutedForeground },
  bad: { color: tokens.warningForeground },
  under: { display: 'block', fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
})

export function LatestAttempts({ items }: { items: readonly Attempt[] }) {
  const when = useWhen()
  if (items.length === 0) return <span {...stylex.props(styles.quiet)}>{m.signIns_empty()}</span>
  return items.map((attempt) => (
    <div key={attempt.id} {...stylex.props(styles.line)}>
      <span {...stylex.props(styles.top)}>
        {when.lately(Date.parse(attempt.occurredAt))}
        <span {...stylex.props(attempt.outcome === 'success' ? styles.quiet : styles.bad)}>
          {attemptWords(attempt.outcome)}
        </span>
      </span>
      <span {...stylex.props(styles.under)}>
        {deviceWords(attempt.userAgent) ?? m.sessions_unknownDevice()}
      </span>
    </div>
  ))
}
