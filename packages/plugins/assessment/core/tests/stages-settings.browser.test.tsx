import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { apiError } from './support/screen.tsx'
import {
  APPEAL,
  type ChangeDto,
  FILE,
  INNER_GROUP_ID,
  ITEM_ID,
  JUDGE,
  NOW,
  on,
  openStages,
  OTHER_ITEM_ID,
  personId,
  phaseOf,
  stageId,
  TERM,
  unitId,
} from './support/stages-scene.tsx'

// What a stage opens, to whom and for what, and what it says of itself: all
// of it written over the plan and kept together when it is saved. And the same
// page in the hand.

const dialog = () => page.getByRole('dialog')
const switched = (act: string) => page.getByRole('switch', { name: act })
const unsaved = () => page.getByRole('status')
const lineOf = (name: string) =>
  page.getByRole('navigation').getByRole('button', { name: new RegExp(`${name}$`) })
const save = () => page.getByRole('button', { name: '保存' })

/** a stage that opens again what filing opened, to those it is kept to */
const LATE = phaseOf(6, '补充填报', on('2024-03-20 09:00'), {
  permissionProfile: FILE,
  itemScope: [ITEM_ID],
  admits: 2,
})

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  await page.viewport(1440, 900)
})
afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  await page.viewport(414, 896)
})

