import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { commands, page, userEvent } from 'vitest/browser'
import { clearsTheBar, scrollerIn } from './support/bar.tsx'
import { DEFAULT_VIEWPORT } from './support/claims-pages.tsx'
import { addressNow, apiError } from './support/screen.tsx'
import {
  AWARDS,
  CLASS_1,
  COPY,
  NETWORK,
  openStatistics,
  participantId,
  reviewerOf,
  reviewsOf,
  SOFTWARE,
  statisticsBatch,
  type StatisticsScene,
} from './support/statistics-scene.tsx'

// The statistics of a round: whose they are and what they are read of, how a
// line of a quota is moved along the scores, what each question does to who
// gets a place, and how the reviews went.

vi.mock('@qualy/ui/download', async (original) => ({
  ...(await original<object>()),
  downloadFile: vi.fn(),
}))

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

const open = async (at = '', scene: StatisticsScene = {}, width = 1440, height = 1200) => {
  await page.viewport(width, height)
  const rendered = await openStatistics({ ...scene, at })
  await expect.element(page.getByRole('heading', { name: '统计', level: 1 })).toBeVisible()
  return rendered
}
const said = () => new URL(addressNow(), 'http://here').searchParams
const line = () => page.getByRole('slider', { name: '名额' })
const part = (name: string) => page.getByRole('region', { name, exact: true })
const tab = (name: string) => page.getByRole('tab', { name, exact: true })

