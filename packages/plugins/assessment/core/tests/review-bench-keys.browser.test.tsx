import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { bootTestLayoutPreferences } from '@qualy/testkit/browser'
import {
  batchOf,
  DEFAULT_VIEWPORT,
  openScene,
  REASONS,
  reviewOf,
  type Scene,
  waitingOf,
  withFiles,
} from './support/bench.tsx'

// The bench without looking for anything: what has the keyboard as a window
// opens, what a key that cannot decide yet goes to, how the papers are sized
// and read through, and how wide its columns are.

afterEach(async () => {
  bootTestLayoutPreferences()
  await page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height)
})

const said = (name: string) => page.getByRole('dialog', { name })
const opinion = () => page.getByRole('textbox', { name: /^审核意见/ })
const has = () => document.activeElement
const answered = (outcome: string) =>
  vi.fn((_input: { payload: Record<string, unknown> }) =>
    Effect.succeed({ review: reviewOf({ state: 'completed', outcome }) }),
  )
const OUT = { timeout: 9_000 }

const open = async (scene: Scene = {}, width = 1440, height = 900) => {
  await page.viewport(width, height)
  await openScene({ rows: [waitingOf(1)], ...scene })
  await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible()
}

const form = (seed: Record<string, unknown>) => ({
  fields: [
    { id: 'place', schema: { type: 'integer', minimum: 1, maximum: 10, title: '认定序位' } },
  ],
  seed,
  filed: seed,
  sources: {},
  locked: null,
})
const field = () =>
  document.querySelector<HTMLInputElement>('[data-filed] [data-determination="place"] input')!

describe('the numbers of the papers', () => {
  const many = 40
  const papers = Array.from({ length: many }, (_, index) => ({
    ...withFiles().files![0]!,
    id: `99999999-9999-4999-8999-${String(index + 1).padStart(12, '0')}`,
  }))
  const crowded = (): Scene => {
    const base = withFiles({ supplements: [], files: papers })
    const payload = { ...(base.revision.payload as object), proof: papers.map(({ id }) => id) }
    return { reviews: [{ ...base, revision: { ...base.revision, payload } }] }
  }

  it('keep the one that is read in sight and marked, however many there are', async () => {
    await open(crowded())
    const strip = page.getByTestId('paper-numbers').element() as HTMLElement
    const mark = () => strip.querySelector('span[aria-hidden]')!.getBoundingClientRect()
    const key = (n: number) =>
      strip.querySelectorAll<HTMLElement>('button')[n - 1]!.getBoundingClientRect()
    expect(strip.querySelectorAll('button')).toHaveLength(many)
    // it goes on sideways, and takes no more height for it
    expect(strip.scrollWidth).toBeGreaterThan(strip.clientWidth)
    expect(strip.offsetHeight).toBe(strip.clientHeight)
    expect(Math.round(mark().left)).toBe(Math.round(key(1).left))
    document.querySelector('[data-papers]')!.scrollTo(0, 1e6)
    await expect.poll(() => strip.querySelector('[aria-current]')?.textContent).toBe(String(many))
    await expect.poll(() => Math.round(mark().left)).toBe(Math.round(key(many).left))
    const seen = strip.getBoundingClientRect()
    await expect.poll(() => key(many).right).toBeLessThanOrEqual(seen.right)
    expect(key(many).left).toBeGreaterThanOrEqual(seen.left)
    // one asked for by its number is the one, though it cannot come to the top
    strip.querySelectorAll<HTMLElement>('button')[many - 3]!.click()
    await expect
      .poll(() => strip.querySelector('[aria-current]')?.textContent)
      .toBe(String(many - 2))
    // and is marked where its field stands
    await expect
      .poll(() => document.querySelector('[data-paper-key][aria-current]')?.textContent)
      .toContain(String(many - 2))
  })
})

describe('what was pressed before a key', () => {
  it('is let go of by a letter, and wears no ring for it', async () => {
    await open({ reviews: [withFiles()], rows: [waitingOf(1)] })
    const tab = page.getByRole('tab', { name: /^评审依据/ })
    await tab.click()
    expect(has()).toBe(tab.element())
    await userEvent.keyboard('1')
    expect(has()).toBe(document.body)
    // the column of the fields has the focus for the arrows alone
    await page.getByRole('columnheader', { name: '申报内容' }).click()
    await userEvent.keyboard('{ArrowDown}')
    expect(getComputedStyle(document.querySelector('[data-filed]')!).outlineStyle).toBe('none')
    // where the keyboard itself went, it stays
    ;(tab.element() as HTMLElement).focus()
    await userEvent.keyboard('{ArrowRight}')
    const next = page.getByRole('tab', { selected: true }).last().element()
    expect(has()).toBe(next)
    await userEvent.keyboard('1')
    expect(has()).toBe(next)
  })
})

