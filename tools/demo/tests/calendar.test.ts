import { describe, expect, it } from 'vitest'
import { calendarOf, daysFrom, inCharacters } from '../calendar.ts'

const TERMS = ['23-24-1', '23-24-2', '24-25-1', '24-25-2', '25-26-1', '25-26-2'] as const
/** every fifth day of two years: a demonstration is made on any of them */
const DAYS = Array.from({ length: 146 }, (_, n) => daysFrom('2026-09-01', n * 5))
const on = (day: string) => calendarOf(new Date(`${day}T10:00:00+08:00`))

describe('the calendar of a demonstration', () => {
  it('has a round that has been running for eleven days, whenever it is made', () => {
    for (const day of DAYS) {
      const { last } = on(day)
      expect(last.opens, day).toBe(daysFrom(day, -11))
      expect(last.material.end <= last.opens, day).toBe(true)
      // long enough a semester for what was done in it
      expect(daysFrom(last.material.start, 60) < last.material.end, day).toBe(true)
    }
  })

  it('tells six semesters in a row, each over before the next is assessed', () => {
    for (const day of DAYS) {
      const calendar = on(day)
      const plans = TERMS.map((term) => calendar.of(term))
      expect(new Set(plans.map(({ code }) => code)).size, day).toBe(6)
      for (const [index, plan] of plans.entries()) {
        expect(plan.material.start < plan.material.end && plan.material.end <= plan.opens).toBe(
          true,
        )
        const next = plans[index + 1]
        if (next === undefined) continue
        // a closed round takes thirteen days, and the school is changed twenty before the next
        expect(daysFrom(plan.opens, 13 + 20) < next.opens, `${day} ${plan.code}`).toBe(true)
        expect(next.material.start <= daysFrom(plan.material.end, 1)).toBe(true)
      }
    }
  })

  it('is of a cohort in its third or fourth year', () => {
    for (const day of DAYS) {
      const { cohort, leaves, last } = on(day)
      const year = Number(last.code.slice(0, 4)) - cohort + 1
      expect([3, 4], day).toContain(year)
      expect(leaves).toBe(cohort + 4)
    }
  })

  it('reads as it did when the story was written, and moves on with the day', () => {
    const then = on('2026-09-30')
    expect([then.cohort, then.leaves]).toEqual([2023, 2027])
    expect(TERMS.map((term) => then.of(term).code)).toEqual([
      '2023-2024-1',
      '2023-2024-2',
      '2024-2025-1',
      '2024-2025-2',
      '2025-2026-1',
      '2025-2026-2',
    ])
    expect(on('2027-06-01').last.code).toBe('2026-2027-2')
  })

  it('writes a day as a certificate does', () => {
    expect(inCharacters('2026-11-20', true)).toBe('二〇二六年十一月二十日')
    expect(inCharacters('2025-10-08')).toBe('二〇二五年十月')
  })
})
