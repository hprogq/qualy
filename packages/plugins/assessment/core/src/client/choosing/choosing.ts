// Choosing people by the units they stand in: whole units, less the few that
// were let go of, and people one by one.
//
// A unit is taken as the unit and not as its people: there may be thousands of
// them, and only some have ever been read. What is counted is what the server
// said each unit holds.

/** a unit people are chosen from; they come as they are read down a page, each after the one it is under */
export interface UnitHere {
  readonly id: string
  readonly parentId: string | null
}

/** somebody who may be chosen, and the unit they stand at */
export interface Standing {
  readonly unitId: string
}

/** how one person is told from another, and who is taken along with the unit they stand at */
export interface Rule<Person extends Standing> {
  readonly idOf: (person: Person) => string
  readonly goes: (person: Person) => boolean
}

export interface Selection<Person extends Standing> {
  /** the units whose own people are taken: everybody who goes along with them */
  readonly units: ReadonlySet<string>
  /** and of those the ones let go of again */
  readonly except: ReadonlyMap<string, Person>
  /** people taken by themselves */
  readonly people: ReadonlyMap<string, Person>
}

export const nobody = <Person extends Standing>(): Selection<Person> => ({
  units: new Set(),
  except: new Map(),
  people: new Map(),
})

/** how many of a place go along with it, how many of those are taken, and what else a page counts there */
export type Counted = { readonly free: number; readonly taken: number }

export interface Counts<Many extends Counted = Counted> {
  /** of whoever stands at the unit itself */
  readonly own: ReadonlyMap<string, Many>
  /** and of everybody at it and below it */
  readonly within: ReadonlyMap<string, Many>
}

const plus = <Many extends Counted>(a: Many, b: Many): Many =>
  Object.fromEntries(
    Object.entries<number>(a).map(([key, many]) => [key, many + Number(b[key as keyof Many])]),
  ) as Many

/** how many of these people stand at each unit */
const manyAt = <Person extends Standing>(
  people: Iterable<Person>,
  counts: (person: Person) => boolean,
): ReadonlyMap<string, number> => {
  const at = new Map<string, number>()
  for (const person of people)
    if (counts(person)) at.set(person.unitId, (at.get(person.unitId) ?? 0) + 1)
  return at
}

export const isTaken = <Person extends Standing>(
  selection: Selection<Person>,
  person: Person,
  { idOf, goes }: Rule<Person>,
): boolean =>
  selection.people.has(idOf(person)) ||
  (goes(person) && selection.units.has(person.unitId) && !selection.except.has(idOf(person)))

/** `hereOf` says how many go along with a unit, and whatever else is counted of it */
export const countsOf = <
  Unit extends UnitHere,
  Person extends Standing,
  Here extends { readonly free: number },
>(
  units: readonly Unit[],
  hereOf: (unit: Unit) => Here,
  selection: Selection<Person>,
  { goes }: Rule<Person>,
): Counts<Here & Counted> => {
  const letGo = manyAt(selection.except.values(), goes)
  const alone = manyAt(selection.people.values(), goes)
  const own = new Map<string, Here & Counted>()
  for (const unit of units) {
    const here = hereOf(unit)
    own.set(unit.id, {
      ...here,
      taken: selection.units.has(unit.id)
        ? here.free - (letGo.get(unit.id) ?? 0)
        : (alone.get(unit.id) ?? 0),
    })
  }
  const within = new Map(own)
  for (const { id, parentId } of units.toReversed())
    if (parentId !== null && within.has(parentId))
      within.set(parentId, plus(within.get(parentId)!, within.get(id)!))
  return { own, within }
}

/** a unit and everything below it */
export const under = (units: readonly UnitHere[], id: string): ReadonlySet<string> => {
  const found = new Set([id])
  for (const unit of units)
    if (unit.parentId !== null && found.has(unit.parentId)) found.add(unit.id)
  return found
}

/** everybody who stands at these units and goes along with them taken, or nobody of those any more */
export const takeUnits = <Person extends Standing>(
  { own }: Counts,
  selection: Selection<Person>,
  { goes }: Rule<Person>,
  ids: ReadonlySet<string>,
  take: boolean,
): Selection<Person> => {
  const beside = (people: ReadonlyMap<string, Person>) =>
    new Map([...people].filter(([, person]) => !ids.has(person.unitId) || !goes(person)))
  const taken = new Set([...selection.units].filter((one) => !ids.has(one)))
  if (take) for (const one of ids) if ((own.get(one)?.free ?? 0) > 0) taken.add(one)
  return { units: taken, except: beside(selection.except), people: beside(selection.people) }
}