describe('what has the keyboard', () => {
  it('is the word for the participant as a claim is passed, so it is written at once', async () => {
    const decided = answered('approved')
    await open({ stubs: { decideReview: decided } })
    await page.getByTestId('bench-acts').getByRole('button', { name: /^通过/ }).click()
    await expect.element(opinion()).toHaveFocus()
    await userEvent.keyboard('材料齐全')
    await userEvent.keyboard('{Control>}{Enter}{/Control}')
    await expect.poll(() => decided.mock.calls.length, OUT).toBe(1)
    expect(decided.mock.calls[0]![0].payload).toMatchObject({ comment: '材料齐全' })
  }, 20_000)

  it('is the value that is still owed, and then why it was changed', async () => {
    await open({ reviews: [reviewOf({ recognitionForm: form({}) })] })
    await userEvent.keyboard('a')
    await expect.poll(has).toBe(field())
    // tried all the same, it is gone to again
    await opinion().click()
    await userEvent.keyboard('{Control>}{Enter}{/Control}')
    await expect.poll(has).toBe(field())
    await userEvent.keyboard('3')
    // the window says what it came to, and leads back to where it is changed
    const line = said('通过').getByRole('button', { name: /^认定序位/ })
    await expect.element(line).toMatchTextContent('3')
    await opinion().click()
    await line.click()
    await expect.poll(has).toBe(field())
  })

  it('is why, where a value was changed before the window was opened', async () => {
    await open({ reviews: [reviewOf({ recognitionForm: form({ place: 1 }) })] })
    await userEvent.fill(field(), '2')
    await userEvent.keyboard('{Escape}')
    await userEvent.keyboard('a')
    await expect.element(page.getByRole('textbox', { name: '调整依据' })).toHaveFocus()
  })

  it('is the reasons where one is owed: by its digit, or by the arrows', async () => {
    await open({ batch: batchOf({ reviewReasons: REASONS }) })
    await userEvent.keyboard('r')
    const radio = (n: number) => said('不通过').getByRole('radio').nth(n)
    // on the way through them nothing is taken for the last word
    await userEvent.keyboard('{ArrowDown}')
    await expect.element(radio(0)).toBeChecked()
    await userEvent.keyboard('{ArrowDown}')
    await expect.element(radio(1)).toBeChecked()
    expect(has()).toBe(radio(1).element())
    await userEvent.keyboard('{Enter}')
    await expect.element(opinion()).toHaveFocus()
    // decided without a word, it goes to where the word is missing
    await said('不通过').getByRole('heading').click()
    await userEvent.keyboard('{Control>}{Enter}{/Control}')
    await expect.element(opinion()).toHaveFocus()
  })

  it('is what to ask for, and one more thing after another', async () => {
    await open()
    await userEvent.keyboard('s')
    await expect
      .element(said('要求补充材料').getByRole('textbox', { name: /^补充要求/ }))
      .toHaveFocus()
    const wants = () => [...document.querySelectorAll<HTMLInputElement>('[data-want]')]
    await userEvent.keyboard('请补充盖章页')
    await userEvent.keyboard('{Control>}{Enter}{/Control}')
    await expect.poll(has).toBe(wants()[0])
    await userEvent.keyboard('盖章页{Enter}')
    await expect.poll(() => wants().length).toBe(2)
    await expect.poll(has).toBe(wants()[1])
    // an empty one asks for nothing more
    await userEvent.keyboard('{Enter}')
    expect(wants()).toHaveLength(2)
  })
})

