import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { earlyPressesScript } from '../src/rsc/early-presses.ts'

// What is pressed before the page can hear it (src/rsc/early-presses.ts).
//
// The script runs as it does in a document: from its text, before anything
// of react's. Whether react has a node yet is told by the key react leaves on
// each node it takes over, which is put there here by hand.

const start = () => {
  // eslint-disable-next-line no-implied-eval -- the document's own way of running it
  new Function('root', `${earlyPressesScript}(root)`)(document.documentElement)
}
const takeOver = (node: Element) => {
  Object.assign(node, { __reactFiber$test: {} })
}
const sign = () => document.querySelector('#qualy-press-held')

/** a page as its html has it, and what each part of it was told */
const page = () => {
  document.body.innerHTML =
    '<main><a href="/next">Next</a><button>Add</button><button>Export</button><a href="#here">Here</a></main>'
  const heard: string[] = []
  const nodes = {
    link: document.querySelector<HTMLAnchorElement>('a[href="/next"]')!,
    add: document.querySelectorAll('button')[0]!,
    other: document.querySelectorAll('button')[1]!,
  }
  for (const [name, node] of Object.entries(nodes)) {
    node.addEventListener('click', (event) => {
      heard.push(`${name}${event.isTrusted ? '' : ' passed on'}`)
      event.preventDefault()
    })
  }
  return { heard, nodes }
}

afterEach(() => {
  window.qualyPresses?.release()
  delete window.qualyPresses
  sign()?.remove()
  document.body.innerHTML = ''
})

describe('what is pressed before the page can hear it', () => {
  it('is shown to have been pressed, and pressed again once it can be heard', async () => {
    const { heard, nodes } = page()
    start()
    await userEvent.click(nodes.add)
    await userEvent.click(nodes.add)
    expect(sign()).not.toBeNull()
    heard.length = 0
    takeOver(nodes.add)
    // once, however often it was pressed while nothing heard it
    await vi.waitFor(() => expect(heard).toEqual(['add passed on']))
    expect(sign()).toBeNull()
  })

  it('is tinted in its own shape, and round its words where it has none', async () => {
    const { nodes } = page()
    Object.assign(nodes.add.style, { borderRadius: '18px', width: '160px', height: '44px' })
    Object.assign(nodes.link.style, { display: 'block', width: '300px', height: '80px' })
    start()
    // where the document's own styles would put it
    const drawn = () => {
      const { left, top, width, height, borderRadius } = (sign() as HTMLElement).style
      const [x, y, w, h] = [left, top, width, height].map(Number.parseFloat)
      return { left: x, top: y, width: w, height: h, round: borderRadius }
    }
    await userEvent.click(nodes.add)
    const { left, top } = nodes.add.getBoundingClientRect()
    expect(drawn()).toEqual({ left, top, width: 160, height: 44, round: '18px' })
    await userEvent.click(nodes.link)
    const words = document.createRange()
    words.selectNodeContents(nodes.link)
    const says = words.getBoundingClientRect()
    const { round, ...tint } = drawn()
    expect(round).toBe('10px')
    for (const [side, at] of Object.entries({
      left: says.left - 10,
      top: says.top - 6,
      width: says.width + 20,
      height: says.height + 12,
    }))
      expect(tint[side as keyof typeof tint]).toBeCloseTo(at, 2)
  })

  it('keeps the last thing pressed, and lets go of the one before it', async () => {
    const { heard, nodes } = page()
    start()
    await userEvent.click(nodes.add)
    await userEvent.click(nodes.other)
    heard.length = 0
    takeOver(nodes.add)
    takeOver(nodes.other)
    await vi.waitFor(() => expect(heard).toEqual(['other passed on']))
  })

  it('does not follow a link with a new document, unless it is asked twice', async () => {
    const { nodes } = page()
    start()
    const natively: boolean[] = []
    document.addEventListener('click', (event) => natively.push(!event.defaultPrevented), {
      capture: true,
    })
    await userEvent.click(nodes.link)
    expect(natively).toEqual([false])
    await userEvent.click(nodes.link)
    expect(natively).toEqual([false, true])
  })

  it('leaves alone what react hears, and everything once the page has begun to hear', async () => {
    const { heard, nodes } = page()
    start()
    takeOver(nodes.add)
    await userEvent.click(nodes.add)
    expect(heard).toEqual(['add'])
    expect(sign()).toBeNull()
    window.qualyPresses!.release()
    await userEvent.click(nodes.other)
    expect(heard).toEqual(['add', 'other'])
    expect(sign()).toBeNull()
  })
})
