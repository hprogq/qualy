import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  BOTH_CALCULATORS,
  compose,
  determine,
  filedRows,
  formulaItem,
  GRADE,
  ITEM_ID,
  LEVEL,
  nameBox,
  officerItem,
  officerWithAppeals,
  open,
  parameterRow,
  pick,
  previewFor,
  RECOGNITION_ID,
  saveKey,
  seat,
  tick,
  turnTo,
} from './support/question-page.tsx'
import { apiError } from './support/screen.tsx'

// Who gives which value: what is the same for every claim, what is settled
// for each of them, and what is asked of whoever files one.

beforeEach(() => page.viewport(1600, 900))
afterEach(() => page.viewport(1280, 800))

type Saved = { config?: unknown }
const configOf = (one: Saved | undefined) =>
  one!.config as {
    formConfig: { fields: Record<string, any>[] }
    scoringConfig: Record<string, any>
    displayConfig: Record<string, any>
  }
const TWO = {
  parameters: { level: { ...GRADE, title: '等级分' }, bonus: { ...GRADE, title: '加分' } },
}
const setUp = (had: Parameters<typeof open>[0] = {}) =>
  open({
    items: [formulaItem()],
    question: ITEM_ID,
    panel: 'fields',
    surfaces: BOTH_CALCULATORS,
    ...had,
  })
const judged = () => page.getByTestId('fields-judged')
/** the row of a determination, by its name */
const judgedRow = (name: RegExp) => judged().getByRole('button', { name })
const filedRow = (name: string) => filedRows().filter({ hasText: name })
const names = () =>
  filedRows()
    .elements()
    .map((one) => one.querySelector('[data-row-opens] [title]')?.textContent)
const settings = () => page.getByRole('dialog')
const shut = () => userEvent.keyboard('{Escape}')
const refinement = (one: Saved | undefined) =>
  configOf(one).scoringConfig['recognitions'][0].refinement

/** a question whose determination is one of three levels */
const levelled = (had: Parameters<typeof open>[0] = {}) => {
  const item = formulaItem({ defaultFromFieldId: null })
  ;(
    item.currentRevision.scoringConfig as { recognitions: Record<string, { refinement: unknown }> }
  ).recognitions[RECOGNITION_ID]!.refinement = { ...LEVEL }
  return setUp({
    items: [item],
    preview: previewFor('formula@1', { parameters: { level: { ...LEVEL, title: '获奖级别' } } }),
    ...had,
  })
}

