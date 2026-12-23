import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  BOTH_CALCULATORS,
  composeQuestion,
  editor,
  formulaItem,
  GRADE,
  ITEM_ID,
  LEVEL,
  nameBox,
  officerItem,
  open,
  OTHER_ID,
  previewFor,
  RECOGNITION_ID,
  triedRecord,
  triedWith,
  type TrialCall,
} from './support/question-page.tsx'
import { apiError } from './support/screen.tsx'

// What stands beside a question while it is composed: the question tried
// out as a participant and a reviewer would meet it, and what it was before.

afterEach(() => page.viewport(1280, 800))

const pane = () => page.getByTestId('question-pane')
const score = () => page.getByTestId('trial-score')
const scoreIs = async (total: string) => {
  await expect.element(score()).toHaveAttribute('data-total', total)
  await expect.element(score()).toHaveAttribute('data-fresh', 'true')
}

/** a contest scored by its level, which a participant files and a reviewer settles */
const contest = (over: { maxEntries?: number | null; revisionNo?: number } = {}) => {
  const item = formulaItem()
  return {
    ...item,
    maxEntries: over.maxEntries === undefined ? 3 : over.maxEntries,
    currentRevision: {
      ...item.currentRevision,
      revisionNo: over.revisionNo ?? 1,
      formConfig: {
        files: {},
        fields: [
          { id: 'f-name', key: 'name', label: '竞赛名称', type: 'text', required: true },
          {
            id: 'f-level',
            key: 'level',
            label: '竞赛级别',
            type: 'choice',
            required: true,
            options: [
              { id: 'o-1', value: 'school', label: '校级', enabled: true },
              { id: 'o-2', value: 'city', label: '市级', enabled: true },
              { id: 'o-3', value: 'province', label: '省级', enabled: true },
            ],
          },
          { id: 'f-proof', key: 'proof', label: '证明材料', type: 'attachment', required: true },
        ],
      },
      scoringConfig: {
        ...item.currentRevision.scoringConfig,
        aggregator: { ref: 'sum@1', config: {} },
        recognitions: {
          [RECOGNITION_ID]: {
            label: '认定级别',
            refinement: null,
            defaultFromFieldId: 'f-level',
          },
        },
      },
    },
  }
}

/** its rule: the level a reviewer settles, else the one filed */
const WORTH: Record<string, string> = { school: '1.00', city: '2.00', province: '3.00' }
const amountsOf = (asked: TrialCall) =>
  asked.records.map((one) => {
    const [settled] = Object.values(one.recognition)
    const level = settled === undefined ? one.payload['level'] : settled
    return typeof level === 'string' ? (WORTH[level] ?? null) : null
  })

const withContest = (over: Parameters<typeof open>[0] = {}) =>
  open({
    items: [contest()],
    question: ITEM_ID,
    pane: '',
    surfaces: BOTH_CALCULATORS,
    preview: previewFor('formula@1', { parameters: { level: { ...LEVEL, title: '级别' } } }),
    trial: (asked) => Effect.succeed(triedWith(amountsOf(asked))),
    ...over,
  })

/** choose one option of a list in the panel, by the list's name */
const choose = async (label: string, option: string) => {
  await pane().getByRole('combobox', { name: label }).click()
  await page.getByRole('option', { name: option }).click()
}

