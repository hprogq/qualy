import { startTransition, useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { commands, page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { AtWidth } from '@qualy/ui/at-width'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import { UiProvider } from '@qualy/ui/provider'
import { PageTransition } from '@qualy/web-runtime/page-transition'
import '../src/app.css'

// Going from one page to the next: one picture of each, and the edge between
// the contents of a page and its sheet, which is not in one place on every one.

const Sheet = ({ children }: { children: ReactNode }) => (
  <FolioSheet>
    <FolioBody>{children}</FolioBody>
  </FolioSheet>
)
const Beside = ({ name, wide }: { name: string; wide?: boolean }) => (
  <Folio opened="" label={name} contents={name} {...(wide === undefined ? {} : { wide })}>
    <Sheet>{name}</Sheet>
  </Folio>
)

/** a page that puts itself in the place of its outline when it is told to */
function Outlined() {
  const [here, setHere] = useState(false)
  return here ? (
    <Beside key="page" name="there" />
  ) : (
    <>
      <button type="button" onClick={() => setHere(true)}>
        answer
      </button>
      <Beside key="outline" name="outline" />
    </>
  )
}

const PAGES = {
  wide: <Beside name="wide" wide />,
  narrow: <Beside name="narrow" />,
  outlined: <Outlined />,
  // no box of its own at the outermost, as a page has that is another in the hand
  shaped: (
    <>
      <AtWidth below={768}>in the hand</AtWidth>
      <AtWidth from={768}>
        <Beside name="shaped" wide />
      </AtWidth>
    </>
  ),
  alone: (
    <Folio opened="" label="alone">
      <Sheet>alone</Sheet>
    </Folio>
  ),
  long: <div style={{ height: 2400, flexShrink: 0 }}>long</div>,
} as const
type Name = keyof typeof PAGES

function Site({ first }: { first: Name }) {
  const [at, setAt] = useState(first)
  return (
    <UiProvider scheme="light">
      {(Object.keys(PAGES) as Name[]).map((name) => (
        <button key={name} type="button" onClick={() => startTransition(() => setAt(name))}>
          {`to ${name}`}
        </button>
      ))}
      <div
        data-testid="room"
        style={{
          display: 'flex',
          flexDirection: 'column',
          height: 480,
          width: 1200,
          overflow: 'auto',
        }}
      >
        <PageTransition key={at}>{PAGES[at]}</PageTransition>
      </div>
    </UiProvider>
  )
}

const html = document.documentElement
const looks = (picture: string) => getComputedStyle(html, `::view-transition-${picture}`)
const along = (transform: string) => new DOMMatrix(transform === 'none' ? '' : transform)
/** where the page that is there has its edge, as it is drawn */
const edge = () => {
  const [sheet] = document.querySelectorAll('[data-slot="folio-sheet"]')
  return sheet!.getBoundingClientRect().left - sheet!.parentElement!.getBoundingClientRect().left
}
/** where the picture of the one that leaves has it */
const edgeBefore = () => {
  const group = along(looks('group(qualy-sheet)').transform)
  const { left } = document.querySelector('[data-slot="page"]')!.getBoundingClientRect()
  return group.e + along(looks('old(qualy-sheet)').transform).e - left
}

/** goes to a page, and holds the crossing where a test wants to look at it */
const cross = async (to: Name) => {
  const before = new Set(document.getAnimations())
  const real = document.startViewTransition.bind(document)
  const begun = new Promise<ViewTransition>((resolve, reject) => {
    vi.spyOn(document, 'startViewTransition').mockImplementationOnce((given) => {
      const crossing = real(given)
      // after whoever else waits for the pictures
      void crossing.ready.then(() => setTimeout(() => resolve(crossing)), reject)
      return crossing
    })
  })
  await page.getByRole('button', { name: `to ${to}` }).click()
  const crossing = await begun
  // Of this crossing only: what the last one left behind stays as it is. And one
  // that is held past its end is not told of by the document any more.
  const all = new Set<Animation>()
  const gather = () => {
    for (const one of document.getAnimations()) if (!before.has(one)) all.add(one)
    return all
  }
  const at = (ms: number) => {
    for (const one of gather()) {
      one.pause()
      one.currentTime = ms
    }
  }
  at(0)
  return {
    at,
    over: async () => {
      for (const one of gather()) one.finish()
      await crossing.finished
    },
  }
}

/** the parts of a page that are set going while a test runs */
let moved: Animation[]

describe('one page in the place of another', () => {
  beforeEach(async () => {
    moved = []
    const real = Element.prototype.animate
    vi.spyOn(Element.prototype, 'animate').mockImplementation(function (this: Element, ...given) {
      const one = real.apply(this, given)
      if ((one.effect as KeyframeEffect).getKeyframes().some(({ transform }) => transform))
        moved.push(one)
      return one
    })
    await page.viewport(1280, 800)
    await commands.emulateMedia({ reducedMotion: 'no-preference' })
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    await commands.emulateMedia({ reducedMotion: 'reduce' })
  })

  it('takes the edge of the contents over to where it has it, the one before along with it', async () => {
    await render(<Site first="wide" />)
    expect(edge()).toBe(296)
    const { at, over } = await cross('narrow')
    // it begins where the page before had it
    expect(edge()).toBeCloseTo(296, 0)
    const way: number[] = []
    for (const ms of [0, 40, 90, 150, 215]) {
      at(ms)
      way.push(edge())
      // one edge, and not one of each
      expect(edgeBefore()).toBeCloseTo(edge(), 0)
    }
    expect(way).toEqual([...way].sort((a, b) => b - a))
    expect(new Set(way.map(Math.round)).size).toBeGreaterThan(3)
    // the far side of the sheet is where it was all along
    const sheet = document.querySelector('[data-slot="folio-sheet"]')!
    at(40)
    expect(sheet.getBoundingClientRect().right).toBeCloseTo(
      sheet.parentElement!.getBoundingClientRect().right,
      0,
    )
    await over()
    expect(edge()).toBe(264)
  })

  it('goes on from where the edge is when the page takes the place of its outline', async () => {
    await render(<Site first="wide" />)
    const { at, over } = await cross('outlined')
    at(60)
    const held = edge()
    expect(held).toBeGreaterThan(265)
    expect(held).toBeLessThan(295)
    // the crossing lasts through it: only the page that leaves is taken apart
    document
      .querySelectorAll('button')
      .forEach((key) => key.textContent === 'answer' && key.click())
    await expect.poll(() => document.querySelector('[aria-label="there"]')).not.toBeNull()
    at(60)
    expect(edge()).toBeCloseTo(held, 0)
    expect(edgeBefore()).toBeCloseTo(held, 0)
    await over()
    expect(edge()).toBe(264)
  })

  it('sets everything out at one moment', async () => {
    await render(<Site first="wide" />)
    await page.getByRole('button', { name: 'to narrow' }).click()
    // the two parts of each page
    await expect.poll(() => moved.length).toBe(4)
    await Promise.all(moved.map((one) => one.ready))
    await expect.poll(() => new Set(moved.map((one) => one.startTime)).size).toBe(1)
    await expect.poll(edge).toBe(264)
  })

  it('has a picture of a page that begins with no box of its own', async () => {
    await render(<Site first="shaped" />)
    const { at, over } = await cross('narrow')
    at(90)
    // under one name, the one page letting go of the place the other takes
    const pictures = document
      .getAnimations()
      .map((one) => (one.effect as KeyframeEffect).pseudoElement ?? '')
      .filter((one) => /\(qualy-page/.test(one))
    expect([...new Set(pictures)].sort()).toEqual([
      '::view-transition-new(qualy-page)',
      '::view-transition-old(qualy-page)',
    ])
    for (const picture of ['old(qualy-page)', 'new(qualy-page)', 'old(qualy-sheet)'])
      expect(Number.parseFloat(looks(picture).height), picture).toBeCloseTo(480, 0)
    // cut at its corners as the paper is that it lies on
    expect(looks('image-pair(qualy-page)').borderTopRightRadius).toBe('15px')
    await over()
  })

  it('leaves each of the two where it is on the screen, however far down it was read', async () => {
    await render(<Site first="long" />)
    const room = page.getByTestId('room').element()
    room.scrollTop = 900
    const { top } = room.getBoundingClientRect()
    const { at, over } = await cross('narrow')
    // the page that comes begins at its top
    expect(document.querySelector('[data-slot="page"]')!.getBoundingClientRect().top).toBe(top)
    for (const ms of [0, 90, 170]) {
      at(ms)
      const group = along(looks('group(qualy-page)').transform).f
      const before = looks('old(qualy-page)')
      expect(group).toBeCloseTo(top, 0)
      expect(group + Number.parseFloat(before.translate.split(' ')[1]!)).toBeCloseTo(top - 900, 0)
      // and as large as it was
      expect([before.width, before.height].map(Number.parseFloat)).toEqual([room.clientWidth, 2400])
    }
    await over()
  })

  it('begins each crossing afresh, whatever the last one moved', async () => {
    await render(<Site first="wide" />)
    await (await cross('narrow')).over()
    moved = []
    // its edge is where the one before has it
    const next = await cross('outlined')
    expect(moved).toHaveLength(0)
    expect([edge(), Math.round(edgeBefore())]).toEqual([264, 264])
    await next.over()
    await (await cross('long')).over()
    page.getByTestId('room').element().scrollTop = 900
    await (await cross('narrow')).over()
    const last = await cross('alone')
    expect(looks('old(qualy-page)').translate).toBe('0px')
    await last.over()
  })

  it('leaves the edge where it is for contents that come or go', async () => {
    await render(<Site first="alone" />)
    const coming = await cross('narrow')
    expect(edge()).toBe(264)
    await coming.over()
    const going = await cross('alone')
    expect(edge()).toBe(0)
    await going.over()
    expect(moved).toHaveLength(0)
  })

  it('moves nothing for a reader who asked for less motion', async () => {
    await commands.emulateMedia({ reducedMotion: 'reduce' })
    await render(<Site first="wide" />)
    await page.getByRole('button', { name: 'to narrow' }).click()
    await expect.poll(edge).toBe(264)
    expect(moved).toHaveLength(0)
  })
})
