import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { monaco } from '../src/client/code/monaco-setup.ts'
import { SOURCE, speakPlain } from './support/language.tsx'
import { formulaServer } from './support/server.tsx'
import { draftModel, openFormula, says } from './support/workbench.tsx'

// The source editor: its language comes with the plugin of the language, and
// what is known of a text is asked of the server, which may well not answer.

let leave = () => {}
beforeAll(() => {
  leave = speakPlain()
})
afterAll(() => leave())
afterEach(async () => {
  await page.viewport(1280, 800)
})

const editorOf = async () => {
  const model = await draftModel()
  return monaco.editor
    .getEditors()
    .find((one): one is monaco.editor.IStandaloneCodeEditor => one.getModel() === model)!
}

describe('the source', () => {
  it('is told apart by the language’s own grammar, in the editor and out of it', async () => {
    await openFormula(formulaServer())
    const model = await draftModel()
    await expect.poll(() => model.getLanguageId()).toBe('plain')
    const kinds = () =>
      monaco.editor
        .tokenize('# why\ngive 3', 'plain')
        .map((line) =>
          line.map(({ type }) => type).filter((type) => type !== '' && type !== 'text'),
        )
    await expect.poll(kinds).toEqual([['comment'], ['control', 'number']])
  })

  it('goes with the page: no text, no mark and no editor stays behind', async () => {
    const view = await openFormula(formulaServer())
    const model = await draftModel()
    model.setValue('give size\n')
    await expect.poll(() => monaco.editor.getModelMarkers({ resource: model.uri })).toHaveLength(1)
    await view.unmount()
    await expect.poll(() => model.isDisposed()).toBe(true)
    expect(monaco.editor.getModelMarkers({ owner: 'formula' })).toEqual([])
    expect(monaco.editor.getEditors()).toEqual([])
  })
})

describe('help while writing', () => {
  it('offers what could stand here, once for a word', async () => {
    const asked = vi.fn()
    const server = formulaServer()
    server.helpsWith((question) => {
      if (question.ask !== 'complete') return undefined
      asked(question.at)
      return [{ label: 'refuse', kind: 14, detail: 'keyword', words: 'Gives **no** amount.' }]
    })
    await openFormula(server)
    const editor = await editorOf()
    editor.setPosition({ lineNumber: 3, column: 1 })
    editor.focus()
    await userEvent.keyboard('ref')
    await expect
      .poll(() => document.querySelector('.suggest-widget')?.textContent)
      .toContain('refuse')
    expect(asked).toHaveBeenCalledOnce()
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => editor.getValue()).toBe(SOURCE + 'refuse')
  })

  it('explains a word, and runs nothing that is said of it', async () => {
    const server = formulaServer()
    server.helpsWith((question) =>
      question.ask === 'explain'
        ? {
            words: 'How often. [press](command:run) <b data-testid="made">x</b>',
            range: { line: 2, column: 6, endLine: 2, endColumn: 11 },
          }
        : undefined,
    )
    await openFormula(server)
    const editor = await editorOf()
    editor.setPosition({ lineNumber: 2, column: 7 })
    editor.focus()
    editor.trigger('test', 'editor.action.showHover', {})
    const hover = () => document.querySelector('.monaco-hover')
    await expect.poll(() => hover()?.textContent).toContain('How often.')
    expect(hover()!.querySelector('[data-testid="made"]')).toBeNull()
    expect(hover()!.querySelector('a[data-href^="command:"]')).toBeNull()
  })

  it('lays the code out as one step that can be undone', async () => {
    const server = formulaServer()
    server.helpsWith(({ ask }, source) =>
      ask === 'format' ? source.replace(/ +/g, ' ') : undefined,
    )
    await openFormula(server)
    const editor = await editorOf()
    const spaced = 'when level  is gold:   give 3\ngive count\n'
    editor.getModel()!.setValue(spaced)
    await page.getByTestId('formula-format').click()
    await expect.poll(() => editor.getValue()).toBe(SOURCE)
    await editor.getModel()!.undo()
    expect(editor.getValue()).toBe(spaced)
  })

  it('says so when it cannot, where somebody pressed for it', async () => {
    await openFormula(formulaServer())
    await editorOf()
    await page.getByTestId('formula-format').click()
    await expect.element(page.getByText('暂时无法格式化，请先修正代码中的问题')).toBeVisible()
  })

  it('is missed in silence where nobody did, and the text is written all the same', async () => {
    const server = formulaServer()
    await openFormula(server)
    const editor = await editorOf()
    editor.setPosition({ lineNumber: 3, column: 1 })
    editor.focus()
    await userEvent.keyboard('give 1')
    await expect.poll(() => editor.getValue()).toBe(SOURCE + 'give 1')
    await says('2 条示例全部通过')
    expect(document.querySelectorAll('[data-sonner-toast], [data-toast]')).toHaveLength(0)
  })
})

describe('the box that looks something up', () => {
  it('says what its keys are beside them, and lets every one be pressed', async () => {
    await openFormula(formulaServer())
    const editor = await editorOf()
    editor.focus()
    editor.trigger('test', 'actions.find', {})
    const box = () => document.querySelector<HTMLElement>('.find-widget')!
    await expect.poll(() => box()?.classList.contains('visible')).toBe(true)
    const key = box().querySelector<HTMLElement>('.codicon-widget-close')!
    await userEvent.hover(key)
    const words = key.getAttribute('aria-label')!
    // the page's own words for it, and none of the editor's over the keys
    await expect
      .poll(() => [...document.querySelectorAll('[role="tooltip"]')].map((one) => one.textContent))
      .toContain(words)
    await new Promise((resolve) => setTimeout(resolve, 700))
    expect(document.querySelector('.workbench-hover-container')).toBeNull()
    const { left, top, width, height } = key.getBoundingClientRect()
    expect(key.contains(document.elementFromPoint(left + width / 2, top + height / 2))).toBe(true)
  })
})
