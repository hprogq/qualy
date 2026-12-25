import type { MovedAs, Nowhere } from '../../roster/kinds.ts'
import { nameless } from './nameless.ts'
import type { MovedRow } from './use-roster.ts'
import * as m from '#messages'

// Where the round has somebody and where the organization has them by now, in
// words: the one thing that differs the most, and what is above it.

/** what became of them, as the list is narrowed by it */
export const KIND_WORD: Readonly<Record<MovedAs, () => string>> = {
  unit: () => m.people_movedUnit(),
  above: () => m.people_movedAbove(),
  type: () => m.people_movedType(),
  beyond: () => m.people_movedBeyond(),
  nowhere: () => m.people_movedNowhere(),
  off: () => m.people_movedOff(),
}

const NOWHERE_WORD: Readonly<Record<Nowhere, () => string>> = {
  gone: () => m.people_movedGone(),
  disabled: () => m.people_movedOff(),
  unplaced: () => m.people_movedNowhere(),
}

type Placement = MovedRow['frozen']

/** as many of the units above one as tell it from another of its name */
const NEAR = 2

/** the unit somebody stands at, and the nearest above it that the reader is given the names of */
const standsAt = ({ units }: Placement) => ({
  unit: units.at(-1)?.name ?? nameless(),
  above: units
    .slice(0, -1)
    .flatMap(({ name }) => name ?? [])
    .slice(-NEAR)
    .join(' / '),
})

export interface Move {
  /** where the round has them, or as what */
  readonly was: string
  readonly wasAbove: string
  readonly now: string
  readonly nowAbove: string
  /** what it would cost them to be taken there; none where it costs nothing */
  readonly cost: string | null
  /** there is nowhere this reader could take them to */
  readonly stuck: boolean
}

export const moveOf = (row: MovedRow): Move => {
  const was = standsAt(row.frozen)
  const from = { was: was.unit, wasAbove: was.above }
  if (row.unavailable !== null || row.current === null)
    return {
      ...from,
      now: row.unavailable !== null ? NOWHERE_WORD[row.unavailable]() : m.people_beyondUnit(),
      nowAbove: row.unavailable === null ? m.placement_beyondHint() : '',
      cost: null,
      stuck: true,
    }
  const now = standsAt(row.current)
  const cost =
    row.closedBySync !== null && row.closedBySync > 0
      ? m.people_moveCost({ count: row.closedBySync })
      : null
  if (row.kind === 'type')
    return {
      was: row.frozen.userType.name ?? nameless(),
      wasAbove: [was.above, was.unit].filter((one) => one !== '').join(' / '),
      now: row.current.userType.name ?? nameless(),
      nowAbove: '',
      cost,
      stuck: !row.canSync,
    }
  return { ...from, now: now.unit, nowAbove: now.above, cost, stuck: !row.canSync }
}
