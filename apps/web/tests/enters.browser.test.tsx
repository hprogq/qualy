import { useEffect, useState } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { commands, page } from 'vitest/browser'
import { Enters, type Entering } from '@qualy/ui/enters'
import { Outline } from '@qualy/ui/outline'

// How the parts of a page come that somebody goes to: one after another from
// where it is begun to be read, or clear where an outline has stood for them,
// and with nothing left on them once they are there.

const BESIDE: readonly Entering[] = [{ of: '[data-line]', from: 'start' }]
const PARTS: readonly Entering[] = [{ of: '[data-part]', from: 'below' }]
const ROW = { height: 60 }

function Sheet({ turn }: { turn: string }) {
  return (
    <Enters turn={turn} beside={BESIDE} parts={PARTS}>
      <p data-line="one">目录</p>
      {['first', 'second', 'third'].map((name) => (
        <div key={name} data-part={name} style={ROW}>
          {turn} {name}
        </div>
      ))}
      <div data-part="held" style={{ ...ROW, opacity: 0.5 }}>
        不可选
      </div>
      <div data-part="far" style={{ marginTop: 4000 }}>
        窗口之外
      </div>
    </Enters>
  )
}

/** a page that is there, from which one goes to the sheet, and on in it */
function Page({ waits = 0 }: { waits?: number }) {
  const [at, setAt] = useState<'here' | 'waits' | 'one' | 'two'>('here')
  useEffect(() => {
    if (at !== 'waits') return
    const timer = setTimeout(() => setAt('one'), waits)
    return () => clearTimeout(timer)
  }, [at, waits])
  return (
    <>
      <button type="button" onClick={() => setAt(waits === 0 ? 'one' : 'waits')}>
        打开
      </button>
      <button type="button" onClick={() => setAt('two')}>
        下一页
      </button>
      {at === 'waits' && <Outline>轮廓</Outline>}
      {(at === 'one' || at === 'two') && <Sheet turn={at} />}
    </>
  )
}

const part = (name: string) => document.querySelector<HTMLElement>(`[data-part="${name}"]`)!
const line = () => document.querySelector<HTMLElement>('[data-line]')!
interface Told {
  readonly delay: number
  readonly opacity: readonly number[]
  readonly moves: boolean
}
const told = (thing: HTMLElement): Told | null => {
  const effects = thing.getAnimations().map((one) => one.effect as KeyframeEffect)
  const of = (name: string) =>
    effects.find((effect) => effect.getKeyframes().some((frame) => name in frame))
  const opacity = of('opacity')
  return opacity === undefined
    ? null
    : {
        delay: Number(opacity.getTiming().delay),
        opacity: opacity.getKeyframes().map((frame) => Number(frame['opacity'])),
        moves: of('transform') !== undefined,
      }
}
/** brings everything that is on its way to where it goes */
const over = async () => {
  for (const one of document.getAnimations()) one.finish()
  await vi.waitFor(() => expect(part('first').getAnimations()).toHaveLength(0))
}

beforeAll(() => commands.emulateMedia({ reducedMotion: 'no-preference' }))
afterAll(() => commands.emulateMedia({ reducedMotion: 'reduce' }))

describe('a page whose parts come onto it', () => {
  it('has them come one after another down the page, and leaves nothing on them', async () => {
    await render(<Page />)
    await page.getByRole('button', { name: '打开' }).click()
    const delays = ['first', 'second', 'third'].map((name) => told(part(name))!.delay)
    expect(delays).toEqual([...delays].sort((a, b) => a - b))
    expect(delays[2]).toBeGreaterThan(delays[0]!)
    expect(told(part('first'))).toMatchObject({ opacity: [0, 1], moves: true })
    expect(told(line())).toMatchObject({ opacity: [0, 1], moves: true })
    // what nobody may press now is as faint afterwards as it is without this
    expect(told(part('held'))!.opacity).toEqual([0, 0.5])
    // and what is out of sight has nobody to come for
    expect(told(part('far'))).toBeNull()
    await over()
    await vi.waitFor(() => {
      expect(part('first').getAttribute('style')).toBe('height: 60px;')
      expect(getComputedStyle(part('held')).opacity).toBe('0.5')
    })
  })

  it('brings only what each turn has brought, once it is there', async () => {
    await render(<Page />)
    await page.getByRole('button', { name: '打开' }).click()
    await over()
    await page.getByRole('button', { name: '下一页' }).click()
    await expect.element(page.getByText('two first')).toBeInTheDocument()
    expect(told(part('first'))).toMatchObject({ opacity: [0, 1], moves: true })
    expect(told(line())).toBeNull()
  })

  it('grows clear in the place of an outline that was seen, and does not move there', async () => {
    await render(<Page waits={260} />)
    await page.getByRole('button', { name: '打开' }).click()
    await expect.element(page.getByText('one first')).toBeInTheDocument()
    const { opacity, moves } = told(part('first'))!
    expect(moves).toBe(false)
    expect(opacity[0]).toBeGreaterThan(0)
    expect(opacity[1]).toBe(1)
  })

  it('takes one that stood for a moment for none', async () => {
    await render(<Page waits={1} />)
    await page.getByRole('button', { name: '打开' }).click()
    await expect.element(page.getByText('one first')).toBeInTheDocument()
    expect(told(part('first'))).toMatchObject({ opacity: [0, 1], moves: true })
  })

  it('stands still on the first screen of a document, and for whoever wants less motion', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    host.innerHTML = renderToString(<Sheet turn="one" />)
    const root = hydrateRoot(host, <Sheet turn="one" />)
    try {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      expect(told(part('first'))).toBeNull()
    } finally {
      root.unmount()
      host.remove()
    }
    await commands.emulateMedia({ reducedMotion: 'reduce' })
    try {
      await render(<Page />)
      await page.getByRole('button', { name: '打开' }).click()
      await expect.element(page.getByText('one first')).toBeInTheDocument()
      expect(told(part('first'))).toBeNull()
    } finally {
      await commands.emulateMedia({ reducedMotion: 'no-preference' })
    }
  })
})
