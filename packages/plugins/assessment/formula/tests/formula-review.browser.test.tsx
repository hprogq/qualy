import { useEffect } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import type { FormulaProposal, FormulaReviewContext, ProposedFormula } from '../src/surfaces.ts'
import {
  COUNT,
  EXAMPLES,
  LEVEL,
  PARAMETERS,
  parametersOf,
  speakPlain,
} from './support/language.tsx'
import { CONTENT, formulaServer, type FormulaServer } from './support/server.tsx'
import { draftModel, openFormula, reread, typeInto } from './support/workbench.tsx'

// A change somebody proposes, read over in the draft's place: shown against
// the draft, tried as its author settles it, and saved as exactly that.

let leave = () => {}
beforeAll(() => {
  leave = speakPlain()
})
afterAll(() => leave())
afterEach(async () => {
  await page.viewport(1280, 800)
})

const [GOLD, SILVER] = [EXAMPLES[0]!, EXAMPLES[1]!]
const BASE: ProposedFormula = { source: CONTENT.source, parameters: PARAMETERS, examples: EXAMPLES }
/** five for gold instead of three, said of the example there is and of one more */
const FIVE: ProposedFormula = {
  source: 'when level is gold: give 5\ngive count\n',
  parameters: PARAMETERS,
  examples: [
    { ...GOLD, expected: '5' },
    SILVER,
    { name: '金奖三次', input: { count: 3, level: 'gold' }, expected: '5' },
  ],
}

const propose = async (server: FormulaServer, more: Partial<FormulaProposal> = {}) => {
  const onEnd = vi.fn()
  const proposal: FormulaProposal = {
    ref: 'assistant:01920000-0000-7000-8000-0000000000c1',
    title: 'AI 建议',
    baseRevision: 3,
    base: BASE,
    formula: FIVE,
    onEnd,
    ...more,
  }
  function Contributor({ context: { propose: put } }: { context: FormulaReviewContext }) {
    useEffect(() => put(proposal), [put])
    return null
  }
  const view = await openFormula(server, {
    slots: { 'assessment-formula/formula-review': { 'probe/review': Contributor } },
  })
  return { onEnd, view }
}
const apply = page.getByTestId('formula-review-apply')
const row = (key: string) =>
  page
    .getByTestId('formula-review-examples')
    .element()
    .querySelector<HTMLElement>(`[data-key="${key}"]`)!
const said = (key: string) => row(key).querySelector('[data-testid="formula-review-result"]')!
const choose = async (key: string, choice: string) => {
  const at = page.getByTestId('formula-review-row').elements().indexOf(row(key))
  await page.getByTestId('formula-review-row').nth(at).getByRole('radio', { name: choice }).click()
}

