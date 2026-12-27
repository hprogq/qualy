import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { AuditActView } from '../api.ts'

const styles = stylex.create({
  changes: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 2 },
  change: { display: 'flex', flexWrap: 'wrap', columnGap: 8, overflowWrap: 'anywhere' },
  was: { color: tokens.mutedForeground },
  soft: { color: tokens.surfaceMutedForeground },
})

/** what was changed: the name of it, and what it was and is where that was kept */
export function ChangeWords({ changes }: { changes: AuditActView['changes'] }) {
  return (
    <span {...stylex.props(styles.changes)}>
      {changes.map(({ name, from, to }, index) => (
        <span key={index} {...stylex.props(styles.change)}>
          <span {...stylex.props((from !== null || to !== null) && styles.soft)}>{name}</span>
          {(from !== null || to !== null) && (
            <>
              {from !== null && <span {...stylex.props(styles.was)}>{from}</span>}
              <span aria-hidden {...stylex.props(styles.was)}>
                →
              </span>
              <span>{to}</span>
            </>
          )}
        </span>
      ))}
    </span>
  )
}
