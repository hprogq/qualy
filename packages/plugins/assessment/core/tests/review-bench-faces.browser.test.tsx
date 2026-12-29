import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { commands, page, userEvent } from 'vitest/browser'
import { DEFAULT_VIEWPORT, openScene, otherOf, withFiles } from './support/bench.tsx'

// What stands beside a claim, or in turn with it on a phone: chosen by its
// name, or brought along with a swipe.

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

const strip = () => document.querySelector<HTMLElement>('[data-faces]')!
const tab = (name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) })
/** how many of them lie before what is in sight */
const along = () => strip().scrollLeft / strip().clientWidth
/** the ones nobody can reach at the moment */
const away = () => [...strip().children].map((one) => one.hasAttribute('inert'))
const moving = () => strip().dataset['moving'] !== undefined

const open = async (width: number, height: number) => {
  await page.viewport(width, height)
  await openScene({
    reviews: [withFiles()],
    others: Array.from({ length: 30 }, (_, n) => otherOf(n + 1)),
  })
  await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible()
  // the ones beside it are put there once it is there itself
  await expect
    .poll(() => [...strip().children].every((one) => one.childElementCount > 0))
    .toBe(true)
}

describe('the faces beside a claim', () => {
  beforeAll(() => commands.emulateMedia({ reducedMotion: 'no-preference' }))
  afterAll(() => commands.emulateMedia({ reducedMotion: 'reduce' }))

  it('come along with a swipe, one at a time, the line under the names with them', async () => {
    await open(1440, 900)
    expect(away()).toEqual([false, true, true])
    const lines: number[] = []
    const watch = new MutationObserver(() => {
      const [name] = [...document.querySelectorAll<HTMLElement>('[data-bench-side] [role="tab"]')]
      const line = name?.parentElement?.querySelector<HTMLElement>(':scope > span:last-child')
      if (line !== null && line !== undefined && line.offsetWidth > 0)
        lines.push(
          Math.round(line.getBoundingClientRect().left - name!.getBoundingClientRect().left),
        )
    })
    watch.observe(document.querySelector('[data-bench-side]')!, {
      attributes: true,
      subtree: true,
    })
    // as hard as it is thrown, it goes to the next one
    await userEvent.wheel(strip(), { delta: { x: 320 } })
    await expect.element(tab('审核过程')).toHaveAttribute('aria-selected', 'true')
    await expect.poll(moving).toBe(false)
    watch.disconnect()
    expect(along()).toBeCloseTo(1, 1)
    expect(away()).toEqual([true, false, true])
    // it was seen between the two names on its way
    expect(lines.some((left) => left > 0)).toBe(true)
    // and too little of a push leaves the one that was there
    await userEvent.wheel(strip(), { delta: { x: 40 } })
    await expect.poll(() => moving() || along() === 1).toBe(true)
    await expect.poll(() => !moving() && Math.abs(along() - 1) < 0.02).toBe(true)
    await expect.element(tab('审核过程')).toHaveAttribute('aria-selected', 'true')
  })

  it('are there at once where their name is pressed, or a key leads to them', async () => {
    await open(1440, 900)
    const press = (name: string) => {
      ;(tab(name).element() as HTMLElement).click()
      return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    }
    await press('其他申报')
    expect(along()).toBeCloseTo(2, 1)
    expect(moving()).toBe(false)
    expect(away()).toEqual([true, true, false])
    ;(tab('其他申报').element() as HTMLElement).focus()
    await userEvent.keyboard('{ArrowLeft}')
    await expect.element(tab('审核过程')).toHaveFocus()
    await expect.poll(along).toBeCloseTo(1, 1)
  })

  it('are reached and gone through by the keys, whether there is anything to press in them or not', async () => {
    await open(1440, 900)
    ;(tab('审核过程').element() as HTMLElement).click()
    ;(tab('审核过程').element() as HTMLElement).focus()
    await userEvent.keyboard('{Tab}')
    // the one in sight, and none of those beside it
    expect(document.activeElement?.getAttribute('role')).toBe('tabpanel')
    expect(document.activeElement?.getAttribute('aria-label')).toBe('审核过程')
  })

  it('keep the place each was read to, and the one in sight at any width', async () => {
    await open(1440, 900)
    const read = () =>
      strip().querySelector<HTMLElement>(':scope > :not([inert]) [role="tabpanel"]')!
    await tab('其他申报').click()
    read().scrollTop = 240
    await tab('评审依据').click()
    expect(read().scrollTop).toBe(0)
    await tab('其他申报').click()
    expect(read().scrollTop).toBe(240)
    await page.viewport(1280, 800)
    await expect.poll(along).toBeCloseTo(2, 2)
    await expect.element(tab('其他申报')).toHaveAttribute('aria-selected', 'true')
  })

  it('take turns with the claim on a phone, what it comes to under all of them', async () => {
    await open(390, 844)
    await expect.element(page.getByTestId('bench-fields')).toBeVisible()
    await userEvent.wheel(strip(), { delta: { x: 300 } })
    await expect.element(tab('评审依据')).toHaveAttribute('aria-selected', 'true')
    await expect.poll(moving).toBe(false)
    await expect.element(page.getByTestId('bench-basis')).toBeInViewport()
    await expect.element(page.getByTestId('bench-fields')).not.toBeInViewport()
    await expect.element(page.getByTestId('bench-worth')).toBeInViewport()
    expect(document.documentElement.scrollWidth).toBe(390)
  })
})
