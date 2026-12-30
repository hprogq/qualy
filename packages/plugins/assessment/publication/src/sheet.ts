import { type ListOrder, WHOLE } from './audience.ts'

// Everybody of a publication side by side: where each stands among the
// others, how the results of a unit lie, who shares a place with whom.
//
// Built from the copy, which never changes, and asked by everybody at once
// the moment a publication opens; so what is worked out here for one of them
// is kept for the next.

export interface Person {
  /** the row of the copy, which tells nobody who somebody else is */
  readonly id: string
  readonly participantId: string
  readonly userId: string
  readonly name: string
  readonly number: string | null
  /** the units they stand in, their own first, by their places among the sheet's */
  readonly units: readonly number[]
  readonly total: number
  /** what each of the main groups came to, in their order */
  readonly parts: readonly number[]
  /** what every group came to, those inside others too, by its id */
  readonly groups: Readonly<Record<string, number>>
}

export interface Unit {
  readonly id: string
  readonly typeId: string
  readonly name: string
  readonly parent: number | null
  /** everybody in it or under it, by their places on the sheet */
  readonly people: readonly number[]
}

/** a kind of unit people can be put in order within */
export interface Level {
  /** the kind of unit, or WHOLE for everybody together */
  readonly id: string
  readonly units: readonly number[]
  readonly least: number
  readonly most: number
  /** kinds above it that hold the very same people: a place among them says nothing more */
  readonly same: readonly string[]
}

/** as many pieces as the results of a unit are drawn in, from the lowest to the highest */
export const BINS = 56

/** how the amounts of one column lie among some people */
export interface Lie {
  readonly lowest: number
  readonly highest: number
  readonly mean: number
  readonly deviation: number
  readonly lower: number
  readonly median: number
  readonly upper: number
  /** how many came to each piece of the range it is drawn over */
  readonly bins: readonly number[]
}

/** a row of the copy as far as the sheet needs it */
export interface SheetInput {
  readonly id: string
  readonly participantId: string
  readonly userId: string
  readonly name: string
  readonly number: string | null
  readonly units: readonly { readonly id: string; readonly typeId: string; readonly name: string }[]
  readonly total: number
  readonly parts: readonly number[]
  readonly groups: Readonly<Record<string, number>>
}

export interface Sheet {
  readonly people: readonly Person[]
  readonly units: readonly Unit[]
  /** the kinds of unit people stand in, the narrowest first; the last holds everybody */
  readonly levels: readonly Level[]
  readonly personOf: (userId: string) => number | undefined
  readonly participantOf: (participantId: string) => number | undefined
  readonly unitOf: (unitId: string) => number | undefined
  /** the levels these kinds of unit are, each once: one may hold the same people as another that is told */
  readonly levelsOf: (kinds: readonly string[]) => ReadonlySet<string>
  /** the unit of this level somebody stands in; null for everybody, undefined for none */
  readonly standsIn: (person: number, level: string) => number | null | undefined
  /** everybody in a unit; null for all there are */
  readonly among: (unit: number | null) => readonly number[]
  /** everybody's place within their unit of a level, nought for whoever has none */
  readonly places: (level: string, ties: readonly string[]) => Int32Array
  readonly inOrder: (order: ListOrder, ties: readonly string[]) => readonly number[]
  /** those who share a place among everybody, by the place they share */
  readonly shared: (ties: readonly string[]) => readonly (readonly number[])[]
  /** how the total and every part lie in a unit, drawn over its own range or everybody's */
  readonly lies: (unit: number | null, over: 'itself' | 'everybody') => readonly Lie[]
  /** somebody else of their own unit goes by the same name */
  readonly namesake: (person: number) => boolean
}

const words = new Intl.Collator('zh-CN', { numeric: true })

/** the piece of a range an amount falls in, the highest in the last */
export const binOf = (amount: number, from: number, to: number): number =>
  to <= from ? 0 : Math.min(BINS - 1, Math.floor(((amount - from) / (to - from)) * BINS))

/** the amount a share of them do not come to, between the two nearest */
const quantile = (sorted: readonly number[], share: number): number => {
  const at = (sorted.length - 1) * share
  const low = Math.floor(at)
  const below = sorted[low]!
  return below + (sorted[Math.min(sorted.length - 1, low + 1)]! - below) * (at - low)
}

