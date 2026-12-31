import { useState } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToReadableStream } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { broughtAhead, type Brought, useBringing } from '@qualy/ui/brought-ahead'

// A part of a page whose code comes before anybody asks for it: there at once
// where it has come, waited for where it has not, and left as a server drew it
// until then.

type Part = Brought<{ name: string }>['Part']
const WAITS = <p data-testid="waits">等待</p>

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
function Page({ Part, ahead }: { Part: Part; ahead?: () => Promise<unknown> }) {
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
      {on && <Part meanwhile={WAITS} name={name} />}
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
    await render(<Page Part={Part} ahead={bring} />)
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
    await render(<Page Part={Part} />)
    await press('打开').click()
    await expect.element(page.getByTestId('waits')).toBeVisible()
    come(Counts)
    await expect.element(page.getByTestId('part')).toBeVisible()
    const first = page.getByTestId('part').element().textContent
    // its code has come by now, and what stands there does not begin anew for it
    void bring()
    come(Counts)
    await press('改名').click()
    await expect.element(page.getByTestId('part')).toHaveTextContent(first.replace('甲', '乙'))
  })

  const Says = ({ name }: { name: string }) => <p data-testid="part">{name}</p>
  /** a page that opens on the part, and says itself what it hands to it */
  const Opens = ({ Part }: { Part: Part }) => {
    const [name, setName] = useState('甲')
    return (
      <>
        <button type="button" onClick={() => setName('乙')}>
          {name}
        </button>
        <Part meanwhile={WAITS} name={name} />
      </>
    )
  }
  /** as a server draws it, which has the code of everything */
  const drawn = async () => {
    const { Part } = broughtAhead(() => Promise.resolve(Says))
    const html = await renderToReadableStream(<Opens Part={Part} />)
    await html.allReady
    const host = document.createElement('div')
    document.body.append(host)
    host.innerHTML = await new Response(html).text()
    return host
  }
  /** what has stood in the page since, whether or not anybody could have seen it */
  const watched = (host: HTMLElement) => {
    const seen = new Set<string>()
    const look = () => {
      for (const one of host.querySelectorAll<HTMLElement>('[data-testid]'))
        seen.add(one.dataset['testid']!)
      if (host.querySelector('[data-testid="part"]') === null) seen.add('nothing')
    }
    const watch = new MutationObserver(look)
    watch.observe(host, { childList: true, subtree: true })
    look()
    return { seen, end: () => watch.disconnect() }
  }

  const part = (host: HTMLElement) => host.querySelector('[data-testid="part"]')?.textContent
  /** presses until the page, taken over by now, hands something else to the part */
  const change = (host: HTMLElement) =>
    expect
      .poll(() => {
        const button = host.querySelector('button')!
        button.click()
        return button.textContent
      })
      .toBe('乙')

  it('stays as a server drew it until its code is here, whatever changes until then', async () => {
    const host = await drawn()
    const { seen, end } = watched(host)
    let come: (part: typeof Says) => void = () => {}
    const { Part } = broughtAhead(() => new Promise<typeof Says>((resolve) => (come = resolve)))
    const failures: unknown[] = []
    const root = hydrateRoot(host, <Opens Part={Part} />, {
      onRecoverableError: (error) => failures.push(error),
    })
    try {
      await change(host)
      // longer than React waits before it puts up what stands in the place of a part
      await new Promise((settled) => setTimeout(settled, 400))
      expect(part(host)).toBe('甲')
      come(Says)
      await expect.poll(() => part(host)).toBe('乙')
      expect([...seen]).toEqual(['part'])
      expect(failures).toEqual([])
    } finally {
      end()
      root.unmount()
      host.remove()
    }
  })
})
