'use client'

import { Suspense, useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ShieldOffIcon } from 'lucide-react'
import { ScreenFill, useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { Folio } from '@qualy/ui/folio'
import { Blank } from '@qualy/ui/screen'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { BatchScreen } from '../batch/BatchScreen.tsx'
import { ListSkeleton } from '../contents/ListSkeleton.tsx'
import type { BatchDto } from '../phase/model.ts'
import {
  fetchLayers,
  ImportDialog,
  type OfficeDeed,
  OfficeExport,
  OpenRecord,
  RecordDialog,
  RevokeDialog,
} from './deeds.ts'
import { OfficeContents } from './OfficeContents.tsx'
import { OfficePhone } from './OfficePhone.tsx'
import { OfficeSheet } from './OfficeSheet.tsx'
import { useOfficeGo } from './use-office-go.ts'
import { useOffice } from './use-office.ts'
import { useOpenRecord } from './use-open-record.ts'
import * as m from '#messages'

// What the office records in a round itself: question by question who has it
// and who does not yet, what was taken back, and each time something was
// done. Recording, bringing a list in and taking back are each asked in a
// window over the page.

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
  refused: { minHeight: '22rem', borderWidth: 0 },
})

export default function OfficePage() {
  // from a tablet up the contents and the sheet scroll each in their own
  // place and the window never does; on a phone it is a page like any other
  return (
    <>
      <ScreenFill from="tablet" />
      <BatchScreen title={m.record_tab()} chrome="none">
        {(batch) =>
          batch.capabilities.record ? (
            <Body key={batch.id} batch={batch} />
          ) : (
            // whoever may not is told so, with whom to ask
            <Blank
              icon={<ShieldOffIcon aria-hidden />}
              title={m.record_noStanding()}
              description={m.record_noStandingHint()}
              xstyle={styles.refused}
            />
          )
        }
      </BatchScreen>
    </>
  )
}

function Body({ batch }: { batch: BatchDto }) {
  const failures = useLoadFailure()
  const work = useOffice(batch)
  const go = useOfficeGo()
  const record = useOpenRecord(work)
  const [deed, setDeed] = useState<OfficeDeed | null>(null)
  // what is asked goes away with its words still on it
  const asked = useLingering(deed)
  const [turn, setTurn] = useState(0)
  const ask = (next: OfficeDeed) => {
    // each asking begins anew, whatever the one before it was told
    setTurn((count) => count + 1)
    setDeed(next)
  }
  const shut = () => setDeed(null)
  const { contents, place } = work
  const listed = contents.data !== undefined
  // once the page stands, what opens over it is fetched while nobody waits for it
  useEffect(() => {
    if (!listed) return
    const later = setTimeout(fetchLayers, 800)
    return () => clearTimeout(later)
  }, [listed])
  /** what was recorded is looked at next, unless somebody is going through who has none yet */
  const done = (itemId: string) => {
    shut()
    work.refresh()
    if (place.view === 'records' && place.itemId === itemId && place.tab === 'open') return
    go.toRecords(itemId)
  }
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
        <ListSkeleton page={m.record_tab()} title={m.office_all()} contents={m.office_contents()} />
      }
      xstyle={styles.fill}
    >
      <AtWidth from={768}>
        <Folio
          opened={place.view === 'acts' ? 'acts' : (place.itemId ?? 'all')}
          label={m.office_contents()}
          contents={<OfficeContents work={work} go={go} />}
        >
          <OfficeSheet
            key={place.view === 'acts' ? 'acts' : (place.itemId ?? 'all')}
            work={work}
            go={go}
            onOpen={record.open}
            onDeed={ask}
          />
        </Folio>
      </AtWidth>
      <AtWidth below={768}>
        <Folio opened={place.view} label={m.record_tab()}>
          <OfficePhone work={work} go={go} onOpen={record.open} onDeed={ask} />
        </Folio>
      </AtWidth>
      <Suspense fallback={null}>
        <OpenRecord
          recordId={record.recordId}
          work={work}
          known={record.known}
          place={record.place}
          onClose={record.close}
          onWhom={(one) =>
            go.toRecords(null, 'records', { q: one.businessNo ?? one.participantName })
          }
          onAct={(actId) => go.toActs({ did: actId }, 'push')}
          onDeed={ask}
        />
      </Suspense>
      <Suspense fallback={null}>
        {asked?.kind === 'record' && (
          <RecordDialog
            key={turn}
            open={deed !== null}
            work={work}
            itemId={asked.itemId}
            people={asked.people}
            onClose={shut}
            onDone={done}
          />
        )}
        {asked?.kind === 'import' && (
          <ImportDialog
            key={turn}
            open={deed !== null}
            work={work}
            itemId={asked.itemId}
            onClose={shut}
            onDone={done}
          />
        )}
        {(asked?.kind === 'revoke' || asked?.kind === 'revoke-act') && (
          <RevokeDialog
            key={turn}
            open={deed !== null}
            batchId={batch.id}
            deed={asked}
            onClose={shut}
            onDone={work.refresh}
          />
        )}
        {asked?.kind === 'take' && (
          <OfficeExport
            key={turn}
            open={deed !== null}
            work={work}
            picked={asked.picked}
            onClose={shut}
          />
        )}
      </Suspense>
    </AsyncSection>
  )
}
