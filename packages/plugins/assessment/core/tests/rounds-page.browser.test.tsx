import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { UiProvider } from '@qualy/ui/provider'
import {
  batch,
  frontOf,
  NEW_YORK,
  NODE_ID,
  type Request,
  round,
  type RoundDto,
  screen,
  stage,
  SUMMER,
  tableOf,
  USER_ID,
} from './support/batch-pages.tsx'
import { ViewSwitch } from '../src/client/rounds/Head.tsx'
import { chooseView, drawnSaid, keepLayout, type RoundsView } from '../src/client/rounds/view.ts'
import { addressNow, apiError } from './support/screen.tsx'

// Every round somebody is in, works on or runs: the one to go into first on
// its own, the others beside it, all of them as a table, and making another.

const ALL = '/assessment/batches'

const over = (id: string, name: string, on: string, more: Partial<RoundDto> = {}): RoundDto =>
  round({
    id,
    name,
    status: 'archived',
    endedAt: on,
    timeline: [stage('申报', 'ended', -9000), stage('审核', 'ended', -8800)],
    ...more,
  })
const draft = (id: string, name: string): RoundDto =>
  round({ id, name, status: 'draft', timeline: [], participantCount: 0 })
const under = (id: string, name: string, more: Partial<RoundDto> = {}): RoundDto =>
  round({ id, name, ...more })

const FRONT = under('front', '2026-2027-1 软件学院 2024 级本科生综合素质测评', {
  tasks: 2,
  unread: 6,
  timeline: [
    stage('材料申报', 'ended', -400),
    stage('申诉处理', 'current', -200),
    stage('归档', 'future', 21.5),
  ],
})

const text = (testId: string) =>
  page.getByTestId(testId).element().textContent?.replaceAll(/\s+/g, ' ').trim()

/** the names of the groups in sight, with how many each says it has */
const groups = () =>
  [...document.querySelectorAll('section[data-testid^="rounds-"] h2')].map(
    (name) => name.textContent,
  )
/** the rounds of a group, in the order they stand in */
const linesOf = (group: string) =>
  [...document.querySelectorAll(`[data-testid="rounds-${group}"] [data-round]`)].map((line) =>
    line.getAttribute('data-round'),
  )

/** what is remembered of the page, as this browser says it with a request */
const remembered = () => drawnSaid(document.cookie)

beforeEach(async () => {
  await page.viewport(1728, 940)
})

afterEach(async () => {
  // the page as it is before anybody has been there
  chooseView('front')
  keepLayout({ beside: 0, creates: false })
  await page.viewport(1280, 800)
})

