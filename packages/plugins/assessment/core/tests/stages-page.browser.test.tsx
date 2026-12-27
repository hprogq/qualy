import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  addressStage,
  NOW,
  on,
  openStages,
  phaseOf,
  type PhaseDto,
  stageId,
  TEMPLATES,
  TERM,
} from './support/stages-scene.tsx'

// Arranging the stages of a round: how the chart says where each of them
// stands, and every way one is given a time, moved, added, taken away or
// entered. All of it takes effect at once and is asked first.

const chart = () => page.getByRole('group', { name: /^时间轴/ })
/** a stage on the chart, which is called by its name and how it stands */
const bar = (name: string) => chart().getByRole('button', { name: new RegExp(`^${name}，`) })
const dialog = () => page.getByRole('dialog')
const outcome = () => dialog().getByRole('table', { name: '调整后的安排' })
const row = (name: string) => outcome().getByRole('row', { name: new RegExp(`^${name}`) })
/** every line of the outcome, each as it is read */
const outcomes = () =>
  outcome()
    .getByRole('row')
    .elements()
    .slice(1)
    .map((line) => (line.textContent ?? '').replaceAll('\u00a0', ' '))
const lineOf = (name: string) =>
  page.getByRole('navigation').getByRole('button', { name: new RegExp(`${name}$`) })

/** takes an edge of the chart and leaves it so many days further on */
const drag = async (n: number, days: number) => {
  const edge = document.querySelector(`[data-stage-edge="${stageId(n)}"]`)!
  // how far a day is, from two of the five stages whose days are known
  const spot = (stage: number) =>
    document.querySelector(`[data-stage-bar="${stageId(stage)}"]`)!.getBoundingClientRect().left
  const apart = Date.parse(on('2024-03-14 09:30')) - Date.parse(on('2024-03-06 00:00'))
  const day = ((spot(5) - spot(2)) * 86_400_000) / apart
  const from = edge.getBoundingClientRect()
  const x = from.left + from.width / 2
  const y = from.top + from.height / 2
  const to = x + days * day
  const fire = (kind: string, at: number) =>
    edge.dispatchEvent(
      new PointerEvent(kind, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        clientX: at,
        clientY: y,
      }),
    )
  fire('pointerdown', x)
  fire('pointermove', (x + to) / 2)
  fire('pointermove', to)
  return () => fire('pointerup', to)
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  // capturing a pointer needs one that is really down
  vi.spyOn(Element.prototype, 'setPointerCapture').mockImplementation(() => {})
  await page.viewport(1440, 900)
})
afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  await page.viewport(414, 896)
})

