import { UiProvider } from '@qualy/ui/provider'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { DEFAULT_WORKBENCH_SIZES } from '../src/client/workbench/workbench-sizes.ts'
import { WorkbenchSkeleton } from '../src/client/workbench/WorkbenchSkeleton.tsx'
import { speakPlain } from './support/language.tsx'
import { formulaServer } from './support/server.tsx'
import { draftModel, openFormula, typeInto } from './support/workbench.tsx'

// The frame the formula stands in, whatever it holds: one size of it before
// and after it arrives, edges that stay where they were left, and a bar that
// keeps its parts together at every width.

let leave = () => {}
beforeAll(() => {
  leave = speakPlain()
})
afterAll(() => leave())
afterEach(async () => {
  await page.viewport(1280, 800)
})

describe('the workbench', () => {
  it('hydrates the server outline before restoring the saved panel height and column width', async () => {
    const key = 'qualy.formula-workbench.sizes'
    const previous = localStorage.getItem(key)
    const host = document.createElement('div')
    document.body.append(host)
    const errors: unknown[] = []
    // React reports attribute mismatches to the console without calling onRecoverableError.
    const consoleError = vi.spyOn(console, 'error')
    let root: ReturnType<typeof hydrateRoot> | undefined
    try {
      const outline = (
        <UiProvider scheme="light">
          <WorkbenchSkeleton narrow={false} />
        </UiProvider>
      )
      localStorage.removeItem(key)
      host.innerHTML = renderToString(outline)
      const frame = host.querySelector<HTMLElement>('[data-testid="formula-workbench-waiting"]')!
      const column = frame.querySelector('section')!
      const panel = frame.lastElementChild as HTMLElement
      expect(column.style.width).toBe(`${DEFAULT_WORKBENCH_SIZES.tryWidth}px`)
      expect(panel.style.height).toBe(`${DEFAULT_WORKBENCH_SIZES.panelHeight}px`)

      localStorage.setItem(key, JSON.stringify({ tryWidth: 408, panelHeight: 224 }))
      root = hydrateRoot(host, outline, { onRecoverableError: (error) => errors.push(error) })
      await expect.poll(() => [column.style.width, panel.style.height]).toEqual(['408px', '224px'])
      expect(host.contains(frame)).toBe(true)
      expect(errors).toEqual([])
      expect(consoleError).not.toHaveBeenCalled()
    } finally {
      root?.unmount()
      consoleError.mockRestore()
      host.remove()
      if (previous === null) localStorage.removeItem(key)
      else localStorage.setItem(key, previous)
    }
  })

  it('lets the edges between regions be moved, and remembers where they were left', async () => {
    await openFormula(formulaServer())
    const edge = () =>
      document.querySelector<HTMLElement>('[data-testid="workbench-edge"][data-size="tryWidth"]')!
    await vi.waitFor(() => expect(edge()).not.toBeNull(), { timeout: 10_000 })
    const before = Number(edge().getAttribute('aria-valuenow'))

    // a drag to the left widens the column to its right
    const box = edge().getBoundingClientRect()
    const at = (x: number) => ({
      bubbles: true,
      button: 0,
      pointerId: 7,
      clientX: x,
      clientY: box.top + 50,
    })
    edge().dispatchEvent(new PointerEvent('pointerdown', at(box.left)))
    edge().dispatchEvent(new PointerEvent('pointermove', at(box.left - 40)))
    edge().dispatchEvent(new PointerEvent('pointerup', at(box.left - 60)))
    await vi.waitFor(() => expect(Number(edge().getAttribute('aria-valuenow'))).toBe(before + 60), {
      timeout: 5_000,
    })
    expect(JSON.parse(localStorage.getItem('qualy.formula-workbench.sizes') ?? '{}').tryWidth).toBe(
      before + 60,
    )

    // a step at a time from the keyboard, and back to the default on a double press
    edge().focus()
    await userEvent.keyboard('{ArrowRight}')
    await vi.waitFor(() => expect(Number(edge().getAttribute('aria-valuenow'))).toBe(before + 44))
    edge().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    await vi.waitFor(() => expect(Number(edge().getAttribute('aria-valuenow'))).toBe(before))
  })

  it('keeps title, status and actions together from desktop to phone', async () => {
    const server = formulaServer()
    server.published()
    await openFormula(server)
    const model = await draftModel()
    const release = page.getByTestId('formula-latest-release')
    await expect.element(release).toHaveAttribute('data-release', 'same')
    for (const width of [1280, 768, 390, 320]) {
      await page.viewport(width, 800)
      await vi.waitFor(() => {
        const header = release.element().closest('header')!
        const box = header.getBoundingClientRect()
        const back = header.querySelector('a')!
        const title = header.querySelector('[title="' + server.now.name + '"]')!
        // the window's first row, but under the shell's own bar on a phone
        expect(box.height).toBe(width >= 768 ? 56 : 44)
        expect(back.getBoundingClientRect().width).toBeGreaterThan(24)
        expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth)
        expect(title.getBoundingClientRect().width).toBeGreaterThan(30)
        if (width >= 768) {
          const rule = back.nextElementSibling!.getBoundingClientRect()
          const label = back.querySelector('span')!.getBoundingClientRect()
          expect(rule.top).toBe(box.top)
          expect(rule.bottom).toBeGreaterThanOrEqual(box.bottom - 1)
          expect(rule.left - label.right).toBeCloseTo(
            title.getBoundingClientRect().left - rule.right,
            0,
          )
        } else {
          expect(back).toHaveAccessibleName()
          expect(page.getByTestId('formula-versions-open').element()).toHaveAccessibleName()
        }
      })
    }
    typeInto(model, '# edited\n')
    await expect
      .element(page.getByTestId('formula-save-state'))
      .toHaveAttribute('data-state', 'dirty')
    expect(release.elements()).toHaveLength(0)
    await model.undo()
    await expect.element(release).toHaveAttribute('data-release', 'same')
  })

  it('keeps what the shell’s bar offers while it stands in its place, and gives it back', async () => {
    await openFormula(formulaServer(), {
      slots: {
        'app-shell/header-actions': {
          'probe/key': () => <i data-assistant-key="" data-testid="shell-key" />,
        },
      },
    })
    const kept = page.getByTestId('workbench-shell-tools')
    await expect.element(kept.getByTestId('shell-key')).toBeInTheDocument()
    await page.getByTestId('formula-layout').click()
    await page.getByTestId('formula-navigation').click()
    await expect.element(kept).not.toBeInTheDocument()
  })

  it('is the browser’s to ask about while something in it is unsaved', async () => {
    await openFormula(formulaServer())
    const model = await draftModel()
    const leaving = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(leaving()).toBe(false)
    typeInto(model, '# mine\n')
    await expect.poll(leaving).toBe(true)
  })
})
