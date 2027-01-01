import { useLayoutEffect, useRef, useState } from 'react'
import { describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Button } from '@qualy/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@qualy/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { ConfirmDialog, FormDialog, SidePanel } from '@qualy/ui/admin'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@qualy/ui/sheet'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@qualy/ui/tooltip'
import { UiProvider } from '@qualy/ui/provider'
import '../src/app.css'

// The interactive-widget contracts of the overlay family, asserted through
// roles, focus and native form facts. Everything here is a way an overlay
// substrate can genuinely differ; none of it says which substrate renders.
const mount = (ui: React.ReactNode) => render(<UiProvider scheme="light">{ui}</UiProvider>)

describe('the menu', () => {
  function MenuHarness() {
    const [said, setSaid] = useState('')
    return (
      <>
        <output data-testid="said">{said}</output>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline">actions</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onSelect={() => setSaid('renamed')}>rename</DropdownMenuItem>
            <DropdownMenuItem disabled>frozen</DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => setSaid('removed')}>
              remove
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </>
    )
  }

  it('opens, walks with arrows, answers Enter, and returns focus', async () => {
    await mount(<MenuHarness />)
    const trigger = page.getByRole('button', { name: 'actions' })
    await trigger.click()
    await expect.element(page.getByRole('menu')).toBeVisible()
    await expect.element(page.getByRole('menuitem', { name: 'frozen' })).toBeDisabled()
    await userEvent.keyboard('{ArrowDown}')
    await userEvent.keyboard('{Enter}')
    await expect.element(page.getByTestId('said')).toHaveTextContent('renamed')
    await expect.element(page.getByRole('menu')).not.toBeInTheDocument()
    // the keyboard journey ends where it began
    await expect.poll(() => document.activeElement?.textContent).toContain('actions')
  })

  it('Escape closes the menu and nothing else', async () => {
    await mount(<MenuHarness />)
    await page.getByRole('button', { name: 'actions' }).click()
    await expect.element(page.getByRole('menu')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('menu')).not.toBeInTheDocument()
  })

  it('hands the focus back on Escape the first time it is opened as much as later', async () => {
    await mount(<MenuHarness />)
    const trigger = page.getByRole('button', { name: 'actions' })
    for (const time of ['first', 'second']) {
      ;(trigger.element() as HTMLElement).focus()
      await userEvent.keyboard('{Enter}')
      await expect.element(page.getByRole('menu')).toBeVisible()
      await userEvent.keyboard('{Escape}')
      await expect.element(page.getByRole('menu')).not.toBeInTheDocument()
      await expect
        .poll(() => document.activeElement?.textContent, { message: time })
        .toBe('actions')
    }
  })

  it('leaves the focus where an action put it, however often it is opened', async () => {
    function Rename() {
      const [renaming, setRenaming] = useState(0)
      const name = useRef<HTMLInputElement>(null)
      useLayoutEffect(() => {
        if (renaming > 0) name.current?.focus()
      }, [renaming])
      return (
        <>
          <input ref={name} aria-label="name" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">actions</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => setRenaming((times) => times + 1)}>
                rename
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )
    }
    await mount(<Rename />)
    const name = page.getByRole('textbox', { name: 'name' })
    for (const time of ['first', 'second']) {
      await page.getByRole('button', { name: 'actions' }).click()
      await page.getByRole('menuitem', { name: 'rename' }).click()
      await expect.element(page.getByRole('menu')).not.toBeInTheDocument()
      // well past the moment a list that shuts hands the focus back
      await new Promise((settle) => setTimeout(settle, 60))
      expect(document.activeElement, time).toBe(name.element())
    }
  })

  it('leaves the focus on what was pressed outside it', async () => {
    await mount(
      <>
        <MenuHarness />
        <input aria-label="elsewhere" style={{ position: 'fixed', bottom: 8, right: 8 }} />
      </>,
    )
    await page.getByRole('button', { name: 'actions' }).click()
    await expect.element(page.getByRole('menu')).toBeVisible()
    const elsewhere = page.getByRole('textbox', { name: 'elsewhere' })
    await elsewhere.click()
    await expect.element(page.getByRole('menu')).not.toBeInTheDocument()
    await new Promise((settle) => setTimeout(settle, 60))
    expect(document.activeElement).toBe(elsewhere.element())
  })
})