const lieOf = (amounts: readonly number[], from: number, to: number): Lie => {
  const sorted = Float64Array.from(amounts).sort()
  const mean = amounts.reduce((sum, one) => sum + one, 0) / amounts.length
  const bins = Array.from({ length: BINS }, () => 0)
  for (const one of amounts) bins[binOf(one, from, to)]! += 1
  const all = sorted as unknown as readonly number[]
  return {
    lowest: sorted[0]!,
    highest: sorted.at(-1)!,
    mean,
    deviation: Math.sqrt(amounts.reduce((sum, one) => sum + (one - mean) ** 2, 0) / amounts.length),
    lower: quantile(all, 0.25),
    median: quantile(all, 0.5),
    upper: quantile(all, 0.75),
    bins,
  }
}

/** answers what was asked before without working it out again */
const kept = <Value>() => {
  const held = new Map<string, Value>()
  return (key: string, work: () => Value): Value => {
    const known = held.get(key)
    if (known !== undefined) return known
    const value = work()
    held.set(key, value)
    return value
  }
}

const levelsOf = (people: readonly Person[], units: readonly Unit[]): readonly Level[] => {
  const kinds = new Map<string, number[]>()
  units.forEach(({ typeId }, at) => {
    const same = kinds.get(typeId)
    if (same === undefined) kinds.set(typeId, [at])
    else same.push(at)
  })
  // two kinds are the same level where they divide people alike: numbering
  // each one's units as they are met gives both the same numbers
  const divides = new Map<string, string>()
  const near = new Map<string, number>()
  for (const [kind, own] of kinds) {
    const met = new Map<number, number>()
    let [one, other, steps, held] = [17, 23, 0, 0]
    for (const { units: chain } of people) {
      const at = chain.findIndex((unit) => units[unit]!.typeId === kind)
      const unit = at < 0 ? -1 : chain[at]!
      if (at >= 0) {
        steps += at
        held += 1
      }
      const number = met.get(unit) ?? met.size
      met.set(unit, number)
      one = Math.imul(one ^ (number + 1), 16777619)
      other = Math.imul(other + number + 7, 2654435761)
    }
    divides.set(kind, `${String(own.length)} ${String(one)} ${String(other)}`)
    near.set(kind, steps / held)
  }
  const sizes = (own: readonly number[]) => own.map((at) => units[at]!.people.length)
  const ordered = [...kinds]
    .map(([kind, own]) => ({ kind, own, sizes: sizes(own) }))
    .map((one) => ({
      ...one,
      mean: one.sizes.reduce((sum, many) => sum + many, 0) / one.own.length,
    }))
    .sort((a, b) => a.mean - b.mean || near.get(a.kind)! - near.get(b.kind)!)
  const levels: (Level & { readonly divides: string; readonly same: string[] })[] = []
  for (const { kind, own, sizes: many } of ordered) {
    const twin = levels.find((level) => level.divides === divides.get(kind))
    if (twin !== undefined) {
      twin.same.push(kind)
      continue
    }
    levels.push({
      id: kind,
      units: own,
      least: Math.min(...many),
      most: Math.max(...many),
      same: [],
      divides: divides.get(kind)!,
    })
  }
  const whole = levels.some(({ units: own, least }) => own.length === 1 && least === people.length)
  return [
    ...levels.map(({ divides: _divides, ...level }) => level),
    ...(whole
      ? []
      : [{ id: WHOLE, units: [], least: people.length, most: people.length, same: [] }]),
  ]
}

