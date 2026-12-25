'use client'

import { Suspense, useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ScreenFill, useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { Folio } from '@qualy/ui/folio'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { BatchScreen } from '../batch/BatchScreen.tsx'
import { ListSkeleton } from '../contents/ListSkeleton.tsx'
import { useResponseRule } from '../deadline/use-response-rule.ts'
import type { BatchDto } from '../phase/model.ts'
import { ActsSheet } from './ActsSheet.tsx'
import { ClaimsContents } from './ClaimsContents.tsx'
import { WayBack } from './ClaimsHead.tsx'
import { ClaimsPhone } from './ClaimsPhone.tsx'
import { ClaimsSheet } from './ClaimsSheet.tsx'
import { type Deed, ExportDialog, fetchLayers, OpenClaim, SendDialog } from './deeds.ts'
import { useClaimsGo } from './use-claims-go.ts'
import { useOpenClaim } from './use-open-claim.ts'
import { useRoundClaims } from './use-round-claims.ts'
import * as m from '#messages'

// Every claim of a round, for whoever answers for it: question by question or
// all together, what each field holds, what is worth another look, and what
// reviewers did. One claim opens over the page, and what is done to claims is
// asked about before it is done.

const styles = stylex.create({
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

export default function RoundClaimsPage() {
  // from a tablet up the contents and the sheet scroll each in their own
  // place and the window never does; on a phone it is a page like any other
  return (
    <>
      <ScreenFill from="tablet" />
      <BatchScreen title={m.records_tab()} chrome="none" requires="claims">
        {(batch) => <Body key={batch.id} batch={batch} />}
      </BatchScreen>
    </>
  )
}

function Body({ batch }: { batch: BatchDto }) {
  const failures = useLoadFailure()
  const work = useRoundClaims(batch)
  const go = useClaimsGo()
  const claim = useOpenClaim(work)
  const rule = useResponseRule(batch.id) ?? null
  const [deed, setDeed] = useState<Deed | null>(null)
  // what is asked goes away with its words still on it
  const asked = useLingering(deed)
  const [turn, setTurn] = useState(0)
  const ask = (next: Deed) => {
    // each asking begins anew, whatever the one before it was told
    setTurn((count) => count + 1)
    setDeed(next)
  }
  const { contents, place } = work
  const listed = contents.data !== undefined
  // once the page stands, what opens over it is fetched while nobody waits for it
  useEffect(() => {
    if (!listed) return
    const later = setTimeout(fetchLayers, 800)
    return () => clearTimeout(later)
  }, [listed])
  return (
    <AsyncSection
      pending={contents.isPending && !contents.isError}
      error={contents.isError && contents.data === undefined ? failures.of(contents.error) : null}
      retrying={contents.isFetching}
      headingLevel={2}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void contents.refetch()}
      skeleton={
        <ListSkeleton
          page={m.records_tab()}
          title={m.records_all()}
          contents={m.records_contents()}
        />
      }
      xstyle={styles.fill}
    >
      <AtWidth from={768}>
        <Folio
          opened={place.view === 'acts' ? 'acts' : (place.itemId ?? 'all')}
          label={m.records_contents()}
          contents={<ClaimsContents work={work} go={go} />}
        >
          {place.view === 'acts' ? (
            <ActsSheet work={work} go={go} onOpen={claim.open} onDeed={ask} />
          ) : (
            <ClaimsSheet
              key={place.itemId ?? 'all'}
              work={work}
              go={go}
              onOpen={claim.open}
              onDeed={ask}
            />
          )}
        </Folio>
      </AtWidth>
      <AtWidth below={768}>
        <Folio opened={place.view} label={m.records_tab()}>
          <ClaimsPhone
            work={work}
            go={go}
            wayBack={<WayBack batchId={batch.id} />}
            onOpen={claim.open}
            onDeed={ask}
          />
        </Folio>
      </AtWidth>
      <Suspense fallback={null}>
        <OpenClaim
          claimId={claim.claimId}
          batch={batch}
          items={work.items}
          groups={work.groups}
          known={claim.known}
          place={claim.place}
          onClose={claim.close}
          onWhom={(participantId) => go.toClaims(null, 'records', { who: participantId })}
          onDeed={ask}
          onDone={work.refresh}
        />
      </Suspense>
      <Suspense fallback={null}>
        {asked !== null && (asked.kind === 'return' || asked.kind === 'reopen') && (
          <SendDialog
            key={turn}
            open={deed !== null}
            batchId={batch.id}
            kind={asked.kind}
            on={asked.on}
            others={asked.others}
            rule={rule}
            onClose={() => setDeed(null)}
            onDone={work.refresh}
          />
        )}
        {asked?.kind === 'export' && (
          <ExportDialog
            key={turn}
            open={deed !== null}
            work={work}
            picked={asked.picked}
            onClose={() => setDeed(null)}
          />
        )}
      </Suspense>
    </AsyncSection>
  )
}
