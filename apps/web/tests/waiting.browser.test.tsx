import { useState } from 'react'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { commands, page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { AsyncSection } from '@qualy/ui/admin'
import { DetailFace, DetailFrame } from '@qualy/ui/drawer'
import { ContentsLine, ContentsWaits, FolioPart, HandLine, HandWaits } from '@qualy/ui/folio'
import { FreshPage } from '@qualy/ui/fresh-page'
import { Outline, Waits, Words } from '@qualy/ui/outline'
import { UiProvider } from '@qualy/ui/provider'
import '../src/app.css'

// What a part of a page shows while it is on its way, and how what comes takes
// its place.

const delayOf = (name: string) =>
  getComputedStyle(page.getByRole('status', { name, exact: true }).element()).animationDelay
const comesIn = (of: Element) => getComputedStyle(of).animationName !== 'none'

function Section({ pending, name }: { pending: boolean; name: string }) {
  return (
    <AsyncSection
      pending={pending}
      loadingLabel={name}
      retryLabel="retry"
      onRetry={() => {}}
      skeleton={<Words w={80} />}
    >
      <FolioPart name={name} data-testid={`part ${name}`}>
        here
      </FolioPart>
    </AsyncSection>
  )
}

describe('a part of a page on its way', () => {
  beforeAll(() => commands.emulateMedia({ reducedMotion: 'no-preference' }))
  afterAll(() => commands.emulateMedia({ reducedMotion: 'reduce' }))

  it('lets a quick answer be there first, and an outline that takes over be there at once', async () => {
    function Page() {
      const [stage, setStage] = useState(0)
      return (
        <UiProvider scheme="light">
          <button type="button" onClick={() => setStage(stage + 1)}>
            on
          </button>
          {stage === 1 && <Section pending name="first" />}
          {stage === 2 && (
            <Outline label="page">
              <Words w={80} />
            </Outline>
          )}
          {stage === 3 && <Section pending name="second" />}
        </UiProvider>
      )
    }
    await render(<Page />)
    const on = page.getByRole('button', { name: 'on' })
    await on.click()
    // nothing stood there: the grey waits a moment before it is seen
    expect(delayOf('first')).toBe('0.13s')
    await on.click()
    await on.click()
    // the outline of the page was there, and this one goes on from it
    expect(getComputedStyle(document.querySelector('[data-slot="waits"]')!).animationName).toBe(
      'none',
    )
  })

  it('says with the first of a page what is missing of it, and later what begins to wait on it', async () => {
    function Page() {
      const [more, setMore] = useState(false)
      return (
        <FreshPage>
          <Section pending name="with the page" />
          <button type="button" onClick={() => setMore(true)}>
            more
          </button>
          {more && <Section pending name="on the page" />}
        </FreshPage>
      )
    }
    function Site() {
      const [gone, setGone] = useState(false)
      return (
        <UiProvider scheme="light">
          <button type="button" onClick={() => setGone(true)}>
            go
          </button>
          {gone && <Page />}
        </UiProvider>
      )
    }
    await render(<Site />)
    await page.getByRole('button', { name: 'go' }).click()
    const waits = () => [...document.querySelectorAll('[data-slot="waits"]')]
    expect(waits().map((one) => getComputedStyle(one).animationName)).toEqual(['none'])
  })

  it('comes in where grey stood for it, and is simply there where none did', async () => {
    function Page() {
      const [pending, setPending] = useState(true)
      const [more, setMore] = useState(false)
      return (
        <UiProvider scheme="light">
          <button type="button" onClick={() => setPending(false)}>
            answer
          </button>
          <button type="button" onClick={() => setMore(true)}>
            more
          </button>
          <Section pending={pending} name="read" />
          {more && <FolioPart data-testid="part more">more</FolioPart>}
        </UiProvider>
      )
    }
    await render(<Page />)
    await page.getByRole('button', { name: 'answer' }).click()
    expect(comesIn(page.getByTestId('part read').element())).toBe(true)
    await page.getByRole('button', { name: 'more' }).click()
    expect(comesIn(page.getByTestId('part more').element())).toBe(false)
  })

  it('has the lines of the contents stand where the lines are going to', async () => {
    await page.viewport(1280, 800)
    await render(
      <UiProvider scheme="light">
        <div data-testid="waits">
          <ContentsWaits depths={[0, 1, 2]} />
        </div>
        <div data-testid="lines">
          {[0, 1, 2].map((depth) => (
            <ContentsLine
              key={depth}
              name={String(depth)}
              depth={depth}
              figure={depth}
              chosen={false}
              onPick={() => {}}
            />
          ))}
        </div>
      </UiProvider>,
    )
    const [waits, lines] = ['waits', 'lines'].map(
      (id) => page.getByTestId(id).element().getBoundingClientRect().height,
    )
    expect(waits).toBe(lines)
  })

  it('is as tall as the lines it stands for', async () => {
    await page.viewport(390, 700)
    await render(
      <UiProvider scheme="light">
        <div data-testid="waits">
          <HandWaits rows={3} />
        </div>
        <div data-testid="lines">
          {['one', 'two', 'three'].map((name) => (
            <HandLine key={name} name={name} under="under it" end="end" />
          ))}
        </div>
      </UiProvider>,
    )
    const [waits, lines] = ['waits', 'lines'].map(
      (id) => page.getByTestId(id).element().getBoundingClientRect().height,
    )
    expect(waits).toBe(lines)
  })
})

describe('the sides of something in a drawer', () => {
  function Side({ name, onDrawn }: { name: string; onDrawn: (name: string) => void }) {
    const [count, setCount] = useState(() => {
      onDrawn(name)
      return 0
    })
    return (
      <button type="button" onClick={() => setCount(count + 1)}>
        {`${name} ${String(count)}`}
      </button>
    )
  }
  function Drawer({ onDrawn, of = 'first' }: { onDrawn: (name: string) => void; of?: string }) {
    const [side, setSide] = useState<string | null>(null)
    return (
      <UiProvider scheme="light">
        <DetailFrame open onClose={() => {}} data-testid="drawer">
          <DetailFace
            id={of}
            label="sides"
            path="where it is"
            title={of}
            standing="stands"
            facts={[]}
            place={null}
            walk={{ previous: 'previous', next: 'next' }}
            main={{ name: 'glance', content: 'at a glance' }}
            aside={null}
            sides={['log', 'rounds'].map((name) => ({
              id: name,
              name,
              content: <Side name={`${of} ${name}`} onDrawn={onDrawn} />,
            }))}
            {...(side === null ? {} : { side })}
            onSide={setSide}
            onClose={() => {}}
          />
        </DetailFrame>
      </UiProvider>
    )
  }

  it('are drawn as soon as somebody seems about to open them, and kept as they were left', async () => {
    await page.viewport(1280, 800)
    const onDrawn = vi.fn()
    const screen = await render(<Drawer onDrawn={onDrawn} />)
    const tab = (name: string) => page.getByRole('tab', { name })
    await expect.element(tab('log')).toBeVisible()
    await userEvent.hover(tab('log'))
    await expect.poll(() => onDrawn.mock.calls.flat()).toContain('first log')
    // it is not open for that
    await expect.element(tab('glance')).toHaveAttribute('aria-selected', 'true')
    await expect.element(page.getByText('first log 0')).not.toBeVisible()
    await tab('log').click()
    await page.getByRole('button', { name: 'first log 0' }).click()
    await tab('rounds').click()
    await expect.element(page.getByText('first log 1')).not.toBeVisible()
    await tab('log').click()
    await expect.element(page.getByRole('button', { name: 'first log 1' })).toBeVisible()
    // the same side of the next one begins anew, and nothing else of it is drawn
    onDrawn.mockClear()
    await screen.rerender(<Drawer onDrawn={onDrawn} of="second" />)
    await expect.element(page.getByRole('button', { name: 'second log 0' })).toBeVisible()
    expect(new Set(onDrawn.mock.calls.flat())).toEqual(new Set(['second log']))
  })

  it('leaves a part that waits to its own outline', async () => {
    await render(
      <UiProvider scheme="light">
        <Waits label="waits">
          <Words w={60} />
        </Waits>
      </UiProvider>,
    )
    await expect.element(page.getByRole('status', { name: 'waits' })).toBeInTheDocument()
  })
})