describe('what a stage opens', () => {
  it('writes what is turned on and off, and keeps it together', async () => {
    const { last, sent } = await openStages({ at: stageId(2) })
    await expect.element(switched('审核申报')).toBeChecked()
    await switched('新建申报').click()
    await switched('提请复核').click()
    await page.getByRole('textbox', { name: '阶段说明' }).fill('审核期间可以补充材料。')
    await expect
      .element(unsaved())
      .toMatchTextContent('3 项更改未保存「审核整理」开放新建申报，关闭提请复核，修改说明')
    // the line of the stage says so too, wherever one goes
    await lineOf('结果申诉').click()
    const name = page.getByRole('textbox', { name: '阶段名称' })
    await expect.element(name).toHaveValue('结果申诉')
    await name.fill('申诉受理')
    await expect.element(lineOf('申诉受理')).toBeVisible()
    await expect.element(unsaved()).toMatchTextContent('；「结果申诉」修改名称')
    expect(sent).toEqual([])
    await save().click()
    await expect.element(page.getByText('阶段安排已保存')).toBeVisible()
    const written = last('putPhases') as { phases: readonly Record<string, unknown>[] }
    expect(written).toMatchObject({ expectedPlanFingerprint: 'plan-1' })
    expect(written.phases).toHaveLength(5)
    expect(written.phases[1]).toMatchObject({
      id: stageId(2),
      description: '审核期间可以补充材料。',
      permissionProfile: ['assessment.review.process', 'assessment.entry.create'],
    })
    expect(written.phases[2]).toMatchObject({ displayName: '申诉受理' })
    // what was not touched is not said: a stage's people are not on this page
    for (const phase of written.phases) {
      expect(phase).not.toHaveProperty('itemScope')
      expect(phase).not.toHaveProperty('participantScope')
    }
    expect(unsaved().query()).toBeNull()
  })

  it('turns the same things over all of the stages at once', async () => {
    const { last } = await openStages()
    const table = page.getByRole('table', { name: '各阶段开放的操作' })
    await table.getByRole('switch', { name: '审核整理，复查' }).click()
    await table.getByRole('switch', { name: '申诉处理，复查' }).click()
    // turned back it is nothing to save
    await table.getByRole('switch', { name: '申诉处理，复查' }).click()
    await expect.element(unsaved()).toMatchTextContent('1 项更改未保存「审核整理」开放复查')
    // one that is over is as it was
    await expect.element(table.getByRole('switch', { name: '材料填报，复查' })).toBeEnabled()
    await save().click()
    await expect.element(page.getByText('阶段安排已保存')).toBeVisible()
    expect(last('putPhases')).toMatchObject({
      phases: [{}, { permissionProfile: [...JUDGE, 'assessment.review.reopen'] }, {}, {}, {}],
    })
  })

  it('says that what is changed of the running stage holds at once', async () => {
    await openStages({ at: stageId(1) })
    await switched('放弃申报').click()
    await expect.element(unsaved()).toMatchTextContent('当前阶段的更改保存后立即生效')
    await page.getByRole('button', { name: '放弃更改' }).click()
    await expect.element(switched('放弃申报')).toBeChecked()
    expect(unsaved().query()).toBeNull()
  })

  it('takes only another name for a stage that is over', async () => {
    const { last } = await openStages({
      phases: TERM.map((phase, index) =>
        index === 1 ? { ...phase, actualEntryAt: on('2024-03-05 12:00') } : phase,
      ),
      at: stageId(1),
    })
    await expect.element(switched('新建申报')).toBeDisabled()
    await expect.element(page.getByRole('textbox', { name: '阶段说明' })).toBeDisabled()
    expect(page.getByRole('button', { name: '更多操作' }).query()).toBeNull()
    await page.getByRole('textbox', { name: '阶段名称' }).fill('第一轮填报')
    await save().click()
    await expect.element(page.getByText('阶段安排已保存')).toBeVisible()
    expect(last('putPhases')).toMatchObject({
      phases: [{ displayName: '第一轮填报' }, {}, {}, {}, {}],
    })
  })

  it('cannot be saved without a name', async () => {
    await openStages({ at: stageId(3) })
    await page.getByRole('textbox', { name: '阶段名称' }).fill(' ')
    await expect.element(page.getByText('请填写阶段名称')).toBeVisible()
    await expect.element(save()).toBeDisabled()
  })

  it('keeps what is written when somebody else changed the plan', async () => {
    const { elsewhere, last } = await openStages({ at: stageId(2) })
    await switched('复查').click()
    elsewhere((phases) =>
      phases.map((phase) =>
        phase.id === stageId(2)
          ? { ...phase, displayName: '集中审核', permissionProfile: [...JUDGE, APPEAL] }
          : phase,
      ),
    )
    await save().click()
    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent('阶段安排已被他人更新，请核对后重新保存')
    // theirs is shown, and one's own is still over it
    await expect.element(page.getByRole('heading', { name: '集中审核' })).toBeVisible()
    await expect.element(switched('复查')).toBeChecked()
    await save().click()
    await expect.element(page.getByText('阶段安排已保存')).toBeVisible()
    expect(last('putPhases')).toMatchObject({
      phases: [{}, { displayName: '集中审核' }, {}, {}, {}],
    })
  })

  it('asks before the page is left with something unsaved, and can save it first', async () => {
    const { last } = await openStages({ at: stageId(2), elsewhere: true })
    await switched('复查').click()
    await page.getByRole('link', { name: 'elsewhere' }).click()
    const asked = page.getByRole('alertdialog')
    await asked.getByRole('button', { name: '继续编辑' }).click()
    await expect.element(unsaved()).toBeVisible()
    await page.getByRole('link', { name: 'elsewhere' }).click()
    await asked.getByRole('button', { name: '保存并离开' }).click()
    await expect.element(page.getByText('all the rounds')).toBeVisible()
    expect(last('putPhases')).toMatchObject({
      phases: [{}, { permissionProfile: [...JUDGE, 'assessment.review.reopen'] }, {}, {}, {}],
    })
  })

  it('stays where the save is refused on the way out, and says why', async () => {
    const { elsewhere } = await openStages({ at: stageId(2), elsewhere: true })
    await switched('复查').click()
    elsewhere((phases) => phases.slice(0, 4))
    await page.getByRole('link', { name: 'elsewhere' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '保存并离开' }).click()
    await expect.element(page.getByRole('alert')).toMatchTextContent('阶段安排已被他人更新')
    await expect.element(page.getByRole('heading', { name: '审核整理' })).toBeVisible()
  })
})

