import { describe, expect, it } from 'vitest'
import { layersOf } from '../../../packages/web/table/src/layers.ts'
import { type Link, ranksOf } from '../../../packages/core/table/src/ranks.ts'

// Where linked things are drawn: nothing over anything else, and no line
// through a box it does not lead to.

const SIZE = { wide: 100, tall: 52, between: 40, gap: 18 }

/** the stretches of a line that run straight under a column it only passes */
const straights = (d: string) =>
  [...d.matchAll(/ ([\d.-]+)H([\d.]+)/g)].map((hit) => ({ y: Number(hit[1]), to: Number(hit[2]) }))

describe('where linked things stand', () => {
  it('puts each as far along as the longest way to it', () => {
    const rank = ranksOf(
      ['school', 'college', 'office', 'grade'],
      [
        ['school', 'college'],
        ['school', 'office'],
        ['college', 'grade'],
        ['grade', 'office'],
      ],
    )
    expect([...rank]).toEqual([
      ['school', 0],
      ['college', 1],
      ['office', 3],
      ['grade', 2],
    ])
  })

  it('ends a circle instead of walking it for ever', () => {
    const rank = ranksOf(
      ['a', 'b'],
      [
        ['a', 'b'],
        ['b', 'a'],
      ],
    )
    expect(Math.max(...rank.values())).toBeLessThan(2)
  })

  it('draws a chain as one straight line', () => {
    const { at, paths } = layersOf({
      ids: ['a', 'b', 'c'],
      links: [
        ['a', 'b'],
        ['b', 'c'],
      ],
      ...SIZE,
    })
    expect(new Set([...at.values()].map(({ y }) => y)).size).toBe(1)
    expect(paths.map(({ from, to }) => [from, to])).toEqual([
      ['a', 'b'],
      ['b', 'c'],
    ])
  })

  it('keeps boxes apart, and lines out of the boxes they pass', () => {
    // graphs of every shape a dozen things can make, drawn from one seed
    let seed = 7
    const next = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647
    for (let round = 0; round < 60; round += 1) {
      const count = 3 + Math.floor(next() * 10)
      const ids = Array.from({ length: count }, (_, at) => `n${String(at)}`)
      const links: Link[] = []
      for (let a = 0; a < count; a += 1)
        for (let b = a + 1; b < count; b += 1) if (next() < 0.3) links.push([ids[a]!, ids[b]!])
      const { at, paths, width, height } = layersOf({ ids, links, ...SIZE })
      const boxes = [...at.values()]
      for (const [k, one] of boxes.entries()) {
        expect(one.y).toBeGreaterThanOrEqual(-0.5)
        expect(one.y + SIZE.tall).toBeLessThanOrEqual(height + 1)
        expect(one.x + SIZE.wide).toBeLessThanOrEqual(width)
        for (const other of boxes.slice(k + 1)) {
          if (other.x !== one.x) continue
          expect(Math.abs(other.y - one.y)).toBeGreaterThanOrEqual(SIZE.tall + SIZE.gap - 1)
        }
      }
      for (const { d } of paths) {
        for (const { y, to } of straights(d)) {
          for (const box of boxes) {
            if (box.x + SIZE.wide !== to) continue
            expect(y <= box.y || y >= box.y + SIZE.tall).toBe(true)
          }
        }
      }
    }
  })
})
