import { type ReactNode, useLayoutEffect, useState } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { render } from 'vitest-browser-react'
import { commands, page, userEvent } from 'vitest/browser'
import { layoutComponents } from 'virtual:qualy/plugins'
import { bootLayoutPreferences } from '@qualy/ui/layout-preference-spec'
import { UiProvider } from '@qualy/ui/provider'
import { openFromSheaf, Sheaf, type SheafShape } from '@qualy/ui/sheaf'
import { SheafOpening } from '@qualy/ui/sheaf/opening'
import { emptyManifest, fakeClient, renderScreen } from './support/harness.tsx'
import '../src/app.css'

// A page on several sheets of paper: where they lie whatever the window is, and
// what becomes of the front one when another page takes the place of this.

const root = document.documentElement
const ENTRANCE = 'data-document-entrance'
const AppShell = (await layoutComponents['app-shell/v1']!()).default

const show = (what: ReactNode) => render(<UiProvider scheme="light">{what}</UiProvider>)
const box = (node: Element) => node.getBoundingClientRect()
const scene = () => document.querySelector<HTMLElement>('[data-sheaf] [aria-hidden]')!
/** the sheets on the screen, the front one first and then each behind the one before it */
const sheets = () =>
  [...scene().children]
    .filter((sheet) => sheet.querySelector(':scope > :not([data-light-line])') === null)
    .filter((sheet) => sheet.getClientRects().length > 0)
    .toReversed()
    .map(box)
const frame = () => new Promise((drawn) => requestAnimationFrame(drawn))

beforeAll(() => bootLayoutPreferences(root))
afterEach(async () => {
  root.removeAttribute(ENTRANCE)
  await page.viewport(1280, 800)
})

const written = (shape: SheafShape = 'narrow') => (
  <Sheaf shape={shape} foot={<p>at the foot</p>}>
    <p>something to be answered</p>
  </Sheaf>
)

