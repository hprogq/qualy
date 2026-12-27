import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { commands, page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Folio, FolioSheet } from '@qualy/ui/folio'
import { UiProvider } from '@qualy/ui/provider'
import { PageBox } from '@qualy/web-runtime/page-box'
import '../src/app.css'

// Going from one page to the next at a desk: the page is there with the press,
// and the edge between its contents and its sheet goes over from where the one
// before had it (@qualy/ui, use-page-edge.ts).

/** contents of names alone, contents with figures beside them, and a page that has none */
const PAGES = ['names', 'figures', 'plain'] as const
type Page = (typeof PAGES)[number]

const pressed = vi.fn()

function Pages({ first }: { first: Page }) {
  const [open, setOpen] = useState<Page>(first)
  return (
    <UiProvider scheme="light">
      <nav>
        {PAGES.map((name) => (
          <button key={name} type="button" onClick={() => setOpen(name)}>
            {name}
          </button>
        ))}
      </nav>
      <div style={{ display: 'flex', width: 1100, height: 500 }}>
        <PageBox key={open}>
          <Folio
            {...(open === 'figures' ? { wide: true } : {})}
            {...(open === 'plain' ? {} : { contents: <p>contents</p> })}
          >
            <FolioSheet label={open}>
              <button type="button" onClick={pressed}>
                on {open}
              </button>
            </FolioSheet>
          </Folio>
        </PageBox>
      </div>
    </UiProvider>
  )
}

const box = (part: string) =>
  document.querySelector(`[data-slot="folio-${part}"]`)!.getBoundingClientRect()
/** the edge, and that it is one: the contents end where the sheet begins */
const edge = () => {
  const [contents, sheet] = [box('contents'), box('sheet')]
  expect(contents.right).toBeCloseTo(sheet.left, 1)
  return contents.width
}
const way = () =>
  document
    .getAnimations()
    .find(
      ({ effect }) =>
        effect instanceof KeyframeEffect &&
        Object.keys(effect.getKeyframes()[0] ?? {}).includes('--q-page-edge'),
    )
/** held still so far along, for what is on screen then to be looked at */
const holdAt = (ms: number) => {
  const moves = way()!
  moves.pause()
  moves.currentTime = ms
  return moves
}
const go = async (name: Page) => {
  document.querySelectorAll<HTMLElement>('nav button')[PAGES.indexOf(name)]!.click()
  await expect.element(page.getByRole('button', { name: `on ${name}` })).toBeInTheDocument()
}

beforeEach(async () => {
  await page.viewport(1280, 800)
  await commands.emulateMedia({ reducedMotion: 'no-preference' })
})
afterEach(async () => {
  vi.restoreAllMocks()
  pressed.mockClear()
  await commands.emulateMedia({ reducedMotion: 'reduce' })
})

describe('the edge between the contents of a page and its sheet', () => {
  it('goes over from where it was on the page before, and is one edge all the way', async () => {
    await render(<Pages first="figures" />)
    expect(edge()).toBe(296)
    await go('names')
    expect(way()).toBeDefined()
    holdAt(0)
    expect(edge()).toBeCloseTo(296, 1)
    holdAt(60)
    const between = edge()
    expect(between).toBeGreaterThan(264)
    expect(between).toBeLessThan(296)
    holdAt(140)
    expect(edge()).toBeLessThan(between)
    holdAt(0).finish()
    await vi.waitFor(() => expect(way()).toBeUndefined())
    expect(edge()).toBe(264)
    // nothing is left on the page of what moved it
    for (const part of ['contents', 'sheet'])
      expect(
        document.querySelector(`[data-slot="folio-${part}"]`)!.getAttribute('style') ?? '',
      ).toBe('')
  })

  it('reaches the far side of the paper however it comes over', async () => {
    await render(<Pages first="names" />)
    const far = box('sheet').right
    await go('figures')
    holdAt(0)
    expect(edge()).toBeCloseTo(264, 1)
    // the sheet lies thirty-two short of it, and covers that as well
    expect(far - box('sheet').right).toBeCloseTo(32, 1)
    const { boxShadow } = getComputedStyle(document.querySelector('[data-slot="folio-sheet"]')!)
    expect(boxShadow).toContain('32px 0px 0px 0px')
  })

  it('begins where it has got to, for a reader who goes on before it is there', async () => {
    await render(<Pages first="figures" />)
    await go('names')
    holdAt(60)
    const between = edge()
    await go('figures')
    holdAt(0)
    expect(edge()).toBeCloseTo(between, 1)
  })

  it('is where it belongs at once where there is no way for it to go', async () => {
    await render(<Pages first="plain" />)
    // contents that were not there before come with their page
    await go('names')
    expect(way()).toBeUndefined()
    expect(edge()).toBe(264)
    await go('plain')
    await commands.emulateMedia({ reducedMotion: 'reduce' })
    await go('figures')
    await go('names')
    expect(way()).toBeUndefined()
    expect(edge()).toBe(264)
  })

  it('takes no picture of the page, which is pressed while it moves', async () => {
    const pictures = vi.spyOn(document, 'startViewTransition')
    await render(<Pages first="figures" />)
    await go('names')
    holdAt(30)
    await page.getByRole('button', { name: 'on names' }).click()
    expect(pressed).toHaveBeenCalledOnce()
    expect(pictures).not.toHaveBeenCalled()
  })
})
