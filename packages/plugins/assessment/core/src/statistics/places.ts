import { type Named, type StoodUnit, treeOf } from '../claims-table/units.ts'
import { type Axis, figuresOf, spreadOf } from './figures.ts'
import { type Strip, stripOf, type Tally } from './tally.ts'

// Where the people of a round stand, as far as its statistics are told by it:
// which units somebody may choose among, which kinds of unit there are to
// compare, and how the points of each unit lie.

/** a place people stand at: its own unit first and the topmost last */
export interface Place {
  readonly units: readonly { readonly id: string; readonly typeId: string }[]
}

/** where everybody stands whom a reader may be told figures of */
export interface Located {
  readonly places: readonly Place[]
  /** by person, where their place is among the ones above */
  readonly at: ReadonlyMap<string, number>
  /** what each of the units is called, and how those beside one another are put in order */
  readonly named: readonly Named[]
  readonly types: readonly { readonly id: string; readonly name: string }[]
}

export const locatedOf = (
  peopled: readonly (Place & { readonly people: readonly string[] })[],
  { named, types }: Pick<Located, 'named' | 'types'>,
): Located => ({
  places: peopled.map(({ units }) => ({ units })),
  at: new Map(peopled.flatMap(({ people }, at) => people.map((id) => [id, at] as const))),
  named,
  types,
})

/** the people at these units and below them; everybody where none is named */
export const under = (
  { places, at }: Located,
  unitIds: readonly string[],
): ((person: string) => boolean) => {
  if (unitIds.length === 0) return (person) => at.has(person)
  const chosen = new Set(unitIds)
  const within = places.map(({ units }) => units.some(({ id }) => chosen.has(id)))
  return (person) => within[at.get(person) ?? -1] ?? false
}

/** a unit as it is chosen by, with what kind of one it is */
export interface PlacedUnit extends StoodUnit {
  readonly typeId: string
}

/** the units there is anybody at or below, as they are read down a page */
export const unitsOf = ({ places, at, named }: Located): readonly PlacedUnit[] => {
  const many = places.map(() => 0)
  for (const place of at.values()) many[place]! += 1
  const kinds = new Map(places.flatMap(({ units }) => units.map(({ id, typeId }) => [id, typeId])))
  return treeOf(
    places.map(({ units }, place) => ({
      units: units.map(({ id }) => id).toReversed(),
      many: many[place]!,
    })),
    named,
  ).map((unit) => ({ ...unit, typeId: kinds.get(unit.id)! }))
}

/** a kind of unit, which people can be compared by where there are several of it */
export interface Level {
  readonly typeId: string
  readonly name: string
  readonly units: number
}

/** the nearest unit of a kind a place is in */
const unitAt = ({ units }: Place, typeId: string): string | undefined =>
  units.find((unit) => unit.typeId === typeId)?.id

/**
 * The kinds of unit these people are spread over more than one of, the
 * widest first: a kind stands above another by how far from the top it is.
 */
export const levelsOf = (located: Located, tally: Tally): readonly Level[] => {
  const kinds = new Map<string, { units: Set<string>; depth: number; people: number }>()
  for (const [place, people] of standing(located, tally).entries()) {
    const { units } = located.places[place]!
    const seen = new Set<string>()
    for (const [above, { id, typeId }] of units.entries()) {
      if (people === 0 || seen.has(typeId)) continue
      seen.add(typeId)
      const kind = kinds.get(typeId) ?? { units: new Set<string>(), depth: 0, people: 0 }
      kind.units.add(id)
      kind.depth += people * (units.length - above)
      kind.people += people
      kinds.set(typeId, kind)
    }
  }
  const names = new Map(located.types.map(({ id, name }) => [id, name]))
  return [...kinds]
    .filter(([, { units }]) => units.size > 1)
    .toSorted(([, a], [, b]) => a.depth / a.people - b.depth / b.people)
    .map(([typeId, { units }]) => ({
      typeId,
      name: names.get(typeId) ?? '',
      units: units.size,
    }))
}

/** how many of these people stand at each place */
const standing = ({ places, at }: Located, { who, sheet }: Tally): readonly number[] => {
  const many = places.map(() => 0)
  for (const person of who) {
    const place = at.get(sheet.people[person]!)
    if (place !== undefined) many[place]! += 1
  }
  return many
}

/** the points of the people of one unit */
export interface UnitStatistics {
  readonly unitId: string
  readonly people: number
  readonly strip: Strip
  readonly median: number
  readonly mean: number
  readonly deviation: number | null
  /** how many of them reach the line; null where there is none */
  readonly inside: number | null
}

/** into how many cells the points of a unit are told, along the axis of everybody's */
export const UNIT_CELLS = 56

/**
 * Every unit of a kind, with how far its people's points differ from those of
 * the other units.
 *
 * `between` is the part of all the difference there is that lies between the
 * units: the squares of how far each one's mean is from everybody's, against
 * the squares of how far everybody is. `expected` is what would come of
 * putting the same people into as many units by chance.
 */
export const unitStatistics = (
  located: Located,
  { who, sheet, totals }: Tally,
  typeId: string,
  axis: Axis,
  cut: number | null,
) => {
  const units = located.places.map((place) => unitAt(place, typeId))
  const own = new Map<string, number[]>()
  for (const [index, person] of who.entries()) {
    const unit = units[located.at.get(sheet.people[person]!) ?? -1]
    if (unit === undefined) continue
    const held = own.get(unit)
    if (held === undefined) own.set(unit, [totals[index]!])
    else held.push(totals[index]!)
  }
  const rows = [...own].map(([unitId, points]): UnitStatistics => {
    const spread = spreadOf(points)
    const { median, mean, deviation } = figuresOf(spread)!
    return {
      unitId,
      people: points.length,
      strip: stripOf(spread, axis.from, axis.to, UNIT_CELLS),
      median,
      mean,
      deviation,
      inside: cut === null ? null : points.filter((total) => total >= cut).length,
    }
  })
  const all = [...own.values()].flat()
  const mean = all.reduce((sum, total) => sum + total, 0) / Math.max(1, all.length)
  const apart = all.reduce((sum, total) => sum + (total - mean) ** 2, 0)
  const between = rows.reduce((sum, row) => sum + row.people * (row.mean - mean) ** 2, 0)
  return {
    rows,
    between: apart === 0 ? null : between / apart,
    expected: all.length < 2 ? null : (rows.length - 1) / (all.length - 1),
  }
}
