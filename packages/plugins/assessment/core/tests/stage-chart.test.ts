import { describe, expect, it } from 'vitest'
import {
  aimOf,
  closer,
  datesOf,
  type Drawn,
  firstView,
  placeOf,
  restingAt,
  scaleOf,
  spanOf,
  wholeOf,
  within,
} from '../src/client/stages/chart.ts'
import type { Stage } from '../src/client/stages/plan.ts'
import { rulerOf } from '../src/client/stages/ruler.ts'
import { DAY, HOUR } from '../src/client/stages/wall.ts'

// A round against time, where one stage may last half a year and the next an
// afternoon.

const on = (said: string) => Date.parse(`${said.replace(' ', 'T')}:00Z`)
const WIDE = 700

/** a stage of half a year, and five of a few days behind it */
const TERM = (
  [
    ['a', '2024-03-01 00:00'],
    ['b', '2024-09-01 00:00'],
    ['c', '2024-09-05 00:00'],
    ['d', '2024-09-09 09:00'],
    ['e', '2024-09-10 18:00'],
    ['f', '2024-09-11 09:00'],
  ] as const
).map(([id, at], index, all): Drawn => {
  const next = all[index + 1]
  return { id, at: on(at), until: next === undefined ? null : on(next[1]) }
})

describe('what is looked at', () => {
  it('is all of it while the long stage runs', () => {
    const now = on('2024-05-20 15:40')
    const whole = wholeOf(TERM, now)
    expect(new Date(whole.from).toISOString()).toBe('2024-03-01T00:00:00.000Z')
    expect(firstView(TERM, 0, on('2024-09-04 10:20'), whole, WIDE)).toEqual(whole)
  })

  it('begins with the stage in force once the long one is over', () => {
    const now = on('2024-09-04 10:20')
    const whole = wholeOf(TERM, now)
    const view = firstView(TERM, 1, now, whole, WIDE)
    expect(view.to).toBe(whole.to)
    expect(view.from).toBeGreaterThan(on('2024-08-29 00:00'))
    expect(view.from).toBeLessThan(on('2024-09-01 00:00'))
  })

  it('stays within the whole however it is moved and brought closer', () => {
    const whole = wholeOf(TERM, on('2024-05-20 00:00'))
    const about = on('2024-09-10 00:00')
    const near = closer(whole, whole, 8, about)
    expect(spanOf(near)).toBeCloseTo(spanOf(whole) / 8, -4)
    // what it was brought closer about is where it was
    expect((about - near.from) / spanOf(near)).toBeCloseTo((about - whole.from) / spanOf(whole), 5)
    expect(within(whole, whole.from - 9 * DAY, 20 * DAY).from).toBe(whole.from)
    expect(within(whole, whole.to, 20 * DAY).to).toBe(whole.to)
    expect(spanOf(closer(whole, near, 9999, about))).toBe(1.5 * DAY)
    expect(closer(whole, near, 0.0001, about)).toEqual(whole)
  })

  it('comes closer to what is too short to be read', () => {
    const now = on('2024-05-20 00:00')
    const whole = wholeOf(TERM, now)
    const aim = aimOf(TERM, whole, now, WIDE)
    expect(aim).toBeGreaterThan(on('2024-09-01 00:00'))
    // and to now, where all of them can be
    expect(aimOf(TERM.slice(0, 1), whole, now, WIDE)).toBe(now)
  })
})

