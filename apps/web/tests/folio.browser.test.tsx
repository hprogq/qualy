import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import {
  ContentsAway,
  ContentsGroup,
  ContentsHead,
  ContentsLine,
  ContentsList,
  ContentsPart,
  Folio,
  FolioBody,
  FolioFoot,
  FolioHead,
  FolioKey,
  FolioLevel,
  LevelTools,
  FolioRise,
  FolioSheet,
  RiseLine,
  RiseLines,
} from '@qualy/ui/folio'
import { UiProvider } from '@qualy/ui/provider'
import { PlusIcon } from 'lucide-react'
import '../src/app.css'

// A page with its contents beside it: which of its two halves stands where in
// how much room, what scrolls and what stays, and the same page in the hand.

const LINES = ['general', 'reasons', 'history'] as const

function Harness({
  width,
  height,
  long = false,
}: {
  width?: number
  height: number
  long?: boolean
}) {
  const [chosen, setChosen] = useState<string>('general')
  return (
    <UiProvider scheme="light">
      <div data-testid="room" style={{ display: 'flex', flexDirection: 'column', width, height }}>
        <Folio
          opened={chosen}
          label="sections"
          contents={
            <>
              <ContentsHead title="settings" note="counts" />
              <ContentsList label="settings">
                {LINES.map((line) => (
                  <ContentsLine
                    key={line}
                    id={line}
                    name={line}
                    figure={4}
                    chosen={line === chosen}
                    onPick={() => setChosen(line)}
                  />
                ))}
              </ContentsList>
            </>
          }
        >
          <FolioSheet label="open section">
            <FolioHead
              page="settings"
              title={chosen}
              contentsLabel="show sections"
              keys={<FolioKey icon={PlusIcon} label="add one" />}
              ruled
            />
            <FolioBody inset data-testid="body">
              <p style={{ height: long ? 2400 : 40 }}>words</p>
            </FolioBody>
            <FolioFoot label="what may be done">three rows</FolioFoot>
          </FolioSheet>
        </Folio>
      </div>
    </UiProvider>
  )
}

const slot = (name: string) => document.querySelector<HTMLElement>(`[data-slot="${name}"]`)!
const box = (name: string) => slot(name).getBoundingClientRect()
const line = (id: string) => document.querySelector<HTMLElement>(`[data-line="${id}"]`)!

afterEach(async () => {
  await page.viewport(1280, 800)
})

describe('the contents beside the page', () => {
  it('lays the chosen line over the edge of the sheet, and says which it is', async () => {
    await page.viewport(1280, 800)
    await render(<Harness height={600} />)
    const sheet = box('folio-sheet')
    // what the chosen line lies on takes the sheet's edge away, which is drawn round
    // the sheet and lies under it; the others stop short of it
    const ground = (id: string) => line(id).querySelector('[data-line-mark]')!
    expect(ground('general').getBoundingClientRect().right).toBeCloseTo(sheet.left, 0)
    const { top, right } = ground('general').getBoundingClientRect()
    expect(
      document
        .elementsFromPoint(right - 1, top + 12)
        .findIndex((one) => one.closest('[data-slot="folio-lines"]') !== null),
    ).toBe(0)
    expect(line('reasons').getBoundingClientRect().right).toBeLessThanOrEqual(sheet.left)
    await expect
      .element(page.getByRole('button', { name: 'general', exact: true }))
      .toHaveAttribute('aria-current', 'page')

    await page.getByRole('button', { name: 'reasons', exact: true }).click()
    await expect.element(page.getByRole('heading', { level: 2, name: 'reasons' })).toBeVisible()
    expect(ground('reasons').getBoundingClientRect().right).toBeCloseTo(sheet.left, 0)
    expect(line('general').querySelector('[aria-current]')).toBeNull()
    expect(ground('general')).toBeNull()
  })

  it('sets off the chosen name by ink, and no name becomes any wider for it', async () => {
    await page.viewport(1280, 800)
    await render(<Harness height={600} />)
    await document.fonts.ready
    const name = (id: string) => line(id).querySelector<HTMLElement>('[data-line-key] > span')!
    const worn = (id: string) => {
      const { webkitTextStrokeColor, color, fontWeight } = getComputedStyle(name(id))
      return { ink: webkitTextStrokeColor === color, fontWeight }
    }
    const wide = (id: string) => {
      const range = document.createRange()
      range.selectNodeContents(name(id))
      return range.getBoundingClientRect().width
    }
    const before = LINES.map(wide)
    const weight = worn('reasons').fontWeight
    expect(worn('general')).toEqual({ ink: true, fontWeight: weight })
    await page.getByRole('button', { name: 'reasons', exact: true }).click()
    await expect.poll(() => worn('reasons')).toEqual({ ink: true, fontWeight: weight })
    await expect.poll(() => worn('general').ink).toBe(false)
    expect(LINES.map(wide)).toEqual(before)
  })

  it('scrolls what the sheet holds and leaves its head and foot where they are', async () => {
    await page.viewport(1280, 800)
    await render(<Harness height={600} long />)
    const before = { head: box('folio-head').top, foot: box('folio-foot').bottom }
    const body = slot('folio-body')
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight)
    body.scrollTop = 900
    await vi.waitFor(() => expect(body.scrollTop).toBe(900))
    expect(box('folio-head').top).toBe(before.head)
    expect(box('folio-foot').bottom).toBe(before.foot)
    expect(document.documentElement.scrollHeight).toBeLessThanOrEqual(window.innerHeight)
  })
})