describe('a question tried out beside its form', () => {
  it('carries what is filed into what a reviewer settles, and scores it', async () => {
    const tried: TrialCall[] = []
    await withContest({ tried })
    // nothing is asked of the server for a form nobody has touched, and what
    // the score waits for goes by the name a reviewer will see
    await expect.element(score()).toHaveAttribute('data-standing', 'incomplete')
    await expect.element(page.getByTestId('trial-wanting')).toMatchTextContent('认定级别')
    expect(tried).toEqual([])

    await choose('竞赛级别', '市级')
    await expect
      .element(pane().getByTestId('trial-determination').getByRole('combobox'))
      .toMatchTextContent('市级')
    await scoreIs('2.00')
    // only what was filed is sent: the server carries it over itself
    expect(tried.at(-1)!.records).toEqual([{ payload: { level: 'city' }, recognition: {} }])

    // a reviewer may settle it otherwise, and go back to what was filed
    await choose('认定级别', '省级')
    await scoreIs('3.00')
    expect(Object.values(tried.at(-1)!.records[0]!.recognition)).toEqual(['province'])
    await page.getByTestId('trial-follow').click()
    await scoreIs('2.00')
    await expect.element(page.getByTestId('trial-follow')).not.toBeInTheDocument()

    await pane().getByRole('button', { name: '清空' }).click()
    await expect.element(score()).toHaveAttribute('data-standing', 'incomplete')
  })

  it('asks for no file, and says so in its place', async () => {
    await withContest()
    await expect.element(pane().getByTestId('files-instead')).toBeVisible()
    await expect.element(pane().getByRole('button', { name: /上传/ })).not.toBeInTheDocument()
  })

  it('follows the question as it is composed, before any of it is saved', async () => {
    const tried: TrialCall[] = []
    const saved: { config?: unknown }[] = []
    await open({ items: [officerItem()], question: ITEM_ID, pane: '', tried, saved })
    // a fixed amount waits for nothing
    await scoreIs('2.00')
    await page.getByTestId('question-form').getByLabelText('每条', { exact: true }).fill('3.5')
    await scoreIs('3.50')
    expect(tried.at(-1)).toMatchObject({
      itemId: ITEM_ID,
      config: { scoringConfig: { calculator: { config: { value: '3.5' } } } },
    })
    // words shown to people score nothing, so typing them asks for nothing
    const asked = tried.length
    await page.getByTestId('question-form').getByLabelText('说明', { exact: true }).fill('任满一年')
    await expect.element(page.getByTestId('item-unsaved')).toBeInTheDocument()
    await new Promise((settle) => setTimeout(settle, 600))
    expect(tried).toHaveLength(asked)
    expect(saved).toEqual([])
  })

  it('tries several records together, and says which of them count', async () => {
    await withContest({
      // the best one alone
      trial: (asked) => {
        const amounts = amountsOf(asked)
        const best = amounts.reduce(
          (top, one) => (Number(one ?? 0) > Number(top ?? 0) ? one : top),
          null as string | null,
        )
        const at = amounts.indexOf(best)
        return Effect.succeed({
          issues: [],
          records: amounts.map((amount, index) =>
            triedRecord({
              amount,
              counted: amount === null ? null : index === at ? amount : '0.00',
            }),
          ),
          total: best,
        })
      },
    })
    await choose('竞赛级别', '市级')
    await scoreIs('2.00')
    await page.getByTestId('trial-add').click()
    const folds = page.getByTestId('trial-fold')
    await expect
      .poll(() => folds.elements().map((one) => one.getAttribute('data-open')))
      .toEqual(['false', 'true'])
    await choose('竞赛级别', '省级')
    await scoreIs('3.00')
    await expect.element(folds.first()).toHaveAttribute('data-counted', '0.00')
    await expect.element(folds.first()).toMatchTextContent('未计入')
    await expect.element(folds.last()).toHaveAttribute('data-counted', '3.00')

    // the third is as many as the question takes
    await page.getByTestId('trial-add').click()
    await expect.element(page.getByTestId('trial-add')).not.toBeInTheDocument()
    await page.getByRole('button', { name: '移除第 3 条' }).click()
    await page.getByRole('button', { name: '移除第 2 条' }).click()
    // what is left is the first, on its own again and worth what it was
    await expect.element(folds).not.toBeInTheDocument()
    await expect
      .element(pane().getByRole('combobox', { name: '竞赛级别' }))
      .toMatchTextContent('市级')
    await scoreIs('2.00')
  })

  it('says under a field what a participant would be told, and nothing about those left empty', async () => {
    await withContest({
      trial: () =>
        Effect.succeed({
          issues: [],
          records: [
            triedRecord({
              issues: [
                { field: 'name', reason: 'too-short' },
                { field: 'level', reason: 'required' },
                { field: 'proof', reason: 'required' },
              ],
              unresolved: [{ handle: RECOGNITION_ID, reason: 'missing' }],
            }),
          ],
          total: null,
        }),
    })
    await pane().getByRole('textbox', { name: '竞赛名称' }).fill('a')
    await expect.poll(() => pane().getByTestId('field-error').elements()).toHaveLength(1)
    await expect
      .element(pane().getByRole('textbox', { name: '竞赛名称' }))
      .toHaveAttribute('aria-invalid', 'true')
    // not enough of it is there for a score, which is what the foot goes on saying
    await expect.element(score()).toHaveAttribute('data-standing', 'incomplete')
  })

  it('passes on what the formula refuses with', async () => {
    await withContest({
      trial: () =>
        Effect.succeed({
          issues: [],
          records: [triedRecord({ refusal: '市级不计分' })],
          total: null,
        }),
    })
    await choose('竞赛级别', '市级')
    await expect.element(page.getByTestId('trial-refusal')).toMatchTextContent('市级不计分')
  })

  it('says when no score can be had right now, and asks again at a press', async () => {
    let down = true
    await withContest({
      trial: (asked) =>
        down
          ? Effect.fail(apiError('ASSESSMENT_SCORING_UNAVAILABLE'))
          : Effect.succeed(triedWith(amountsOf(asked))),
    })
    await choose('竞赛级别', '市级')
    await expect.element(score()).toHaveAttribute('data-standing', 'unavailable')
    down = false
    await score().getByRole('button', { name: '重试' }).click()
    await scoreIs('2.00')
  })

  it('leads to what keeps the question from having a score', async () => {
    await composeQuestion({ pane: '', surfaces: BOTH_CALCULATORS })
    await expect.element(score()).toHaveAttribute('data-standing', 'blocked')
    await page.getByTestId('trial-go').click()
    // the way of scoring is what is still to be chosen
    await expect
      .poll(() =>
        document.activeElement?.closest('[role="radiogroup"]')?.getAttribute('aria-label'),
      )
      .toBe('计分方式')
  })

  it('has nothing to fill in for a question granted to everybody', async () => {
    const tried: TrialCall[] = []
    const granted = officerItem()
    await open({
      items: [
        {
          ...granted,
          itemType: 'constant',
          currentRevision: { ...granted.currentRevision, entryChannels: [] },
        },
      ],
      question: ITEM_ID,
      pane: '',
      tried,
    })
    await scoreIs('2.00')
    await expect.element(pane().getByTestId('trial-record')).not.toBeInTheDocument()
    await expect.element(page.getByTestId('trial-add')).not.toBeInTheDocument()
    expect(tried.at(-1)!.records).toEqual([])
  })

  // the narrowing is composed on the left while a value stands on the right:
  // one that is no range at all for a moment must not take the page with it
  it('stands through a range half typed', async () => {
    const graded = formulaItem({ defaultFromFieldId: null })
    await open({
      items: [graded],
      question: ITEM_ID,
      pane: '',
      surfaces: BOTH_CALCULATORS,
      preview: previewFor('formula@1', { parameters: { level: { ...GRADE, title: '等级分' } } }),
      trial: () => Effect.succeed(triedWith(['1.00'])),
    })
    await pane().getByRole('textbox', { name: '认定级别' }).fill('80')
    await scoreIs('1.00')
    await page.getByRole('button', { name: '设置认定「认定级别」' }).click()
    const range = page.getByTestId('recognition-range')
    await range.getByRole('textbox').first().fill('99')
    await range.getByRole('textbox').last().fill('70')
    await expect.element(range).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()
    await expect.element(score()).toHaveAttribute('data-standing', 'blocked')
    await expect.element(editor()).toBeVisible()
  })
})

