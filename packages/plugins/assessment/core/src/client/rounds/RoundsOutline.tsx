'use client'

import * as stylex from '@stylexjs/stylex'
import { state_loading } from '@qualy/web-i18n/messages'
import { AtWidth } from '@qualy/ui/at-width'
import { Bone, Outline, waveAt, Words } from '@qualy/ui/outline'
import { LeftRing } from '../times/marks.tsx'
import { Corner, Side } from './Beside.tsx'
import { FrontRoom } from './Front.tsx'
import { drawn as ring, front } from './front.styles.ts'
import { desk } from './desk.styles.ts'
import { GroupsOutline } from './Groups.tsx'
import { NewKeyOutline, RoundsHead, ViewSwitch } from './Head.tsx'
import { Paper } from './Paper.tsx'
import { HandOutline } from './RoundsHand.tsx'
import { SeekRounds } from './SeekRounds.tsx'
import { StageBandOutline } from './StageBand.tsx'
import { type Drawn, useDrawn } from './view.ts'
import * as m from '#messages'

// The page of rounds before any of them is known: its name, its ring and its
// keys stand where they will, and grey where a round has its own words. How
// many others there are is not known either; they had a side of the page the
// last time, or a card in its corner, or there were none, and so it is drawn.

const styles = stylex.create({
  whole: { flexBasis: '0%' },
  key: { width: '100%' },
})

const nothing = () => undefined

/** the round in front: its ring, a name of two lines, how much waits in it, and the key */
const Front = ({ hand = false }: { hand?: boolean }) => (
  <FrontRoom hand={hand}>
    <LeftRing
      size={288}
      weight={34}
      pieces={60}
      full={null}
      still="spent"
      drawn={[ring.ring, hand && ring.hand]}
    />
    <span {...stylex.props(front.words, hand && front.wordsHand)}>
      <span {...stylex.props(front.nameRoom, hand && front.nameRoomHand, waveAt(1))}>
        <Bone w={hand ? 214 : 318} h={hand ? 22 : 30} />
        <Bone w={hand ? 244 : 362} h={hand ? 22 : 30} />
      </span>
      <Words w={152} h={11} xstyle={[front.counts, hand && front.countsHand, waveAt(2)]} />
      <span data-slot="key-outline" {...stylex.props(waveAt(3), hand && styles.key)}>
        <Bone w={138} h={48} xstyle={[front.keyRoom, hand && front.keyRoomHand]} />
      </span>
    </span>
  </FrontRoom>
)

export function FrontOutline({ drawn }: { drawn: Drawn }) {
  const { beside, creates } = drawn
  return (
    <Outline label={state_loading()} xstyle={styles.whole}>
      <AtWidth from={768}>
        <Paper ground>
          <div
            {...stylex.props(
              desk.desk,
              beside === 'side' && desk.beside,
              beside !== 'side' && beside > 0 && desk.besideFew,
            )}
          >
            <div {...stylex.props(desk.sheet)}>
              <RoundsHead ways={beside === 'side' && <ViewSwitch view="front" onView={nothing} />}>
                {creates && <NewKeyOutline />}
              </RoundsHead>
              <Front />
              <StageBandOutline />
            </div>
            {beside === 'side' && (
              <Side label={m.batch_all()} seek={<SeekRounds whole sought="" onSeek={nothing} />}>
                {() => <GroupsOutline />}
              </Side>
            )}
            {beside !== 'side' && beside > 0 && (
              <Corner label={m.batch_all()}>
                <GroupsOutline few={beside} corner />
              </Corner>
            )}
          </div>
        </Paper>
      </AtWidth>
      <AtWidth below={768}>
        <HandOutline drawn={drawn}>
          <Front hand />
        </HandOutline>
      </AtWidth>
    </Outline>
  )
}

/** as a server draws it for a request, and a browser as it knows it was the last time */
export function RoundsOutline({ drawn }: { drawn: Drawn }) {
  return <FrontOutline drawn={useDrawn(drawn)} />
}
