import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { commands, page, userEvent } from 'vitest/browser'
import { emptyContent } from '../src/content.ts'
import { speakPlain } from './support/language.tsx'
import { formulaServer } from './support/server.tsx'
import { draftModel, openFormula, says, typeInto } from './support/workbench.tsx'

// The frame a formula is written in: a rail, the work, a panel under it and a
// try beside it, each as wide and as tall as its reader left it, and all of it
// in whatever room a window has.

let leave = () => {}
beforeAll(() => {
  leave = speakPlain()
})
afterAll(() => leave())
afterEach(async () => {
  await page.viewport(1280, 800)
})

const edge = (name: string) => page.getByRole('separator', { name })
const widthOf = (testId: string) => page.getByTestId(testId).element().getBoundingClientRect().width

describe('the parts of the frame', () => {
  it('stay as wide and as tall as somebody made them, until they let go of it', async () => {
    await openFormula(formulaServer())
    await says('2 条示例全部通过')
    const foot = () => page.getByTestId('formula-foot').element().getBoundingClientRect().height
    const sizes = () => [widthOf('formula-side'), foot()] as const
    const [side, tall] = sizes()
    const moves = [
      ['调整右栏宽度', '{ArrowLeft}'],
      ['调整底部面板高度', '{ArrowUp}'],
    ] as const
    for (const [name, key] of moves) {
      edge(name).element().focus()
      await userEvent.keyboard(key)
    }
    await expect.poll(() => sizes()[0]).toBeGreaterThan(side)
    await expect.poll(() => sizes()[1]).toBeGreaterThan(tall)
    // what the next page is drawn with, before any script of it runs
    const kept = Object.values(localStorage).join()
    for (const size of sizes()) expect(kept).toContain(String(size))
    for (const [name] of moves) {
      edge(name).element().focus()
      await userEvent.keyboard('{Enter}')
    }
    await expect.poll(sizes).toEqual([side, tall])
  })

  it('leave the rail its names when it is folded, and the parameters in reach', async () => {
    await openFormula(formulaServer())
    await says('2 条示例全部通过')
    const rail = () =>
      page.getByTestId('formula-workbench-rail').element().getBoundingClientRect().width
    expect(rail()).toBeGreaterThan(200)
    await page.getByTestId('rail-fold').click()
    try {
      await expect.poll(rail).toBe(88)
      await page.getByTestId('rail-parameters').click()
      await expect.element(page.getByTestId('formula-parameter').first()).toBeVisible()
    } finally {
      await page.getByTestId('rail-fold').click()
    }
  })

  it('fit any window, with everything in the head in reach', async () => {
    await openFormula(formulaServer())
    typeInto(await draftModel(), '# mine\n')
    for (const width of [1280, 1024, 768]) {
      await page.viewport(width, 800)
      await expect
        .poll(() => {
          const save = page.getByTestId('formula-save').element()
          const head = save.closest('header')!
          const keys = [...head.querySelectorAll('button')]
            .map((one) => one.getBoundingClientRect())
            // some are only there where there is no room for something else
            .filter(({ width: wide }) => wide > 0)
          const box = head.getBoundingClientRect()
          return (
            head.scrollWidth <= head.clientWidth &&
            keys.every(({ left, right }) => left >= box.left && right <= box.right + 0.5)
          )
        })
        .toBe(true)
    }
  })
})

describe('the ways to begin', () => {
  const blank = () =>
    openFormula(formulaServer({ draftRevision: 1, draft: emptyContent('plain') }), {
      // the shell's own key, which says that there is an assistant
      beside: <style>{':root { --q-assisted: flex }'}</style>,
    })
  const pane = page.getByTestId('formula-empty-source')

  it('are all in sight, however little room is left to them', async () => {
    await blank()
    await expect.element(pane).toBeVisible()
    for (const [width, height] of [
      [1600, 900],
      [1280, 800],
      [1280, 640],
      [900, 560],
    ] as const) {
      await page.viewport(width, height)
      await expect
        .poll(() => {
          const box = pane.element()
          const room = box.getBoundingClientRect()
          const keys = [...box.querySelectorAll('button')].map((one) => one.getBoundingClientRect())
          return (
            keys.length >= 3 &&
            box.scrollHeight <= box.clientHeight &&
            keys.every(({ top, bottom }) => top >= room.top && bottom <= room.bottom)
          )
        })
        .toBe(true)
    }
  })

  it('come in once, and stand still from then on', async () => {
    await commands.emulateMedia({ reducedMotion: 'no-preference' })
    let began = 0
    const hear = () => began++
    document.addEventListener('animationstart', hear, true)
    try {
      await blank()
      await expect.element(pane).toBeVisible()
      await expect.poll(() => began).toBeGreaterThan(0)
      // however long the machine takes over it: one that begins again and
      // again never comes to a moment with nothing begun in it
      let before = -1
      await expect
        .poll(
          () => {
            const more = began - before
            before = began
            return more
          },
          { interval: 400, timeout: 12_000 },
        )
        .toBe(0)
    } finally {
      document.removeEventListener('animationstart', hear, true)
      await commands.emulateMedia({ reducedMotion: 'reduce' })
    }
  })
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
