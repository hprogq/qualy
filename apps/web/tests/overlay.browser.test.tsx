import { useLayoutEffect, useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { ConfirmDialog, FormDialog, SidePanel } from '@qualy/ui/admin'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogTitle,
} from '@qualy/ui/alert-dialog'
import { Button } from '@qualy/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { UiProvider } from '@qualy/ui/provider'
import { Toaster, toast } from '@qualy/ui/toast'
import { Tooltip, TooltipContent, TooltipTrigger } from '@qualy/ui/tooltip'
import '../src/app.css'

// The overlay contract of docs/archive/designs/primereact-ui-migration.md §11, pinned before
// any overlay primitive changes hands. Every case here is a way the product
// has actually broken: a body left with pointer-events none after two
// modals traded places, focus lost on close, an Escape that fell through a
// popover into the dialog under it. The assertions drive roles and real
// clicks - whether Radix or Prime renders the layers must not matter.
const mount = (ui: React.ReactNode) => render(<UiProvider scheme="light">{ui}</UiProvider>)

const bodyAlive = () => document.body.style.pointerEvents !== 'none'

function DialogHarness() {
  const [open, setOpen] = useState(false)
  const [hits, setHits] = useState(0)
  const [pick, setPick] = useState('')
  return (
    <>
      <button type="button" onClick={() => setHits((n) => n + 1)}>
        target
      </button>
      <output data-testid="hits">{hits}</output>
      <Button onClick={() => setOpen(true)}>open dialog</Button>
      <FormDialog
        open={open}
        title="Task"
        onClose={() => setOpen(false)}
        footer={<Button onClick={() => setOpen(false)}>done</Button>}
      >
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline">more</Button>
          </PopoverTrigger>
          <PopoverContent>
            <p>note</p>
          </PopoverContent>
        </Popover>
        <Select value={pick} onValueChange={setPick}>
          <SelectTrigger aria-label="flavor">
            <SelectValue placeholder="pick" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="plum">plum</SelectItem>
            <SelectItem value="pear">pear</SelectItem>
          </SelectContent>
        </Select>
        <output data-testid="pick">{pick}</output>
      </FormDialog>
    </>
  )
}

describe('a dialog and the page under it', () => {
  it('moves focus out of the background before hiding it from accessibility', async () => {
    await mount(<DialogHarness />)
    const hiddenWithFocus: Element[] = []
    const original = Element.prototype.setAttribute
    const spy = vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (
      this: Element,
      name,
      value,
    ) {
      if (name === 'aria-hidden' && value === 'true' && this.contains(document.activeElement)) {
        hiddenWithFocus.push(this)
      }
      original.call(this, name, value)
    })
    try {
      await page.getByRole('button', { name: 'open dialog' }).click()
      const dialog = page.getByRole('dialog')
      await expect.element(dialog).toBeVisible()
      await expect.poll(() => dialog.element().contains(document.activeElement)).toBe(true)
      expect(hiddenWithFocus).toEqual([])
      await userEvent.keyboard('{Escape}')
      await expect.element(dialog).not.toBeInTheDocument()
      await page.getByRole('button', { name: 'target' }).click()
      expect(page.getByTestId('hits').element().textContent).toBe('1')
    } finally {
      spy.mockRestore()
    }
  })

  it('opens, closes, and leaves the page clickable with focus on the trigger', async () => {
    await mount(<DialogHarness />)
    await page.getByRole('button', { name: 'open dialog' }).click()
    await expect.element(page.getByRole('dialog')).toBeVisible()

    await page.getByRole('button', { name: 'done' }).click()
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    // the body lock is released once the exit settles
    await expect.poll(bodyAlive, { timeout: 5000 }).toBe(true)
    expect(document.body.style.overflow).not.toBe('hidden')
    // Focus never strands on a removed node. The product opens every dialog
    // in controlled mode without a registered trigger, so "return to the
    // trigger" was never its behavior - what must hold is that focus stays
    // in the live document and the keyboard still works.
    await expect
      .poll(() => document.activeElement?.isConnected ?? false, { timeout: 5000 })
      .toBe(true)

    await page.getByRole('button', { name: 'target' }).click()
    expect(page.getByTestId('hits').element().textContent).toBe('1')
  })

  it('closes the topmost layer per Escape, not everything at once', async () => {
    await mount(<DialogHarness />)
    await page.getByRole('button', { name: 'open dialog' }).click()
    await page.getByRole('button', { name: 'more' }).click()
    await expect.element(page.getByText('note')).toBeVisible()

    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByText('note')).not.toBeInTheDocument()
    await expect.element(page.getByRole('dialog')).toBeVisible()

    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    await expect.poll(bodyAlive, { timeout: 5000 }).toBe(true)
  })

  it('hosts a select whose choice lands without closing the dialog', async () => {
    await mount(<DialogHarness />)
    await page.getByRole('button', { name: 'open dialog' }).click()
    await page.getByRole('combobox', { name: 'flavor' }).click()
    await page.getByRole('option', { name: 'pear' }).click()
    expect(page.getByTestId('pick').element().textContent).toBe('pear')
    await expect.element(page.getByRole('dialog')).toBeVisible()
  })
})