describe('who gives a value', () => {
  it('is a tick that hands it on, and has everything back when it is ticked again', async () => {
    const saved: Saved[] = []
    await setUp({ items: [formulaItem({ defaultFromFieldId: null })], saved })
    await expect.element(await parameterRow('level')).toMatchTextContent(/由审核人认定/)
    await expect.element(judgedRow(/认定级别/)).toBeVisible()
    // one value for every claim instead: a box for it stands at the end of the row
    await determine('level')
    const box = page.getByRole('textbox', { name: '等级分的固定值' })
    await expect.element(box).toBeVisible()
    await expect.element(judgedRow(/认定级别/)).not.toBeInTheDocument()
    await box.fill('80')
    await determine('level')
    await expect.element(judgedRow(/认定级别/)).toBeVisible()
    await determine('level')
    await expect.element(box).toHaveValue('80')
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(configOf(saved[0]).scoringConfig).toMatchObject({
      recognitions: [],
      bindings: { level: { kind: 'constant', value: '80' } },
    })
  })

  it('has a determination asked on the form, and lets the two go apart again', async () => {
    const saved: Saved[] = []
    await setUp({ items: [formulaItem({ defaultFromFieldId: null })], saved })
    await expect.poll(names).toEqual(['获奖级别'])
    await tick('认定级别关联申报字段')
    await expect.poll(names).toEqual(['获奖级别', '认定级别'])
    await expect.element(filedRow('认定级别').getByRole('img')).toBeVisible()
    await expect.element(filedRow('认定级别')).toMatchTextContent(/必填/)
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    const { formConfig, scoringConfig } = configOf(saved[0])
    const field = formConfig.fields.find((one) => one['type'] === 'decimal')
    expect(field).toMatchObject({ label: '认定级别', required: true })
    expect(scoringConfig['recognitions'][0]).toMatchObject({
      id: RECOGNITION_ID,
      defaultFromFieldId: field!['id'],
    })
    // saved, it is a field of its own once the two are parted
    await tick('认定级别关联申报字段')
    await expect.poll(() => filedRow('认定级别').getByRole('img').elements()).toHaveLength(0)
    expect(names()).toEqual(['获奖级别', '认定级别'])
  })

  it('takes away the field a determination brought, and nothing somebody else wrote', async () => {
    await setUp({ items: [formulaItem({ defaultFromFieldId: null })] })
    await tick('认定级别关联申报字段')
    await expect.poll(names).toEqual(['获奖级别', '认定级别'])
    await tick('认定级别关联申报字段')
    await expect.poll(names).toEqual(['获奖级别'])
    await expect.element(saveKey()).toBeDisabled()
  })

  it('may be ticked for all of them at once, over the column', async () => {
    await setUp({
      items: [formulaItem({ bindings: { bonus: { kind: 'constant', value: '65.5' } } })],
      preview: previewFor('formula@1', TWO),
    })
    await expect.element(await parameterRow('bonus')).toBeVisible()
    await tick('全部由审核人认定')
    await expect.element(judgedRow(/加分/)).toBeVisible()
    await tick('全部关联申报字段')
    await expect.poll(names).toEqual(['获奖级别', '加分'])
  })

  it('is whoever files it, once nobody reviews what is filed', async () => {
    const saved: Saved[] = []
    await setUp({ items: [formulaItem({ defaultFromFieldId: null })], saved })
    await expect.element(judgedRow(/认定级别/)).toBeVisible()
    await turnTo('basics')
    await pick('direct')
    await turnTo('fields')
    // nothing is determined any more: what was is asked on the form
    await expect.element(judged()).not.toBeInTheDocument()
    await expect.element(await parameterRow('level')).toMatchTextContent(/由参评人填写/)
    await expect.poll(names).toEqual(['获奖级别', '认定级别'])
    await expect.element(filedRow('认定级别').getByRole('button', { name: /必填/ })).toBeDisabled()
    // and is as it was when somebody does review it
    await turnTo('basics')
    await pick('review')
    await turnTo('fields')
    await expect.element(judgedRow(/认定级别/)).toBeVisible()
  })

  it('is nobody, once everybody is given the same: every value waits to be fixed', async () => {
    await setUp({ items: [{ ...formulaItem(), status: 'draft' }] })
    await expect.element(judgedRow(/认定级别/)).toBeVisible()
    await turnTo('basics')
    await pick('automatic')
    await turnTo('fields')
    await expect.element(judged()).not.toBeInTheDocument()
    await expect.element(filedRows()).not.toBeInTheDocument()
    await saveKey().click()
    await expect
      .element(page.getByTestId('setup-owes-fields'))
      .toHaveTextContent('字段1 项固定值未填写')
    await page.getByRole('textbox', { name: '等级分的固定值' }).fill('80')
    await expect.element(page.getByTestId('setup-stopped')).not.toBeInTheDocument()
  })

  it('stays settled for a question in use, where nobody files under it or somebody does', async () => {
    await setUp({ panel: 'basics' })
    await expect.element(page.getByRole('radio', { name: /^自动计分/ })).toBeDisabled()
    await expect.element(page.getByRole('radio', { name: /^提交即生效/ })).toBeEnabled()
    // and what cannot be chosen is never left unexplained
    await expect.element(page.getByText('发布后不能与自动计分互相更改')).toBeVisible()
  })

  it('is not asked about before what the rule takes is known', async () => {
    let release!: () => void
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    await setUp({
      previewRead: () => Effect.promise(() => pending).pipe(Effect.as(previewFor('formula@1'))),
    })
    await expect.element(page.getByTestId('fields-parameters')).toBeVisible()
    expect(document.querySelector('[data-parameter]')).toBeNull()
    expect(page.getByTestId('setup-stopped').elements()).toHaveLength(0)
    release()
    await expect.element(await parameterRow('level')).toBeVisible()
  })
})

