import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import {
  BOTH_CALCULATORS_CONFIRMING,
  FORMULA_VERSION_ID,
  GRADE,
  ITEM_ID,
  backButton,
  chooseSource,
  editor,
  formulaItem,
  nameBox,
  officerItem,
  open,
  parameterRow,
} from './support/question-page.tsx'

describe('choosing a published formula', () => {
  const FUNCTION_ID = '01920000-0000-7000-8000-0000000000e1'
  const OTHER_FUNCTION_ID = '01920000-0000-7000-8000-0000000000e2'
  const NEWER_VERSION_ID = '01920000-0000-7000-8000-0000000000f3'
  const OTHER_VERSION_ID = '01920000-0000-7000-8000-0000000000f4'
  const contractOf = (properties: Record<string, unknown>) => ({
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  })
  const option = (over: Record<string, unknown>) => ({
    versionId: FORMULA_VERSION_ID,
    functionId: FUNCTION_ID,
    functionName: '竞赛加分',
    functionDescription: '按获奖等级折算',
    versionNo: 3,
    releaseName: null,
    releaseNotes: null,
    publishedAt: '2026-01-01T00:00:00.000Z',
    parameters: ['level'],
    inputSchema: contractOf({ level: { ...GRADE, title: '等级分' } }),
    ...over,
  })
  const formulas = () => ({
    items: [
      option({}),
      option({
        versionId: NEWER_VERSION_ID,
        versionNo: 4,
        releaseName: '2026 春季规则',
        releaseNotes: '新增团队折算',
        parameters: ['level', 'team'],
        inputSchema: contractOf({
          level: { ...GRADE, title: '等级分' },
          team: { type: 'boolean', title: '是否团队' },
        }),
      }),
      option({
        versionId: OTHER_VERSION_ID,
        functionId: OTHER_FUNCTION_ID,
        functionName: '志愿服务时长折算',
        functionDescription: '按小时数分段折算',
        versionNo: 1,
        parameters: ['hours'],
        inputSchema: contractOf({ hours: { type: 'integer', minimum: 0, title: '服务时长' } }),
      }),
    ],
    nextCursor: null,
    current: { ...option({}), bindableForNew: true },
  })

  it.each([1280, 390])(
    'keeps an unconfigured formula on the page until its chooser is opened at %i px',
    async (width) => {
      await page.viewport(width, 844)
      try {
        const saved: { config?: unknown }[] = []
        await open({
          items: [officerItem()],
          question: ITEM_ID,
          surfaces: BOTH_CALCULATORS_CONFIRMING,
          formulas: { ...formulas(), current: null },
          saved,
        })
        const method = page.getByTestId('scoring-method')
        const fixed = method.getByRole('radio', { name: '固定分值' })
        const formula = method.getByRole('radio', { name: '已发布的公式' })
        await expect.element(fixed).toBeChecked()
        const input = method.getByRole('textbox', { name: '每条', exact: true })
        await input.fill('7.50')
        const compact = page.getByTestId('scoring-fixed-method').element().getBoundingClientRect()
        expect(compact.width).toBeLessThanOrEqual(200)
        expect(compact.height).toBeLessThan(90)
        // the figure stands beside the choice that asks for it, or under it
        // where there is no room beside
        const choice = fixed.element().closest('[role="radiogroup"]')!.getBoundingClientRect()
        if (width === 390) expect(compact.top).toBeGreaterThanOrEqual(choice.bottom)
        else expect(compact.left).toBeGreaterThanOrEqual(choice.right)
        expect(choice.right).toBeLessThanOrEqual(width)
        await formula.click()
        const dialog = page.getByTestId('scoring-method-dialog')
        await expect.element(formula).toBeChecked()
        await expect.element(page.getByTestId('scoring-unconfigured')).toBeVisible()
        expect(dialog.elements()).toHaveLength(0)
        expect(page.getByTestId('scoring-parameters').elements()).toHaveLength(0)
        await page.getByTestId('item-save').click()
        expect(saved).toHaveLength(0)
        await method.getByRole('button', { name: '选择公式', exact: true }).click()
        await expect
          .element(page.getByTestId('formula-version-picker'))
          .toHaveAttribute('data-step', 'formula')
        expect(dialog.getByRole('radiogroup').elements()).toHaveLength(0)
        expect(dialog.getByRole('radio', { name: '固定分值' }).elements()).toHaveLength(0)
        await page.getByTestId('formula-option').first().click()
        await expect
          .element(page.getByTestId('formula-version-picker'))
          .toHaveAttribute('data-step', 'version')
        await dialog.getByRole('button', { name: '关闭', exact: true }).click()
        await expect.element(dialog).not.toBeInTheDocument()
        await expect.element(formula).toBeChecked()
        await expect.element(page.getByTestId('scoring-unconfigured')).toBeVisible()
        await fixed.click()
        await expect.element(fixed).toBeChecked()
        await expect.element(input).toHaveValue('7.50')
        expect(saved).toHaveLength(0)
        await page.getByTestId('item-save').click()
        await expect.poll(() => saved.length).toBe(1)
        expect((saved[0]!.config as { scoringConfig: unknown }).scoringConfig).toMatchObject({
          calculator: { ref: 'fixed@1', config: { value: '7.50' } },
        })
      } finally {
        await page.viewport(1280, 800)
      }
    },
  )

  it('keeps the original formula, determinations and bindings when another publication is canceled', async () => {
    const item = formulaItem()
    const saved: { config?: unknown }[] = []
    await open({
      items: [item],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS_CONFIRMING,
      formulas: formulas(),
      saved,
    })
    await page.getByTestId('scoring-method').getByRole('button', { name: '更换公式' }).click()
    await page.getByTestId('formula-option').first().click()
    await page.getByTestId('formula-version-option').first().click()
    await page
      .getByTestId('scoring-method-dialog')
      .getByRole('button', { name: '关闭', exact: true })
      .click()
    await expect.element(page.getByTestId('scoring-method-dialog')).not.toBeInTheDocument()
    await expect
      .element(page.getByTestId('scoring-method').getByRole('radio', { name: '已发布的公式' }))
      .toBeChecked()
    // the question is what it was, so there is nothing to save
    await expect.element(editor()).toHaveAttribute('data-dirty', 'false')
    await expect.element(page.getByTestId('item-save')).toBeDisabled()
    // and a save for another reason sends the arithmetic as it arrived
    await nameBox().fill('竞赛获奖（改）')
    await page.getByTestId('item-save').click()
    await expect.poll(() => saved.length).toBe(1)
    const scoring = (
      saved[0]!.config as {
        scoringConfig: { calculator: unknown; recognitions: unknown; bindings: unknown }
      }
    ).scoringConfig
    expect(scoring.calculator).toEqual(item.currentRevision.scoringConfig.calculator)
    expect(scoring.recognitions).toEqual(item.currentRevision.scoringConfig.recognitions)
    expect(scoring.bindings).toEqual(item.currentRevision.scoringConfig.bindings)
  })

  it('applies a published formula only after opening the chooser and confirming a release', async () => {
    const saved: { config?: unknown }[] = []
    await open({
      items: [officerItem()],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS_CONFIRMING,
      formulas: { ...formulas(), current: null },
      saved,
    })
    const method = page.getByTestId('scoring-method')
    await method.getByRole('radio', { name: '已发布的公式' }).click()
    await expect.element(page.getByTestId('scoring-unconfigured')).toBeVisible()
    expect(page.getByTestId('scoring-method-dialog').elements()).toHaveLength(0)
    await method.getByRole('button', { name: '选择公式', exact: true }).click()
    await expect
      .element(page.getByTestId('formula-version-picker'))
      .toHaveAttribute('data-step', 'formula')
    await page.getByTestId('formula-option').first().click()
    await page.getByTestId('formula-version-option').last().click()
    expect(saved).toHaveLength(0)
    await page.getByTestId('formula-version-use').click()
    await expect.element(page.getByTestId('scoring-method-dialog')).not.toBeInTheDocument()
    await expect.element(method.getByRole('radio', { name: '已发布的公式' })).toBeChecked()
    expect(page.getByTestId('scoring-fixed-method').elements()).toHaveLength(0)
    await chooseSource('level', '固定值')
    await (await parameterRow('level')).getByRole('textbox').fill('80')
    expect(saved).toHaveLength(0)
    await page.getByTestId('item-save').click()
    await expect.poll(() => saved.length).toBe(1)
    expect((saved[0]!.config as { scoringConfig: unknown }).scoringConfig).toMatchObject({
      version: 2,
      calculator: { ref: 'formula@1', config: { versionId: FORMULA_VERSION_ID } },
      bindings: { level: { kind: 'constant', value: '80' } },
    })
  })

  it('keeps an unconfigured formula as an unsaved choice while another screen of the page is open', async () => {
    const saved: { config?: unknown }[] = []
    await open({
      items: [officerItem()],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS_CONFIRMING,
      formulas: { ...formulas(), current: null },
      saved,
    })
    await page.getByTestId('scoring-method').getByRole('radio', { name: '已发布的公式' }).click()
    await expect.element(page.getByTestId('scoring-unconfigured')).toBeVisible()
    await backButton().click()
    await expect.element(page.getByTestId('structure-unsaved')).toBeVisible()
    await page.getByRole('button', { name: '学生干部任职', exact: true }).click()
    await expect
      .element(page.getByTestId('scoring-method').getByRole('radio', { name: '已发布的公式' }))
      .toBeChecked()
    await expect.element(page.getByTestId('scoring-unconfigured')).toBeVisible()
    await page.getByTestId('item-save').click()
    expect(saved).toHaveLength(0)
  })

  it.each(['legacy', 'versioned'])(
    'returns to an unchanged %s fixed method without leaving a dirty draft',
    async (language) => {
      const item = officerItem()
      await open({
        items: [
          language === 'legacy'
            ? item
            : {
                ...item,
                currentRevision: {
                  ...item.currentRevision,
                  scoringConfig: {
                    ...item.currentRevision.scoringConfig,
                    version: 2,
                    recognitions: {},
                    bindings: {},
                  },
                },
              },
        ],
        question: ITEM_ID,
        surfaces: BOTH_CALCULATORS_CONFIRMING,
        formulas: { ...formulas(), current: null },
      })
      const method = page.getByTestId('scoring-method')
      await method.getByRole('radio', { name: '已发布的公式' }).click()
      await expect.element(page.getByTestId('scoring-unconfigured')).toBeVisible()
      await method.getByRole('radio', { name: '固定分值' }).click()
      await expect
        .element(method.getByRole('textbox', { name: '每条', exact: true }))
        .toHaveValue('2.00')
      await backButton().click()
      await expect.element(editor()).not.toBeInTheDocument()
      expect(page.getByRole('alertdialog').elements()).toHaveLength(0)
    },
  )

  it('restores the selected formula and its determinations when switching back before saving', async () => {
    const item = formulaItem()
    const saved: { config?: unknown }[] = []
    await open({
      items: [item],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS_CONFIRMING,
      formulas: formulas(),
      saved,
    })
    const method = page.getByTestId('scoring-method')
    const fixed = method.getByRole('radio', { name: '固定分值' })
    const formula = method.getByRole('radio', { name: '已发布的公式' })
    await expect.element(await parameterRow('level')).toHaveAttribute('data-source', 'recognition')
    await fixed.click()
    await method.getByRole('textbox', { name: '每条', exact: true }).fill('4.75')
    await formula.click()
    expect(page.getByTestId('scoring-method-dialog').elements()).toHaveLength(0)
    expect(page.getByTestId('scoring-unconfigured').elements()).toHaveLength(0)
    await expect.element(await parameterRow('level')).toHaveAttribute('data-source', 'recognition')
    await fixed.click()
    await expect
      .element(method.getByRole('textbox', { name: '每条', exact: true }))
      .toHaveValue('4.75')
    await formula.click()
    // the question is what it was, so there is nothing to save
    await expect.element(editor()).toHaveAttribute('data-dirty', 'false')
    await expect.element(page.getByTestId('item-save')).toBeDisabled()
    // and a save for another reason sends the arithmetic as it arrived
    await nameBox().fill('竞赛获奖（改）')
    await page.getByTestId('item-save').click()
    await expect.poll(() => saved.length).toBe(1)
    const scoring = (
      saved[0]!.config as {
        scoringConfig: { calculator: unknown; recognitions: unknown; bindings: unknown }
      }
    ).scoringConfig
    expect(scoring.calculator).toEqual(item.currentRevision.scoringConfig.calculator)
    expect(scoring.recognitions).toEqual(item.currentRevision.scoringConfig.recognitions)
    expect(scoring.bindings).toEqual(item.currentRevision.scoringConfig.bindings)
  })

  it('prevents restoring a removed determination while a fixed method save is pending', async () => {
    let release!: () => void
    const answerAfter = new Promise<void>((resolve) => {
      release = resolve
    })
    const saved: { config?: any }[] = []
    await open({
      items: [formulaItem()],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS_CONFIRMING,
      formulas: formulas(),
      saved,
      answerAfter,
    })
    const method = page.getByTestId('scoring-method')
    await method.getByRole('radio', { name: '固定分值' }).click()
    await page.getByTestId('item-save').click()
    await expect.poll(() => saved.length).toBe(1)
    try {
      await expect.element(method.getByRole('radio', { name: '已发布的公式' })).toBeDisabled()
      await expect.element(method.getByRole('radio', { name: '固定分值' })).toBeDisabled()
    } finally {
      release()
    }
    await expect.element(method.getByRole('radio', { name: '已发布的公式' })).toBeEnabled()
    await method.getByRole('radio', { name: '已发布的公式' }).click()
    await expect.element(page.getByTestId('scoring-unconfigured')).toBeVisible()
    expect(page.getByTestId('scoring-parameters').elements()).toHaveLength(0)
    await page.getByTestId('item-save').click()
    expect(saved).toHaveLength(1)
  })

  it('switches directly to a fixed amount in the draft and saves through the existing configuration path', async () => {
    const saved: { config?: unknown }[] = []
    await open({
      items: [formulaItem()],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS_CONFIRMING,
      formulas: formulas(),
      saved,
    })
    const method = page.getByTestId('scoring-method')
    await method.getByRole('radio', { name: '固定分值' }).click()
    await expect.element(method.getByRole('textbox', { name: '每条', exact: true })).toBeVisible()
    expect(page.getByTestId('scoring-method-dialog').elements()).toHaveLength(0)
    expect(saved).toHaveLength(0)
    await method.getByRole('textbox', { name: '每条', exact: true }).fill('4.75')
    await page.getByTestId('item-save').click()
    await expect.poll(() => saved.length).toBe(1)
    expect((saved[0]!.config as { scoringConfig: unknown }).scoringConfig).toMatchObject({
      version: 2,
      calculator: { ref: 'fixed@1', config: { value: '4.75' } },
      recognitions: [],
      bindings: {},
    })
  })

  it('asks which formula, then which of its publications, and changes nothing until the second is confirmed', async () => {
    const saved: { config?: unknown }[] = []
    await open({
      items: [formulaItem()],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS_CONFIRMING,
      formulas: formulas(),
      saved,
    })
    await page.getByTestId('scoring-method').getByRole('button', { name: '更换公式' }).click()
    const picker = page.getByTestId('formula-version-picker')
    await expect.element(picker).toHaveAttribute('data-step', 'formula')
    // one row per formula, however many times each was published
    await expect.element(page.getByTestId('formula-count')).toHaveAttribute('data-count', '2')
    const rows = () => page.getByTestId('formula-option').elements()
    expect(rows().map((row) => row.getAttribute('data-current'))).toEqual(['true', 'false'])
    // the frame offers no confirming button of its own beside the picker's
    expect(
      page.getByTestId('scoring-method-dialog').getByRole('button', { name: '使用' }).elements(),
    ).toHaveLength(0)

    await page.getByTestId('formula-option').first().click()
    await expect.element(picker).toHaveAttribute('data-step', 'version')
    const versions = () => page.getByTestId('formula-version-option').elements()
    // newest first, and the one in use is the one marked: confirming it would change nothing
    expect(versions().map((row) => row.getAttribute('data-version-id'))).toEqual([
      NEWER_VERSION_ID,
      FORMULA_VERSION_ID,
    ])
    expect(versions().map((row) => row.getAttribute('data-version-chosen'))).toEqual([
      'false',
      'true',
    ])
    await expect.element(page.getByTestId('formula-version-use')).toBeDisabled()

    await page.getByTestId('formula-version-option').first().click()
    await expect.element(page.getByTestId('formula-version-use')).toBeEnabled()
    await page.getByTestId('formula-version-use').click()
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="scoring-method-dialog"]')).toBeNull(),
    )

    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    expect(
      (saved[0]!.config as { scoringConfig: { calculator: { config: { versionId: string } } } })
        .scoringConfig.calculator.config.versionId,
    ).toBe(NEWER_VERSION_ID)
  })

  it('narrows the formulas by what is typed, and says so when nothing is left', async () => {
    await open({
      items: [formulaItem()],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS_CONFIRMING,
      formulas: formulas(),
    })
    await page.getByTestId('scoring-method').getByRole('button', { name: '更换公式' }).click()
    await expect.element(page.getByTestId('formula-version-picker')).toBeVisible()
    await page.getByRole('searchbox').fill('志愿')
    await vi.waitFor(() => expect(page.getByTestId('formula-option').elements()).toHaveLength(1))
    await page.getByRole('searchbox').fill('不存在的公式')
    await expect
      .element(page.getByTestId('formula-picker-empty'))
      .toHaveAttribute('data-searching', 'true')
  })
})
