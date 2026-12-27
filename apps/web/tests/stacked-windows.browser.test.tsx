import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@qualy/ui/alert-dialog'
import { Button } from '@qualy/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@qualy/ui/dialog'
import { UiProvider } from '@qualy/ui/provider'
import { Sheet, SheetContent, SheetTitle } from '@qualy/ui/sheet'
import '../src/app.css'

// Windows over one another: which of them is seen, and which one an Escape is for.
// They are kept in the page after they have been closed, so the order they came
// into it says nothing of the order they are opened in.

/** a list with a claim to look at in a drawer, and papers to send from either */
function Claims() {
  const [papers, setPapers] = useState(false)
  const [claim, setClaim] = useState(false)
  const [sure, setSure] = useState(false)
  return (
    <UiProvider scheme="light">
      <Button onClick={() => setPapers(true)}>send from the list</Button>
      <Button onClick={() => setClaim(true)}>open the claim</Button>
      <Sheet open={claim} onOpenChange={setClaim}>
        <SheetContent>
          <SheetTitle>the claim</SheetTitle>
          <Button onClick={() => setPapers(true)}>send from the claim</Button>
        </SheetContent>
      </Sheet>
      <Dialog open={papers} onOpenChange={setPapers}>
        <DialogContent>
          <DialogTitle>the papers</DialogTitle>
          <Button onClick={() => setSure(true)}>throw away</Button>
        </DialogContent>
      </Dialog>
      <AlertDialog open={sure} onOpenChange={setSure}>
        <AlertDialogContent>
          <AlertDialogTitle>throw them away?</AlertDialogTitle>
          <AlertDialogFooter>
            <AlertDialogCancel>keep</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </UiProvider>
  )
}

const claim = () => page.getByRole('dialog', { name: 'the claim' })
const papers = () => page.getByRole('dialog', { name: 'the papers' })
const sure = () => page.getByRole('alertdialog', { name: 'throw them away?' })
const press = (name: string) => page.getByRole('button', { name }).click()

/** how high a panel stands: what puts it over the page, above what its own panel says of itself */
const heightOf = (slot: string) => {
  let node: Element | null = document.querySelector(`[data-slot="${slot}"]`)
  while (node !== null && getComputedStyle(node).position !== 'fixed') node = node.parentElement
  return node === null ? 0 : Number(getComputedStyle(node).zIndex)
}

const show = () => render(<Claims />)

afterEach(() => page.viewport(1280, 800))

describe('one window over another', () => {
  it('is seen over the one it was opened from, though it was open before that ever was', async () => {
    await page.viewport(1280, 800)
    await show()
    await press('send from the list')
    await expect.element(papers()).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(papers()).not.toBeInTheDocument()

    await press('open the claim')
    await expect.element(claim()).toBeVisible()
    await press('send from the claim')
    await expect.element(papers()).toBeVisible()
    expect(heightOf('dialog-content')).toBeGreaterThan(heightOf('sheet-content'))
    // and a question about it over both
    await press('throw away')
    await expect.element(sure()).toBeVisible()
    expect(heightOf('alert-dialog-content')).toBeGreaterThan(heightOf('dialog-content'))
    // a menu of any of them is over all of them
    expect(heightOf('alert-dialog-content')).toBeLessThan(300)
  })

  it('is closed by an Escape alone, and the next one closes what it was opened from', async () => {
    await show()
    await press('open the claim')
    await expect.element(claim()).toBeVisible()
    await press('send from the claim')
    await expect.element(papers()).toBeVisible()
    await press('throw away')
    await expect.element(sure()).toBeVisible()

    await userEvent.keyboard('{Escape}')
    await expect.element(sure()).not.toBeInTheDocument()
    await expect.element(papers()).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(papers()).not.toBeInTheDocument()
    await expect.element(claim()).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(claim()).not.toBeInTheDocument()
  })

  it('stands where a window by itself stands once the others are closed', async () => {
    await show()
    for (let turn = 0; turn < 3; turn += 1) {
      await press('open the claim')
      await expect.element(claim()).toBeVisible()
      expect(heightOf('sheet-content')).toBe(200)
      await press('send from the claim')
      await expect.element(papers()).toBeVisible()
      expect(heightOf('dialog-content')).toBe(201)
      await userEvent.keyboard('{Escape}')
      await expect.element(papers()).not.toBeInTheDocument()
      await userEvent.keyboard('{Escape}')
      await expect.element(claim()).not.toBeInTheDocument()
    }
  })
})
