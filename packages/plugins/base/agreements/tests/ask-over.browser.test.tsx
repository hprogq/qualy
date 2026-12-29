import { useState } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import AskOver from '../src/client/AskOver.tsx'
import type { OwnAgreement } from '../src/client/api.ts'
import { askedOf, server } from './support/asked.tsx'
import { renderScreen } from './support/screen.tsx'

// Something to answer that comes up over a page somebody is working on. The
// page stays, with all that was typed on it, and gets the keyboard back.

let mounted = 0
function Work() {
  const [serial] = useState(() => (mounted += 1))
  return (
    <label>
      说明
      <textarea data-testid="work" data-serial={serial} rows={4} />
    </label>
  )
}

const work = () => page.getByTestId('work')
const typed = () => (work().element() as HTMLTextAreaElement).value
const over = () => page.getByRole('dialog')

/** a page that was opened with nothing to answer, and has something by now */
const open = async (asked: readonly OwnAgreement[]) => {
  const said = server(asked, { first: 'agreements/ask' } as never)
  await renderScreen({
    client: said.client,
    route: '/work',
    routes: [
      {
        path: '/work',
        element: (
          <>
            <Work />
            <AskOver />
          </>
        ),
      },
    ],
  })
  return said
}

beforeEach(() => page.viewport(1280, 800))

describe('something to answer over an open page', () => {
  it('leaves what was being written as it is, and hands the keyboard back', async () => {
    const said = await open([askedOf()])
    await work().click()
    await userEvent.keyboard('写到一半的说明')
    const area = work().element() as HTMLTextAreaElement
    area.setSelectionRange(2, 2)
    const serial = area.dataset['serial']
    // not in the middle of the typing
    expect(over().elements()).toHaveLength(0)

    await expect.element(over(), { timeout: 4_000 }).toBeVisible()
    // the keyboard is on no key: a word still being typed answers nothing
    await userEvent.keyboard(' {Enter}')
    await expect.element(over()).toBeVisible()
    expect(said.sent).toEqual([])
    // and there is no way round it
    await userEvent.keyboard('{Escape}')
    await expect.element(over()).toBeVisible()

    await over().getByRole('button', { name: '同意', exact: true }).click()
    await expect.element(over()).not.toBeInTheDocument()
    expect(said.sent).toEqual([['things.read', { answer: 'agreed', digest: 'now' }]])
    expect(typed()).toBe('写到一半的说明')
    expect((work().element() as HTMLElement).dataset['serial']).toBe(serial)
    await expect.poll(() => document.activeElement === area).toBe(true)
    await userEvent.keyboard('，')
    expect(typed()).toBe('写到，一半的说明')
  })

  it('waits for as long as somebody goes on typing', async () => {
    await open([askedOf()])
    await work().click()
    for (let at = 0; at < 6; at += 1) {
      await userEvent.keyboard('写')
      await new Promise((done) => setTimeout(done, 500))
      expect(over().elements()).toHaveLength(0)
    }
    await expect.element(over(), { timeout: 4_000 }).toBeVisible()
  })

  it('asks each of several, and then lets go', async () => {
    const other = askedOf({ code: 'things.kept', name: '保存资料' })
    const said = await open([askedOf(), other])
    await expect.element(over(), { timeout: 4_000 }).toBeVisible()
    await over().getByRole('button', { name: '不同意' }).click()
    await expect.poll(() => said.sent.length).toBe(1)
    await expect.element(over()).toBeVisible()
    await over().getByRole('button', { name: '不同意' }).click()
    await expect.element(over()).not.toBeInTheDocument()
    expect(said.sent).toEqual([
      ['things.read', { answer: 'declined' }],
      ['things.kept', { answer: 'declined' }],
    ])
  })

  it('is not there where there is nothing to answer', async () => {
    const said = await open([askedOf({ answer: 'agreed', due: false })])
    await expect.poll(() => said.reads.due).toBeGreaterThan(0)
    await new Promise((done) => setTimeout(done, 2_000))
    expect(over().elements()).toHaveLength(0)
    expect(said.reads.list).toBe(0)
  })
})
