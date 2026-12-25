import * as stylex from '@stylexjs/stylex'
import { formatPlatformFailure, isApiErrorCode } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { OwnClaims } from './use-own-claims.ts'
import * as m from '#messages'

// What on the page may not be how things stand, said once above it: the
// score that could not be worked out, or not again, and questions and claims
// that could not be read again. Asking again is only offered where it can
// help: an account too large to be worked out stays too large.

const styles = stylex.create({
  notice: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 8,
    paddingBlock: 9,
    paddingInline: 14,
    borderRadius: tokens.radiusMd,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 12%, transparent)`,
  },
  words: { flexGrow: 1, flexBasis: 200 },
  why: { display: 'block', color: tokens.surfaceMutedForeground },
})

export function BehindNotice({ own, xstyle }: { own: OwnClaims; xstyle?: stylex.StyleXStyles }) {
  const { scoreless, standing, behind } = own
  const unscored = scoreless !== null && scoreless !== undefined
  if (!unscored && !behind) return null
  const tooLarge = unscored && isApiErrorCode(scoreless, 'ASSESSMENT_SCORING_ACCOUNT_TOO_LARGE')
  const reason = tooLarge
    ? 'too-large'
    : !unscored
      ? 'reads'
      : standing === null
        ? 'unavailable'
        : 'stale'
  const says = !unscored
    ? m.result_staleReads()
    : standing !== null && !tooLarge
      ? m.result_staleTitle()
      : (tooLarge ? m.result_tooLargeTitle : m.result_unavailableTitle)()
  return (
    <div
      role="status"
      data-testid="behind-notice"
      data-reason={reason}
      {...stylex.props(styles.notice, xstyle)}
    >
      <span {...stylex.props(styles.words)}>
        {says}
        {tooLarge && <span {...stylex.props(styles.why)}>{formatPlatformFailure(scoreless)}</span>}
      </span>
      {(!tooLarge || behind) && (
        <Button
          variant="outline"
          size="sm"
          aria-busy={own.retrying || undefined}
          onClick={() => {
            if (!own.retrying) own.retry()
          }}
        >
          {(unscored && !tooLarge ? m.result_recalculate : commonMessages.action_retry)()}
        </Button>
      )}
    </div>
  )
}
