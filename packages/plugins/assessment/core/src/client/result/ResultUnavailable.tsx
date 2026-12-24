import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { formatPlatformFailure as formatError, isApiErrorCode } from '@qualy/web-i18n'
import * as m from '#messages'

// An account that cannot be shown, and what can be done about it.

/** the ledger never reads wider than a statement does */
const LEDGER_WIDTH = 820

const styles = stylex.create({
  unavailable: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 8,
    width: '100%',
    maxWidth: LEDGER_WIDTH,
    marginInline: 'auto',
    padding: 20,
    borderRadius: tokens.radiusLg,
    boxShadow: tokens.elevation1,
    backgroundColor: tokens.surface,
  },
  unavailableTitle: { margin: 0, fontSize: 15, fontWeight: 600 },
  unavailableHint: {
    margin: 0,
    fontSize: 13,
    lineHeight: 1.625,
    textWrap: 'pretty',
    color: tokens.mutedForeground,
  },
  unavailableActions: { display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 4 },
})

/**
 * The account could not be computed, and nothing on it is true until it is.
 *
 * Two answers read differently. The arithmetic out of reach is an outage and
 * asking again is the remedy; an account over the platform's ceiling will
 * not compute however often it is asked, so it says why and offers only
 * what the page hands it.
 */
export function ResultUnavailable({
  error,
  retrying,
  onRetry,
  action,
}: {
  error: unknown
  retrying: boolean
  onRetry: () => void
  action?: ReactNode
}) {
  const tooLarge = isApiErrorCode(error, 'ASSESSMENT_SCORING_ACCOUNT_TOO_LARGE')
  return (
    <section
      data-testid="result-unavailable"
      data-reason={tooLarge ? 'too-large' : 'unavailable'}
      {...stylex.props(styles.unavailable)}
    >
      <p {...stylex.props(styles.unavailableTitle)}>
        {(tooLarge ? m.result_tooLargeTitle : m.result_unavailableTitle)()}
      </p>
      <p {...stylex.props(styles.unavailableHint)}>
        {tooLarge ? formatError(error) : m.result_unavailableHint()}
      </p>
      <div {...stylex.props(styles.unavailableActions)}>
        {!tooLarge && (
          <Button variant="outline" size="sm" disabled={retrying} onClick={onRetry}>
            {m.result_recalculate()}
          </Button>
        )}
        {action}
      </div>
    </section>
  )
}
