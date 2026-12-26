import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { FormDialog } from '@qualy/ui/admin'
import { UiProvider } from '@qualy/ui/provider'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import '../src/app.css'

// A window about something still being asked for comes up with its answer, and
// without it only where that takes longer than a moment.

function Asking({ after }: { after: number }) {
  const [open, setOpen] = useState(false)
  const [told, setTold] = useState(false)
  return (
    <UiProvider scheme="light">
      <button
        type="button"
        onClick={() => {
          setTold(false)
          setOpen(true)
          setTimeout(() => setTold(true), after)
        }}
      >
        ask
      </button>
      <FormDialog open={open} waits={!told} title="Question" onClose={() => setOpen(false)}>
        <p style={{ height: told ? 240 : 40 }}>{told ? 'answer' : 'waiting'}</p>
      </FormDialog>
    </UiProvider>
  )
}

/** what the window said, from the first moment it stood */
const said = () => {
  const seen: string[] = []
  new MutationObserver(() => {
    const words = document.querySelector('[role="dialog"] p')?.textContent
    if (words != null && seen.at(-1) !== words) seen.push(words)
  }).observe(document.body, { childList: true, subtree: true, characterData: true })
  return seen
}

describe('a window about something still being asked for', () => {
  it('comes up whole where the answer is there within a moment', async () => {
    await render(<Asking after={60} />)
    const seen = said()
    await page.getByRole('button', { name: 'ask' }).click()
    await expect.element(page.getByText('answer')).toBeVisible()
    expect(seen).toEqual(['answer'])
  })

  it('comes up without it where it takes longer, and stays for it', async () => {
    await render(<Asking after={900} />)
    const seen = said()
    await page.getByRole('button', { name: 'ask' }).click()
    await expect.element(page.getByText('waiting')).toBeVisible()
    await expect.element(page.getByText('answer')).toBeVisible()
    expect(seen).toEqual(['waiting', 'answer'])
  })
})