describe('the stages of a round against time', () => {
  it('says how long each one lasts, which one runs, and how long it has left', async () => {
    await openStages()
    await expect.element(bar('材料填报')).toMatchTextContent('4 天 16 小时')
    await expect.element(chart()).toMatchTextContent('2 天 8 小时')
    await expect.element(page.getByText('剩余 8 小时 20 分')).toBeVisible()
    await expect.element(page.getByText(/^「材料填报」3月5日 24:00 结束/)).toBeVisible()
    // the times stand beside the chart, and are pressed to be changed
    await expect
      .element(page.getByRole('button', { name: '调整「审核整理」的开始时间' }))
      .toMatchTextContent('3月6日 00:00')
    // one that has begun keeps the time it began at
    expect(page.getByRole('button', { name: '调整「材料填报」的开始时间' }).query()).toBeNull()
  })

  it('sets what is open in every stage side by side', async () => {
    await openStages()
    const table = page.getByRole('table', { name: '各阶段开放的操作' })
    await expect.element(table.getByRole('switch', { name: '结果申诉，发起申诉' })).toBeVisible()
    const open = (act: string) =>
      TERM.map(
        ({ displayName }) =>
          table
            .getByRole('switch', { name: `${displayName}，${act}` })
            .element()
            .getAttribute('aria-checked') === 'true',
      )
    expect(open('发起申诉')).toEqual([false, false, true, false, false])
    expect(open('审核申报')).toEqual([false, true, true, true, false])
  })

  it('names a stage that nothing after it can answer', async () => {
    // what is filed late is never judged
    await openStages({
      phases: [
        ...TERM,
        phaseOf(6, '补充填报', on('2024-03-20 09:00'), {
          permissionProfile: ['assessment.entry.submit'],
        }),
      ],
    })
    await page.getByRole('button', { name: '1 处待检查' }).click()
    await expect
      .element(page.getByText('「补充填报」开放提交审核，但该阶段及之后均未开放审核申报'))
      .toBeVisible()
  })

  it('comes closer and goes back, by its keys and from the keyboard', async () => {
    await openStages()
    await expect.element(bar('结果公示')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '显示全部' })).toBeDisabled()
    await page.getByRole('button', { name: '放大' }).click()
    await page.getByRole('button', { name: '放大' }).click()
    await page.getByRole('button', { name: '放大' }).click()
    // what is out of sight says when it is, and is a way there
    const away = chart().getByRole('button', { name: '查看「结果公示」所在时段' })
    await expect.element(away).toMatchTextContent('3月14日 开始')
    await away.click()
    await expect.element(bar('结果公示')).toBeVisible()
    await expect
      .element(chart().getByRole('button', { name: '查看「材料填报」所在时段' }))
      .toMatchTextContent('3月1日 至 3月5日')
    await page.getByRole('button', { name: '显示全部' }).click()
    await expect.element(bar('材料填报')).toBeVisible()
    await expect.element(bar('结果公示')).toBeVisible()
    ;(chart().element() as HTMLElement).focus()
    await userEvent.keyboard('+++')
    await expect.element(page.getByRole('button', { name: '显示全部' })).toBeEnabled()
    await userEvent.keyboard('0')
    await expect.element(page.getByRole('button', { name: '显示全部' })).toBeDisabled()
  })

  it('comes closer to where the wheel is turned with a key held, and is taken along', async () => {
    await openStages()
    await expect.element(bar('结果公示')).toBeVisible()
    const axis = chart().element()
    const box = axis.getBoundingClientRect()
    const wheel = (over: WheelEventInit) => {
      const event = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        clientX: box.right - 40,
        clientY: box.top + 80,
        ...over,
      })
      axis.dispatchEvent(event)
      return event.defaultPrevented
    }
    // turned as it is, it is the page that scrolls
    expect(wheel({ deltaY: -120 })).toBe(false)
    await expect.element(page.getByRole('button', { name: '显示全部' })).toBeDisabled()
    for (let turn = 0; turn < 3; turn += 1) {
      expect(wheel({ deltaY: -120, ctrlKey: true })).toBe(true)
      await new Promise((settled) => requestAnimationFrame(settled))
    }
    await expect.element(bar('结果公示')).toBeVisible()
    await expect
      .element(chart().getByRole('button', { name: '查看「材料填报」所在时段' }))
      .toBeVisible()
    // sideways it moves along, which is what brings the first days back
    for (let turn = 0; turn < 12; turn += 1) {
      wheel({ deltaX: -200 })
      await new Promise((settled) => requestAnimationFrame(settled))
    }
    await expect.element(bar('材料填报')).toBeVisible()
  })

  it('holds a stage of half a year beside one of an afternoon', async () => {
    await openStages({
      phases: [
        phaseOf(1, '预填报', on('2024-03-01 00:00'), { begun: true }),
        phaseOf(2, '提交审核', on('2024-09-01 00:00')),
        phaseOf(3, '名单抽查', on('2024-09-05 09:00')),
        phaseOf(4, '结果申诉', on('2024-09-05 18:00')),
        phaseOf(5, '归档', on('2024-09-14 18:00')),
      ],
    })
    await expect.element(bar('预填报')).toMatchTextContent('184 天')
    // the shortest of them can still be pressed
    const short = bar('名单抽查').element().getBoundingClientRect()
    expect(short.width).toBeGreaterThan(5)
    await expect.element(chart()).toMatchTextContent('9 小时')
    // where it is taken by its edge and not moved, it was only pressed
    ;(await drag(3, 0))()
    await expect.element(page.getByRole('heading', { name: '名单抽查' })).toBeVisible()
    // on the line over it, it is as wide as its name
    const line = page.getByTestId('stage-ruler').getByRole('button', { name: /^名单抽查，/ })
    expect(line.element().getBoundingClientRect().width).toBeGreaterThan(50)
  })

  it('is over as a whole once the round is archived', async () => {
    await openStages({
      batch: { status: 'archived' },
      phases: TERM.map((phase) => ({ ...phase, actualEntryAt: phase.plannedEntryAt })),
    })
    await expect.element(bar('结果公示')).toBeVisible()
    expect(page.getByRole('button', { name: '添加阶段' }).query()).toBeNull()
    expect(page.getByRole('button', { name: '进入下一阶段' }).query()).toBeNull()
    expect(document.querySelectorAll('[data-stage-edge]')).toHaveLength(0)
    await lineOf('审核整理').click()
    await expect.element(page.getByRole('switch', { name: '审核申报' })).toBeDisabled()
  })
})