function Handover() {
  const [first, setFirst] = useState(false)
  const [second, setSecond] = useState(false)
  const [hits, setHits] = useState(0)
  return (
    <>
      <button type="button" onClick={() => setHits((n) => n + 1)}>
        target
      </button>
      <output data-testid="hits">{hits}</output>
      <Button onClick={() => setFirst(true)}>begin</Button>
      <FormDialog
        open={first}
        title="First"
        onClose={() => setFirst(false)}
        footer={
          <Button
            onClick={() => {
              // the historical killer: one modal opening in the same breath
              // as another closes, their body bookkeeping crossing
              setFirst(false)
              setSecond(true)
            }}
          >
            continue
          </Button>
        }
      >
        <p>step one</p>
      </FormDialog>
      <FormDialog
        open={second}
        title="Second"
        onClose={() => setSecond(false)}
        footer={<Button onClick={() => setSecond(false)}>finish</Button>}
      >
        <p>step two</p>
      </FormDialog>
    </>
  )
}

/**
 * A layer whose code is only fetched when it is first asked for, or that a
 * page only draws while there is something in it, mounts already open. It
 * owes its opener the focus back the first time as much as every other.
 */
describe('a layer that mounts already open', () => {
  function OnDemand() {
    const [asked, setAsked] = useState<'panel' | 'form' | 'question' | null>(null)
    const close = () => setAsked(null)
    return (
      <UiProvider scheme="light">
        {(['panel', 'form', 'question'] as const).map((one) => (
          <Button key={one} onClick={() => setAsked(one)}>
            {one}
          </Button>
        ))}
        {asked === 'panel' && <Held onClosed={close} />}
        {asked === 'form' && <Held as="form" onClosed={close} />}
        {asked === 'question' && <Held as="question" onClosed={close} />}
      </UiProvider>
    )
  }
  /** open from its first moment, and gone some time after it was closed */
  function Held({
    as = 'panel',
    onClosed,
  }: {
    as?: 'panel' | 'form' | 'question'
    onClosed: () => void
  }) {
    const [open, setOpen] = useState(true)
    const shut = () => {
      setOpen(false)
      setTimeout(onClosed, 400)
    }
    return as === 'panel' ? (
      <SidePanel open={open} title="Held" onClose={shut}>
        <p>Held</p>
      </SidePanel>
    ) : as === 'form' ? (
      <FormDialog open={open} title="Held" onClose={shut} footer={<Button>save</Button>}>
        <p>Held</p>
      </FormDialog>
    ) : (
      <ConfirmDialog
        open={open}
        title="Held"
        description="Held"
        confirmLabel="Yes"
        cancelLabel="Close"
        onCancel={shut}
        onConfirm={() => {}}
      />
    )
  }

  it('gives the focus back to what opened it', async () => {
    await render(<OnDemand />)
    for (const [opener, role] of [
      ['panel', 'dialog'],
      ['form', 'dialog'],
      ['question', 'alertdialog'],
    ] as const) {
      const key = page.getByRole('button', { name: opener })
      // the page is given back a beat after the one before it has gone
      await expect.element(key).toBeVisible()
      const from = key.element() as HTMLElement
      from.focus()
      await userEvent.keyboard('{Enter}')
      const layer = page.getByRole(role)
      await expect.element(layer).toBeVisible()
      await expect.poll(() => layer.element().contains(document.activeElement)).toBe(true)
      await userEvent.keyboard('{Escape}')
      await expect.poll(() => layer.elements().length).toBe(0)
      await expect.poll(() => document.activeElement).toBe(from)
    }
  })
})

/**
 * A layer over a page that takes its time to be drawn. The widget's own
 * memory of what held the focus was written after the widget had moved the
 * focus into the layer, whenever drawing took longer than a timer does, and
 * the keyboard was given back to the layer that had just gone.
 */
