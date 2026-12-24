import { Effect } from 'effect'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { EXAMPLES, SOURCE, speakPlain } from './support/language.tsx'
import { CONTENT, formulaServer } from './support/server.tsx'
import { apiError } from './support/screen.tsx'
import { draftModel, openFormula, typeInto } from './support/workbench.tsx'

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

const open = () => page.getByTestId('formula-publish-open').click()
const name = page.getByRole('textbox', { name: '版本名称' })
const confirm = page.getByTestId('formula-publish-confirm')
const check = (key: string) =>
  page.getByTestId('formula-publish-checks').element().querySelector(`[data-check="${key}"]`)!
const ready = () =>
  expect.element(page.getByTestId('formula-gate')).toMatchTextContent('全部示例通过')

describe('publishing', () => {
  it('saves what is unsaved first, and names what goes out', async () => {
    const server = formulaServer()
    await openFormula(server)
    typeInto(await draftModel(), '# final\n')
    await ready()
    await open()
    // the dialog says that there is something to be saved, and so does its press
    expect(check('saved')).toHaveTextContent('有未保存的修改，发布前会先保存')
    await expect.element(confirm).toHaveTextContent('保存并发布')
    await expect.element(confirm).toBeDisabled()
    await name.fill(' 秋季规则 ')
    await confirm.click()
    await expect.element(page.getByText('已发布为 秋季规则。')).toBeVisible()
    expect(server.wrote.map(({ to }) => to)).toEqual([
      'updateFormulaDraft',
      'publishFormulaVersion',
    ])
    expect(server.wrote[1]!.payload).toEqual({ expectedDraftRevision: 4, releaseName: '秋季规则' })
    expect(server.versions[0]!.source).toBe('# final\n' + SOURCE)
    await expect
      .element(page.getByTestId('formula-latest-release'))
      .toHaveAttribute('data-release', 'same')
    // the next edit puts the draft ahead of it again
    typeInto(await draftModel(), '# next\n')
    await page.getByTestId('formula-save').click()
    await expect
      .element(page.getByTestId('formula-latest-release'))
      .toHaveAttribute('data-release', 'ahead')
  })

  it.each([
    [
      'an example does not come to what it should',
      { examples: [{ ...EXAMPLES[0]!, expected: '9' }] },
      'examples',
    ],
    ['nothing shows what it comes to', { examples: [] }, 'examples'],
    ['the source does not compile', { source: 'give size\n' }, 'compile'],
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
      'parameters',
    ],
  ])('waits while %s', async (_, more, key) => {
    const server = formulaServer({ draft: { ...CONTENT, ...more } })
    await openFormula(server)
    await draftModel()
    await open()
    await name.fill('秋季规则')
    await expect.poll(() => check(key).getAttribute('data-tone')).not.toBe('good')
    await expect.element(confirm).toBeDisabled()
  })

  it('stays with the name where that is taken', async () => {
    const server = formulaServer()
    server.answerOnce('publishFormulaVersion', () =>
      Effect.fail(apiError('ASSESSMENT_FORMULA_RELEASE_NAME_TAKEN')),
    )
    await openFormula(server)
    await ready()
    await open()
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
    await open()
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
    await open()
    await name.fill('秋季规则')
    await confirm.click()
    await expect.element(page.getByTestId('formula-failure')).toBeVisible()
    await expect
      .element(page.getByTestId('formula-save-state'))
      .toHaveAttribute('data-state', 'clean')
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
    await open()
    await name.fill('秋季规则')
    await confirm.click()
    await expect
      .element(page.getByTestId('formula-gate'))
      .toMatchTextContent('示例 金奖一次 未通过')
    await page.getByTestId('formula-test-case').first().click()
    await expect
      .element(page.getByTestId('formula-case-verdict'))
      .toMatchTextContent('计算用时过长，请精简公式')
    // it was said of these examples and this source, and of no others
    ;(await draftModel()).setValue(SOURCE + '# lighter\n')
    await expect.element(page.getByTestId('formula-gate')).toMatchTextContent('全部示例通过')
  })
})
