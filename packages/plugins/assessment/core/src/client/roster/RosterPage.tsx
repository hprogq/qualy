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
import { SendDialog } from '../round-claims/deeds.ts'
import {
  AddPeople,
  fetchRosterLayers,
  OpenPerson,
  PlacementDialog,
  ReadmitDialog,
  RemoveDialog,
  type RosterDeed,
  RosterExport,
} from './deeds.ts'
import { RosterContents } from './RosterContents.tsx'
import { RosterPhone } from './RosterPhone.tsx'
import { RosterSheet } from './RosterSheet.tsx'
import { useOpenPerson } from './use-open-person.ts'
import { useRosterGo } from './use-roster-go.ts'
import { useRoster } from './use-roster.ts'
import * as m from '#messages'

// The people of a round, for whoever answers for them: unit by unit, who they
// are, how far what each filed has got and what it came to, whom the
// organization has elsewhere by now, and whoever was taken off. One person
// opens over the page, and what is done to the roster is asked about before
// it is done.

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

export default function RosterPage() {
  // from a tablet up the units and the sheet scroll each in their own place
  // and the window never does; on a phone it is a page like any other
  return (
    <>
      <ScreenFill from="tablet" />
      <BatchScreen title={m.participantResults_tab()} chrome="none" requires="results">
        {(batch) => <Body key={batch.id} batch={batch} />}
      </BatchScreen>
    </>
  )
}

function Body({ batch }: { batch: BatchDto }) {
  const failures = useLoadFailure()
  const work = useRoster(batch)
  const go = useRosterGo()
  const opened = useOpenPerson(work)
  const rule = useResponseRule(batch.id) ?? null
  const [deed, setDeed] = useState<RosterDeed | null>(null)
  // what is asked goes away with its words still on it
  const asked = useLingering(deed)
  const [turn, setTurn] = useState(0)
  const ask = (next: RosterDeed) => {
    // each asking begins anew, whatever the one before it was told
    setTurn((count) => count + 1)
    setDeed(next)
  }
  const { contents, place, may, begun } = work
  const listed = contents.data !== undefined
  // once the page stands, what opens over it is fetched while nobody waits for it
  useEffect(() => {
    if (!listed) return
    const later = setTimeout(() => fetchRosterLayers(may), 800)
    return () => clearTimeout(later)
  }, [listed, may])
  const dialog = {
    open: deed !== null,
    batchId: batch.id,
    onClose: () => setDeed(null),
    onDone: work.refresh,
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
        <ListSkeleton
          page={m.participantResults_tab()}
          title={m.people_all()}
          contents={m.people_units()}
        />
      }
      xstyle={styles.fill}
    >
      <AtWidth from={768}>
        <Folio
          opened={place.tab === 'changes' ? 'changes' : (place.table.unitId ?? 'all')}
          label={m.people_units()}
          contents={<RosterContents work={work} go={go} />}
        >
          <RosterSheet work={work} go={go} onOpen={opened.open} onDeed={ask} />
        </Folio>
      </AtWidth>
      <AtWidth below={768}>
        <Folio opened={place.tab} label={m.participantResults_tab()}>
          <RosterPhone work={work} go={go} onOpen={opened.open} onDeed={ask} />
        </Folio>
      </AtWidth>
      <Suspense fallback={null}>
        <OpenPerson work={work} opened={opened} onDeed={ask} />
      </Suspense>
      <Suspense fallback={null}>
        {asked?.kind === 'add' && (
          <AddPeople
            key={turn}
            open={deed !== null}
            work={work}
            numbers={asked.numbers}
            onClose={dialog.onClose}
          />
        )}
        {asked?.kind === 'remove' && (
          <RemoveDialog key={turn} {...dialog} begun={begun} chosen={asked.chosen} />
        )}
        {asked?.kind === 'readmit' && (
          <ReadmitDialog key={turn} {...dialog} chosen={asked.chosen} />
        )}
        {(asked?.kind === 'sync' || asked?.kind === 'keep') && (
          <PlacementDialog key={turn} {...dialog} kind={asked.kind} rows={asked.rows} />
        )}
        {asked?.kind === 'take' && (
          <RosterExport
            key={turn}
            open={deed !== null}
            work={work}
            chosen={asked.chosen}
            onClose={dialog.onClose}
          />
        )}
        {(asked?.kind === 'return' || asked?.kind === 'reopen') && (
          <SendDialog
            key={turn}
            {...dialog}
            kind={asked.kind}
            on={asked.on}
            others={asked.others}
            rule={rule}
          />
        )}
      </Suspense>
    </AsyncSection>
  )
}