describe('the round in front', () => {
  it('says how long its stage has left, what waits in it, and leads into it', async () => {
    await screen(
      { frontRounds: () => Effect.succeed(frontOf({ running: [FRONT, under('b', '乙')] })) },
      ALL,
    )
    const front = page.getByTestId('front-round')
    await expect.element(front).toHaveAttribute('data-round', 'front')
    await expect.element(page.getByRole('heading', { name: FRONT.name })).toBeVisible()
    // the larger unit alone, and until when
    expect(text('front-dial')).toMatch(/^申诉处理剩余21小时(今天|明天) \d\d:\d\d 截止$/)
    // little is left, and the ring says so by its colour
    expect(front.element().querySelector('[data-slot="left-ring"] svg')).not.toBeNull()
    const counts = front.element().querySelector('[data-tasks]')!
    expect([counts.getAttribute('data-tasks'), counts.getAttribute('data-unread')]).toEqual([
      '2',
      '6',
    ])
    // the one key of the page
    const key = page.getByTestId('enter-round')
    await expect.element(key).toHaveTextContent('进入批次')
    expect(key.element().getAttribute('href')).toBe('/assessment/batches/front')
    // it is not among the others again
    expect(groups()).toEqual(['其他进行中1'])
    expect(linesOf('running')).toEqual(['b'])
  })

  it('says nothing of what does not wait', async () => {
    await screen(
      {
        frontRounds: () =>
          Effect.succeed(frontOf({ running: [round(), under('b', '乙', { unread: 1 })] })),
      },
      ALL,
    )
    const front = page.getByTestId('front-round')
    await expect.element(front).toBeVisible()
    expect(front.element().querySelector('[data-tasks]')).toBeNull()
    expect(front.element().textContent).not.toContain('待办')
    const other = document.querySelector('[data-testid="rounds-running"] [data-round="b"]')!
    expect(other.textContent).toContain('未读动态1')
    expect(other.textContent).not.toContain('待办')
  })

  it.each([
    [
      'has no end anybody set',
      { timeline: [stage('材料审核', 'current', -24 * 12 - 3), stage('归档', 'future', null)] },
      /^材料审核已进行12天截止时间待定$/,
    ],
    [
      'is the last one',
      { timeline: [stage('申报', 'ended', -90), stage('归档', 'current', -50)] },
      /^归档已进行2天$/,
    ],
    [
      'has not begun',
      { timeline: [stage('申报', 'future', 74), stage('归档', 'future', 100)] },
      /^距开始还有3天1?\d月\d+日 \d\d:\d\d 开始$/,
    ],
    [
      'has minutes left',
      { timeline: [stage('申报', 'current', -90), stage('归档', 'future', 0.1)] },
      /^申报剩余0[56]:\d\d(今天|明天) \d\d:\d\d 截止$/,
    ],
  ])('says so where its stage %s', async (_, given, said) => {
    await screen({ frontRounds: () => Effect.succeed(frontOf({ running: [round(given)] })) }, ALL)
    await expect.element(page.getByTestId('front-round')).toBeVisible()
    expect(text('front-dial')).toMatch(said)
  })

  it('is the last to end where none is under way, and says that none is', async () => {
    await screen(
      {
        frontRounds: () =>
          Effect.succeed(
            frontOf({
              ended: [
                over('a', '甲', '2026-03-18T10:00:00.000Z'),
                over('b', '乙', '2025-09-12T10:00:00.000Z', { unread: 3 }),
                over('c', '丙', '2025-09-05T10:00:00.000Z'),
                over('d', '丁', '2025-07-04T10:00:00.000Z'),
                over('e', '戊', '2025-01-16T10:00:00.000Z'),
              ],
            }),
          ),
      },
      ALL,
    )
    await expect.element(page.getByTestId('front-round')).toHaveAttribute('data-round', 'a')
    expect(text('front-dial')).toMatch(/^已结束(2026年)?3月18日$/)
    expect(groups()).toEqual(['进行中', '其他已结束4'])
    await expect.element(page.getByText('暂无进行中的批次')).toBeVisible()
    // each with the day it ended, and with what is still to be read there
    const line = document.querySelector('[data-testid="rounds-ended"] [data-round="b"]')!
    expect(line.textContent).toContain('2025年9月12日')
    expect(line.textContent).toContain('未读动态3')
    // no stage is in hand, and none is drawn out of the row
    expect(
      page.getByTestId('stage-band').element().querySelectorAll('[aria-current]'),
    ).toHaveLength(0)
  })

  it('keeps every name whole, broken between its words and nowhere else', async () => {
    const names = [
      '2026-2027-1 新闻与传播学院本科生综合素质测评',
      '2027 届软件学院推荐免试研究生综合评价',
      'Spring 2026 comprehensive assessment of a very long name indeed',
    ]
    await screen(
      {
        frontRounds: () =>
          Effect.succeed(
            frontOf({
              running: names.map((name, at) => under(String(at), name)),
              ended: [
                over('x', names[0]!, '2026-03-18T10:00:00.000Z'),
                over('y', names[1]!, '2026-03-17T10:00:00.000Z'),
              ],
            }),
          ),
      },
      ALL,
    )
    await expect.element(page.getByRole('heading', { name: names[0]! })).toBeVisible()
    for (const [at, name] of names.entries()) {
      if (at === 0) continue
      const line = document.querySelector(`[data-testid="rounds-running"] [data-round="${at}"]`)!
      expect(line.textContent).toContain(name)
    }
    // a number is not taken from what it counts, nor a unit from its own name
    const heading = page.getByRole('heading', { name: names[0]! }).element()
    const lines = new Map<number, string>()
    const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      for (const [index, letter] of [...node.textContent!].entries()) {
        const range = document.createRange()
        range.setStart(node, index)
        range.setEnd(node, index + 1)
        const top = Math.round(range.getBoundingClientRect().top)
        lines.set(top, (lines.get(top) ?? '') + letter)
      }
    }
    expect([...lines.values()].map((line) => line.trim())).toEqual([
      '2026-2027-1 新闻与传播学院',
      '本科生综合素质测评',
    ])
  })

  // A round belongs to a place, and its times are that place's: they are told
  // on its clock, and somebody whose own stands otherwise is told that as well.
  it('tells its end on its own clock, and the reader’s on hover', async () => {
    const close = '2030-09-04T17:15:00.000Z'
    const timeline = [
      stage('正式填报', 'current', -90),
      { ...stage('审核', 'future', 1), entry: { kind: 'planned' as const, at: close } },
    ]
    await screen(
      {
        frontRounds: () =>
          Effect.succeed(frontOf({ running: [round({ timezone: 'Asia/Kathmandu', timeline })] })),
      },
      ALL,
    )
    await expect.element(page.getByTestId('front-round')).toBeVisible()
    const said = page.getByTestId('front-dial').element().querySelector('[data-local-time]')!
    expect(said.textContent).toBe('2030年9月4日 23:00 截止')
    expect(getComputedStyle(said).textDecorationStyle).toBe('dashed')
    await userEvent.hover(said)
    await expect
      .element(page.getByRole('tooltip'))
      .toHaveTextContent('本地时间：2030年9月5日 01:15')
    await userEvent.unhover(said)
  })

  it('leaves it at that where both clocks say the same, across daylight saving', async () => {
    const timeline = [
      stage('正式填报', 'current', -90),
      { ...stage('审核', 'future', 1), entry: { kind: 'planned' as const, at: SUMMER } },
    ]
    const view = await screen(
      { frontRounds: () => Effect.succeed(frontOf({ running: [round({ timeline })] })) },
      ALL,
    )
    await expect.element(page.getByTestId('front-round')).toBeVisible()
    expect(page.getByTestId('front-dial').element().querySelector('[data-local-time]')).toBeNull()
    await view.unmount()
    await screen(
      {
        frontRounds: () =>
          Effect.succeed(frontOf({ running: [round({ timezone: NEW_YORK, timeline })] })),
      },
      ALL,
    )
    await expect.element(page.getByTestId('front-round')).toBeVisible()
    // 23:59 in New York in July, at GMT-4
    expect(text('front-dial')).toContain('2030年7月19日 23:59 截止')
  })
})

