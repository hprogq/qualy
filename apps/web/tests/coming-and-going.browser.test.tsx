import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { commands, page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { UiProvider } from '@qualy/ui/provider'
import { ContentsLine, FolioBody, SaveFoot } from '@qualy/ui/folio'
import { FreshPage } from '@qualy/ui/fresh-page'
import { Appear, Unfold } from '@qualy/ui/reveal'
import { toast, Toaster } from '@qualy/ui/toast'
import '../src/app.css'

// Parts of a page that come and go where they stand: what goes is held, as it
// last was, for as long as it takes to go, and takes no press on the way.

const moving = () => commands.emulateMedia({ reducedMotion: 'no-preference' })
afterEach(() => commands.emulateMedia({ reducedMotion: 'reduce' }))

const played = (of: Element) => getComputedStyle(of).animationName !== 'none'

describe('something that comes and goes where it stands', () => {
  function Bar({ first }: { first: string | null }) {
    const [says, setSays] = useState(first)
    return (
      <UiProvider scheme="light">
        <button type="button" onClick={() => setSays(says === null ? 'taken' : null)}>
          turn
        </button>
        <Appear show={says !== null}>
          <span data-testid="says">{says}</span>
        </Appear>
      </UiProvider>
    )
  }
  const turn = () => page.getByRole('button', { name: 'turn' }).click()
  const box = () => page.getByTestId('says').element().parentElement!

  it('comes in, and goes as it last was', async () => {
    await moving()
    await render(<Bar first={null} />)
    await turn()
    expect(played(box())).toBe(true)
    await turn()
    // it is said to nobody any more, and still says what it said
    expect(box().inert).toBe(true)
    expect(box().textContent).toBe('taken')
    await expect.element(page.getByTestId('says')).not.toBeInTheDocument()
  })

  it('is simply there where it was there with the page', async () => {
    await moving()
    await render(<Bar first="there" />)
    expect(played(box())).toBe(false)
  })
})

describe('what is added to a page that is there', () => {
  function Page() {
    const [more, setMore] = useState(false)
    return (
      <FreshPage>
        <button type="button" onClick={() => setMore(!more)}>
          unfold
        </button>
        <ContentsLine id="first" name="first" chosen={false} onPick={() => {}} />
        {more && <ContentsLine id="under" name="under" chosen={false} onPick={() => {}} />}
        <FolioBody key={String(more)} data-testid="body">
          {more ? 'other' : 'one'}
        </FolioBody>
        {more && (
          <SaveFoot
            says="1 change"
            dropLabel="drop"
            saveLabel="save"
            saving={false}
            onDrop={() => {}}
            onSave={() => {}}
          />
        )}
      </FreshPage>
    )
  }
  function Site() {
    const [gone, setGone] = useState(false)
    return (
      <UiProvider scheme="light">
        <button type="button" onClick={() => setGone(true)}>
          go
        </button>
        {gone && <Page />}
      </UiProvider>
    )
  }

  it('comes onto it, where what the page came with was simply there', async () => {
    await moving()
    await render(<Site />)
    await page.getByRole('button', { name: 'go' }).click()
    const line = (id: string) => document.querySelector(`[data-line="${id}"]`)!
    expect(played(line('first'))).toBe(false)
    expect(played(page.getByTestId('body').element())).toBe(false)
    await page.getByRole('button', { name: 'unfold' }).click()
    expect(played(line('under'))).toBe(true)
    expect(played(line('first'))).toBe(false)
    expect(played(page.getByTestId('body').element())).toBe(true)
    expect(played(document.querySelector('[data-slot="folio-foot"]')!)).toBe(true)
  })
})

describe('a field that opens out of its key', () => {
  it('lets go of its place the moment it is closed, and says once when it has folded', async () => {
    await moving()
    const closed = vi.fn()
    function Row() {
      const [open, setOpen] = useState(false)
      return (
        <UiProvider scheme="light">
          <div style={{ position: 'relative', display: 'flex', width: 320 }}>
            {!open && <h1 style={{ width: 200 }}>name</h1>}
            <Unfold show={open} onClosed={closed}>
              <div data-testid="field" style={{ width: 300, height: 40 }} />
            </Unfold>
          </div>
          <button type="button" onClick={() => setOpen(!open)}>
            turn
          </button>
        </UiProvider>
      )
    }
    await render(<Row />)
    const turn = page.getByRole('button', { name: 'turn' })
    await turn.click()
    const field = page.getByTestId('field')
    const before = field.element().getBoundingClientRect().left
    await new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(go)))
    ;(turn.element() as HTMLElement).click()
    await expect.element(page.getByRole('heading')).toBeVisible()
    // the name has its place back while the field still folds over it, where it was
    if (field.elements().length > 0) {
      expect(getComputedStyle(field.element().parentElement!).position).toBe('absolute')
      expect(Math.abs(field.element().getBoundingClientRect().left - before)).toBeLessThan(1)
    }
    await expect.element(field).not.toBeInTheDocument()
    expect(closed).toHaveBeenCalledTimes(1)
  })
})

describe('a word about what just happened', () => {
  it('is shown whenever it is said, and not at all once it was taken back', async () => {
    // before there is anything to show it in
    const back = toast.success('taken back')
    toast.dismiss(back)
    toast.success('it is saved')
    await render(
      <UiProvider scheme="light">
        <Toaster />
      </UiProvider>,
    )
    await expect.element(page.getByText('it is saved')).toBeVisible()
    expect(page.getByText('taken back').elements()).toHaveLength(0)
    toast.dismiss()
    await expect.element(page.getByText('it is saved')).not.toBeInTheDocument()
  })
})
