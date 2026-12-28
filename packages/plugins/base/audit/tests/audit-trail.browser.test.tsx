import AuditEventsPage from '../src/client/AuditEventsPage.tsx'
import { Effect, Stream } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import { act, attempt, detail, framed, held, PERSON, trailServer } from './support/trail.tsx'

// The trail as somebody looks through it: by the part of the product, by the
// days, by what the columns hold; one act beside the list it stands in; and
// everybody who came in.

beforeEach(() => page.viewport(1440, 900))
afterEach(() => page.viewport(1280, 800))

const PAGES = [
  { id: 'audit/events', path: '/trail' },
  { id: 'auth/user', path: '/users/:userId', object: { type: 'auth.user', param: 'userId' } },
].map((one) => ({ ...one, layout: 'admin' }))

const open = (over: Record<string, unknown> = {}, route = '/trail') =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
      audit: trailServer(over),
    }),
    routes: [
      { path: '/trail', element: <AuditEventsPage /> },
      { path: '/users/:userId', element: <div data-testid="person">person</div> },
    ] as never,
    route,
  })

const rows = () => page.getByRole('table').getByRole('row')
const contents = () => page.getByRole('navigation', { name: '审计日志' })
const drawer = () => page.getByTestId('act-drawer')

describe('what was done', () => {
  it('stands an act to a line, with who, what and to which things', async () => {
    await open({
      listAuditActs: framed(
        [
          act('a1', {
            actionName: '授予角色',
            targets: ['张成辰', '王诗昊', '冯伟炜'],
            many: 58,
            changes: [],
          }),
          act('a2'),
        ],
        { actions: [], facts: [held('who', ['李老师', 2])] },
      ),
    })
    await expect.element(rows().nth(1)).toMatchTextContent(/李老师.*授予角色.*张成辰、王诗昊.*58/)
    await expect.element(rows().nth(2)).toMatchTextContent(/编辑用户.*张三/)
    // nothing failed: there is no column to say so
    expect(page.getByRole('columnheader', { name: /结果/ }).elements()).toHaveLength(0)
  })

  it('is read by the part of the product, which begins with nothing narrowed', async () => {
    const list = vi.fn((_: { query: Record<string, string> }) =>
      Effect.succeed(framed([act('a1')], { actions: [] })),
    )
    await open({ listAuditActs: list }, '/trail?q=x&f=%7B%22who%22%3A%5B%22a%22%5D%7D')
    await contents().getByText('术语').click()
    await expect.poll(addressNow).toBe('/trail?view=words')
    await expect.poll(() => list.mock.lastCall?.[0].query['area']).toBe('words')
    expect(list.mock.lastCall?.[0].query).not.toHaveProperty('search')
  })

  it('is looked at for some days, by dragging over them', async () => {
    const list = vi.fn((_: { query: Record<string, string> }) =>
      Effect.succeed(framed([act('a1')], { actions: [] })),
    )
    await open({ listAuditActs: list })
    const bars = page.getByTestId('day-bars')
    await expect.element(bars).toBeVisible()
    const strip = bars.element().querySelector<HTMLElement>('div')!
    const { left, top, width, height } = strip.getBoundingClientRect()
    const at = (day: number) => ({
      clientX: left + ((day + 0.5) / 90) * width,
      clientY: top + height / 2,
      bubbles: true,
      pointerId: 1,
      button: 0,
    })
    strip.setPointerCapture = () => {}
    // each of them is a moment of its own, as a hand makes them
    for (const [kind, day] of [
      ['pointerdown', 80],
      ['pointermove', 85],
      ['pointerup', 85],
    ] as const) {
      strip.dispatchEvent(new PointerEvent(kind, at(day)))
      await new Promise((next) => setTimeout(next, 20))
    }
    await expect
      .poll(() => new URL(addressNow(), 'http://x').searchParams.get('from') ?? '')
      .toMatch(/^\d{4}-\d{2}-\d{2}$/)
    const asked = new URL(addressNow(), 'http://x').searchParams
    expect(Date.parse(asked.get('to')!) - Date.parse(asked.get('from')!)).toBe(5 * 86_400_000)
    await expect.poll(() => list.mock.lastCall?.[0].query['from']).toBe(asked.get('from'))
    await page.getByRole('button', { name: '查看全部日期' }).click()
    await expect.poll(addressNow).toBe('/trail')
  })

  it('says that nothing matches, and lets go of what narrowed it', async () => {
    await open({ listAuditActs: framed([], { actions: [] }) }, '/trail?q=nobody')
    await expect.element(page.getByTestId('trail-empty')).toBeVisible()
    await page.getByRole('button', { name: '清除筛选' }).click()
    await expect.poll(addressNow).toBe('/trail')
  })

  it('offers no other try to whoever may not read it', async () => {
    await open({
      listAuditActs: () => Effect.fail(apiError('ACCESS_DENIED')),
      summarizeAudit: () => Effect.fail(apiError('ACCESS_DENIED')),
    })
    await expect
      .poll(() =>
        document.querySelector('[data-slot="resource-state"]')?.getAttribute('data-state'),
      )
      .toBe('denied')
    expect(page.getByRole('button', { name: '重试' }).elements()).toHaveLength(0)
  })
})