describe('its stages at the foot of the page', () => {
  it('stand side by side while they are few, the one in hand joined to the sheet', async () => {
    await screen({ frontRounds: () => Effect.succeed(frontOf({ running: [FRONT] })) }, ALL)
    const band = page.getByTestId('stage-band')
    await expect.element(band).toBeVisible()
    const said = [...band.element().querySelectorAll('li')].map((one) => one.textContent)
    expect(said[0]).toMatch(/^材料申报1?\d月\d+日结束$/)
    expect(said[1]).toBe('申诉处理进行中')
    expect(said[2]).toMatch(/^归档1?\d月\d+日开始$/)
    expect(band.element().querySelector('[aria-current="step"]')!.textContent).toContain('申诉处理')
    expect(band.element().querySelectorAll('button')).toHaveLength(0)
  })

  it('are gathered at the ends where there are many, and open the whole of them', async () => {
    const many = Array.from({ length: 11 }, (_, at) =>
      stage(
        `阶段${String(at + 1)}`,
        at < 5 ? 'ended' : at === 5 ? 'current' : 'future',
        (at - 5) * 48 - 1,
      ),
    )
    const getTimeline = vi.fn(() =>
      Effect.succeed({
        timeline: many.map((one) => ({
          ...one,
          description: '',
          entryNote: '',
          operations: [],
          scope: { items: null, participantsLimited: false, includesReader: null },
        })),
      }),
    )
    await screen(
      {
        frontRounds: () => Effect.succeed(frontOf({ running: [round({ timeline: many })] })),
        getTimeline,
      },
      ALL,
    )
    const band = page.getByTestId('stage-band')
    await expect.element(band).toBeVisible()
    const places = [...band.element().querySelectorAll('li')]
    expect(places).toHaveLength(5)
    expect(places.map((one) => one.textContent.replace(/1?\d月\d+日/, ''))).toEqual([
      '4 个已结束的阶段结束',
      '阶段5结束',
      '阶段6进行中',
      '阶段7开始',
      '其余 4 个阶段开始',
    ])
    // nothing more was asked for until somebody wants it
    expect(getTimeline).not.toHaveBeenCalled()
    await band.getByRole('button', { name: /其余 4 个阶段/ }).click()
    const dialog = page.getByRole('dialog')
    await expect.element(dialog).toBeVisible()
    await expect.element(dialog.getByText('阶段11')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await expect.element(dialog).not.toBeInTheDocument()
  })
})

describe('the others', () => {
  const FIVE = [
    over('e1', '已结束一', '2026-03-18T10:00:00.000Z'),
    over('e2', '已结束二', '2025-09-12T10:00:00.000Z'),
  ]

  it('are not there where there are none', async () => {
    await screen({ frontRounds: () => Effect.succeed(frontOf({ running: [FRONT] })) }, ALL)
    await expect.element(page.getByTestId('front-round')).toBeVisible()
    expect(document.querySelectorAll('aside')).toHaveLength(0)
    // and nothing to look for, nor another way to look at one round
    expect(page.getByRole('searchbox').elements()).toHaveLength(0)
    expect(document.querySelectorAll('[data-view]')).toHaveLength(0)
  })

  it('stand on a card in the corner while they are few, and at the side where it is not free', async () => {
    await screen(
      {
        frontRounds: () =>
          Effect.succeed(frontOf({ running: [FRONT, under('b', '乙')], ended: FIVE.slice(0, 1) })),
      },
      ALL,
    )
    const card = page.getByTestId('rounds-corner')
    await expect.element(card).toBeVisible()
    const box = (element: Element) => element.getBoundingClientRect()
    const ring = () => {
      const { left, width } = box(page.getByTestId('front-dial').element())
      return left + width / 2
    }
    // the round keeps the middle of the window, and the card its corner over the stages
    expect(getComputedStyle(card.element()).position).toBe('absolute')
    expect(Math.abs(ring() - 864)).toBeLessThan(1.5)
    expect(box(card.element()).bottom).toBeLessThan(
      box(page.getByTestId('stage-band').element()).top,
    )
    expect(groups()).toEqual(['其他进行中1', '已结束1'])
    // in a narrower window it would lie on the name of the round
    await page.viewport(1280, 800)
    await expect.poll(() => getComputedStyle(card.element()).position).toBe('static')
    const sheet = page.getByTestId('front-round').element().parentElement!
    expect(box(card.element()).left).toBeGreaterThanOrEqual(box(sheet).right)
    await page.viewport(820, 1100)
    await expect
      .poll(() => box(card.element()).top)
      .toBeGreaterThanOrEqual(box(page.getByTestId('stage-band').element()).bottom - 1)
  })

  it('have a side of the page once they are more, those being set up between the two', async () => {
    await screen(
      {
        frontRounds: () =>
          Effect.succeed(
            frontOf({
              running: [FRONT, under('b', '乙', { tasks: 12, unread: 3 })],
              drafts: [draft('d', '草稿批次')],
              ended: FIVE,
            }),
          ),
      },
      ALL,
    )
    await expect.element(page.getByTestId('rounds-side')).toBeVisible()
    expect(groups()).toEqual(['其他进行中1', '草稿1', '已结束2'])
    expect(linesOf('drafts')).toEqual(['d'])
    expect(document.querySelector('[data-round="d"]')!.textContent).toBe('草稿批次尚未开始')
    const line = document.querySelector('[data-testid="rounds-running"] [data-round="b"]')!
    expect(line.textContent).toMatch(/^乙正式填报剩余 10 天待办事项12未读动态3$/)
    expect(line.querySelector('a')!.getAttribute('href')).toBe('/assessment/batches/b')
    // the ring of a line and the letters beside it begin at one height
    const ring = line.querySelector('[data-slot="left-ring"]')!.getBoundingClientRect()
    const name = line.querySelector('a > span:last-child > span')!.getBoundingClientRect()
    expect(ring.top - name.top).toBeCloseTo(4, 0)
  })

  it('go by themselves where they are many, the names of the groups staying and leading to them', async () => {
    const ended = Array.from({ length: 20 }, (_, at) =>
      over(
        `e${String(at)}`,
        `已结束 ${String(at)}`,
        `${String(2026 - Math.floor(at / 7))}-03-1${String(9 - (at % 7))}T10:00:00.000Z`,
      ),
    )
    const listEndedRounds = vi.fn((request: Request) =>
      Effect.succeed(
        request.query?.['cursor'] === 'second'
          ? {
              items: [over('last', '最早的批次', '2019-03-10T10:00:00.000Z')],
              nextCursor: null,
            }
          : {
              items: [over('f1', '第二页的批次', '2021-03-10T10:00:00.000Z')],
              nextCursor: 'second',
            },
      ),
    )
    await screen(
      {
        frontRounds: () =>
          Effect.succeed(
            frontOf({
              running: [
                FRONT,
                ...Array.from({ length: 24 }, (_, at) =>
                  under(`r${String(at)}`, `批次 ${String(at)}`),
                ),
              ],
              ended,
              more: { total: 22, cursor: 'first' },
            }),
          ),
        listEndedRounds,
      },
      ALL,
    )
    await expect.element(page.getByTestId('rounds-side')).toBeVisible()
    const name = (group: string) =>
      document.querySelector<HTMLElement>(`[data-testid="rounds-${group}"] h2`)!
    const side = page.getByTestId('rounds-side').element().getBoundingClientRect()
    // the ended are far below, and their name is at the foot of the page
    await expect.poll(() => name('ended').dataset['apart']).toBe('below')
    expect(Math.abs(name('ended').getBoundingClientRect().bottom - side.bottom)).toBeLessThan(1)
    expect(name('running').dataset['apart']).toBeUndefined()
    // nobody has gone down to them, and no more of them are asked for
    expect(listEndedRounds).not.toHaveBeenCalled()

    await page.getByRole('button', { name: /已结束/ }).click()
    await expect.poll(() => name('running').dataset['apart']).toBe('above')
    await expect.poll(() => name('ended').dataset['apart']).toBeUndefined()
    // year by year, each day without its year
    const years = [...document.querySelectorAll('[data-testid="rounds-ended"] h3')]
    expect(years[0]!.textContent).toBe('2026 年')
    expect(document.querySelector('[data-round="e0"]')!.textContent).toBe('已结束 03月19日')

    // and the rest comes as they go on, each page once
    const goes = page.getByTestId('rounds-side').element().lastElementChild!
    await expect
      .poll(() => {
        goes.scrollTop = goes.scrollHeight
        return linesOf('ended').slice(-2)
      })
      .toEqual(['f1', 'last'])
    expect(listEndedRounds.mock.calls.map(([{ query }]) => query?.['cursor'])).toEqual([
      'first',
      'second',
    ])
    await page.getByRole('button', { name: /其他进行中/ }).click()
    await expect.poll(() => name('running').dataset['apart']).toBeUndefined()
  })

  it('says that more of them could not be read, and reads them on the word', async () => {
    let reachable = false
    const asked = vi.fn(() =>
      reachable
        ? Effect.succeed({
            items: [over('late', '后来读到的', '2020-01-01T00:00:00.000Z')],
            nextCursor: null,
          })
        : Effect.fail(apiError('SERVICE_UNAVAILABLE')),
    )
    await screen(
      {
        frontRounds: () =>
          Effect.succeed(
            frontOf({
              running: [FRONT],
              ended: [
                ...FIVE,
                over('e3', '三', '2024-01-01T00:00:00.000Z'),
                over('e4', '四', '2023-01-01T00:00:00.000Z'),
              ],
              more: { total: 5, cursor: 'first' },
            }),
          ),
        listEndedRounds: asked,
      },
      ALL,
    )
    const said = page.getByTestId('rounds-ended').getByRole('status')
    await expect.element(said).toMatchTextContent('其余批次加载失败')
    // it does not go on asking by itself
    const often = asked.mock.calls.length
    await new Promise((done) => setTimeout(done, 400))
    expect(asked).toHaveBeenCalledTimes(often)
    reachable = true
    await page.getByRole('button', { name: '重试' }).click()
    await expect.poll(() => linesOf('ended').at(-1)).toBe('late')
    expect(said.elements()).toHaveLength(0)
  })

  it('are looked for by name, all of them, the one in front as well', async () => {
    const asked: (string | undefined)[] = []
    await screen(
      {
        frontRounds: (request: Request) => {
          const q = request.query?.['q']
          asked.push(q)
          if (q === undefined) {
            return Effect.succeed(
              frontOf({
                running: [FRONT, under('b', '乙'), under('c', '丙')],
                ended: FIVE,
              }),
            )
          }
          return Effect.succeed(
            q === '软件' ? frontOf({ running: [FRONT], ended: FIVE.slice(0, 1) }) : frontOf({}),
          )
        },
      },
      ALL,
    )
    const field = page.getByRole('searchbox', { name: '搜索批次名称' })
    await field.fill('软件')
    await expect.poll(groups).toEqual(['进行中1', '已结束1'])
    expect(linesOf('running')).toEqual(['front'])
    expect(addressNow()).toContain('q=')
    // the round in front stays where it is meanwhile
    await expect.element(page.getByTestId('front-round')).toHaveAttribute('data-round', 'front')

    await field.fill('没有这样的批次')
    await expect.element(page.getByText('未找到相关批次')).toBeVisible()
    await page.getByRole('button', { name: '清除搜索内容' }).click()
    await expect.poll(groups).toEqual(['其他进行中2', '已结束2'])
    await expect.element(field).toHaveValue('')
    expect(addressNow()).not.toContain('q=')

    await field.fill('软件')
    await expect.poll(groups).toEqual(['进行中1', '已结束1'])
    await field.click()
    await userEvent.keyboard('{Escape}')
    await expect.element(field).toHaveValue('')
    expect(asked.filter((q) => q === '软件').length).toBeGreaterThan(0)
  })

  it('stay as they are until what is looked for is known, and say so where it cannot be', async () => {
    let answer!: () => void
    const answered = new Promise<void>((resolve) => (answer = resolve))
    let reachable = false
    await screen(
      {
        frontRounds: (request: Request) =>
          request.query?.['q'] === undefined
            ? Effect.succeed(
                frontOf({ running: [FRONT, under('b', '乙'), under('c', '丙')], ended: FIVE }),
              )
            : reachable
              ? Effect.succeed(frontOf({ running: [FRONT] }))
              : Effect.promise(() => answered).pipe(
                  Effect.andThen(Effect.fail(apiError('SERVICE_UNAVAILABLE'))),
                ),
      },
      ALL,
    )
    await page.getByRole('searchbox').fill('软件')
    await expect.poll(addressNow).toContain('q=')
    expect(groups()).toEqual(['其他进行中2', '已结束2'])
    answer()
    const state = () => document.querySelector('aside [data-slot="resource-state"]')
    await expect
      .poll(() => state()?.getAttribute('data-state'), { timeout: 4000 })
      .toBe('unavailable')
    // the round in front is none the worse for it
    await expect.element(page.getByTestId('front-round')).toBeVisible()
    reachable = true
    await page.getByRole('button', { name: '重试' }).click()
    await expect.poll(groups).toEqual(['进行中1'])
  })

  it('lead to the table where there are more under way than are told here', async () => {
    const listRounds = vi.fn((_: Request) => Effect.succeed(tableOf([FRONT])))
    await screen(
      {
        frontRounds: () => {
          const told = frontOf({ running: [FRONT, under('b', '乙')], ended: FIVE })
          return Effect.succeed({ ...told, running: { ...told.running, total: 73 } })
        },
        listRounds,
      },
      ALL,
    )
    await page.getByRole('button', { name: '在列表中查看全部 73 个' }).click()
    await expect.element(page.getByTestId('rounds-table')).toBeVisible()
    expect(listRounds.mock.calls.at(-1)![0].query).toMatchObject({ status: 'active' })
    await expect
      .element(page.getByRole('tab', { name: /进行中/ }))
      .toHaveAttribute('aria-selected', 'true')
    // it is not what was chosen, and is not remembered as that
    expect(remembered().view).toBe('front')
    await page.getByRole('tab', { name: /全部/ }).click()
    await vi.waitFor(() => expect(listRounds.mock.calls.at(-1)![0].query).toEqual({}))
    await expect.element(page.getByTestId('rounds-table')).toBeVisible()
    await page.getByRole('button', { name: '总览', exact: true }).click()
    await expect.element(page.getByTestId('front-round')).toBeVisible()
  })
})

describe('the rounds as a table', () => {
  const MANY = frontOf({
    running: [FRONT, under('b', '乙'), under('c', '丙')],
    ended: [
      over('e1', '已结束一', '2026-03-18T10:00:00.000Z'),
      over('e2', '已结束二', '2025-09-12T10:00:00.000Z'),
    ],
  })
  const ROWS = [
    FRONT,
    under('open', '没有截止时间的批次', {
      timeline: [stage('材料审核', 'current', -24 * 12 - 3), stage('归档', 'future', null)],
      unread: 1,
      participantCount: 1023,
    }),
    draft('d', '还在设置的批次'),
    over('e1', '已结束一', '2026-03-18T10:00:00.000Z', { participantCount: 409 }),
  ]

  it('is offered once there are more than a few, is remembered, and is left again', async () => {
    const view = await screen(
      {
        frontRounds: () => Effect.succeed(MANY),
        listRounds: () => Effect.succeed(tableOf(ROWS)),
      },
      ALL,
    )
    await expect.element(page.getByTestId('front-round')).toBeVisible()
    await page.getByRole('button', { name: '列表', exact: true }).click()
    await expect.element(page.getByTestId('rounds-table')).toBeVisible()
    expect(page.getByTestId('front-round').elements()).toHaveLength(0)
    expect(remembered().view).toBe('list')
    await view.unmount()

    // the next time it opens as it was left, and nothing is asked for the other
    const frontRounds = vi.fn(() => Effect.succeed(MANY))
    await screen({ frontRounds, listRounds: () => Effect.succeed(tableOf(ROWS)) }, ALL)
    await expect.element(page.getByTestId('rounds-table')).toBeVisible()
    expect(frontRounds).not.toHaveBeenCalled()
    await page.getByRole('button', { name: '总览', exact: true }).click()
    await expect.element(page.getByTestId('front-round')).toBeVisible()
    expect(remembered().view).toBe('front')
  })

  it('is shown to be chosen at the press, however long the page still takes to change', async () => {
    const chosen = () => document.querySelector('[data-view][aria-pressed="true"]')
    const pressed = () => chosen()?.getAttribute('data-view')
    // the page under it changes when this does
    const at = (view: RoundsView) => (
      <UiProvider scheme="light">
        <ViewSwitch view={view} onView={() => undefined} />
      </UiProvider>
    )
    document.documentElement.dataset['locale'] = 'zh-CN'
    const switched = await render(at('front'))
    expect(pressed()).toBe('front')
    await page.getByRole('button', { name: '列表', exact: true }).click()
    expect(pressed()).toBe('list')
    await switched.rerender(at('list'))
    expect(pressed()).toBe('list')
    // back by another way than this
    await switched.rerender(at('front'))
    expect(pressed()).toBe('front')
  })

  it('says of each where it stands, until when, what waits in it and how many are in it', async () => {
    await screen({ listRounds: () => Effect.succeed(tableOf(ROWS)) }, `${ALL}?page=1`)
    await expect.element(page.getByTestId('rounds-table')).toBeVisible()
    await expect.poll(() => document.querySelectorAll('tr[data-round]').length).toBe(4)
    const cells = (id: string) =>
      [...document.querySelectorAll(`tr[data-round="${id}"] td`)].map((cell) => cell.textContent)
    const [name, at, due, tasks, unread, people] = cells('front')
    expect([name, at, tasks, unread, people]).toEqual([FRONT.name, '申诉处理', '2', '6', '12'])
    expect(due).toMatch(/^(今天|明天) \d\d:\d\d剩余 21 小时 (29|30) 分$/)
    expect(cells('open').slice(1)).toEqual([
      '材料审核',
      '待定已进行 12 天 3 小时',
      '',
      '1',
      '1,023',
    ])
    // nothing is known of either yet, which is said as it is in every table
    expect(cells('d').slice(1)).toEqual(['草稿', '–', '', '', '–'])
    expect(cells('e1').slice(1)).toEqual(['已结束', '2026年3月18日', '', '', '409'])
  })

  it('is put in the order of a column, narrowed to one kind, and turned over', async () => {
    const seen: Request[] = []
    await screen(
      {
        listRounds: (request: Request) => {
          seen.push(request)
          return Effect.succeed(
            tableOf(ROWS, {
              total: 44,
              page: Number(request.query?.['page'] ?? 1),
              statusCounts: { active: 8, draft: 1, archived: 35 },
            }),
          )
        },
      },
      `${ALL}?page=2`,
    )
    await expect.element(page.getByText('第 21 至 40 个，共 44 个')).toBeVisible()
    const asked = () => seen.at(-1)?.query
    const orderedBy = () =>
      [...document.querySelectorAll('th[aria-sort]')]
        .filter((one) => one.getAttribute('aria-sort') !== 'none')
        .map((one) => [one.textContent, one.getAttribute('aria-sort')])
    // what ends soonest first, until somebody asks for another
    expect(asked()).toEqual({ page: '2' })
    expect(orderedBy()).toEqual([['截止时间', 'ascending']])

    // a count begins with the most of it, and any other order with its first page
    await page.getByRole('button', { name: '待办事项' }).click()
    await vi.waitFor(() => expect(asked()).toEqual({ sort: '-tasks' }))
    expect(orderedBy()).toEqual([['待办事项', 'descending']])
    await page.getByRole('button', { name: '待办事项' }).click()
    await vi.waitFor(() => expect(asked()).toEqual({ sort: 'tasks' }))
    await page.getByRole('button', { name: '批次', exact: true }).click()
    await vi.waitFor(() => expect(asked()).toEqual({ sort: 'name' }))
    // an address with nothing left in it is still that of the table
    await page.getByRole('button', { name: '截止时间' }).click()
    await vi.waitFor(() => expect(asked()).toEqual({}))
    expect(addressNow()).not.toMatch(/sort|page/)
    await expect.element(page.getByTestId('rounds-table')).toBeVisible()

    await page.getByRole('tab', { name: /已结束/ }).click()
    await vi.waitFor(() => expect(asked()).toEqual({ status: 'archived' }))
    await page.getByRole('button', { name: '下一页' }).click()
    await vi.waitFor(() => expect(asked()).toEqual({ status: 'archived', page: '2' }))
    await page.getByRole('searchbox', { name: '搜索批次名称' }).fill('春季')
    await vi.waitFor(() => expect(asked()).toEqual({ status: 'archived', q: '春季' }), {
      timeout: 3000,
    })
    expect([...document.querySelectorAll('[role="tab"]')].map((one) => one.textContent)).toEqual([
      '全部44',
      '进行中8',
      '草稿1',
      '已结束35',
    ])

    // what only a table has does not follow to the other way of looking at them
    await page.getByRole('button', { name: '总览', exact: true }).click()
    await expect.element(page.getByTestId('front-round')).toBeVisible()
    expect(addressNow()).not.toMatch(/status|sort|page/)
  })

  it('opens a round by its name or anywhere on its line', async () => {
    await screen({ listRounds: () => Effect.succeed(tableOf([round()])) }, `${ALL}?page=1`)
    await expect.element(page.getByTestId('rounds-table')).toBeVisible()
    const link = page.getByRole('link', { name: '2026 春季综测' })
    await expect.element(link).toBeVisible()
    expect(link.element().getAttribute('href')).toMatch(/^\/assessment\/batches\/1/)
    await page.getByRole('cell', { name: '正式填报' }).click()
    await expect.element(page.getByTestId('round-name')).toBeVisible()
  })

  it('says why it is empty', async () => {
    await screen(
      { listRounds: () => Effect.succeed(tableOf([], { capabilities: { create: false } })) },
      `${ALL}?status=archived`,
    )
    await expect.element(page.getByText('没有符合条件的批次')).toBeVisible()
    await page.getByRole('searchbox').fill('不存在')
    await expect.element(page.getByText('未找到相关批次')).toBeVisible()
    // and offers no kind the reader can have none of
    expect(page.getByRole('tab', { name: /草稿/ }).elements()).toHaveLength(0)
  })

  it('keeps its head and the height of its lines from while it is on its way', async () => {
    let finish!: () => void
    const waiting = new Promise<void>((resolve) => {
      finish = resolve
    })
    await screen(
      {
        listRounds: () =>
          Effect.promise(async () => {
            await waiting
            return tableOf(ROWS)
          }),
      },
      `${ALL}?page=1`,
    )
    const table = page.getByTestId('rounds-table')
    await expect.element(table).toBeVisible()
    const heights = () =>
      ['thead tr', 'tbody tr'].map((one) => {
        const { top, height } = table.element().querySelector(one)!.getBoundingClientRect()
        return [Math.round(top), Math.round(height)]
      })
    const before = heights()
    finish()
    await expect.poll(() => document.querySelectorAll('tr[data-round]').length).toBe(4)
    expect(heights()).toEqual(before)
  })
})

describe('the page on a phone', () => {
  beforeEach(async () => {
    await page.viewport(390, 844)
  })

  it('has the round in front, its stages in one line, and the others under it', async () => {
    await screen(
      {
        frontRounds: () =>
          Effect.succeed(
            frontOf({
              running: [FRONT, under('b', '乙')],
              ended: [over('e1', '已结束一', '2026-03-18T10:00:00.000Z')],
            }),
          ),
        getTimeline: () =>
          Effect.succeed({
            timeline: FRONT.timeline.map((one) => ({ ...one, description: '', entryNote: '' })),
          }),
      },
      ALL,
    )
    await expect.element(page.getByTestId('rounds-hand')).toBeVisible()
    expect(text('front-dial')).toMatch(/^申诉处理剩余21小时/)
    // the key is as wide as a thumb wants it
    const key = page.getByTestId('enter-round').element().getBoundingClientRect()
    expect([Math.round(key.width), Math.round(key.height)]).toEqual([354, 50])
    expect(groups()).toEqual(['其他进行中1', '已结束1'])
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)

    await page.getByRole('button', { name: /第 2 个阶段，共 3 个/ }).click()
    await expect.element(page.getByRole('dialog')).toBeVisible()
    await expect.element(page.getByRole('dialog').getByText('归档').first()).toBeVisible()
  })

  it('has no table there, whatever is remembered or asked for', async () => {
    chooseView('list')
    const listRounds = vi.fn(() => Effect.succeed(tableOf([FRONT])))
    await screen(
      { frontRounds: () => Effect.succeed(frontOf({ running: [FRONT] })), listRounds },
      `${ALL}?status=archived`,
    )
    await expect.element(page.getByTestId('front-round')).toBeVisible()
    expect(document.querySelectorAll('[data-view]')).toHaveLength(0)
    expect(listRounds).not.toHaveBeenCalled()
  })

  it('looks for a round from a sign beside its name', async () => {
    await screen(
      {
        frontRounds: (request: Request) =>
          Effect.succeed(
            request.query?.['q'] === undefined
              ? frontOf({ running: [FRONT, under('b', '乙')] })
              : frontOf({ running: [under('b', '乙')] }),
          ),
      },
      ALL,
    )
    await page.getByRole('button', { name: '搜索批次名称' }).click()
    const field = page.getByRole('searchbox', { name: '搜索批次名称' })
    await expect.element(field).toHaveFocus()
    await field.fill('乙')
    await expect.poll(groups).toEqual(['进行中1'])
    // what is found stands there alone
    expect(page.getByTestId('front-round').elements()).toHaveLength(0)
    await page.getByRole('button', { name: '搜索批次名称' }).click()
    await expect.element(page.getByTestId('front-round')).toBeVisible()
    expect(page.getByRole('searchbox').elements()).toHaveLength(0)
  })
})

