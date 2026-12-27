import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { COUNT, LEVEL, parametersOf, speakPlain } from './support/language.tsx'
import { CONTENT, formulaServer } from './support/server.tsx'
import { draftModel, openFormula, says } from './support/workbench.tsx'

// A try beside the source: filled in, it runs by itself.

let leave = () => {}
beforeAll(() => {
  leave = speakPlain()
})
afterAll(() => leave())
afterEach(async () => {
  await page.viewport(1280, 800)
})

const count = page.getByRole('textbox', { name: '次数', exact: true })
const level = page.getByTestId('formula-trial').getByRole('combobox', { name: '奖项' })
const result = page.getByTestId('formula-trial-result')
const comesTo = (words: string) => expect.element(result).toMatchTextContent(`结果${words}`)
const pick = async (name: string) => {
  await level.click()
  await page.getByRole('option', { name }).click()
}

describe('a try', () => {
  it('runs as soon as there is something in every field, and with every edit', async () => {
    await openFormula(formulaServer())
    await comesTo('还需填写 2 项')
    await count.fill('4')
    await comesTo('还需填写 1 项')
    await pick('银奖')
    await comesTo('4.00')
    ;(await draftModel()).setValue('refuse not today\n')
    await comesTo('不予计分：not today')
    ;(await draftModel()).setValue('give size\n')
    await comesTo('代码有误')
    await page.getByTestId('formula-trial-clear').click()
    await expect.element(count).toHaveValue('')
  })

  it('says what is wrong with a value, where it was given', async () => {
    await openFormula(formulaServer())
    await count.fill('99')
    await pick('金奖')
    await comesTo('1 项填写有误')
    await expect
      .element(page.getByTestId('formula-trial').getByRole('alert'))
      .toMatchTextContent('超过上限 10')
  })

  it('takes over what an example says, and says nothing of it', async () => {
    await openFormula(formulaServer())
    await page.getByTestId('formula-example-try').nth(1).click()
    await expect.element(count).toHaveValue('2')
    await expect.element(level).toHaveTextContent('银奖')
    await comesTo('2.00')
    await count.fill('5')
    await comesTo('5.00')
    // the example is what it was
    await says('2 条示例全部通过')
  })

  it('gives a list with a long choice a line of its own, whichever is picked', async () => {
    const long = '专业相关知识产权成果 - 软件著作权'
    const parameters = parametersOf({
      count: COUNT,
      level: LEVEL,
      kind: {
        type: 'string',
        enum: ['paper', 'software'],
        title: '成果类别',
        'x-qualy-enumLabels': { paper: '论文', software: long },
      },
    })
    await openFormula(formulaServer({ draft: { ...CONTENT, parameters } }))
    const kind = page.getByTestId('formula-trial').getByRole('combobox', { name: '成果类别' })
    const under = (list: typeof kind) => {
      const box = list.element().getBoundingClientRect()
      const title = list
        .element()
        .closest('[data-testid="formula-trial-field"]')!
        .querySelector('span')!
      return box.top >= title.getBoundingClientRect().bottom
    }
    await expect.element(kind).toBeVisible()
    expect([under(kind), under(level)]).toEqual([true, false])
    await kind.click()
    await page.getByRole('option', { name: long }).click()
    const words = kind.element().querySelector('[data-slot="select-value"]')!
    // all of it is read, on as many lines as it takes
    expect(words.scrollWidth).toBeLessThanOrEqual(words.clientWidth)
    expect(under(kind)).toBe(true)
  })

  it('is brought over the work where there is no room beside it', async () => {
    await page.viewport(900, 800)
    await openFormula(formulaServer())
    await says('2 条示例全部通过')
    await page.getByTestId('formula-trial-open').click()
    const sheet = page.getByRole('dialog')
    await sheet.getByRole('textbox', { name: '次数' }).fill('4')
    await sheet.getByRole('combobox', { name: '奖项' }).click()
    await page.getByRole('option', { name: '银奖' }).click()
    await expect.element(sheet.getByTestId('formula-trial-result')).toMatchTextContent('结果4.00')
  })

  it('has a part of its own on a phone', async () => {
    await page.viewport(390, 844)
    await openFormula(formulaServer())
    await page.getByTestId('formula-tab-examples').click()
    await page.getByTestId('formula-example').nth(1).click()
    await page.getByTestId('formula-example-try').click()
    await expect.element(count).toHaveValue('2')
    await comesTo('2.00')
  })
})