describe('what is asked of whoever files', () => {
  it('takes a field of a kind, which begins at its name and goes where nothing was written', async () => {
    await compose({ panel: 'fields' })
    await page.getByTestId('field-add').click()
    await userEvent.click(await seat('[data-testid="field-kinds"] [data-type="choice"]'))
    await expect.element(page.getByTestId('filed-name')).toHaveFocus()
    await expect.element(filedRows()).toBeVisible()
    await shut()
    await expect.element(filedRows()).not.toBeInTheDocument()

    await page.getByTestId('field-add').click()
    await userEvent.click(await seat('[data-testid="field-kinds"] [data-type="choice"]'))
    await userEvent.type(page.getByTestId('filed-name'), '赛事级别')
    await settings().getByRole('textbox', { name: '第 1 个选项' }).fill('校级赛事')
    // Enter goes on to the next one, and the one after that
    await userEvent.keyboard('{Enter}省级赛事{Enter}国家级赛事')
    await shut()
    // the one left over from the start is still to be written, which is said
    // once somebody tries to save without it
    const row = filedRow('赛事级别')
    await expect.element(row).toMatchTextContent(/校级赛事、省级赛事、国家级赛事/)
    await saveKey().click()
    await expect.element(row).toMatchTextContent(/有选项尚未命名/)
    await row
      .getByRole('button', { name: /赛事级别/ })
      .first()
      .click()
    await settings().getByRole('button', { name: '删除选项' }).click()
    await shut()
    await expect.element(row).toMatchTextContent(/校级赛事、省级赛事、国家级赛事/)
  })

  it('says what an open end of its days stands for, and writes nothing there', async () => {
    const saved: Saved[] = []
    await setUp({ items: [formulaItem({ defaultFromFieldId: null })], saved })
    await page.getByTestId('field-add').click()
    await userEvent.click(await seat('[data-testid="field-kinds"] [data-type="date"]'))
    await userEvent.type(page.getByTestId('filed-name'), '获奖日期')
    const ends = () =>
      ['最早日期', '最晚日期'].map(
        (name) => settings().getByRole('button', { name }).element().textContent,
      )
    await expect.poll(ends).toEqual(['不限', '不限'])
    // where only the days of the round count, those, spelled as a chosen one would be
    await userEvent.click(page.getByTestId('date-in-range'))
    await expect.poll(ends).toEqual(['2026年3月1日', '2026年8月31日'])
    await shut()
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    const field = configOf(saved[0]).formConfig.fields.find((one) => one['type'] === 'date')
    expect(field).toMatchObject({ inMaterialRange: true })
    expect(Object.keys(field!).filter((key) => /min|max/i.test(key))).toEqual([])
  })

  it('has every field one below another in the order somebody lays them in', async () => {
    const saved: Saved[] = []
    const item = officerWithAppeals()
    item.currentRevision.formConfig.fields.push(
      { id: 'unit', key: 'unit', label: '所在组织', type: 'text' },
      { id: 'term', key: 'term', label: '任期', type: 'text' },
    )
    await setUp({ items: [item], saved })
    await expect.poll(names).toEqual(['获奖级别', '所在组织', '任期'])
    const [first, last] = [filedRow('获奖级别').element(), filedRow('任期').element()]
    const grip = first.querySelector('[data-port] + span')!
    const from = grip.getBoundingClientRect()
    const press = (type: string, y: number) =>
      (type === 'pointerdown' ? grip : window).dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 1,
          button: 0,
          clientX: from.left + 4,
          clientY: y,
        }),
      )
    press('pointerdown', from.top + 8)
    const to = last.getBoundingClientRect()
    for (const part of [0.3, 0.6, 1]) press('pointermove', from.top + (to.bottom - from.top) * part)
    press('pointerup', to.bottom)
    await expect.poll(names).toEqual(['所在组织', '任期', '获奖级别'])
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(configOf(saved[0]).formConfig.fields.map((one) => one['id'])).toEqual([
      'unit',
      'term',
      'claimed-level',
    ])
  })

  it('is told apart in a list by the fields somebody chooses, in the order they are chosen', async () => {
    const saved: Saved[] = []
    const item = officerWithAppeals()
    item.currentRevision.formConfig.fields.push({
      id: 'unit',
      key: 'unit',
      label: '所在组织',
      type: 'text',
    })
    await setUp({ items: [item], saved })
    const line = page.getByTestId('fields-shown')
    await expect.element(line).toMatchTextContent(/获奖级别、所在组织/)
    await line.click()
    const choice = page.getByTestId('shown-fields')
    await choice.getByRole('checkbox', { name: /获奖级别/ }).click()
    // a list has to call a claim something
    await expect.element(choice.getByRole('checkbox', { name: /所在组织/ })).toBeDisabled()
    await choice.getByRole('checkbox', { name: /获奖级别/ }).click()
    await expect.element(line).toMatchTextContent(/所在组织、获奖级别/)
    await shut()
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(configOf(saved[0]).displayConfig['entrySummary']).toEqual({
      fieldIds: ['unit', 'claimed-level'],
    })
  })

  it('hands a limit on a file back as it arrived, and takes one of its own', async () => {
    const saved: Saved[] = []
    const item = officerWithAppeals()
    item.currentRevision.formConfig = {
      files: {},
      fields: [
        {
          id: 'proof',
          key: 'proof',
          label: '证明材料',
          type: 'attachment',
          maxCount: 2,
          maxFileBytes: 512 * 1024,
        },
      ],
    } as never
    await setUp({ items: [item], panel: 'basics', saved })
    await nameBox().fill('学生干部任职（改）')
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(configOf(saved[0]).formConfig.fields[0]!['maxFileBytes']).toBe(512 * 1024)

    await turnTo('fields')
    await filedRow('证明材料')
      .getByRole('button', { name: /证明材料/ })
      .first()
      .click()
    const most = settings().getByRole('textbox', { name: '最多上传文件数' })
    await most.fill('2.5')
    await shut()
    await saveKey().click()
    await expect.element(page.getByTestId('setup-owes-fields')).toBeVisible()
    expect(saved).toHaveLength(1)
    await filedRow('证明材料')
      .getByRole('button', { name: /证明材料/ })
      .first()
      .click()
    await most.fill('3')
    // a fraction of a megabyte is a size like any other, sent as whole bytes
    await settings().getByRole('textbox', { name: '单个文件上限（MB）' }).fill('0.3')
    await shut()
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(2)
    expect(configOf(saved[1]).formConfig.fields[0]).toMatchObject({
      maxCount: 3,
      maxFileBytes: Math.round(0.3 * 1024 * 1024),
    })
  })

  it('goes by a name of its own beside the determination that starts from it', async () => {
    const saved: Saved[] = []
    await setUp({ saved })
    await filedRow('获奖级别')
      .getByRole('button', { name: /获奖级别/ })
      .first()
      .click()
    await page.getByTestId('filed-name').fill('申报的获奖级别')
    await settings().getByRole('button', { name: '查看' }).click()
    // and is led to from there, which still has its own
    await expect.element(judgedRow(/认定级别/)).toBeVisible()
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    const { formConfig, scoringConfig } = configOf(saved[0])
    expect(formConfig.fields[0]).toMatchObject({ id: 'claimed-level', label: '申报的获奖级别' })
    expect(JSON.stringify(scoringConfig['recognitions'])).toContain('认定级别')
  })
})