describe('the dates over it', () => {
  it('are counted in what a day has room for', () => {
    expect([400, 200, 140, 40, 8, 3, 1, 0.5, 0.1].map((perDay) => scaleOf(perDay))).toEqual([
      { over: 'day', under: 'hours', step: 3 },
      { over: 'day', under: 'hours', step: 6 },
      { over: 'day', under: 'hours', step: 12 },
      { over: 'month', under: 'day', step: 1 },
      { over: 'month', under: 'week', step: 1 },
      { over: 'month', under: 'half', step: 1 },
      { over: 'year', under: 'month', step: 1 },
      { over: 'year', under: 'month', step: 3 },
      { over: 'year', under: 'year', step: 1 },
    ])
  })

  it('has a date for each day, the days of rest under them, and one name for the month', () => {
    const view = { from: on('2024-03-01 00:00'), to: on('2024-03-17 00:00') }
    const dates = datesOf(view, WIDE)
    expect(dates.under).toHaveLength(16)
    expect(dates.over.map(({ at }) => at)).toEqual([on('2024-03-01 00:00')])
    expect(dates.rest.map((at) => new Date(at).getUTCDate())).toEqual([2, 9, 16])
    expect(dates.lines).toEqual([])
  })

  it('names a month only where it has room to be named', () => {
    // two days of August, and most of September
    const view = { from: on('2024-08-30 00:00'), to: on('2024-09-24 00:00') }
    expect(datesOf(view, WIDE).over.map(({ at }) => new Date(at).getUTCMonth() + 1)).toEqual([9])
    // alone it is named, whatever room it has
    const alone = { from: on('2024-08-30 00:00'), to: on('2024-08-31 12:00') }
    expect(datesOf(alone, 60).over).toHaveLength(1)
    // the first of a year says its year, over the room of the month behind it
    const year = { from: on('2024-12-26 00:00'), to: on('2025-11-16 00:00') }
    expect(
      datesOf(year, WIDE).over.map(({ at, full }) => [new Date(at).getUTCMonth() + 1, full]),
    ).toEqual([[1, true], ...[3, 4, 5, 6, 7, 8, 9, 10].map((month) => [month, false])])
  })
})

describe('a stage on its line', () => {
  const view = { from: on('2024-09-01 00:00'), to: on('2024-09-16 00:00') }
  const place = (index: number, long: string | null) =>
    placeOf(TERM[index]!, view, wholeOf(TERM, view.from), WIDE, long)

  it('says how long it is inside it, or beside it where it is too short', () => {
    expect(place(1, '4 天')).toMatchObject({ kind: 'bar', bar: { says: { where: 'inside' } } })
    expect(place(4, '15 小时')).toMatchObject({ kind: 'bar', bar: { says: { where: 'after' } } })
  })

  it('has no end where nobody says when it ends', () => {
    expect(place(5, null)).toMatchObject({ kind: 'bar', bar: { open: true, says: null } })
  })

  it('says which way it lies where it is not in sight', () => {
    expect(place(0, '184 天')).toEqual({ kind: 'away', side: 'before' })
    expect(placeOf({ id: 'x', at: null, until: null }, view, view, WIDE, null)).toBeNull()
  })

  it('rests on days from far away and on hours from close by', () => {
    const from = on('2024-09-05 09:30')
    // some way into the second day on
    expect(restingAt(from, 1.8 * DAY, 3 * HOUR, 0)).toBe(from + 2 * DAY)
    expect(restingAt(from, 100 * 60_000, HOUR / 4, 0)).toBe(on('2024-09-05 11:00'))
    // never at or before the stage before it
    expect(restingAt(from, -9 * DAY, 3 * HOUR, on('2024-09-03 00:00'))).toBe(on('2024-09-03 01:00'))
  })
})

describe('the stages in one line', () => {
  const dayOf = (at: number) =>
    `${String(new Date(at).getUTCMonth() + 1)}月${String(new Date(at).getUTCDate())}日`
  const stages = TERM.map(({ id, at, until }, index): Stage => ({
    id,
    phaseKey: id,
    name: '审核整理',
    description: '',
    note: '',
    opens: [],
    items: [],
    admits: null,
    at,
    until,
    standing: index === 0 ? 'now' : 'later',
  }))

  it('gives the long one the most and none too little to be read', () => {
    const { parts, now } = rulerOf(stages, 0, on('2024-05-30 00:00'), 880, dayOf)
    const wide = parts.map(({ from, to }) => ((to - from) / 100) * 880)
    expect(wide[0]).toBeGreaterThan(300)
    expect(Math.min(...wide.slice(1))).toBeGreaterThan(60)
    expect(parts.every(({ named }) => named)).toBe(true)
    // half of it is over
    expect(now).toBeCloseTo(parts[0]!.to * 0.49, 0)
  })

  it('names the one it is about and the next where there is no room for all', () => {
    const { parts, dated } = rulerOf(stages, 2, on('2024-05-30 00:00'), 340, dayOf)
    expect(parts.map(({ named }) => named)).toEqual([true, false, true, true, false, false])
    // the days it runs between, and no two of them over one another
    expect(dated.map(({ index }) => index)).toEqual(expect.arrayContaining([2]))
    for (const [here, one] of dated.entries()) {
      const next = dated[here + 1]
      if (next !== undefined) expect(next.left - one.left).toBeGreaterThan(40)
    }
  })
})
