import { Effect } from 'effect'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { SOURCE, speakPlain } from './support/language.tsx'
import { formulaServer } from './support/server.tsx'
import { addressNow, apiError } from './support/screen.tsx'
import { draftModel, openFormula, typeInto } from './support/workbench.tsx'

// A formula's publications and the saved states of its draft: each is read as
// it was, tried as it was, and can become the draft again.

let leave = () => {}
beforeAll(() => {
  leave = speakPlain()
})
afterAll(() => leave())
afterEach(async () => {
  await page.viewport(1280, 800)
})

const confirm = () => page.getByTestId('confirm-accept').click()
const form = page.getByTestId('value-form-try')
const tryIt = async () => {
  await form.getByRole('textbox', { name: /次数/ }).fill('4')
  await form.getByRole('combobox').click()
  await page.getByRole('option', { name: '银奖' }).click()
  await page.getByTestId('formula-try-run').click()
}
const restored = async (name: string) => {
  await expect.element(page.getByTestId('formula-editor')).toBeVisible()
  await expect.element(page.getByText(name)).toBeVisible()
}

describe('a publication', () => {
  it('is what it was, runs the program it was frozen as, and can be the draft again', async () => {
    const server = formulaServer()
    server.published({ source: 'give 7\n', releaseName: '春季规则' })
    server.published()
    await openFormula(server, { at: '?view=release-1' })
    const view = page.getByTestId('formula-release-view')
    await expect.element(view).toMatchTextContent('春季规则')
    await expect.element(page.getByTestId('formula-release-source')).toMatchTextContent('give 7')
    await tryIt()
    await expect.element(page.getByTestId('formula-try-result')).toMatchTextContent('结果7')

    // its examples came out as they were published, and nothing in them moves
    await page.getByTestId('formula-test-case').first().click()
    const sheet = page.getByTestId('formula-case-editor')
    await expect.element(sheet.getByRole('textbox', { name: '名称' })).toBeDisabled()
    await expect
      .element(page.getByTestId('formula-case-verdict'))
      .toHaveAttribute('data-verdict', 'passed')
    await page.getByRole('button', { name: '载入试运行' }).click()
    await expect.element(form.getByRole('textbox', { name: /次数/ })).toHaveValue('1')

    await page.getByRole('tab', { name: /^参数/ }).click()
    await expect.element(page.getByTestId('formula-parameters')).toMatchTextContent('金奖银奖')
    expect(page.getByTestId('formula-parameter-edit').elements()).toHaveLength(0)
    await page.getByRole('tab', { name: '发布环境' }).click()
    await expect
      .element(page.getByTestId('formula-release-environment'))
      .toMatchTextContent('编写语言Plain')

    await page.getByTestId('formula-release-restore').click()
    await restored('已恢复为当前草稿。')
    expect(server.wrote.map(({ payload }) => payload)).toEqual([
      { expectedDraftRevision: 3, from: { kind: 'published-version', versionNo: 1 } },
    ])
    expect((await draftModel()).getValue()).toBe('give 7\n')
  })

  it('gets another name and other notes without being published again', async () => {
    const server = formulaServer()
    server.published()
    await openFormula(server)
    await page.getByTestId('formula-versions-open').click()
    await page.getByTestId('formula-release-rename').click()
    const name = page.getByRole('dialog', { name: '编辑版本信息' }).getByRole('textbox').first()
    await expect.element(name).toHaveValue('规则 1')
    await name.fill('秋季规则')
    await page.getByRole('button', { name: '保存', exact: true }).last().click()
    await expect.element(page.getByTestId('formula-versions')).toMatchTextContent('秋季规则')
    expect(server.versions).toHaveLength(1)
    expect(server.wrote).toMatchObject([{ to: 'updateFormulaVersionInfo' }])
  })
})

