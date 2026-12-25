import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { UiProvider } from '@qualy/ui/provider'
import { Stepper } from '@qualy/ui/stepper'
import { Strip, stripWithMark } from '@qualy/ui/strip'
import '../src/app.css'

// A small whole number, one at a time or typed, and a length of something in
// pieces with one place marked on it.

function Harness({ told, disabled = false }: { told: (next: number) => void; disabled?: boolean }) {
  const [value, setValue] = useState(3)
  return (
    <UiProvider scheme="light">
      <Stepper
        value={value}
        min={1}
        max={12}
        label="days"
        unit="d"
        lessLabel="one less"
        moreLabel="one more"
        disabled={disabled}
        onChange={(next) => {
          told(next)
          setValue(next)
        }}
      />
      <button type="button">elsewhere</button>
    </UiProvider>
  )
}

const field = () => page.getByRole('spinbutton', { name: 'days' })
const less = () => page.getByRole('button', { name: 'one less' })
const more = () => page.getByRole('button', { name: 'one more' })

describe('the stepper', () => {
  it('goes one at a time by its keys and by the arrows, and stops at both ends', async () => {
    const told = vi.fn()
    await render(<Harness told={told} />)
    await expect.element(field()).toHaveValue('3')
    await expect.element(field()).toHaveAttribute('aria-valuetext', '3 d')
    await more().click()
    await less().click()
    await less().click()
    await less().click()
    await expect.element(field()).toHaveValue('1')
    await expect.element(less()).toBeDisabled()
    await field().click()
    await userEvent.keyboard('{ArrowDown}{ArrowUp}{ArrowUp}')
    await expect.element(field()).toHaveValue('3')
    // the last press down was at the end already, and told nobody
    expect(told.mock.calls.map(([next]) => next)).toEqual([4, 3, 2, 1, 2, 3])
  })

  it('takes a number typed in range, and puts anything else back', async () => {
    const told = vi.fn()
    await render(<Harness told={told} />)
    await field().fill('12')
    expect(told).toHaveBeenLastCalledWith(12)
    await expect.element(more()).toBeDisabled()
    // past the end while it is being typed: nothing is told, and leaving puts back what counts
    await field().fill('40')
    await userEvent.click(page.getByRole('button', { name: 'elsewhere' }))
    await expect.element(field()).toHaveValue('12')
    await field().fill('')
    await userEvent.click(page.getByRole('button', { name: 'elsewhere' }))
    await expect.element(field()).toHaveValue('12')
    expect(told.mock.calls.at(-1)).toEqual([12])
    // a letter is not a digit of it
    await field().fill('7x')
    expect(told).toHaveBeenLastCalledWith(7)
  })

  it('holds still while it is not to be changed', async () => {
    await render(<Harness told={() => {}} disabled />)
    await expect.element(field()).toBeDisabled()
    await expect.element(less()).toBeDisabled()
    await expect.element(more()).toBeDisabled()
  })
})

describe('the strip', () => {
  const tones = () =>
    [...document.querySelectorAll('[data-slot="strip"] > span')].map((piece) =>
      piece.getAttribute('data-tone'),
    )

  it('marks one place between its two ends, ends included', async () => {
    expect(stripWithMark(4, 0).map((piece) => piece.tone)).toEqual([
      'due',
      'ahead',
      'ahead',
      'ahead',
    ])
    expect(stripWithMark(4, 1).map((piece) => piece.tone)).toEqual(['ink', 'ink', 'ink', 'due'])
    // a place off the strip stands at its nearer end
    expect(stripWithMark(4, 1.8).at(-1)).toEqual({ tone: 'due', tall: true })
    expect(stripWithMark(4, -2)[0]).toEqual({ tone: 'due', tall: true })
  })

  it('is a picture with a name, or nothing at all to a reader who cannot see it', async () => {
    const view = await render(
      <UiProvider scheme="light">
        <Strip pieces={stripWithMark(5, 0.5)} label="half way" />
      </UiProvider>,
    )
    await expect.element(page.getByRole('img', { name: 'half way' })).toBeVisible()
    expect(tones()).toEqual(['ink', 'ink', 'due', 'ahead', 'ahead'])
    const heights = [...document.querySelectorAll('[data-slot="strip"] > span')].map(
      (piece) => piece.getBoundingClientRect().height,
    )
    expect(heights).toEqual([10, 10, 16, 10, 10])
    await view.rerender(
      <UiProvider scheme="light">
        <Strip pieces={stripWithMark(5, 0.5)} />
      </UiProvider>,
    )
    expect(document.querySelector('[data-slot="strip"]')?.getAttribute('aria-hidden')).toBe('true')
  })
})
