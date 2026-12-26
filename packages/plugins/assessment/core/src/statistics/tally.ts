import { Effect } from 'effect'
import { figuresOf, type Quota, placesOf, type Spread, spreadOf } from './figures.ts'
import type { Sheet, SheetGroup } from './sheet.ts'

// The sums of a sheet over some of its people: what each group came to for
// each of them, how far a part of the round makes them differ, and who would
// have a place if that part had not been there.

export interface Tally {
  readonly sheet: Sheet
  /** the people it is about, by where they stand in the sheet */
  readonly who: Int32Array
  /** what each group holds before its limits, and what it came to, by person */
  readonly raw: readonly Float64Array[]
  readonly came: readonly Float64Array[]
  readonly totals: Float64Array
  /** what each question gave them, by where they stand in here */
  readonly given: Sheet['given']
}

const held = ({ cap, floor }: SheetGroup, amount: number): number => {
  const capped = cap !== null && amount > cap ? cap : amount
  return floor !== null && capped < floor ? floor : capped
}

/** everybody `about` says yes to, or all of the sheet */
export const tallyOf = (sheet: Sheet, about?: (id: string) => boolean): Tally => {
  const { groups, items, people } = sheet
  const at = new Int32Array(people.length).fill(-1)
  const chosen: number[] = []
  for (const [person, id] of people.entries())
    if (about === undefined || about(id)) {
      at[person] = chosen.length
      chosen.push(person)
    }
  const raw = groups.map(() => new Float64Array(chosen.length))
  const given = sheet.given.map((all) => {
    const here = { people: [] as number[], amounts: [] as number[] }
    for (const [index, person] of all.people.entries()) {
      if (at[person] === -1) continue
      here.people.push(at[person]!)
      here.amounts.push(all.amounts[index]!)
    }
    return { people: Int32Array.from(here.people), amounts: Float64Array.from(here.amounts) }
  })
  for (const [item, { people: whom, amounts }] of given.entries()) {
    const sums = raw[items[item]!.group]!
    for (let index = 0; index < whom.length; index += 1) sums[whom[index]!]! += amounts[index]!
  }
  const totals = new Float64Array(chosen.length)
  const came: Float64Array[] = Array.from({ length: groups.length })
  // a group is complete once those below it are, and they all stand after it
  for (let group = groups.length - 1; group >= 0; group -= 1) {
    const { within } = groups[group]!
    const above = within === null ? totals : raw[within]!
    came[group] = raw[group]!.map((amount) => held(groups[group]!, amount))
    for (let person = 0; person < chosen.length; person += 1)
      above[person]! += came[group]![person]!
  }
  return { sheet, who: Int32Array.from(chosen), raw, came, totals, given }
}

export const spreadOfTally = ({ totals }: Tally): Spread => spreadOf(totals)

/** what a change inside a group comes to in somebody's total, by the limits above it */
const upward = (tally: Tally, from: number | null, person: number, by: number): number => {
  const { groups } = tally.sheet
  let change = by
  for (let group = from; group !== null && change !== 0; group = groups[group]!.within)
    change = held(groups[group]!, tally.raw[group]![person]! + change) - tally.came[group]![person]!
  return change
}

/** everybody's total as it would be without a question */
const withoutItem = (tally: Tally, item: number): Float64Array => {
  const totals = tally.totals.slice()
  const { people, amounts } = tally.given[item]!
  const { group } = tally.sheet.items[item]!
  for (let index = 0; index < people.length; index += 1)
    totals[people[index]!]! += upward(tally, group, people[index]!, -amounts[index]!)
  return totals
}

/** and without a group, with all there is in it */
const withoutGroup = (tally: Tally, group: number): Float64Array => {
  const totals = tally.totals.slice()
  const { within } = tally.sheet.groups[group]!
  const came = tally.came[group]!
  for (let person = 0; person < totals.length; person += 1)
    if (came[person] !== 0) totals[person]! += upward(tally, within, person, -came[person]!)
  return totals
}

/**
 * Who has a place: all of one for whoever is above the line, and for those who
 * stand on it with the same total an even part of the places that are left.
 * Whom of them to put first is nothing the scores say, and an answer that
 * followed the order they happen to be in would change with it.
 */
interface Taken {
  readonly line: number
  readonly even: number
}

const takenBy = (totals: Float64Array, places: number): Taken => {
  let lowest = Infinity
  let highest = -Infinity
  for (const total of totals) {
    if (total < lowest) lowest = total
    if (total > highest) highest = total
  }
  const span = highest - lowest + 1
  const partOf = (line: number, over: number, even: number): Taken => ({
    line,
    even: (places - over) / even,
  })
  // counted where the totals are close together, and put in order where not
  if (span > 4 * totals.length + 10_000) {
    const sorted = totals.toSorted()
    const line = sorted[sorted.length - places]!
    let over = 0
    let even = 0
    for (const total of totals) {
      if (total > line) over += 1
      else if (total === line) even += 1
    }
    return partOf(line, over, even)
  }
  const having = new Int32Array(span)
  for (const total of totals) having[total - lowest]! += 1
  let over = 0
  let at = span - 1
  while (over + having[at]! < places) {
    over += having[at]!
    at -= 1
  }
  return partOf(lowest + at, over, having[at]!)
}

