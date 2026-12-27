import { useEffect } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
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
import {
  draftModel,
  goTo,
  openFormula,
  reread,
  says,
  tableOf,
  typeInto,
} from './support/workbench.tsx'

// A change somebody proposes: it waits in the rail until it is decided about,
// is read over beside what it changes, tried as its author settles it, and
// saved as exactly that.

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
const THIRD = { name: '金奖三次', input: { count: 3, level: 'gold' }, expected: '5' }
/** five for gold instead of three, said of the example there is and of one more */
const FIVE: ProposedFormula = {
  source: 'when level is gold: give 5\ngive count\n',
  parameters: PARAMETERS,
  examples: [{ ...GOLD, expected: '5' }, SILVER, THIRD],
}

const propose = async (server: FormulaServer, more: Partial<FormulaProposal> = {}) => {
  const onEnd = vi.fn()
  const proposal: FormulaProposal = {
    title: '金奖改为 5 分',
    baseRevision: 3,
    base: BASE,
    formula: FIVE,
    asked: true,
    onEnd,
    ...more,
  }
  function Contributor({ context: { propose: put } }: { context: FormulaReviewContext }) {
    useEffect(() => put(proposal), [put])
    return null
  }
  await openFormula(server, {
    slots: { 'assessment-formula/formula-review': { 'probe/review': Contributor } },
  })
  return onEnd
}
const actions = page.getByTestId('formula-review-actions')
const apply = page.getByTestId('formula-review-apply')
const table = tableOf('formula-example')
const lines = () =>
  table
    .rows()
    .map((row) => [
      table.cell(table.rows().indexOf(row), 'name:').textContent,
      row.getAttribute('data-verdict'),
    ])
const choose = (name: string, choice: '接受' | '拒绝' | '自定义') =>
  page
    .getByRole('radiogroup', { name: `如何处理示例 ${name}` })
    .getByRole('radio', { name: choice })
    .click()

describe('a proposal that waits', () => {
  it('stands in the rail, and leaves what its author is at alone', async () => {
    const server = formulaServer()
    const onEnd = await propose(server, { asked: false })
    await expect.element(page.getByTestId('formula-proposal-waits')).toMatchTextContent('待接受')
    // the draft is still what is on the page
    expect((await draftModel()).getValue()).toBe(CONTENT.source)
    // the word makes way for the two answers under the pointer
    await page.getByTestId('rail-proposal').hover()
    await page.getByTestId('formula-proposal-take').click()
    await vi.waitFor(() => expect(onEnd).toHaveBeenCalledExactlyOnceWith('applied'))
    expect(server.now.draft).toMatchObject(FIVE)
    await expect.element(page.getByTestId('rail-proposal')).not.toBeInTheDocument()
  })

  it('goes away with a press, and nothing is saved', async () => {
    const server = formulaServer()
    const onEnd = await propose(server, { asked: false })
    await page.getByTestId('rail-proposal').hover()
    await page.getByTestId('formula-proposal-close').click()
    expect(onEnd).toHaveBeenCalledExactlyOnceWith('declined')
    await expect.element(page.getByTestId('rail-proposal')).not.toBeInTheDocument()
    expect(server.wrote).toEqual([])
  })

  it('keeps what was decided about it while the draft is looked at', async () => {
    await propose(formulaServer())
    await choose('金奖三次', '拒绝')
    await goTo('code')
    await draftModel()
    await goTo('proposal')
    await expect
      .element(
        page
          .getByRole('radiogroup', { name: '如何处理示例 金奖三次' })
          .getByRole('radio', { name: '拒绝' }),
      )
      .toBeChecked()
  })
})

