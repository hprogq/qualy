import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { WorkerUnavailable } from '../src/client/language/index.ts'
import { EXAMPLES, SOURCE, plainClient, speakPlain } from './support/language.tsx'
import { CONTENT, formulaServer } from './support/server.tsx'
import { draftModel, openFormula } from './support/workbench.tsx'

// What a formula makes of its examples and of a try, worked out on the page
// while it is written: nothing here asks the server anything.

let leave = () => {}
beforeAll(() => {
  leave = speakPlain()
})
afterAll(() => leave())
afterEach(async () => {
  await page.viewport(1280, 800)
})

const gate = page.getByTestId('formula-gate')
const says = (words: string) => expect.element(gate).toMatchTextContent(words)
const verdicts = () =>
  page
    .getByTestId('formula-test-case')
    .elements()
    .map((row) => row.getAttribute('data-verdict'))
const written = (source: string, more: Partial<typeof CONTENT> = {}) =>
  formulaServer({ draft: { ...CONTENT, source, ...more } })

describe('the examples', () => {
  it('run by themselves with every edit, and again with the one taken back', async () => {
    await openFormula(formulaServer())
    await says('全部示例通过')
    const model = await draftModel()
    model.setValue('when level is gold: give 4\ngive count\n')
    await says('示例 金奖一次 未通过，实际为 4')
    await expect.poll(verdicts).toEqual(['failed', 'passed'])
    // the amount it came to is one press away from being the expected one
    await page.getByTestId('formula-gate-action').click()
    await says('全部示例通过')
    model.setValue(SOURCE)
    await says('示例 金奖一次 未通过，实际为 3')
  })

  it('wait for a source that compiles, whose problems lead to their places', async () => {
    await openFormula(formulaServer())
    const model = await draftModel()
    model.setValue('give count\ngive size\n')
    await says('代码编译未通过，共 1 处问题')
    await expect.poll(verdicts).toEqual(['not-run', 'not-run'])
    await page.getByTestId('formula-gate-action').click()
    // said in the reader's language, which the language's plugin knows
    const problem = page.getByTestId('formula-diagnostic')
    await expect.element(problem).toMatchTextContent('2:6没有参数 size.')
    await problem.click()
    const { monaco } = await import('../src/client/code/monaco-setup.ts')
    const editor = monaco.editor.getEditors().find((one) => one.getModel() === model)!
    await expect.poll(() => editor.getPosition()).toMatchObject({ lineNumber: 2, column: 6 })
    // and marked in the text itself
    expect(monaco.editor.getModelMarkers({ resource: model.uri })).toMatchObject([
      { startLineNumber: 2, startColumn: 6, message: '没有参数 size.' },
    ])
  })

  it('are corrected where they do not fit, field by field', async () => {
    await openFormula(
      written(SOURCE, {
        examples: [{ name: '太多次', input: { count: 'many' }, expected: '1' }, EXAMPLES[1]!],
      }),
    )
    await says('示例 太多次 与当前参数不符')
    await page.getByTestId('formula-test-case').first().click()
    const form = page.getByTestId('formula-case-editor')
    const verdict = page.getByTestId('formula-case-verdict')
    await expect.element(verdict).toHaveAttribute('data-verdict', 'fix')
    // what was typed is still there to be corrected
    const count = form.getByRole('textbox', { name: /次数/ })
    await expect.element(count).toHaveValue('many')
    await count.fill('1')
    await expect.element(form.getByText('缺少该参数')).toBeVisible()
    await form.getByRole('combobox').click()
    await page.getByRole('option', { name: '银奖' }).click()
    await expect.element(verdict).toHaveAttribute('data-verdict', 'passed')
    // a number is taken as it is typed, not rewritten under the caret
    const expected = form.getByRole('textbox', { name: '预期值' })
    await expected.fill('1.0')
    await expect.element(expected).toHaveValue('1.0')
    await expect.element(verdict).toHaveAttribute('data-verdict', 'passed')
  })

  it('stop at one that does not come to an end, and the page goes on', async () => {
    await openFormula(written('when level is gold: loop\ngive count\n'))
    await says('示例 金奖一次 未通过')
    await expect.poll(verdicts).toEqual(['failed', 'not-run'])
    await page.getByTestId('formula-test-case').first().click()
    await expect
      .element(page.getByTestId('formula-case-verdict'))
      .toMatchTextContent('运行超时，请检查循环能否结束')
    await userEvent.keyboard('{Escape}')
    ;(await draftModel()).setValue(SOURCE)
    await says('全部示例通过')
  })

  it('are written out before they join, copied, and taken away in two presses', async () => {
    await openFormula(formulaServer())
    await says('全部示例通过')
    await page.getByTestId('formula-example-add').click()
    const form = page.getByTestId('formula-example-new')
    await page.getByTestId('formula-example-add-confirm').click()
    await expect.element(form.getByText('缺少该参数').first()).toBeVisible()
    await form.getByRole('textbox', { name: /次数/ }).fill('5')
    await form.getByRole('combobox').click()
    await page.getByRole('option', { name: '银奖' }).click()
    await form.getByRole('textbox', { name: '预期值' }).fill('6')
    await page.getByTestId('formula-example-add-confirm').click()
    await expect.poll(verdicts).toEqual(['passed', 'passed', 'failed'])
    await expect.element(page.getByTestId('formula-test-case').nth(2)).toMatchTextContent('示例 3')

    await page.getByTestId('formula-test-menu').first().click()
    await page.getByRole('menuitem', { name: '复制' }).click()
    await expect.poll(verdicts).toHaveLength(4)
    const remove = page.getByTestId('formula-test-remove').nth(2)
    await remove.click()
    await expect.poll(verdicts).toHaveLength(4)
    await remove.click()
    await expect.poll(verdicts).toEqual(['passed', 'passed', 'passed'])
  })

  it('are asked for where there are none', async () => {
    await openFormula(written(SOURCE, { examples: [] }))
    await says('还没有示例，发布前至少添加一条')
    await page.getByTestId('formula-gate-action').click()
    await expect.element(page.getByTestId('formula-example-new')).toBeVisible()
  })
})

