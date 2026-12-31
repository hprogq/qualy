import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import {
  BOTH_CALCULATORS,
  compose,
  formulaItem,
  GRADE,
  ITEM_ID,
  nameBox,
  open,
  previewFor,
  saveKey,
  sheet,
  turnTo,
} from './support/question-page.tsx'

// What a question was: its versions, what each of them changed and what
// became of the claims there were, and an earlier one put back.

beforeEach(() => page.viewport(1600, 900))
afterEach(() => page.viewport(1280, 800))

const GONE_ID = '01920000-0000-7000-8000-0000000000fa'

const contest = (over: Record<string, unknown> = {}) => {
  const item = formulaItem({ defaultFromFieldId: 'f-level' })
  return {
    ...item,
    currentRevision: {
      ...item.currentRevision,
      formConfig: {
        files: {},
        fields: [
          { id: 'f-name', key: 'f-name', label: '竞赛名称', type: 'text', required: true },
          { id: 'f-level', key: 'f-level', label: '获奖级别', type: 'text', required: true },
          { id: 'f-proof', key: 'f-proof', label: '证明材料', type: 'attachment', maxCount: 1 },
        ],
      },
      ...over,
    },
  }
}

/** a version of the contest as its history answers it */
const versionOf = (no: number, over: Record<string, unknown> = {}) => ({
  ...contest().currentRevision,
  id: `77777777-7777-4777-8777-77777777777${no}`,
  revisionNo: no,
  authorName: '周敏',
  // of this year, which is not said
  createdAt: `${String(new Date().getFullYear())}-02-0${no}T02:00:00.000Z`,
  parts: {},
  handled: null,
  ...over,
})
/** the form as it was before the proof was asked for */
const withoutProof = () => {
  const { formConfig } = contest().currentRevision
  return { ...formConfig, fields: formConfig.fields.slice(0, 2) }
}
/** the first version: another name for the value, one field fewer, a rule */
const firstVersion = () =>
  versionOf(1, {
    displayConfig: { basis: '第十二条 学科竞赛' },
    formConfig: withoutProof(),
    scoringConfig: {
      ...contest().currentRevision.scoringConfig,
      recognitions: {
        [GONE_ID]: { label: '核定级别', refinement: null, defaultFromFieldId: 'f-level' },
      },
      bindings: { level: { kind: 'recognition', recognitionId: GONE_ID } },
    },
  })
const history = () => [
  versionOf(3, {
    reason: '补充证明材料',
    handled: {
      form: {
        inReview: { claims: 4, choice: 'return' },
        approved: { claims: 0, choice: 'keep' },
        within: { kind: 'days', days: 3 },
      },
      review: null,
      scoring: null,
    },
  }),
  versionOf(2, { displayConfig: { basis: '第十二条 学科竞赛' }, formConfig: withoutProof() }),
  firstVersion(),
]

const withHistory = (over: Parameters<typeof open>[0] = {}) =>
  open({
    items: [contest({ revisionNo: 3 })],
    revisions: history(),
    question: ITEM_ID,
    panel: 'versions',
    surfaces: BOTH_CALCULATORS,
    preview: previewFor('formula@1', { parameters: { level: { ...GRADE, title: '等级分' } } }),
    ...over,
  })
const line = (name: string) => page.getByTestId('version').filter({ hasText: name })
const lines = () =>
  page
    .getByTestId('version')
    .elements()
    .map((one) => one.textContent)
const view = () => page.getByTestId('version-view')
const changes = () =>
  view()
    .getByTestId('change')
    .elements()
    .map((one) => [one.getAttribute('data-kind'), one.textContent])
const older = () => page.getByRole('button', { name: '更早的版本' }).click()

describe('the versions of a question', () => {
  it('stand newest first, each by the pages it changed something on', async () => {
    await withHistory()
    // what the last one of those read so far changed is not known yet
    await expect.poll(lines).toEqual(['第 3 版字段、评审依据2月3日', '第 2 版2月2日'])
    await expect.element(line('第 3 版')).toHaveAttribute('aria-current', 'true')
    await older()
    await expect
      .poll(lines)
      .toEqual(['第 3 版字段、评审依据2月3日', '第 2 版字段2月2日', '第 1 版创建项目2月1日'])
  })

  it('say who saved one and why, what it changed, and what became of the claims there were', async () => {
    await withHistory()
    await expect.element(view()).toMatchTextContent(/第 3 版当前版本周敏/)
    await expect.element(page.getByTestId('version-reason')).toHaveTextContent('补充证明材料')
    await expect.poll(changes).toEqual([
      ['added', '申报字段“证明材料”新增文件'],
      ['removed', '评分依据移除第十二条 学科竞赛'],
    ])
    await expect.element(page.getByTestId('version-handled')).toMatchTextContent(/4 条/)
    await expect.element(page.getByTestId('versions-back')).not.toBeInTheDocument()
    await older()
    await line('第 2 版').click()
    await expect
      .poll(changes)
      .toEqual([['changed', '公式参数“等级分”的认定字段名称核定级别认定级别']])
    // the first has nothing before it: it is told as it was, page by page
    await line('第 1 版').click()
    await expect.element(view()).toMatchTextContent(/基本信息参评人申报，审核后生效/)
  })

  it('put an earlier one back as a change, which is saved like any other', async () => {
    const saved: { config?: Record<string, any> }[] = []
    await withHistory({ saved })
    await older()
    await line('第 1 版').click()
    await page.getByTestId('versions-back').click()
    // nothing is saved yet, and what would change stands over the versions
    await expect.element(line('未保存的修改')).toHaveAttribute('aria-current', 'true')
    expect(saved).toEqual([])
    await turnTo('basis')
    await expect.element(page.getByTestId('basis-rule')).toHaveValue('第十二条 学科竞赛')
    await saveKey().click()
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

  it('ask before what is not saved is replaced or let go', async () => {
    await withHistory({ panel: 'basics' })
    await nameBox().fill('学科竞赛获奖')
    await turnTo('versions')
    await expect.poll(changes).toEqual([['changed', '项目名称竞赛获奖学科竞赛获奖']])
    await line('第 2 版').click()
    await page.getByTestId('versions-back').click()
    await page.getByTestId('confirm-dismiss').click()
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument()

    // the name is no part of a version: it is kept when one is put back
    await page.getByTestId('versions-back').click()
    await page.getByTestId('confirm-accept').click()
    await expect.element(line('未保存的修改')).toMatchTextContent(/基本信息、字段、评审依据/)
    await turnTo('basics')
    await expect.element(nameBox()).toHaveValue('学科竞赛获奖')

    await turnTo('versions')
    await page.getByTestId('versions-drop').click()
    await page.getByTestId('confirm-accept').click()
    await expect.element(line('未保存的修改')).not.toBeInTheDocument()
    await turnTo('basics')
    await expect.element(nameBox()).toHaveValue('竞赛获奖')
    await expect.element(saveKey()).toBeDisabled()
  })

  it('offer nothing to put back where nothing may be changed', async () => {
    await withHistory({ status: 'archived' })
    await line('第 2 版').click()
    await expect.element(view()).toMatchTextContent(/第 2 版/)
    await expect.element(page.getByTestId('versions-back')).not.toBeInTheDocument()
  })

  it('are none for a question that was never saved', async () => {
    await compose({ panel: 'versions', surfaces: BOTH_CALCULATORS })
    await expect.element(sheet().getByRole('heading', { name: '尚无版本' })).toBeVisible()
    await expect.element(page.getByTestId('version')).not.toBeInTheDocument()
  })
})
