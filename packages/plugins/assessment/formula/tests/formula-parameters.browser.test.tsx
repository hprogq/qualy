import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { inputOrder } from '@qualy/value-schema'
import { emptyContent } from '../src/content.ts'
import { speakPlain } from './support/language.tsx'
import { formulaServer } from './support/server.tsx'
import { draftModel, openFormula } from './support/workbench.tsx'

// What a formula is told, defined on the page rather than in its source: one
// parameter at a time, in a form that lets nothing through that no program
// could be compiled for.

let leave = () => {}
beforeAll(() => {
  leave = speakPlain()
})
afterAll(() => leave())
afterEach(async () => {
  await page.viewport(1280, 800)
})

const parameters = async () => {
  await draftModel()
  await page.getByRole('tab', { name: /^参数/ }).click()
}
const sheet = page.getByTestId('parameter-sheet')
const field = (name: string) => sheet.getByRole('textbox', { name, exact: true })
const done = () => page.getByTestId('parameter-done').click()
const rows = () =>
  page
    .getByTestId('formula-parameter')
    .elements()
    .map((row) => row.getAttribute('data-name'))
const kind = async (name: string) => {
  await sheet.getByTestId('parameter-kind').click()
  await page.getByRole('option', { name, exact: true }).click()
}

describe('a parameter', () => {
  it('is added with names of its own for people and for the source', async () => {
    await openFormula(formulaServer({ draftRevision: 1, draft: emptyContent('plain') }))
    await page.getByRole('button', { name: '从空白开始' }).click()
    await expect.element(page.getByText('还没有参数。公式需要的信息都在这里定义')).toBeVisible()
    await page.getByTestId('formula-parameter-add').click()
    // nothing is found wrong with a form nobody has finished
    await expect.element(sheet).toBeVisible()
    expect(sheet.getByRole('alert').elements()).toHaveLength(0)
    await done()
    await expect.element(sheet.getByText('请填写显示名称').first()).toBeVisible()
    await field('显示名称').fill('Award level')
    // the name in the source follows until its author writes one
    await expect.element(field('参数名')).toHaveValue('award_level')
    await field('参数名').fill('level')
    await field('显示名称').fill('奖项')
    await expect.element(field('参数名')).toHaveValue('level')
    await field('选项 1 的显示名称').fill('金奖')
    await field('选项 1 的选项值').fill('gold')
    await done()
    await expect.element(sheet.getByText('请填写显示名称').first()).toBeVisible()
    await sheet.getByRole('button', { name: '移除选项 2' }).click()
    await done()
    await expect.element(sheet).not.toBeInTheDocument()
    expect(rows()).toEqual(['level'])
    // the try is filled in by it at once
    await expect.element(page.getByTestId('value-form-try')).toMatchTextContent('奖项')

    await page.getByTestId('formula-parameter-add').click()
    await kind('整数')
    await field('显示名称').fill('次数')
    await field('最小值').fill('5')
    await field('最大值').fill('2')
    await done()
    await expect.element(sheet.getByText('不能小于最小值')).toBeVisible()
    await field('最大值').fill('8')
    await done()
    await expect.poll(rows).toEqual(['level', 'count'])
  })

  it('takes its examples along to a new name, and the source is told of it', async () => {
    const server = formulaServer()
    await openFormula(server)
    await parameters()
    await page.getByTestId('formula-parameter').nth(1).click()
    await field('参数名').fill('prize')
    await field('选项 1 的选项值').fill('first')
    await done()
    await expect.poll(rows).toEqual(['count', 'prize'])
    // what is written still says the old name
    await expect.element(page.getByTestId('formula-gate')).toMatchTextContent('代码编译未通过')
    const model = await draftModel()
    model.setValue('when prize is first: give 3\ngive count\n')
    await expect.element(page.getByTestId('formula-gate')).toMatchTextContent('全部示例通过')
    await page.getByTestId('formula-save').click()
    await expect.element(page.getByTestId('formula-save')).toBeDisabled()
    expect(server.now.draft.examples.map(({ input }) => input)).toEqual([
      { count: 1, prize: 'first' },
      { count: 2, prize: 'silver' },
    ])
  })

  it('leaves the examples to be corrected where it is of another kind', async () => {
    await openFormula(formulaServer())
    await parameters()
    await page.getByTestId('formula-parameter-edit').first().click()
    await kind('是/否')
    await done()
    await expect
      .element(page.getByTestId('formula-gate'))
      .toMatchTextContent('示例 金奖一次 与当前参数不符')
  })

  it('is taken away with what the examples said of it', async () => {
    const server = formulaServer()
    await openFormula(server)
    await parameters()
    await page.getByTestId('formula-parameter-remove').nth(1).click()
    ;(await draftModel()).setValue('give count\n')
    await page.getByTestId('formula-save').click()
    await expect.element(page.getByTestId('formula-save')).toBeDisabled()
    expect(inputOrder(server.now.draft.parameters)).toEqual(['count'])
    expect(server.now.draft.examples.map(({ input }) => input)).toEqual([
      { count: 1 },
      { count: 2 },
    ])
  })

  it('is moved by the keys of its handle, and shown in that order everywhere', async () => {
    await openFormula(formulaServer())
    await parameters()
    page.getByRole('button', { name: '调整 次数 的顺序' }).element().focus()
    await userEvent.keyboard('{ArrowDown}')
    await expect.poll(rows).toEqual(['level', 'count'])
    const form = page.getByTestId('value-form-try').element().textContent
    expect(form.indexOf('奖项')).toBeLessThan(form.indexOf('次数'))
  })

  it('is defined on a phone as well', async () => {
    await page.viewport(390, 844)
    await openFormula(formulaServer())
    await page.getByRole('tab', { name: /^参数/ }).click()
    await page.getByTestId('formula-parameter').first().click()
    await field('显示名称').fill('获奖次数')
    await done()
    await expect
      .element(page.getByTestId('formula-parameter').first())
      .toMatchTextContent('获奖次数')
    const table = page.getByTestId('formula-parameters').element()
    expect(table.scrollWidth).toBeLessThanOrEqual(table.clientWidth)
  })
})
