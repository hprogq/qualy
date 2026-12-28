import { describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { Effect } from 'effect'
import { MAX_ENTRIES_PER_ITEM } from '../src/api/limits.ts'
import { apiError } from './support/screen.tsx'
import {
  BOTH_CALCULATORS,
  GRADE,
  ITEM_ID,
  LEVEL,
  RECOGNITION_ID,
  chooseSource,
  composeQuestion,
  editor,
  formulaItem,
  linkedRows,
  nameBox,
  officerItem,
  officerWithAppeals,
  open,
  parameterRow,
  partKey,
  pendingCodes,
  previewFor,
  seat,
} from './support/question-page.tsx'

/** the parts of the open question, as the list beside it has them */
const partsShown = () =>
  page
    .getByTestId('question-part')
    .elements()
    .map((one) => one.getAttribute('data-part'))

/** the choice of the form field a determined value starts from */
const startsFrom = (name: string) =>
  page.getByRole('combobox', { name: `「${name}」对应的申报字段` })

describe('choosing how a question is handled', () => {
  it('opens a new question on review, with participants filing, and both routes on the form', async () => {
    await composeQuestion()
    await expect.element(editor()).toHaveAttribute('data-mode', 'review')
    await expect.element(page.getByRole('radio', { name: '审核后生效' })).toBeChecked()
    await expect.element(page.getByRole('checkbox', { name: '参评人申报' })).toBeChecked()
    await expect.element(page.getByRole('checkbox', { name: '工作人员统一认定' })).not.toBeChecked()
    expect(partsShown()).toEqual(['basics', 'scoring', 'basis', 'form', 'review', 'escalation'])
  })

  it('leaves nothing but the amount to set under automatic scoring', async () => {
    await composeQuestion()
    await page.getByRole('radio', { name: '自动计分' }).click()
    await expect.element(editor()).toHaveAttribute('data-mode', 'automatic')
    expect(page.getByRole('checkbox').elements()).toHaveLength(0)
    await vi.waitFor(() => expect(partsShown()).toEqual(['basics', 'scoring', 'basis']))
  })

  it('refuses to open both doors shut, and says so in the pending list', async () => {
    await composeQuestion()
    await page.getByRole('checkbox', { name: '参评人申报' }).click()
    expect(await pendingCodes()).toContain('channels-required')
  })

  // A recorded fact is contested on the escalation route alone, so opening
  // the staff door on a question with no escalation step leaves it pending.
  it('asks for an escalation step before staff records are opened', async () => {
    await open({ items: [officerItem()], question: ITEM_ID })
    await expect.element(page.getByRole('checkbox', { name: '工作人员统一认定' })).toBeVisible()
    await page.getByRole('checkbox', { name: '工作人员统一认定' }).click()
    expect(await pendingCodes()).toContain('escalation-required')
  })

  // A question participants file with no escalation step can conclude with
  // nowhere to appeal, which the editor says where the route is set rather
  // than leaving it to be found at the appeal (ruling of 2026-09-25 #17).
  it('says a filed question with no escalation route takes no appeal', async () => {
    await open({ items: [officerItem()], question: ITEM_ID })
    await expect.element(page.getByTestId('no-appeal-route')).toBeVisible()
  })

  it('says nothing of appeals where an escalation route is set', async () => {
    await open({ items: [officerWithAppeals()], question: ITEM_ID })
    await expect.element(page.getByTestId('escalation-chain')).toBeVisible()
    expect(page.getByTestId('no-appeal-route').elements()).toHaveLength(0)
  })
})

describe('feeding the arithmetic', () => {
  it('has a determined value start from a field of the form, and a fixed one typed in its row', async () => {
    await open({
      items: [formulaItem({ defaultFromFieldId: null })],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS,
    })
    await expect.element(await parameterRow('level')).toHaveAttribute('data-source', 'recognition')
    await expect.element(await parameterRow('level')).toHaveAttribute('data-linked', 'false')
    await expect.element(startsFrom('等级分')).toHaveTextContent('不预填')

    // a fixed value instead: a box for it stands where the field was chosen
    await chooseSource('level', '固定值')
    await expect.element(await parameterRow('level')).toHaveAttribute('data-source', 'constant')
    await expect.element((await parameterRow('level')).getByTestId('parameter-value')).toBeVisible()
    expect(startsFrom('等级分').elements()).toHaveLength(0)
  })

  it('starts a determination from a new field of the form, and lets it go again', async () => {
    const saved: { config?: unknown }[] = []
    await open({
      items: [formulaItem({ defaultFromFieldId: null })],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS,
      saved,
    })
    await expect.element(startsFrom('等级分')).toBeVisible()
    await startsFrom('等级分').click()
    await page.getByRole('option', { name: '新增申报字段' }).click()

    // the form now asks for it, says what it feeds, and requires it
    const linked = await seat('[data-testid="form-field-row"][data-linked="true"]')
    await expect.element(linked).toHaveAttribute('data-required', 'true')
    await expect.element(linked).toMatchTextContent('等级分')
    await expect.element(await parameterRow('level')).toHaveAttribute('data-linked', 'true')

    // saved, the field wears the determination's own bounds and the determination names it
    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    const config = saved[0]?.config as {
      formConfig: { fields: { id: string; type: string; label: string; required?: boolean }[] }
      scoringConfig: { recognitions: { id?: string; defaultFromFieldId: string | null }[] }
    }
    const field = config.formConfig.fields.find((one) => one.type === 'decimal')
    expect(field).toMatchObject({ label: '认定级别', required: true })
    expect(config.scoringConfig.recognitions[0]).toMatchObject({
      id: RECOGNITION_ID,
      defaultFromFieldId: field?.id,
    })

    // let go of, it stays on the form as a field of its own
    await startsFrom('等级分').click()
    await page.getByRole('option', { name: '不预填' }).click()
    await vi.waitFor(() => expect(linkedRows()).toHaveLength(0))
    expect(page.getByTestId('form-field-row').elements()).toHaveLength(2)
  })

  // A linked field used to refuse to be deleted until it had been unlinked
  // somewhere else first. What it feeds is said, and the press does both.
  it('deletes a field that feeds a value, saying which one no longer starts from it', async () => {
    await open({ items: [formulaItem()], question: ITEM_ID, surfaces: BOTH_CALCULATORS })
    await (await seat('[data-testid="form-field-row"][data-linked="true"]')).click()
    await page.getByTestId('field-sheet').getByRole('button', { name: '删除字段' }).click()
    const asked = page.getByRole('alertdialog')
    await expect.element(asked).toMatchTextContent('等级分')
    await asked.getByRole('button', { name: '删除', exact: true }).click()
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="form-field-row"]')).toBeNull(),
    )
    await expect.element(await parameterRow('level')).toHaveAttribute('data-linked', 'false')
    await expect.element(startsFrom('等级分')).toHaveTextContent('不预填')
  })

  it('asks before switching to take effect on submission while a determination has no field', async () => {
    await open({
      items: [formulaItem({ defaultFromFieldId: null })],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS,
    })
    await expect.element(page.getByRole('radio', { name: '提交即生效' })).toBeVisible()
    // the contract has to be in hand for the editor to know what is unlinked
    await expect.element(await parameterRow('level')).toHaveAttribute('data-source', 'recognition')
    await page.getByRole('radio', { name: '提交即生效' }).click()
    const dialog = page.getByRole('alertdialog')
    await expect.element(dialog).toBeVisible()
    await dialog.getByRole('button', { name: '新增并切换' }).click()
    await expect.element(editor()).toHaveAttribute('data-mode', 'direct')
    // nobody determines anything any more: the value is taken from the field as filed
    await vi.waitFor(() => expect(linkedRows()).toHaveLength(1))
    await expect
      .element(page.getByRole('combobox', { name: '「等级分」的取值' }))
      .toHaveTextContent('申报内容')
    expect(partsShown()).toEqual(['basics', 'scoring', 'basis', 'form'])
  })

  it('keeps the kind of a published question, and says so where the choices are off', async () => {
    await open({ items: [formulaItem()], question: ITEM_ID, surfaces: BOTH_CALCULATORS })
    await expect.element(page.getByRole('radio', { name: '自动计分' })).toBeDisabled()
    await expect.element(page.getByRole('radio', { name: '提交即生效' })).toBeEnabled()
    // and a greyed choice is never left unexplained
    await expect.element(page.getByTestId('mode-locked')).toBeVisible()
  })

  it('takes a question to automatic scoring only once every value is fixed', async () => {
    await open({
      items: [{ ...formulaItem(), status: 'draft' }],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS,
    })
    await expect.element(await parameterRow('level')).toBeVisible()
    await page.getByRole('radio', { name: '自动计分' }).click()
    const asked = page.getByRole('alertdialog')
    await expect.element(asked).toMatchTextContent('等级分')
    await asked.getByRole('button', { name: '前往计分' }).click()
    await expect.element(editor()).toHaveAttribute('data-mode', 'review')
    await chooseSource('level', '固定值')
    await (await parameterRow('level')).getByRole('textbox').fill('80')
    await page.getByRole('radio', { name: '自动计分' }).click()
    await expect.element(editor()).toHaveAttribute('data-mode', 'automatic')
  })
})

