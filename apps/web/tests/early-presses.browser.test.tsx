import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { earlyPressesScript } from '../src/rsc/early-presses.ts'

// What is pressed before the page can hear it (src/rsc/early-presses.ts).
//
// The script runs as it does in a document: from its text, before anything
// of react's. Whether react has a node yet is told by the key react leaves on
// each node it takes over, which is put there here by hand.

const start = () => {
  // eslint-disable-next-line no-implied-eval, no-new-func -- the document's own way of running it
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
  document.documentElement.removeAttribute('data-press-held')
  document.body.innerHTML = ''
})

describe('what is pressed before the page can hear it', () => {
  it('is shown to have been pressed, and pressed again once it can be heard', async () => {
    const { heard, nodes } = page()
    start()
    await userEvent.click(nodes.add)
    await userEvent.click(nodes.add)
    expect(sign()).not.toBeNull()
    expect(document.documentElement.hasAttribute('data-press-held')).toBe(true)
    heard.length = 0
    takeOver(nodes.add)
    // once, however often it was pressed while nothing heard it
    await vi.waitFor(() => expect(heard).toEqual(['add passed on']))
    expect(sign()).toBeNull()
    expect(document.documentElement.hasAttribute('data-press-held')).toBe(false)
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
