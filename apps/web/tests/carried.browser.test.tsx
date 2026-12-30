import { useRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { commands, page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { UiProvider } from '@qualy/ui/provider'
import { useCarried } from '@qualy/ui/use-carried'
import '../src/app.css'

// A thing that stands on two pages goes from its place on the one to its place
// on the other (@qualy/ui, use-carried.ts).

const told = vi.fn()

/** where it stands on each page, how large, and how much of that it takes itself */
const PLACES = {
  front: { left: 300, top: 120, size: 200, share: 1 },
  side: { left: 800, top: 60, size: 120, share: 0.8 },
  folded: { left: 0, top: 0, size: 0, share: 1 },
} as const
type Place = keyof typeof PLACES

function Thing({ name, place }: { name: string; place: Place }) {
  const thing = useRef<HTMLDivElement>(null)
  const { left, top, size, share } = PLACES[place]
  useCarried(name, thing, { share, onCarried: told })
  return (
    <div
      ref={thing}
      data-testid="thing"
      style={{ position: 'absolute', left, top, width: size, height: size }}
    />
  )
}

function Pages({ first, other = 'thing' }: { first: Place; other?: string }) {
  const [open, setOpen] = useState<Place | 'none'>(first)
  return (
    <UiProvider scheme="light">
      {(['front', 'side', 'folded', 'none'] as const).map((name) => (
        <button key={name} type="button" onClick={() => setOpen(name)}>
          {name}
        </button>
      ))}
      {open !== 'none' && <Thing key={open} name={open === first ? 'thing' : other} place={open} />}
    </UiProvider>
  )
}

const thing = () => document.querySelector<HTMLElement>('[data-testid="thing"]')!
const way = () => thing().getAnimations()[0]
/** the middle of what is carried, and how far across it goes */
const spot = (place: Place) => {
  const { left, top, width } = thing().getBoundingClientRect()
  return [left + width / 2, top + width / 2, width * PLACES[place].share].map(
    (length) => Math.round(length * 10) / 10,
  )
}
const go = async (name: Place | 'none') => {
  page
    .getByRole('button', { name })
    .element()
    .dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await new Promise(requestAnimationFrame)
}
const holdAt = (ms: number) => {
  const moves = way()!
  moves.pause()
  moves.currentTime = ms
}

beforeEach(async () => {
  await page.viewport(1280, 800)
  await commands.emulateMedia({ reducedMotion: 'no-preference' })
})
afterEach(async () => {
  told.mockClear()
  await commands.emulateMedia({ reducedMotion: 'reduce' })
})

describe('something taken along to another page', () => {
  it('goes from where it was to where it belongs, as large as it was there', async () => {
    await render(<Pages first="front" />)
    // it was nowhere before
    expect(way()).toBeUndefined()
    expect(told).not.toHaveBeenCalled()
    await go('side')
    expect(told).toHaveBeenCalledExactlyOnceWith(way())
    holdAt(0)
    expect(spot('side')).toEqual([400, 220, 200])
    holdAt(150)
    const [x] = spot('side')
    expect(x).toBeGreaterThan(400)
    expect(x).toBeLessThan(860)
    way()!.finish()
    await vi.waitFor(() => expect(way()).toBeUndefined())
    expect(spot('side')).toEqual([860, 120, 96])
    expect(thing().style.transform).toBe('')
  })

  it('goes on from where it has got to, for a reader who goes back before it is there', async () => {
    await render(<Pages first="front" />)
    await go('side')
    holdAt(120)
    const between = spot('side')
    await go('front')
    holdAt(0)
    const back = spot('front')
    for (const [at, length] of between.entries()) expect(back[at]).toBeCloseTo(length, 0)
  })

  it('is simply there where it was not on the page before, or was not to be seen', async () => {
    const other = await render(<Pages first="front" other="another" />)
    await go('side')
    expect(way()).toBeUndefined()
    await other.unmount()
    const hidden = await render(<Pages first="folded" />)
    await go('side')
    expect(way()).toBeUndefined()
    await hidden.unmount()
    // and where another page was open in between
    await render(<Pages first="front" />)
    await go('none')
    await go('side')
    expect(way()).toBeUndefined()
    expect(told).not.toHaveBeenCalled()
  })

  it('moves for nobody who asks for less of that', async () => {
    await commands.emulateMedia({ reducedMotion: 'reduce' })
    await render(<Pages first="front" />)
    await go('side')
    expect(way()).toBeUndefined()
  })
})