describe('what a stage is kept to', () => {
  const PLAN = [...TERM, LATE]

  it('is open to a few of the questions, or to all of them again', async () => {
    const { last } = await openStages({ phases: PLAN, at: stageId(6) })
    await expect
      .element(page.getByRole('button', { name: /^1 个项目/ }))
      .toMatchTextContent('学科竞赛')
    await page.getByRole('button', { name: /^1 个项目/ }).click()
    await expect.element(dialog().getByRole('checkbox', { name: '学科竞赛' })).toBeChecked()
    await dialog().getByRole('checkbox', { name: '创新实践' }).click()
    await dialog().getByRole('button', { name: '指定 2 个项目' }).click()
    await expect.element(unsaved()).toMatchTextContent('「补充填报」修改项目范围')
    await save().click()
    await expect.element(page.getByText('阶段安排已保存')).toBeVisible()
    const phases = (last('putPhases') as { phases: readonly Record<string, unknown>[] }).phases
    expect(phases[5]).toMatchObject({ itemScope: [ITEM_ID, OTHER_ITEM_ID] })
    // and whom it is open to stays as it was, unsaid
    expect(phases[5]).not.toHaveProperty('participantScope')
    expect(phases[0]).not.toHaveProperty('itemScope')
    await page.getByRole('button', { name: /^2 个项目/ }).click()
    await dialog().getByRole('radio', { name: '全部项目' }).click()
    await dialog().getByRole('button', { name: '确定' }).click()
    await save().click()
    await expect.element(page.getByRole('button', { name: '全部项目' })).toBeVisible()
    expect(last('putPhases')).toMatchObject({ phases: [{}, {}, {}, {}, {}, { itemScope: [] }] })
  })

  it('takes a whole group of questions at once', async () => {
    await openStages({ at: stageId(1) })
    await page.getByRole('button', { name: '全部项目' }).click()
    await dialog().getByRole('radio', { name: '指定项目' }).click()
    await expect.element(dialog().getByRole('button', { name: '指定 0 个项目' })).toBeDisabled()
    await dialog().getByRole('button', { name: /^全选/ }).first().click()
    await expect.element(dialog().getByRole('button', { name: /^指定 [12] 个项目$/ })).toBeEnabled()
    expect(INNER_GROUP_ID).not.toBe('')
  })

  it('says when the questions could not be read, and asks again', async () => {
    let broken = true
    await openStages({
      at: stageId(1),
      stubs: {
        listItems: () =>
          broken
            ? Effect.fail(apiError('SERVICE_UNAVAILABLE'))
            : Effect.succeed({ items: [], capabilities: { canManage: true } }),
      },
    })
    await page.getByRole('button', { name: '全部项目' }).click()
    await dialog().getByRole('radio', { name: '指定项目' }).click()
    await expect.element(dialog().getByRole('button', { name: '重试' })).toBeVisible()
    broken = false
    await dialog().getByRole('button', { name: '重试' }).click()
    await expect.element(dialog()).toMatchTextContent('尚未添加项目')
  })

  it('is open to whole units and to people one by one, as they stand now', async () => {
    const { last } = await openStages({ phases: PLAN, at: stageId(1) })
    await page.getByRole('button', { name: '全部参评人' }).click()
    await dialog().getByRole('radio', { name: '指定参评人' }).click()
    await expect.element(dialog().getByRole('button', { name: '指定 0 人' })).toBeDisabled()
    await dialog()
      .getByRole('checkbox', { name: /软件 1 班/ })
      .click()
    await expect.element(dialog().getByRole('button', { name: '指定 3 人' })).toBeEnabled()
    await dialog().getByRole('searchbox').fill('吴静怡')
    await dialog()
      .getByRole('checkbox', { name: /吴静怡/ })
      .click()
    await dialog().getByRole('button', { name: '指定 4 人' }).click()
    await expect.element(page.getByRole('button', { name: '4 人' })).toBeVisible()
    expect(last('choosePhasePeople')).toEqual({
      units: [{ unitId: unitId(2), whole: true }],
      except: [],
      people: [personId(5)],
    })
    await save().click()
    await expect.element(page.getByText('阶段安排已保存')).toBeVisible()
    expect(last('putPhases')).toMatchObject({
      phases: [{ participantScope: [1, 2, 3, 5].map(personId) }, {}, {}, {}, {}, {}],
    })
  })

  it('begins from those it is open to, and opens to everybody again', async () => {
    const { last } = await openStages({ phases: PLAN, at: stageId(6) })
    await page.getByRole('button', { name: '2 人' }).click()
    await expect.element(dialog()).toMatchTextContent('已选 2 人')
    await dialog().getByRole('radio', { name: '全部参评人' }).click()
    await dialog().getByRole('button', { name: '确定' }).click()
    await expect.element(unsaved()).toMatchTextContent('「补充填报」修改参评人范围')
    await save().click()
    await expect.element(page.getByRole('button', { name: '全部参评人' })).toBeVisible()
    expect(last('putPhases')).toMatchObject({
      phases: [{}, {}, {}, {}, {}, { participantScope: [] }],
    })
  })

  it('is not asked of a stage in which nobody files anything', async () => {
    await openStages({ at: stageId(5) })
    await expect.element(page.getByRole('heading', { name: '结果公示' })).toBeVisible()
    expect(page.getByRole('button', { name: '全部项目' }).query()).toBeNull()
    await switched('新建申报').click()
    await expect.element(page.getByRole('button', { name: '全部项目' })).toBeVisible()
  })
})