describe('the scores of a round', () => {
  it('say how the totals lie, and where the line of the quota falls among them', async () => {
    const { last } = await open()
    const spread = part('总分分布')
    await expect.element(spread).toMatchTextContent('100 人')
    await expect.element(spread).toMatchTextContent('平均分69.80')
    await expect.element(spread).toMatchTextContent('分数范围50.00 至 89.60')
    // a fifth of a hundred: the twentieth from the top has 82.00, and the next 81.60
    await expect.element(line()).toMatchTextContent('分数线 82.00')
    await expect.element(line()).toHaveAttribute('aria-valuetext', '分数线 82.00，前 20.0%')
    await expect.element(spread).toMatchTextContent('次位分差0.40')
    await expect.element(page.getByRole('group', { name: '临界人数' })).toMatchTextContent('3 人')
    expect(last('groups')).toEqual({ share: '20' })
    // the axis is as wide as the page and nothing of it is beyond its edge
    expect(document.documentElement.scrollWidth).toBe(1440)
  })

  it('follow the line at once as it is moved by the keys, and the rest of the page after it', async () => {
    const { asked, last } = await open()
    await expect.element(line()).toBeVisible()
    line().element().focus()
    await userEvent.keyboard('{ArrowLeft}')
    // a hundredth of the people more, which the page itself can tell
    await expect.element(line()).toMatchTextContent('分数线 81.60')
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}')
    await expect.element(line()).toMatchTextContent('分数线 80.80')
    await expect.poll(() => said().get('top')).toBe('23%')
    await expect.poll(() => last('groups')).toEqual({ share: '23' })
    await expect.poll(() => last('units')).toMatchObject({ share: '23' })
    // only where it came to rest was the server asked about
    expect(
      new Set(asked.flatMap(({ read, query }) => (read === 'groups' ? [query.share] : []))),
    ).toEqual(new Set(['20', '23']))
    await expect.element(part('分组')).toMatchTextContent('前 23 名中变动的比例')
  })

  it('are pulled along by hand, to a whole per cent of the people', async () => {
    await open()
    await expect.element(line()).toBeVisible()
    const chart = page.getByRole('img', { name: /^100 人的总分分布/ }).element()
    const box = chart.getBoundingClientRect()
    const press = (type: string, x: number, buttons: number) =>
      chart.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          clientX: x,
          clientY: box.top + 20,
          button: 0,
          buttons,
          pointerId: 1,
        }),
      )
    press('pointerdown', box.left + box.width / 2, 1)
    // from 50 to 90 along it: the middle is 70, and half of them have it or more
    await expect.element(line()).toHaveAttribute('aria-valuenow', '50')
    press('pointermove', box.left + box.width * 0.75, 1)
    await expect.element(line()).toHaveAttribute('aria-valuenow', '25')
    press('pointerup', box.left + box.width * 0.75, 0)
    // let go of, it stays where it is
    press('pointermove', box.left + 10, 0)
    await expect.element(line()).toHaveAttribute('aria-valuenow', '25')
  })

  it('count places as a number of people where somebody has one', async () => {
    const { last } = await open()
    await page.getByRole('radio', { name: '按人数' }).click()
    const places = page.getByRole('textbox', { name: '名额' })
    await expect.element(places).toHaveValue('20')
    await places.fill('7')
    await expect.element(line()).toMatchTextContent('分数线 87.20')
    await expect.poll(() => said().get('top')).toBe('7')
    await expect.poll(() => last('groups')).toEqual({ places: '7' })
    // one place at a time by the keys then
    line().element().focus()
    await userEvent.keyboard('{ArrowRight}')
    await expect.element(line()).toHaveAttribute('aria-valuenow', '6')
    // what cannot be a number of places leaves it as it was
    await places.fill('')
    await expect.element(line()).toHaveAttribute('aria-valuenow', '6')
  })

  it('list who stands close to the line, which leads to them for whoever opens accounts', async () => {
    const { last } = await open()
    await page.getByRole('textbox', { name: '临界范围' }).fill('1')
    await expect.element(page.getByRole('group', { name: '临界人数' })).toMatchTextContent('5 人')
    await page.getByRole('button', { name: '查看名单' }).click()
    const list = page.getByRole('list', { name: '临界人员' })
    await expect.poll(() => list.getByRole('listitem').elements().length).toBe(5)
    expect(last('near')).toMatchObject({ share: '20', within: '1.00', page: '1' })
    await expect.element(list.getByRole('listitem').first()).toMatchTextContent('82.80+0.80')
    await expect.element(list.getByRole('listitem').last()).toMatchTextContent('81.20−0.80')
    await list.getByRole('link', { name: '参评人82' }).click()
    await expect.element(page.getByRole('heading', { name: '参评名单' })).toBeVisible()
    expect(said().get('participant')).toBe(participantId(82))
  })

  it('name nobody by a link where the reader opens no account', async () => {
    const batch = statisticsBatch()
    await open('', {
      batch: {
        ...batch,
        capabilities: {
          ...batch.capabilities,
          manage: false,
          readAll: false,
          redetermine: false,
          record: false,
          statistics: true,
        },
      },
    })
    await page.getByRole('button', { name: '查看名单' }).click()
    await expect.element(page.getByText('参评人80')).toBeVisible()
    expect(page.getByRole('dialog').getByRole('link').elements()).toHaveLength(0)
  })

  it('tell what each group weighs and what it does, each with those inside it', async () => {
    await open()
    const groups = part('分组')
    await expect
      .element(groups.getByRole('img').first())
      .toHaveAttribute('aria-label', '学业表现 90%, 文体表现 10%')
    // the marks make four parts of five of all the difference there is
    await expect
      .element(groups.getByRole('img').last())
      .toHaveAttribute('aria-label', '学业表现 80%, 文体表现 20%')
    const inner = groups.getByRole('row', { name: /竞赛与科研/ })
    await expect.element(inner).toBeVisible()
    await groups.getByRole('button', { name: '文体表现' }).click()
    await expect.element(inner).not.toBeInTheDocument()
    await expect
      .element(groups.getByRole('button', { name: '文体表现' }))
      .toHaveAttribute('aria-expanded', 'false')
  })

  it('compare the units of one kind, and are of one of them once that is asked for', async () => {
    const { last } = await open()
    const units = part('单位')
    await expect.element(units.getByRole('radio', { name: '专业' })).toBeChecked()
    // the higher forty of a hundred are all in the one major
    await expect.element(units.getByRole('row').nth(1)).toMatchTextContent(/网络工程.*20 人50%/)
    await expect.element(units.getByRole('row').nth(2)).toMatchTextContent(/软件工程.*0 人0%/)
    await units.getByRole('radio', { name: '班级' }).click()
    await expect.poll(() => units.getByRole('row').elements().length).toBe(4)
    await units.getByRole('button', { name: '网工 3 班' }).click()
    // a press says what can be looked at of it, and moves nothing by itself
    const card = page.getByRole('dialog', { name: '网工 3 班' })
    await expect.element(card).toMatchTextContent('40 人')
    expect(said().get('units')).toBeNull()
    await card.getByRole('button', { name: '只统计该单位' }).click()
    // one class is all there is of its major, and is what was chosen
    await expect.poll(() => said().get('units')).toBe(NETWORK)
    await expect.poll(() => last('spread')).toEqual({ unitIds: [NETWORK] })
    await expect.element(part('总分分布')).toMatchTextContent('40 人')
    // people of one unit alone have nothing to be compared by
    await expect.element(units).not.toBeInTheDocument()
    // whose they are now stays in sight, and so does the way back
    const strip = page.getByTestId('scope-strip')
    await expect.element(strip).toMatchTextContent('统计范围网络工程40 人')
    await strip.getByRole('button', { name: '恢复全部' }).click()
    await expect.poll(() => said().get('units')).toBeNull()
    await expect.element(strip).not.toBeInTheDocument()
  })
})

