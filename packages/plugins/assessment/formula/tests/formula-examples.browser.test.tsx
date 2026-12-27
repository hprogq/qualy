import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { WorkerUnavailable, registerFormulaLanguage } from '../src/client/language/index.ts'
import { EXAMPLES, SOURCE, plainClient, speakPlain } from './support/language.tsx'
import { CONTENT, formulaServer } from './support/server.tsx'
import { draftModel, goTo, openFormula, says, tableOf } from './support/workbench.tsx'

// What a formula makes of its examples, worked out on the page while it is
// written, and the table they are written in.

let leave = () => {}
beforeAll(() => {
  leave = speakPlain()
})
afterAll(() => leave())
afterEach(async () => {
  await page.viewport(1280, 800)
})

const table = tableOf('formula-example')
const verdicts = () => table.rows().map((row) => row.getAttribute('data-verdict'))
const names = () => table.rows().map((_, at) => table.cell(at, 'name:').textContent)
const written = (source: string, more: Partial<typeof CONTENT> = {}) =>
  formulaServer({ draft: { ...CONTENT, source, ...more } })

describe('the examples', () => {
  it('run by themselves with every edit, those that fail first', async () => {
    await openFormula(formulaServer())
    await says('2 条示例全部通过')
    const model = await draftModel()
    model.setValue('when level is gold: give 3\ngive 7\n')
    await says('1 条示例未通过')
    await expect.poll(verdicts).toEqual(['failed', 'passed'])
    expect(names()).toEqual(['银奖两次', '金奖一次'])
    await expect.element(page.getByTestId('formula-failing')).toHaveTextContent('1')
    // the amount it came to is one press away from being the expected one
    await page.getByTestId('formula-example-adopt').click()
    await says('2 条示例全部通过')
    model.setValue(SOURCE)
    await says('1 条示例未通过')
  })

  it('wait for a source that compiles, whose problems lead to their places', async () => {
    await openFormula(formulaServer())
    const model = await draftModel()
    await page.getByTestId('formula-tab-problems').click()
    await expect
      .element(page.getByTestId('formula-problems'))
      .toMatchTextContent('未发现代码中的问题')
    model.setValue('give count\ngive size\nnonsense\n')
    await says('代码有 2 处错误')
    const problem = page.getByTestId('formula-problem')
    await expect.element(problem.first()).toMatchTextContent('第 2 行没有参数 size.')
    // in the compiler's own words and with its number, where nobody has better ones
    await expect
      .element(problem.nth(1))
      .toMatchTextContent('第 3 行This line says nothing a formula can do.[no-rule]')
    await problem.first().click()
    const { monaco } = await import('../src/client/code/monaco-setup.ts')
    const editor = monaco.editor.getEditors().find((one) => one.getModel() === model)!
    await expect.poll(() => editor.getPosition()).toMatchObject({ lineNumber: 2, column: 6 })
    expect(monaco.editor.getModelMarkers({ resource: model.uri })).toMatchObject([
      { startLineNumber: 2, startColumn: 6, message: '没有参数 size.' },
      { startLineNumber: 3, code: 'no-rule' },
    ])
    await page.getByTestId('formula-tab-examples').click()
    await expect.poll(verdicts).toEqual(['not-run', 'not-run'])
  })

  it('stop at one that does not come to an end, and the page goes on', async () => {
    await openFormula(written('when level is gold: loop\ngive count\n'))
    await says('1 条示例未通过')
    await expect.poll(verdicts).toEqual(['failed', 'not-run'])
    await expect
      .poll(() => table.rows()[0]!.querySelector('[data-actual]')!.getAttribute('data-hint'))
      .toBe('运行超时，请检查循环能否结束')
    ;(await draftModel()).setValue(SOURCE)
    await says('2 条示例全部通过')
  })

  it('are asked for where there are none, and begun by one press', async () => {
    await openFormula(written(SOURCE, { examples: [] }))
    await says('暂无示例，发布前至少需要一条')
    await expect.element(page.getByTestId('formula-examples-none')).toBeVisible()
    await page.getByTestId('formula-example-add').click()
    await expect.poll(names).toEqual(['示例 1'])
    expect(table.cell(0, 'name:').contains(document.activeElement)).toBe(true)
  })
})

