import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { inputOrder } from '@qualy/value-schema'
import { emptyContent } from '../src/content.ts'
import { monaco } from '../src/client/code/monaco-setup.ts'
import { SOURCE, speakPlain } from './support/language.tsx'
import { CONTENT, formulaServer } from './support/server.tsx'
import { draftModel, goTo, openFormula, says, tableOf } from './support/workbench.tsx'

// What a formula is told, defined on the page rather than in its source:
// listed beside the code, and written in as a table on a page of its own. Its
// examples and the source follow.

let leave = () => {}
beforeAll(() => {
  leave = speakPlain()
})
afterAll(() => leave())
afterEach(async () => {
  await page.viewport(1280, 800)
})

const card = page.getByTestId('parameter-card')
const field = (name: string) => card.getByRole('textbox', { name, exact: true })
const done = () => page.getByTestId('parameter-done').click()
const line = (name: string) =>
  document.querySelector<HTMLElement>(
    `[data-testid="formula-parameter-lines"] [data-name="${name}"]`,
  )!
const lines = () =>
  [...document.querySelectorAll('[data-testid="formula-parameter-lines"] [data-name]')].map((one) =>
    one.getAttribute('data-name'),
  )
const openLine = (name: string) =>
  line(name).querySelector<HTMLElement>('[data-testid="formula-parameter-line"]')!.click()
const kind = async (name: string) => {
  await card.getByTestId('parameter-kind').click()
  await page.getByRole('option', { name, exact: true }).click()
}
const saved = async () => {
  await page.getByTestId('formula-save').click()
  await expect.element(page.getByTestId('formula-save')).not.toBeInTheDocument()
}

describe('a parameter in the rail', () => {
  it('is added with names of its own for people and for the source', async () => {
    await openFormula(formulaServer({ draftRevision: 1, draft: emptyContent('plain') }))
    const add = page.getByTestId('formula-parameter-add')
    await add.click()
    // nothing is found wrong with a form nobody has finished
    await expect.element(card).toBeVisible()
    expect(card.getByRole('alert').elements()).toHaveLength(0)
    await done()
    await expect.element(card.getByText('请填写显示名称').first()).toBeVisible()
    await field('显示名称').fill('Award level')
    // the name in the source follows until its author writes one
    await expect.element(field('参数名')).toHaveValue('award_level')
    await field('参数名').fill('level')
    await field('显示名称').fill('奖项')
    await expect.element(field('参数名')).toHaveValue('level')
    await field('选项 1 的显示名称').fill('金奖')
    await field('选项 1 的选项值').fill('gold')
    await done()
    await expect.element(card.getByText('请填写显示名称').first()).toBeVisible()
    await card.getByRole('button', { name: '移除选项 2' }).click()
    await done()
    await expect.poll(lines).toEqual(['level'])
    // the try asks for it at once
    await expect.element(page.getByTestId('formula-trial')).toMatchTextContent('奖项')

    await add.click()
    await kind('整数')
    await field('显示名称').fill('次数')
    await field('最小值').fill('5')
    await field('最大值').fill('2')
    await done()
    await expect.element(card.getByText('不能小于最小值')).toBeVisible()
    await field('最大值').fill('8')
    await done()
    await expect.poll(lines).toEqual(['level', 'count'])
  })

  it('takes its examples and the source along to a new name', async () => {
    const server = formulaServer()
    await openFormula(server)
    const model = await draftModel()
    await says('2 条示例全部通过')
    openLine('level')
    await field('参数名').fill('prize')
    await done()
    await expect.poll(lines).toEqual(['count', 'prize'])
    await expect.poll(() => model.getValue()).toBe('when prize is gold: give 3\ngive count\n')
    await says('2 条示例全部通过')
    await saved()
    expect(server.now.draft.examples.map(({ input }) => input)).toEqual([
      { count: 1, prize: 'gold' },
      { count: 2, prize: 'silver' },
    ])
    // the source has a step back of its own
    await model.undo()
    expect(model.getValue()).toBe(SOURCE)
  })

  it('leaves the examples to be corrected where it is of another kind', async () => {
    await openFormula(formulaServer())
    await says('2 条示例全部通过')
    openLine('count')
    await kind('是/否')
    await done()
    await says('2 条示例待补充')
  })

  it('is taken away with what the examples said of it', async () => {
    const server = formulaServer()
    await openFormula(server)
    await says('2 条示例全部通过')
    openLine('level')
    await page.getByTestId('parameter-remove').click()
    ;(await draftModel()).setValue('give count\n')
    await saved()
    expect(inputOrder(server.now.draft.parameters)).toEqual(['count'])
    expect(server.now.draft.examples.map(({ input }) => input)).toEqual([
      { count: 1 },
      { count: 2 },
    ])
  })

  it('is pointed out where the source reads it, and written into it', async () => {
    await openFormula(formulaServer())
    const model = await draftModel()
    await says('2 条示例全部通过')
    const lit = () =>
      model
        .getAllDecorations()
        .filter(({ options }) => (options.className ?? '').includes('lit'))
        .map(({ range }) => model.getValueInRange(range))
    await userEvent.hover(line('count'))
    await expect.poll(lit).toEqual(['count'])
    const editor = monaco.editor.getEditors().find((one) => one.getModel() === model)!
    editor.setPosition({ lineNumber: 3, column: 1 })
    line('count').querySelector<HTMLElement>('[data-testid="formula-parameter-insert"]')!.click()
    await expect.poll(() => model.getValue()).toBe(SOURCE + 'count')
  })

  it('is said to be of no use where nothing reads it', async () => {
    await openFormula(formulaServer({ draft: { ...CONTENT, source: 'give count\n' } }))
    await expect.poll(() => line('level').textContent).toContain('未使用')
    expect(line('count').textContent).not.toContain('未使用')
  })
})

