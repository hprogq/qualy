'use client'
import { ScreenFill, useLoadFailure } from '@qualy/web-runtime'
import * as stylex from '@stylexjs/stylex'
import { isApiErrorCode } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { BatchScreen } from '../batch/BatchScreen.tsx'
import { useOwnClaims } from '../claims/own/use-own-claims.ts'
import type { BatchDto } from '../phase/model.ts'
import { ScoreFolio } from '../score/ScoreFolio.tsx'
import { ScoreSkeleton } from '../score/ScoreSkeleton.tsx'
import { Unscored } from '../score/Unscored.tsx'
import * as m from '#messages'

// A participant's own result in a round: what it is made of, and how it came
// about. Read together with their claims, so the two never tell of two
// different moments; drawn by the folio in ../score.

const styles = stylex.create({
  // beside the changes the statement scrolls in its own place; on a phone the
  // page grows with what it holds, and the window scrolls
  fill: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: { default: 1, [breakpoints.phone]: 0 },
    flexBasis: { default: '0%', [breakpoints.phone]: 'auto' },
    flexDirection: 'column',
  },
})

export default function MyResultPage() {
  return (
    <>
      <ScreenFill from="tablet" />
      <BatchScreen title={m.result_tab()} chrome="none" requires="personal">
        {(batch) => <Body key={batch.id} batch={batch} />}
      </BatchScreen>
    </>
  )
}

/** the refusals that are about working the score out, which the page says itself */
const unscorable = (error: unknown): boolean =>
  isApiErrorCode(error, 'ASSESSMENT_SCORING_UNAVAILABLE') ||
  isApiErrorCode(error, 'ASSESSMENT_SCORING_ACCOUNT_TOO_LARGE')

function Body({ batch }: { batch: BatchDto }) {
  const failures = useLoadFailure()
  const own = useOwnClaims(batch)
  const { standing, scoreless } = own
  const said = standing === null && unscorable(scoreless)
  const failure = own.failure ?? (standing === null && !said ? scoreless : null)
  return (
    <AsyncSection
      pending={own.pending && failure === null}
      error={failure === null ? null : failures.of(failure)}
      retrying={own.retrying}
      headingLevel={2}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={own.retry}
      skeleton={<ScoreSkeleton quiet />}
      xstyle={styles.fill}
    >
      {standing === null ? <Unscored own={own} /> : <ScoreFolio own={own} standing={standing} />}
    </AsyncSection>
  )
}