it('scroll clear of the bar at the foot of a phone, down to the end of the page', async () => {
  await open('', {}, 390, 700)
  const shell = page.getByTestId('page-shell').element()
  await expect.poll(() => scrollerIn(shell).scrollHeight).toBeGreaterThan(900)
  await clearsTheBar(shell, () => scrollerIn(shell).firstElementChild!)
})

it('say as of when they are for as long as another side of them is on its way', async () => {
  // the sides that come later never do: what stands over them stays where it is
  await open('', { stubs: { getItemStatistics: () => Effect.never } }, 390, 844)
  const since = page.getByTestId('statistics-as-of')
  await expect.element(since).toMatchTextContent(/数据截止 .*\d/)
  const said = since.element().textContent
  const tabs = () => page.getByRole('tablist').first().element().getBoundingClientRect().top
  const at = tabs()
  await page.getByRole('tab', { name: '项目' }).click()
  await expect
    .element(page.getByRole('tab', { name: '项目' }))
    .toHaveAttribute('aria-selected', 'true')
  await new Promise((resolve) => setTimeout(resolve, 80))
  expect(since.element().textContent).toBe(said)
  expect(tabs()).toBe(at)
})

describe('whose statistics they are', () => {
  it('are chosen by units, a branch at once, and said beside the date', async () => {
    const { last } = await open()
    const key = page.getByTestId('statistics-scope')
    await expect.element(key).toMatchTextContent('全部参评人')
    await key.click()
    await page.getByRole('checkbox', { name: /软件 1 班/ }).click()
    await expect.element(page.getByRole('checkbox', { name: /软件工程/ })).toBePartiallyChecked()
    await expect.element(key).toMatchTextContent('软件 1 班')
    await page.getByRole('checkbox', { name: /网工 3 班/ }).click()
    await expect.element(page.getByText('已选 2 个单位，60 人')).toBeVisible()
    await expect.element(key).toMatchTextContent('2 个单位')
    await expect.element(page.getByText('软件 1 班、网络工程')).toBeVisible()
    expect(said().get('units')).toBe([CLASS_1, NETWORK].join(','))
    await expect.poll(() => last('spread')).toEqual({ unitIds: [CLASS_1, NETWORK] })
    // everything ticked is everybody, and nothing is chosen any more
    await page.getByRole('checkbox', { name: /软件工程/ }).click()
    await expect.element(key).toMatchTextContent('全部参评人')
    expect(said().get('units')).toBeNull()
  })

  it('are found by name, and one of them alone in one press', async () => {
    await open(`?units=${SOFTWARE}`)
    const key = page.getByTestId('statistics-scope')
    await expect.element(key).toMatchTextContent('软件工程')
    await key.click()
    await page.getByRole('searchbox', { name: '搜索单位' }).fill('网工')
    await expect.poll(() => page.getByRole('checkbox').elements().length).toBe(1)
    await page.getByRole('button', { name: '仅看网工 3 班' }).click({ force: true })
    await expect.poll(() => said().get('units')).toBe(NETWORK)
    await page.getByRole('button', { name: '清除选择' }).click()
    await expect.poll(() => said().get('units')).toBeNull()
  })

  it('are called by what they are of for whoever is told of a part of the round', async () => {
    await open('', { frame: { whole: false } })
    await expect.element(page.getByTestId('statistics-scope')).toMatchTextContent('全部管辖范围')
  })

  it('are of nobody where nobody stands at what was chosen, which can be put back', async () => {
    const away = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const { last } = await open(`?units=${away}`)
    const key = page.getByTestId('statistics-scope')
    await expect.element(key).toMatchTextContent('所选单位')
    await expect.element(page.getByRole('heading', { name: '统计范围内没有参评人' })).toBeVisible()
    await expect.element(page.getByTestId('statistics-export')).toBeDisabled()
    expect(last('spread')).toEqual({ unitIds: [away] })
    await key.click()
    await page.getByRole('button', { name: '清除选择' }).click()
    await expect.element(key).toMatchTextContent('全部参评人')
    await expect.element(part('总分分布')).toMatchTextContent('100 人')
  })

  it('are not of more units than an address can name, which is said', async () => {
    const id = (n: number) => `bbbbbbbb-bbbb-4bbb-8bbb-${String(n).padStart(12, '0')}`
    // a hundred and one majors of two classes each, and one class of each of the first hundred
    const majors = Array.from({ length: 101 }, (_, n) => n)
    const one = { typeId: 'kind', many: 1 }
    const units = majors.flatMap((n) => [
      { ...one, id: id(n * 3), parentId: null, name: `专业 ${String(n)}`, many: 0, within: 2 },
      { ...one, id: id(n * 3 + 1), parentId: id(n * 3), name: `甲班 ${String(n)}`, within: 1 },
      { ...one, id: id(n * 3 + 2), parentId: id(n * 3), name: `乙班 ${String(n)}`, within: 1 },
    ])
    const chosen = majors.slice(0, 100).map((n) => id(n * 3 + 1))
    await open(`?units=${chosen.join(',')}`, { frame: { units, people: 202 } })
    const key = page.getByTestId('statistics-scope')
    await expect.element(key).toMatchTextContent('100 个单位')
    await key.click()
    await page.getByRole('button', { name: '展开专业 100' }).click()
    await page.getByRole('checkbox', { name: /甲班 100/ }).click()
    await expect.element(page.getByText('最多选择 100 个单位')).toBeVisible()
    expect(said().get('units')!.split(',')).toEqual(chosen)
    // a branch whole is one unit, whatever is below it
    await page.getByRole('checkbox', { name: /乙班 0/ }).click()
    await expect.poll(() => said().get('units')!.split(',')[0]).toBe(id(0))
  })

  it('are found among two thousand units, which open one by one', async () => {
    const id = (n: number) => `cccccccc-cccc-4ccc-8ccc-${String(n).padStart(12, '0')}`
    const colleges = Array.from({ length: 20 }, (_, n) => n)
    const units = colleges.flatMap((c) => [
      { id: id(c * 1000), name: `学院 ${String(c)}`, parentId: null, typeId: 'a', within: 100 },
      ...Array.from({ length: 100 }, (_, k) => ({
        ...{ id: id(c * 1000 + k + 1), name: `班级 ${String(c)}-${String(k)}`, typeId: 'b' },
        ...{ parentId: id(c * 1000), within: 1 },
      })),
    ])
    await open(`?units=${id(3043)}`, {
      frame: { units: units.map((one) => ({ ...one, many: 0 })), people: 2000 },
    })
    const key = page.getByTestId('statistics-scope')
    await expect.element(key).toMatchTextContent('班级 3-42')
    await key.click()
    const boxes = () => page.getByRole('checkbox').elements().length
    // everybody, the colleges, and the classes of the one that has what was chosen
    await expect.poll(boxes).toBe(121)
    await expect.element(page.getByRole('checkbox', { name: /^班级 3-42/ })).toBeChecked()
    await page.getByRole('button', { name: '展开学院 5' }).click()
    await expect.poll(boxes).toBe(221)
    // letting go of what was chosen folds nothing away under the hand
    await page.getByRole('checkbox', { name: /^班级 3-42/ }).click()
    await expect.element(key).toMatchTextContent('全部参评人')
    expect(boxes()).toBe(221)
    await page.getByRole('button', { name: '收起学院 3' }).click()
    await expect.poll(boxes).toBe(121)
    // a few words find sixty of them, and say how many more there are
    await page.getByRole('searchbox', { name: '搜索单位' }).fill('班级 5-')
    await expect.poll(boxes).toBe(60)
    await expect.element(page.getByText('另有 40 个单位未列出，请继续输入名称')).toBeVisible()
    await page.getByRole('searchbox', { name: '搜索单位' }).fill('班级 5-42')
    await expect.poll(boxes).toBe(1)
    await page.getByRole('checkbox', { name: /^班级 5-42/ }).click()
    await expect.poll(() => said().get('units')).toBe(id(5043))
  })

  it('say so where the round has nobody in it at all', async () => {
    await open('', { frame: { people: 0, units: [] } })
    await expect.element(page.getByRole('heading', { name: '暂无参评人' })).toBeVisible()
  })
})

