import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  BOTH_CALCULATORS,
  choose,
  compose,
  FORMULA_VERSION_ID,
  formulaItem,
  GRADE,
  ITEM_ID,
  nameBox,
  officerItem,
  officerWithAppeals,
  open,
  OWN_CALCULATORS,
  paper,
  PAPER_ID,
  participant,
  previewFor,
  saveKey,
  seat,
  SECTION_ID,
} from './support/question-page.tsx'
import { addressNow } from './support/screen.tsx'

// The same question in the hand: a page that says what each of its pages is
// set to, each of them a level deeper, and what is chosen from below.

beforeEach(() => page.viewport(390, 844))
afterEach(() => page.viewport(1280, 800))

type Saved = { config?: unknown }
const groups = [
  { ...paper, cap: '100' },
  { ...paper, id: SECTION_ID, parentGroupId: PAPER_ID, name: '学生工作', cap: '10' },
]
const setUp = (had: Parameters<typeof open>[0] = {}) =>
  open({
    items: [{ ...officerWithAppeals(), scoreGroupId: SECTION_ID }],
    groups,
    question: ITEM_ID,
    panel: 'home',
    withBack: true,
    ...had,
  })
const rule = (had: Parameters<typeof open>[0] = {}) =>
  setUp({
    items: [
      formulaItem({
        defaultFromFieldId: null,
        bindings: { bonus: { kind: 'constant', value: '65.5' } },
      }),
    ],
    surfaces: BOTH_CALCULATORS,
    preview: previewFor('formula@1', {
      parameters: { level: { ...GRADE, title: '等级分' }, bonus: { ...GRADE, title: '加分' } },
    }),
    formulas: {
      items: [],
      nextCursor: null,
      current: {
        versionId: FORMULA_VERSION_ID,
        functionId: '01920000-0000-7000-8000-0000000000e1',
        functionName: '竞赛加分',
        functionDescription: null,
        versionNo: 3,
        releaseName: '2025 秋季规则',
        releaseNotes: null,
        publishedAt: '2026-01-01T00:00:00.000Z',
        parameters: {
          type: 'object',
          properties: { level: { ...GRADE, title: '等级分' }, bonus: { ...GRADE, title: '加分' } },
          required: ['level', 'bonus'],
          additionalProperties: false,
        },
        bindableForNew: true,
      },
    },
    ...had,
  })
const home = () => page.getByTestId('setup-home')
const goTo = async (leaf: string) => {
  await userEvent.click(await seat(`[data-testid="setup-home"] [data-leaf="${leaf}"]`))
  await expect.element(home()).not.toBeInTheDocument()
}
const back = () => page.getByTestId('to-contents').click()
const says = (leaf: string) =>
  document.querySelector(`[data-testid="setup-home"] [data-leaf="${leaf}"]`)?.textContent
const rise = () => page.getByRole('dialog')
const shut = async () => {
  await rise().getByRole('button', { name: '关闭' }).first().click()
  await expect.element(rise()).not.toBeInTheDocument()
}
const line = (id: string) => seat(`[data-line="${id}"]`)
/** nothing is wider than the hand */
const fits = () => expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)

describe('the pages of a question in the hand', () => {
  it('are led to from one that says what each is set to, and from any of them back to it', async () => {
    await setUp()
    await vi.waitFor(() =>
      expect(['basics', 'scoring', 'fields', 'review'].map(says)).toEqual([
        '基本信息参评人申报，审核后生效',
        '计分方式每条 2 分，计入学生工作',
        '字段1 个申报字段',
        '审核流程班委初审',
      ]),
    )
    fits()
    await goTo('scoring')
    await expect.element(page.getByTestId('scoring-hand')).toBeVisible()
    fits()
    await back()
    await expect.element(home()).toBeVisible()
    expect(addressNow()).toContain('panel=home')
    // the way back was the browser's own, so nothing is left to go back over
    await goTo('review')
    await page.getByTestId('browser-back').click()
    await expect.element(home()).toBeVisible()
  })

  it('say on the way out what is not saved, and keep it', async () => {
    await setUp()
    await goTo('basics')
    await nameBox().fill('学生干部任职（改）')
    await expect.element(page.getByText('未保存', { exact: true })).toBeVisible()
    await back()
    await expect.element(page.getByTestId('setup-standing')).toMatchTextContent(/未保存/)
    await expect.element(saveKey()).toBeEnabled()
  })

  it('stand over what keeps the question from being saved, each led to by a line', async () => {
    await compose({ panel: 'home' })
    await expect.element(home()).toBeVisible()
    await saveKey().click()
    await page.getByTestId('setup-owes-basics').click()
    await expect.element(nameBox()).toBeVisible()
    await expect.element(page.getByTestId('setup-stopped')).not.toBeInTheDocument()
    await nameBox().fill('志愿服务')
    fits()
  })
})

