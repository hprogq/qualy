import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { addressNow, apiError } from './support/screen.tsx'
import { PAPER_ID, officerItem, open, paper } from './support/question-page.tsx'

// Several questions put to use together from the paper's own table.

const FIRST = '88888888-8888-4888-8888-8888888888d1'
const SECOND = '88888888-8888-4888-8888-8888888888d2'
const DEPT = '66666666-6666-4666-8666-6666666666c1'
const MENTOR = '66666666-6666-4666-8666-6666666666c2'
const CONTEST = '66666666-6666-4666-8666-6666666666c3'
const LIVE = '66666666-6666-4666-8666-6666666666c4'
const LOOSE = '66666666-6666-4666-8666-6666666666c5'

const section = (id: string, name: string, sortOrder: number) => ({
  id,
  parentGroupId: PAPER_ID,
  name,
  cap: '20',
  floor: null,
  sortOrder,
  itemCount: 0,
})
const question = (id: string, title: string, scoreGroupId: string, status = 'draft') => ({
  ...officerItem(),
  id,
  title,
  scoreGroupId,
  status,
})

const groups = [paper, section(FIRST, '工作业绩', 0), section(SECOND, '技能提升', 1)]
// as the server lists them: by each section's own order, not the paper's
const items = () => [
  question(CONTEST, '技能竞赛', SECOND),
  question(DEPT, '部门表彰', FIRST),
  question(LIVE, '年度考核', FIRST, 'active'),
  question(MENTOR, '新人带教', FIRST),
  question(LOOSE, '额外贡献', PAPER_ID),
]

const waiting = page.getByTestId('structure-waiting')
const dialog = page.getByRole('dialog')
const many = page.getByTestId('publish-many')
const ask = () => waiting.getByRole('button').click()
const boxes = () =>
  [...document.querySelectorAll<HTMLElement>('[data-testid="publish-lists"] label')].map((row) => ({
    words: row.textContent ?? '',
    on: row.dataset['picked'] === 'true',
  }))

afterEach(async () => {
  await page.viewport(1280, 800)
})