describe('several sheets of paper', () => {
  it.each([
    { shape: 'narrow', width: 1728, height: 939, many: 5 },
    { shape: 'narrow', width: 1024, height: 700, many: 5 },
    { shape: 'narrow', width: 390, height: 844, many: 3 },
    { shape: 'wide', width: 1440, height: 900, many: 5 },
    { shape: 'wide', width: 390, height: 844, many: 3 },
  ] as const)(
    'have the front one under what is written, $shape at $width',
    async ({ shape, width, height, many }) => {
      await page.viewport(width, height)
      await show(written(shape))
      const [front, ...behind] = sheets()
      const main = box(document.querySelector('main')!)
      expect(Math.abs(front!.top - main.top)).toBeLessThanOrEqual(1)
      // a phone has its edges just out of sight
      expect(Math.abs(front!.left - main.left)).toBeLessThanOrEqual(1)
      expect(Math.abs(front!.right - main.right)).toBeLessThanOrEqual(1)
      expect(front!.bottom).toBe(height)
      expect(1 + behind.length).toBe(many)
      for (const [at, sheet] of behind.entries()) {
        const before = [front!, ...behind][at]!
        expect(sheet.top).toBeLessThan(before.top)
        // on a desk each is larger than the one before it; in a hand it looks out over it
        if (width > 768) expect(sheet.width).toBeGreaterThan(before.width)
        else expect(sheet.width).toBeLessThan(before.width)
      }
      expect(root.scrollWidth).toBe(width)
      expect(root.scrollHeight).toBe(height)
    },
  )

  it.each([
    { shape: 'narrow', width: 780, height: 1100 },
    { shape: 'narrow', width: 864, height: 760 },
    { shape: 'wide', width: 820, height: 1180 },
  ] as const)(
    'keep the edges of the two next to the front one in sight, $shape at $width',
    async ({ shape, width, height }) => {
      await page.viewport(width, height)
      await show(written(shape))
      const [front, next, second] = sheets()
      expect(front!.left - next!.left).toBeGreaterThan(8)
      expect(next!.left - second!.left).toBeGreaterThan(8)
      expect(second!.left).toBeGreaterThan(8)
      expect(width - second!.right).toBeGreaterThan(8)
    },
  )

  it('are laid by the stylesheet alone, as the window changes', async () => {
    await show(written())
    for (const [width, height] of [
      [1440, 900],
      [900, 620],
      [1600, 760],
      [500, 700],
      [1100, 880],
    ] as const) {
      await page.viewport(width, height)
      const [front] = sheets()
      const main = box(document.querySelector('main')!)
      expect([Math.round(front!.top), front!.bottom]).toEqual([Math.round(main.top), height])
    }
    // what the browser fills a growing window with is what they lie on
    expect(getComputedStyle(root).backgroundColor).toBe(getComputedStyle(scene()).backgroundColor)
  })

  it.each(['narrow', 'wide'] as const)(
    'are no reason to scroll while a page comes in on a %s one',
    async (shape) => {
      await commands.emulateMedia({ reducedMotion: 'no-preference' })
      try {
        root.setAttribute(ENTRANCE, 'narrow')
        await show(written(shape))
        const higher: number[] = []
        for (const until = performance.now() + 500; performance.now() < until; await frame())
          higher.push(root.scrollHeight - root.clientHeight)
        expect(Math.max(...higher)).toBe(0)
      } finally {
        await commands.emulateMedia({ reducedMotion: 'reduce' })
      }
    },
  )

  it('leave the wordmark where the pages of the application have it', async () => {
    const application = await renderScreen({
      client: fakeClient({
        app: { getManifest: { ...emptyManifest(), viewer: 'authenticated' } },
      }),
      routes: [{ path: '/', element: <AppShell />, children: [{ element: <p>in</p> }] }],
    })
    await expect.element(page.getByText('in', { exact: true })).toBeVisible()
    const there = box(document.querySelector('[data-brand-wordmark]')!)
    await application.unmount()
    await show(written())
    const here = box(document.querySelector('[data-sheaf] header svg')!)
    expect([here.left, here.width]).toEqual([there.left, there.width])
    expect(Math.abs(here.top - there.top)).toBeLessThanOrEqual(0.5)
  })

  it('keeps the answer in sight under something longer than the window', async () => {
    await page.viewport(1280, 600)
    await show(
      <Sheaf shape="wide" foot={<button type="button">agree</button>}>
        <p style={{ height: 1400 }}>terms</p>
      </Sheaf>,
    )
    const answer = () => box(page.getByRole('button', { name: 'agree' }).element())
    expect(root.scrollHeight).toBeGreaterThan(1400)
    expect(answer().bottom).toBeLessThan(600)
    window.scrollTo(0, 500)
    await frame()
    expect(answer().bottom).toBeLessThan(600)
    expect(sheets()[0]!.bottom).toBeGreaterThan(600)
  })
})