describe('when a stage begins', () => {
  it('puts the end of the running one off, and what comes after along with it', async () => {
    const { last } = await openStages()
    await page.getByRole('button', { name: '调整结束时间' }).click()
    await expect
      .element(dialog())
      .toMatchTextContent('调整「材料填报」的结束时间「审核整理」同时开始')
    const key = dialog().getByRole('button', { name: '调整时间' })
    await expect.element(key).toBeDisabled()
    await dialog().getByRole('radio', { name: '2 天' }).click()
    await expect.element(row('审核整理')).toMatchTextContent(/3月6日 00:00.*3月8日 00:00/)
    // those behind keep their times until they are told to go along
    await expect.element(row('结果申诉')).toMatchTextContent('3月10日 09:00')
    expect(outcomes()[0]).toMatch(/^材料填报3月1日 08:004 天 16 小时.*6 天 16 小时$/)
    await dialog().getByRole('checkbox', { name: '之后的 3 个阶段一并顺延' }).click()
    await expect.element(row('结果公示')).toMatchTextContent(/3月14日 09:30.*3月16日 09:30/)
    await key.click()
    await expect.element(page.getByText('时间已调整')).toBeVisible()
    expect(last('arrangePhases')).toEqual({
      expected: 'arranged-1',
      phases: [
        { id: stageId(2), plannedEntryAt: on('2024-03-08 00:00') },
        { id: stageId(3), plannedEntryAt: on('2024-03-12 09:00') },
        { id: stageId(4), plannedEntryAt: on('2024-03-14 17:00') },
        { id: stageId(5), plannedEntryAt: on('2024-03-16 09:30') },
      ],
    })
    await expect.element(page.getByText('剩余 2 天 8 小时')).toBeVisible()
  })

  it('takes a day from the calendar and an hour typed beside it', async () => {
    const { last } = await openStages()
    await page.getByRole('button', { name: '调整「结果公示」的开始时间' }).click()
    await expect.element(dialog()).toMatchTextContent('中国标准时间（UTC+08:00）')
    await dialog()
      .getByRole('button', { name: /3月18日/ })
      .click()
    await dialog().getByLabelText('时间').fill('14:00')
    await expect.element(row('结果公示')).toMatchTextContent(/3月18日 14:00/)
    await dialog().getByRole('button', { name: '调整时间' }).click()
    await expect.element(page.getByText('时间已调整')).toBeVisible()
    expect(last('arrangePhases')).toMatchObject({
      phases: [{}, {}, {}, { id: stageId(5), plannedEntryAt: on('2024-03-18 14:00') }],
    })
  })

  it('takes no time that has passed, or that is out of order', async () => {
    const { sent } = await openStages()
    await page.getByRole('button', { name: '调整「结果申诉」的开始时间' }).click()
    const key = dialog().getByRole('button', { name: '调整时间' })
    const put = async (hour: string, day: RegExp) => {
      await dialog().getByRole('button', { name: day }).click()
      await dialog().getByLabelText('时间').fill(hour)
    }
    await put('00:00', /3月6日/)
    await expect
      .element(dialog().getByRole('alert'))
      .toMatchTextContent('开始时间应晚于「审核整理」的开始时间')
    await expect.element(key).toBeDisabled()
    await put('18:00', /3月12日/)
    await expect
      .element(dialog().getByRole('alert'))
      .toMatchTextContent('开始时间应早于「申诉处理」的开始时间 3月12日 17:00')
    await expect.element(key).toBeDisabled()
    // unless what is behind steps aside
    await dialog()
      .getByRole('checkbox', { name: /一并顺延/ })
      .click()
    await expect.element(key).toBeEnabled()
    await put('9 点', /3月11日/)
    await expect.element(dialog().getByRole('alert')).toBeVisible()
    await expect.element(key).toBeDisabled()
    // the days that are gone cannot be chosen at all
    await dialog().getByRole('button', { name: '取消' }).click()
    await page.getByRole('button', { name: '调整「审核整理」的开始时间' }).click()
    await expect.element(dialog().getByRole('button', { name: /3月4日/ })).toBeDisabled()
    await put('15:00', /3月5日/)
    await expect.element(dialog().getByRole('alert')).toMatchTextContent('开始时间应晚于当前时间')
    expect(sent).toEqual([])
  })

  it('asks before an edge that was dragged is moved', async () => {
    const { last } = await openStages()
    await expect.element(bar('结果申诉')).toBeVisible()
    const drop = await drag(3, 1)
    // where it is, while it is held
    await expect
      .element(page.getByRole('button', { name: '调整「结果申诉」的开始时间' }))
      .toMatchTextContent('3月11日 09:00')
    drop()
    await expect.element(row('结果申诉')).toMatchTextContent(/3月10日 09:00.*3月11日 09:00/)
    await dialog().getByRole('button', { name: '取消' }).click()
    // not moved after all
    await expect
      .element(page.getByRole('button', { name: '调整「结果申诉」的开始时间' }))
      .toMatchTextContent('3月10日 09:00')
    ;(await drag(3, -2))()
    await dialog().getByRole('button', { name: '调整时间' }).click()
    await expect.element(page.getByText('时间已调整')).toBeVisible()
    expect(last('arrangePhases')).toMatchObject({
      phases: [{}, { id: stageId(3), plannedEntryAt: on('2024-03-08 09:00') }, {}, {}],
    })
  })

  it('lets go of the times from one stage on', async () => {
    const { last } = await openStages({ at: stageId(4) })
    await page.getByRole('button', { name: '更多操作' }).click()
    await page.getByRole('menuitem', { name: '取消排期' }).click()
    await expect.element(dialog()).toMatchTextContent('取消「申诉处理」及之后 1 个阶段的排期')
    await expect.element(dialog()).toMatchTextContent('「结果申诉」将没有结束时间')
    await dialog().getByRole('button', { name: '取消排期' }).click()
    await expect.element(page.getByText('已取消排期')).toBeVisible()
    expect(last('arrangePhases')).toMatchObject({
      phases: [
        {},
        {},
        { id: stageId(4), plannedEntryAt: null },
        { id: stageId(5), plannedEntryAt: null },
      ],
    })
    // the first without a time takes one, and the one behind it waits for that
    await expect.element(page.getByRole('button', { name: '设定开始时间' })).toBeVisible()
    await lineOf('结果公示').click()
    await expect.element(page.getByText('请先设定「申诉处理」的时间')).toBeVisible()
    expect(page.getByRole('button', { name: '设定开始时间' }).query()).toBeNull()
  })

  it('keeps what was looked at when somebody else changed the plan', async () => {
    const { elsewhere, plan } = await openStages()
    await page.getByRole('button', { name: '调整「结果公示」的开始时间' }).click()
    await dialog().getByRole('radio', { name: '1 天' }).click()
    elsewhere((phases) =>
      phases.map((phase) =>
        phase.id === stageId(5) ? { ...phase, plannedEntryAt: on('2024-03-20 09:00') } : phase,
      ),
    )
    await dialog().getByRole('button', { name: '调整时间' }).click()
    // it is said, and what they wrote stands
    await expect.element(dialog().getByRole('alert')).toMatchTextContent('阶段安排已被他人更新')
    expect(plan().at(-1)!.plannedEntryAt).toBe(on('2024-03-20 09:00'))
  })
})