describe('the table they are written in', () => {
  it('is gone through by the keys, a cell at a time', async () => {
    await openFormula(formulaServer())
    await says('2 条示例全部通过')
    await table.press(0, 'name:')
    // what becomes of it stays in sight beside the name
    await expect
      .poll(() => {
        const mark = table.rows()[0]!.querySelector('[data-testid="formula-example-mark"]')!
        const { left, top, width, height } = mark.getBoundingClientRect()
        return mark.contains(document.elementFromPoint(left + width / 2, top + height / 2))
      })
      .toBe(true)
    await userEvent.keyboard('{Tab}5{Enter}')
    // what was typed took the place of what was there, and the hand went down
    expect(table.cell(1, 'count').contains(document.activeElement)).toBe(true)
    expect(table.cell(0, 'count').textContent).toBe('5')
    await userEvent.keyboard('{ArrowUp}{Tab}')
    expect(table.here().getAttribute('role')).toBe('combobox')
    await userEvent.keyboard('{Enter}')
    await expect.element(page.getByRole('option', { name: '银奖' })).toBeVisible()
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await expect.poll(() => table.cell(0, 'level').textContent).toContain('银奖')
    await userEvent.keyboard('{Tab}5{Escape}')
    // given up, it is what it was
    await expect.poll(() => table.cell(0, 'expected:').textContent).toBe('3.00')
  })

  it('writes an amount the way it is read, and never into what is being typed', async () => {
    await openFormula(written(SOURCE, { examples: [{ ...EXAMPLES[0]!, expected: '0.1' }] }))
    await says('1 条示例未通过')
    expect(table.cell(0, 'expected:').textContent).toBe('0.10')
    await table.press(0, 'expected:')
    expect(table.here().value).toBe('0.10')
    for (const [typed, so] of [
      ['3', '3'],
      ['.', '3.'],
      ['0', '3.0'],
      ['5', '3.05'],
    ] as const) {
      await userEvent.keyboard(typed)
      expect(table.here().value).toBe(so)
    }
    await userEvent.keyboard('{Tab}')
    await expect.poll(() => table.cell(0, 'expected:').textContent).toBe('3.05')
  })

  it('takes a table copied somewhere else, from the cell that is written in on', async () => {
    const server = formulaServer()
    await openFormula(server)
    await says('2 条示例全部通过')
    await table.press(1, 'name:')
    const data = new DataTransfer()
    data.setData('text/plain', '银奖三次\t3\t银奖\t3\n金奖\t1\tgold\t3\n')
    table
      .here()
      .dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      )
    await expect.poll(names).toEqual(['金奖一次', '银奖三次', '金奖'])
    await says('3 条示例全部通过')
    // all of it is one step back
    await userEvent.keyboard('{Escape}')
    await userEvent.keyboard('{Control>}z{/Control}')
    await expect.poll(names).toEqual(['金奖一次', '银奖两次'])
    await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}')
    await expect.poll(names).toHaveLength(3)
    await page.getByTestId('formula-save').click()
    await expect.element(page.getByTestId('formula-save')).not.toBeInTheDocument()
    expect(server.now.draft.examples[2]).toEqual({
      name: '金奖',
      input: { count: 1, level: 'gold' },
      expected: '3',
    })
  })

  it('keeps what does not fit to be corrected, and says what is wrong with it', async () => {
    await openFormula(formulaServer())
    await says('2 条示例全部通过')
    await table.press(0, 'count')
    await userEvent.keyboard('many{Tab}')
    await says('1 条示例待补充')
    const cell = table.cell(0, 'count')
    expect(cell.textContent).toBe('many')
    expect(cell.getAttribute('data-hint')).toBe('不是有效的整数')
    // what is not there yet is no mistake
    await userEvent.keyboard('{Delete}')
    await expect.poll(() => table.cell(0, 'level').textContent).toBe('')
    expect(table.cell(0, 'level').hasAttribute('data-wrong')).toBe(false)
  })

  it('has a line copied, and taken away in two presses', async () => {
    await openFormula(formulaServer())
    await says('2 条示例全部通过')
    await page.getByTestId('formula-example-copy').first().click()
    await expect.poll(names).toEqual(['金奖一次', '金奖一次（副本）', '银奖两次'])
    const remove = page.getByTestId('formula-example-remove').nth(2)
    await remove.click()
    expect(table.rows()).toHaveLength(3)
    await remove.click()
    await expect.poll(names).toEqual(['金奖一次', '金奖一次（副本）'])
  })
})

describe('the examples on a page of their own', () => {
  const note = page.getByTestId('formula-parameter-note')

  it('say what each parameter is about beside the cell, for whoever wants it', async () => {
    await openFormula(formulaServer(), { at: '?view=examples' })
    await says('2 条示例全部通过')
    await table.press(0, 'count')
    await expect.element(note).toMatchTextContent('次数count')
    await userEvent.keyboard('{Escape}')
    await page.getByRole('switch', { name: '参数说明' }).click()
    try {
      await table.press(0, 'count')
      await expect.element(note).not.toBeInTheDocument()
    } finally {
      await page.getByRole('switch', { name: '参数说明' }).click()
    }
  })

  it('can be only those that fail, which stay while they are put right', async () => {
    await openFormula(
      written(SOURCE, { examples: [EXAMPLES[0]!, { ...EXAMPLES[1]!, expected: '9' }] }),
    )
    await says('1 条示例未通过')
    await goTo('examples')
    await page.getByRole('radio', { name: '未通过 1' }).click()
    await expect.poll(names).toEqual(['银奖两次'])
    await page.getByTestId('formula-example-adopt').click()
    await says('2 条示例全部通过')
    expect(names()).toEqual(['银奖两次'])
  })
})

describe('a language that is not here', () => {
  it('is said to be missing, and everything but compiling goes on', async () => {
    await openFormula(formulaServer({ draft: { ...CONTENT, language: 'unheard-of' } }))
    await says('当前系统不支持该公式使用的编写语言')
    await expect.poll(verdicts).toEqual(['not-run', 'not-run'])
    expect((await draftModel()).getValue()).toBe(SOURCE)
  })

  it('is asked for again when its compiler could not be loaded', async () => {
    let tries = 0
    const compile: typeof plainClient.compile = (formula) =>
      ++tries === 1 ? Promise.reject(new WorkerUnavailable()) : plainClient.compile(formula)
    const back = registerFormulaLanguage({
      id: 'hesitant',
      name: 'Hesitant',
      load: async () => ({ ...plainClient, compile }),
    })
    try {
      await openFormula(formulaServer({ draft: { ...CONTENT, language: 'hesitant' } }))
      await says('编译器没有加载成功，请检查网络后重试')
      await page.getByTestId('formula-verdict').click()
      await page.getByRole('button', { name: '重试' }).click()
      await says('2 条示例全部通过')
    } finally {
      back()
    }
  })
})
