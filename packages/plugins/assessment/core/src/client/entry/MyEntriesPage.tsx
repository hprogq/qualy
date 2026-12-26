'use client'
import { ScreenFill, useLoadFailure } from '@qualy/web-runtime'
import * as stylex from '@stylexjs/stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { BatchScreen } from '../batch/BatchScreen.tsx'
import { useOwnClaims } from '../claims/own/use-own-claims.ts'
import { MineFolio } from '../mine/MineFolio.tsx'
import { MineSkeleton } from '../mine/MineSkeleton.tsx'
import type { BatchDto } from '../phase/model.ts'
import * as m from '#messages'

// A participant's own claims in a round.
//
// Everything they filed is read once (use-own-claims.ts) and drawn by the
// folio in ../mine; this is only the page those stand on.

const styles = stylex.create({
  // beside its contents the page takes the room there is and scrolls inside
  // it; on a phone it grows with what it holds, or its last lines would run
  // out under the room the shell keeps for its bar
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

export default function MyEntriesPage() {
  // from a tablet up the contents and the sheet scroll each in their own
  // place and the window never does; on a phone it is a page like any other
  return (
    <>
      <ScreenFill from="tablet" />
      <BatchScreen title={m.entry_tab()} chrome="none" requires="personal">
        {/* one page per round: nothing open in one is laid over another */}
        {(batch) => <Body key={batch.id} batch={batch} />}
      </BatchScreen>
    </>
  )
}

function Body({ batch }: { batch: BatchDto }) {
  const failures = useLoadFailure()
  const own = useOwnClaims(batch)
  return (
    <AsyncSection
      pending={own.pending && own.failure === null}
      error={own.failure === null ? null : failures.of(own.failure)}
      retrying={own.retrying}
      headingLevel={2}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={own.retry}
      skeleton={<MineSkeleton quiet />}
      xstyle={styles.fill}
    >
      <MineFolio own={own} />
    </AsyncSection>
  )
}