describe('the room the panel stands in', () => {
  it('is put away and brought back with what was filled in, and stays away from one question to the next', async () => {
    const tried: TrialCall[] = []
    const second = { ...contest(), id: OTHER_ID, title: '文体活动', sortOrder: 1 }
    await withContest({ items: [contest(), second], tried })
    await choose('竞赛级别', '市级')
    await scoreIs('2.00')
    // there is room for it, so the bar offers no other way to it
    await expect.element(page.getByTestId('question-pane-open')).not.toBeVisible()

    await pane().getByRole('button', { name: '收起' }).click()
    await expect.element(pane()).not.toBeInTheDocument()
    await page.getByTestId('question-pane-open').click()
    await scoreIs('2.00')

    await pane().getByRole('button', { name: '收起' }).click()
    const asked = tried.length
    await page.getByRole('button', { name: '下一个项目' }).click()
    await expect.element(nameBox()).toHaveValue('文体活动')
    await expect.element(pane()).not.toBeInTheDocument()
    await expect.element(page.getByTestId('question-pane-open')).toBeVisible()
    expect(tried).toHaveLength(asked)
  })

  const boxOf = (id: string) => page.getByTestId(id).element().getBoundingClientRect()

  it('has the list make way where the three do not fit, asking for nothing until then', async () => {
    await page.viewport(1100, 800)
    const tried: TrialCall[] = []
    const second = { ...officerItem(), id: OTHER_ID, title: '文体活动', sortOrder: 1 }
    await open({ items: [officerItem(), second], question: ITEM_ID, pane: '', tried })
    await expect.element(nameBox()).toBeVisible()
    await expect.element(pane()).not.toBeVisible()
    await new Promise((settle) => setTimeout(settle, 600))
    expect(tried).toEqual([])
    const list = page.getByTestId('question-column')
    await list.getByRole('searchbox').fill('任职')

    const key = page.getByTestId('question-pane-open')
    await key.click()
    await expect.element(pane()).toHaveAttribute('data-asked', 'true')
    await expect.element(pane()).toHaveFocus()
    await scoreIs('2.00')
    // the form is all there beside it, and what the list was good for is in the bar
    await expect.element(list).not.toBeVisible()
    expect(boxOf('question-form').right).toBeLessThanOrEqual(boxOf('question-pane').left)
    expect(boxOf('question-pane').right).toBeLessThanOrEqual(1100)
    await page.getByRole('button', { name: '下一个项目' }).click()
    await expect.element(nameBox()).toHaveValue('文体活动')
    await expect.element(list).not.toBeVisible()
    await scoreIs('2.00')
    await page.getByRole('button', { name: '上一个项目' }).click()
    await expect.element(nameBox()).toHaveValue('学生干部任职')

    // put away, it gives the room back, and the list is as it was left
    await pane().getByRole('button', { name: '收起' }).click()
    await expect.element(pane()).not.toBeVisible()
    await expect.element(list).toBeVisible()
    await expect.element(list.getByRole('searchbox')).toHaveValue('任职')
    await key.click()
    await userEvent.keyboard('{Escape}')
    await expect.element(list).toBeVisible()
    await expect.element(key).toHaveFocus()
    // with room for everything nothing has to make way
    await key.click()
    await expect.element(list).not.toBeVisible()
    await page.viewport(1280, 800)
    await expect.element(list).toBeVisible()
    await expect.element(pane()).toBeVisible()
    await expect.element(pane()).toHaveAttribute('data-asked', 'false')
  })

  it('is laid over the form where not even the two fit, for that question alone', async () => {
    await page.viewport(800, 800)
    const second = { ...officerItem(), id: OTHER_ID, title: '文体活动', sortOrder: 1 }
    await open({ items: [officerItem(), second], question: ITEM_ID, pane: '' })
    await page.getByTestId('question-pane-open').click()
    await scoreIs('2.00')
    // the bar stays in reach above it, and the form in sight beside it
    expect(boxOf('question-pane').top).toBeGreaterThanOrEqual(boxOf('question-bar').bottom)
    expect(boxOf('question-pane').left).toBeGreaterThan(boxOf('question-form').left)
    expect(boxOf('question-form').right).toBe(800)
    await page.getByRole('button', { name: '下一个项目' }).click()
    await expect.element(nameBox()).toHaveValue('文体活动')
    await expect.element(pane()).not.toBeVisible()
  })

  it('takes the whole of the form on a phone, without a scroll sideways', async () => {
    await page.viewport(390, 844)
    await withContest()
    await page.getByTestId('question-pane-open').click()
    await scoreWaits()
    const box = pane().element().getBoundingClientRect()
    expect([box.left, box.right]).toEqual([0, 390])
    expect(document.documentElement.scrollWidth).toBe(390)
    // the way out is the same one, and the form is where it was
    await pane().getByRole('button', { name: '收起' }).click()
    await expect.element(pane()).not.toBeVisible()
    await expect.element(nameBox()).toBeVisible()
  })
})