describe('one act', () => {
  it('opens beside the list, and leads to whom it was done to', async () => {
    await open()
    await rows().nth(1).click()
    await expect.poll(addressNow).toBe('/trail?act=a1')
    await expect.element(drawer()).toMatchTextContent(/用户.*编辑用户.*李老师.*张三.*邮箱/)
    await expect.element(drawer()).toMatchTextContent(/203\.0\.113\.7.*Chrome，macOS/)
    await drawer().getByRole('link', { name: '张三' }).click()
    await expect.poll(addressNow).toBe(`/users/${PERSON}`)
  })

  it('says of each thing what it was and what it is, and where nothing is left of it', async () => {
    const changes = [
      { name: '名称', from: '学业成绩', to: '学业表现' },
      { name: '说明', from: null, to: null },
      { name: '版本说明', from: '春季使用', to: null },
      { name: '增加共享单位', from: null, to: '软件学院' },
    ]
    await open(
      { getAuditAct: { act: detail(act('a1', { targets: ['学业表现'], changes })) } },
      '/trail?act=a1',
    )
    await expect
      .element(drawer())
      .toMatchTextContent(/名称学业成绩→学业表现.*说明.*版本说明春季使用→无.*增加共享单位软件学院/)
  })

  it('lists everything it was done to, a page after another, to be looked through', async () => {
    const things = vi.fn(({ query }: { query: { page: string; search?: string } }) =>
      Effect.succeed({
        items: [
          {
            id: `t${query.page}`,
            targetId: PERSON,
            name: query.search === undefined ? `用户 ${query.page}` : '王诗昊',
            changes: [],
          },
        ],
        total: query.search === undefined ? 58 : 1,
        page: Number(query.page),
        pageSize: 50,
      }),
    )
    await open(
      {
        getAuditAct: { act: detail(act('a1', { many: 58, targets: ['a', 'b', 'c'] })) },
        listAuditActTargets: things,
      },
      '/trail?act=a1',
    )
    const listed = page.getByTestId('act-targets')
    await expect.element(listed).toMatchTextContent('用户 1')
    await drawer().getByRole('button', { name: '加载更多' }).click()
    await expect.element(listed).toMatchTextContent(/用户 1.*用户 2/)
    await drawer().getByRole('searchbox', { name: '搜索对象' }).fill('王')
    await expect.element(listed).toMatchTextContent('王诗昊')
  })

  it('leads on to what the same person did around it, and closes to the list', async () => {
    const near = act('a9', { actionName: '停用用户', targets: ['徐心雅'] })
    await open(
      {
        getAuditAct: ({ params }: { params: { eventId: string } }) =>
          Effect.succeed({
            act: params.eventId === 'a9' ? detail(near) : detail(act('a1'), { near: [near] }),
          }),
      },
      '/trail?act=a1&q=x',
    )
    await page.getByTestId('act-near').getByRole('button').click()
    await expect.poll(addressNow).toBe('/trail?act=a9&q=x')
    await expect.element(drawer()).toMatchTextContent('停用用户')
    await userEvent.keyboard('{Escape}')
    await expect.poll(addressNow).toBe('/trail?q=x')
  })

  it('says so where there is no such act', async () => {
    await open({ getAuditAct: { act: null } }, '/trail?act=a404')
    await expect.element(drawer()).toMatchTextContent('找不到该操作')
  })
})

