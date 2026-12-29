import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { DropOver } from '@qualy/ui/drop-over'

// Files let go over a page that takes them, wherever on it that is.

const held = (names: readonly string[]) => {
  const data = new DataTransfer()
  for (const name of names) data.items.add(new File(['x'], name))
  return data
}
const say = (type: string, dataTransfer: DataTransfer, on: Element = document.body) => {
  const event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer })
  on.dispatchEvent(event)
  return event
}
const over = () => page.getByTestId('drop-over')

const open = async (disabled = false) => {
  const taken: string[][] = []
  function Sheet() {
    const [off] = useState(disabled)
    return (
      <DropOver
        disabled={off}
        says={(many) => `${String(many)} to be taken`}
        onFiles={(files) => taken.push(files.map(({ name }) => name))}
      >
        <p>a sheet</p>
        <div data-testid="own" onDrop={(event) => event.preventDefault()}>
          a place of its own
        </div>
      </DropOver>
    )
  }
  await render(<Sheet />)
  return taken
}

describe('files held over a page', () => {
  it('are counted before they are let go, and taken where they fall', async () => {
    const taken = await open()
    const files = held(['a.pdf', 'b.pdf'])
    // a page nothing may be let go over says no: this one has to say yes
    expect(say('dragenter', files).defaultPrevented).toBe(true)
    await expect.poll(() => over().element().textContent).toContain('2 to be taken')
    expect(say('drop', files).defaultPrevented).toBe(true)
    await expect.poll(() => over().elements().length).toBe(0)
    expect(taken).toEqual([['a.pdf', 'b.pdf']])
  })

  it('are forgotten when they leave the page, and not when they go on over it', async () => {
    const taken = await open()
    const files = held(['a.pdf'])
    say('dragover', files)
    await expect.element(over()).toBeVisible()
    const on = new DragEvent('dragleave', {
      bubbles: true,
      dataTransfer: files,
      relatedTarget: page.getByTestId('own').element(),
    })
    document.body.dispatchEvent(on)
    say('dragover', files)
    await expect.element(over()).toBeVisible()
    say('dragleave', files)
    await expect.poll(() => over().elements().length).toBe(0)
    expect(taken).toEqual([])
  })

  it('go to the part of it that has a place for them', async () => {
    const taken = await open()
    const files = held(['a.pdf'])
    say('dragenter', files)
    say('drop', files, page.getByTestId('own').element())
    await expect.poll(() => over().elements().length).toBe(0)
    expect(taken).toEqual([])
  })

  it('are nothing to a page that takes none, and neither are words', async () => {
    const taken = await open(true)
    expect(say('dragenter', held(['a.pdf'])).defaultPrevented).toBe(false)
    const words = new DataTransfer()
    words.setData('text/plain', 'a.pdf')
    expect(say('dragenter', words).defaultPrevented).toBe(false)
    expect(over().elements()).toHaveLength(0)
    expect(taken).toEqual([])
  })
})
