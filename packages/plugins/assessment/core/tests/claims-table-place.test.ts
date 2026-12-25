import { describe, expect, it } from 'vitest'
import type { Facts } from '../src/client/table/column.ts'
import { allotted, type Bit, piecesFor, stripOf } from '../src/client/table/drawing.ts'
import {
  cleared,
  isNarrowed,
  placeChange,
  placeOf,
  requestAt,
  toggled,
} from '../src/client/table/place.ts'
import { deskPlaceOf } from '../src/client/review/desk/reads.ts'
import { listOf, runFrom, runOf, runRead } from '../src/client/review/desk/run.ts'

// Where a reader is in a table of claims, as its address keeps it, and the
// strips drawn over its columns. The server's half is claims-table.test.ts.

const at = (address: string) => {
  const said = new URLSearchParams(address)
  return placeOf((key) => said.get(key))
}

describe('the place an address names', () => {
  it('is the whole table where it says nothing', () => {
    expect(at('')).toEqual({
      search: '',
      filter: {},
      sort: null,
      unitId: null,
      page: 1,
      fields: null,
    })
    expect(isNarrowed(at(''))).toBe(false)
  })

  it('comes back as it was left, whatever it was narrowed to', () => {
    const place = {
      ...at(''),
      search: '数学',
      filter: { level: ['national', 'a,b"c'], amount: { from: 1.5, to: null } },
      sort: { column: 'waited', down: true },
      unitId: 'unit-1',
      page: 3,
      fields: ['level', 'amount'],
    }
    const address = new URLSearchParams(placeChange(place)).toString()
    expect(at(address)).toEqual(place)
    expect(isNarrowed(at(address))).toBe(true)
  })

  it('leaves out what it cannot mean', () => {
    expect(at('f=not-json&page=-2&sort=').filter).toEqual({})
    expect(at('page=-2').page).toBe(1)
    expect(at('page=1.5').page).toBe(1)
    expect(at(`q=${'x'.repeat(400)}`).search).toHaveLength(200)
  })

  it('begins at the first page after anything that changes which claims there are', () => {
    expect(placeChange({ search: 'x' })).toEqual({ q: 'x', page: '' })
    expect(placeChange({ page: 2 })).toEqual({ page: '2' })
    // a column narrowed to nothing is no narrowing
    expect(placeChange({ filter: { level: [] } })).toEqual({ f: '', page: '' })
  })

  it('asks for it in the words the server takes, and for nothing it need not', () => {
    expect(requestAt(at(''), 50)).toEqual({ page: '1', limit: '50' })
    expect(requestAt(at('q=%20%20'), 50)).toEqual({ page: '1', limit: '50' })
    expect(requestAt(at('sort=-waited&unit=u&page=2'), 20)).toEqual({
      page: '2',
      limit: '20',
      sort: '-waited',
      unitId: 'u',
    })
  })

  it('takes a value in and out of a column, and a column out of the choice', () => {
    const once = toggled({}, 'level', 'national')
    expect(once).toEqual({ level: ['national'] })
    expect(toggled(toggled(once, 'level', 'local'), 'level', 'national')).toEqual({
      level: ['local'],
    })
    expect(cleared({ level: ['x'], place: { from: 1, to: 2 } }, 'level')).toEqual({
      place: { from: 1, to: 2 },
    })
  })
})

describe('the run a claim is judged in', () => {
  const said = new URLSearchParams('q=数学&sort=-waited&page=4&cols=level&view=waiting')
  const run = runFrom((key) => said.get(key), 'item-1')

  it('is which claims and in what order, and no more of the place than that', () => {
    expect(new URLSearchParams(run).get('q')).toBe('数学')
    expect(runOf(run).itemId).toBe('item-1')
    expect(runOf(run).table).toMatchObject({ search: '数学', page: 1, fields: null })
    // the way back is the same list
    expect(listOf(run)).toEqual({ item: 'item-1', q: '数学', sort: '-waited' })
    expect(runFrom(() => '', null)).toBe('')
  })

  it('is read around a claim, less those dealt with', () => {
    const around = { focus: 'claim-1', exclude: ['claim-0'], limit: 30 }
    expect(runRead('batch', run, around)).toEqual({
      params: { batchId: 'batch' },
      query: {
        limit: '30',
        search: '数学',
        sort: '-waited',
        itemId: 'item-1',
        focus: 'claim-1',
        exclude: ['claim-0'],
      },
    })
    expect(runRead('batch', '', { ...around, exclude: [] }).query).toEqual({
      limit: '30',
      focus: 'claim-1',
    })
  })
})