export const sheetOf = (input: readonly SheetInput[]): Sheet => {
  const units: {
    id: string
    typeId: string
    name: string
    parent: number | null
    people: number[]
  }[] = []
  const unitIds = new Map<string, number>()
  const ordered = [...input].sort(
    (a, b) =>
      words.compare(a.units[0]?.name ?? '', b.units[0]?.name ?? '') ||
      words.compare(a.name, b.name) ||
      (a.id < b.id ? -1 : 1),
  )
  const people = ordered.map(({ units: chain, ...person }, at): Person => {
    const places = chain.map((unit) => {
      const known = unitIds.get(unit.id)
      if (known !== undefined) return known
      units.push({ ...unit, parent: null, people: [] })
      unitIds.set(unit.id, units.length - 1)
      return units.length - 1
    })
    places.forEach((unit, step) => {
      units[unit]!.people.push(at)
      units[unit]!.parent ??= places[step + 1] ?? null
    })
    return { ...person, units: places }
  })
  const users = new Map(people.map(({ userId }, at) => [userId, at]))
  const participants = new Map(people.map(({ participantId }, at) => [participantId, at]))
  const everybody = people.map((_, at) => at)
  const levels = levelsOf(people, units)

  const names = new Map<string, number>()
  const called = ({ units: chain, name }: Person) => `${String(chain[0] ?? '')} ${name}`
  for (const person of people) names.set(called(person), (names.get(called(person)) ?? 0) + 1)

  const standsIn: Sheet['standsIn'] = (person, level) =>
    level === WHOLE ? null : people[person]!.units.find((unit) => units[unit]!.typeId === level)

  /** more first, and where that is equal more of the groups named to break it, in turn */
  const above = (ties: readonly string[]) => (a: number, b: number) => {
    const [one, other] = [people[a]!, people[b]!]
    if (one.total !== other.total) return other.total - one.total
    for (const group of ties) {
      const by = (other.groups[group] ?? 0) - (one.groups[group] ?? 0)
      if (by !== 0) return by
    }
    return 0
  }

  const orders = kept<readonly number[]>()
  const inOrder: Sheet['inOrder'] = (order, ties) =>
    orders(order === 'rank' ? `rank ${ties.join()}` : order, () =>
      order === 'rank'
        ? everybody.toSorted(above(ties))
        : order === 'name'
          ? everybody.toSorted((a, b) => words.compare(people[a]!.name, people[b]!.name))
          : everybody.toSorted((a, b) => {
              const [one, other] = [people[a]!.number, people[b]!.number]
              return one === null || other === null
                ? (one === null ? 1 : 0) - (other === null ? 1 : 0)
                : words.compare(one, other)
            }),
    )

  const told = kept<Int32Array>()
  const lying = kept<readonly Lie[]>()
  const columns = 1 + Math.max(0, ...people.map(({ parts }) => parts.length))
  const amountsOf = (among: readonly number[], column: number) =>
    among.map((at) => (column === 0 ? people[at]!.total : (people[at]!.parts[column - 1] ?? 0)))
  const among: Sheet['among'] = (unit) => (unit === null ? everybody : units[unit]!.people)

  return {
    people,
    units,
    levels,
    levelsOf: (kinds) =>
      new Set(
        kinds.flatMap((kind) => {
          const level =
            kind === WHOLE
              ? levels.at(-1)
              : levels.find(({ id, same }) => id === kind || same.includes(kind))
          return level === undefined ? [] : [level.id]
        }),
      ),
    personOf: (userId) => users.get(userId),
    participantOf: (participantId) => participants.get(participantId),
    unitOf: (unitId) => unitIds.get(unitId),
    standsIn,
    among,
    inOrder,
    namesake: (person) => names.get(called(people[person]!))! > 1,
    places: (level, ties) =>
      told(`${level} ${ties.join()}`, () => {
        const places = new Int32Array(people.length)
        const compare = above(ties)
        const last = new Map<number | null, { many: number; place: number; person: number }>()
        for (const person of inOrder('rank', ties)) {
          const unit = standsIn(person, level)
          if (unit === undefined) continue
          const before = last.get(unit)
          const many = (before?.many ?? 0) + 1
          const place =
            before !== undefined && compare(before.person, person) === 0 ? before.place : many
          places[person] = place
          last.set(unit, { many, place, person })
        }
        return places
      }),
    shared: (ties) => {
      const compare = above(ties)
      const groups: number[][] = []
      for (const person of inOrder('rank', ties)) {
        const last = groups.at(-1)
        if (last !== undefined && compare(last[0]!, person) === 0) last.push(person)
        else groups.push([person])
      }
      return groups.filter(({ length }) => length > 1)
    },
    lies: (unit, over) =>
      lying(`${String(unit)} ${over}`, () =>
        Array.from({ length: columns }, (_, column) => {
          const amounts = amountsOf(among(unit), column)
          let [from, to] = [Infinity, -Infinity]
          for (const one of over === 'itself' ? amounts : amountsOf(everybody, column)) {
            from = Math.min(from, one)
            to = Math.max(to, one)
          }
          return lieOf(amounts, from, to)
        }),
      ),
  }
}
