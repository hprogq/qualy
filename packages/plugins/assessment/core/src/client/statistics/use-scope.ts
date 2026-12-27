import { useMemo } from 'react'
import { toast } from '@qualy/ui/toast'
import { unitLabels, unitLines } from '@qualy/web-table/unit-lines'
import { ticksOf } from '@qualy/web-table/unit-ticks'
import type { FrameDto } from './dto.ts'
import { UNITS_MOST } from './reads.ts'
import type { StatisticsAt } from './use-place.ts'
import * as m from '#messages'

/** as many of the units as are named beside the date; past that they are only counted */
const NAMED = 3

/**
 * Whose statistics they are, as somebody chooses it: everybody a reader is
 * told of, or the people of some of the units those stand in. A unit is
 * chosen with everything below it, and what is chosen is said by the highest
 * units that are. Units that nobody stands in, where the round is read of a
 * copy or people moved since, are still what was chosen: they hold nobody.
 */
export const useScope = (frame: FrameDto | undefined, at: StatisticsAt) => {
  const units = frame?.units ?? NONE
  const { unitIds, go } = at
  return useMemo(() => {
    const ticks = ticksOf(units, unitIds)
    const labels = unitLabels(units)
    const lines = unitLines(units)
    const { tops } = ticks
    const all = unitIds.length === 0
    const names = tops.map(({ id }) => labels.get(id) ?? '')
    // whoever is told of a part of the round alone is told which
    const [branch, ...others] = lines.filter(({ depth }) => depth === 0)
    const everybody =
      frame?.whole !== false
        ? m.statistics_everybody()
        : branch !== undefined && others.length === 0
          ? branch.name
          : m.statistics_everyoneMine()
    const choose = (chosen: Iterable<string>) => {
      const next = ticksOf(units, chosen).tops
      const whole = next.reduce((sum, { within }) => sum + within, 0) === (frame?.people ?? 0)
      if (!whole && next.length > UNITS_MOST)
        toast.error(m.statistics_unitsMost({ count: UNITS_MOST }))
      else go({ unitIds: whole ? [] : next.map(({ id }) => id) })
    }
    return {
      units,
      lines,
      ticks,
      labels,
      /** nothing is chosen, which is everybody */
      all,
      everybody,
      people: all ? (frame?.people ?? 0) : tops.reduce((sum, { within }) => sum + within, 0),
      /** what stands on the key: a name where one says it, and otherwise how many */
      name: all
        ? everybody
        : names.length === 0
          ? m.statistics_unitsLost()
          : names.length === 1
            ? names[0]!
            : m.statistics_unitsMany({ count: names.length }),
      /** the units by name where the key only counts them */
      names: names.length > 1 && names.length <= NAMED ? names : null,
      turn: (id: string) => choose(ticks.turned(id)),
      only: (id: string) => choose([id]),
      clear: () => go({ unitIds: [] }),
      choose,
    }
  }, [units, unitIds, go, frame?.people, frame?.whole])
}

const NONE: FrameDto['units'] = []

export type Scope = ReturnType<typeof useScope>