describe('the page while it is on its way', () => {
  const MANY = {
    running: [FRONT, under('b', '乙'), under('c', '丙'), under('d', '丁')],
    ended: [over('e1', '已结束一', '2026-03-18T10:00:00.000Z')],
  }
  const box = (selector: string) => {
    const found = [...document.querySelectorAll(selector)].find(
      (one) => one.getBoundingClientRect().width > 0,
    )
    if (found === undefined) return null
    const { left, top, width, height } = found.getBoundingClientRect()
    return [left, top, width, height].map(Math.round)
  }
  const places = () => ({
    ring: box('[data-slot="left-ring"]'),
    key: box('[data-slot="key-outline"] > *, [data-testid="enter-round"]'),
    // how tall they are is by what is in them
    side: box('aside')?.filter((_, at) => at !== 1 && at !== 3),
    switch: box('[data-view="front"]'),
    create: box('[data-testid="new-round"], [data-slot="new-outline"]'),
  })

  // The ring stood in the middle of the whole page and went to that of the
  // sheet once it was known that the others have a side of it.
  it.each([
    ['a side of the page', 1728, 940, frontOf(MANY)],
    ['a side of a small window', 1280, 720, frontOf(MANY)],
    [
      'a card in its corner',
      1728,
      940,
      frontOf({ running: [FRONT, under('b', '乙')], create: false }),
    ],
    ['nothing beside it', 1440, 860, frontOf({ running: [FRONT], create: false })],
    ['a phone, and others below', 390, 844, frontOf(MANY)],
  ])('stands as it was the last time, with %s', async (_, width, height, answer) => {
    await page.viewport(width, height)
    // it was here before
    const before = await screen({ frontRounds: () => Effect.succeed(answer) }, ALL)
    await expect.element(page.getByTestId('front-round')).toBeVisible()
    const stood = places()
    await before.unmount()

    let come!: () => void
    const waiting = new Promise<void>((resolve) => (come = resolve))
    await screen({ frontRounds: () => Effect.promise(() => waiting).pipe(Effect.as(answer)) }, ALL)
    await expect.poll(() => document.querySelector('[data-slot="outline"]')).not.toBeNull()
    expect(places()).toEqual(stood)
    come()
    await expect.element(page.getByTestId('front-round')).toBeVisible()
    expect(places()).toEqual(stood)
  })
})

