import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { bootTestLayoutPreferences } from '@qualy/testkit/browser'
import { DEFAULT_VIEWPORT, openClaims } from './support/claims-pages.tsx'

// The columns of a table: what a head says of the rows it holds back or puts
// in order, and how wide a reader makes a column.

const forget = () => {
  localStorage.removeItem('qualy.columns')
  document.documentElement.removeAttribute('style')
  bootTestLayoutPreferences()
}
beforeEach(forget)
afterEach(async () => {
  forget()
  await page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height)
})

const open = async (at = '', width = 1440) => {
  await page.viewport(width, 900)
  await openClaims({ at })
  await expect.element(page.getByTestId('claims-table')).toBeVisible()
}
const table = () => page.getByTestId('claims-table').element() as HTMLTableElement
const head = (key: string) => table().querySelector<HTMLElement>(`thead [data-column="${key}"]`)!
/** what the table goes by in: the first box round it that has a width of its own */
const room = () => {
  let box = table().parentElement!
  while (box.clientWidth === 0) box = box.parentElement!
  return box
}
const wide = (key: string) => Math.round(head(key).getBoundingClientRect().width)
const edge = (name: string) => page.getByRole('separator', { name: `「${name}」列宽` })

const drag = (of: HTMLElement, by: number) => {
  const { left, width, top } = of.getBoundingClientRect()
  const at = (x: number) => ({
    bubbles: true,
    button: 0,
    pointerId: 1,
    clientX: left + width / 2 + x,
    clientY: top + 20,
  })
  // no pointer of the test's own is down to be captured
  of.setPointerCapture = () => {}
  of.dispatchEvent(new PointerEvent('pointerdown', at(0)))
  of.dispatchEvent(new PointerEvent('pointermove', at(by / 2)))
  of.dispatchEvent(new PointerEvent('pointermove', at(by)))
  of.dispatchEvent(new PointerEvent('pointerup', at(by)))
}

describe('the head of a column', () => {
  it('says that it holds rows back, and which gives them their order', async () => {
    await open(`?f=${encodeURIComponent('{"state":["settled"]}')}&sort=-worth`)
    const narrowed = (key: string) => head(key).querySelector('[role="img"][aria-label="已筛选"]')
    await expect.poll(() => narrowed('state')).not.toBeNull()
    expect(narrowed('worth')).toBeNull()
    expect(head('worth').getAttribute('aria-sort')).toBe('descending')
    expect(head('state').getAttribute('aria-sort')).not.toBe('descending')
  })
})

describe('how wide a column is', () => {
  it('is the reader’s to change, moves nothing before it, and is kept', async () => {
    await open()
    const before = { person: wide('person'), called: wide('called'), filed: wide('filed') }
    drag(edge('申报内容').element() as HTMLElement, 90)
    await expect.poll(() => wide('called')).toBe(before.called + 90)
    // and is said to whoever moves it by ear
    await expect
      .element(edge('申报内容'))
      .toHaveAttribute('aria-valuenow', String(before.called + 90))
    expect(wide('person')).toBe(before.person)
    expect(wide('filed')).toBe(before.filed)
    // what there is no room for goes by in the table, never in the window
    expect(room().scrollWidth).toBeGreaterThan(room().clientWidth)
    expect(document.documentElement.scrollWidth).toBe(1440)
    // another document of this browser has it before anything is drawn
    document.documentElement.removeAttribute('style')
    expect(wide('called')).toBe(before.called)
    bootTestLayoutPreferences()
    expect(wide('called')).toBe(before.called + 90)
  })

  it('leaves what a narrower one gave up empty rather than widening the others', async () => {
    await open()
    const before = { person: wide('person'), item: wide('item'), worth: wide('worth') }
    drag(edge('申报内容').element() as HTMLElement, -60)
    await expect.poll(() => localStorage.getItem('qualy.columns')).not.toBeNull()
    expect(wide('person')).toBe(before.person)
    expect(wide('item')).toBe(before.item)
    expect(wide('worth')).toBe(before.worth)
    expect(table().getBoundingClientRect().width).toBeCloseTo(room().clientWidth, 0)
  })

  it('goes by the arrows, by what stands in it, and back to the usual one', async () => {
    await open()
    const before = wide('called')
    ;(edge('申报内容').element() as HTMLElement).focus()
    await userEvent.keyboard('{ArrowRight}')
    await expect.poll(() => wide('called')).toBe(before + 16)
    await userEvent.keyboard('{Enter}')
    // nothing in it is cut any more, and it is no wider than that takes
    await expect
      .poll(() =>
        [...table().querySelectorAll<HTMLElement>('[data-of="called"] *')].every(
          (one) => one.scrollWidth <= one.clientWidth || one.clientWidth === 0,
        ),
      )
      .toBe(true)
    await page.getByTestId('column-key').filter({ hasText: '申报内容' }).click()
    await page.getByRole('button', { name: '恢复默认列宽' }).click()
    await expect.poll(() => wide('called')).toBe(before)
    expect(JSON.parse(localStorage.getItem('qualy.columns')!).tables).toEqual({})
  })
})
