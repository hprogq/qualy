import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogTitle } from '@qualy/ui/dialog'
import { FolioRise } from '@qualy/ui/folio'
import { Input } from '@qualy/ui/input'
import { UiProvider } from '@qualy/ui/provider'
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetTitle } from '@qualy/ui/sheet'
import '../src/app.css'

// The keyboard of a phone lies over the window and tells nothing in it. A browser
// for a desk has none, so what one would do is said here: how much of the window can
// be seen while it is up, and how far the browser has pushed the window by itself.

const KEYS = 260
const styles = stylex.create({ tall: { height: '91dvh' } })
let seen: { height: number | null; top: number }

/** the keyboard comes, or goes; `top` is how far the browser has pushed the window up */
const keyboard = async (up: boolean, top = 0) => {
  seen = { height: up ? window.innerHeight - KEYS : null, top }
  window.visualViewport!.dispatchEvent(new Event('resize'))
  await new Promise((done) => setTimeout(done, 420))
}

beforeEach(() => {
  seen = { height: null, top: 0 }
  const view = window.visualViewport!
  Object.defineProperty(view, 'height', {
    configurable: true,
    get: () => seen.height ?? window.innerHeight,
  })
  Object.defineProperty(view, 'offsetTop', { configurable: true, get: () => seen.top })
})
afterEach(() => {
  const view = window.visualViewport!
  Reflect.deleteProperty(view, 'height')
  Reflect.deleteProperty(view, 'offsetTop')
  vi.restoreAllMocks()
})

const FIELDS = ['type', 'unit', 'name', 'number', 'address', 'note']
const Fields = () =>
  FIELDS.map((name) => (
    <label key={name} style={{ display: 'block', height: 96 }}>
      {name}
      <Input aria-label={name} />
    </label>
  ))

function Below({ onClose }: { onClose?: () => void }) {
  return (
    <UiProvider scheme="light">
      <Sheet open onOpenChange={() => onClose?.()}>
        <SheetContent side="bottom" xstyle={styles.tall}>
          <SheetTitle>somebody new</SheetTitle>
          <SheetBody>
            <Fields />
          </SheetBody>
          <SheetFooter>
            <button type="button">add</button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
      <input aria-label="on the page" />
    </UiProvider>
  )
}

const boxOf = (name: string) =>
  page.getByRole('textbox', { name, exact: true }).element().getBoundingClientRect()
const title = () =>
  page.getByRole('heading', { name: 'somebody new' }).element().getBoundingClientRect()
const key = () => page.getByRole('button', { name: 'add' }).element().getBoundingClientRect()
const said = () => document.documentElement.style.cssText

/** the name, the field and the key all stand between what is out of sight above and the keyboard */
const inSight = (name: string) => {
  const low = seen.top + (seen.height ?? window.innerHeight)
  expect(title().top, 'the name of the window').toBeGreaterThanOrEqual(seen.top)
  expect(key().bottom, 'its key').toBeLessThanOrEqual(low)
  expect(boxOf(name).top, name).toBeGreaterThanOrEqual(title().bottom)
  expect(boxOf(name).bottom, name).toBeLessThanOrEqual(key().top)
}

describe('a window gives the keyboard its room', () => {
  it('from below: all of it stands over the keyboard, with the field that is written in', async () => {
    await render(<Below />)
    const whole = title().top
    for (const name of ['address', 'type', 'note']) {
      await page.getByRole('textbox', { name, exact: true }).click()
      await keyboard(true)
      inSight(name)
    }
    // and it takes the room again
    ;(document.activeElement as HTMLElement).blur()
    await keyboard(false)
    expect(said()).not.toContain('--q-seen')
    expect(title().top).toBeCloseTo(whole, 0)
    expect(key().bottom).toBeGreaterThan(window.innerHeight - KEYS)
  })

  it('from below: its ground goes on behind the keyboard', async () => {
    await render(<Below />)
    await page.getByRole('textbox', { name: 'unit' }).click()
    await keyboard(true)
    expect(page.getByRole('dialog').element().getBoundingClientRect().bottom).toBeCloseTo(
      window.innerHeight,
      0,
    )
  })

  it('goes where the browser has pushed the window to', async () => {
    await render(<Below />)
    await page.getByRole('textbox', { name: 'note' }).click()
    await keyboard(true, 180)
    inSight('note')
    await keyboard(true, KEYS)
    inSight('note')
  })

  it('in the middle: it stands in the middle of what is left', async () => {
    await render(
      <UiProvider scheme="light">
        <Dialog open onOpenChange={() => {}}>
          <DialogContent>
            <DialogTitle>somebody new</DialogTitle>
            <DialogBody>
              <Fields />
            </DialogBody>
            <DialogFooter>
              <button type="button">add</button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </UiProvider>,
    )
    await page.getByRole('textbox', { name: 'note' }).click()
    await keyboard(true)
    inSight('note')
  })

  it('leaves the field that looks through its lines where it is', async () => {
    const Units = () => {
      const [sought, setSought] = useState('')
      return (
        <FolioRise
          open
          lines
          title="units"
          tools={
            <Input
              type="search"
              aria-label="unit"
              value={sought}
              onChange={(event) => setSought(event.target.value)}
            />
          }
          onClose={() => {}}
        >
          {Array.from({ length: 40 }, (_, at) => (
            <p key={at} style={{ height: 46 }}>
              unit {at}
            </p>
          ))}
        </FolioRise>
      )
    }
    await render(
      <UiProvider scheme="light">
        <Units />
      </UiProvider>,
    )
    const field = page.getByRole('searchbox', { name: 'unit' })
    await field.click()
    await keyboard(true)
    const lines = page.getByText('unit 0', { exact: true }).element().parentElement!
    lines.scrollTop = 400
    expect(field.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
      lines.getBoundingClientRect().top,
    )
    expect(lines.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight)
    // the last of them can be reached over the keyboard
    lines.scrollTop = lines.scrollHeight
    expect(
      page.getByText('unit 39', { exact: true }).element().getBoundingClientRect().bottom,
    ).toBeLessThanOrEqual(window.innerHeight - KEYS)
  })

  it('says nothing for what is not written, nor for a seam of the browser', async () => {
    await render(<Below />)
    ;(page.getByRole('button', { name: 'add' }).element() as HTMLElement).focus()
    await keyboard(true)
    expect(said()).not.toContain('--q-seen')
    // Safari is known to keep 24 pixels to itself once the keyboard has gone
    await page.getByRole('textbox', { name: 'name' }).click()
    seen = { height: window.innerHeight - 24, top: 0 }
    window.visualViewport!.dispatchEvent(new Event('resize'))
    expect(said()).not.toContain('--q-seen')
  })

  it('keeps the room while the focus passes from one field to the next', async () => {
    await render(<Below />)
    await page.getByRole('textbox', { name: 'name' }).click()
    await keyboard(true)
    const held: string[] = []
    const watch = new MutationObserver(() => held.push(said()))
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
    ;(document.activeElement as HTMLElement).blur()
    await new Promise((done) => setTimeout(done, 30))
    ;(page.getByRole('textbox', { name: 'number' }).element() as HTMLElement).focus()
    await new Promise((done) => setTimeout(done, 200))
    watch.disconnect()
    expect(held).toEqual([])
  })
})

