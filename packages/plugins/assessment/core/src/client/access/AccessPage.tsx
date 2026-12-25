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
import type { BatchDto } from '../phase/model.ts'
import {
  DecideDialog,
  fetchStaffLayers,
  GrantDialog,
  ImportDialog,
  OpenStaff,
  RevokeDialog,
  type StaffDeed,
  StaffExport,
  TurnOffDialog,
  UntilDialog,
} from './deeds.ts'
import { StaffContents } from './StaffContents.tsx'
import { StaffPhone } from './StaffPhone.tsx'
import { StaffSheet } from './StaffSheet.tsx'
import { useOpenStaff } from './use-open-staff.ts'
import { useStaffGo } from './use-staff-go.ts'
import { useStaff } from './use-staff.ts'
import * as m from '#messages'

// Who may work on a round, for whoever runs it: what each may do and where it
// comes from, what the organization changed about it since, whom the round
// brought in for itself, and which steps of review somebody is there for. One
// of them opens over the page, and what is done is asked about before it is.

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

export default function AccessPage() {
  // from a tablet up the units and the sheet scroll each in their own place
  // and the window never does; on a phone it is a page like any other
  return (
    <>
      <ScreenFill from="tablet" />
      <BatchScreen title={m.access_tab()} chrome="none" requires="manage">
        {(batch) => <Body key={batch.id} batch={batch} />}
      </BatchScreen>
    </>
  )
}

function Body({ batch }: { batch: BatchDto }) {
  const failures = useLoadFailure()
  const work = useStaff(batch)
  const go = useStaffGo()
  const opened = useOpenStaff(work)
  const [deed, setDeed] = useState<StaffDeed | null>(null)
  // what is asked goes away with its words still on it
  const asked = useLingering(deed)
  const [turn, setTurn] = useState(0)
  const ask = (next: StaffDeed) => {
    // each asking begins anew, whatever the one before it was told
    setTurn((count) => count + 1)
    setDeed(next)
  }
  const { contents, place } = work
  const listed = contents.data !== undefined
  // once the page stands, what opens over it is fetched while nobody waits for it
  useEffect(() => {
    if (!listed) return
    const later = setTimeout(fetchStaffLayers, 800)
    return () => clearTimeout(later)
  }, [listed])
  const dialog = { open: deed !== null, work, onClose: () => setDeed(null), onDeed: ask }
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
          page={m.access_tab()}
          title={m.access_everybody()}
          contents={m.access_units()}
        />
      }
      xstyle={styles.fill}
    >
      <AtWidth from={768}>
        <Folio
          opened={place.tab === 'acts' ? 'acts' : (place.unitId ?? 'all')}
          label={m.access_units()}
          contents={<StaffContents work={work} go={go} />}
        >
          <StaffSheet work={work} go={go} opened={opened} onDeed={ask} />
        </Folio>
      </AtWidth>
      <AtWidth below={768}>
        <Folio opened={place.tab} label={m.access_tab()}>
          <StaffPhone work={work} go={go} opened={opened} onDeed={ask} />
        </Folio>
      </AtWidth>
      <Suspense fallback={null}>
        <OpenStaff work={work} opened={opened} onDeed={ask} />
      </Suspense>
      <Suspense fallback={null}>
        {asked?.kind === 'grant' && <GrantDialog key={turn} {...dialog} begun={asked.begun} />}
        {asked?.kind === 'import' && <ImportDialog key={turn} {...dialog} />}
        {asked?.kind === 'export' && <StaffExport key={turn} {...dialog} chosen={asked.whom} />}
        {(asked?.kind === 'accept' || asked?.kind === 'refuse') && (
          <DecideDialog key={turn} {...dialog} deed={asked} />
        )}
        {asked?.kind === 'off' && (
          <TurnOffDialog key={turn} {...dialog} people={asked.people} code={asked.code} />
        )}
        {asked?.kind === 'revoke' && (
          <RevokeDialog key={turn} {...dialog} appointments={asked.appointments} />
        )}
        {asked?.kind === 'until' && (
          <UntilDialog key={turn} {...dialog} appointments={asked.appointments} />
        )}
      </Suspense>
    </AsyncSection>
  )
}
