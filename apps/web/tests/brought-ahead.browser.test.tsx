import { Suspense, useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { broughtAhead, useBringing } from '@qualy/ui/brought-ahead'

// A part of a page whose code comes before anybody asks for it: there at once
// where it has come, waited for where it has not.

let begun = 0
function Counts({ name }: { name: string }) {
  const [turn] = useState(() => (begun += 1))
  return (
    <p data-testid="part">
      {name} {turn}
    </p>
  )
}
/** a page that goes on to the part at a press, and says each thing it has shown */
function Page({ Part, ahead }: { Part: typeof Counts; ahead?: () => Promise<unknown> }) {
  const [on, setOn] = useState(false)
  const [name, setName] = useState('甲')
  useBringing(...(ahead === undefined ? [] : [{ bring: ahead }]))
  return (
    <>
      <button type="button" onClick={() => setOn(true)}>
        打开
      </button>
      <button type="button" onClick={() => setName('乙')}>
        改名
      </button>
      {on && (
        <Suspense fallback={<p data-testid="waits">等待</p>}>
          <Part name={name} />
        </Suspense>
      )}
    </>
  )
}
const press = (name: string) =>
  page.elementLocator(
    [...document.querySelectorAll('button')].find((one) => one.textContent === name)!,
  )
/** what stands where the part goes */
const shows = () =>
  ['waits', 'part'].filter((one) => document.querySelector(`[data-testid="${one}"]`) !== null)

describe('a part that is brought ahead', () => {
  it('is there with the press where its code has come, with nothing in its place before', async () => {
    const load = vi.fn(() => Promise.resolve(Counts))
    const { Part, bring } = broughtAhead(load)
    await render(<Page Part={Part as typeof Counts} ahead={bring} />)
    // nobody waits for it: it comes once the page has stood for a moment
    expect(load).not.toHaveBeenCalled()
    await expect.poll(() => load.mock.calls.length, { timeout: 3_000 }).toBe(1)
    await new Promise((settled) => setTimeout(settled, 0))
    const button = press('打开').element() as HTMLButtonElement
    button.click()
    await Promise.resolve()
    expect(shows()).toEqual(['part'])
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('is waited for where it has not, and is the same one afterwards', async () => {
    let come: (part: typeof Counts) => void = () => {}
    const { Part, bring } = broughtAhead(
      () => new Promise<typeof Counts>((resolve) => (come = resolve)),
    )
    await render(<Page Part={Part as typeof Counts} />)
    await press('打开').click()
    await expect.element(page.getByTestId('waits')).toBeVisible()
    come(Counts)
    await expect.element(page.getByTestId('part')).toBeVisible()
    const first = page.getByTestId('part').element().textContent
    // its code has come by now, and what stands there does not begin anew for it
    void bring()
    come(Counts)
    await press('改名').click()
    await expect.element(page.getByTestId('part')).toHaveTextContent(first!.replace('甲', '乙'))
  })
})
