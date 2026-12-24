import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { UiProvider } from '@qualy/ui/provider'
import { DiffViewer } from '../src/client/code/DiffViewer.tsx'
import { monaco } from '../src/client/code/monaco-setup.ts'
import { plainClient } from './support/language.tsx'

const same = Array.from({ length: 40 }, (_, line) => `// unchanged${line}`).join('\n')
const original = `const before = 1\n${same}`
const proposed = `const after = 2\n${same}`
const view = (key: string, width: number, modified = proposed) => (
  <StrictMode>
    <UiProvider scheme="dark">
      <div style={{ width, height: 360 }}>
        <DiffViewer
          key={key}
          language={{ id: 'plain', client: plainClient }}
          label="Changes"
          original={original}
          modified={modified}
        />
      </div>
    </UiProvider>
  </StrictMode>
)
const part = (name: string) => page.getByTestId(`formula-diff-${name}`)
const fullSource = () =>
  monaco.editor
    .getEditors()
    .find((editor) => part('full').element().contains(editor.getDomNode()))
    ?.getValue()
const select = async (mode: string) => {
  await part('mode').click()
  await part(mode).click()
}
const models = () =>
  monaco.editor.getModels().filter((one) => one.uri.scheme === 'qualy-formula-diff')

beforeEach(() => {
  document.documentElement.dataset['locale'] = 'en-US'
  // Other browser files use real editors on this origin in parallel.
  // A folding choice here must not change the first view in another file.
  const key = 'qualy.formula-workbench.diff'
  let stored: string | null = null
  const get = Storage.prototype.getItem
  const set = Storage.prototype.setItem
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, name) {
    return name === key ? stored : get.call(this, name)
  })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, name, value) {
    if (name === key) stored = value
    else set.call(this, name, value)
  })
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('reviewing a proposed formula', () => {
  it('shows either complete source and returns to the comparison without editing or copying either model', async () => {
    const screen = await render(view('one', 900))
    await expect.element(part('viewer')).toBeVisible()
    await expect.element(part('count')).toHaveTextContent('+1−1')
    const pair = models()
    expect(pair).toHaveLength(2)
    await select('modified')
    await expect.element(part('full')).toBeVisible()
    await vi.waitFor(() => expect(fullSource()).toBe(proposed))
    await expect.element(part('viewer')).not.toBeVisible()
    await select('original')
    await vi.waitFor(() => expect(fullSource()).toBe(original))
    await select('split')
    await expect.element(part('viewer')).toBeVisible()
    await expect.element(part('full')).not.toBeVisible()
    await part('mode').click()
    await expect.element(part('split')).toHaveAttribute('aria-checked', 'true')
    await part('inline').click()
    expect(models()).toEqual(pair)
    expect(pair.map((model) => model.getValue())).toEqual([original, proposed])
    await select('modified')
    await vi.waitFor(() => expect(fullSource()).toBe(proposed))
    await screen.unmount()
    expect(models()).toHaveLength(0)
  })

  it('follows available width until the reader picks a layout and keeps the folding preference across proposals', async () => {
    const screen = await render(view('one', 1180))
    await expect.element(part('viewer')).toBeVisible()
    await part('mode').click()
    await expect.element(part('split')).toHaveAttribute('aria-checked', 'true')
    await part('fold').click()
    await userEvent.keyboard('{Escape}')
    await vi.waitFor(() =>
      expect(part('viewer').element().querySelector('.diff-hidden-lines')).toBeNull(),
    )
    await screen.rerender(view('one', 350))
    await part('mode').click()
    await expect.element(part('inline')).toHaveAttribute('aria-checked', 'true')
    await part('inline').click()
    await screen.rerender(view('one', 1180))
    await part('mode').click()
    await expect.element(part('inline')).toHaveAttribute('aria-checked', 'true')
    await userEvent.keyboard('{Escape}')
    await screen.rerender(view('two', 900))
    await expect.element(part('viewer')).toBeVisible()
    await part('mode').click()
    await expect.element(part('fold')).toHaveAttribute('aria-checked', 'false')
    await part('fold').click()
    await userEvent.keyboard('{Escape}')
    await vi.waitFor(() =>
      expect(part('viewer').element().querySelector('.diff-hidden-lines')).not.toBeNull(),
    )
  })

  it('can reveal a spacing-only change and keep it visible when opening history', async () => {
    const modified = '  ' + original
    const screen = await render(view('one', 900, modified))
    await expect.element(part('viewer')).toBeVisible()
    await expect.element(part('count')).not.toBeInTheDocument()
    await part('mode').click()
    await part('spacing').click()
    await userEvent.keyboard('{Escape}')
    await expect.element(part('count')).toHaveTextContent('+1−1')
    await screen.rerender(view('two', 900, modified))
    await expect.element(part('viewer')).toBeVisible()
    await expect.element(part('count')).toHaveTextContent('+1−1')
  })

  it('offers all source views by keyboard without overflowing a phone-width comparison', async () => {
    await render(view('narrow', 350))
    await expect.element(part('viewer')).toBeVisible()
    const trigger = part('mode').element() as HTMLElement
    const bar = trigger.parentElement!
    expect(bar.scrollWidth).toBeLessThanOrEqual(bar.clientWidth)
    trigger.focus()
    await userEvent.keyboard('{Enter}')
    await expect.element(part('modified')).toBeVisible()
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}')
    await expect.element(part('modified')).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await expect.element(part('full')).toBeVisible()
    await vi.waitFor(() => expect(fullSource()).toBe(proposed))
  })
})
