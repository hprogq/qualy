import type { TableUnit } from './unit-lines.ts'

// Units to tick, a whole branch at once. What is ticked is told by the lowest
// units of the tree, so a branch is ticked exactly when everything in it is,
// and partly while only some of it is.

export type Ticked = boolean | 'indeterminate'

export interface Ticks {
  /** what stands at a unit, by what is ticked below it */
  readonly stateOf: (id: string) => Ticked
  /** the same units with this one, and all below it, turned */
  readonly turned: (id: string) => ReadonlySet<string>
  /** the highest units that are ticked with everything below them, in their own order */
  readonly tops: readonly TableUnit[]
}

/** the lowest units of each branch, by the unit it begins with */
const lowestIn = (units: readonly TableUnit[]): ReadonlyMap<string, readonly string[]> => {
  const under = new Map<string, string[]>()
  for (const { id, parentId } of units)
    if (parentId !== null) under.set(parentId, [...(under.get(parentId) ?? []), id])
  const all = new Map<string, readonly string[]>()
  // each unit comes after the one it is under
  for (const { id } of units.toReversed()) {
    const below = under.get(id)
    all.set(id, below === undefined ? [id] : below.flatMap((one) => all.get(one) ?? []))
  }
  return all
}

/** `chosen` names units with everything below them; one that is not in the tree says nothing */
export const ticksOf = (units: readonly TableUnit[], chosen: Iterable<string>): Ticks => {
  const lows = lowestIn(units)
  const low = new Set([...chosen].flatMap((id) => lows.get(id) ?? []))
  const stateOf = (id: string): Ticked => {
    const all = lows.get(id) ?? []
    const on = all.filter((one) => low.has(one)).length
    return on === 0 ? false : on === all.length ? true : 'indeterminate'
  }
  const covered = new Set<string>()
  const tops = units.filter(({ id, parentId }) => {
    if (parentId !== null && covered.has(parentId)) {
      covered.add(id)
      return false
    }
    if (stateOf(id) !== true) return false
    covered.add(id)
    return true
  })
  return {
    stateOf,
    turned: (id) => {
      const next = new Set(low)
      const on = stateOf(id) === true
      for (const one of lows.get(id) ?? [])
        if (on) next.delete(one)
        else next.add(one)
      return next
    },
    tops,
  }
}
