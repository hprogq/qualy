'use client'

import * as stylex from '@stylexjs/stylex'
import { state_loading } from '@qualy/web-i18n/messages'
import { Outline } from '@qualy/ui/outline'
import { NewKeyOutline, RoundsHead, ViewSwitch } from './Head.tsx'
import { Paper } from './Paper.tsx'
import { roundsPlaceOf } from './reads.ts'
import { RoundsList } from './RoundsList.tsx'
import { SeekRounds } from './SeekRounds.tsx'
import type { Drawn } from './view.ts'

const styles = stylex.create({
  whole: { flexBasis: '0%' },
})

const nothing = () => undefined

/** the page of rounds as a table waits as itself: its columns are known, and its lines are grey */
export function ListOutline({ drawn }: { drawn: Drawn }) {
  return (
    <Outline label={state_loading()} xstyle={styles.whole}>
      <Paper>
        <RoundsHead ways={<ViewSwitch view="list" onView={nothing} />}>
          <SeekRounds sought="" onSeek={nothing} />
          {drawn.creates && <NewKeyOutline />}
        </RoundsHead>
        <RoundsList
          table={undefined}
          place={roundsPlaceOf(() => '')}
          error={null}
          retrying={false}
          onRetry={nothing}
          onKind={nothing}
          onOrder={nothing}
          onPage={nothing}
          empty={null}
        />
      </Paper>
    </Outline>
  )
}
