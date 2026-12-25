import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'

// Whom somebody is about to add to a roster: whole units, less the few that
// were let go of, and people one by one.
//
// A unit is taken as the unit and not as its people: there may be thousands of
// them, and only some have ever been read. What is counted is what the server
// said each unit still has.

export type SourcesDto = ApiResult<typeof assessmentApi, 'assessment', 'getRosterSources'>
export type SourceUnit = SourcesDto['units'][number]
export type Candidate = ApiResult<
  typeof assessmentApi,
  'assessment',
  'findCandidates'
>['free']['people'][number]

export interface Selection {
  /** the units whose own people are taken: of the kinds asked for, whoever the roster never had */
  readonly units: ReadonlySet<string>
  /** and of those the ones let go of again */
  readonly except: ReadonlyMap<string, Candidate>
  /** people taken by themselves */
  readonly people: ReadonlyMap<string, Candidate>
}

export const NOBODY: Selection = { units: new Set(), except: new Map(), people: new Map() }

/** how many there are at a place, by how they stand to the roster, and how many of the new ones are taken */
export interface Counted {
  readonly free: number
  readonly gone: number
  readonly inside: number
  readonly taken: number
}

export interface Counts {
  /** of whoever stands at the unit itself */
  readonly own: ReadonlyMap<string, Counted>
  /** and of everybody at it and below it */
  readonly within: ReadonlyMap<string, Counted>
}

const NONE: Counted = { free: 0, gone: 0, inside: 0, taken: 0 }
const plus = (a: Counted, b: Counted): Counted => ({
  free: a.free + b.free,
  gone: a.gone + b.gone,
  inside: a.inside + b.inside,
  taken: a.taken + b.taken,
})

/** whether a unit that is taken takes them: somebody new to the roster, of a kind asked for */
const goesWithUnit = (person: Candidate, types: ReadonlySet<string>) =>
  person.stands === 'free' && types.has(person.userTypeId)

export const isTaken = (
  selection: Selection,
  person: Candidate,
  types: ReadonlySet<string>,
): boolean =>
  selection.people.has(person.userId) ||
  (goesWithUnit(person, types) &&
    selection.units.has(person.unitId) &&
    !selection.except.has(person.userId))

/** the units come as they are read down a page: each after the one it is under */
export const countsOf = (
  units: readonly SourceUnit[],
  types: ReadonlySet<string>,
  selection: Selection,
): Counts => {
  const letGo = new Map<string, number>()
  for (const person of selection.except.values())
    if (goesWithUnit(person, types)) letGo.set(person.unitId, (letGo.get(person.unitId) ?? 0) + 1)
  const alone = new Map<string, number>()
  for (const person of selection.people.values())
    if (goesWithUnit(person, types)) alone.set(person.unitId, (alone.get(person.unitId) ?? 0) + 1)
  const own = new Map<string, Counted>()
  for (const { id, people } of units) {
    const here = people
      .filter(({ userTypeId }) => types.has(userTypeId))
      .reduce(
        (sum, one) => plus(sum, { free: one.free, gone: one.gone, inside: one.inside, taken: 0 }),
        NONE,
      )
    own.set(id, {
      ...here,
      taken: selection.units.has(id) ? here.free - (letGo.get(id) ?? 0) : (alone.get(id) ?? 0),
    })
  }
  const within = new Map(own)
  for (const { id, parentId } of units.toReversed())
    if (parentId !== null && within.has(parentId))
      within.set(parentId, plus(within.get(parentId)!, within.get(id)!))
  return { own, within }
}

/** a unit and everything below it */
export const under = (units: readonly SourceUnit[], id: string): ReadonlySet<string> => {
  const found = new Set([id])
  for (const unit of units)
    if (unit.parentId !== null && found.has(unit.parentId)) found.add(unit.id)
  return found
}

/** everybody new under a unit taken, or nobody of them any more */
export const takeUnit = (
  units: readonly SourceUnit[],
  { own }: Counts,
  types: ReadonlySet<string>,
  selection: Selection,
  id: string,
  take: boolean,
): Selection => {
  const below = under(units, id)
  const beside = (people: ReadonlyMap<string, Candidate>) =>
    new Map(
      [...people].filter(([, person]) => !below.has(person.unitId) || !goesWithUnit(person, types)),
    )
  const taken = new Set([...selection.units].filter((one) => !below.has(one)))
  if (take) for (const one of below) if ((own.get(one)?.free ?? 0) > 0) taken.add(one)
  return { units: taken, except: beside(selection.except), people: beside(selection.people) }
}

/** one person taken, or let go of */
export const takePerson = (
  selection: Selection,
  person: Candidate,
  types: ReadonlySet<string>,
  take: boolean,
): Selection => {
  const withUnit = goesWithUnit(person, types) && selection.units.has(person.unitId)
  const turned = (people: ReadonlyMap<string, Candidate>, on: boolean) => {
    const next = new Map(people)
    if (on) next.set(person.userId, person)
    else next.delete(person.userId)
    return next
  }
  return withUnit
    ? { ...selection, except: turned(selection.except, !take) }
    : { ...selection, people: turned(selection.people, take) }
}