describe('putting several questions to use together', () => {
  it('publishes what is ticked in the order the paper reads, and is over once all of it is', async () => {
    const statuses: { itemId: string; status: string }[] = []
    await open({ groups, items: items(), statuses })
    await expect.element(waiting).toHaveAttribute('data-count', '4')

    await ask()
    await expect.element(dialog).toBeVisible()
    // under the number and the name each section has on the paper, in its
    // order, with what is in use already left out
    expect(
      [...document.querySelectorAll('[data-testid="publish-lists"] h3')].map(
        (one) => one.textContent,
      ),
    ).toEqual(['直接计入总分', '1 工作业绩', '2 技能提升'])
    expect(boxes()).toEqual([
      { words: '额外贡献', on: true },
      { words: '部门表彰', on: true },
      { words: '新人带教', on: true },
      { words: '技能竞赛', on: true },
    ])

    await dialog.getByRole('checkbox', { name: '新人带教' }).click()
    await expect.element(many).toHaveTextContent('发布 3 个项目')
    await many.click()
    await expect.element(dialog).not.toBeInTheDocument()
    expect(statuses).toEqual([
      { itemId: LOOSE, status: 'active' },
      { itemId: DEPT, status: 'active' },
      { itemId: CONTEST, status: 'active' },
    ])
    // one question left is that question's own business
    await expect.element(waiting).not.toBeInTheDocument()
  })

  it('leaves what cannot be published where it is, with why and the way to it', async () => {
    const statuses: { itemId: string; status: string }[] = []
    await open({
      groups,
      items: items(),
      statuses,
      // the second of the four is refused, by two places in it
      refuseStatus: [
        undefined,
        apiError('ASSESSMENT_ITEM_CONFIG_INVALID', {
          issues: [
            { path: 'reviewPolicy.normal.stages.0', reason: 'unknown-role' },
            { path: 'formConfig.fields.0', reason: 'missing-label' },
          ],
        }),
      ],
    })
    await ask()
    await many.click()

    const refused = page.getByTestId('publish-refused')
    await expect.element(refused).toHaveAttribute('data-count', '1')
    await expect
      .element(refused)
      .toHaveTextContent('已发布 3 个项目，1 个未能发布部门表彰2 处需要修正前往')
    expect(statuses.map((one) => one.itemId)).toEqual([LOOSE, DEPT, MENTOR, CONTEST])
    // what went through is off the list, and what did not can be tried again
    expect(boxes()).toEqual([{ words: '部门表彰', on: true }])
    await expect.element(many).toHaveTextContent('发布 1 个项目')

    await page.getByTestId('publish-refused-row').click()
    await vi.waitFor(() => expect(addressNow()).toContain(`question=${DEPT}`))
    await expect.element(page.getByTestId('question-form')).toBeVisible()
    await expect.element(dialog).not.toBeInTheDocument()
  })

  it('tries again what was refused, and closes once it has gone through', async () => {
    const statuses: { itemId: string; status: string }[] = []
    await open({
      groups,
      items: items().filter((one) => one.id === DEPT || one.id === MENTOR),
      statuses,
      refuseStatus: [apiError('ASSESSMENT_SCORING_UNAVAILABLE'), undefined],
    })
    await ask()
    await many.click()
    await expect.element(page.getByTestId('publish-refused')).toBeVisible()
    await many.click()
    await expect.element(dialog).not.toBeInTheDocument()
    expect(statuses.map((one) => one.itemId)).toEqual([DEPT, MENTOR, DEPT])
  })

  // Nothing more is asked of the round once it says it is closed, or once the
  // server cannot be reached: the next question would hear the same.
  it('stops at what stops all of them', async () => {
    const statuses: { itemId: string; status: string }[] = []
    await open({
      groups,
      items: items(),
      statuses,
      refuseStatus: [undefined, apiError('SERVICE_UNAVAILABLE')],
    })
    await ask()
    await many.click()
    await vi.waitFor(() => expect(statuses).toHaveLength(2))
    await vi.waitFor(() =>
      expect(boxes().map((one) => one.words)).toEqual(['部门表彰', '新人带教', '技能竞赛']),
    )
    await expect.element(many).toBeEnabled()
    await expect.element(page.getByTestId('publish-refused')).not.toBeInTheDocument()
    expect(statuses).toHaveLength(2)
  })

  it('closes when the round has been closed meanwhile', async () => {
    const statuses: { itemId: string; status: string }[] = []
    await open({
      groups,
      items: items(),
      statuses,
      refuseStatus: [apiError('ASSESSMENT_BATCH_READ_ONLY')],
    })
    await ask()
    await many.click()
    await expect.element(dialog).not.toBeInTheDocument()
    expect(statuses).toHaveLength(1)
  })

  it('leaves a question with unsaved changes out until told otherwise, and says who a route misses', async () => {
    await open({
      groups,
      items: items(),
      reach: [{ itemId: CONTEST, route: 'normal', participants: 12 }],
    })
    await page.getByRole('button', { name: '部门表彰', exact: true }).click()
    const name = page.getByRole('textbox', { name: '名称', exact: true })
    await userEvent.fill(name, '部门与专项表彰')
    await page.getByRole('button', { name: '返回项目配置' }).first().click()
    await expect.element(waiting).toBeVisible()

    await ask()
    expect(boxes()).toEqual([
      { words: '额外贡献', on: true },
      { words: '部门表彰有未保存的修改，发布的是已保存的内容', on: false },
      { words: '新人带教', on: true },
      { words: '技能竞赛12 人无法提交', on: true },
    ])
    await expect.element(many).toHaveTextContent('发布 3 个项目')
  })

  it('is offered for two or more, and never in a round that is closed', async () => {
    const one = await open({ groups, items: items().slice(0, 1) })
    await expect.element(page.getByTestId('structure-row').first()).toBeVisible()
    await expect.element(waiting).not.toBeInTheDocument()
    await one.unmount()
    await open({ groups, items: items(), status: 'archived' })
    await expect.element(page.getByTestId('structure-row').first()).toBeVisible()
    await expect.element(waiting).not.toBeInTheDocument()
  })
})
