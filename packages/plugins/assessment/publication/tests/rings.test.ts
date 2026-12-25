import { describe, expect, it } from 'vitest'
import { levelRing, placeRing, scoreRing, topShare } from '../src/client/paper/rings.ts'

// What the rings of a publication are divided into; how they are drawn is
// looked at, not tested.

describe('the ring of a unit', () => {
  it('has a piece for each of them while they are few enough, and one is the reader', () => {
    const { pieces, each } = placeRing(6, 35)
    expect(each).toBe(true)
    expect(pieces.map(({ part }) => part)).toEqual([
      ...Array.from({ length: 5 }, () => 'ahead'),
      'own',
      ...Array.from({ length: 29 }, () => 'behind'),
    ])
  })

  it('stands for many otherwise, with the reader where they stand', () => {
    const { pieces, each } = placeRing(1009, 1009)
    expect(each).toBe(false)
    expect(pieces).toHaveLength(90)
    expect(pieces.at(-1)!.part).toBe('own')
    expect(placeRing(1, 1).pieces).toHaveLength(1)
  })
})

describe('the ring of points', () => {
  const pieces = (groups: Parameters<typeof scoreRing>[0]) => {
    const parts = scoreRing(groups).map(({ part }) => part)
    return ['got', 'partly', 'left'].map((part) => parts.filter((one) => one === part).length)
  }
  it('is filled as far as each group was reached', () => {
    expect(
      pieces([
        { cents: 5000, capCents: 5000 },
        { cents: 2500, capCents: 5000 },
      ]),
    ).toEqual([72, 0, 24])
    // three pieces at least, however little a group can hold
    expect(
      pieces([
        { cents: 0, capCents: 100 },
        { cents: 9900, capCents: 9900 },
      ]),
    ).toEqual([95, 0, 3])
  })

  it('is divided by what each brought where a group has no limit, and empty for nothing', () => {
    expect(
      pieces([
        { cents: 100, capCents: null },
        { cents: -200, capCents: 500 },
      ]),
    ).toEqual([96, 0, 0])
    expect(pieces([{ cents: 0, capCents: null }])).toEqual([0, 0, 1])
  })
})

it('says among how many in a hundred somebody is, never better than it is', () => {
  expect([topShare(6, 35), topShare(1, 1), topShare(1, 10), topShare(126, 1009)]).toEqual([
    '17.2',
    '100.0',
    '10.0',
    '12.5',
  ])
  expect(levelRing(1, 5).ahead).toBeNull()
  expect(levelRing(5, 5).behind).toBeNull()
})