describe('what they are read of', () => {
  it('is a copy of the round where somebody chooses one, and never for the reviews', async () => {
    const { last } = await open()
    await page.getByTestId('statistics-source').click()
    await page.getByRole('menuitem', { name: /第一次公示/ }).click()
    await expect.poll(() => said().get('of')).toBe(COPY)
    await expect.poll(() => last('spread')).toEqual({ source: COPY })
    // everybody had a point less when it was taken
    await expect.element(line()).toMatchTextContent('分数线 81.00')
    await tab('审核').click()
    await expect.element(page.getByText('审核环节').first()).toBeVisible()
    expect(page.getByTestId('statistics-source').elements()).toHaveLength(0)
    expect(last('reviews')).toEqual({})
    await tab('项目').click()
    await expect.poll(() => last('items')).toEqual({ source: COPY, share: '20' })
  })

  it('is the round again once the copy is taken back, which is said once', async () => {
    // as long after it was asked as a server takes to answer
    const gone = Effect.andThen(
      Effect.sleep(50),
      Effect.fail(apiError('ASSESSMENT_KEPT_ROUND_NOT_FOUND')),
    )
    const { last } = await open(`?of=${COPY}&top=30%`, {
      refused: ({ source }) => (source === undefined ? null : gone),
    })
    await expect.element(page.getByText('所选数据已不可用，已改为显示实时数据')).toBeVisible()
    await expect.poll(() => said().get('of')).toBeNull()
    // whatever else the page was told stays, and it is of the round as it is now
    expect(said().get('top')).toBe('30%')
    await expect.element(line()).toMatchTextContent('分数线 78.00')
    expect(last('spread')).toEqual({})
    expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(1)
  })

  it('is waited for while everybody is being scored', async () => {
    let ready = false
    await open('', {
      stubs: {
        getScoreSpread: () =>
          Effect.succeed({
            asOf: new Date().toISOString(),
            ready,
            missing: ready ? 2 : 0,
            totals: ready ? [7000] : [],
            people: ready ? [3] : [],
          }),
      },
    })
    await expect.element(page.getByText('正在计算成绩')).toBeVisible()
    ready = true
    await expect.element(line()).toMatchTextContent('分数线 70.00')
    await expect.element(page.getByText(/^有 2 人的成绩暂时无法计算/)).toBeVisible()
  })

  it('says how many cannot be told of, where that is everybody', async () => {
    await open('', {
      stubs: {
        getScoreSpread: () =>
          Effect.succeed({
            asOf: new Date().toISOString(),
            ready: true,
            missing: 100,
            totals: [],
            people: [],
          }),
        getGroupStatistics: () => Effect.succeed({ places: 0, groups: [] }),
        listUnitStatistics: () =>
          Effect.succeed({
            ...{ items: [], total: 0, page: 1, pageSize: 40, places: 0, levels: [], level: null },
            ...{ from: 0, to: 0, between: null, expected: null },
          }),
      },
    })
    await expect.element(page.getByText(/^有 100 人的成绩暂时无法计算/)).toBeVisible()
    // there is no line to draw among nobody
    expect(line().elements()).toHaveLength(0)
    await expect.element(page.getByRole('heading', { name: '分组' })).not.toBeInTheDocument()
  })

  it('is nothing before the round has begun', async () => {
    const { asked } = await open('', { batch: statisticsBatch({ status: 'draft' }) })
    await expect.element(page.getByText('批次尚未开始')).toBeVisible()
    expect(asked.filter(({ read }) => read === 'units')).toHaveLength(0)
  })

  it('is not told to whoever was not given it', async () => {
    const batch = statisticsBatch()
    await page.viewport(1440, 900)
    await openStatistics({
      batch: {
        ...batch,
        capabilities: { ...batch.capabilities, manage: false, readAll: true, statistics: false },
      },
    })
    await expect.element(page.getByText('您无法查看本批次的统计')).toBeVisible()
  })
})