describe('the submission form', () => {
  it('adds a choice field through the dialog, and holds the door on a blank option', async () => {
    await composeQuestion()
    await page.getByRole('button', { name: '添加字段' }).click()
    await expect.element(page.getByTestId('add-field-types')).toBeVisible()
    await (await seat('[data-field-type="choice"]')).click()
    await expect.element(page.getByTestId('add-field-settings')).toBeVisible()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox', { name: '名称' }).fill('赛事级别')
    await dialog.getByRole('button', { name: '添加选项' }).click()
    // a blank option holds the add key shut
    await expect.element(dialog.getByRole('button', { name: '添加', exact: true })).toBeDisabled()
    await dialog.getByRole('textbox', { name: '选项名称' }).fill('校级赛事')
    await expect.element(dialog.getByRole('button', { name: '添加', exact: true })).toBeEnabled()
    await dialog.getByRole('button', { name: '添加', exact: true }).click()
    const row = page.getByTestId('form-field-row')
    await expect.element(row).toBeVisible()
    await expect.element(row).toHaveAttribute('data-required', 'false')
  })

  it('hands a sub-megabyte file ceiling back exactly as it arrived', async () => {
    const saved: { config?: unknown }[] = []
    const item = officerItem()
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
    await open({ items: [item], question: ITEM_ID, saved })
    await expect.element(nameBox()).toBeVisible()
    await nameBox().fill('学生干部任职（改）')
    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    const fields = (saved[0]!.config as { formConfig: { fields: { maxFileBytes?: number }[] } })
      .formConfig.fields
    expect(fields[0]?.maxFileBytes).toBe(512 * 1024)
  })

  it('says a file limit the api will not take is wrong on the field, not at the save', async () => {
    const saved: { config?: unknown }[] = []
    const item = officerItem()
    item.currentRevision.formConfig = {
      files: {},
      fields: [{ id: 'proof', key: 'proof', label: '证明材料', type: 'attachment', maxCount: 2 }],
    } as never
    await open({ items: [item], question: ITEM_ID, saved })
    await page.getByTestId('form-field-row').click()
    const sheet = page.getByTestId('field-sheet')
    await sheet.getByRole('textbox', { name: '最多上传文件数' }).fill('2.5')
    await sheet.getByRole('button', { name: '完成' }).click()

    await expect
      .element(page.getByTestId('form-field-row'))
      .toHaveAttribute('data-problem', 'field-invalid')
    expect(await pendingCodes()).toContain('field-invalid')
    await userEvent.keyboard('{Escape}')
    expect(saved).toHaveLength(0)

    // a fraction of a megabyte is a size like any other, sent as whole bytes
    await page.getByTestId('form-field-row').click()
    await sheet.getByRole('textbox', { name: '最多上传文件数' }).fill('3')
    await sheet.getByRole('textbox', { name: '单个文件上限（MB）' }).fill('0.3')
    await sheet.getByRole('button', { name: '完成' }).click()
    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    const fields = (saved[0]!.config as { formConfig: { fields: { maxFileBytes?: number }[] } })
      .formConfig.fields
    expect(fields[0]?.maxFileBytes).toBe(Math.round(0.3 * 1024 * 1024))
  })

  it("returns a formula question's arithmetic exactly as it arrived when nothing about it moved", async () => {
    const saved: { config?: unknown }[] = []
    await open({ items: [formulaItem()], question: ITEM_ID, surfaces: BOTH_CALCULATORS, saved })
    await expect.element(nameBox()).toBeVisible()
    await nameBox().fill('竞赛获奖（改）')
    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    expect((saved[0]!.config as { scoringConfig: unknown }).scoringConfig).toEqual(
      formulaItem().currentRevision.scoringConfig,
    )
  })
})