describe('what was changed about the stages', () => {
  const act = (n: number, over: Partial<ChangeDto>): ChangeDto => ({
    id: `act-${String(n)}`,
    at: on(`2024-03-0${String(5 - n)} 10:00`),
    actorName: '李老师',
    reason: null,
    template: null,
    edits: [],
    ...over,
  })

  it('is told act by act, by whom and what became of it', async () => {
    await openStages({
      at: 'changes',
      changes: [
        act(1, {
          edits: [
            {
              of: 'time',
              stage: '审核整理',
              from: on('2024-03-05 00:00'),
              to: on('2024-03-06 00:00'),
            },
          ],
        }),
        act(2, {
          reason: '材料已全部提交',
          edits: [
            {
              of: 'entered',
              stage: '材料填报',
              at: on('2024-03-01 08:00'),
              due: on('2024-03-02 08:00'),
            },
          ],
        }),
        act(3, {
          actorName: null,
          edits: [{ of: 'entered', stage: '材料填报', at: on('2024-03-01 08:00'), due: null }],
        }),
        act(4, {
          template: '学期综合素质测评',
          edits: [
            { of: 'added', stage: '材料填报', at: null },
            { of: 'added', stage: '审核整理', at: null },
          ],
        }),
      ],
    })
    const lines = page.getByTestId('stage-change')
    await expect.element(lines.nth(0)).toMatchTextContent('调整时间')
    await expect.element(lines.nth(0)).toMatchTextContent(/3月5日 00:00.*3月6日 00:00/)
    await expect.element(lines.nth(1)).toMatchTextContent('提前进入「材料填报」')
    await expect.element(lines.nth(1)).toMatchTextContent('材料已全部提交')
    await expect.element(lines.nth(2)).toMatchTextContent('系统')
    await expect.element(lines.nth(3)).toMatchTextContent('应用时间线模板')
  })
})

describe('the stages in the hand', () => {
  beforeEach(() => page.viewport(390, 844))
  const rowOf = (name: string) =>
    page.getByTestId('stages-list').getByRole('button', { name: new RegExp(name) })

  it('is one list, and each stage comes up over it', async () => {
    const { last } = await openStages()
    await expect.element(rowOf('结果申诉')).toMatchTextContent('3月10日 09:00 至 3月12日 17:00')
    await rowOf('结果申诉').click()
    await expect.element(dialog()).toMatchTextContent('第 3 个阶段，共 5 个')
    await dialog().getByRole('switch', { name: '行政认定' }).click()
    await dialog().getByRole('button', { name: '保存' }).click()
    await expect.element(page.getByText('阶段安排已保存')).toBeVisible()
    expect(last('putPhases')).toMatchObject({
      phases: [
        {},
        {},
        { permissionProfile: [APPEAL, ...JUDGE, 'assessment.entry.record'] },
        {},
        {},
      ],
    })
    await dialog().getByRole('button', { name: /^关闭/ }).click()
    await expect.element(rowOf('结果申诉')).toBeVisible()
    await expect.poll(() => dialog().query()).toBeNull()
  })

  it('gives the running stage more time', async () => {
    const { last } = await openStages()
    await page.getByRole('button', { name: '调整结束时间' }).click()
    await dialog().getByRole('radio', { name: '1 天' }).click()
    await dialog().getByRole('button', { name: '调整时间' }).click()
    await expect.element(page.getByText('时间已调整')).toBeVisible()
    expect(last('arrangePhases')).toMatchObject({
      phases: [{ plannedEntryAt: on('2024-03-07 00:00') }, {}, {}, {}],
    })
  })

  it('adds another stage at the end', async () => {
    await openStages()
    await page.getByRole('button', { name: '添加阶段' }).click()
    await dialog()
      .getByRole('textbox', { name: /^阶段名称/ })
      .fill('归档')
    await dialog().getByRole('button', { name: '添加', exact: true }).click()
    await expect.element(rowOf('归档')).toMatchTextContent('未排期')
  })

  it('asks what a stage on the chart is before it is opened', async () => {
    await openStages()
    await page.getByRole('radio', { name: '甘特图' }).click()
    const chart = page.getByRole('group', { name: /^时间轴/ })
    const bar = chart.getByRole('button', { name: /^结果申诉，/ })
    await expect.element(bar).toBeVisible()
    const touch = (kind: string) =>
      bar.element().dispatchEvent(
        new PointerEvent(kind, {
          bubbles: true,
          pointerId: 7,
          pointerType: 'touch',
          clientX: 200,
        }),
      )
    touch('pointerdown')
    touch('pointerup')
    ;(bar.element() as HTMLElement).click()
    const card = page.getByRole('group', { name: '结果申诉' })
    await expect.element(card).toMatchTextContent('2 天 8 小时')
    await card.getByRole('button', { name: '调整时间' }).click()
    await expect.element(dialog()).toMatchTextContent('调整「结果申诉」的开始时间')
    expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth)
  })
})