describe('how it is scored, in the hand', () => {
  it('is a line to each setting, chosen from below', async () => {
    const saved: (Saved & { scoreGroupId?: string; maxEntries?: number })[] = []
    await setUp({ saved })
    await goTo('scoring')
    await userEvent.click(await line('group'))
    await expect.element(rise()).toMatchTextContent(/学生工作/)
    await rise()
      .getByRole('radio', { name: /直接计入总分/ })
      .click()
    await expect.element(rise()).not.toBeInTheDocument()
    await expect.element(await line('group')).toMatchTextContent(/直接计入总分/)
    await userEvent.click(await line('folding'))
    await rise()
      .getByRole('radio', { name: /计最高 N 条之和/ })
      .click()
    await expect.element(rise().getByRole('spinbutton')).toBeVisible()
    await shut()
    await expect.element(await line('folding')).toMatchTextContent(/计最高 2 条之和/)
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({
      scoreGroupId: PAPER_ID,
      config: { scoringConfig: { aggregator: { ref: 'top-n-sum@1', config: { n: 2 } } } },
    })
  })

  it('has a table written condition by condition, with an amount on every line', async () => {
    const saved: Saved[] = []
    await setUp({ surfaces: OWN_CALCULATORS, saved })
    await goTo('scoring')
    await page.getByRole('radio', { name: /^分值表/ }).click()
    await page.getByTestId('table-condition').click()
    const form = page.getByTestId('table-condition-form')
    await form.getByRole('textbox', { name: '条件名称' }).fill('获奖级别')
    await form.getByRole('textbox', { name: '第 1 个选项' }).fill('国家级')
    await form.getByRole('button', { name: '添加选项' }).click()
    await form.getByRole('textbox', { name: '第 2 个选项' }).fill('省部级')
    await shut()
    await page.getByTestId('score-table-add-condition').click()
    await form.getByRole('textbox', { name: '条件名称' }).fill('名次')
    await form.getByRole('textbox', { name: '第 1 个选项' }).fill('第一名')
    await shut()
    // the amounts of every option of the first condition stand under its name
    await expect.element(page.getByRole('heading', { name: '国家级' })).toBeVisible()
    await page.getByRole('textbox', { name: '国家级、第一名的分值' }).fill('3 分')
    await page.getByRole('textbox', { name: '省部级、第一名的分值' }).fill('2')
    fits()
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect((saved[0]!.config as any).scoringConfig.calculator.config).toMatchObject({
      axes: [
        { title: '获奖级别', options: [{ label: '国家级' }, { label: '省部级' }] },
        { title: '名次', options: [{ label: '第一名' }] },
      ],
      amounts: [['3'], ['2']],
    })
  })

  it('has the formula, its version and what it takes on lines of their own', async () => {
    await rule()
    await goTo('scoring')
    await expect.element(await line('formula')).toMatchTextContent(/竞赛加分/)
    await expect.element(await line('release')).toMatchTextContent(/2025 秋季规则/)
    await userEvent.click(await line('parameters'))
    await expect.element(page.getByTestId('fields-hand')).toBeVisible()
  })
})