describe('records and review', () => {
  it('does not count a pending calculator contract as a configuration problem', async () => {
    let release!: () => void
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    await open({
      items: [formulaItem()],
      question: ITEM_ID,
      previewRead: () => Effect.promise(() => pending).pipe(Effect.as(previewFor('formula@1'))),
    })
    await expect.element(page.getByTestId('item-editor')).toBeVisible()
    expect(page.getByTestId('pending-trigger').elements()).toHaveLength(0)
    release()
    await expect.element(page.getByTestId('scoring-parameters')).toBeVisible()
    expect(page.getByTestId('pending-trigger').elements()).toHaveLength(0)
  })

  it('counts the entries the folding rule keeps, not every entry that may be filed', async () => {
    await composeQuestion()
    await page.getByRole('textbox', { name: '每条', exact: true }).fill('2')
    const most = page.getByRole('textbox', { name: '最多申报条数' })
    // one record per person adds up to nothing but itself: nothing is asked
    await expect.element(most).toHaveValue('1')
    expect(page.getByTestId('rules-folding').elements()).toHaveLength(0)
    await most.fill('5')
    const ceiling = page.getByTestId('item-ceiling')
    await expect.element(ceiling).toHaveAttribute('data-ceiling', '10')
    await page.getByRole('radio', { name: '仅计最高一条' }).click()
    await expect.element(ceiling).toHaveAttribute('data-ceiling', '2')
    await page.getByRole('radio', { name: '计最高 N 条之和' }).click()
    await expect.element(ceiling).toHaveAttribute('data-ceiling', '4')
    // the number a choice asks for sits beside that choice, and only while it is the one chosen
    await expect.element(page.getByRole('textbox', { name: '条数', exact: true })).toBeVisible()
    await page.getByRole('radio', { name: '全部累加' }).click()
    expect(page.getByRole('textbox', { name: '条数', exact: true }).elements()).toHaveLength(0)
    // no limit is a choice with no number: the box goes rather than greying out
    await page.getByRole('radio', { name: '不限条数' }).click()
    expect(most.elements()).toHaveLength(0)
    await expect.element(ceiling).toHaveAttribute('data-ceiling', 'unlimited')
    await page.getByRole('radio', { name: '限定条数' }).click()
    await expect.element(most).toHaveValue('1')
  })

  it('holds a limit of its own to the platform ceiling, where the number is typed', async () => {
    await composeQuestion()
    const limit = page.getByRole('textbox', { name: '最多申报条数' })
    await limit.fill(String(MAX_ENTRIES_PER_ITEM + 1))
    await expect.element(limit).toHaveAttribute('aria-invalid', 'true')
    await limit.fill(String(MAX_ENTRIES_PER_ITEM))
    await expect.element(limit).not.toHaveAttribute('aria-invalid')
  })

  it('composes a step in its panel, and lets it into the chain only once it is whole', async () => {
    await composeQuestion()
    const steps = () => page.getByTestId('chain-step').elements()
    expect(steps()).toHaveLength(0)
    const sheet = () => page.getByTestId('stage-sheet')
    const add = () => page.getByTestId('chain-normal').getByTestId('chain-add').click()

    // unnamed, with nobody to review: the press says what is missing under
    // each control, and the chain is left exactly as it was
    await add()
    await sheet().getByTestId('stage-apply').click()
    await vi.waitFor(() =>
      expect(
        page
          .getByTestId('stage-problem')
          .elements()
          .map((node) => node.getAttribute('data-about')),
      ).toEqual(['label', 'roles']),
    )
    expect(steps()).toHaveLength(0)

    await sheet().getByRole('textbox', { name: '步骤名称' }).fill('班委初审')
    await sheet().getByRole('checkbox', { name: '审核员' }).click()
    await sheet().getByTestId('stage-apply').click()
    await expect
      .element(page.getByTestId('chain-step').first())
      .toHaveAttribute('data-step-complete', 'true')

    // walking away from a half-composed step leaves nothing behind
    await add()
    await sheet().getByRole('textbox', { name: '步骤名称' }).fill('无人认领')
    await sheet().getByRole('button', { name: '取消' }).click()
    await vi.waitFor(() => expect(steps()).toHaveLength(1))
  })

  it('walks the save to the first unfinished thing instead of sending', async () => {
    const saved: { config?: unknown; itemType?: unknown }[] = []
    await open({ saved })
    await page.getByRole('button', { name: '新建' }).click()
    await page.getByRole('menuitem', { name: '新建项目' }).click()
    await expect.element(editor()).toBeVisible()
    // nothing is told off before a save is tried
    expect(page.getByTestId('basics-problem').elements()).toHaveLength(0)
    await page.getByTestId('item-save').click()
    // the name is the first thing missing: it is marked, and the cursor is in it
    await expect.element(page.getByTestId('basics-problem')).toBeVisible()
    await vi.waitFor(() => expect(document.activeElement).toBe(nameBox().element()))
    expect(saved).toHaveLength(0)
  })

  // Nobody holding a role a step asks for is about the round's people, and
  // people are appointed whenever: the step says so in amber and the save
  // goes through (§32.83 ⑥).
  it('says a step nobody covers yet, and holds no save for it', async () => {
    const saved: { config?: unknown }[] = []
    await open({
      items: [officerItem()],
      question: ITEM_ID,
      saved,
      coverage: [{ id: 'c1', name: '1班', reviewers: 0 }],
    })
    const step = page.getByTestId('chain-step').first()
    await expect.element(step).toHaveAttribute('data-problem', 'stage-uncovered')
    await expect.element(step).toHaveAttribute('data-tone', 'pending')
    expect(await pendingCodes()).toContain('stage-uncovered')
    await userEvent.keyboard('{Escape}')
    await nameBox().fill('学生干部任职（改）')
    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
  })
})