describe('the contents where there is no room beside the page', () => {
  it('goes by the room it is given rather than the window', async () => {
    await page.viewport(1280, 800)
    await render(<Harness width={820} height={600} />)
    expect(getComputedStyle(slot('folio-contents')).display).toBe('none')
    const room = page.getByTestId('room').element().getBoundingClientRect()
    // the sheet runs to both edges of the room, which is a sheet itself
    expect(box('folio-sheet').left).toBe(room.left)
    expect(box('folio-sheet').right).toBe(room.right)
  })

  it('brings them back over the page, and puts them away once one is chosen', async () => {
    await page.viewport(1280, 800)
    await render(<Harness width={820} height={600} />)
    const key = page.getByRole('button', { name: 'show sections' })
    await expect.element(key).toHaveAttribute('aria-expanded', 'false')
    await key.click()
    await expect.element(key).toHaveAttribute('aria-expanded', 'true')
    await expect.element(page.getByRole('navigation', { name: 'settings' })).toBeVisible()
    expect(slot('folio-contents').contains(document.activeElement)).toBe(true)
    // they stand over the sheet, which keeps its place
    expect(box('folio-contents').right).toBeGreaterThan(box('folio-sheet').left)

    await page.getByRole('button', { name: 'history', exact: true }).click()
    await expect.element(page.getByRole('heading', { level: 2, name: 'history' })).toBeVisible()
    expect(getComputedStyle(slot('folio-contents')).display).toBe('none')
    await vi.waitFor(() => expect(document.activeElement).toBe(key.element()))
  })

  it('puts them away on Escape and on a press beside them, back at the key', async () => {
    await page.viewport(1280, 800)
    await render(<Harness width={820} height={600} />)
    const key = page.getByRole('button', { name: 'show sections' })
    await key.click()
    await userEvent.keyboard('{Escape}')
    await expect.element(key).toHaveAttribute('aria-expanded', 'false')
    await vi.waitFor(() => expect(document.activeElement).toBe(key.element()))

    await key.click()
    await vi.waitFor(() => expect(slot('folio-veil')).not.toBeNull())
    const veil = box('folio-veil')
    await page.elementLocator(slot('folio-veil')).click({
      position: { x: veil.width - 20, y: veil.height / 2 },
    })
    await expect.element(key).toHaveAttribute('aria-expanded', 'false')
  })

  it('stands them beside the page again when the room grows', async () => {
    await page.viewport(1280, 800)
    const view = await render(<Harness width={820} height={600} />)
    await page.getByRole('button', { name: 'show sections' }).click()
    await view.rerender(<Harness width={1100} height={600} />)
    expect(getComputedStyle(slot('folio-contents')).position).not.toBe('absolute')
    expect(box('folio-contents').right).toBeLessThanOrEqual(box('folio-sheet').left)
  })
})

