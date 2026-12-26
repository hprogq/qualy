import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import { hydrateRoot } from 'react-dom/client'
import { UsersIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Nothing, type NothingState } from '@qualy/ui/nothing'
import { UiProvider } from '@qualy/ui/provider'
import { commands, page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import '../src/app.css'

// A list with nothing in it. What kind of nothing it is is told by what stands
// in the ring, and it comes in only where the page was there before it.

const of = (state: NothingState) => page.getByTestId(state)
const pieces = (state: NothingState) =>
  [...of(state).element().querySelectorAll('[data-slot="ring"] [data-tone]')].map((one) =>
    one.getAttribute('data-tone'),
  )
const animations = (element: Element) =>
  element.getAnimations({ subtree: true }).filter((one) => one instanceof CSSAnimation)

describe('a list with nothing in it', () => {
  it('draws whole only what is all dealt with', async () => {
    await render(
      <>
        {(['none', 'narrowed', 'clear', 'shut'] as const).map((state) => (
          <Nothing key={state} data-testid={state} state={state} icon={UsersIcon} title={state} />
        ))}
      </>,
    )
    await expect.element(of('none')).toBeVisible()
    expect(pieces('clear')).toEqual(['settled'])
    for (const state of ['none', 'narrowed', 'shut'] as const) {
      expect(new Set(pieces(state))).toEqual(new Set(['faint']))
      // what would be here, or how it was asked for, stands in the middle of it
      const [ring, glyph] = ['[data-slot="ring"]', '.lucide'].map((one) =>
        of(state).element().querySelector(one)!.getBoundingClientRect(),
      )
      expect(glyph!.left + glyph!.width / 2).toBeCloseTo(ring!.left + ring!.width / 2, 0)
      expect(glyph!.top + glyph!.height / 2).toBeCloseTo(ring!.top + ring!.height / 2, 0)
    }
    // with nothing more to say it says nothing more
    expect(of('none').element().querySelectorAll('p')).toHaveLength(1)
  })

  it('says what comes next, and holds the one thing to do about it', async () => {
    await page.viewport(390, 700)
    await render(
      <UiProvider scheme="light">
        <Nothing data-testid="none" title="No people yet" says="Add them by unit or by name">
          <Button>Add people</Button>
        </Nothing>
      </UiProvider>,
    )
    await expect.element(of('none').getByRole('button', { name: 'Add people' })).toBeVisible()
    await expect.element(of('none').getByText('Add them by unit or by name')).toBeVisible()
    expect(document.documentElement.scrollWidth).toBe(390)
  })
})

describe('its entrance', () => {
  beforeAll(() => commands.emulateMedia({ reducedMotion: 'no-preference' }))
  afterAll(() => commands.emulateMedia({ reducedMotion: 'reduce' }))

  it('is for a page that is there already, and none with the first screen', async () => {
    const drawn = <Nothing data-testid="clear" state="clear" title="All done" says="More later" />
    const host = document.createElement('div')
    document.body.append(host)
    host.innerHTML = renderToString(drawn)
    const errors: unknown[] = []
    const root = hydrateRoot(host, drawn, { onRecoverableError: (error) => errors.push(error) })
    try {
      await new Promise((settle) => setTimeout(settle, 60))
      expect(animations(host)).toHaveLength(0)
      expect(errors).toEqual([])
    } finally {
      root.unmount()
      host.remove()
    }
    await render(drawn)
    const later = of('clear').element()
    expect(animations(later).length).toBeGreaterThan(2)
    await Promise.all(animations(later).map((one) => one.finished))
    // and it ends as the still one is
    expect(getComputedStyle(later.querySelector('[data-tone]')!).strokeDashoffset).toBe('0px')
  })
})