describe('the popover', () => {
  function Going() {
    const [open, setOpen] = useState(false)
    const place = useRef<HTMLInputElement>(null)
    return (
      <>
        <input ref={place} aria-label="place" />
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline">what is missing</Button>
          </PopoverTrigger>
          <PopoverContent>
            <Button
              onClick={() => {
                setOpen(false)
                place.current?.focus()
              }}
            >
              go there
            </Button>
          </PopoverContent>
        </Popover>
      </>
    )
  }

  it('leaves the focus where an action put it, and hands it back after an Escape', async () => {
    await mount(<Going />)
    const trigger = page.getByRole('button', { name: 'what is missing' })
    const place = page.getByRole('textbox', { name: 'place' })
    for (const time of ['first', 'second']) {
      await trigger.click()
      await page.getByRole('button', { name: 'go there' }).click()
      await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
      // well past the moment a panel that shuts hands the focus back
      await new Promise((settle) => setTimeout(settle, 60))
      expect(document.activeElement, time).toBe(place.element())
      await trigger.click()
      await expect.element(page.getByRole('button', { name: 'go there' })).toBeVisible()
      await userEvent.keyboard('{Escape}')
      await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
      await expect.poll(() => document.activeElement, { message: time }).toBe(trigger.element())
    }
  })
})

describe('the tooltip', () => {
  it('wraps long text and unbroken words within a narrow viewport', async () => {
    await page.viewport(320, 640)
    const label = '该项目的审核流程未覆盖您所在的组织，暂时无法送审，请联系批次管理员'
    const word = 'LongUnbrokenIdentifier'.repeat(5)
    const { unmount } = await mount(
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 150 }}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="outline">why not</Button>
          </TooltipTrigger>
          <TooltipContent>{label + ' ' + word}</TooltipContent>
        </Tooltip>
      </div>,
    )
    try {
      await userEvent.hover(page.getByRole('button', { name: 'why not' }))
      const tip = page.getByRole('tooltip')
      await expect.element(tip).toBeVisible()
      const element = tip.element() as HTMLElement
      await expect
        .poll(() => {
          const bounds = element.getBoundingClientRect()
          return bounds.left >= 0 && bounds.right <= innerWidth && bounds.width > 0
        })
        .toBe(true)
      const words = document.createRange()
      words.selectNodeContents(element)
      expect(new Set([...words.getClientRects()].map((rect) => rect.top)).size).toBeGreaterThan(1)
      expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth + 1)
    } finally {
      await unmount()
      await page.viewport(414, 896)
    }
  })

  it('shows on keyboard focus, not only on hover', async () => {
    await mount(
      <TooltipProvider>
        <p>elsewhere</p>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="outline">why not</Button>
          </TooltipTrigger>
          <TooltipContent>submissions are closed</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    )
    const trigger = page.getByRole('button', { name: 'why not' })
    await expect.element(trigger).toBeVisible()
    // The pointer rests where the previous test left it, and Chromium tells
    // an element that mounts under a resting pointer that it is hovered. A
    // hover that opens the tip would then keep it open through the blur
    // below, which is how this case failed on the CI runner while passing
    // on a developer machine: park the pointer on something else first, so
    // the only thing that can open the tip here is the focus this is about.
    await userEvent.hover(page.getByText('elsewhere'))
    // and a focus given by script is the keyboard's only where the last thing
    // pressed was a key, which the case before this one need not have done
    await userEvent.keyboard('{Escape}')
    ;(trigger.element() as HTMLElement).focus()
    await expect.element(page.getByText('submissions are closed')).toBeVisible()
    // the trigger is described by the tip, which is how a reader hears it
    const describedby = trigger.element().getAttribute('aria-describedby')
    expect(describedby).not.toBeNull()
    ;(trigger.element() as HTMLElement).blur()
    await expect.element(page.getByText('submissions are closed')).not.toBeInTheDocument()
  })
})