describe('the page in the hand', () => {
  it('is the page: it says its own name, flows in the window and keeps the foot in reach', async () => {
    await page.viewport(390, 760)
    await render(<Harness height={0} long />)
    const name = page.getByRole('heading', { level: 1, name: 'settings' })
    await expect.element(name).toBeVisible()
    // what may be done with all of it is a sign at the end of the same line
    const key = page.getByRole('button', { name: 'add one' })
    await expect.element(key).toBeVisible()
    const { top, bottom, width, height } = key.element().getBoundingClientRect()
    expect([width, height]).toEqual([44, 44])
    const middle = name.element().getBoundingClientRect()
    expect((top + bottom) / 2).toBeCloseTo((middle.top + middle.bottom) / 2, 0)
    expect(page.getByRole('button', { name: 'show sections' }).elements()).toHaveLength(0)
    expect(getComputedStyle(slot('folio-body')).overflowY).toBe('visible')
    expect(box('folio-sheet').left).toBe(0)
    expect(box('folio-sheet').width).toBe(390)
    expect(document.documentElement.scrollWidth).toBe(390)
  })

  it('opens a line from below, most of the way up, and goes back three ways', async () => {
    await page.viewport(390, 760)
    function Hand() {
      const [open, setOpen] = useState<string | null>(null)
      return (
        <UiProvider scheme="light">
          <RiseLines label="settings">
            {LINES.map((name) => (
              <RiseLine key={name} name={name} figure="4" onPick={() => setOpen(name)} />
            ))}
          </RiseLines>
          <FolioRise
            open={open !== null}
            title={open ?? ''}
            onClose={() => setOpen(null)}
            foot={<span>what may be done</span>}
            footActing
          >
            <p style={{ height: 1600 }}>words</p>
          </FolioRise>
        </UiProvider>
      )
    }
    await render(<Hand />)
    const open = async (name: string) => {
      await page.getByRole('button', { name: `${name} 4` }).click()
      await expect.element(page.getByRole('dialog', { name })).toBeVisible()
    }
    const gone = () => vi.waitFor(() => expect(page.getByRole('dialog').elements()).toHaveLength(0))

    await open('reasons')
    const panel = box('folio-rise')
    // a strip of the page stays in sight behind it, which is one way back
    expect(panel.top).toBeGreaterThan(40)
    expect(panel.top).toBeLessThan(100)
    expect(Math.round(panel.bottom)).toBe(760)
    const body = slot('folio-rise-body')
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight)
    expect(Math.round(box('folio-rise-foot').bottom)).toBe(760)
    expect(slot('folio-rise-foot').dataset['acting']).toBe('true')
    await page.getByRole('dialog').getByRole('button').first().click()
    await gone()

    await open('history')
    await userEvent.keyboard('{Escape}')
    await gone()

    await open('general')
    await page.elementLocator(document.body).click({ position: { x: 200, y: 20 }, force: true })
    await gone()
  })
})

describe('the first line of a page under another, in the hand', () => {
  const line = () => document.querySelector<HTMLElement>('[data-slot="folio-under"]')!
  const show = (name: string) =>
    render(
      <UiProvider scheme="light">
        <FolioLevel
          name={name}
          back={(key) => <a href="#up" aria-label="up" {...key} />}
          keys={<button style={{ width: 80, height: 44 }}>take a copy</button>}
        />
      </UiProvider>,
    )
  afterEach(() => page.viewport(1280, 800))

  it('has what is at hand on every page last, for the head it stands in for has it there', async () => {
    await page.viewport(390, 700)
    await render(
      <UiProvider scheme="light">
        <LevelTools value={<button style={{ width: 44, height: 44 }}>ask</button>}>
          <FolioLevel
            name="学业成绩"
            back={(key) => <a href="#up" aria-label="up" {...key} />}
            keys={<button style={{ width: 80, height: 44 }}>take a copy</button>}
          />
        </LevelTools>
      </UiProvider>,
    )
    const box = (name: string) =>
      page.getByRole('button', { name }).element().getBoundingClientRect()
    expect(box('take a copy').right).toBeLessThanOrEqual(box('ask').left)
    // as far from the edge as in the heads of the shells
    expect(390 - box('ask').right).toBe(12)
  })

  it('holds a name on one line or two, and never pushes the keys out of the window', async () => {
    await page.viewport(360, 700)
    const short = await show('学业成绩')
    const name = () => page.getByRole('heading', { level: 1 }).element()
    await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible()
    const low = line().getBoundingClientRect().height
    await short.unmount()
    for (const long of [
      '以第一作者在核心期刊发表学术论文',
      '以第一作者在核心期刊发表学术论文'.repeat(6),
    ]) {
      const shown = await show(long)
      const { height } = line().getBoundingClientRect()
      expect(height).toBeGreaterThanOrEqual(low)
      expect(height).toBeLessThanOrEqual(low + 4)
      expect(name().getBoundingClientRect().height).toBe(46)
      const key = page
        .getByRole('button', { name: 'take a copy' })
        .element()
        .getBoundingClientRect()
      expect(key.right).toBeLessThanOrEqual(360)
      expect(name().getBoundingClientRect().right).toBeLessThanOrEqual(key.left)
      expect(document.documentElement.scrollWidth).toBe(360)
      await shown.unmount()
    }
  })

  it('is on a phone only', async () => {
    await page.viewport(1024, 700)
    await show('学业成绩')
    await expect.poll(() => line().checkVisibility()).toBe(false)
  })
})