describe('a proposal', () => {
  it('stands in the draft’s place, is tried, and saved as the next revision', async () => {
    const server = formulaServer()
    const { onEnd } = await propose(server)
    await expect.element(page.getByTestId('formula-reviewing')).toHaveTextContent('AI 建议')
    await expect.element(page.getByTestId('formula-diff-count')).toHaveTextContent('+1−1')
    await expect.poll(() => said('e0').getAttribute('data-verdict')).toBe('passed')
    expect(row('e0').dataset).toMatchObject({ kind: 'change', choice: 'accepted' })
    expect(row('a0').dataset).toMatchObject({ kind: 'add', choice: 'accepted' })
    // the one it leaves alone, and that still does what it should, is out of the way
    await expect
      .element(page.getByTestId('formula-review-untouched'))
      .toMatchTextContent('另有 1 条')
    // what acts on the draft waits
    await expect.element(page.getByTestId('formula-publish-open')).toBeDisabled()
    await expect.element(page.getByTestId('formula-versions-open')).toBeDisabled()

    await apply.click()
    await expect.element(page.getByTestId('formula-reviewing')).not.toBeInTheDocument()
    expect(onEnd).toHaveBeenCalledExactlyOnceWith('applied')
    expect(server.wrote).toEqual([
      {
        to: 'updateFormulaDraft',
        payload: {
          expectedDraftRevision: 3,
          draft: FIVE,
          candidate: { ref: 'assistant:01920000-0000-7000-8000-0000000000c1', edited: false },
        },
      },
    ])
    expect((await draftModel()).getValue()).toBe(FIVE.source)
  })

  it('takes what its author settles, line by line, and tries exactly that', async () => {
    const server = formulaServer()
    await propose(server)
    await expect.poll(() => said('a0').getAttribute('data-verdict')).toBe('passed')
    // rejected, the example is what it was, and the new source says otherwise
    await choose('e0', '拒绝')
    await expect.poll(() => said('e0').getAttribute('data-verdict')).toBe('failed')
    await choose('a0', '拒绝')
    expect(row('a0')).toMatchTextContent('建议新增')
    expect(said('a0').getAttribute('data-verdict')).toBe('removed')
    // written by hand, in place of either side
    await choose('e0', '自定义')
    const form = page.getByTestId('formula-example-new')
    await form.getByRole('textbox', { name: '名称' }).fill('金奖')
    await form.getByRole('textbox', { name: '预期值' }).fill('5')
    await page.getByTestId('formula-example-add-confirm').click()
    await expect.poll(() => said('e0').getAttribute('data-verdict')).toBe('passed')
    expect(row('e0').dataset['choice']).toBe('custom')
    // and one the proposal leaves alone, taken out
    await page.getByRole('button', { name: '展开' }).click()
    row('e1').querySelector<HTMLElement>('[data-testid="formula-review-drop"]')!.click()
    await expect.poll(() => said('e1').getAttribute('data-verdict')).toBe('removed')
    await apply.click()
    await expect.poll(() => server.wrote).toHaveLength(1)
    expect(server.wrote[0]!.payload).toMatchObject({
      draft: { examples: [{ name: '金奖', input: GOLD.input, expected: '5' }] },
      candidate: { edited: true },
    })
  })

  it('may be saved with an example that fails, and not with nothing taken', async () => {
    const server = formulaServer()
    await propose(server, { formula: { ...BASE, examples: [{ ...GOLD, expected: '4' }, SILVER] } })
    await expect.poll(() => said('e0').getAttribute('data-verdict')).toBe('failed')
    await expect.element(apply).toBeEnabled()
    await choose('e0', '拒绝')
    await expect.element(apply).toBeDisabled()
  })

  it('is put down without a trace', async () => {
    const server = formulaServer()
    const { onEnd } = await propose(server)
    await page.getByTestId('formula-review-discard').click()
    expect(onEnd).toHaveBeenCalledExactlyOnceWith('declined')
    await expect.element(page.getByTestId('formula-reviewing')).not.toBeInTheDocument()
    expect((await draftModel()).getValue()).toBe(CONTENT.source)
    expect(server.wrote).toEqual([])
  })

  it('does not go in over a draft that moved, and can be asked for again', async () => {
    const server = formulaServer()
    const { onEnd } = await propose(server)
    await expect.element(apply).toBeEnabled()
    server.saveElsewhere({ source: 'give 4\n' })
    reread()
    const redo = page.getByTestId('formula-review-redo')
    await expect.element(redo).toBeVisible()
    await expect.element(apply).not.toBeInTheDocument()
    await redo.click()
    expect(onEnd).toHaveBeenCalledExactlyOnceWith('stale')
  })

  it('does not go in when it is no formula', async () => {
    await propose(formulaServer(), { formula: { ...FIVE, source: 'give size\n' } })
    await expect.element(page.getByRole('tab', { name: /编译结果/ })).toMatchTextContent('1')
    await expect.element(apply).toBeDisabled()
    await page.getByRole('tab', { name: /编译结果/ }).click()
    await expect
      .element(page.getByTestId('formula-diagnostic'))
      .toMatchTextContent('没有参数 size.')
  })

  it('says what it changes in the parameters, and tries itself by the new ones', async () => {
    const parameters = parametersOf({
      count: { ...COUNT, maximum: 20 },
      level: LEVEL,
      extra: { type: 'boolean', title: '是否加分' },
    })
    await propose(formulaServer(), {
      formula: {
        source: 'when extra is true: give 9\ngive count\n',
        parameters,
        examples: [
          { name: '加分', input: { count: 12, level: 'gold', extra: true }, expected: '9' },
        ],
      },
    })
    await page.getByRole('tab', { name: /参数变化/ }).click()
    const table = page.getByTestId('formula-review-parameters')
    await expect.element(table).toMatchTextContent('次数')
    expect(
      [...table.element().querySelectorAll<HTMLElement>('[data-parameter]')].map(({ dataset }) => [
        dataset['parameter'],
        dataset['change'],
      ]),
    ).toEqual([
      ['count', 'changed'],
      ['extra', 'added'],
    ])
    await expect.element(page.getByTestId('value-form-try')).toMatchTextContent('是否加分')
  })

  it('is shown against the latest publication as well', async () => {
    const server = formulaServer()
    server.published({ source: 'give 1\n' })
    await propose(server)
    await page.getByRole('button', { name: '与最新发布版本比较代码' }).click()
    await expect.element(page.getByTestId('formula-diff-count')).toHaveTextContent('+2−1')
  })

  it('stands on a phone as tabs, with the two decisions under them', async () => {
    await page.viewport(390, 844)
    await propose(formulaServer())
    for (const name of [/代码变更/, /试运行/, /示例变更/, /参数变化/, /编译结果/]) {
      await expect.element(page.getByRole('tab', { name })).toBeInTheDocument()
    }
    await page.getByRole('tab', { name: /示例变更/ }).click()
    await expect.element(page.getByTestId('formula-review-row').first()).toBeVisible()
    const [discard, save] = [page.getByTestId('formula-review-discard'), apply].map((key) =>
      key.element().getBoundingClientRect(),
    )
    expect(discard!.top).toBeCloseTo(save!.top, 0)
    expect(save!.right).toBeLessThanOrEqual(390)
  })
})

describe('meanwhile', () => {
  it('a proposal that is taken away leaves the draft as it was', async () => {
    const server = formulaServer()
    const { view } = await propose(server)
    await expect.element(apply).toBeEnabled()
    // saving is held: what it would keep is not what is on screen
    await expect.element(page.getByTestId('formula-save')).toBeDisabled()
    await view.unmount()
    await openFormula(server)
    expect((await draftModel()).getValue()).toBe(CONTENT.source)
  })

  it('what its author had typed is not written over', async () => {
    const server = formulaServer()
    let put: FormulaReviewContext['propose'] = () => () => undefined
    function Waiting({ context }: { context: FormulaReviewContext }) {
      put = context.propose
      return null
    }
    await openFormula(server, {
      slots: { 'assessment-formula/formula-review': { 'probe/review': Waiting } },
    })
    typeInto(await draftModel(), '# mine\n')
    await expect.element(page.getByTestId('formula-save')).toBeEnabled()
    put({
      ref: 'assistant:x',
      title: 'AI 建议',
      baseRevision: 3,
      base: BASE,
      formula: FIVE,
      onEnd: () => undefined,
    })
    await expect.element(page.getByTestId('formula-review-redo')).toBeVisible()
    await page.getByTestId('formula-review-redo').click()
    expect((await draftModel()).getValue()).toBe('# mine\n' + CONTENT.source)
  })
})