describe('the clock of the round', () => {
  const EASTERN: readonly PhaseDto[] = [
    phaseOf(1, '材料填报', on('2024-03-01 08:00', '-05:00'), { begun: true }),
    phaseOf(2, '审核整理', on('2024-03-09 09:00', '-05:00')),
    phaseOf(3, '结果公示', on('2024-03-12 09:00', '-04:00')),
  ]

  it('keeps the hour over the night the clocks change', async () => {
    const { last } = await openStages({
      phases: EASTERN,
      batch: { timezone: 'America/New_York' },
    })
    await page.getByRole('button', { name: '调整「审核整理」的开始时间' }).click()
    await dialog().getByRole('radio', { name: '2 天' }).click()
    await expect.element(row('审核整理')).toMatchTextContent('3月11日 09:00')
    await dialog().getByRole('button', { name: '调整时间' }).click()
    await expect.element(page.getByText('时间已调整')).toBeVisible()
    // an hour less has gone by
    expect(last('arrangePhases')).toMatchObject({
      phases: [{ plannedEntryAt: on('2024-03-11 09:00', '-04:00') }, {}],
    })
  })

  it('says which hour is taken for one that the clock leaves out', async () => {
    await openStages({ phases: EASTERN, batch: { timezone: 'America/New_York' } })
    await page.getByRole('button', { name: '调整「审核整理」的开始时间' }).click()
    await dialog()
      .getByRole('button', { name: /3月10日/ })
      .click()
    await dialog().getByLabelText('时间').fill('02:30')
    await expect.element(dialog()).toMatchTextContent('因夏令时调整并不存在')
    await expect.element(row('审核整理')).toMatchTextContent('3月10日 03:00')
  })

  it('refuses to place anything on a clock it cannot read', async () => {
    await openStages({ batch: { timezone: 'Mars/Olympus' } })
    await page.getByRole('button', { name: '调整结束时间' }).click()
    await expect.element(dialog().getByRole('alert')).toBeVisible()
    await expect.element(dialog().getByRole('button', { name: '调整时间' })).toBeDisabled()
  })
})