describe('the page as a whole', () => {
  it('says that there are none, and offers to make the first to whoever may', async () => {
    const view = await screen({ frontRounds: () => Effect.succeed(frontOf({})) }, ALL)
    await expect.element(page.getByTestId('rounds-empty')).toBeVisible()
    expect(page.getByRole('button', { name: '新建批次' }).elements()).toHaveLength(2)
    await view.unmount()
    await screen({ frontRounds: () => Effect.succeed(frontOf({ create: false })) }, ALL)
    await expect.element(page.getByTestId('rounds-empty')).toBeVisible()
    await expect.element(page.getByText('当前没有与您相关的测评批次')).toBeVisible()
    expect(page.getByRole('button', { name: '新建批次' }).elements()).toHaveLength(0)
  })

  it('says what went wrong where it could not be read, and reads it again on the word', async () => {
    let reachable = false
    await screen(
      {
        frontRounds: () =>
          reachable
            ? Effect.succeed(frontOf({ running: [FRONT] }))
            : Effect.fail(apiError('SERVICE_UNAVAILABLE')),
      },
      ALL,
    )
    const state = () => document.querySelector('[data-slot="resource-state"]')
    await vi.waitFor(() => expect(state()?.getAttribute('data-state')).toBe('unavailable'), {
      timeout: 8_000,
    })
    reachable = true
    await page.getByRole('button', { name: '重试' }).click()
    await expect.element(page.getByTestId('front-round')).toBeVisible()
    expect(state()).toBeNull()
  })

  it('reads itself again when the stage in hand ends', async () => {
    let ended = false
    const frontRounds = vi.fn(() =>
      Effect.succeed(
        frontOf({
          running: [
            round({
              timeline: ended
                ? [stage('申报', 'ended', -90), stage('审核', 'current', 0)]
                : [stage('申报', 'current', -90), stage('审核', 'future', 1.2 / 3600)],
            }),
          ],
        }),
      ),
    )
    await screen({ frontRounds }, ALL)
    await expect.element(page.getByTestId('front-dial')).toMatchTextContent(/^申报剩余/)
    ended = true
    await expect.poll(() => text('front-dial'), { timeout: 6_000 }).toMatch(/^审核已进行/)
  })

  it('opens a round and comes back to where it was', async () => {
    await screen({}, ALL)
    await page.getByTestId('enter-round').click()
    await expect.element(page.getByTestId('round-name')).toBeVisible()
    // the way back to all of them is among the others it can be changed for
    await page.getByTestId('round-name').click()
    await page.getByRole('link', { name: '全部测评' }).click()
    await expect.element(page.getByTestId('front-round')).toBeVisible()
  })
})