describe('the questions of a round', () => {
  const names = () =>
    page
      .getByRole('table', { name: '项目' })
      .getByRole('rowheader')
      .elements()
      .map((head) => head.textContent)

  it('stand by what they take and what they do, in the order somebody asks for', async () => {
    await open('?tab=items')
    await expect.poll(names).toEqual(['学科竞赛', '学业成绩'])
    const awards = page.getByRole('row', { name: /学科竞赛/ })
    await expect.element(awards).toMatchTextContent(/240.*99%95%1 天 16 小时4\.00/)
    // recorded by the office, and so never passed or refused by anybody
    await expect
      .element(page.getByRole('row', { name: /学业成绩/ }))
      .toMatchTextContent(/100%65\.84$/)
    await page.getByRole('radio', { name: '按影响' }).click()
    await page.getByRole('radio', { name: '方差贡献率' }).click()
    await expect.poll(names).toEqual(['学业成绩', '学科竞赛'])
    await expect.element(page.getByText('1 个项目无人得分')).toBeVisible()
    await expect.element(page.getByText('科研成果')).toBeVisible()
  })

  it('are those of one group, and lead to their claims with the way back', async () => {
    await open(`?tab=items&units=${SOFTWARE}`)
    await page.getByRole('button', { name: /^分组，/ }).click()
    await page.getByRole('menuitem', { name: '文体表现' }).click()
    await expect.poll(names).toEqual(['学科竞赛'])
    await page.getByRole('link', { name: '学科竞赛' }).click()
    await expect.element(page.getByRole('heading', { name: '申报记录' })).toBeVisible()
    expect(said().get('item')).toBe(AWARDS)
    expect(said().get('from')).toBe('statistics')
    expect(new URLSearchParams(said().get('back')!).get('units')).toBe(SOFTWARE)
  })

  it('begin at the one somebody came for, until they look at a group of them', async () => {
    await open(`?tab=items&item=${AWARDS}`)
    const awards = page.getByRole('row', { name: /学科竞赛/ })
    await expect.element(awards).toHaveAttribute('aria-current', 'true')
    await expect.element(awards).toBeInViewport()
    await page.getByRole('button', { name: /^分组，/ }).click()
    await page.getByRole('menuitem', { name: '文体表现' }).click()
    await expect.poll(names).toEqual(['学科竞赛'])
    await expect.element(awards).not.toHaveAttribute('aria-current')
    expect(said().has('item')).toBe(false)
    expect(said().get('group')).not.toBeNull()
  })

  it('go on to that one before the eyes of its reader, who is left alone once they move', async () => {
    await commands.emulateMedia({ reducedMotion: 'no-preference' })
    const going = vi.spyOn(Element.prototype, 'scrollIntoView')
    const toTheLine = () =>
      going.mock.calls.filter((_, at) =>
        (going.mock.contexts[at] as Element).hasAttribute('aria-current'),
      )
    try {
      await open(`?tab=items&item=${AWARDS}`)
      await expect.poll(toTheLine).toEqual([[{ block: 'center', behavior: 'smooth' }]])
      // whoever is on their way by themselves is not taken anywhere
      const own = setInterval(() => window.dispatchEvent(new WheelEvent('wheel')), 10)
      going.mockClear()
      await open(`?tab=items&item=${AWARDS}`)
      await expect.poll(names).toHaveLength(2)
      // longer than the page is seen as it begins
      await new Promise((resolve) => setTimeout(resolve, 260))
      clearInterval(own)
      expect(toTheLine()).toEqual([])
    } finally {
      going.mockRestore()
      await commands.emulateMedia({ reducedMotion: 'reduce' })
    }
  })

  it('are all there where an address names a group there is not', async () => {
    await open('?tab=items&group=nowhere')
    await expect.poll(names).toEqual(['学科竞赛', '学业成绩'])
  })
})

