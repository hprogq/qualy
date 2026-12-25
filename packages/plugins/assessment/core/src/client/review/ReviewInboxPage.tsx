'use client'

import * as stylex from '@stylexjs/stylex'
import { ScreenFill } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { Folio } from '@qualy/ui/folio'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { useLoadFailure } from '@qualy/web-runtime'
import * as m from '#messages'
import { BatchScreen } from '../batch/BatchScreen.tsx'
import { titleOf } from '../claims/words.ts'
import { ListSkeleton } from '../contents/ListSkeleton.tsx'
import type { BatchDto } from '../phase/model.ts'
import { ActsSheet } from './desk/ActsSheet.tsx'
import { AskedSheet } from './desk/AskedSheet.tsx'
import { DeskContents } from './desk/DeskContents.tsx'
import { DeskPhone } from './desk/DeskPhone.tsx'
import { type AskedDto, useReviewDesk } from './desk/use-desk.ts'
import { WaitingSheet } from './desk/WaitingSheet.tsx'
import { useTakeBack } from './use-take-back.tsx'

// A reviewer's work in a round: what waits for them, what they wait for, and
// what they have done. A claim is judged on a page of its own
// (ReviewInstancePage.tsx), and the way back finds this one as it was left.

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

export default function ReviewInboxPage() {
  // from a tablet up the contents and the sheet scroll each in their own
  // place and the window never does; on a phone it is a page like any other
  return (
    <>
      <ScreenFill from="tablet" />
      <BatchScreen title={m.review_tab()} chrome="none" requires="review">
        {(batch) => <Body key={batch.id} batch={batch} />}
      </BatchScreen>
    </>
  )
}

function Body({ batch }: { batch: BatchDto }) {
  const failures = useLoadFailure()
  const work = useReviewDesk(batch)
  const takeBack = useTakeBack(work.refresh)
  const take = (ask: AskedDto) =>
    takeBack.ask({
      requestId: ask.requestId,
      participantName: ask.participantName,
      called: titleOf(ask.name, ask.itemTitle),
    })
  const { desk, place } = work
  return (
    <AsyncSection
      pending={desk.isPending && !desk.isError}
      error={desk.isError && desk.data === undefined ? failures.of(desk.error) : null}
      retrying={desk.isFetching}
      headingLevel={2}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void desk.refetch()}
      skeleton={
        <ListSkeleton
          page={m.review_tab()}
          title={m.queue_waiting()}
          contents={m.queue_contents()}
        />
      }
      xstyle={styles.fill}
    >
      <AtWidth from={768}>
        <Folio
          opened={place.view === 'waiting' ? (place.itemId ?? 'waiting') : place.view}
          label={m.queue_contents()}
          contents={<DeskContents work={work} />}
        >
          {place.view === 'asked' ? (
            <AskedSheet work={work} onTakeBack={take} />
          ) : place.view === 'done' ? (
            <ActsSheet work={work} />
          ) : (
            <WaitingSheet work={work} />
          )}
        </Folio>
      </AtWidth>
      <AtWidth below={768}>
        <Folio opened={place.view} label={m.review_tab()}>
          <DeskPhone work={work} onTakeBack={take} />
        </Folio>
      </AtWidth>
      {takeBack.dialog}
    </AsyncSection>
  )
}