/** one person taken, or let go of */
export const takePerson = <Person extends Standing>(
  selection: Selection<Person>,
  person: Person,
  { idOf, goes }: Rule<Person>,
  take: boolean,
): Selection<Person> => {
  const turned = (people: ReadonlyMap<string, Person>, on: boolean) => {
    const next = new Map(people)
    if (on) next.set(idOf(person), person)
    else next.delete(idOf(person))
    return next
  }
  return goes(person) && selection.units.has(person.unitId)
    ? { ...selection, except: turned(selection.except, !take) }
    : { ...selection, people: turned(selection.people, take) }
}

/** how many they are in all */
export const manyTaken = <Person extends Standing>(
  { own }: Counts,
  selection: Selection<Person>,
  { goes }: Rule<Person>,
): number =>
  [...own.values()].reduce((sum, { taken }) => sum + taken, 0) +
  [...selection.people.values()].filter((person) => !goes(person)).length

/** a unit everybody of which is taken who goes along with it, or some of them, with how many that is */
export interface TakenAt {
  readonly unitId: string
  readonly many: number
  readonly whole: boolean
}

/**
 * Where they are taken from, in as few units as say it: one that is taken
 * whole stands for everything below it.
 */
export const takenAt = <Person extends Standing>(
  units: readonly UnitHere[],
  counts: Counts,
  selection: Selection<Person>,
  { goes }: Rule<Person>,
): readonly TakenAt[] => {
  const others = manyAt(selection.people.values(), (person) => !goes(person))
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

/** units as a server is told of them: by themselves, or with all there is below */
export interface NamedUnit {
  readonly unitId: string
  readonly whole: boolean
}

/** the units that are taken, in as few as say it */
export const namedUnits = <Person extends Standing>(
  units: readonly UnitHere[],
  { own }: Counts,
  selection: Selection<Person>,
): readonly NamedUnit[] => {
  /** taken with all of its people as a unit, and not only one person after another */
  const full = (id: string): boolean => (own.get(id)?.free ?? 0) === 0 || selection.units.has(id)
  const holds = new Map<string, boolean>()
  const any = new Set<string>()
  for (const { id, parentId } of units.toReversed()) {
    const all = (holds.get(id) ?? true) && full(id)
    holds.set(id, all)
    if (selection.units.has(id)) any.add(id)
    if (parentId === null) continue
    holds.set(parentId, (holds.get(parentId) ?? true) && all)
    if (any.has(id)) any.add(parentId)
  }
  const named: NamedUnit[] = []
  const covered = new Set<string>()
  for (const { id, parentId } of units) {
    if (parentId !== null && covered.has(parentId)) covered.add(id)
    else if (holds.get(id) === true && any.has(id)) {
      covered.add(id)
      named.push({ unitId: id, whole: true })
    } else if (selection.units.has(id)) named.push({ unitId: id, whole: false })
  }
  return named
}

/** the units less those at the top that all the others are under and nobody stands at */
export const withoutTops = <Unit extends UnitHere>(
  units: readonly Unit[],
  empty: (unit: Unit) => boolean,
): readonly Unit[] => {
  const here = new Set(units.map(({ id }) => id))
  const tops = units.filter(({ parentId }) => parentId === null || !here.has(parentId))
  const [top] = tops
  return tops.length === 1 && top !== undefined && units.length > 1 && empty(top)
    ? withoutTops(
        units.filter((unit) => unit !== top),
        empty,
      )
    : units
}

/** the ones that have others of these below them; what all of them are under, and is not here, is none */
export const branchesOf = (units: readonly UnitHere[]): ReadonlySet<string> => {
  const here = new Set(units.map(({ id }) => id))
  return new Set(
    units.flatMap(({ parentId }) => (parentId !== null && here.has(parentId) ? [parentId] : [])),
  )
}

/** how deep each of them stands among those that are here */
export const depthsOf = (units: readonly UnitHere[]): ReadonlyMap<string, number> => {
  const depths = new Map<string, number>()
  for (const { id, parentId } of units)
    depths.set(id, (parentId === null ? -1 : (depths.get(parentId) ?? -1)) + 1)
  return depths
}