describe('the reviews of a round', () => {
  it('say how far they have got, when they are likely done, and that this is too late', async () => {
    const { last } = await open(`?tab=reviews&units=${CLASS_1}`)
    const progress = part('审核进度')
    await expect.element(progress).toMatchTextContent('待审核90 条')
    await expect.element(progress).toMatchTextContent('待参评人处理6 条')
    await expect.element(progress).toMatchTextContent('近三日日均审结40 条')
    await expect.element(progress).toMatchTextContent('审结用时中位数1 天 15 小时')
    await expect
      .element(page.getByText('按近三日的速度，审核阶段结束前无法全部审结。'))
      .toBeVisible()
    await expect.element(progress).toMatchTextContent('材料审核')
    await expect.element(progress).toMatchTextContent('浅色为按近三日的速度推算')
    expect(last('reviews')).toEqual({ unitIds: [CLASS_1] })
  })

  it('say when all of it was done, once it is', async () => {
    const { flow } = reviewsOf()
    await open('?tab=reviews', {
      reviews: {
        flow: {
          ...flow!,
          ahead: [],
          now: { passed: 190, refused: 10, reviewing: 0, waiting: 0 },
          clearedAt: null,
          concludedAt: flow!.columns[4]!.at,
        },
      },
    })
    const progress = part('审核进度')
    await expect.element(progress).toMatchTextContent('已审结200 条')
    await expect.element(progress).toMatchTextContent('通过率95.0%')
    expect(page.getByText(/无法全部审结/).elements()).toHaveLength(0)
  })

  it('tell each step by its name, or by whom it asks where it has none', async () => {
    await open('?tab=reviews')
    const steps = page.getByRole('table', { name: '审核环节' })
    await expect
      .element(steps.getByRole('row', { name: /班级审核/ }))
      .toMatchTextContent(/常规审核88.*1 天 15 小时2 天 18 小时18090\.0%/)
    await expect.element(steps.getByRole('row', { name: /辅导员、学工办/ })).toBeVisible()
  })

  it('name only the reviewers chance does not explain, and lead to what they did', async () => {
    const { last } = await open('?tab=reviews')
    const reviewers = part('审核人的通过率')
    await expect.element(reviewers).toMatchTextContent('1 人超出控制限')
    await expect.element(reviewers).toMatchTextContent('已审核不足 20 条的 1 人不参与比较')
    // nobody of too few claims stands on the chart
    await expect
      .poll(() => reviewers.getByRole('button', { name: /已审核/ }).elements().length)
      .toBe(4)
    await reviewers.getByRole('button', { name: /^严格 ?网工 3 班/ }).click()
    const card = page.getByTestId('reviewer')
    await expect.element(card).toMatchTextContent('通过率50.0%预期通过率90.0%偏差−40.0 个百分点')
    await card.getByRole('link', { name: '查看审核记录' }).click()
    await expect.element(page.getByRole('heading', { name: '申报记录' })).toBeVisible()
    expect(said().get('view')).toBe('acts')
    expect(JSON.parse(said().get('f')!)).toEqual({ by: [reviewerOf(4).userId] })
    expect(last('reviewers')).toEqual({ step: 'normal:班级审核' })
  })

  it('are compared at another step, and as a table', async () => {
    const { last } = await open('?tab=reviews')
    const reviewers = part('审核人的通过率')
    await reviewers.getByRole('radio', { name: '列表' }).click()
    const rows = reviewers.getByRole('row')
    await expect.poll(() => rows.elements().length).toBe(5)
    // outside of the limits first, and then by how many they judged
    await expect.element(rows.nth(1)).toMatchTextContent('严格')
    await expect.element(rows.nth(2)).toMatchTextContent('审核人3')
    await reviewers.getByRole('radio', { name: '辅导员、学工办' }).click()
    await expect.poll(() => last('reviewers')).toEqual({ step: 'escalation:' })
    // a name there leads to what they did, as it does wherever one stands on the page
    await reviewers.getByRole('radio', { name: '班级审核' }).click()
    await reviewers.getByRole('link', { name: '审核人3' }).click()
    await expect.element(page.getByRole('heading', { name: '申报记录' })).toBeVisible()
    expect(JSON.parse(said().get('f')!)).toEqual({ by: [reviewerOf(3).userId] })
  })

  it('compare nobody where there is only one to be compared', async () => {
    await open('?tab=reviews', { reviewers: [reviewerOf(1)] })
    await expect.element(page.getByText('仅一名审核人，不作比较')).toBeVisible()
  })

  it('say what became of a conclusion looked at again, and why claims were refused', async () => {
    await open('?tab=reviews')
    const again = page.getByRole('table', { name: '结论变更' })
    await expect.element(again.getByRole('row', { name: /申诉/ })).toMatchTextContent('5360.0%')
    await expect.element(again.getByRole('row', { name: /复查/ })).toMatchTextContent('复查00')
    const reasons = page.getByRole('table', { name: '未通过原因' })
    await expect
      .element(reasons.getByRole('row', { name: /逾期未处理/ }))
      .toMatchTextContent('525%')
  })

  it('draw them in the room a narrow phone has, with every word whole', async () => {
    await open(
      '?tab=reviews',
      { reviews: { again: [{ by: 'later', many: 400, other: 100 }] } },
      360,
      800,
    )
    const rows = page.getByRole('table', { name: '结论变更' }).getByRole('row')
    await expect.element(rows.nth(1)).toBeVisible()
    const drawn = (row: number) => [
      ...rows.nth(row).element().querySelectorAll('[aria-hidden] > span'),
    ]
    for (const key of drawn(0)) expect(key.getBoundingClientRect().height).toBeLessThan(24)
    expect(drawn(1).length).toBeGreaterThan(8)
    for (const piece of drawn(1)) expect(piece.getBoundingClientRect().width).toBeGreaterThan(1)
  })

  it('say that there is nothing yet where nobody handed anything in', async () => {
    await open('?tab=reviews', { reviews: { flow: null, steps: [], again: [], reasons: [] } })
    await expect.element(page.getByText('暂无已提交的申报')).toBeVisible()
  })
})

