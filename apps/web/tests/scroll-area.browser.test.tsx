import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { describe, expect, it } from 'vitest'
import { render } from 'vitest-browser-react'
import { UiProvider } from '@qualy/ui/provider'
import { ScrollArea, ScrollAreaAutosize } from '@qualy/ui/scroll-area'
import '../src/app.css'

// A screen may scroll an area as it opens - to the part an address names, to
// the newest message, to the row that was open before - and it has to stay
// there. Left to itself the library lets its viewport scroll only once its
// bars are mounted. On that change WebKit lays out an area whose bar is styled
// away and whose content is a query container as if the content were empty,
// which leaves it at its top; so this runs in both engines.

const mount = (ui: React.ReactNode) => render(<UiProvider scheme="light">{ui}</UiProvider>)

const PORT = '[data-slot="scroll-area-viewport"]'
const portOf = () =>
  document.querySelector<HTMLElement>(PORT) ?? expect.fail('no scroll area on the page')

const frames = (count: number) =>
  new Promise<void>((done) => {
    const next = (left: number) =>
      left === 0 ? done() : requestAnimationFrame(() => next(left - 1))
    next(count)
  })

/** what a screen shows once its data has come, painted before its effects run */
function Later({ children }: { children: React.ReactNode }) {
  const [come, setCome] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setCome(true), 30)
    return () => clearTimeout(timer)
  }, [])
  return come ? children : null
}

/** an area that is taken 300 pixels down as it opens */
function Opened({ autosize = false }: { autosize?: boolean }) {
  const viewport = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    viewport.current!.scrollTop = 300
  }, [])
  const rows = (
    <div style={{ containerType: 'inline-size' }}>
      <section style={{ display: 'flex', flexDirection: 'column' }}>
        {Array.from({ length: 60 }, (_, index) => (
          <span key={index}>row {index}</span>
        ))}
      </section>
    </div>
  )
  return autosize ? (
    <ScrollAreaAutosize scrollbars="y" viewportRef={viewport} mah={200}>
      {rows}
    </ScrollAreaAutosize>
  ) : (
    <ScrollArea scrollbars="y" viewportRef={viewport} style={{ height: 200 }}>
      {rows}
    </ScrollArea>
  )
}

describe('an area scrolled as it opens', () => {
  it.each([
    { kind: 'of a height of its own', autosize: false },
    { kind: 'as tall as what it holds', autosize: true },
  ])('stays where it was put: $kind', async ({ autosize }) => {
    await mount(
      <Later>
        <Opened autosize={autosize} />
      </Later>,
    )
    await expect.poll(() => document.querySelector(PORT)).not.toBeNull()
    await frames(12)
    expect(portOf().scrollTop).toBe(300)
  })

  it('scrolls the ways its bars go from the first moment, and no other', async () => {
    const overflowOf = async (scrollbars: 'x' | 'y' | 'xy' | false) => {
      let first = ''
      const seen = () => {
        const { overflowX, overflowY } = getComputedStyle(portOf())
        return `${overflowX} ${overflowY}`
      }
      function Told() {
        useEffect(() => {
          first = seen()
        }, [])
        return (
          <ScrollArea scrollbars={scrollbars} style={{ height: 100 }}>
            rows
          </ScrollArea>
        )
      }
      const shown = await mount(<Told />)
      await frames(3)
      const settled = seen()
      await shown.unmount()
      return { first, settled }
    }
    expect(await overflowOf('y')).toEqual({ first: 'hidden scroll', settled: 'hidden scroll' })
    expect(await overflowOf('x')).toEqual({ first: 'scroll hidden', settled: 'scroll hidden' })
    expect(await overflowOf('xy')).toEqual({ first: 'scroll scroll', settled: 'scroll scroll' })
    expect(await overflowOf(false)).toEqual({ first: 'hidden hidden', settled: 'hidden hidden' })
  })
})