describe('creating a batch', () => {
  // A batch is created with the people it covers, chosen from the units the
  // reader manages. With none, the dialog took a name and dates and then
  // offered an empty tree with one grey line under it; it says so first.
  it('says there is no unit to take participants from before anything is typed', async () => {
    await screen(
      { listScopeOptions: () => Effect.succeed({ nodes: [], orgTypes: [] }) },
      '/assessment/batches',
    )
    await page.getByRole('button', { name: '新建批次' }).click()
    const dialog = page.getByRole('dialog')
    await expect
      .element(dialog.getByTestId('new-batch-stuck'))
      .toHaveAttribute('data-kind', 'no-units')
    expect(dialog.getByRole('textbox', { name: '批次名称' }).elements()).toHaveLength(0)
    expect(dialog.getByRole('button', { name: '下一步' }).elements()).toHaveLength(0)
    await expect.element(dialog.getByRole('button', { name: '关闭' }).first()).toBeVisible()
  })

  it('walks two steps and picks units in place', async () => {
    const createBatch = vi.fn((_request: Request) =>
      Effect.succeed({ batch: { ...batch(), id: 'created' } }),
    )
    await screen({ createBatch }, '/assessment/batches')

    await page.getByRole('button', { name: '新建批次' }).click()
    const dialog = page.getByRole('dialog')

    // the second step is out of reach until the first one is answered
    await expect.element(dialog.getByRole('button', { name: '下一步' })).toBeDisabled()
    await dialog.getByRole('textbox', { name: '批次名称' }).fill('2026 秋季综测')
    // the calendar names a day by its whole date, so the day is matched inside it
    await dialog.getByRole('button', { name: '材料统计时间范围' }).click()
    await page
      .getByRole('button', { name: /月10日/ })
      .first()
      .click()
    await page
      .getByRole('button', { name: /月20日/ })
      .first()
      .click()
    await dialog.getByRole('button', { name: '下一步' }).click()

    // the units are chosen right here, not in a dialog stacked on this one
    await expect
      .element(dialog.getByRole('checkbox', { name: '软件学院', exact: false }))
      .toBeVisible()
    await dialog.getByRole('checkbox', { name: '软件学院', exact: false }).click()
    await dialog.getByRole('checkbox', { name: '学生', exact: false }).click()
    await dialog.getByRole('button', { name: '创建批次' }).click()

    await vi.waitFor(() => expect(createBatch).toHaveBeenCalledTimes(1))
    const sent = createBatch.mock.calls[0]![0].payload!
    expect(sent['name']).toBe('2026 秋季综测')
    // the units and types are the import's parameters, not a scope the batch
    // will carry afterwards
    expect(sent['import']).toEqual({ orgNodeIds: [NODE_ID], userTypeIds: [USER_ID] })
  })
})