describe('who came in', () => {
  it('is told attempt by attempt, with why one was refused', async () => {
    await open(
      {
        listSignIns: framed(
          [
            attempt('s1'),
            attempt('s2', { user: null, outcome: 'failure', reasonCode: 'invalid-credentials' }),
          ],
          { people: 1, users: [], doors: [{ id: 'door-1', name: '统一身份认证' }] },
        ),
      },
      '/trail?view=sign-ins',
    )
    await expect.element(rows().nth(1)).toMatchTextContent(/徐瑜.*T2017.*统一身份认证.*成功/)
    await expect.element(rows().nth(2)).toMatchTextContent(/未知用户.*密码错误/)
    await rows().nth(1).click()
    await expect.poll(addressNow).toBe(`/users/${PERSON}`)
  })
})

it('is taken out as a file of what is listed', async () => {
  const taken = vi.fn((_: { payload: Record<string, unknown> }) =>
    Effect.succeed(Stream.make(new Uint8Array([1, 2]))),
  )
  await open({ exportAudit: taken }, '/trail?view=people&q=x')
  await page.getByTestId('trail-export').click()
  await page.getByRole('checkbox', { name: '包含 IP 地址' }).click()
  await page.getByTestId('trail-export-take').click()
  await expect.poll(() => taken.mock.calls.length).toBe(1)
  expect(taken.mock.calls[0]![0].payload).toMatchObject({
    ledger: 'acts',
    area: 'people',
    search: 'x',
    sources: false,
  })
})

it('says of an act to nothing in particular who did it, and no more', async () => {
  await page.viewport(390, 844)
  await open({ listAuditActs: framed([act('a1', { targets: [], many: 0 })], { actions: [] }) })
  const line = page.getByRole('button', { name: /编辑用户/ })
  await expect.element(line).toMatchTextContent(/编辑用户李老师/)
})

it('is a line to an act in the hand, and is narrowed in a sheet from below', async () => {
  await page.viewport(390, 844)
  await open()
  const line = page.getByRole('button', { name: /编辑用户/ })
  await expect.element(line).toMatchTextContent(/张三，李老师/)
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
  await page.getByTestId('trail-filter').click()
  const sheet = page.getByRole('dialog', { name: '筛选' })
  await sheet.getByRole('radio', { name: /^术语/ }).click()
  await expect.poll(addressNow).toBe('/trail?view=words')
  await expect.element(sheet.getByRole('radio', { name: /^术语/ })).toBeChecked()
  await sheet.getByRole('button', { name: /^查看/ }).click()
  await expect.element(sheet).not.toBeInTheDocument()
  await line.click()
  await expect.element(drawer()).toMatchTextContent('编辑用户')
})

it('has who came in as the other tab of the page in the hand', async () => {
  await page.viewport(390, 844)
  await open()
  await page.getByRole('tab', { name: '登录记录' }).click()
  await expect.poll(addressNow).toBe('/trail?view=sign-ins')
  await expect
    .element(page.getByRole('tab', { name: '登录记录' }))
    .toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: '全部操作' }).click()
  await expect.poll(addressNow).toBe('/trail')
})