describe('what is settled for each claim', () => {
  it('is one of what the rule takes, narrowed and called by other words', async () => {
    const saved: Saved[] = []
    await levelled({ saved })
    await judgedRow(/认定级别/).click()
    const option = (value: string) => seat(`[data-testid="judged-form"] [data-chip="${value}"]`)
    await (await option('province')).click()
    await settings().getByRole('button', { name: '修改选项名称' }).click()
    await settings().getByRole('textbox', { name: '校级' }).fill('校内')
    await shut()
    await expect.element(judgedRow(/认定级别/)).toMatchTextContent(/校内、市级/)
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(refinement(saved[0])).toMatchObject({
      enum: ['school', 'city'],
      'x-qualy-enumLabels': { school: '校内', city: '市级' },
    })
  })

  it('keeps an option claims are determined as already, and says why', async () => {
    await levelled({
      standing: [
        { recognitionId: RECOGNITION_ID, records: 2, openRounds: 1, determined: ['province'] },
      ],
    })
    await judgedRow(/认定级别/).click()
    const option = (value: string) => seat(`[data-testid="judged-form"] [data-chip="${value}"]`)
    await expect.element(await option('province')).toBeDisabled()
    await expect
      .element(await option('province'))
      .toHaveAttribute('title', '已有记录认定为该选项，不能取消')
    // a review still open holds nothing: it is stopped at its own decision
    await expect.element(await option('city')).toBeEnabled()
  })

  it('becomes one with a field that says other words, once it is said which is which', async () => {
    const saved: Saved[] = []
    const item = formulaItem({ defaultFromFieldId: null })
    item.currentRevision.formConfig = {
      files: {},
      fields: [
        {
          id: 'claimed-level',
          key: 'claimed-level',
          label: '证书级别',
          type: 'choice',
          options: [
            { id: 'a', value: 'a', label: '校级' },
            { id: 'b', value: 'b', label: '省（部）级' },
          ],
        },
      ],
    } as never
    ;(item.currentRevision.scoringConfig as any).recognitions[RECOGNITION_ID].refinement = null
    await setUp({
      items: [item],
      saved,
      preview: previewFor('formula@1', { parameters: { level: { ...LEVEL, title: '获奖级别' } } }),
    })
    await judgedRow(/认定级别/).click()
    await settings().getByRole('button', { name: '关联证书级别' }).click()
    const match = page.getByTestId('match-options')
    // those that say the same are matched from the start
    await expect
      .element(match.getByRole('combobox', { name: '校级对应的认定选项' }))
      .toMatchTextContent(/校级/)
    const key = page.getByRole('button', { name: '关联', exact: true })
    await expect.element(key).toBeDisabled()
    await match.getByRole('combobox', { name: '省（部）级对应的认定选项' }).click()
    await page.getByRole('option', { name: '省级' }).click()
    await key.click()
    await expect.element(filedRow('证书级别').getByRole('img')).toBeVisible()
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    const [field] = configOf(saved[0]).formConfig.fields
    // each keeps the identity it had, under the value the rule reads
    expect(field!['options'].map((one: any) => [one.id, one.value])).toEqual([
      ['a', 'school'],
      [expect.any(String), 'city'],
      ['b', 'province'],
    ])
  })
})

