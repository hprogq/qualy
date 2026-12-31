import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  ARTS,
  BLOOD,
  CADET,
  COACH,
  contents,
  dialog,
  FLAG,
  group,
  groupRow,
  groups,
  lines,
  MORAL,
  openPaper,
  question,
  questionId,
  row,
  TALK,
  TRIAL,
  ways,
} from './support/paper-scene.tsx'
import { PAPER_ID } from './support/question-page.tsx'
import { addressNow, apiError } from './support/screen.tsx'

// What is done to the questions of a round from the list of them: carried to
// another place, put elsewhere for a reason, made again from one there is,
// taken out of use and away; and the groups they count in.

beforeEach(() => page.viewport(1600, 900))
afterEach(() => page.viewport(1280, 800))

type Moved = { scoreGroupId?: string; sortOrder?: number; reason?: string }
const carry = async (from: { element: () => Element }, to: { element: () => Element }) => {
  const at = to.element().getBoundingClientRect()
  await userEvent.dragAndDrop(from.element(), to.element(), {
    sourcePosition: { x: 240, y: 20 },
    targetPosition: { x: 240, y: at.height - 6 },
  })
}
const behind = async (at: { click: () => Promise<void> }, name: string, act: string) => {
  await at.click()
  await expect.element(ways(name)).toBeVisible()
  await ways(name).getByRole('button', { name: act }).click()
}
const act = () => page.getByTestId('window-act')