describe('the fields in the hand', () => {
  it('are one list at a time, a fixed value filled in where it stands', async () => {
    const saved: Saved[] = []
    await rule({ saved })
    await goTo('fields')
    const rows = page.getByTestId('parameter-row')
    await vi.waitFor(() => expect(rows.elements()).toHaveLength(2))
    await page.getByRole('textbox', { name: '加分的固定值' }).fill('70')
    // whoever gives it is chosen from below
    await rows.nth(1).getByRole('button', { name: /加分/ }).click()
    await rise()
      .getByRole('radio', { name: /由审核人认定/ })
      .click()
    await shut()
    await choose('judged')
    await expect.element(await seat('[data-field-row^="judged:"]')).toBeVisible()
    fits()
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect((saved[0]!.config as any).scoringConfig.recognitions).toHaveLength(2)
  })

  it('may be set several at a time, with the keys for that at the foot', async () => {
    await rule()
    await goTo('fields')
    await page.getByRole('button', { name: '批量设置' }).click()
    await page.getByRole('button', { name: '全选' }).click()
    await expect.element(page.getByText('已选 2 个')).toBeVisible()
    expect(saveKey().elements()).toHaveLength(0)
    await page.getByRole('button', { name: '由审核人认定' }).click()
    await expect.element(saveKey()).toBeVisible()
    await vi.waitFor(() =>
      expect(document.querySelectorAll('[data-testid="parameter-value"]')).toHaveLength(0),
    )
  })

  it('are added by their kind, and gone again where nothing was written', async () => {
    await setUp()
    await goTo('fields')
    await expect.poll(() => page.getByTestId('filed-row').elements()).toHaveLength(1)
    await page.getByTestId('field-add').click()
    await userEvent.click(await seat('[data-testid="field-kinds"] [data-type="text"]'))
    await expect.element(page.getByTestId('filed-name')).toBeVisible()
    await shut()
    await expect.poll(() => page.getByTestId('filed-row').elements()).toHaveLength(1)
  })
})

describe('the review steps in the hand', () => {
  it('are written from below, and put in another order once somebody says so', async () => {
    const saved: Saved[] = []
    await setUp({ items: [officerItem()], saved })
    await goTo('review')
    await page.getByTestId('step-add-normal').click()
    await page.getByTestId('step-name').fill('辅导员审核')
    await rise().getByRole('radio', { name: '班级' }).click()
    await rise().getByRole('button', { name: '审核员' }).click()
    await shut()
    fits()
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(
      (saved[0]!.config as any).reviewPolicy.normal.stages.map((one: any) => one.label),
    ).toEqual(['班委初审', '辅导员审核'])
  })

  it('show who would take them, in the sheet from below', async () => {
    await setUp({
      people: [participant('p-0001', '王一鸣')],
      route: () => [
        {
          id: 's-first',
          route: 'normal',
          label: '班委初审',
          nodeName: '一班',
          roleNames: ['审核员'],
          current: false,
          skipped: null,
          blockedReason: null,
          reviewers: [{ id: 'r', name: '周宁', businessNo: null }],
        },
      ],
    })
    await goTo('review')
    await page.getByTestId('preview-open').click()
    await expect.element(rise()).toMatchTextContent(/王一鸣/)
    await expect.element(rise()).toMatchTextContent(/周宁/)
    await shut()
  })
})

describe('what it was, in the hand', () => {
  const version = (no: number, over: Record<string, unknown> = {}) => ({
    ...officerItem().currentRevision,
    id: `77777777-7777-4777-8777-77777777777${no}`,
    revisionNo: no,
    authorName: '周敏',
    createdAt: `2026-02-0${no}T02:00:00.000Z`,
    parts: {},
    handled: null,
    ...over,
  })

  it('is a list of versions, each a level deeper, which the browser leaves as well', async () => {
    await setUp({
      items: [
        { ...officerItem(), currentRevision: { ...officerItem().currentRevision, revisionNo: 2 } },
      ],
      revisions: [version(2, { displayConfig: { basis: '第十二条' } }), version(1)],
    })
    await goTo('versions')
    const lines = page.getByTestId('version')
    await expect.poll(() => lines.elements()).toHaveLength(2)
    await lines.first().click()
    await expect.element(page.getByTestId('version-view')).toMatchTextContent(/评分依据/)
    await page.getByTestId('browser-back').click()
    await expect.poll(() => lines.elements()).toHaveLength(2)
    await lines.last().click()
    await back()
    await expect.poll(() => lines.elements()).toHaveLength(2)
    await back()
    await expect.element(home()).toBeVisible()
    expect(addressNow()).not.toContain('version=')
  })
})

describe('a question that is only read, in the hand', () => {
  it('offers nothing that would change it', async () => {
    await setUp({ status: 'archived' })
    await goTo('fields')
    expect(page.getByTestId('field-add').elements()).toHaveLength(0)
    await back()
    await goTo('basics')
    await expect.element(nameBox()).toBeDisabled()
    expect(saveKey().elements()).toHaveLength(0)
    await expect.element(page.getByTestId('preview-open')).toBeVisible()
  })
})