/** how many they are in all */
export const manyTaken = (
  counts: Counts,
  selection: Selection,
  types: ReadonlySet<string>,
): number =>
  [...counts.own.values()].reduce((sum, { taken }) => sum + taken, 0) +
  [...selection.people.values()].filter((person) => !goesWithUnit(person, types)).length

/** a unit all of whose new people are taken, or some of them, with how many that is */
export interface TakenAt {
  readonly unitId: string
  readonly many: number
  readonly whole: boolean
}

/**
 * Where they are taken from, in as few units as say it: one that is taken
 * whole stands for everything below it.
 */
export const takenAt = (
  units: readonly SourceUnit[],
  counts: Counts,
  selection: Selection,
  types: ReadonlySet<string>,
): readonly TakenAt[] => {
  const others = new Map<string, number>()
  for (const person of selection.people.values())
    if (!goesWithUnit(person, types))
      others.set(person.unitId, (others.get(person.unitId) ?? 0) + 1)
  const said: TakenAt[] = []
  const covered = new Set<string>()
  for (const { id, parentId } of units) {
    const { free, taken } = counts.within.get(id)!
    const beside = others.get(id) ?? 0
    if (parentId !== null && covered.has(parentId)) {
      covered.add(id)
      if (beside > 0) said.push({ unitId: id, many: beside, whole: false })
      continue
    }
    if (taken > 0 && taken === free) {
      covered.add(id)
      said.push({ unitId: id, many: taken + beside, whole: true })
      continue
    }
    const own = counts.own.get(id)!.taken + beside
    if (own > 0) said.push({ unitId: id, many: own, whole: false })
  }
  return said
}

/** what the server is asked to add */
export const additionOf = (
  units: readonly SourceUnit[],
  counts: Counts,
  selection: Selection,
  types: ReadonlySet<string>,
) => {
  /** taken with all of its people as a unit, and not only one person after another */
  const full = (id: string): boolean =>
    (counts.own.get(id)?.free ?? 0) === 0 || selection.units.has(id)
  const holds = new Map<string, boolean>()
  for (const { id, parentId } of units.toReversed()) {
    const all = (holds.get(id) ?? true) && full(id)
    holds.set(id, all)
    if (parentId !== null) holds.set(parentId, (holds.get(parentId) ?? true) && all)
  }
  const named: { unitId: string; whole: boolean }[] = []
  const covered = new Set<string>()
  const any = new Set<string>()
  for (const { id, parentId } of units.toReversed())
    if (selection.units.has(id) || any.has(id)) {
      any.add(id)
      if (parentId !== null) any.add(parentId)
    }
  for (const { id, parentId } of units) {
    if (parentId !== null && covered.has(parentId)) covered.add(id)
    else if (holds.get(id) === true && any.has(id)) {
      covered.add(id)
      named.push({ unitId: id, whole: true })
    } else if (selection.units.has(id)) named.push({ unitId: id, whole: false })
  }
  return {
    ...(named.length === 0
      ? {}
      : { units: named, userTypeIds: [...types], except: [...selection.except.keys()] }),
    userIds: [...selection.people.keys()],
  }
}

/** how many of them could hand in nothing from where they stand, or not everything */
export const shutOut = (
  units: readonly SourceUnit[],
  counts: Counts,
  selection: Selection,
  types: ReadonlySet<string>,
): { readonly all: number; readonly some: number } => {
  const alone = [...selection.people.values()].filter((person) => !goesWithUnit(person, types))
  const many = (shut: SourceUnit['shut']) =>
    units
      .filter((unit) => unit.shut === shut)
      .reduce(
        (sum, { id }) =>
          sum + counts.own.get(id)!.taken + alone.filter((person) => person.unitId === id).length,
        0,
      )
  return { all: many('all'), some: many('some') }
}

/**
 * The unit the roster was drawn from, as far as it can be told: the lowest one
 * everybody on it is under. The first there is where nobody is on it yet.
 */
export const homeOf = (units: readonly SourceUnit[], { within }: Counts): string | null => {
  const top = units[0]
  if (top === undefined) return null
  const all = Math.max(...units.map(({ id }) => within.get(id)!.inside))
  if (all === 0) return top.id
  return units.findLast(({ id }) => within.get(id)!.inside === all)?.id ?? top.id
}

/** the kinds of person asked for until somebody says: those on the roster, or the commonest there is */
export const usualTypes = (
  { units, types }: SourcesDto,
  onRoster: readonly { readonly id: string }[],
): readonly string[] => {
  const offered = types.filter(({ system }) => !system).map(({ id }) => id)
  const there = onRoster.map(({ id }) => id).filter((id) => offered.includes(id))
  if (there.length > 0) return there
  const many = new Map<string, number>()
  for (const { people } of units)
    for (const { userTypeId, free } of people)
      many.set(userTypeId, (many.get(userTypeId) ?? 0) + free)
  const [first] = offered.toSorted((a, b) => (many.get(b) ?? 0) - (many.get(a) ?? 0))
  return first === undefined ? [] : [first]
}