describe('a saved state of the draft', () => {
  it('says how it came to be, is compiled and tried, and restored by its number', async () => {
    const server = formulaServer()
    server.revision({ origin: 'created', source: '' })
    server.revision({ source: 'give 7\n', candidate: { ref: 'assistant:x', edited: true } })
    await openFormula(server)
    await page.getByTestId('formula-versions-open').click()
    await page.getByRole('tab', { name: '草稿记录' }).click()
    await page.getByTestId('formula-revision').first().click()
    await expect
      .element(page.getByTestId('formula-revision-view'))
      .toMatchTextContent('应用候选修改后又作调整')
    // it is worked out here what its examples come to by it
    await expect
      .element(page.getByTestId('formula-test-case').first())
      .toHaveAttribute('data-verdict', 'failed')
    await tryIt()
    await expect.element(page.getByTestId('formula-try-result')).toMatchTextContent('结果7')
    await page.getByTestId('formula-revision-restore').click()
    await restored('已恢复为当前草稿。')
    expect(server.wrote[0]!.payload).toEqual({
      expectedDraftRevision: 3,
      from: { kind: 'draft-revision', revisionNo: 2 },
    })
  })

  it('can be one with nothing written in it yet', async () => {
    const server = formulaServer()
    server.revision({ origin: 'created', source: '', examples: [] })
    await openFormula(server, { at: '?view=revision-1' })
    await expect.element(page.getByText('该次保存没有代码')).toBeVisible()
    await expect.element(page.getByText('该次保存未包含示例')).toBeVisible()
    await expect.element(page.getByTestId('formula-try-run')).toBeDisabled()
  })
})

describe('looking back', () => {
  it('costs nothing that is unsaved, and replacing it is asked about', async () => {
    const server = formulaServer()
    server.published({ source: 'give 7\n' })
    await openFormula(server)
    const model = await draftModel()
    typeInto(model, '# mine\n')
    await page.getByTestId('formula-versions-open').click()
    await page.getByTestId('formula-release').click()
    await expect.element(page.getByTestId('formula-release-view')).toBeVisible()
    await page.getByTestId('formula-release-restore').click()
    await page.getByTestId('confirm-dismiss').click()
    expect(server.wrote).toEqual([])
    // Escape comes back to the draft, with what was typed in it
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByTestId('formula-editor')).toBeVisible()
    expect(model.getValue()).toBe('# mine\n' + SOURCE)
    await page.getByTestId('formula-versions-open').click()
    await page.getByTestId('formula-release').click()
    await page.getByTestId('formula-release-restore').click()
    await confirm()
    await expect.poll(async () => (await draftModel()).getValue()).toBe('give 7\n')
  })

  it.each([
    ['a version', '?view=release-9'],
    ['a revision', '?view=revision-9'],
  ])('at %s that is not there leads back to the draft', async (_, at) => {
    const server = formulaServer()
    await openFormula(server, { at })
    const found = () => document.querySelector('[data-slot="resource-state"]')
    await expect.poll(() => found()?.getAttribute('data-state')).toBe('missing')
    const seat = found()!
    // another try would bring back nothing
    expect(seat.querySelectorAll('button')).toHaveLength(1)
    seat.querySelector('button')!.click()
    await expect.element(page.getByTestId('formula-editor')).toBeVisible()
    expect(addressNow()).toBe(`/assessment/formulas/${server.id}`)
  })

  it('says that the saves could not be listed, and not that there are none', async () => {
    const server = formulaServer()
    const refuse = () => Effect.fail(apiError('SERVICE_UNAVAILABLE'))
    server.client.listFormulaDraftRevisions = refuse
    await openFormula(server)
    await page.getByTestId('formula-versions-open').click()
    await page.getByRole('tab', { name: '草稿记录' }).click()
    const unreadable = page.getByTestId('formula-revisions-unreadable')
    await expect.element(unreadable, { timeout: 10_000 }).toBeVisible()
    expect(page.getByTestId('formula-revisions-empty').elements()).toHaveLength(0)
  })

  it('says when there is nothing to look back at', async () => {
    await openFormula(formulaServer())
    await page.getByTestId('formula-versions-open').click()
    await expect.element(page.getByText('还没有发布版本')).toBeVisible()
    await page.getByRole('tab', { name: '草稿记录' }).click()
    await expect.element(page.getByTestId('formula-revisions-empty')).toBeVisible()
  })
})