describe('which stages there are', () => {
  const add = async (name: string, behind?: string) => {
    await page.getByRole('button', { name: '添加阶段' }).click()
    await dialog()
      .getByRole('textbox', { name: /^阶段名称/ })
      .fill(name)
    if (behind !== undefined) await dialog().getByLabelText('位置').selectOptions(behind)
  }

  it('adds one at the end, which has no time yet', async () => {
    const { last } = await openStages()
    await add('归档')
    await dialog().getByRole('button', { name: '添加', exact: true }).click()
    await expect.element(page.getByText('已添加「归档」')).toBeVisible()
    expect(last('arrangePhases')).toMatchObject({
      phases: [
        {},
        {},
        {},
        {},
        { add: { displayName: '归档', permissionProfile: [] }, plannedEntryAt: null },
      ],
    })
    await expect
      .element(page.getByRole('button', { name: '调整「归档」的开始时间' }))
      .toMatchTextContent('设定时间')
  })

  it('slips one in behind another, and those behind step aside', async () => {
    const { last } = await openStages()
    await add('补充填报', '「审核整理」之后')
    await expect.element(dialog()).toMatchTextContent('「结果申诉」等 3 个阶段顺延 2 天')
    await dialog().getByRole('button', { name: '增加一天' }).click()
    await expect.element(dialog()).toMatchTextContent('3月10日 09:00')
    await expect.element(dialog()).toMatchTextContent('3月13日 09:00')
    // what it opens may be copied from a template
    await dialog().getByRole('radio', { name: '补充填报' }).click()
    await dialog().getByRole('button', { name: '添加', exact: true }).click()
    await expect.element(page.getByText('已添加「补充填报」')).toBeVisible()
    expect(last('arrangePhases')).toMatchObject({
      phases: [
        { id: stageId(2), plannedEntryAt: on('2024-03-06 00:00') },
        {
          add: {
            displayName: '补充填报',
            description: '材料不全的参评人补充提交。',
            permissionProfile: TEMPLATES[1]!.phases[0]!.permissionProfile,
          },
          plannedEntryAt: on('2024-03-10 09:00'),
        },
        { id: stageId(3), plannedEntryAt: on('2024-03-13 09:00') },
        { id: stageId(4), plannedEntryAt: on('2024-03-15 17:00') },
        { id: stageId(5), plannedEntryAt: on('2024-03-17 09:30') },
      ],
    })
  })

  it('takes one away, and says what becomes of the one before it', async () => {
    const { last } = await openStages({ at: stageId(3) })
    await page.getByRole('button', { name: '更多操作' }).click()
    await page.getByRole('menuitem', { name: '删除阶段' }).click()
    await expect.element(dialog()).toMatchTextContent('删除「结果申诉」')
    await expect.element(dialog()).toMatchTextContent('「审核整理」')
    await dialog().getByRole('button', { name: '删除阶段' }).click()
    await expect.element(page.getByText('已删除「结果申诉」')).toBeVisible()
    expect(last('arrangePhases')).toMatchObject({
      phases: [{ id: stageId(2) }, { id: stageId(4) }, { id: stageId(5) }],
    })
    // the page is back on all of them
    await expect.element(page.getByRole('heading', { name: '全部阶段' })).toBeVisible()
    await expect.poll(addressStage).toBe('')
  })

  it('puts two of them in another order, each as long as it was', async () => {
    const { last } = await openStages({ at: stageId(3) })
    await page.getByRole('button', { name: '更多操作' }).click()
    await page.getByRole('menuitem', { name: '下移' }).click()
    await expect.element(row('申诉处理')).toMatchTextContent('3月10日 09:00')
    await expect.element(row('结果申诉')).toMatchTextContent('3月12日 01:30')
    await dialog().getByRole('button', { name: '调整顺序' }).click()
    await expect.element(page.getByText('顺序已调整')).toBeVisible()
    expect(last('arrangePhases')).toMatchObject({
      phases: [
        { id: stageId(2) },
        { id: stageId(4), plannedEntryAt: on('2024-03-10 09:00') },
        { id: stageId(3), plannedEntryAt: on('2024-03-12 01:30') },
        { id: stageId(5), plannedEntryAt: on('2024-03-14 09:30') },
      ],
    })
  })

  it('begins a round that has none from a template, or with one stage', async () => {
    const { last } = await openStages({ phases: [], batch: { status: 'draft' } })
    await expect.element(page.getByText('尚未添加阶段')).toBeVisible()
    await page.getByRole('button', { name: '应用「学期综合素质测评」' }).click()
    await expect.element(page.getByText('已应用时间线模板')).toBeVisible()
    expect(last('putPhases')).toEqual({ fromTemplateId: TEMPLATES[0]!.id })
    // once there are stages a whole timeline is not offered over them
    await expect.element(lineOf('材料填报')).toBeVisible()
    expect(page.getByRole('button', { name: '应用「学期综合素质测评」' }).query()).toBeNull()
  })

  it('keeps a name of any length within its line', async () => {
    const long = '学院综合素质测评材料集中填报与辅导员初审并行阶段（含补交与更正）'
    await openStages({
      phases: TERM.map((phase, index) => (index === 1 ? { ...phase, displayName: long } : phase)),
    })
    await expect.element(bar(long)).toBeVisible()
    const { scrollWidth, clientWidth } = document.documentElement
    expect(scrollWidth).toBe(clientWidth)
    await lineOf(long).click()
    await expect.element(page.getByRole('heading', { name: long })).toBeVisible()
    expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth)
  })
})

