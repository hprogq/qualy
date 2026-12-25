// The units people stand in, as the round has it (§32.78): where each was
// admitted from is part of the round, and stays as it was whatever the
// organization makes of its units afterwards.

/** how many stand at a place itself: the units from the root down to that one */
export interface Stood {
  readonly units: readonly string[]
  readonly many: number
}

export interface StoodUnit {
  readonly id: string
  readonly name: string
  readonly parentId: string | null
  /** whoever stands at it itself */
  readonly many: number
  /** and everybody at it and below it */
  readonly within: number
}

/** what an organization says of a unit: its name, and its place among those beside it */
export interface Named {
  readonly id: string
  readonly name: string
  readonly sortOrder: number
}

const names = new Intl.Collator('zh-Hans-CN', { numeric: true })

/**
 * Units as they are read down a page: each after the one it is under, and
 * beside its siblings as the organization has them in order - by the order it
 * gives them, and by name, the ninth class before the tenth, where it gives
 * none. One whose own unit is not among them stands at the top.
 */
export const readDown = <Unit extends Named & { readonly parentId: string | null }>(
  units: readonly Unit[],
): readonly Unit[] => {
  const known = new Set(units.map(({ id }) => id))
  const under = new Map<string | null, Unit[]>()
  for (const unit of units) {
    const parent = unit.parentId !== null && known.has(unit.parentId) ? unit.parentId : null
    const beside = under.get(parent)
    if (beside === undefined) under.set(parent, [unit])
    else beside.push(unit)
  }
  const walk = (parent: string | null): readonly Unit[] =>
    (under.get(parent) ?? [])
      .toSorted((a, b) => a.sortOrder - b.sortOrder || names.compare(a.name, b.name))
      .flatMap((unit) => [unit, ...walk(unit.id)])
  return walk(null)
}

/**
 * The units of these places and those above them, as they are read down a
 * page.
 *
 * A unit that was moved while people were being admitted is under two others.
 * It is listed once, under the one most of its people came from; how many are
 * within a unit is counted place by place, and is right for each of them.
 */
export const treeOf = (stood: readonly Stood[], named: readonly Named[]): readonly StoodUnit[] => {
  const known = new Map(named.map((unit) => [unit.id, unit]))
  const units = new Map<string, { many: number; within: number; above: Map<string, number> }>()
  for (const { units: all, many } of stood) {
    // a unit that is no longer there has no name to be listed by
    const path = all.filter((id) => known.has(id))
    for (const [at, id] of path.entries()) {
      const unit = units.get(id) ?? { many: 0, within: 0, above: new Map<string, number>() }
      if (at === path.length - 1) unit.many += many
      unit.within += many
      const above = path[at - 1] ?? ''
      unit.above.set(above, (unit.above.get(above) ?? 0) + many)
      units.set(id, unit)
    }
  }
  return readDown(
    [...units].map(([id, { above }]) => {
      const [parent] = [...above].reduce((most, one) => (one[1] > most[1] ? one : most))
      return { ...known.get(id)!, parentId: parent === '' ? null : parent }
    }),
  ).map(({ id, name, parentId }) => {
    const { many, within } = units.get(id)!
    return { id, name, parentId, many, within }
  })
}

/** the units these words name, with whatever the round has below them */
export const unitsNamed = (units: readonly StoodUnit[], words: string): readonly string[] => {
  const sought = words.trim().toLocaleLowerCase()
  if (sought === '') return []
  const named = new Set<string>()
  // each unit comes after the one it is under
  for (const { id, name, parentId } of units)
    if (name.toLocaleLowerCase().includes(sought) || (parentId !== null && named.has(parentId)))
      named.add(id)
  return [...named]
}
