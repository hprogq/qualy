import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { useRef, useState } from 'react'
import { ContentsLine, ContentsList } from '@qualy/ui/folio'
import { UiProvider } from '@qualy/ui/provider'
import { Tabs, TabsList, TabsTrigger } from '@qualy/ui/tabs'
import { useSlidingMark } from '@qualy/ui/use-sliding-mark'
import { commands, page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import '../src/app.css'

// What marks the chosen one of several goes over to the next. It is worn by
// each of them by its own styles, so nothing of it depends on the way there.

const NAMES = ['First', 'Second', 'Third'] as const

function Both() {
  const [line, setLine] = useState<string>('First')
  const [tab, setTab] = useState<string>('First')
  return (
    <UiProvider scheme="light">
      <div style={{ width: 260, height: 300, display: 'flex', flexDirection: 'column' }}>
        <ContentsList label="Contents">
          {NAMES.map((name) => (
            <ContentsLine
              key={name}
              id={name}
              name={name}
              chosen={line === name}
              onPick={() => setLine(name)}
            />
          ))}
        </ContentsList>
      </div>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList aria-label="Views">
          {NAMES.map((name) => (
            <TabsTrigger key={name} value={name}>
              {name}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </UiProvider>
  )
}

/** lines that keep a distance from one another, and none from the edges of their list */
function Dressed() {
  const [chosen, choose] = useState<string>('First')
  const list = useRef<HTMLDivElement>(null)
  useSlidingMark(list, { chosen: '[data-on]' })
  return (
    <UiProvider scheme="light">
      <style>{`[data-dressed] > * { margin-block: 12px }
        [data-dressed] > :first-child { margin-block-start: 0 }
        [data-dressed] > :last-child { margin-block-end: 0 }`}</style>
      <div
        ref={list}
        data-dressed
        style={{
          position: 'relative',
          isolation: 'isolate',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {NAMES.map((name) => (
          <button
            key={name}
            type="button"
            data-on={chosen === name || undefined}
            onClick={() => choose(name)}
          >
            {name}
          </button>
        ))}
      </div>
      <p data-under>Under</p>
    </UiProvider>
  )
}

const copies = () => [...document.querySelectorAll<HTMLElement>('[data-slot="sliding-mark"]')]
const line = (name: string) => document.querySelector<HTMLElement>(`[data-line="${name}"]`)!
/** what the chosen line lies on; the others lie on nothing of their own */
const ground = (name: string) => line(name).querySelector<HTMLElement>('[data-line-mark]')
/** every copy that was on its way since, gone by now or not */
const watching = () => {
  const seen: string[] = []
  const watch = new MutationObserver((records) => {
    for (const { addedNodes } of records)
      for (const node of addedNodes)
        if (node instanceof HTMLElement && node.dataset['slot'] === 'sliding-mark')
          seen.push(getComputedStyle(node).backgroundColor)
  })
  watch.observe(document.body, { childList: true, subtree: true })
  return seen
}
const press = (role: 'button' | 'tab', name: string) =>
  page.getByRole(role, { name, exact: true }).click()

describe('the mark of the chosen one', () => {
  beforeAll(() => commands.emulateMedia({ reducedMotion: 'no-preference' }))
  afterAll(() => commands.emulateMedia({ reducedMotion: 'reduce' }))
  afterEach(() => expect.poll(() => copies().length).toBe(0))

  it('makes its way to the next, and is worn by that one in the end', async () => {
    await render(<Both />)
    await expect.element(page.getByRole('tab', { name: 'First' })).toBeVisible()
    // it is there from the first frame, with nothing on its way
    expect(copies()).toHaveLength(0)
    const { borderTopWidth: worn, backgroundColor: paper } = getComputedStyle(ground('First')!)
    expect(worn).toBe('1px')
    const seen = watching()
    const seat = line('Third').getBoundingClientRect()
    await press('button', 'Third')
    // the copy wears what the line did
    await expect.poll(() => seen).toEqual([paper])
    await expect.poll(() => copies().length).toBe(0)
    expect(getComputedStyle(ground('Third')!).borderTopWidth).toBe(worn)
    expect(ground('First')).toBeNull()
    // nothing moved for it: the lines are where they were
    expect(line('Third').getBoundingClientRect().top).toBe(seat.top)
    await press('tab', 'Second')
    await expect.poll(() => seen.length).toBe(2)
  })

  // a heading over the entries stands off from what is above it, but for the
  // first: a copy put before it moved the whole list down and up again
  it('leaves a list that dresses its ends as it is', async () => {
    await render(<Dressed />)
    const tops = () =>
      [
        ...document.querySelectorAll(
          '[data-dressed] > :not([data-slot="sliding-mark"]), [data-under]',
        ),
      ].map((one) => Math.round(one.getBoundingClientRect().top))
    const still = tops()
    const seen = watching()
    const stood: number[][] = []
    await press('button', 'Third')
    await expect
      .poll(() => {
        stood.push(tops())
        return seen.length > 0 && copies().length === 0
      })
      .toBe(true)
    expect(stood.filter((one) => one.join() !== still.join())).toEqual([])
  })

  it('is simply there for whoever wants less motion', async () => {
    await commands.emulateMedia({ reducedMotion: 'reduce' })
    try {
      await render(<Both />)
      const seen = watching()
      await press('button', 'Second')
      await expect.poll(() => ground('Second')).not.toBeNull()
      expect(seen).toHaveLength(0)
    } finally {
      await commands.emulateMedia({ reducedMotion: 'no-preference' })
    }
  })
})