describe('saying what is wrong where it is wrong', () => {
  const SCORE = {
    ...GRADE,
    title: '等级分',
    description: '按获奖等级折算的基础分',
  }

  it('says what a parameter is under its name, and refuses a fixed value outside its range in place', async () => {
    await open({
      items: [formulaItem({ defaultFromFieldId: null })],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS,
      preview: previewFor('formula@1', { parameters: { level: SCORE } }),
    })
    const row = await parameterRow('level')
    await expect
      .element(row.getByTestId('row-description'))
      .toHaveTextContent('按获奖等级折算的基础分')

    await chooseSource('level', '固定值')
    const value = (await parameterRow('level')).getByRole('textbox')
    await value.fill('120')
    await expect
      .element(await parameterRow('level'))
      .toHaveAttribute('data-problem', 'constant-out-of-range')
    await expect.element(value).toHaveAttribute('aria-invalid', 'true')
    await expect.element(page.getByTestId('parameter-problem')).toBeVisible()
    // something set wrongly holds the save shut, and the list and the bar turn
    await expect.element(page.getByTestId('item-save')).toBeDisabled()
    await expect.element(await partKey('scoring')).toHaveAttribute('data-tone', 'error')
    await expect.element(page.getByTestId('pending-trigger')).toHaveAttribute('data-tone', 'error')

    await value.fill('85.5')
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="parameter-problem"]')).toBeNull(),
    )
    await expect.element(page.getByTestId('item-save')).toBeEnabled()
  })

  it('asks the server as the composition settles, and pins what it finds on the row it is about', async () => {
    const asked: unknown[] = []
    await open({
      items: [formulaItem({ defaultFromFieldId: null })],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS,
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
    const row = await parameterRow('level')
    await vi.waitFor(() => expect(asked.length).toBeGreaterThan(0))
    await expect.element(row).toHaveAttribute('data-problem', 'recognition-unattainable')
    await expect.element(row.getByTestId('parameter-problem')).toBeVisible()
    await expect.element(page.getByTestId('item-save')).toBeDisabled()
    // the list of what is left names it too, with the way there
    expect(await pendingCodes()).toContain('recognition-unattainable')
  })
})

