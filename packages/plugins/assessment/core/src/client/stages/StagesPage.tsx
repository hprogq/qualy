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
  type Ask,
  DropDialog,
  EnterDialog,
  fetchLayers,
  ItemsDialog,
  PeopleDialog,
  SwapDialog,
  TimeDialog,
  UndateDialog,
} from './asks.ts'
import { StagesContents } from './StagesContents.tsx'
import { StagesPhone } from './StagesPhone.tsx'
import { StagesSheet } from './StagesSheet.tsx'
import { useStagesPlace } from './use-stages-place.ts'
import { useStages } from './use-stages.ts'
import * as m from '#messages'

// The stages of a round: when each of them runs, what may be done in it and
// by whom, and what was changed about any of that.
//
// What a stage is - its name, what it opens, to whom - is written on the page
// and saved together. When it runs is asked in a window that says everything
// that moves along, and takes effect at once.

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

export default function StagesPage() {
  // from a tablet up the contents and the sheet scroll each in their own
  // place and the window never does; on a phone it is a page like any other
  return (
    <>
      <ScreenFill from="tablet" />
      <BatchScreen title={m.phase_tab()} chrome="none" requires="manage">
        {/* one of these to a round: what is not saved in one is never laid over the next */}
        {(batch) => <Body key={batch.id} batch={batch} />}
      </BatchScreen>
    </>
  )
}

function Body({ batch }: { batch: BatchDto }) {
  const failures = useLoadFailure()
  const work = useStages(batch)
  const place = useStagesPlace(work.stages)
  const [ask, setAsk] = useState<Ask | null>(null)
  // what is asked goes away with its words still on it
  const asked = useLingering(ask)
  const [turn, setTurn] = useState(0)
  const put = (next: Ask) => {
    // each asking begins anew, whatever the one before it was told
    work.arrange.reset()
    work.enter.reset()
    setTurn((count) => count + 1)
    setAsk(next)
  }
  const shut = () => setAsk(null)
  const { plan } = work
  const read = plan.data !== undefined
  // once the page stands, what opens over it is fetched while nobody waits for it
  useEffect(() => {
    if (!read) return
    const later = setTimeout(fetchLayers, 800)
    return () => clearTimeout(later)
  }, [read])
  const window = { open: ask !== null, work, onClose: shut }
  return (
    <AsyncSection
      pending={plan.isPending && !plan.isError}
      error={plan.isError && plan.data === undefined ? failures.of(plan.error) : null}
      retrying={plan.isFetching}
      headingLevel={2}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void plan.refetch()}
      skeleton={
        <ListSkeleton page={m.phase_tab()} title={m.stages_all()} contents={m.phase_tab()} />
      }
      xstyle={styles.fill}
    >
      <AtWidth from={768}>
        <Folio
          opened={place.at}
          label={m.phase_tab()}
          contents={<StagesContents work={work} place={place} />}
        >
          <StagesSheet key={place.at} work={work} place={place} onAsk={put} />
        </Folio>
      </AtWidth>
      <AtWidth below={768}>
        <Folio opened="all" label={m.phase_tab()}>
          <StagesPhone work={work} place={place} onAsk={put} />
        </Folio>
      </AtWidth>
      <Suspense fallback={null}>
        {asked?.kind === 'time' && <TimeDialog key={turn} {...window} ask={asked} />}
        {asked?.kind === 'enter' && <EnterDialog key={turn} {...window} index={asked.index} />}
        {asked?.kind === 'undate' && <UndateDialog key={turn} {...window} index={asked.index} />}
        {asked?.kind === 'swap' && (
          <SwapDialog key={turn} {...window} index={asked.index} up={asked.up} />
        )}
        {asked?.kind === 'drop' && (
          <DropDialog key={turn} {...window} index={asked.index} onGone={place.leave} />
        )}
        {asked?.kind === 'items' && <ItemsDialog key={turn} {...window} id={asked.id} />}
        {asked?.kind === 'people' && <PeopleDialog key={turn} {...window} id={asked.id} />}
      </Suspense>
    </AsyncSection>
  )
}