// An iPhone has the field in the middle of what is left, by pushing up all of the
// window, for every focus that does not say otherwise.
describe('on an iPhone', () => {
  let asked: { name: string | null; still: boolean }[]
  let own: typeof HTMLElement.prototype.focus

  beforeEach(() => {
    asked = []
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('iPhone')
    own = HTMLElement.prototype.focus
    HTMLElement.prototype.focus = function focus(options?: FocusOptions) {
      asked.push({ name: this.getAttribute('aria-label'), still: options?.preventScroll === true })
      own.call(this, options)
    }
  })
  afterEach(() => {
    HTMLElement.prototype.focus = own
  })

  const field = (name: string) =>
    page.getByRole('textbox', { name, exact: true }).element() as HTMLInputElement

  it('a field of a window takes the focus without the window being pushed up', async () => {
    await render(<Below />)
    asked = []
    field('number').focus()
    expect(asked).toEqual([{ name: 'number', still: true }])
    // what stands on the page is brought into view by the browser, as anywhere
    asked = []
    ;(document.querySelector('[aria-label="on the page"]') as HTMLElement).focus()
    expect(asked).toEqual([{ name: 'on the page', still: false }])
  })

  it('also by a tap, which is a press like any other to the page', async () => {
    const pressed = vi.fn()
    await render(<Below />)
    const target = field('unit')
    target.addEventListener('click', pressed)
    const { left, top, width, height } = target.getBoundingClientRect()
    const touch = (moved = 0) =>
      new Touch({
        identifier: 1,
        target,
        clientX: left + width / 2,
        clientY: top + height / 2 + moved,
      })
    const tap = (moved = 0) => {
      const [first, last] = [touch(), touch(moved)]
      target.dispatchEvent(
        new TouchEvent('touchstart', { bubbles: true, touches: [first], changedTouches: [first] }),
      )
      const end = new TouchEvent('touchend', {
        bubbles: true,
        cancelable: true,
        touches: [],
        changedTouches: [last],
      })
      target.dispatchEvent(end)
      return end.defaultPrevented
    }
    asked = []
    // a finger that scrolls the window is no tap
    expect(tap(40)).toBe(false)
    expect(asked).toEqual([])
    expect(tap()).toBe(true)
    expect(document.activeElement).toBe(target)
    expect(asked).toEqual([{ name: 'unit', still: true }])
    expect(pressed).toHaveBeenCalledOnce()
    // the next one is the browser's: it sets the caret
    expect(tap()).toBe(false)
  })

  it('also by the arrows of the keyboard, and the page hears of it in order', async () => {
    const heard: string[] = []
    await render(
      <UiProvider scheme="light">
        <Dialog open onOpenChange={() => {}}>
          <DialogContent>
            <DialogTitle>somebody new</DialogTitle>
            {['first', 'second'].map((name) => (
              <Input
                key={name}
                aria-label={name}
                onFocus={() => heard.push(`${name} has it`)}
                onBlur={() => heard.push(`${name} lost it`)}
              />
            ))}
          </DialogContent>
        </Dialog>
      </UiProvider>,
    )
    await page.getByRole('textbox', { name: 'first' }).click()
    asked = []
    heard.length = 0
    // the browser gives it, as it does for the arrows
    await userEvent.keyboard('{Tab}')
    expect(document.activeElement).toBe(field('second'))
    expect(asked).toEqual([{ name: 'second', still: true }])
    expect(heard).toEqual(['first lost it', 'second has it'])
  })
})