const scoreWaits = () => expect.element(score()).toHaveAttribute('data-standing', 'incomplete')

// ---- what the question was --------------------------------------------------

const GONE_ID = '01920000-0000-7000-8000-0000000000fa'

/** a version of the contest as the history answers it */
const versionOf = (no: number, over: Record<string, unknown> = {}) => ({
  ...contest().currentRevision,
  id: `77777777-7777-4777-8777-77777777777${no}`,
  revisionNo: no,
  authorName: '周敏',
  createdAt: `2026-02-0${no}T02:00:00.000Z`,
  ...over,
})

/** the first version: another name for the value, one field fewer, a clause */
const firstVersion = () => {
  const { formConfig, scoringConfig } = contest().currentRevision
  return versionOf(1, {
    displayConfig: { basis: '第十二条 学科竞赛' },
    formConfig: { ...formConfig, fields: formConfig.fields.slice(0, 2) },
    scoringConfig: {
      ...scoringConfig,
      recognitions: {
        [GONE_ID]: { label: '核定级别', refinement: null, defaultFromFieldId: 'f-level' },
      },
      bindings: { level: { kind: 'recognition', recognitionId: GONE_ID } },
    },
  })
}

const history = () => [
  versionOf(3, { reason: '补充证明材料' }),
  versionOf(2, {
    displayConfig: { basis: '第十二条 学科竞赛' },
    formConfig: {
      ...contest().currentRevision.formConfig,
      fields: contest().currentRevision.formConfig.fields.slice(0, 2),
    },
  }),
  firstVersion(),
]

