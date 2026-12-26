import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { ResizableSplit } from '@qualy/ui/screen'
import { bootTestLayoutPreferences, runTestLayoutBootstrap } from '@qualy/testkit/browser'
import '../src/app.css'

const KEY = 'users-tree-width'

const Example = () => (
  <div style={{ width: 1200 }}>
    <ResizableSplit
      preference={KEY}
      handleLabel="Resize tree"
      side={<button type="button">Choose organization</button>}
    >
      <input aria-label="Filter people" defaultValue="" />
    </ResizableSplit>
  </div>
)

const handle = () => page.getByRole('separator', { name: 'Resize tree' })
const wide = () => page.getByTestId('split-side').element().getBoundingClientRect().width
const kept = () =>
  (JSON.parse(localStorage.getItem('qualy.ui') ?? '{}') as { values?: Record<string, number> })
    .values?.[KEY]
const press = (type: string, x: number, buttons = 1) =>
  handle()
    .element()
    .dispatchEvent(
      new PointerEvent(type, { bubbles: true, clientX: x, clientY: 80, buttons, pointerId: 1 }),
    )

afterEach(() => bootTestLayoutPreferences())

describe('a tree beside its list, as wide as its reader wants it', () => {
  it('is as wide as it was left, within what it may be', async () => {
    await page.viewport(1440, 900)
    localStorage.setItem('qualy.ui', '{broken')
    runTestLayoutBootstrap()
    const invalid = await render(<Example />)
    await expect.element(handle()).toHaveAttribute('aria-valuenow', '300')
    expect(wide()).toBe(300)
    await invalid.unmount()
    bootTestLayoutPreferences({ [KEY]: 100 })
    const narrow = await render(<Example />)
    await expect.element(handle()).toHaveAttribute('aria-valuenow', '240')
    expect(wide()).toBe(240)
    await narrow.unmount()
    bootTestLayoutPreferences({ [KEY]: 412 })
    await render(<Example />)
    await expect.element(handle()).toHaveAttribute('aria-valuenow', '412')
    expect(wide()).toBe(412)
  })

  it('is moved by the arrow keys, no further than it may go', async () => {
    await page.viewport(1440, 900)
    bootTestLayoutPreferences({ [KEY]: 500 })
    await render(<Example />)
    handle().element().focus()
    await userEvent.keyboard('{ArrowLeft}')
    await expect.poll(wide).toBe(484)
    expect(kept()).toBe(484)
    await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}')
    await expect.poll(wide).toBe(520)
    expect(kept()).toBe(520)
  })

  it('follows the pointer, and is kept once it is let go of', async () => {
    await page.viewport(1440, 900)
    await render(<Example />)
    await expect.element(handle()).toBeEnabled()
    press('pointerdown', 310)
    press('pointermove', 360)
    await expect.poll(wide).toBe(350)
    // nothing is kept of a width that is only passed through
    expect(kept()).toBeUndefined()
    press('pointermove', 340)
    press('pointerup', 340, 0)
    await expect.poll(wide).toBe(330)
    expect(kept()).toBe(330)
    // called off, it is where it was
    press('pointerdown', 340)
    press('pointermove', 400)
    press('pointercancel', 400, 0)
    await expect.poll(wide).toBe(330)
    expect(kept()).toBe(330)
  })

  it('stands over the list where there is no room beside it, and cannot be moved', async () => {
    await page.viewport(800, 900)
    await render(<Example />)
    await expect.element(page.getByRole('button', { name: 'Choose organization' })).toBeVisible()
    await expect.element(page.getByTestId('split-handle')).not.toBeVisible()
    const side = page.getByTestId('split-side').element().getBoundingClientRect()
    const list = page.getByRole('textbox', { name: 'Filter people' }).element()
    expect(list.getBoundingClientRect().top).toBeGreaterThanOrEqual(side.bottom)
  })
})
