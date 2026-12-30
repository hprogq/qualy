import { describe, expect, it } from 'vitest'
import { amountOf, centsOf } from '../src/amounts.ts'
import { WHOLE } from '../src/audience.ts'
import { BINS, binOf, type SheetInput, sheetOf } from '../src/sheet.ts'

// Everybody side by side, on people made up for it: a year of two majors,
// one of them with two classes.

const YEAR = { id: 'y', typeId: 'year', name: '2023' }
const COLLEGE = { id: 'c', typeId: 'college', name: 'College' }
const MAJORS = {
  a: { id: 'ma', typeId: 'major', name: 'Major A' },
  b: { id: 'mb', typeId: 'major', name: 'Major B' },
}
const CLASSES = {
  a1: { id: 'a1', typeId: 'class', name: 'Class 1' },
  a2: { id: 'a2', typeId: 'class', name: 'Class 2' },
  b1: { id: 'b1', typeId: 'class', name: 'Class 10' },
}

const person = (
  name: string,
  where: keyof typeof CLASSES,
  total: number,
  parts: readonly number[] = [total, 0],
  number: string | null = null,
  cadres = 0,
): SheetInput => ({
  id: `row-${name}`,
  participantId: `p-${name}`,
  userId: `u-${name}`,
  name,
  number,
  units: [CLASSES[where], MAJORS[where === 'b1' ? 'b' : 'a'], YEAR, COLLEGE],
  total,
  parts,
  groups: { conduct: parts[0]!, sports: parts[1]!, cadres },
})

const people = [
  person('Ada', 'a1', 9000, [5000, 4000], '3', 1000),
  person('Bo', 'a1', 8000, [4000, 4000], '20'),
  person('Cy', 'a2', 9000, [6000, 3000], '1'),
  person('Di', 'a2', 7000, [3000, 4000]),
  person('Ed', 'b1', 9000, [5000, 4000], '2', 3000),
  person('Flo', 'b1', 1000, [1000, 0], '4'),
]
const named = (sheet: ReturnType<typeof sheetOf>, all: readonly number[]) =>
  all.map((at) => sheet.people[at]!.name)

describe('amounts', () => {
  it('are read and written in whole hundredths', () => {
    expect(['12.05', '-0.30', '0.00'].map(centsOf)).toEqual([1205, -30, 0])
    expect([1205, -30, 0, 7733.5, -0.4].map(amountOf)).toEqual([
      '12.05',
      '-0.30',
      '0.00',
      '77.34',
      '0.00',
    ])
    expect(() => centsOf('12.5')).toThrow()
  })
})

describe('the levels people are put in order within', () => {
  it('are the kinds of unit, the narrowest first, and each division of people once', () => {
    const { levels } = sheetOf(people)
    expect(
      levels.map(({ id, units, least, most, same }) => [id, units.length, least, most, same]),
    ).toEqual([
      ['class', 3, 2, 2, []],
      ['major', 2, 2, 4, []],
      // the college holds whom the year holds
      ['year', 1, 6, 6, ['college']],
    ])
  })

  it('end with everybody where no unit holds them all', () => {
    const { levels } = sheetOf(people.map((one) => ({ ...one, units: one.units.slice(0, 2) })))
    expect(levels.map(({ id }) => id)).toEqual(['class', 'major', WHOLE])
    expect(levels.at(-1)).toMatchObject({ least: 6, most: 6 })
  })
})

describe('places', () => {
  it('are shared by whoever comes to the same, and told within a unit or among all', () => {
    const sheet = sheetOf(people)
    const at = (level: string, ties: readonly string[] = []) => {
      const places = sheet.places(level, ties)
      return Object.fromEntries(sheet.people.map(({ name }, person) => [name, places[person]]))
    }
    expect(at('year')).toEqual({ Ada: 1, Cy: 1, Ed: 1, Bo: 4, Di: 5, Flo: 6 })
    expect(at('class')).toEqual({ Ada: 1, Bo: 2, Cy: 1, Di: 2, Ed: 1, Flo: 2 })
    // the first group named is looked at first, and may leave some equal still
    expect(at('year', ['conduct'])).toMatchObject({ Cy: 1, Ada: 2, Ed: 2, Bo: 4 })
    expect(named(sheet, sheet.shared(['conduct'])[0]!)).toEqual(['Ada', 'Ed'])
    expect(sheet.shared([]).map(({ length }) => length)).toEqual([3])
  })

  it('go by a group inside another as by one that holds it, in the order they are named', () => {
    const sheet = sheetOf(people)
    const first = (ties: readonly string[]) => named(sheet, sheet.inOrder('rank', ties)).slice(0, 3)
    expect(first(['conduct', 'cadres', 'sports'])).toEqual(['Cy', 'Ed', 'Ada'])
    expect(first(['sports', 'cadres'])).toEqual(['Ed', 'Ada', 'Cy'])
    expect(sheet.shared(['conduct', 'cadres'])).toEqual([])
    // one that is not there tells nobody apart
    expect(sheet.shared(['gone'])).toEqual(sheet.shared([]))
  })

  it('are nobody’s who stands in no unit of the kind', () => {
    const [first, ...others] = people
    const sheet = sheetOf([{ ...first!, units: [YEAR, COLLEGE] }, ...others])
    const ada = sheet.personOf('u-Ada')!
    expect(sheet.places('class', [])[ada]).toBe(0)
    expect(sheet.places('year', [])[ada]).toBe(1)
    expect(sheet.standsIn(ada, 'class')).toBeUndefined()
  })
})

describe('the order of a list', () => {
  it('goes by place, by number as a number, or by name, those without a number last', () => {
    const sheet = sheetOf(people)
    expect(named(sheet, sheet.inOrder('rank', []))).toEqual(['Ada', 'Cy', 'Ed', 'Bo', 'Di', 'Flo'])
    expect(named(sheet, sheet.inOrder('number', []))).toEqual([
      'Cy',
      'Ed',
      'Ada',
      'Flo',
      'Bo',
      'Di',
    ])
    expect(named(sheet, sheet.inOrder('name', []))).toEqual(['Ada', 'Bo', 'Cy', 'Di', 'Ed', 'Flo'])
  })

  it('knows whose name is not theirs alone in their unit', () => {
    const sheet = sheetOf([
      ...people,
      { ...person('Ada', 'a1', 100), id: 'x', userId: 'x', participantId: 'x' },
    ])
    expect(sheet.people.filter((_, at) => sheet.namesake(at)).map(({ name }) => name)).toEqual([
      'Ada',
      'Ada',
    ])
  })
})

describe('how results lie', () => {
  it('is told of the total and of each part, over the unit’s own range or everybody’s', () => {
    const sheet = sheetOf(people)
    const [total, first] = sheet.lies(sheet.unitOf('a1')!, 'itself')
    expect(total).toMatchObject({
      lowest: 8000,
      highest: 9000,
      mean: 8500,
      median: 8500,
      lower: 8250,
      upper: 8750,
      deviation: 500,
    })
    expect(total!.bins[0]).toBe(1)
    expect(total!.bins[BINS - 1]).toBe(1)
    expect(first!.highest).toBe(5000)
    const [beside] = sheet.lies(sheet.unitOf('a1')!, 'everybody')
    // over a range from 1000 to 9000 the lower of the two is not at the edge
    expect(beside!.bins[0]).toBe(0)
    expect(beside!.bins[binOf(8000, 1000, 9000)]).toBe(1)
    expect(sheet.lies(null, 'itself')[0]!.bins.reduce((sum, many) => sum + many, 0)).toBe(6)
  })
})
