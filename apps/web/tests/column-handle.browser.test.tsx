import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { ColumnHandle } from '@qualy/ui/column-handle'
import { bootTestLayoutPreferences, runTestLayoutBootstrap } from '@qualy/testkit/browser'
import '../src/app.css'

// The boundary beside a column, and the width a reader leaves it at: read
// before the first paint, kept in this browser, and the page's own share
// until somebody chooses one.

const KEY = 'workbench-rail-width'
/** what the page gives the column while nobody has chosen */
const SHARE = 300

const Example = () => (
  <div style={{ display: 'flex', width: 1200, height: 160 }}>
    {/* a sheet's rule rather than the element's own, which the handle writes while it is moved */}
    <style>{`[data-testid="column"] { flex-shrink: 0; width: var(--q-${KEY}, ${SHARE}px) }`}</style>
    <aside data-testid="column" />
    <ColumnHandle preference={KEY} column="before" label="Resize column" />
    <main style={{ flexGrow: 1 }} />
  </div>
)

const handle = () => page.getByRole('separator', { name: 'Resize column' })
const wide = () => page.getByTestId('column').element().getBoundingClientRect().width
const kept = () =>
  (JSON.parse(localStorage.getItem('qualy.ui') ?? '{}') as { values?: Record<string, number> })
    .values?.[KEY]
const point = (type: string, x: number, buttons = 1) =>
  handle()
    .element()
    .dispatchEvent(
      new PointerEvent(type, { bubbles: true, clientX: x, clientY: 80, buttons, pointerId: 1 }),
    )

afterEach(() => bootTestLayoutPreferences())

describe('a column as wide as its reader wants it', () => {
  it('is as wide as it was left, within what it may be', async () => {
    // nothing that can be read is the same as nothing chosen
    localStorage.setItem('qualy.ui', '{broken')
    runTestLayoutBootstrap()
    const unread = await render(<Example />)
    await expect.element(handle()).toHaveAttribute('aria-valuenow', String(SHARE))
    await unread.unmount()
    for (const [left, stands] of [
      [100, 220],
      [412, 412],
      [900, 440],
    ] as const) {
      bootTestLayoutPreferences({ [KEY]: left })
      const { unmount } = await render(<Example />)
      await expect.element(handle()).toHaveAttribute('aria-valuenow', String(stands))
      expect(wide()).toBe(stands)
      await unmount()
    }
  })

  it('is moved by the keys, no further than it may go, and given back to the page', async () => {
    await render(<Example />)
    await expect.element(handle()).toBeEnabled()
    handle().element().focus()
    await userEvent.keyboard('{ArrowLeft}')
    await expect.poll(kept).toBeLessThan(SHARE)
    expect(wide()).toBe(kept())
    await userEvent.keyboard('{End}')
    await expect.poll(wide).toBe(440)
    await userEvent.keyboard('{Home}')
    await expect.poll(wide).toBe(220)
    expect(kept()).toBe(220)
    await userEvent.keyboard('{Enter}')
    await expect.poll(wide).toBe(SHARE)
  })

  it('follows the pointer, and is kept once it is let go of', async () => {
    await render(<Example />)
    await expect.element(handle()).toBeEnabled()
    point('pointerdown', 300)
    point('pointermove', 350)
    await expect.poll(wide).toBe(350)
    // nothing is kept of a width that is only passed through
    expect(kept() ?? null).toBeNull()
    point('pointermove', 330)
    point('pointerup', 330, 0)
    await expect.poll(kept).toBe(330)
    expect(wide()).toBe(330)
    // called off, it is where it was
    point('pointerdown', 330)
    point('pointermove', 400)
    point('pointercancel', 400, 0)
    await expect.poll(wide).toBe(330)
    expect(kept()).toBe(330)
  })
})
