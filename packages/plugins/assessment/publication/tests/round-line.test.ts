import { describe, expect, it } from 'vitest'
import { roundLine } from '../src/client/manage/line.ts'
import { unitRing } from '../src/client/manage/unit-ring.ts'

// A round as a strip of pieces, and a round's people as a ring of its units.

const at = (day: number, hour = 0) => Date.UTC(2026, 2, day, hour)
const iso = (day: number, hour = 0) => new Date(at(day, hour)).toISOString()
const stage = (name: string, from: string | null, to: string | null = null) => ({
  name,
  startsAt: from,
  endsAt: to,
})
const line = (over: Partial<Parameters<typeof roundLine>[0]> = {}) =>
  roundLine({
    stages: [stage('填报', iso(1), iso(11)), stage('公示', iso(11), iso(21))],
    now: at(6),
    own: null,
    begun: false,
    others: [],
    count: 40,
    wide: 12,
    dayOf: (when) => `${String(new Date(when).getUTCDate())}日`,
    today: (day) => `今天 ${day}`,
    ...over,
  })!

describe('the strip of a round', () => {
  it('has every stage by how long it lasts, and begins each with a tall piece', () => {
    const { pieces, names } = line()
    expect(pieces).toHaveLength(40)
    expect(pieces.flatMap(({ tall }, piece) => (tall ? [piece] : []))).toEqual([0, 20])
    expect(names.map(({ text, at: seat, wide, strong }) => [text, seat, wide, strong])).toEqual([
      ['填报', 0, 20, true],
      ['公示', 20, 20, false],
    ])
  })

  it('lays the publication over its own days, and tells what of it is behind', () => {
    const own = { from: at(11), to: at(21) }
    const tones = (over: Parameters<typeof line>[0]) => line(over).pieces.map(({ tone }) => tone)
    expect(tones({ own }).slice(18, 22)).toEqual(['none', 'none', 'own', 'own'])
    expect(tones({ own }).at(-1)).toBe('own')
    const going = tones({ own, begun: true, now: at(16) })
    expect([going[19], going[20], going[29], going[30]]).toEqual(['none', 'past', 'past', 'own'])
    // another of the round's lies where it lies, under the one being read
    expect(tones({ others: [{ from: at(3), to: at(5) }], own })[5]).toBe('other')
    expect(tones({ others: [own], own })[25]).toBe('own')
  })

  it('draws one of an hour as a piece, and one with no end to the end', () => {
    const own = { from: at(3), to: at(3, 1) }
    expect(line({ own }).pieces.filter(({ tone }) => tone === 'own')).toHaveLength(1)
    const open = line({ own: { from: at(11), to: null } })
    expect(open.pieces.at(-1)!.tone).toBe('own')
  })

  it('names today, and the days stages begin where that leaves them room', () => {
    expect(line().days.map(({ text }) => text)).toEqual(['1日', '11日', '今天 6日'])
    // too near today to stand beside it
    expect(line({ now: at(10) }).days.map(({ text }) => text)).toEqual(['1日', '今天 10日'])
    // near the end it is written up to the end, and not past it
    expect(line({ now: at(20) }).days.at(-1)).toMatchObject({ text: '今天 20日', ends: true })
  })

  it('leaves room for today in a last stage nobody has given an end', () => {
    const { pieces, days } = line({
      stages: [stage('填报', iso(1), iso(11)), stage('公示', iso(11))],
      now: at(25),
    })
    expect(pieces).toHaveLength(40)
    expect(days.at(-1)!.text).toBe('今天 25日')
    expect(
      line({ stages: [stage('填报', iso(1), iso(11)), stage('归档', null)] }).names,
    ).toHaveLength(1)
  })

  it('is nothing for a round none of whose stages has a day', () => {
    expect(
      roundLine({
        stages: [stage('填报', null)],
        now: at(1),
        own: null,
        begun: false,
        others: [],
        count: 40,
        wide: 12,
        dayOf: String,
        today: String,
      }),
    ).toBeNull()
  })
})

describe('the ring of a round’s units', () => {
  const unit = (id: string, parentId: string | null, level: string, people: number) => ({
    id,
    parentId,
    level,
    name: id,
    people,
    mean: '1.00',
    unseen: null,
  })
  const units = [
    unit('A', null, 'major', 5),
    unit('A1', 'A', 'class', 2),
    unit('A2', 'A', 'class', 3),
    unit('B', null, 'major', 1),
    unit('B1', 'B', 'class', 1),
  ]
  const chosen = (one: string) =>
    unitRing(units, 'class', one).flatMap(({ unit: { id }, chosen: on }) => (on ? [id] : []))

  it('has a piece for each unit of its kind, and slides out what is in the one being read', () => {
    expect(unitRing(units, 'class', '').map(({ unit: { id } }) => id)).toEqual(['A1', 'A2', 'B1'])
    expect(chosen('')).toEqual([])
    expect(chosen('A')).toEqual(['A1', 'A2'])
    expect(chosen('B1')).toEqual(['B1'])
  })

  it('finds a unit narrower than its pieces in the piece it is in', () => {
    const narrow = [...units, unit('A1x', 'A1', 'group', 1)]
    expect(
      unitRing(narrow, 'class', 'A1x').flatMap(({ unit: { id }, chosen: on }) => (on ? [id] : [])),
    ).toEqual(['A1'])
  })

  it('is no ring where there is nothing to divide', () => {
    expect(unitRing(units, null, '')).toEqual([])
    expect(unitRing([unit('A', null, 'class', 5)], 'class', '')).toEqual([])
  })
})