describe('what is wrong, where it is wrong', () => {
  it('is said under a fixed value outside of what the rule takes', async () => {
    await setUp({ items: [formulaItem({ defaultFromFieldId: null })] })
    await expect.element(judgedRow(/认定级别/)).toBeVisible()
    await determine('level')
    const box = page.getByRole('textbox', { name: '等级分的固定值' })
    await box.fill('120')
    await expect.element(box).toHaveAttribute('aria-invalid', 'true')
    await expect.element(await parameterRow('level')).toMatchTextContent(/100/)
    await box.fill('85.5')
    await expect.element(box).not.toHaveAttribute('aria-invalid')
    await expect.element(saveKey()).toBeEnabled()
  })

  it('is what the server finds as well, on the row it is about', async () => {
    const asked: unknown[] = []
    await setUp({
      items: [formulaItem({ defaultFromFieldId: null })],
      check: (payload) => {
        asked.push(payload)
        return [
          {
            path: `scoringConfig.recognitions.${RECOGNITION_ID}`,
            reason: 'recognition-unattainable',
          },
        ]
      },
    })
    await vi.waitFor(() => expect(asked.length).toBeGreaterThan(0))
    await expect.element(judgedRow(/认定级别/)).toMatchTextContent(/没有可以认定的人/)
  })

  it('is a determination that claims do not fit any more, and not the rule', async () => {
    await levelled({
      check: () => [
        {
          path: `scoringConfig.recognitions.${RECOGNITION_ID}`,
          reason: 'strands-determined-value',
          count: 2,
          values: ['province'],
        },
      ],
    })
    await expect.element(judgedRow(/认定级别/)).toMatchTextContent(/2/)
    await turnTo('scoring')
    expect(document.querySelector('[data-slot="setup-owes"]')).toBeNull()
  })

  it('is said over the list where a refusal names no one row of it', async () => {
    await levelled({
      panel: 'basics',
      refuse: [
        apiError('ASSESSMENT_ITEM_CONFIG_INVALID', {
          issues: [
            {
              path: 'scoringConfig.recognitions:01a0bc36-05f8-7798-ad13-2aa82ed1499f',
              reason: 'strands-existing-recognition',
            },
          ],
        }),
      ],
    })
    await nameBox().fill('竞赛获奖（改）')
    await saveKey().click()
    await page.getByTestId('setup-owes-fields').click()
    await expect.element(page.getByTestId('fields-parameters').getByRole('alert')).toBeVisible()
    await expect.element(page.getByTestId('setup-refused')).not.toBeInTheDocument()
  })
})

