import { Effect } from 'effect'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { EXAMPLES, SOURCE, speakPlain } from './support/language.tsx'
import { CONTENT, formulaServer } from './support/server.tsx'
import { apiError } from './support/screen.tsx'
import { draftModel, openFormula, says, tableOf, typeInto } from './support/workbench.tsx'

// Publishing: the one press that cannot be taken back. What is on screen is
// what goes out, and whatever stands in its way is said where it can be put
// right.

let leave = () => {}
beforeAll(() => {
  leave = speakPlain()
})
afterAll(() => leave())
afterEach(async () => {
  await page.viewport(1280, 800)
})

const key = page.getByTestId('formula-publish-open')
const name = page.getByRole('textbox', { name: '版本名称' })
const confirm = page.getByTestId('formula-publish-confirm')
const ready = () => says('2 条示例全部通过')
const isState = (state: string) =>
  expect.element(page.getByTestId('formula-state')).toHaveAttribute('data-state', state)

describe('publishing', () => {
  it('saves what is unsaved first, and names what goes out', async () => {
    const server = formulaServer()
    await openFormula(server)
    typeInto(await draftModel(), '# final\n')
    await ready()
    await key.click()
    // the dialog says that there is something to be saved, and so does its press
    await expect.element(page.getByText('发布前会先保存草稿', { exact: false })).toBeVisible()
    await expect.element(confirm).toHaveTextContent('保存并发布')
    await expect.element(confirm).toBeDisabled()
    const checks = page.getByTestId('formula-publish-checks').element()
    expect([...checks.children].map((one) => one.getAttribute('data-tone'))).toEqual([
      'good',
      'good',
      'good',
    ])
    await name.fill(' 秋季规则 ')
    await confirm.click()
    await expect.element(page.getByText('已发布为 秋季规则。')).toBeVisible()
    expect(server.wrote.map(({ to }) => to)).toEqual([
      'updateFormulaDraft',
      'publishFormulaVersion',
    ])
    expect(server.wrote[1]!.payload).toEqual({ expectedDraftRevision: 4, releaseName: '秋季规则' })
    expect(server.versions[0]!.source).toBe('# final\n' + SOURCE)
    await isState('published')
    // there is nothing in it that is not out already
    await expect.element(key).toBeDisabled()
    // the next edit puts the draft ahead of it again
    typeInto(await draftModel(), '# next\n')
    await isState('unsaved')
    await userEvent.keyboard('{Control>}s{/Control}')
    await isState('ahead')
  })

  it('shows what it changes in the last one, and what that comes to', async () => {
    const server = formulaServer()
    server.published({ releaseName: '春季规则' })
    await openFormula(server)
    ;(await draftModel()).setValue('when level is gold: give 3\ngive 7\n')
    await page.getByTestId('formula-example-adopt').click()
    await ready()
    await key.click()
    await expect.element(page.getByText('与「春季规则」相比')).toBeVisible()
    await expect
      .element(page.getByTestId('formula-publish-against'))
      .toMatchTextContent('代码改动 1 处参数未改动示例修改 1 条得分1 条示例有变化')
  })

  it.each([
    [
      'an example does not come to what it should',
      { examples: [{ ...EXAMPLES[0]!, expected: '9' }] },
      '1 条示例未通过',
    ],
    ['nothing shows what it comes to', { examples: [] }, '暂无示例，发布前至少需要一条'],
    ['the source does not compile', { source: 'give size\n' }, '代码有 1 处错误'],
    [
      'a parameter has no words for people',
      {
        parameters: {
          ...CONTENT.parameters,
          properties: {
            ...CONTENT.parameters.properties,
            count: { type: 'integer', minimum: 0, maximum: 10 },
          },
        } as never,
      },
      '还有 1 处参数或选项没有填写显示名称',
    ],
  ])('waits while %s, and its key says why', async (_, more, why) => {
    await openFormula(formulaServer({ draft: { ...CONTENT, ...more } }))
    await says(why)
    await expect.element(key).toBeDisabled()
    await userEvent.hover(key.element().parentElement!)
    await expect.element(page.getByRole('tooltip').getByText(why)).toBeInTheDocument()
  })

  it('stays with the name where that is taken', async () => {
    const server = formulaServer()
    server.answerOnce('publishFormulaVersion', () =>
      Effect.fail(apiError('ASSESSMENT_FORMULA_RELEASE_NAME_TAKEN')),
    )
    await openFormula(server)
    await ready()
    await key.click()
    await name.fill('秋季规则')
    await confirm.click()
    await expect.element(page.getByTestId('field-error')).toMatchTextContent('已有同名发布版本')
    await name.fill('冬季规则')
    await confirm.click()
    await expect.element(page.getByText('已发布为 冬季规则。')).toBeVisible()
  })

  it('publishes nothing when the save before it answers with something else', async () => {
    const server = formulaServer()
    await openFormula(server)
    typeInto(await draftModel(), '# mine\n')
    await ready()
    server.answerOnce('updateFormulaDraft', () =>
      Effect.succeed({ function: server.saveElsewhere({ source: 'give 4\n' }) }),
    )
    await key.click()
    await name.fill('秋季规则')
    await confirm.click()
    await expect
      .element(page.getByTestId('formula-failure'))
      .toMatchTextContent('保存后的草稿与本页内容不一致，未发布')
    expect(server.versions).toEqual([])
  })

  it('knows that the draft was saved when only the publishing failed', async () => {
    const server = formulaServer()
    await openFormula(server)
    typeInto(await draftModel(), '# saved\n')
    await ready()
    server.answerOnce('publishFormulaVersion', () => Effect.fail(apiError('SERVICE_UNAVAILABLE')))
    await key.click()
    await name.fill('秋季规则')
    await confirm.click()
    await expect.element(page.getByTestId('formula-failure')).toBeVisible()
    await isState('unpublished')
    expect(server.now.draft.source).toBe('# saved\n' + SOURCE)
  })

  it('shows what only the server can tell of an example: that it takes too long', async () => {
    const server = formulaServer()
    await openFormula(server)
    await ready()
    server.answerOnce('publishFormulaVersion', () =>
      Effect.fail(
        apiError('ASSESSMENT_FORMULA_EXAMPLES_FAILED', {
          report: EXAMPLES.map(({ name: called, expected }, index) => ({
            name: called,
            expected,
            ...(index === 0
              ? { outcome: 'failed', failure: { kind: 'too-slow' } }
              : { outcome: 'amount', amount: expected }),
          })),
        }),
      ),
    )
    await key.click()
    await name.fill('秋季规则')
    await confirm.click()
    await says('1 条示例未通过')
    const [first] = tableOf('formula-example').rows()
    expect(first!.querySelector('[data-actual]')!.getAttribute('data-hint')).toBe(
      '计算用时过长，请精简公式',
    )
    // it was said of these examples and this source, and of no others
    ;(await draftModel()).setValue(SOURCE + '# lighter\n')
    await ready()
  })
})
