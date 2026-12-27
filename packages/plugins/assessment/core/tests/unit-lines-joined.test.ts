import { describe, expect, it } from 'vitest'
import { pathsJoined, type TableUnit, unitLines } from '@qualy/web-table/unit-lines'

// The way down to where people are, told on one line in the hand.

const unit = (id: string, parentId: string | null, within: number, many = 0): TableUnit => ({
  id,
  name: id.toUpperCase(),
  parentId,
  many,
  within,
})

/** the tree with every unit open but the ones named, and those under them left out */
const open = (units: readonly TableUnit[], shut: readonly string[] = []) =>
  unitLines(units, true)
    .filter(({ parentId }) => parentId === null || !shut.includes(parentId))
    .map((line) => ({
      ...line,
      open: units.some(({ parentId }) => parentId === line.id) ? !shut.includes(line.id) : null,
    }))
const told = (units: readonly TableUnit[], kept: string | null, shut?: readonly string[]) =>
  pathsJoined(open(units, shut), kept).map(({ id, depth, above }) => [id, depth, above])

const ROUND = [
  unit('house', null, 9),
  unit('site', 'house', 9),
  unit('school', 'site', 9),
  unit('year', 'school', 8),
  unit('first', 'year', 5, 5),
  unit('second', 'year', 3, 3),
  unit('office', 'school', 1, 1),
]

describe('the units on the way to where people are', () => {
  it('are told over the one they lead to, which stands where the first of them did', () => {
    expect(told(ROUND, null)).toEqual([
      ['school', 0, 'HOUSE / SITE'],
      ['year', 1, ''],
      ['first', 2, ''],
      ['second', 2, ''],
      ['office', 1, ''],
    ])
  })

  it('keep a line of their own where somebody is at them, or where one of them is chosen', () => {
    const people = ROUND.map((one) => (one.id === 'house' ? { ...one, many: 2, within: 11 } : one))
    expect(told(people, null).slice(0, 2)).toEqual([
      ['house', 0, ''],
      ['school', 1, 'SITE'],
    ])
    expect(told(ROUND, 'site').slice(0, 2)).toEqual([
      ['site', 0, 'HOUSE'],
      ['school', 1, ''],
    ])
  })

  it('are not looked past while they are folded', () => {
    expect(told([...ROUND.slice(0, 3)], null, ['site'])).toEqual([['site', 0, 'HOUSE']])
  })

  it('stand by themselves where they hold others beside, though nobody is there', () => {
    const empty = [...ROUND.slice(0, 2), unit('spare', 'house', 0), ...ROUND.slice(2)]
    expect(told(empty, null)[0]).toEqual(['house', 0, ''])
  })
})