describe('a rule that takes many things', () => {
  const many = Object.fromEntries(
    Array.from({ length: 50 }, (_, at) => [
      `p${String(at).padStart(2, '0')}`,
      { ...GRADE, title: `参数 ${String(at + 1)}` },
    ]),
  )
  const fifty = () => {
    const item = formulaItem({ defaultFromFieldId: null })
    const scoring = item.currentRevision.scoringConfig as any
    scoring.bindings = Object.fromEntries(
      Object.keys(many).map((key, at) => [
        key,
        at === 0
          ? { kind: 'recognition', recognitionId: RECOGNITION_ID }
          : { kind: 'constant', value: '65' },
      ]),
    )
    return item
  }

  it('is all there in one list, and narrowed by who gives each of them', async () => {
    await setUp({
      items: [fifty()],
      preview: previewFor('formula@1', { parameters: many }),
      inShell: true,
    })
    const rows = page.getByTestId('parameter-row')
    await vi.waitFor(() => expect(rows.elements()).toHaveLength(50))
    // the page itself does not grow under them
    expect(document.documentElement.scrollHeight).toBeLessThanOrEqual(900)
    const narrow = async (to: string) =>
      userEvent.click(await seat(`[data-testid="fields-parameters"] input[value="${to}"]`))
    await narrow('given')
    await vi.waitFor(() => expect(rows.elements()).toHaveLength(1))
    await narrow('all')
    await vi.waitFor(() => expect(rows.elements()).toHaveLength(50))
  })

  it('is one list at a time where there is no room for three', async () => {
    await page.viewport(1100, 800)
    await setUp({
      preview: previewFor('formula@1', TWO),
      items: [formulaItem({ bindings: { bonus: { kind: 'constant', value: '65' } } })],
    })
    await expect.element(page.getByTestId('fields-parameters')).toBeVisible()
    await expect.element(judged()).not.toBeVisible()
    await userEvent.click(await seat('input[value="filed"]'))
    await expect.element(filedRows()).toBeVisible()
    await expect.element(page.getByTestId('fields-parameters')).not.toBeVisible()
  })
})

describe('a question that is only told by one amount', () => {
  it('has the one list of what is asked, and is opened with nothing changed', async () => {
    await open({ items: [officerItem()], question: ITEM_ID, panel: 'fields' })
    await expect.element(filedRows()).toBeVisible()
    await expect.element(page.getByTestId('fields-parameters')).not.toBeInTheDocument()
    await expect.element(saveKey()).toBeDisabled()
  })

  it("has a rule's own arithmetic back exactly as it arrived when nothing about it moved", async () => {
    const saved: Saved[] = []
    await setUp({ panel: 'basics', saved })
    await nameBox().fill('竞赛获奖（改）')
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(configOf(saved[0]).scoringConfig).toEqual(formulaItem().currentRevision.scoringConfig)
  })
})