const versionAt = (no: number) =>
  page.elementLocator(
    document.querySelector<HTMLElement>(`[data-testid="question-version"][data-revision="${no}"]`)!,
  )
const versionsShown = () =>
  page
    .getByTestId('question-version')
    .elements()
    .map((one) => one.getAttribute('data-revision'))

const withHistory = (over: Parameters<typeof open>[0] = {}) =>
  withContest({
    items: [contest({ revisionNo: 3 })],
    revisions: history(),
    pane: 'versions',
    ...over,
  })

describe('the versions of a question', () => {
  it('lists them newest first, each by what it changed about the one before', async () => {
    await withHistory()
    await expect.poll(versionsShown).toEqual(['3', '2'])
    // the one in force opens saying it, with who saved it and why
    const newest = versionAt(3)
    await expect.element(newest).toMatchTextContent('周敏')
    await expect.element(newest.getByTestId('version-reason')).toHaveTextContent('补充证明材料')
    await expect
      .poll(() =>
        newest
          .getByTestId('change')
          .elements()
          .map((one) => [one.getAttribute('data-kind'), one.textContent]),
      )
      .toEqual([
        ['removed', '评分依据移除第十二条 学科竞赛'],
        ['added', '证明材料新增文件'],
      ])
    await expect.element(newest.getByTestId('version-put-back')).not.toBeInTheDocument()
    // the last one of a page waits for the next: what it changed is not known yet
    await expect.element(versionAt(2).getByTestId('version-changes')).not.toBeInTheDocument()

    await page.getByRole('button', { name: '更早的版本' }).click()
    await expect.poll(versionsShown).toEqual(['3', '2', '1'])
    const second = versionAt(2)
    await expect.element(second.getByTestId('change')).not.toBeInTheDocument()
    await second.getByTestId('version-changes').click()
    await expect.element(second.getByTestId('change')).toMatchTextContent('核定级别')
    await expect.element(second.getByTestId('change')).toMatchTextContent('认定级别')
    await expect.element(versionAt(1).getByTestId('version-changes')).not.toBeInTheDocument()
  })

  it('puts an earlier one back as an edit, which is saved like any other', async () => {
    const saved: { config?: Record<string, any> }[] = []
    await withHistory({ saved })
    await page.getByRole('button', { name: '更早的版本' }).click()
    await expect.poll(versionsShown).toHaveLength(3)
    await versionAt(1).getByTestId('version-put-back').click()
    // nothing is saved yet, and what would change stands above the versions
    await expect.element(page.getByTestId('version-unsaved')).toBeVisible()
    expect(saved).toEqual([])
    await expect
      .element(page.getByTestId('question-form').getByLabelText('评分依据', { exact: true }))
      .toHaveValue('第十二条 学科竞赛')

    await page.getByTestId('item-save').click()
    await expect.poll(() => saved).toHaveLength(1)
    const { formConfig, scoringConfig } = saved[0]!.config!
    expect(formConfig.fields.map((one: { id: string }) => one.id)).toEqual(['f-name', 'f-level'])
    // the determination it had is no longer the question's own: it is asked
    // for anew rather than under an identity the server has let go of
    expect(scoringConfig.recognitions).toEqual([
      expect.objectContaining({ label: '核定级别', defaultFromFieldId: 'f-level' }),
    ])
    expect(scoringConfig.recognitions[0].id ?? null).toBeNull()
    expect(scoringConfig.recognitions[0].handle).not.toBe(GONE_ID)
  })

  it('asks before what is unsaved is replaced or let go', async () => {
    await withHistory()
    await expect.poll(versionsShown).toEqual(['3', '2'])
    await nameBox().fill('学科竞赛获奖')
    await expect
      .element(page.getByTestId('version-unsaved').getByTestId('change'))
      .toMatchTextContent('学科竞赛获奖')

    await versionAt(2).getByTestId('version-put-back').click()
    const asking = page.getByRole('alertdialog')
    await page.getByTestId('confirm-dismiss').click()
    await expect.element(asking).not.toBeInTheDocument()
    await expect.element(nameBox()).toHaveValue('学科竞赛获奖')

    // the name is no part of a version: it is kept when one is put back
    await versionAt(2).getByTestId('version-put-back').click()
    await page.getByTestId('confirm-accept').click()
    await expect
      .element(page.getByTestId('question-form').getByLabelText('评分依据', { exact: true }))
      .toHaveValue('第十二条 学科竞赛')
    await expect.element(nameBox()).toHaveValue('学科竞赛获奖')

    await page.getByRole('button', { name: '放弃修改' }).click()
    await page.getByTestId('confirm-accept').click()
    await expect.element(nameBox()).toHaveValue('竞赛获奖')
    await expect.element(page.getByTestId('version-unsaved')).not.toBeInTheDocument()
    await expect.element(page.getByTestId('item-unsaved')).not.toBeInTheDocument()
  })

  it('offers nothing to put back where nothing may be changed', async () => {
    await withHistory({ status: 'archived' })
    await expect.poll(versionsShown).toEqual(['3', '2'])
    await expect.element(page.getByTestId('version-put-back')).not.toBeInTheDocument()
  })

  it('has none for a question not saved yet', async () => {
    await composeQuestion({ pane: 'versions', surfaces: BOTH_CALCULATORS })
    await expect.element(page.getByTestId('question-versions')).toMatchTextContent('保存后')
    await expect.element(page.getByTestId('question-version')).not.toBeInTheDocument()
  })
})