describe('with somebody at the page', () => {
  beforeAll(() => commands.emulateMedia({ reducedMotion: 'no-preference' }))
  afterAll(() => commands.emulateMedia({ reducedMotion: 'reduce' }))
  const said = (name: string) => Number(scene().style.getPropertyValue(name))
  // it goes on by the frame, and no further in one than in a twentieth of a
  // second: a machine that draws few of them takes longer over the same way
  const comes = { timeout: 8_000 }

  it('is lit where the pointer is, and has nothing running once that rests', async () => {
    await show(written())
    await userEvent.hover(page.getByText('something to be answered'))
    await expect.poll(() => said('--light-near'), comes).toBeGreaterThan(0.95)
    const at = box(page.getByText('something to be answered').element())
    const across = Number.parseFloat(scene().style.getPropertyValue('--light-x'))
    expect(across).toBeGreaterThanOrEqual(at.left)
    expect(across).toBeLessThanOrEqual(at.right)
    await expect
      .poll(async () => {
        const before = scene().getAttribute('style')
        await new Promise((passed) => setTimeout(passed, 120))
        return scene().getAttribute('style') === before
      }, comes)
      .toBe(true)
  })

  it('has its sheets back where they lie while something is waited for', async () => {
    const Waits = () => {
      const [waiting, setWaiting] = useState(false)
      return (
        <Sheaf waiting={waiting}>
          <button type="button" onClick={() => setWaiting(true)}>
            go
          </button>
        </Sheaf>
      )
    }
    await show(<Waits />)
    await userEvent.hover(page.getByRole('button', { name: 'go' }))
    await expect.poll(() => said('--light-near'), comes).toBeGreaterThan(0.95)
    await userEvent.click(page.getByRole('button', { name: 'go' }))
    await expect
      .poll(() => [said('--light-near'), said('--light-across') + 0], comes)
      .toEqual([0, 0])
  })

  /** one page after another, each taking the place of the one before it */
  function Pages({ shapes }: { shapes: readonly (SheafShape | null)[] }) {
    const [at, setAt] = useState(0)
    const next = () => setAt((was) => was + 1)
    const shape = shapes[at]
    return (
      <>
        <SheafOpening />
        {shape === null || shape === undefined ? (
          <main>
            <button type="button" onClick={next} style={{ height: 600, width: '100%' }}>
              application
            </button>
          </main>
        ) : (
          <Leaving key={at} shape={shape} onNext={next} />
        )}
      </>
    )
  }
  function Leaving({ shape, onNext }: { shape: SheafShape; onNext: () => void }) {
    useLayoutEffect(() => openFromSheaf, [])
    return (
      <Sheaf shape={shape}>
        <button type="button" onClick={onNext}>
          {shape}
        </button>
      </Sheaf>
    )
  }
  const opening = () => document.querySelector<HTMLElement>('[data-sheaf-opening]')!
  const display = () => getComputedStyle(opening()).display

  it('is what the next page comes out of, which can be used at once', async () => {
    await show(<Pages shapes={['wide', null, 'narrow', null]} />)
    expect(display()).toBe('none')
    for (const [leave, from] of [
      ['wide', 'wide'],
      ['narrow', 'narrow'],
    ] as const) {
      page
        .getByRole('button', { name: leave })
        .element()
        .dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await expect.poll(() => root.getAttribute(ENTRANCE)).toBe(from)
      expect(display()).toBe('block')
      // it begins where the sheet of the page before lay, and what was written on that goes
      // out over it
      expect(opening().textContent).toContain(leave)
      const parts = opening().getAnimations({ subtree: true })
      expect(parts.length).toBeGreaterThan(4)
      expect(parts.every(({ playState }) => playState === 'running')).toBe(true)
      const pressed = document.elementFromPoint(640, 300)
      expect(pressed?.textContent).toBe('application')
      // and then nothing of it is left
      await expect.poll(() => root.getAttribute(ENTRANCE), { timeout: 3_000 }).toBeNull()
      expect(display()).toBe('none')
      expect(opening().textContent).toBe('')
      await userEvent.click(page.getByRole('button', { name: 'application' }))
    }
  })

  it('plays again for a page that came out of a sheet itself', async () => {
    root.setAttribute(ENTRANCE, 'narrow')
    await show(<Pages shapes={['wide', null]} />)
    // whoever answers before that is over
    await frame()
    await userEvent.click(page.getByRole('button', { name: 'wide' }))
    await expect.poll(() => root.getAttribute(ENTRANCE)).toBe('wide')
    const [first] = opening().getAnimations()
    expect(first?.playState).toBe('running')
    expect(Number(first?.currentTime)).toBeLessThan(500)
  })
})

it('shows none of it to whoever asks for less motion', async () => {
  const Pages = () => {
    const [left, setLeft] = useState(false)
    return (
      <>
        <SheafOpening />
        {left ? <p>application</p> : <Leaving onNext={() => setLeft(true)} />}
      </>
    )
  }
  const Leaving = ({ onNext }: { onNext: () => void }) => {
    useLayoutEffect(() => openFromSheaf, [])
    return (
      <Sheaf>
        <button type="button" onClick={onNext}>
          leave
        </button>
      </Sheaf>
    )
  }
  await show(<Pages />)
  await userEvent.click(page.getByRole('button', { name: 'leave' }))
  await expect.element(page.getByText('application')).toBeVisible()
  expect(root.hasAttribute(ENTRANCE)).toBe(false)
  expect(getComputedStyle(document.querySelector('[data-sheaf-opening]')!).display).toBe('none')
})