describe('a copy of the statistics', () => {
  it('is taken of what is being read, as much of it as is ticked', async () => {
    const { downloadFile } = await import('@qualy/ui/download')
    const taken = vi.fn((_: unknown) => Effect.fail(apiError('ASSESSMENT_KEPT_ROUND_NOT_FOUND')))
    await open(`?units=${SOFTWARE}&top=12&near=0.80&of=${COPY}`, {
      stubs: { exportStatistics: taken },
    })
    await page.getByTestId('statistics-export').click()
    const dialog = page.getByRole('dialog', { name: '导出统计' })
    await expect.element(dialog).toMatchTextContent(/第一次公示，数据截止.*，软件工程/)
    await dialog.getByRole('checkbox', { name: /审核统计/ }).click()
    await page.getByTestId('statistics-take').click()
    await expect.poll(() => taken.mock.calls.length).toBe(1)
    expect((taken.mock.calls[0]![0] as { payload: unknown }).payload).toEqual({
      parts: ['scores', 'items'],
      source: COPY,
      unitIds: [SOFTWARE],
      places: '12',
      within: '0.80',
    })
    // what went wrong is said where it was asked for, and nothing is saved
    await expect
      .element(dialog.getByRole('alert'))
      .toMatchTextContent('所选数据已不可用，请重新选择数据来源')
    expect(downloadFile).not.toHaveBeenCalled()
    for (const name of [/成绩统计/, /项目统计/])
      await dialog.getByRole('checkbox', { name }).click()
    await expect.element(page.getByTestId('statistics-take')).toBeDisabled()
  })
})

