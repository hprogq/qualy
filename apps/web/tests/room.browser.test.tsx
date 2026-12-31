import { Nothing } from '@qualy/ui/nothing'
import { Room } from '@qualy/ui/room'
import { flushSync } from 'react-dom'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { commands, page } from 'vitest/browser'
import { useState, type CSSProperties } from 'react'
import { render } from 'vitest-browser-react'

// What lays itself out by the room it is left. An entrance under a rule about
// height used to begin again on every frame, and never to end.

beforeAll(() => commands.emulateMedia({ reducedMotion: 'no-preference' }))
afterAll(() => commands.emulateMedia({ reducedMotion: 'reduce' }))

const column: CSSProperties = { display: 'flex', flexDirection: 'column', minHeight: 0 }
const row: CSSProperties = { display: 'flex', minWidth: 0, minHeight: 0 }

/** columns in a row in a column, as a page of panels is: each is measured before it is laid out */
function Page({ height }: { height: number }) {
  const [shown, show] = useState(false)
  return (
    <div style={{ ...column, containerType: 'size', height: 440, width: 600 }}>
      <button type="button" onClick={() => flushSync(() => show(true))}>
        open
      </button>
      <div style={{ ...row, containerType: 'inline-size', flexGrow: 1 }}>
        <div style={{ ...column, flex: '1 1 0', minWidth: 0, overflow: 'hidden' }}>
          <div style={{ ...row, flexGrow: 1 }}>
            <div style={{ ...column, flex: '1 1 0', minWidth: 0 }}>
              <div style={{ height: 20, flexShrink: 0 }} />
              <div style={{ ...column, flex: '1 1 0', position: 'relative' }}>
                {shown && (
                  <Room data-testid="room">
                    <Nothing small fills title="nothing yet" says="add one" />
                  </Room>
                )}
              </div>
              <div
                style={{ height: 400 - height, maxHeight: 'calc(100% - 60px)', flexShrink: 0 }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

it('lets what comes in come in once', async () => {
  const began: string[] = []
  const hear = (event: AnimationEvent) => began.push(event.animationName)
  document.addEventListener('animationstart', hear, true)
  try {
    await render(<Page height={300} />)
    await page.getByRole('button', { name: 'open' }).click()
    await expect.element(page.getByText('nothing yet')).toBeVisible()
    await expect.poll(() => began.length).toBeGreaterThan(0)
    // The ring's pieces, the glyph, the two lines, each at most as often as the page was laid out
    // for them. On a slow machine nothing may run for a moment between two of those: it has come
    // in once nothing more begins.
    const more = async () => {
      const before = began.length
      await new Promise((done) => setTimeout(done, 300))
      return began.length - before
    }
    await expect.poll(more, { timeout: 10_000 }).toBe(0)
    expect(document.getAnimations().filter((one) => one.playState === 'running')).toEqual([])
  } finally {
    document.removeEventListener('animationstart', hear, true)
  }
})

it('has no picture where it is low, and one where it is not', async () => {
  const picture = () => {
    const box = document.querySelector('[data-testid="room"] svg')!.getBoundingClientRect()
    return box.height > 0
  }
  const low = await render(<Page height={150} />)
  await page.getByRole('button', { name: 'open' }).click()
  await expect.element(page.getByText('nothing yet')).toBeVisible()
  expect(picture()).toBe(false)
  await low.unmount()
  await render(<Page height={320} />)
  await page.getByRole('button', { name: 'open' }).click()
  await expect.element(page.getByText('nothing yet')).toBeVisible()
  await expect.poll(picture).toBe(true)
})