describe('a proposal read over', () => {
  it('is shown against the draft, tried, and saved as it is', async () => {
    const server = formulaServer()
    const onEnd = await propose(server)
    await expect.element(actions).toMatchTextContent('金奖改为 5 分代码 1 处示例 2 条')
    const code = page.getByTestId('formula-review-code')
    await expect.element(code).toMatchTextContent('give 5')
    await expect.element(code).toMatchTextContent('give 3')
    // what it does to each stands before those it leaves alone
    await expect.poll(lines).toEqual([
      [expect.stringContaining('金奖一次'), 'passed'],
      [expect.stringContaining('金奖三次'), 'passed'],
      ['银奖两次', 'passed'],
    ])
    expect(table.cell(0, 'expected:').textContent).toBe('3.005.00')
    await apply.click()
    await vi.waitFor(() => expect(onEnd).toHaveBeenCalledExactlyOnceWith('applied'))
    // nothing of the save says where it came from
    expect(server.wrote).toEqual([
      { to: 'updateFormulaDraft', payload: { expectedDraftRevision: 3, draft: FIVE } },
    ])
    expect((await draftModel()).getValue()).toBe(FIVE.source)
  })

  it('is saved as its author settles it, line by line', async () => {
    const server = formulaServer()
    await propose(server)
    await choose('金奖三次', '拒绝')
    await choose('金奖一次', '自定义')
    const at = lines().findIndex(([name]) => name!.includes('金奖一次'))
    await table.press(at, 'expected:')
    await userEvent.keyboard('9{Tab}')
    await expect.poll(() => lines()[at]![1]).toBe('failed')
    // it can be taken although one does not pass: that is said, and the choice theirs
    await says('应用后 1 条示例未通过')
    await apply.click()
    await expect.poll(() => server.now.draft.examples).toEqual([{ ...GOLD, expected: '9' }, SILVER])
  })

  it('takes all of it or none in one press, and nothing where nothing is left', async () => {
    const server = formulaServer()
    await propose(server, { formula: { ...FIVE, source: CONTENT.source } })
    await page.getByRole('button', { name: '全部拒绝' }).click()
    await says('没有接受任何变更')
    await expect.element(apply).toBeDisabled()
    await page.getByRole('button', { name: '全部接受' }).click()
    await expect.element(apply).toBeEnabled()
  })

  it('names what it does with the parameters, in the rail and at the heads of their columns', async () => {
    const parameters = parametersOf({
      count: { ...COUNT, maximum: 20 },
      level: LEVEL,
      extra: { type: 'boolean', title: '额外奖励' },
    })
    await propose(formulaServer(), {
      formula: {
        source: CONTENT.source,
        parameters,
        examples: EXAMPLES.map((one) => ({ ...one, input: { ...one.input, extra: true } })),
      },
    })
    await expect.element(actions).toMatchTextContent('参数 2 个')
    const marked = () =>
      [...document.querySelectorAll('[data-testid="formula-parameter-lines"] [data-name]')].map(
        (one) => [
          one.getAttribute('data-name'),
          one.querySelector('[data-mark]')?.getAttribute('data-mark') ?? null,
        ],
      )
    await expect.poll(marked).toEqual([
      ['count', 'changed'],
      ['level', null],
      ['extra', 'added'],
    ])
  })
})

describe('a proposal the draft has left behind', () => {
  it('cannot be taken, and another can be asked for', async () => {
    const server = formulaServer()
    const onEnd = await propose(server)
    await expect.element(apply).toBeEnabled()
    server.saveElsewhere({ source: 'give 4\n' })
    reread()
    await expect.element(actions).toMatchTextContent('建议生成后草稿有改动，不能应用')
    await expect.element(apply).not.toBeInTheDocument()
    await page.getByTestId('formula-review-redo').click()
    expect(onEnd).toHaveBeenCalledExactlyOnceWith('stale')
  })

  it('is one as well where something here is unsaved', async () => {
    const server = formulaServer()
    await propose(server, { asked: false })
    typeInto(await draftModel(), '# mine\n')
    await goTo('proposal')
    await expect.element(actions).toMatchTextContent('建议生成后草稿有改动，不能应用')
    expect(server.wrote).toEqual([])
  })
})

it('is opened from a line over the parts on a phone, and decided about there', async () => {
  await page.viewport(390, 844)
  const server = formulaServer()
  const onEnd = await propose(server, { asked: false })
  await page.getByTestId('formula-proposal-open').click()
  await expect.element(page.getByTestId('formula-review-code')).toMatchTextContent('give 5')
  await apply.click()
  await vi.waitFor(() => expect(onEnd).toHaveBeenCalledExactlyOnceWith('applied'))
  expect(server.now.draft).toMatchObject(FIVE)
})