describe('the select as a form citizen', () => {
  it('opening and choosing never submits the form around it', async () => {
    function FormHarness() {
      const [submits, setSubmits] = useState(0)
      const [pick, setPick] = useState('')
      return (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            setSubmits((n) => n + 1)
          }}
        >
          <Select value={pick} onValueChange={setPick}>
            <SelectTrigger aria-label="kind">
              <SelectValue placeholder="pick" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="a">alpha</SelectItem>
              <SelectItem value="b" description="the second one">
                beta
              </SelectItem>
            </SelectContent>
          </Select>
          <output data-testid="submits">{submits}</output>
          <output data-testid="pick">{pick}</output>
        </form>
      )
    }
    await mount(<FormHarness />)
    await page.getByRole('combobox', { name: 'kind' }).click()
    // the description explains in the list only
    await expect.element(page.getByText('the second one')).toBeVisible()
    await page.getByRole('option', { name: /beta/ }).click()
    await expect.element(page.getByTestId('pick')).toHaveTextContent('b')
    await expect.element(page.getByTestId('submits')).toHaveTextContent('0')
    // the closed trigger echoes the chosen label
    await expect.element(page.getByRole('combobox', { name: 'kind' })).toHaveTextContent('beta')
  })

  it('walks options with arrows and answers Enter and Escape', async () => {
    function KeysHarness() {
      const [pick, setPick] = useState('')
      return (
        <>
          <Select value={pick} onValueChange={setPick}>
            <SelectTrigger aria-label="kind">
              <SelectValue placeholder="pick" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="a">alpha</SelectItem>
              <SelectItem value="b">beta</SelectItem>
            </SelectContent>
          </Select>
          <output data-testid="pick">{pick}</output>
        </>
      )
    }
    await mount(<KeysHarness />)
    const trigger = page.getByRole('combobox', { name: 'kind' })
    await expect.element(trigger).toBeVisible()
    ;(trigger.element() as HTMLElement).focus()
    await userEvent.keyboard('{ArrowDown}')
    await expect.element(page.getByRole('listbox')).toBeVisible()
    await userEvent.keyboard('{ArrowDown}')
    await userEvent.keyboard('{Enter}')
    await expect.element(page.getByTestId('pick')).toHaveTextContent('a')
    await userEvent.keyboard('{ArrowDown}')
    await expect.element(page.getByRole('listbox')).toBeVisible()
    expect(document.activeElement).toBe(trigger.element())
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('listbox')).not.toBeInTheDocument()
  })
})

describe('a menu hosting a select', () => {
  // caught by eye in the account menu: the menu's outside-press detection
  // fires on mousedown, and the select's list lives in a portal - holding
  // the mouse on an option tore down the menu (and with it the list) before
  // the click could land. A press inside an inner layer belongs to it.
  it('a held press on an option still lands, and the menu stands', async () => {
    function Harness() {
      const [pick, setPick] = useState('zh')
      return (
        <>
          <output data-testid="pick">{pick}</output>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">account</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {/* fixture-owned row layout, independent of application CSS */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '6px 8px',
                }}
              >
                <span>language</span>
                <Select value={pick} onValueChange={setPick}>
                  <SelectTrigger size="sm" aria-label="language">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="zh">Chinese</SelectItem>
                    <SelectItem value="en">English</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )
    }
    await mount(<Harness />)
    await page.getByRole('button', { name: 'account' }).click()
    await page.getByRole('combobox', { name: 'language' }).click()
    await expect.element(page.getByRole('option', { name: 'English' })).toBeVisible()
    // the slow press that used to tear everything down
    await page.getByRole('option', { name: 'English' }).click({ delay: 400 })
    await expect.element(page.getByTestId('pick')).toHaveTextContent('en')
    await expect.element(page.getByRole('menu')).toBeVisible()
  })
})

