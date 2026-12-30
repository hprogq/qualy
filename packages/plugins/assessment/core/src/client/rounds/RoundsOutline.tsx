'use client'

import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { state_loading } from '@qualy/web-i18n/messages'
import { AtWidth } from '@qualy/ui/at-width'
import { Bone, Outline, waveAt } from '@qualy/ui/outline'
import { Button } from '@qualy/ui/button'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LeftRing } from '../times/marks.tsx'
import { FrontRoom } from './Front.tsx'
import { drawn, front } from './front.styles.ts'
import { desk } from './desk.styles.ts'
import { RoundsHead, ViewSwitch } from './Head.tsx'
import { Paper } from './Paper.tsx'
import { roundsPlaceOf } from './reads.ts'
import { HandHead } from './RoundsHand.tsx'
import { RoundsList } from './RoundsList.tsx'
import type { RoundsView } from './view.ts'
import * as m from '#messages'

// The page of rounds before any of them is known: its name and its ring stand
// where they will, and grey where a round has its own words. Whether there
// will be others beside it is not known yet, and nothing stands for them.

const styles = stylex.create({
  whole: { flexBasis: '0%' },
  hand: { display: 'flex', flexDirection: 'column' },
  words: { gap: 14 },
  stages: {
    display: 'flex',
    height: 54,
    alignItems: 'center',
    marginInline: layout.pageGutter,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
})

const nothing = () => undefined

const Words = ({ hand = false }: { hand?: boolean }) => (
  <FrontRoom hand={hand}>
    <LeftRing
      size={288}
      weight={34}
      pieces={60}
      full={null}
      still="spent"
      drawn={[drawn.ring, hand && drawn.hand]}
    />
    <span {...stylex.props(front.words, hand && front.wordsHand, styles.words, waveAt(1))}>
      <Bone w={hand ? 270 : 380} h={hand ? 26 : 34} />
      <Bone w={hand ? 180 : 250} h={hand ? 26 : 34} />
    </span>
  </FrontRoom>
)

export function FrontOutline() {
  return (
    <Outline label={state_loading()} xstyle={styles.whole}>
      <AtWidth from={768}>
        <Paper ground>
          <div {...stylex.props(desk.desk)}>
            <div {...stylex.props(desk.sheet)}>
              <RoundsHead />
              <Words />
            </div>
          </div>
        </Paper>
      </AtWidth>
      <AtWidth below={768}>
        <div {...stylex.props(styles.hand)}>
          <HandHead />
          <Words hand />
          <div {...stylex.props(styles.stages)}>
            <Bone w={160} h={14} />
          </div>
        </div>
      </AtWidth>
    </Outline>
  )
}

/** the table waits as itself: its columns are known, and its lines are grey */
export function ListFrame({ tools, children }: { tools?: ReactNode; children: ReactNode }) {
  return (
    <Paper>
      <RoundsHead ways={<ViewSwitch view="list" onView={nothing} />}>{tools}</RoundsHead>
      {children}
    </Paper>
  )
}

export function RoundsOutline({ view }: { view: RoundsView }) {
  if (view === 'front') return <FrontOutline />
  return (
    <Outline label={state_loading()} xstyle={styles.whole}>
      <ListFrame tools={<Button variant="outline">{m.batch_new()}</Button>}>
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
      </ListFrame>
    </Outline>
  )
}
