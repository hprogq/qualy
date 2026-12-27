import { Fragment, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { commands, page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { UiProvider } from '@qualy/ui/provider'
import { ContentsLine, ContentsList, FolioBody, FolioSheet, SaveFoot } from '@qualy/ui/folio'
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

describe('the lines under one that is unfolded', () => {
  function Lines() {
    const [open, setOpen] = useState(false)
    const line = (id: string, fold?: Parameters<typeof ContentsLine>[0]['fold']) => (
      <ContentsLine id={id} name={id} chosen={false} onPick={() => {}} {...(fold && { fold })} />
    )
    return (
      <UiProvider scheme="light">
        <div style={{ display: 'flex', width: 260, height: 400, flexDirection: 'column' }}>
          <ContentsList label="units">
            {line('over')}
            {line('folds', { open, label: 'unfold', onToggle: () => setOpen(!open) })}
            {open && ['one', 'two'].map((id) => <Fragment key={id}>{line(id)}</Fragment>)}
            {line('below')}
          </ContentsList>
        </div>
      </UiProvider>
    )
  }
  const line = (id: string) => document.querySelector<HTMLElement>(`[data-line="${id}"]`)!
  const ways = (id: string) =>
    line(id)
      .getAnimations()
      .filter((way) => !(way instanceof CSSAnimation) && !(way instanceof CSSTransition))
  const press = async () => {
    ;(page.getByRole('button', { name: 'unfold' }).element() as HTMLElement).click()
    await new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(go)))
  }

  it('make room for what comes out, and close up again', async () => {
    await moving()
    await render(<Lines />)
    const stood = line('below').getBoundingClientRect().top
    await press()
    const [away] = ways('below')
    expect(ways('over')).toHaveLength(0)
    // from where it stood, and not from where it is going to stand
    away!.pause()
    away!.currentTime = 0
    expect(line('below').getBoundingClientRect().top).toBeCloseTo(stood, 0)
    away!.finish()
    const under = line('below').getBoundingClientRect().top
    expect(under).toBeGreaterThan(stood + 60)
    await press()
    const [back] = ways('below')
    back!.pause()
    back!.currentTime = 0
    expect(line('below').getBoundingClientRect().top).toBeCloseTo(under, 0)
    back!.finish()
    expect(line('below').getBoundingClientRect().top).toBeCloseTo(stood, 0)
  })

  it('are simply there for whoever wants less motion', async () => {
    await render(<Lines />)
    await press()
    expect(ways('below')).toHaveLength(0)
  })
})

describe('whatever else is unfolded', () => {
  function Parts() {
    const [open, setOpen] = useState(false)
    return (
      <UiProvider scheme="light">
        <section>
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
            more
          </button>
          {open && <p data-testid="more" style={{ height: 80 }} />}
        </section>
        <p data-testid="after">after</p>
      </UiProvider>
    )
  }

  it('comes in after what stands under it has made room', async () => {
    await moving()
    await render(<Parts />)
    ;(page.getByRole('button', { name: 'more' }).element() as HTMLElement).click()
    await new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(go)))
    const of = (id: string) =>
      page
        .getByTestId(id)
        .element()
        .getAnimations()
        .map((way) => (way.effect as KeyframeEffect).getKeyframes()[0]!)
    expect(of('more').map(({ opacity }) => opacity)).toEqual(['0'])
    expect(of('after').map(({ translate }) => translate)).toEqual(['0px -80px'])
  })
})

describe('the bar of what is not saved', () => {
  function Sheet() {
    const [changed, setChanged] = useState(true)
    return (
      <UiProvider scheme="light">
        <div style={{ display: 'flex', width: 600, height: 300 }}>
          <FolioSheet label="sheet">
            <FolioBody>body</FolioBody>
            {changed && (
              <SaveFoot
                says="1 change"
                dropLabel="drop"
                saveLabel="save"
                saving={false}
                onDrop={() => setChanged(false)}
                onSave={() => {}}
              />
            )}
          </FolioSheet>
        </div>
      </UiProvider>
    )
  }
  const bars = () => document.querySelectorAll<HTMLElement>('[data-slot="folio-foot"]')

  it('goes back down as it last was, and takes no press on the way', async () => {
    await moving()
    await render(<Sheet />)
    ;(page.getByRole('button', { name: 'drop' }).element() as HTMLElement).click()
    await expect.poll(() => bars()[0]?.inert).toBe(true)
    expect(bars()).toHaveLength(1)
    expect(bars()[0]!.textContent).toContain('1 change')
    await expect.poll(() => bars().length).toBe(0)
  })

  it('is gone at once for whoever wants less motion', async () => {
    await render(<Sheet />)
    await page.getByRole('button', { name: 'drop' }).click()
    expect(bars()).toHaveLength(0)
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