describe('a dialog hosting a select answers Escape one layer at a time', () => {
  it('first the list, then the dialog', async () => {
    function Harness() {
      const [open, setOpen] = useState(false)
      const [pick, setPick] = useState('')
      return (
        <>
          <Button onClick={() => setOpen(true)}>begin</Button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Choose</DialogTitle>
              </DialogHeader>
              <Select value={pick} onValueChange={setPick}>
                <SelectTrigger aria-label="flavor">
                  <SelectValue placeholder="pick" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="plum">plum</SelectItem>
                </SelectContent>
              </Select>
            </DialogContent>
          </Dialog>
        </>
      )
    }
    await mount(<Harness />)
    await page.getByRole('button', { name: 'begin' }).click()
    await page.getByRole('combobox', { name: 'flavor' }).click()
    await expect.element(page.getByRole('listbox')).toBeVisible()
    expect(document.activeElement).toBe(page.getByRole('combobox', { name: 'flavor' }).element())
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('listbox')).not.toBeInTheDocument()
    await expect.element(page.getByRole('dialog')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('dialog accessibility wiring', () => {
  it('the dialog is named by its title and described by its description', async () => {
    function Harness() {
      const [open, setOpen] = useState(true)
      return (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Move the file</DialogTitle>
              <DialogDescription>It leaves this folder for good.</DialogDescription>
            </DialogHeader>
          </DialogContent>
        </Dialog>
      )
    }
    await mount(<Harness />)
    const dialog = page.getByRole('dialog', { name: 'Move the file' })
    await expect.element(dialog).toBeVisible()
    await expect.element(dialog).toHaveAccessibleDescription('It leaves this folder for good.')
    const el = dialog.element()
    expect(el.getAttribute('aria-modal')).toBe('true')
  })

  // the ring on the first button reads as a choice already made
  it('rests on itself where it is asked to, on a desk and in the hand', async () => {
    for (const width of [1280, 390]) {
      await page.viewport(width, 800)
      const { unmount } = await mount(
        <FormDialog
          open
          restfulFocus
          title="What was found"
          onClose={() => {}}
          footer={<Button variant="outline">Again</Button>}
        >
          Nothing to fill in
        </FormDialog>,
      )
      const dialog = page.getByRole('dialog', { name: 'What was found' })
      await expect.element(dialog).toBeVisible()
      await expect
        .poll(() => dialog.element().contains(document.activeElement), { timeout: 2_000 })
        .toBe(true)
      expect(document.activeElement).not.toBeInstanceOf(HTMLButtonElement)
      await unmount()
    }
    await page.viewport(1280, 800)
  })

  it('the confirm is an alertdialog resting on the safe answer', async () => {
    function Harness() {
      const [open, setOpen] = useState(true)
      return (
        <ConfirmDialog
          open={open}
          title="Remove it?"
          description="This cannot be undone."
          confirmLabel="remove"
          cancelLabel="keep"
          onConfirm={() => setOpen(false)}
          onCancel={() => setOpen(false)}
        />
      )
    }
    await mount(<Harness />)
    const alert = page.getByRole('alertdialog', { name: 'Remove it?' })
    await expect.element(alert).toBeVisible()
    await expect.element(alert).toHaveAccessibleDescription('This cannot be undone.')
    // the safe answer is where a stray Enter lands
    await expect.poll(() => document.activeElement?.textContent).toBe('keep')
  })
})

describe('the sheet', () => {
  it.each(['left', 'right', 'bottom'] as const)('docks to the %s edge', async (side) => {
    function Harness() {
      const [open, setOpen] = useState(true)
      return (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side={side}>
            <SheetHeader>
              <SheetTitle>Panel</SheetTitle>
            </SheetHeader>
          </SheetContent>
        </Sheet>
      )
    }
    await mount(<Harness />)
    const panel = page.getByRole('dialog', { name: 'Panel' })
    await expect.element(panel).toBeVisible()
    await expect
      .poll(() => {
        const rect = panel.element().getBoundingClientRect()
        if (side === 'left') return Math.round(rect.left) === 0 && rect.height >= innerHeight - 1
        if (side === 'right')
          return Math.round(rect.right) >= innerWidth - 1 && rect.height >= innerHeight - 1
        return Math.round(rect.bottom) >= innerHeight - 1 && rect.width >= innerWidth - 1
      })
      .toBe(true)
  })

  it('locks the page scroll while open and releases it after', async () => {
    function Harness() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <Button onClick={() => setOpen(true)}>inspect</Button>
          <SidePanel open={open} title="Details" onClose={() => setOpen(false)}>
            <p>facts</p>
          </SidePanel>
        </>
      )
    }
    await mount(<Harness />)
    await page.getByRole('button', { name: 'inspect' }).click()
    await expect.element(page.getByText('facts')).toBeVisible()
    await expect.poll(() => document.body.hasAttribute('data-scroll-locked')).toBe(true)
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByText('facts')).not.toBeInTheDocument()
    await expect.poll(() => document.body.hasAttribute('data-scroll-locked')).toBe(false)
    // focus comes home to the opener
    await expect.poll(() => document.activeElement?.textContent).toContain('inspect')
  })
})