const placeOf = ({ line, even }: Taken, total: number) =>
  total > line ? 1 : total === line ? even : 0

/** which part of so many places would go to others if the totals were these */
const movedTo = (
  now: { readonly totals: Float64Array; readonly taken: Taken },
  then: Float64Array,
  places: number,
): number => {
  const taken = takenBy(then, places)
  let kept = 0
  for (let person = 0; person < then.length; person += 1)
    kept += Math.min(placeOf(now.taken, now.totals[person]!), placeOf(taken, then[person]!))
  return Math.max(0, 1 - kept / places)
}

/** how some people's totals lie apart, for what a part of them has to do with it */
const apartOf = (totals: Float64Array) => {
  let sum = 0
  for (const total of totals) sum += total
  const mean = totals.length === 0 ? 0 : sum / totals.length
  const by = totals.map((total) => total - mean)
  let all = 0
  for (const one of by) all += one * one
  return { by, all }
}

/** into how many cells the points of a group, or of a unit, are told */
export const CELLS = 40

/** how some amounts lie along a line, as a row of cells tells it */
export interface Strip {
  /** how many fall into each cell */
  readonly cells: readonly number[]
  /** the cells the quartiles and the middle one fall into */
  readonly lower: number
  readonly middle: number
  readonly upper: number
}

export const stripOf = (spread: Spread, from: number, to: number, cells = CELLS): Strip => {
  const width = (to - from) / cells || 1
  const cellOf = (amount: number) =>
    Math.max(0, Math.min(cells - 1, Math.floor((amount - from) / width + 1e-9)))
  const found = Array.from({ length: cells }, () => 0)
  for (const [at, total] of spread.totals.entries()) found[cellOf(total)]! += spread.people[at]!
  const { lower = 0, median = 0, upper = 0 } = figuresOf(spread) ?? {}
  return { cells: found, lower: cellOf(lower), middle: cellOf(median), upper: cellOf(upper) }
}

/** what is told of a group, as amounts and parts of one */
export interface GroupStatistics {
  readonly group: number
  readonly strip: Strip
  readonly mean: number
  readonly deviation: number | null
  /** how many came to all it can give; null for one without a limit, or that gives nothing */
  readonly full: number | null
  /** its part of how far the totals lie apart; null where they do not */
  readonly part: number | null
  /** which part of the places would go to others without it; null where there are none */
  readonly moved: number | null
}

/** what is told of a question */
export interface ItemStatistics {
  readonly item: number
  /** how many it gave anything, and what in the mean; null where nobody */
  readonly people: number
  readonly mean: number | null
  readonly part: number | null
  readonly moved: number | null
}

/** whoever else the process answers has a turn between two parts of a large round */
const pause = Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve)))

export const groupStatistics = Effect.fnUntraced(function* (tally: Tally, quota: Quota) {
  const { sheet, totals, came } = tally
  const places = placesOf(quota, totals.length)
  const now = places === 0 ? null : { totals, taken: takenBy(totals, places) }
  const apart = apartOf(totals)
  const found: GroupStatistics[] = []
  for (const [group, { cap, depth }] of sheet.groups.entries()) {
    if (depth === null) continue
    yield* pause
    const amounts = came[group]!
    const spread = spreadOf(amounts)
    const figures = figuresOf(spread)
    let along = 0
    let full = 0
    for (let person = 0; person < amounts.length; person += 1) {
      along += amounts[person]! * apart.by[person]!
      if (cap !== null && amounts[person]! >= cap) full += 1
    }
    found.push({
      group,
      strip: stripOf(
        spread,
        Math.min(0, figures?.lowest ?? 0),
        cap ?? Math.max(1, figures?.highest ?? 1),
      ),
      mean: figures?.mean ?? 0,
      deviation: figures?.deviation ?? null,
      full: cap === null || cap === 0 || amounts.length === 0 ? null : full / amounts.length,
      part: apart.all === 0 ? null : along / apart.all,
      moved: now === null ? null : movedTo(now, withoutGroup(tally, group), places),
    })
  }
  return { places, groups: found }
})

export const itemStatistics = Effect.fnUntraced(function* (tally: Tally, quota: Quota) {
  const { sheet, totals, given } = tally
  const places = placesOf(quota, totals.length)
  const now = places === 0 ? null : { totals, taken: takenBy(totals, places) }
  const apart = apartOf(totals)
  const found: ItemStatistics[] = []
  for (const item of sheet.items.keys()) {
    yield* pause
    const { people, amounts } = given[item]!
    let sum = 0
    let along = 0
    for (let index = 0; index < people.length; index += 1) {
      sum += amounts[index]!
      along += amounts[index]! * apart.by[people[index]!]!
    }
    found.push({
      item,
      people: people.length,
      mean: people.length === 0 ? null : sum / people.length,
      part: apart.all === 0 ? null : along / apart.all,
      moved:
        now === null
          ? null
          : people.length === 0
            ? 0
            : movedTo(now, withoutItem(tally, item), places),
    })
  }
  return { places, items: found }
})
