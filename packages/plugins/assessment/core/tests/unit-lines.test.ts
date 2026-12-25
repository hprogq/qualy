import { describe, expect, it } from 'vitest'
import { lineageOf, unitLabels, unitLines } from '../src/client/table/unit-lines.ts'

// Units beside a table: the lines of their tree, and what one is called where
// it stands by itself.

const unit = (id: string, parentId: string | null, name = id, many = 0, within = many) => ({
  id,
  name,
  parentId,
  many,
  within,
})

describe('units beside a table', () => {
  it('leaves out what everybody is under, as far down as nobody stands there', () => {
    const lines = unitLines([
      unit('school', null),
      unit('year', 'school'),
      unit('a', 'year', 'a', 2),
      unit('b', 'year', 'b', 1),
    ])
    expect(lines.map(({ id, depth }) => [id, depth])).toEqual([
      ['a', 0],
      ['b', 0],
    ])
    // somebody stands at it itself: it is a choice like the others
    expect(unitLines([unit('school', null, 'school', 1), unit('a', 'school')])[0]!.id).toBe(
      'school',
    )
  })

  it('names a unit with the one above it that sets it apart from others of its name', () => {
    const units = [
      unit('2022', null),
      unit('se22', '2022', 'Software'),
      unit('n22', 'se22', 'Class 9'),
      unit('2023', null),
      unit('se23', '2023', 'Software'),
      unit('n23', 'se23', 'Class 9'),
      unit('t23', 'se23', 'Class 10'),
    ]
    const labels = unitLabels(units)
    expect(labels.get('t23')).toBe('Class 10')
    // the major is the same under both years, so it is the year that tells
    expect(labels.get('n22')).toBe('2022 / Class 9')
    expect(labels.get('n23')).toBe('2023 / Class 9')
    // two that stand under units of the same names are told by the whole way down
    const twins = unitLabels([
      unit('x', null, 'North'),
      unit('x1', 'x', 'Office'),
      unit('y', null, 'North'),
      unit('y1', 'y', 'Office'),
    ])
    expect(twins.get('x1')).toBe('North / Office')
  })

  it('reads the way down to a unit, and never runs in a circle', () => {
    const byId = new Map(
      [unit('a', null), unit('b', 'a'), unit('c', 'b'), unit('p', 'q'), unit('q', 'p')].map(
        (one) => [one.id, one],
      ),
    )
    expect(lineageOf(byId, 'c').map(({ id }) => id)).toEqual(['a', 'b', 'c'])
    expect(lineageOf(byId, 'nobody')).toEqual([])
    expect(lineageOf(byId, 'p')).toHaveLength(2)
  })
})