describe('a line that is carried', () => {
  it('lays a question beside another one, and writes only what stands elsewhere now', async () => {
    const touched: string[] = []
    const saved: Moved[] = []
    await openPaper({ touched, saved: saved as never })
    await carry(await row(COACH), await row(FLAG))
    await vi.waitFor(() => expect(touched).toEqual([FLAG, COACH]))
    expect(saved).toEqual([{ sortOrder: 0 }, { sortOrder: 1 }])
    // the press that carried it is no press on where it was laid
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('leaves one out of use where it stands, and lays others around it', async () => {
    const touched: string[] = []
    const saved: Moved[] = []
    const LAST = questionId(9)
    await openPaper({
      touched,
      saved: saved as never,
      items: [
        question(BLOOD, '无偿献血', MORAL, { sortOrder: 0 }),
        question(TRIAL, '志愿服务时长（试行）', MORAL, { status: 'voided', sortOrder: 1 }),
        question(LAST, '退役复学', MORAL, { sortOrder: 2 }),
      ],
    })
    await carry(await row(BLOOD), await row(TRIAL))
    await vi.waitFor(() => expect(touched.length).toBeGreaterThan(0))
    expect(touched).not.toContain(TRIAL)
    // it is not taken up itself
    touched.length = 0
    await carry(await row(TRIAL), await row(LAST))
    await new Promise((settle) => setTimeout(settle, 200))
    expect(touched).toEqual([])
  })

  it('asks why one that is in use goes to another group, and says what that comes to', async () => {
    const saved: Moved[] = []
    await openPaper({ saved: saved as never })
    await carry(await row(BLOOD), await groupRow(CADET))
    const window = dialog('移动项目')
    await expect.element(window).toMatchTextContent('品德行为表现教官与国旗班')
    await expect.element(window).toMatchTextContent('该分组最多计 3 分')
    await expect.element(act()).toBeDisabled()
    await window.getByRole('textbox', { name: '移动原因' }).fill('合并计算上限')
    await act().click()
    await vi.waitFor(() =>
      expect(saved).toEqual([{ sortOrder: 2, scoreGroupId: CADET, reason: '合并计算上限' }]),
    )
  })

  it('needs no reason for one nobody can file under yet', async () => {
    const saved: Moved[] = []
    await openPaper({ saved: saved as never })
    await carry(await row(TALK), await groupRow(CADET))
    await vi.waitFor(() => expect(saved).toEqual([{ sortOrder: 2, scoreGroupId: CADET }]))
  })

  it('puts a group in another order among those beside it, and nowhere else', async () => {
    const regrouped: { groups: { id: string; sortOrder: number }[] }[] = []
    await openPaper({ regrouped })
    // into another group that would change what a limit covers
    await carry(await groupRow(ARTS), await groupRow(CADET))
    await new Promise((settle) => setTimeout(settle, 200))
    expect(regrouped).toEqual([])
    await carry(await groupRow(MORAL), await groupRow(ARTS))
    await vi.waitFor(() => expect(regrouped).toHaveLength(1))
    const order = Object.fromEntries(regrouped[0]!.groups.map((one) => [one.id, one.sortOrder]))
    expect([order[ARTS], order[MORAL]]).toEqual([0, 1])
  })

  it('stays where it is in a round that is closed, or once it is let go of', async () => {
    const touched: string[] = []
    await openPaper({ status: 'archived', touched })
    await carry(await row(COACH), await row(FLAG))
    await new Promise((settle) => setTimeout(settle, 200))
    expect(touched).toEqual([])
  })
})

describe('what is asked about a question', () => {
  it('moves it to a group that is chosen there', async () => {
    const saved: Moved[] = []
    await openPaper({ saved: saved as never })
    await behind(await row(TALK), '学术讲座', '移动到其他分组')
    await dialog('移动项目').getByRole('combobox', { name: '移动到' }).click()
    await page.getByRole('option', { name: '品德行为表现 / 教官与国旗班' }).click()
    await act().click()
    await vi.waitFor(() => expect(saved).toEqual([{ sortOrder: 2, scoreGroupId: CADET }]))
  })

  it('makes another one like it, under a name and in a group of its own', async () => {
    const saved: Record<string, any>[] = []
    await openPaper({ saved })
    await behind(await row(BLOOD), '无偿献血', '复制')
    const window = dialog('复制项目')
    await expect
      .element(window.getByRole('textbox', { name: '项目名称' }))
      .toHaveValue('无偿献血 副本')
    await window.getByRole('textbox', { name: '项目名称' }).fill('造血干细胞捐献')
    await act().click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]).toMatchObject({
      title: '造血干细胞捐献',
      scoreGroupId: MORAL,
      maxEntries: 1,
      like: BLOOD,
      config: { entryChannels: ['participant'] },
    })
    // its steps are its own
    expect(saved[0]!['config'].reviewPolicy.normal.stages[0].id).not.toBe('s-first')
    await vi.waitFor(() => expect(addressNow()).toContain('question='))
  })

  it('takes it out of use for a reason, once it has said what that ends', async () => {
    const statuses: { itemId: string; status: string }[] = []
    await openPaper({ statuses, stands: { [BLOOD]: { unfinished: 3, passed: 99 } } })
    await behind(await row(BLOOD), '无偿献血', '停用')
    await expect
      .element(page.getByTestId('stop-comes'))
      .toMatchTextContent('3 条 未完成的申报将作废')
    await expect
      .element(page.getByTestId('stop-comes'))
      .toMatchTextContent('99 条 已通过的申报不再计入成绩')
    await expect.element(act()).toBeDisabled()
    await dialog('停用项目').getByRole('textbox', { name: '停用原因' }).fill('与另一项重复')
    await act().click()
    await vi.waitFor(() => expect(statuses).toEqual([{ itemId: BLOOD, status: 'voided' }]))
  })

  it('takes away one that was never in use', async () => {
    const removed: string[] = []
    await openPaper({ removed })
    await behind(await row(TALK), '学术讲座', '删除')
    await page.getByTestId('confirm-accept').click()
    await vi.waitFor(() => expect(removed).toEqual([TALK]))
    await vi.waitFor(() => expect(lines()).not.toContain('学术讲座'))
  })
})