describe('a try', () => {
  const form = page.getByTestId('value-form-try')
  const run = page.getByTestId('formula-try-run')
  const fill = async (count: string) => {
    await form.getByRole('textbox', { name: /次数/ }).fill(count)
    await form.getByRole('combobox').click()
    await page.getByRole('option', { name: '银奖' }).click()
  }

  it('says what came of it, for as long as that is what is on screen', async () => {
    await openFormula(formulaServer())
    await run.click()
    await expect.element(form.getByText('必填').first()).toBeVisible()
    await expect.element(run).toHaveAttribute('data-state', 'refused')
    await fill('4')
    await run.click()
    const result = page.getByTestId('formula-try-result')
    await expect.element(result).toMatchTextContent('结果4')
    await expect.element(result).not.toHaveAttribute('data-stale')
    ;(await draftModel()).setValue('refuse not today\n')
    await expect.element(result).toHaveAttribute('data-stale', 'true')
    // pressed while the last edit is still being compiled, it runs that
    await run.click()
    await expect.element(result).toMatchTextContent('不予计分：not today')
  })

  it('is kept as an example with what it came to', async () => {
    await openFormula(formulaServer())
    await fill('4')
    await run.click()
    await page.getByTestId('formula-try-adopt').click()
    await expect
      .element(page.getByTestId('formula-example-new').getByRole('textbox', { name: '预期值' }))
      .toHaveValue('4')
    await page.getByTestId('formula-example-add-confirm').click()
    await expect.poll(verdicts).toEqual(['passed', 'passed', 'passed'])
  })

  it('is remembered by this browser, and can be asked again', async () => {
    await openFormula(formulaServer())
    await fill('4')
    await run.click()
    await expect.element(page.getByTestId('formula-try-result')).toBeVisible()
    await form.getByRole('textbox', { name: /次数/ }).fill('9')
    await page.getByTestId('formula-try-records-open').click()
    await expect.element(page.getByTestId('formula-try-record')).toMatchTextContent('4')
    await page.getByTestId('formula-try-record-pick').click()
    await expect.element(form.getByRole('textbox', { name: /次数/ })).toHaveValue('4')
    await expect.element(page.getByTestId('formula-try-result')).not.toHaveAttribute('data-stale')
  })

  it('takes over an example’s input, on a phone where it is tried', async () => {
    await page.viewport(390, 844)
    await openFormula(formulaServer())
    await page.getByRole('tab', { name: /^示例/ }).click()
    await page.getByTestId('formula-test-case').nth(1).click()
    await page.getByRole('button', { name: '载入试运行' }).click()
    await expect.element(form.getByRole('textbox', { name: /次数/ })).toHaveValue('2')
  })
})

describe('a language that is not here', () => {
  it('is said to be missing, and everything but compiling goes on', async () => {
    await openFormula(formulaServer({ draft: { ...CONTENT, language: 'unheard-of' } }))
    await says('当前系统不支持该公式使用的编写语言')
    await expect.poll(verdicts).toEqual(['not-run', 'not-run'])
    expect((await draftModel()).getValue()).toBe(SOURCE)
  })

  it('is asked for again when it could not be loaded', async () => {
    let tries = 0
    const back = speakPlain(async () => {
      if (++tries === 1) throw new Error('offline')
      return plainClient
    })
    try {
      await openFormula(formulaServer({ draft: { ...CONTENT, language: 'plain' } }))
      // the language of this page was loaded by an earlier test already
      await says('全部示例通过')
    } finally {
      back()
      speakPlain()
    }
  })

  it('is asked for again when its compiler could not be', async () => {
    let tries = 0
    const compile: typeof plainClient.compile = (formula) =>
      ++tries === 1 ? Promise.reject(new WorkerUnavailable()) : plainClient.compile(formula)
    const { registerFormulaLanguage } = await import('../src/client/language/index.ts')
    const back = registerFormulaLanguage({
      id: 'hesitant',
      name: 'Hesitant',
      load: async () => ({ ...plainClient, compile }),
    })
    try {
      await openFormula(formulaServer({ draft: { ...CONTENT, language: 'hesitant' } }))
      await says('编译器没有加载成功，请检查网络后重试')
      await page.getByTestId('formula-gate-action').click()
      await says('全部示例通过')
    } finally {
      back()
    }
  })
})