describe('the statistics in the hand', () => {
  for (const [name, at] of [
    ['scores', ''],
    ['questions', '?tab=items'],
    ['reviews', '?tab=reviews'],
  ] as const)
    it(`are a page of their own width, the ${name}`, async () => {
      await open(at, {}, 390, 844)
      await expect.element(page.getByTestId('statistics-export')).toBeVisible()
      await expect.poll(() => page.getByRole('region').elements().length).toBeGreaterThan(0)
      expect(document.documentElement.scrollWidth).toBe(390)
      expect(page.getByRole('table', { name: '分组' }).elements()).toHaveLength(0)
    })

  it('choose the units on a sheet from below', async () => {
    await open('', {}, 390, 844)
    await page.getByTestId('statistics-scope').click()
    await page.getByRole('checkbox', { name: /软件 2 班/ }).click()
    await page.getByRole('button', { name: '查看 40 人' }).click()
    await expect.element(page.getByTestId('statistics-scope')).toMatchTextContent('软件 2 班')
    await expect.element(part('总分分布')).toMatchTextContent('40 人')
  })
})

describe('the statistics in English', () => {
  it('say the same in its own words', async () => {
    await page.viewport(1440, 1000)
    await openStatistics({ locale: 'en-US' })
    await expect
      .element(page.getByRole('slider', { name: 'Places' }))
      .toMatchTextContent('Cutoff 82.00')
    await expect
      .element(page.getByRole('region', { name: 'Distribution of totals' }))
      .toMatchTextContent('Mean69.80')
  })
})