describe('the parameters as a table', () => {
  const table = tableOf('formula-parameter')

  it('are written in where they stand', async () => {
    const server = formulaServer()
    await openFormula(server, { at: '?view=parameters' })
    await says('2 条示例全部通过')
    await table.press(0, 'title')
    await userEvent.keyboard('获奖次数{Enter}')
    // on to the next one, as in every table
    expect(table.cell(1, 'title').contains(document.activeElement)).toBe(true)
    await table.press(0, 'name')
    await userEvent.keyboard('Not a name{Enter}')
    // it stays until it is one the source can take
    expect(table.cell(0, 'name').contains(document.activeElement)).toBe(true)
    await userEvent.fill(table.here(), 'times')
    await userEvent.keyboard('{Enter}')
    await expect.poll(lines).toEqual(['times', 'level'])
    await table.press(0, 'hint')
    await userEvent.keyboard('一年内的次数{Tab}')
    // what may be filled in has a window of its own
    await userEvent.click(table.cell(0, 'rules'))
    const rules = page.getByTestId('parameter-rules')
    await rules.getByRole('textbox', { name: '最大值' }).fill('6')
    await page.getByTestId('parameter-rules-done').click()
    await says('2 条示例全部通过')
    await saved()
    expect(server.now.draft.source).toBe('when level is gold: give 3\ngive times\n')
    expect(server.now.draft.parameters.properties['times']).toMatchObject({
      title: '获奖次数',
      description: '一年内的次数',
      maximum: 6,
    })
  })

  it('are moved by the keys of their handles, and stand in that order everywhere', async () => {
    await openFormula(formulaServer(), { at: '?view=parameters' })
    await says('2 条示例全部通过')
    page.getByRole('button', { name: '调整 次数 的顺序' }).element().focus()
    await userEvent.keyboard('{ArrowDown}')
    await expect.poll(lines).toEqual(['level', 'count'])
    await goTo('code')
    const form = page.getByTestId('formula-trial').element().textContent
    expect(form.indexOf('奖项')).toBeLessThan(form.indexOf('次数'))
  })
})

it('are defined on a phone as well', async () => {
  await page.viewport(390, 844)
  await openFormula(formulaServer())
  await page.getByTestId('formula-tab-parameters').click()
  await page.getByTestId('formula-parameter').first().click()
  await field('显示名称').fill('获奖次数')
  await done()
  await expect.element(page.getByTestId('formula-parameter').first()).toMatchTextContent('获奖次数')
  const list = page.getByTestId('formula-parameters').element()
  expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth)
})
