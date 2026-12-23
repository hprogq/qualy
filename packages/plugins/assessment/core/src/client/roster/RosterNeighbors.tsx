import type { ReactNode } from 'react'

import { NeighborKeys } from '../NeighborKeys.tsx'
import type { RosterWalk } from './roster-walk.ts'
import * as m from '#messages'

// Walking from one person to the next without going back to the list.
//
// The keys step along the same rows the list beside the account shows
// (roster-walk), so the next one is always the next one there.
//
// When the list lets go of the open person while they are open - dealt with,
// on a list of everybody with something waiting - the keys go on from the
// place they left. When it never held them - a search that does not find
// them, a link to somebody off it - the keys stay where they are and say
// there is nowhere to step, rather than leaving the row with a hole in it.

export function RosterNeighbors({
  walk,
  pendingId,
  onOpen,
  list,
}: {
  walk: RosterWalk
  pendingId?: string | undefined
  /** open this person, and put the list on the page they stand on */
  onOpen: (participantId: string, page: number) => void
  /**
   * The whole list, where it has no column of its own: drawn in a sheet
   * the place opens, and told how to close it once somebody is picked.
   */
  list?: (close: () => void) => ReactNode
}) {
  // nobody on the list and nothing narrowing it: nobody to step to, and
  // nothing to take back
  if (walk.state === 'ready' && walk.total === 0 && !walk.narrowed) return null

  const { previous, next, here, total } = walk
  const place =
    here !== null && total !== null
      ? m.roster_position({ position: here.position, total })
      : total !== null && walk.off
        ? m.roster_positionOff({ total })
        : ''
  const key = (label: string, row: typeof previous) => ({
    label,
    onPress: row === null ? null : () => onOpen(row.id, row.page),
    pending: pendingId !== undefined && pendingId === row?.id,
  })

  return (
    <NeighborKeys
      label={m.roster_neighbors()}
      testId="roster-neighbors"
      data={{
        'data-position': here?.position ?? '',
        'data-total': total ?? '',
        'data-off': walk.off || undefined,
      }}
      previous={key(m.roster_previous(), previous)}
      next={key(m.roster_next(), next)}
      place={place}
      list={
        list === undefined
          ? undefined
          : {
              heading: m.roster_walkHeading(),
              // the place, once there is one to say
              openLabel: place === '' ? m.roster_walkHeading() : m.roster_walkOpen({ place }),
              total,
              testId: 'roster-walk-sheet',
              openTestId: 'roster-walk-open',
              children: list,
            }
      }
    />
  )
}