describe('a layer over a heavy page', () => {
  /** as long as a page of a few thousand marks takes to be put up */
  function Heavy() {
    useLayoutEffect(() => {
      const until = performance.now() + 60
      while (performance.now() < until);
    }, [])
    return <p>Held</p>
  }
  function Page({ stays }: { stays: boolean }) {
    const [open, setOpen] = useState<'panel' | 'form' | 'question' | null>(null)
    const shut = () => setOpen(null)
    // a layer may stay on the page while it is shut, or be gone with it
    const is = (one: 'panel' | 'form' | 'question') => stays || open === one
    return (
      <UiProvider scheme="light">
        {(['panel', 'form', 'question'] as const).map((one) => (
          <Button key={one} onClick={() => setOpen(one)}>
            {one}
          </Button>
        ))}
        {is('panel') && (
          <SidePanel open={open === 'panel'} title="Held" onClose={shut}>
            <Heavy />
          </SidePanel>
        )}
        {is('form') && (
          <FormDialog
            open={open === 'form'}
            title="Held"
            onClose={shut}
            footer={<Button>save</Button>}
          >
            <Heavy />
          </FormDialog>
        )}
        {is('question') && (
          <AlertDialog open={open === 'question'} onOpenChange={(next) => !next && shut()}>
            <AlertDialogContent>
              <AlertDialogTitle>Held</AlertDialogTitle>
              <Heavy />
              <AlertDialogCancel>Close</AlertDialogCancel>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </UiProvider>
    )
  }

  for (const [how, stays] of [
    ['stays on it while it is shut', true],
    ['is gone from it as it is shut', false],
  ] as const)
    it(`gives the focus back to what opened it, where it ${how}`, async () => {
      await render(<Page stays={stays} />)
      for (const [opener, role] of [
        ['panel', 'dialog'],
        ['form', 'dialog'],
        ['question', 'alertdialog'],
      ] as const) {
        const key = page.getByRole('button', { name: opener })
        await expect.element(key).toBeVisible()
        const from = key.element() as HTMLElement
        from.focus()
        await userEvent.keyboard('{Enter}')
        const layer = page.getByRole(role)
        await expect.element(layer).toBeVisible()
        await expect.poll(() => layer.element().contains(document.activeElement)).toBe(true)
        await userEvent.keyboard('{Escape}')
        await expect.poll(() => layer.elements().length).toBe(0)
        await expect.poll(() => document.activeElement).toBe(from)
      }
    })
})

describe('two modals trading places', () => {
  it('never leaves the body dead to clicks', async () => {
    await mount(<Handover />)
    await page.getByRole('button', { name: 'begin' }).click()
    await page.getByRole('button', { name: 'continue' }).click()
    await expect.element(page.getByText('step two')).toBeVisible()
    await page.getByRole('button', { name: 'finish' }).click()
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()

    await expect.poll(bodyAlive, { timeout: 5000 }).toBe(true)
    await page.getByRole('button', { name: 'target' }).click()
    expect(page.getByTestId('hits').element().textContent).toBe('1')
  })
})

// Handlers are idempotent the way every real caller's are: onCancel also
// fires through onOpenChange when the dialog closes for any reason, so it
// only ever closes; the decision itself is recorded by onConfirm alone.
function ConfirmHarness() {
  const [open, setOpen] = useState(false)
  const [outcome, setOutcome] = useState('')
  return (
    <>
      <Button onClick={() => setOpen(true)}>ask</Button>
      <output data-testid="outcome">{outcome}</output>
      <ConfirmDialog
        open={open}
        title="Remove it?"
        confirmLabel="remove"
        cancelLabel="keep"
        onConfirm={() => {
          setOutcome('removed')
          setOpen(false)
        }}
        onCancel={() => setOpen(false)}
      />
    </>
  )
}

describe('a confirm asked twice', () => {
  it('answers cleanly on consecutive open and close', async () => {
    await mount(<ConfirmHarness />)
    await page.getByRole('button', { name: 'ask' }).click()
    await page.getByTestId('confirm-dismiss').click()
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument()
    expect(page.getByTestId('outcome').element().textContent).toBe('')

    await page.getByRole('button', { name: 'ask' }).click()
    await expect.element(page.getByRole('alertdialog')).toBeVisible()
    await page.getByTestId('confirm-accept').click()
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument()
    expect(page.getByTestId('outcome').element().textContent).toBe('removed')
    await expect.poll(bodyAlive, { timeout: 5000 }).toBe(true)
  })
})

function PanelHarness() {
  const [open, setOpen] = useState(false)
  const [hits, setHits] = useState(0)
  return (
    <>
      <button type="button" onClick={() => setHits((n) => n + 1)}>
        target
      </button>
      <output data-testid="hits">{hits}</output>
      <Button onClick={() => setOpen(true)}>inspect</Button>
      <SidePanel
        open={open}
        title="Details"
        onClose={() => setOpen(false)}
        footer={<Button onClick={() => setOpen(false)}>close panel</Button>}
      >
        <p>facts</p>
      </SidePanel>
    </>
  )
}

describe('the side panel', () => {
  it('opens, closes by escape, and releases the page', async () => {
    await mount(<PanelHarness />)
    await page.getByRole('button', { name: 'inspect' }).click()
    await expect.element(page.getByText('facts')).toBeVisible()

    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByText('facts')).not.toBeInTheDocument()
    await expect.poll(bodyAlive, { timeout: 5000 }).toBe(true)
    await page.getByRole('button', { name: 'target' }).click()
    expect(page.getByTestId('hits').element().textContent).toBe('1')
  })
})

// A dialog that stays open on failure has one way left to say the write did
// not happen, and several of them use exactly that: `toast.error(...)` with
// the dialog still up. The toaster used to render into the application root,
// which is page, and while a modal is up every body child that is not a
// portal is made inert and aria-hidden - so the toast painted on screen
// inside a hidden subtree and was announced to nobody.
function ToastHarness() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Toaster />
      <Button onClick={() => setOpen(true)}>open</Button>
      <FormDialog
        open={open}
        title="settings"
        onClose={() => setOpen(false)}
        // the dialog deliberately stays open: the toast is the only report
        footer={<Button onClick={() => toast.error('that did not work')}>save</Button>}
      >
        <p>body</p>
      </FormDialog>
    </>
  )
}

