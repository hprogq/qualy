import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import {
  amountBox,
  BOTH_CALCULATORS,
  determine,
  FORMULA_VERSION_ID,
  formulaItem,
  GRADE,
  ITEM_ID,
  nameBox,
  officerItem,
  open,
  OTHER_ID,
  parameterRow,
  pick,
  previewFor,
  RECOGNITION_ID,
  saveKey,
  turnTo,
} from './support/question-page.tsx'

// Scoring a question by a published formula: which one and which version of
// it, and what becomes of the question while another way is tried.

beforeEach(() => page.viewport(1600, 900))
afterEach(() => page.viewport(1280, 800))

const FUNCTION_ID = '01920000-0000-7000-8000-0000000000e1'
const OTHER_FUNCTION_ID = '01920000-0000-7000-8000-0000000000e2'
const NEWER_VERSION_ID = '01920000-0000-7000-8000-0000000000f3'
const OTHER_VERSION_ID = '01920000-0000-7000-8000-0000000000f4'
const parametersOf = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})
const TEAM = {
  level: { ...GRADE, title: '等级分' },
  team: { type: 'boolean', title: '是否团队' },
}
const option = (over: Record<string, unknown> = {}) => ({
  versionId: FORMULA_VERSION_ID,
  functionId: FUNCTION_ID,
  functionName: '竞赛加分',
  functionDescription: '按获奖等级折算',
  versionNo: 3,
  releaseName: '2025 秋季规则',
  releaseNotes: null,
  publishedAt: '2026-01-01T00:00:00.000Z',
  parameters: parametersOf({ level: { ...GRADE, title: '等级分' } }),
  ...over,
})
const formulas = (current: unknown = { ...option(), bindableForNew: true }) => ({
  items: [
    option(),
    option({
      versionId: NEWER_VERSION_ID,
      versionNo: 4,
      releaseName: '2026 春季规则',
      releaseNotes: '新增团队折算',
      parameters: parametersOf(TEAM),
    }),
    option({
      versionId: OTHER_VERSION_ID,
      functionId: OTHER_FUNCTION_ID,
      functionName: '志愿服务时长折算',
      functionDescription: '按小时数分段折算',
      versionNo: 1,
      parameters: parametersOf({ hours: { type: 'integer', minimum: 0, title: '服务时长' } }),
    }),
  ],
  nextCursor: null,
  current,
})

type Saved = { config?: unknown }
const scoringOf = (one: Saved | undefined) =>
  (one!.config as { scoringConfig: Record<string, any> }).scoringConfig
const setUp = (had: Parameters<typeof open>[0] = {}) =>
  open({
    items: [formulaItem()],
    question: ITEM_ID,
    panel: 'scoring',
    surfaces: BOTH_CALCULATORS,
    formulas: formulas(),
    ...had,
  })
const part = () => page.getByTestId('formula-part')
const window = () => page.getByTestId('choose-formula')
const lines = () => [...document.querySelectorAll('[data-choose]')].map((one) => one.textContent)
const versions = () =>
  window()
    .getByTestId('formula-version')
    .elements()
    .map((one) => [one.getAttribute('data-version-id'), one.getAttribute('aria-checked')])
const version = (id: string) =>
  page.elementLocator(document.querySelector<HTMLElement>(`[data-version-id="${id}"]`)!)
const use = () => window().getByRole('button', { name: '使用该版本' })