describe('the page of a reviewer’s work', () => {
  const place = (address: string) => {
    const words = new URLSearchParams(address)
    return deskPlaceOf((key) => words.get(key))
  }
  it('is what waits, unless its address says another list that there is', () => {
    expect(place('').view).toBe('waiting')
    expect(place('view=asked').view).toBe('asked')
    expect(place('view=nonsense').view).toBe('waiting')
    expect(place('item=not-an-id').itemId).toBeNull()
  })
  it('narrows the record of acts to what an act can be', () => {
    expect(place('view=done&act=refuse&when=three').acts).toEqual({
      act: 'refuse',
      itemId: null,
      span: 'three',
    })
    expect(place('view=done&act=toString&when=ever').acts).toEqual({
      act: null,
      itemId: null,
      span: null,
    })
  })
})

describe('pieces shared out', () => {
  it('never draws something as nothing, and always comes to as many as there are', () => {
    for (const [amounts, count] of [
      [[1000, 1, 1], 12],
      [[5, 5, 5], 10],
      [[1, 0, 1], 7],
      [[3], 5],
    ] as const) {
      const given = allotted(amounts, count)
      expect(given.reduce((sum, one) => sum + one, 0)).toBe(count)
      given.forEach((one, index) => expect(one > 0).toBe(amounts[index]! > 0))
    }
    expect(allotted([0, 0], 9)).toEqual([0, 0])
    // more kinds than pieces: some of them are left without one
    expect(allotted([4, 3, 2, 1], 2).reduce((sum, one) => sum + one, 0)).toBe(2)
  })
})

describe('the strip over a column', () => {
  const facts = (over: Partial<Facts>): Facts => ({
    column: 'level',
    filled: 0,
    blank: 0,
    kinds: 0,
    repeated: 0,
    values: [],
    lengths: null,
    scale: null,
    ...over,
  })
  const tones = (bits: readonly Bit[]) => bits.map((bit) => bit.tone)

  it('gives names their shares, the most frequent first', () => {
    const three = facts({
      filled: 12,
      kinds: 3,
      values: [
        { key: 'a', many: 6 },
        { key: 'b', many: 4 },
        { key: 'c', many: 2 },
      ],
    })
    expect(tones(stripOf({ kind: 'choice' }, three, 6, null))).toEqual([
      'first',
      'first',
      'first',
      'second',
      'second',
      'third',
    ])
    // chosen, it is told apart by whether it is among what was chosen
    const chosen = stripOf({ kind: 'choice' }, three, 6, ['b'])
    expect(tones(chosen)).toEqual(['left', 'left', 'left', 'chosen', 'chosen', 'left'])
  })

  it('does not say of a column where everybody said something else that one thing is frequent', () => {
    const each = facts({
      filled: 40,
      kinds: 40,
      values: Array.from({ length: 30 }, (_, index) => ({ key: String(index), many: 1 })),
    })
    const strip = stripOf({ kind: 'text' }, each, 12, null)
    expect(new Set(tones(strip))).toEqual(new Set(['even', 'rest']))
    expect(strip.at(-1)!.of).toMatchObject({ kind: 'rest', kinds: 34, many: 34 })
  })

  it('draws a scale as how it lies, with whole ends where it is counted', () => {
    const scale = facts({
      filled: 4,
      kinds: 4,
      scale: {
        least: 1,
        quarter: 2,
        middle: 5,
        threeQuarters: 8,
        most: 13,
        mean: 5.5,
        deviation: 4.4,
        bins: Array.from({ length: 48 }, (_, index) => (index % 12 === 0 ? 1 : 0)),
        few: null,
      },
    })
    const strip = stripOf({ kind: 'number', whole: true }, scale, 6, null)
    expect(
      strip.map((bit) => (bit.of?.kind === 'stretch' ? [bit.of.from, bit.of.to] : null)),
    ).toEqual([
      [1, 2],
      [3, 4],
      [5, 6],
      [7, 8],
      [9, 10],
      [11, 13],
    ])
    expect(strip.filter((bit) => bit.tall === 2)).toHaveLength(1)
  })

  it('is blank where nothing was said, and has as many pieces as there is room for', () => {
    expect(tones(stripOf({ kind: 'date' }, facts({}), 6, null))).toEqual(Array(6).fill('none'))
    expect(piecesFor(400)).toBe(24)
    expect(piecesFor(92)).toBe(6)
    expect(piecesFor(40)).toBe(6)
  })
})