describe('the form beside the arithmetic', () => {
  it('lets a linked field go by a name of its own, and says which field a determination starts from', async () => {
    const saved: { config?: unknown }[] = []
    await open({
      items: [formulaItem()],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS,
      saved,
    })
    const linked = await seat('[data-testid="form-field-row"][data-linked="true"]')
    await linked.click()
    const sheet = page.getByTestId('field-sheet')
    await sheet.getByRole('textbox', { name: '名称' }).fill('申报的获奖级别')
    await sheet.getByRole('button', { name: '完成' }).click()

    // the determination keeps its own name and names the field it starts from
    const row = await parameterRow('level')
    await expect.element(row.getByTestId('recognition-name')).toMatchTextContent('认定级别')
    await expect.element(startsFrom('等级分')).toHaveTextContent('申报的获奖级别')

    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    const config = saved[0]?.config as {
      formConfig: { fields: { id: string; label: string }[] }
      scoringConfig: { recognitions: { label: string }[] | Record<string, { label: string }> }
    }
    expect(config.formConfig.fields.find((one) => one.id === 'claimed-level')?.label).toBe(
      '申报的获奖级别',
    )
    expect(JSON.stringify(config.scoringConfig.recognitions)).toContain('认定级别')
  })

  it('says what a record shows in lists in one line under the form, and lets it be chosen there', async () => {
    await open({ items: [officerItem()], question: ITEM_ID })
    const line = page.getByRole('group', { name: '列表展示' })
    await expect.element(line).toHaveAttribute('data-custom', 'false')
    await line.getByRole('button', { name: '自定义' }).click()
    await expect.element(line).toHaveAttribute('data-custom', 'true')
    await expect.element(line.getByRole('button', { name: '移除「获奖级别」' })).toBeVisible()
    await line.getByRole('button', { name: '恢复自动' }).click()
    await expect.element(line).toHaveAttribute('data-custom', 'false')
    await expect.element(editor()).toHaveAttribute('data-dirty', 'false')
  })

  it('shows an empty choice list as one, not as a lone add link', async () => {
    await composeQuestion()
    await page.getByRole('button', { name: '添加字段' }).click()
    await (await seat('[data-field-type="choice"]')).click()
    await expect.element(page.getByTestId('options-empty')).toBeVisible()
    await page.getByTestId('options-empty').getByRole('button', { name: '添加选项' }).click()
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="options-empty"]')).toBeNull(),
    )
  })
})

