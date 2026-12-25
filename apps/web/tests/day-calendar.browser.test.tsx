import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { DayCalendar, type DayStripe } from '@qualy/ui/day-calendar'
import { UiProvider } from '@qualy/ui/provider'
import '../src/app.css'

// A month laid open, with a stripe under each day for what it falls in: that
// the stripes run on from day to day and stop where one ends, that the day
// chosen and the days that cannot be are told apart, and that whoever is read
// to hears both the day and what it falls in.

/** two stretches: the first runs until the twelfth, the second from the thirteenth */
const stripeOf = (day: string): DayStripe | null => {
  const on = Number(day.slice(8, 10))
  if (!day.startsWith('2024-03') || on < 5) return null
  return on <= 12
    ? { tone: 'current', name: 'Filing', starts: on === 5, ends: on === 12 }
    : { tone: 'marked', name: 'Review', starts: on === 13, ends: false }
}

function Harness({ min }: { min?: string }) {
  const [value, choose] = useState<string | null>('2024-03-13')
  const [month, turn] = useState('2024-03-13')
  return (
    <UiProvider scheme="light">
      <DayCalendar
        value={value}
        onChange={choose}
        month={month}
        onMonth={turn}
        min={min}
        stripeOf={stripeOf}
        localeTag="zh-CN"
        previousLabel="earlier"
        nextLabel="later"
        monthLabel="month"
        yearLabel="year"
      />
      <output>{value}</output>
    </UiProvider>
  )
}

const day = (on: number) =>
  page.getByRole('button', { name: new RegExp(`2024年3月${String(on)}日`) })
const stripeUnder = (on: number) => day(on).element().querySelector('[data-stripe]')!

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2024-03-06T04:00:00.000Z') })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('a month laid open', () => {
  it('runs a stripe on from day to day, and stops it where it ends', async () => {
    await render(<Harness />)
    await expect.element(day(13)).toBeVisible()
    const edges = (on: number) => stripeUnder(on).getBoundingClientRect()
    // Tuesday the fifth to Wednesday the sixth, without a gap
    expect(Math.abs(edges(6).left - edges(5).right)).toBeLessThan(1)
    // and one between the two stretches
    expect(edges(13).left - edges(12).right).toBeGreaterThan(5)
    expect(getComputedStyle(stripeUnder(12)).backgroundColor).not.toBe(
      getComputedStyle(stripeUnder(13)).backgroundColor,
    )
    expect(day(4).element().querySelector('[data-stripe]')).toBeNull()
  })

  it('reads out the day with what it falls in', async () => {
    await render(<Harness />)
    await expect.element(page.getByRole('button', { name: /2024年3月12日.*Filing/ })).toBeVisible()
    await expect.element(page.getByRole('button', { name: /2024年3月13日.*Review/ })).toBeVisible()
  })

  it('chooses a day by pointer and from the keyboard, and none before the first on offer', async () => {
    await render(<Harness min="2024-03-06" />)
    await day(20).click()
    await expect.element(page.getByRole('status')).toHaveTextContent('2024-03-20')
    await userEvent.keyboard('{ArrowRight}{Enter}')
    await expect.element(page.getByRole('status')).toHaveTextContent('2024-03-21')
    await expect.element(day(5)).toBeDisabled()
    // the one that is chosen stays chosen when it is pressed again
    await day(21).click()
    await expect.element(page.getByRole('status')).toHaveTextContent('2024-03-21')
  })

  it('turns to another month and back', async () => {
    await render(<Harness />)
    await page.getByRole('button', { name: 'later' }).click()
    await expect.element(page.getByRole('button', { name: /2024年4月1日/ })).toBeVisible()
    await page.getByRole('button', { name: 'earlier' }).click()
    await expect.element(day(13)).toHaveAttribute('data-selected')
  })
})