describe('what is asked about a group', () => {
  const field = (name: string) => page.getByRole('textbox', { name })

  it('says why a limit of a round under way is another one', async () => {
    const regrouped: Record<string, any>[] = []
    await openPaper({ regrouped })
    await behind(await groupRow(CADET), '教官与国旗班', '编辑分组')
    await expect.element(field('上限')).toHaveValue('3')
    // called something else only: that is nobody's points
    await field('名称').fill('教官')
    await expect.element(field('修改原因')).not.toBeInTheDocument()
    await field('上限').fill('16')
    await expect
      .element(page.getByText('上级分组“品德行为表现”最多计 15 分，超出部分不计入'))
      .toBeVisible()
    const save = page.getByRole('button', { name: '保存' })
    await expect.element(save).toBeDisabled()
    await field('修改原因').fill('按通知调整')
    await save.click()
    await vi.waitFor(() => expect(regrouped).toHaveLength(1))
    expect(regrouped[0]).toMatchObject({ reason: '按通知调整', expectedVersion: 1 })
    expect(regrouped[0]!['groups'].find((one: { id: string }) => one.id === CADET)).toMatchObject({
      name: '教官',
      cap: '16',
      floor: null,
      parentGroupId: MORAL,
    })
  })

  it('takes no floor over its cap, and does not count in itself', async () => {
    await openPaper()
    await behind(await groupRow(MORAL), '品德行为表现', '编辑分组')
    await field('下限').fill('20')
    await expect.element(page.getByText('下限不能高于上限')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '保存' })).toBeDisabled()
    await page.getByRole('combobox', { name: '上级分组' }).click()
    expect(
      page
        .getByRole('option')
        .elements()
        .map((one) => one.textContent),
    ).toEqual(['文体表现', '直接计入总分'])
  })

  it('is made in the group it was asked for in, and opened', async () => {
    const regrouped: Record<string, any>[] = []
    const made = '88888888-8888-4888-8888-8888888888d1'
    await openPaper({ regrouped, regroupedTo: [...groups, group(made, ARTS, '学生干部', '3')] })
    await behind(await groupRow(ARTS), '文体表现', '新建下级分组')
    await field('名称').fill('学生干部')
    await field('上限').fill('3')
    await page.getByRole('button', { name: '保存' }).click()
    await vi.waitFor(() => expect(regrouped).toHaveLength(1))
    expect(regrouped[0]!['groups'].at(-1)).toEqual({
      name: '学生干部',
      cap: '3',
      floor: null,
      parentGroupId: ARTS,
    })
    await vi.waitFor(() => expect(addressNow()).toContain(`group=${made}`))
  })

  it('begins with what the round is worth', async () => {
    const regrouped: Record<string, any>[] = []
    await openPaper({ groups: [], items: [], regrouped })
    await page.getByTestId('paper-start').click()
    await field('名称').fill('综合素质测评')
    await expect.element(field('总分')).toHaveValue('100')
    await page.getByRole('button', { name: '保存' }).click()
    await vi.waitFor(() =>
      expect(regrouped[0]).toMatchObject({
        groups: [{ name: '综合素质测评', cap: '100', floor: null, parentGroupId: null }],
      }),
    )
  })

  it('is taken away once nothing is left in it', async () => {
    const regrouped: Record<string, any>[] = []
    await openPaper({ regrouped, items: [] })
    await behind(await groupRow(CADET), '教官与国旗班', '删除分组')
    await page.getByTestId('confirm-accept').click()
    await vi.waitFor(() =>
      expect(regrouped[0]!['groups'].map((one: { id: string }) => one.id)).toEqual([
        PAPER_ID,
        MORAL,
        ARTS,
      ]),
    )
  })

  it('says so where somebody else has changed the groups meanwhile', async () => {
    await openPaper({ refuseGroups: [apiError('ASSESSMENT_SCORE_GROUP_VERSION_CONFLICT')] })
    await contents().getByRole('button', { name: '文体表现' }).click()
    await page.getByRole('button', { name: '编辑分组' }).click()
    await field('名称').fill('文体')
    await page.getByRole('button', { name: '保存' }).click()
    await expect.element(page.getByText(/分组已被其他人员修改/)).toBeVisible()
    // what was typed is still there
    await expect.element(field('名称')).toHaveValue('文体')
  })
})