describe('what already stands under a question', () => {
  /** a question whose determination is one of three levels, with claims already determined under it */
  const levelled = () => {
    const item = formulaItem({ defaultFromFieldId: null })
    ;(
      item.currentRevision.scoringConfig as {
        recognitions: Record<string, { refinement: unknown }>
      }
    ).recognitions[RECOGNITION_ID]!.refinement = { ...LEVEL }
    return item
  }
  const levelPreview = () =>
    previewFor('formula@1', { parameters: { level: { ...LEVEL, title: '获奖级别' } } })

  it('holds shut the options that claims were determined as, and says why on hover', async () => {
    await open({
      items: [levelled()],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS,
      preview: levelPreview(),
      standing: [
        { recognitionId: RECOGNITION_ID, records: 2, openRounds: 1, determined: ['province'] },
      ],
    })
    await (await parameterRow('level')).getByTestId('recognition-open').click()
    const option = (value: string) =>
      seat(`[data-testid="recognition-option"][data-value="${value}"]`)
    // what somebody was determined as cannot be let go of: its seat holds
    // the lock that says why, rather than a box that refuses every press
    expect((await option('province')).getByRole('checkbox').elements()).toHaveLength(0)
    await expect
      .element(
        (await option('province')).getByRole('img', { name: '已有记录认定为该选项，不能取消' }),
      )
      .toBeVisible()
    // a round still open holds nothing: it is stopped at its own decision
    await expect.element((await option('city')).getByRole('checkbox')).toBeEnabled()
    // nothing stands on this one, so it is the administrator's to narrow away
    await expect.element((await option('school')).getByRole('checkbox')).toBeEnabled()
    expect(
      page
        .getByTestId('option-held')
        .elements()
        .map((node) => node.getAttribute('data-held-by')),
    ).toEqual(['determined'])
    await page.getByTestId('option-held').first().hover()
    await expect.element(page.getByRole('tooltip')).toBeVisible()
  })

  it('pins a narrowing that claims do not fit on the determination, not on the scoring method', async () => {
    await open({
      items: [levelled()],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS,
      preview: levelPreview(),
      check: () => [
        {
          path: `scoringConfig.recognitions.${RECOGNITION_ID}`,
          reason: 'strands-determined-value',
          count: 2,
          values: ['province'],
        },
      ],
    })
    const row = await parameterRow('level')
    await expect.element(row).toHaveAttribute('data-problem', 'recognition-strands-value')
    await expect.element(row.getByTestId('parameter-problem')).toBeVisible()
    expect(document.querySelector('[data-testid="method-problem"]')).toBeNull()
    await expect.element(page.getByTestId('item-save')).toBeDisabled()
  })

  it('reads a refusal that only names claims as one about the determinations', async () => {
    await open({
      items: [levelled()],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS,
      preview: levelPreview(),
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
    await expect.element(await parameterRow('level')).toBeVisible()
    await nameBox().fill('竞赛获奖（改）')
    await page.getByTestId('item-save').click()
    await expect.element(page.getByTestId('save-failure')).toBeVisible()
    // the fault is said under the values it is about, in the scoring part
    await expect.element(await partKey('scoring')).toHaveAttribute('data-tone', 'error')
    const said = await seat('[data-testid="block-problem"]')
    await expect.element(said).toHaveAttribute('data-block', 'recognitions')
    await expect.element(said).toHaveAttribute('data-code', 'recognition-strands')
    expect(document.querySelector('[data-testid="method-problem"]')).toBeNull()
    expect(document.querySelector('[data-testid="save-refused"]')).toBeNull()
  })
})