describe('choosing a published formula', () => {
  it('is asked for once the way is chosen, and changes nothing until a version is taken', async () => {
    const saved: Saved[] = []
    await setUp({ items: [officerItem()], formulas: formulas(null), saved })
    await pick('formula@1')
    await expect.element(part()).toBeVisible()
    // without one the question is not whole
    await saveKey().click()
    await expect.element(page.getByTestId('setup-owes-scoring')).toMatchTextContent(/公式/)
    expect(saved).toHaveLength(0)
    await page.getByRole('button', { name: '选择公式' }).click()
    await vi.waitFor(() => expect(lines()).toHaveLength(2))
    await window().getByRole('button', { name: '关闭' }).first().click()
    await expect.element(window()).not.toBeInTheDocument()
    // the amount there was is still there
    await pick('fixed@1')
    await expect.element(amountBox()).toHaveValue('2.00')
    await expect.element(saveKey()).toBeDisabled()

    await pick('formula@1')
    await page.getByRole('button', { name: '选择公式' }).click()
    await vi.waitFor(() => expect(versions()).toHaveLength(2))
    await version(FORMULA_VERSION_ID).click()
    await use().click()
    await expect.element(window()).not.toBeInTheDocument()
    await expect.element(part()).toMatchTextContent(/竞赛加分2025 秋季规则/)
    await expect.element(part()).toMatchTextContent(/1 个参数等级分/)
    // and what it takes is filled in on the page of the fields
    await part().getByRole('button', { name: '填写参数' }).click()
    await page.getByRole('textbox', { name: '等级分的固定值' }).fill('80')
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(scoringOf(saved[0])).toMatchObject({
      version: 1,
      calculator: { ref: 'formula@1', config: { versionId: FORMULA_VERSION_ID } },
      bindings: { level: { kind: 'constant', value: '80' } },
    })
  })

  it('shows each formula once with its versions, the one in use marked, and what the others change', async () => {
    const saved: Saved[] = []
    await setUp({
      items: [formulaItem(), { ...formulaItem(), id: OTHER_ID, title: '学科竞赛' }],
      saved,
      preview: previewFor('formula@1', { parameters: TEAM }),
    })
    await page.getByRole('button', { name: '更换公式' }).click()
    await vi.waitFor(() => expect(lines()).toHaveLength(2))
    expect(lines()[0]).toMatch(/竞赛加分当前使用/)
    // newest first, with the one in use looked at: taking it would change nothing
    await expect.poll(versions).toEqual([
      [NEWER_VERSION_ID, 'false'],
      [FORMULA_VERSION_ID, 'true'],
    ])
    await expect.element(use()).toBeDisabled()
    await expect.element(window()).toMatchTextContent(/本批次使用该公式的项目学科竞赛/)
    await version(NEWER_VERSION_ID).click()
    await expect.element(window()).toMatchTextContent(/1 个新增参数/)
    await use().click()
    await expect.element(part()).toMatchTextContent(/2026 春季规则/)
    // what is new to it waits for a value, and what was there stays as it was
    await turnTo('fields')
    await expect.element(await parameterRow('level')).toMatchTextContent(/由审核人认定/)
    await determine('team')
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    const scoring = scoringOf(saved[0])
    expect(scoring['calculator'].config).toEqual({ versionId: NEWER_VERSION_ID })
    expect(scoring['recognitions'].map((one: any) => [one.label, one.id ?? null])).toEqual([
      ['认定级别', RECOGNITION_ID],
      ['是否团队', null],
    ])
  })

  it('is found by its name, by what is said of it and by what it takes', async () => {
    await setUp()
    await page.getByRole('button', { name: '更换公式' }).click()
    const seek = window().getByRole('searchbox')
    for (const [words, name] of [
      ['志愿', '志愿服务时长折算'],
      ['小时数', '志愿服务时长折算'],
      ['等级分', '竞赛加分'],
    ]) {
      await seek.fill(words!)
      await expect.poll(lines).toEqual([expect.stringContaining(name!)])
    }
    await seek.fill('不存在的公式')
    await expect.element(window()).toMatchTextContent(/没有匹配的公式/)
  })

  it('has its fields and determinations back when another way was only tried', async () => {
    const saved: Saved[] = []
    const item = formulaItem()
    await setUp({ items: [item], saved })
    await expect.element(part()).toBeVisible()
    await pick('fixed@1')
    await amountBox().fill('4.75')
    await pick('formula@1')
    await expect.element(part()).toMatchTextContent(/竞赛加分/)
    await expect.element(saveKey()).toBeDisabled()
    await pick('fixed@1')
    await expect.element(amountBox()).toHaveValue('4.75')
    await pick('formula@1')
    // and a save for another reason sends the arithmetic as it arrived
    await turnTo('basics')
    await nameBox().fill('竞赛获奖（改）')
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    const { calculator, recognitions, bindings } = scoringOf(saved[0])
    expect({ calculator, recognitions, bindings }).toEqual({
      calculator: item.currentRevision.scoringConfig.calculator,
      recognitions: item.currentRevision.scoringConfig.recognitions,
      bindings: item.currentRevision.scoringConfig.bindings,
    })
  })

  it('is let go of with a save, and taken back while that is out it is set up afresh', async () => {
    let answer!: () => void
    const answerAfter = new Promise<void>((resolve) => {
      answer = resolve
    })
    const saved: Saved[] = []
    await setUp({ saved, answerAfter })
    await expect.element(part()).toBeVisible()
    await pick('fixed@1')
    await amountBox().fill('4.75')
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(scoringOf(saved[0])).toMatchObject({
      calculator: { ref: 'fixed@1', config: { value: '4.75' } },
      recognitions: {},
      bindings: {},
    })
    await pick('formula@1')
    answer()
    await expect.element(saveKey()).toBeEnabled()
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(2)
    // the server has let go of the identity it had, and would refuse it
    const [level] = scoringOf(saved[1])['recognitions']
    expect(level).toMatchObject({ label: '认定级别', defaultFromFieldId: 'claimed-level' })
    expect(level.id ?? null).toBeNull()
  })
})
