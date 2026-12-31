import { expect, it } from 'vitest'
import { render } from 'vitest-browser-react'
import { page, userEvent } from 'vitest/browser'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { UiProvider } from '@qualy/ui/provider'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import '../src/app.css'

// The focus, given back to what a small window was opened from: there for
// whoever goes on with the keys, and seen by them, and not drawn around a name
// that somebody only pressed with the pointer.

const styles = stylex.create({
  name: {
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
})

const opens = () =>
  render(
    <UiProvider scheme="light">
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" {...stylex.props(styles.name)}>
            优秀寝室
          </button>
        </PopoverTrigger>
        <PopoverContent aria-label="优秀寝室">
          <button type="button">查看详情</button>
        </PopoverContent>
      </Popover>
      <button type="button">之后</button>
    </UiProvider>,
  )
const name = () => page.getByRole('button', { name: '优秀寝室' })
const window = () => page.getByRole('dialog', { name: '优秀寝室' })
/** whether a ring is seen around it: one that is drawn in nothing is none */
const ringed = () => {
  const { boxShadow } = getComputedStyle(name().element())
  return boxShadow !== 'none' && !/rgba\(0, 0, 0, 0\)|transparent/.test(boxShadow)
}

it('holds the focus without a ring after a press, until the keys go on from there', async () => {
  await opens()
  await name().click()
  await expect.element(window()).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(window()).not.toBeInTheDocument()
  await expect.element(name()).toHaveFocus()
  expect(ringed()).toBe(false)
  // a key held for the sake of another goes nowhere either
  await userEvent.keyboard('{Shift}')
  expect(ringed()).toBe(false)
  await userEvent.keyboard('{Tab}')
  await userEvent.keyboard('{Shift>}{Tab}{/Shift}')
  await expect.element(name()).toHaveFocus()
  expect(ringed()).toBe(true)
})

it('shows where the focus is to whoever opened it with the keys', async () => {
  await opens()
  await userEvent.keyboard('{Tab}')
  await expect.element(name()).toHaveFocus()
  await userEvent.keyboard('{Enter}')
  await expect.element(window()).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(name()).toHaveFocus()
  expect(ringed()).toBe(true)
})
