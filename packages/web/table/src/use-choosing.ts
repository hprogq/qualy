import { useMemo, useState } from 'react'
import { toast } from '@qualy/ui/toast'
import { unitLabels } from './unit-lines.ts'
import { useFind } from './use-find.ts'
import {
  countsOf,
  isTaken,
  manyTaken,
  namedUnits,
  type NamedUnit,
  nobody,
  type Rule,
  type Selection,
  type Standing,
  takePerson,
  takeUnits,
  under,
  type UnitHere,
} from './choosing.ts'
import { numbersIn } from './numbers.ts'
import * as m from '#messages'

/** what is looked at: the units and the people of one, whom some words or numbers find, or the ones taken */
export type ChoosingView = 'unit' | 'found' | 'pasted' | 'taken'

/** as many units as a few words name before the people they find */
const UNITS_FOUND = 12

/**
 * Choosing people wherever a page asks for some: whom somebody looks at, and
 * whom they have taken. Reading them is the page's own, because what there is
 * to know of each is.
 */
export const useChoosing = <
  Unit extends UnitHere & { readonly name: string },
  Person extends Standing,
  Here extends { readonly free: number },
>({
  units,
  named = units,
  hereOf,
  rule,
  people = [],
  begun,
  numbers = [],
  most,
}: {
  units: readonly Unit[]
  /** every unit somebody who is found may stand at, where those are more than the ones to choose from */
  named?: readonly Unit[]
  /** how many go along with a unit, and what else is counted of it; the same function until that changes */
  hereOf: (unit: Unit) => Here
  /** the same rule until it is another one */
  rule: Rule<Person>
  /** the ones taken as it opens */
  people?: readonly Person[]
  /** or the whole of a choice that was made here before, units and all */
  begun?: Selection<Person> | undefined
  /** numbers it is opened on, for whoever has them to be taken */
  numbers?: readonly string[]
  /** as many of a pasted list as are looked up at one time */
  most: number
}) => {
  const [selection, setSelection] = useState<Selection<Person>>(
    () =>
      begun ?? {
        ...nobody<Person>(),
        people: new Map(people.map((one) => [rule.idOf(one), one])),
      },
  )
  const counts = useMemo(
    () => countsOf(units, hereOf, selection, rule),
    [units, hereOf, selection, rule],
  )
  const labels = useMemo(() => unitLabels(named), [named])
  const [at, setAt] = useState<string | null>(null)
  const [words, setWords] = useState('')
  const [pasted, setPasted] = useState<readonly string[]>(numbers.slice(0, most))
  const [showsTaken, setShowsTaken] = useState(false)
  const find = useFind(
    words,
    (next) => {
      setWords(next)
      setPasted([])
      setShowsTaken(false)
    },
    (text) => {
      const listed = numbersIn(text)
      if (listed.length === 0) return false
      if (listed.length > most) toast.message(m.pastedCut({ count: most }))
      setPasted(listed.slice(0, most))
      setWords('')
      setShowsTaken(false)
      return true
    },
  )
  // whoever a pasted list finds is what it was pasted for: taken once, as the
  // answer comes, and let go of again like anybody else
  const [settled, setSettled] = useState<readonly string[] | null>(null)
  const settle = (found: readonly Person[] | undefined) => {
    if (found === undefined || pasted.length === 0 || settled === pasted) return
    setSettled(pasted)
    setSelection(
      found
        .filter((one) => !isTaken(selection, one, rule))
        .reduce((next, one) => takePerson(next, one, rule, true), selection),
    )
  }
  const view: ChoosingView = showsTaken
    ? 'taken'
    : pasted.length > 0
      ? 'pasted'
      : words.trim() !== ''
        ? 'found'
        : 'unit'
  const freeAt = (id: string) => counts.within.get(id)?.free ?? 0
  const sought = words.trim().toLowerCase()
  const turn = (ids: ReadonlySet<string>) => {
    const here = [...ids].flatMap((id) => counts.own.get(id) ?? [])
    const on = here.reduce((sum, { taken }) => sum + taken, 0)
    const free = here.reduce((sum, one) => sum + one.free, 0)
    setSelection(takeUnits(counts, selection, rule, ids, on < free))
  }
  return {
    units,
    counts,
    labels,
    selection,
    many: manyTaken(counts, selection, rule),
    view,
    /** the unit somebody opened; null where they stand before all of them */
    at,
    /** opens the people of a unit, whatever was looked for before */
    toUnit: (id: string) => {
      setAt(id)
      setWords('')
      setPasted([])
      setShowsTaken(false)
    },
    leaveUnit: () => setAt(null),
    find,
    words: words.trim(),
    clearWords: () => setWords(''),
    /** the units the words name, the ones with somebody to take first */
    unitsFound:
      sought === ''
        ? []
        : units
            .filter(({ name }) => name.toLowerCase().includes(sought))
            .map(({ id }) => id)
            .toSorted((a, b) => Number(freeAt(b) > 0) - Number(freeAt(a) > 0))
            .slice(0, UNITS_FOUND),
    pasted,
    dropPasted: () => setPasted([]),
    settle,
    setShowsTaken,
    isTaken: (one: Person) => isTaken(selection, one, rule),
    turnPerson: (one: Person) =>
      setSelection(takePerson(selection, one, rule, !isTaken(selection, one, rule))),
    /** everybody at a unit and below it taken, or let go of where all of them were */
    turnUnit: (id: string) => turn(under(units, id)),
    /** the same of whoever stands at the unit itself */
    turnOwn: (id: string) => turn(new Set([id])),
    turnEverybody: () => turn(new Set(units.map(({ id }) => id))),
    /** the units taken as units, with how many of each are and how many there are */
    unitsTaken: namedUnits(units, counts, selection).map((named) => ({
      ...named,
      ...(named.whole ? counts.within : counts.own).get(named.unitId)!,
    })),
    /** lets go of one of them, however many of its people were let go of before */
    dropUnit: ({ unitId, whole }: NamedUnit) =>
      setSelection(
        takeUnits(counts, selection, rule, whole ? under(units, unitId) : new Set([unitId]), false),
      ),
    clear: () => setSelection(nobody()),
  }
}

export type Choosing<
  Unit extends UnitHere & { readonly name: string },
  Person extends Standing,
  Here extends { readonly free: number },
> = ReturnType<typeof useChoosing<Unit, Person, Here>>