describe('contents that go several levels down', () => {
  function Deep() {
    const [open, setOpen] = useState(true)
    const [away, setAway] = useState(false)
    const line = (name: string, depth: number) => (
      <ContentsLine
        key={name}
        id={name}
        name={name}
        depth={depth}
        chosen={false}
        onPick={() => {}}
      />
    )
    return (
      <UiProvider scheme="light">
        <div style={{ width: 296, height: 260, display: 'flex', flexDirection: 'column' }}>
          <ContentsList label="questions">
            <ContentsGroup
              name="study"
              figure="3 of 5"
              share={0.6}
              open={open}
              onToggle={() => setOpen(!open)}
              {...(open ? {} : { mark: <span data-testid="waits" /> })}
            >
              <ContentsPart name="papers" depth={0} tag="full" figure="5" />
              {line('journals', 1)}
              {Array.from({ length: 12 }, (_, n) => line(`paper ${String(n)}`, 2))}
              <ContentsAway
                name="not filed"
                count={2}
                open={away}
                onToggle={() => setAway(!away)}
              />
              {away && line('grades', 0)}
            </ContentsGroup>
          </ContentsList>
        </div>
      </UiProvider>
    )
  }

  it('step each level in, and keep the heading in sight while its lines are read', async () => {
    await render(<Deep />)
    const left = (name: string) =>
      page.getByRole('button', { name, exact: true }).element().getBoundingClientRect().left
    expect(left('paper 0')).toBeGreaterThan(left('journals'))
    const head = page.getByRole('button', { name: /^study/ })
    const lines = slot('folio-lines')
    lines.scrollTop = lines.scrollHeight
    await expect.poll(() => lines.scrollTop).toBeGreaterThan(100)
    const [seen, room] = [head.element(), lines].map((one) => one.getBoundingClientRect())
    expect(seen!.top).toBeGreaterThanOrEqual(room!.top - 1)
    expect(seen!.bottom).toBeLessThan(room!.top + 72)
  })

  it('stand further in the deeper they are, with the rule of a level in one place', async () => {
    const depths = [0, 1, 2, 3, 4, 5, 4, 3, 1]
    await render(
      <UiProvider scheme="light">
        <div style={{ width: 296, height: 420, display: 'flex', flexDirection: 'column' }}>
          <ContentsList label="units">
            {depths.map((depth, at) => (
              <ContentsLine
                key={at}
                id={String(at)}
                name={`unit ${String(at)}`}
                depth={depth}
                chosen={false}
                onPick={() => {}}
              />
            ))}
          </ContentsList>
        </div>
      </UiProvider>,
    )
    await expect.element(page.getByRole('button', { name: 'unit 0' })).toBeVisible()
    const lines = [...document.querySelectorAll<HTMLElement>('[data-slot="folio-line"]')]
    const names = lines.map((line) => line.querySelector('button')!.getBoundingClientRect().left)
    // whatever stands under another begins to the right of it, at every depth
    for (const [at, depth] of depths.entries())
      for (const [other, above] of depths.entries())
        expect(Math.sign(names[at]! - names[other]!)).toBe(Math.sign(depth - above))
    // and one rule runs down through all the lines of a level
    const rules = lines.map((line) =>
      [...line.querySelectorAll(':scope > span[aria-hidden]:empty')].map(
        (rule) => rule.getBoundingClientRect().left,
      ),
    )
    expect(rules.map((one) => one.length)).toEqual(depths)
    const deepest = rules[depths.indexOf(5)]!
    for (const line of rules) expect(line).toEqual(deepest.slice(0, line.length))
  })

  it('fold a heading, which says what waits under it, and bring out what was put away', async () => {
    await render(<Deep />)
    await page.getByRole('button', { name: /^not filed/ }).click()
    await expect.element(page.getByRole('button', { name: 'grades', exact: true })).toBeVisible()
    const head = page.getByRole('button', { name: /^study/ })
    await expect.element(head).toHaveAttribute('aria-expanded', 'true')
    await head.click()
    await expect.element(head).toHaveAttribute('aria-expanded', 'false')
    await expect.element(page.getByRole('button', { name: 'journals' })).not.toBeInTheDocument()
    await expect.element(page.getByTestId('waits')).toBeInTheDocument()
  })
})