describe('entering the next stage', () => {
  it('says what ends and what opens, and asks why it comes early', async () => {
    const { last } = await openStages()
    await page.getByRole('button', { name: '进入下一阶段' }).click()
    await expect.element(dialog()).toMatchTextContent('原定 3月6日 00:00 开始，提前 8 小时 20 分')
    await expect.element(dialog()).toMatchTextContent(/开放.*审核申报、提请复核/)
    await expect.element(dialog()).toMatchTextContent(/关闭.*新建申报/)
    const key = dialog().getByRole('button', { name: '进入「审核整理」' })
    await expect.element(key).toBeDisabled()
    await dialog()
      .getByRole('textbox', { name: /^提前进入的原因/ })
      .fill('材料已全部提交')
    await key.click()
    await expect.element(page.getByText('已进入「审核整理」')).toBeVisible()
    expect(last('advancePhase')).toEqual({
      to: stageId(2),
      force: true,
      reason: '材料已全部提交',
    })
  })

  it('is not offered early to somebody who may not', async () => {
    await openStages({ forces: false })
    await page.getByRole('button', { name: '进入下一阶段' }).click()
    await expect.element(dialog()).toMatchTextContent('强制切换阶段')
    await expect.element(dialog().getByRole('button', { name: '进入「审核整理」' })).toBeDisabled()
  })

  it('needs no reason for one that has no time', async () => {
    const { last } = await openStages({
      phases: [TERM[0]!, phaseOf(2, '审核整理', null, { entryNote: '材料收齐后开始' })],
    })
    await page.getByRole('button', { name: '进入下一阶段' }).click()
    await dialog().getByRole('button', { name: '进入「审核整理」' }).click()
    await expect.element(page.getByText('已进入「审核整理」')).toBeVisible()
    expect(last('advancePhase')).toEqual({ to: stageId(2) })
  })
})