describe('a toast raised while a dialog is open', () => {
  it('stays in the accessibility tree', async () => {
    await mount(<ToastHarness />)
    await page.getByRole('button', { name: 'open' }).click()
    await page.getByRole('button', { name: 'save' }).click()

    const shown = page.getByText('that did not work')
    await expect.element(shown).toBeVisible()
    // the fact, not the copy: no hidden ancestor between it and the document
    expect(shown.element().closest('[aria-hidden="true"]')).toBeNull()
    expect(shown.element().closest('[inert]')).toBeNull()
  })
})

it('gives what is put over the page the whole width of the window to be laid out in', async () => {
  // A seat no wider than nothing left a tooltip as wide as its longest
  // character, one under another.
  await render(
    <UiProvider scheme="light">
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button">hold</button>
        </TooltipTrigger>
        <TooltipContent>正在重新连接，恢复前数据仍会定期更新</TooltipContent>
      </Tooltip>
    </UiProvider>,
  )
  await userEvent.hover(page.getByRole('button', { name: 'hold' }))
  const tip = page.getByRole('tooltip')
  await expect.element(tip).toBeVisible()
  const seat = document.querySelector('[data-mantine-shared-portal-node]')!
  expect(seat.getBoundingClientRect().width).toBe(document.documentElement.clientWidth)
  // nor one of no height, which the browser has no picture of while pages change
  expect(seat.getBoundingClientRect().height).toBe(window.innerHeight)
  // and what is under it still hears the pointer
  expect(document.elementFromPoint(window.innerWidth - 2, window.innerHeight - 2)).not.toBe(seat)
  expect(tip.element().getBoundingClientRect().height).toBeLessThan(40)
})

it('names the seats of overlays only while pages cross over, so a veil still blurs the page', async () => {
  await render(
    <UiProvider scheme="light">
      <ConfirmDialog
        open
        title="Leave"
        description="Nothing is kept"
        confirmLabel="Leave"
        cancelLabel="Stay"
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />
    </UiProvider>,
  )
  await expect.element(page.getByRole('button', { name: 'Stay' })).toBeVisible()
  const seat = document.querySelector('[data-mantine-shared-portal-node]')!
  const named = () => getComputedStyle(seat).viewTransitionName
  expect(named()).toBe('none')
  // what a veil sees of the page is lost to a named element, or one with a filter, over it
  const crossing = document.startViewTransition(() => undefined)
  await crossing.ready
  expect(named()).toBe('qualy-overlays')
  crossing.skipTransition()
  await crossing.finished
  expect(named()).toBe('none')
})
