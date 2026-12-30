import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Nothing } from '@qualy/ui/nothing'
import { Corner, Side } from './Beside.tsx'
import { desk } from './desk.styles.ts'
import { Front } from './Front.tsx'
import { Groups } from './Groups.tsx'
import {
  answered,
  FEW,
  type FrontRounds,
  inFrontOf,
  manyOf,
  type Others,
  othersThan,
  type Search,
} from './round.ts'
import { SeekRounds } from './SeekRounds.tsx'
import { StageBand } from './StageBand.tsx'
import * as m from '#messages'

// The page at a desk: the round in front on a sheet of its own, its stages at
// the foot of that, and the others beside it on the ground - or, a few of
// them, on a card in the corner.

/** what a search left of all the rounds, the one in front among them */
function Found({
  search: { found, sought, failed },
  scroller,
  onAll,
}: {
  search: Search
  scroller: HTMLElement | null
  onAll: (status: 'active' | 'draft') => void
}) {
  if (found === undefined) return failed
  if (manyOf(found) === 0) {
    return (
      <Nothing
        small
        state="narrowed"
        title={m.batch_emptySearch()}
        says={m.batch_emptySearchHint()}
      />
    )
  }
  return <Groups others={found} sought={sought} found scroller={scroller} onAll={onAll} />
}

export function RoundsDesk({
  rounds,
  search,
  onAll,
  head,
  empty,
}: {
  rounds: FrontRounds
  search: Search
  onAll: (status: 'active' | 'draft') => void
  head: ReactNode
  /** what stands in the middle where there are none at all */
  empty: ReactNode
}) {
  const inFront = inFrontOf(rounds)
  if (inFront === undefined) {
    return (
      <div {...stylex.props(desk.desk)}>
        <div {...stylex.props(desk.sheet)}>
          {head}
          <div {...stylex.props(desk.none)}>{empty}</div>
        </div>
      </div>
    )
  }
  const others: Others = othersThan(inFront, rounds)
  const many = manyOf(others)
  const few = many <= FEW
  const ended = inFront.status === 'archived'
  return (
    <div
      data-testid="rounds-desk"
      data-others={many}
      {...stylex.props(desk.desk, many > 0 && (few ? desk.besideFew : desk.beside))}
    >
      <div data-slot="front-sheet" {...stylex.props(desk.sheet)}>
        {head}
        <Front round={inFront} />
        <StageBand round={inFront} />
      </div>
      {many > 0 &&
        (few ? (
          <Corner label={m.batch_all()}>
            <Groups others={others} frontEnded={ended} corner />
          </Corner>
        ) : (
          <Side
            label={m.batch_all()}
            seek={<SeekRounds whole sought={search.sought} onSeek={search.onSeek} />}
          >
            {(scroller) =>
              answered(search) ? (
                <Found search={search} scroller={scroller} onAll={onAll} />
              ) : (
                <Groups others={others} frontEnded={ended} scroller={scroller} onAll={onAll} />
              )
            }
          </Side>
        ))}
    </div>
  )
}