describe('the size of the papers', () => {
  const sheet = () => document.querySelector<HTMLElement>('[data-sheet]')!.getBoundingClientRect()
  const pane = () => document.querySelector<HTMLElement>('[data-papers]')!
  const percent = () => page.getByTestId('bench-middle').getByRole('status').element().textContent
  const pinch = (deltaY: number, at: { x: number; y: number }) =>
    document.elementFromPoint(at.x, at.y)!.dispatchEvent(
      new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
        deltaY,
        clientX: at.x,
        clientY: at.y,
      }),
    )

  it('follows a pinch at any size, about the point under it', async () => {
    await open({ reviews: [withFiles()] })
    const before = sheet()
    const at = { x: before.left + before.width * 0.7, y: before.top + before.height * 0.5 }
    for (let i = 0; i < 20; i++) pinch(-2, at)
    const after = sheet()
    expect(after.width / before.width).toBeCloseTo(Math.exp(0.4), 1)
    expect(after.left + after.width * 0.7).toBeCloseTo(at.x, -0.5)
    expect(after.top + after.height * 0.5).toBeCloseTo(at.y, -0.5)
    await expect.poll(percent).toBe('149%')
    // no farther than it can be read or found again
    for (let i = 0; i < 40; i++) pinch(-20, at)
    expect(sheet().width / before.width).toBeCloseTo(4, 1)
    for (let i = 0; i < 80; i++) pinch(20, at)
    expect(sheet().width / before.width).toBeCloseTo(0.5, 1)
  })

  it('is a step of the keys, and of a double press on one of them', async () => {
    await open({ reviews: [withFiles()] })
    const before = sheet().width
    await userEvent.keyboard('+')
    await expect.poll(() => sheet().width).toBeCloseTo(before * 1.5, 0)
    await userEvent.keyboard('+')
    await expect.poll(() => sheet().width).toBeCloseTo(before * 2, 0)
    await userEvent.keyboard('-')
    await expect.poll(() => sheet().width).toBeCloseTo(before * 1.5, 0)
    await userEvent.keyboard('0')
    await expect.poll(() => sheet().width).toBeCloseTo(before, 0)
    await userEvent.dblClick(document.querySelector('[data-sheet]')!)
    await expect.poll(() => sheet().width).toBeCloseTo(before * 2, 0)
    await userEvent.dblClick(document.querySelector('[data-sheet]')!)
    await expect.poll(() => sheet().width).toBeCloseTo(before, 0)
  })

  it('is kept for the next claim', async () => {
    const [first, second] = [withFiles(), withFiles({ id: reviewOf().id.replace(/1$/, '2') })]
    await open({ rows: [waitingOf(1), waitingOf(2)], reviews: [first, second] })
    const before = sheet().width
    await userEvent.keyboard('+')
    await expect.poll(() => sheet().width).toBeCloseTo(before * 1.5, 0)
    await userEvent.keyboard('j')
    await expect.element(page.getByTestId('bench-place')).toHaveAccessibleName('第 2 条，共 2 条')
    await expect.poll(() => sheet().width).toBeCloseTo(before * 1.5, 0)
    expect(percent()).toBe('150%')
  })

  it('leaves them to be read through by the keyboard, unless something else was pressed', async () => {
    await open({ reviews: [withFiles()] }, 1440, 420)
    ;(document.activeElement as HTMLElement | null)?.blur()
    await userEvent.keyboard(' ')
    await expect.poll(() => pane().scrollTop).toBeGreaterThan(40)
    await userEvent.keyboard('{Home}')
    await expect.poll(() => pane().scrollTop).toBe(0)
    await userEvent.keyboard('{ArrowDown}')
    await expect.poll(() => pane().scrollTop).toBeGreaterThan(20)
    await userEvent.keyboard('{Home}')
    await expect.poll(() => pane().scrollTop).toBe(0)
    // the rules were pressed last: the keys are theirs
    await page.getByTestId('bench-side').getByRole('tabpanel').click()
    await userEvent.keyboard('{End}')
    await new Promise((settle) => setTimeout(settle, 300))
    expect(pane().scrollTop).toBe(0)
  })
})

describe('the columns of the bench', () => {
  const wide = (selector: string) =>
    Math.round(document.querySelector(selector)!.getBoundingClientRect().width)
  const widths = () => ({
    filed: wide('[data-filed]'),
    papers: wide('[data-testid="bench-middle"]'),
    side: wide('[data-bench-side]'),
  })
  const between = (name: string) => page.getByRole('separator', { name })
  const drag = async (name: string, by: number) => {
    const handle = between(name).element() as HTMLElement
    const from = handle.getBoundingClientRect()
    const say = (type: string, x: number) =>
      handle.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          button: 0,
          pointerId: 1,
          clientX: x,
          clientY: 300,
        }),
      )
    handle.setPointerCapture = () => {}
    say('pointerdown', from.left)
    say('pointermove', from.left + by / 2)
    say('pointermove', from.left + by)
    say('pointerup', from.left + by)
  }

  it('are as wide as their reader leaves them, and are so on the next page at once', async () => {
    await open({ reviews: [withFiles()] })
    const before = widths()
    await drag('申报内容栏宽度', 100)
    await drag('右侧栏宽度', -60)
    await expect
      .poll(widths)
      .toEqual({ filed: before.filed + 100, papers: before.papers - 160, side: before.side + 60 })
    const kept = JSON.parse(localStorage.getItem('qualy.ui')!) as { values: object }
    expect(kept.values).toMatchObject({
      'lead-column-width': before.filed + 100,
      'side-column-width': before.side + 60,
    })
    // before any script of a page has run its root says them already
    const root = document.documentElement.style
    expect(root.getPropertyValue('--q-lead-column-width')).toBe(`${before.filed + 100}px`)
    // and a double press gives them back to the page
    await between('申报内容栏宽度').dblClick()
    await between('右侧栏宽度').dblClick()
    await expect.poll(widths).toEqual(before)
  })

  it('are moved by the arrows as well, and leave the papers room to be read', async () => {
    await open({ reviews: [withFiles()] })
    const before = widths()
    ;(between('申报内容栏宽度').element() as HTMLElement).focus()
    await userEvent.keyboard('{ArrowRight}')
    await expect.poll(() => widths().filed).toBe(before.filed + 16)
    await userEvent.keyboard('{End}')
    await expect.poll(() => widths().papers).toBe(320)
    // a smaller window takes it from the claim, and gives it back
    await page.viewport(1200, 900)
    await expect.poll(() => widths().papers).toBe(320)
    expect(document.documentElement.scrollWidth).toBe(1200)
    await userEvent.keyboard('{Home}')
    await expect.poll(() => widths().filed).toBe(320)
  })
})
