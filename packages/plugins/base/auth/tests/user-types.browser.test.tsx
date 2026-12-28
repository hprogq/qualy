import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import { later, standing } from '@qualy/testkit/browser'
import type { authApi } from '@qualy/plugin-auth/client/api'
import type { ApiResult } from '@qualy/web-runtime/api'
import FrontFigures from '../src/client/iam/FrontFigures.tsx'
import UserTypesPage from '../src/client/iam/UserTypesPage.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The kinds of people: where each may stand and how it signs in, as ticks that
// are turned and saved together, the same ones on the page of one kind as in
// the table of all of them.

type Rules = ApiResult<typeof authApi, 'identity', 'getUserTypeRules'>
type UserType = Rules['userTypes'][number]

const PEOPLE = {
  student: '11111111-1111-4111-8111-111111111101',
  staff: '11111111-1111-4111-8111-111111111102',
  root: '11111111-1111-4111-8111-111111111103',
  guest: '11111111-1111-4111-8111-111111111104',
} as const
const PLACES = {
  school: '22222222-2222-4222-8222-222222222201',
  college: '22222222-2222-4222-8222-222222222202',
  klass: '22222222-2222-4222-8222-222222222203',
} as const
const DOORS = {
  local: '33333333-3333-4333-8333-333333333301',
  campus: '33333333-3333-4333-8333-333333333302',
} as const

const none = { active: 0, never: 0, shut: 0, disabled: 0 }
const kind = (over: Partial<UserType> & Pick<UserType, 'id' | 'name'>): UserType => ({
  code: over.name,
  description: null,
  status: 'active',
  isSystem: false,
  sortOrder: 0,
  version: 3,
  userCount: 0,
  createdAt: '2024-02-19T01:30:00.000Z',
  placementPolicy: { mode: 'allow-list', orgTypeIds: [PLACES.klass] },
  standing: [],
  states: none,
  withEmail: 0,
  withNumber: 0,
  ...over,
})

const kinds: readonly UserType[] = [
  kind({
    id: PEOPLE.student,
    name: '学生',
    userCount: 1200,
    standing: [{ orgTypeId: PLACES.klass, people: 1200 }],
    states: { ...none, active: 900, never: 300 },
    withEmail: 20,
    withNumber: 1200,
  }),
  kind({
    id: PEOPLE.staff,
    name: '教职工',
    userCount: 9,
    placementPolicy: { mode: 'allow-list', orgTypeIds: [PLACES.college] },
    standing: [{ orgTypeId: PLACES.college, people: 9 }],
    states: { ...none, shut: 9 },
    withEmail: 9,
  }),
  kind({ id: PEOPLE.guest, name: '访客', placementPolicy: { mode: 'unrestricted' } }),
  kind({
    id: PEOPLE.root,
    name: '系统账户',
    isSystem: true,
    userCount: 1,
    placementPolicy: { mode: 'tenant-root' },
    standing: [{ orgTypeId: PLACES.school, people: 1 }],
    states: { ...none, active: 1 },
    withEmail: 1,
  }),
]

const rules = (over: Partial<Rules> = {}): Rules => ({
  userTypes: kinds,
  orgTypes: [
    { id: PLACES.school, name: '学校' },
    { id: PLACES.college, name: '学院' },
    { id: PLACES.klass, name: '班级' },
  ],
  ways: [
    {
      id: DOORS.campus,
      code: 'campus',
      name: '统一身份认证',
      icon: null,
      by: 'businessNo',
      everybody: false,
      userTypeIds: [PEOPLE.student],
      people: [{ userTypeId: PEOPLE.student, bound: 0, signedIn: 12 }],
    },
    {
      id: DOORS.local,
      code: 'local',
      name: '邮箱密码',
      icon: null,
      by: 'email',
      everybody: false,
      userTypeIds: [PEOPLE.root],
      people: [{ userTypeId: PEOPLE.root, bound: 1, signedIn: 0 }],
    },
  ],
  capabilities: { canManage: true, canArrangeWays: true },
  ...over,
})

const open = (query = '', identity: Record<string, unknown> = {}) =>
  renderScreen({
    route: `/kinds${query}`,
    // the page it leads to is not here, and its address is
    routes: [{ path: '/kinds', element: <UserTypesPage /> }],
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [
              { id: 'auth/user-types', path: '/kinds', layout: 'app' },
              { id: 'auth/users', path: '/people', layout: 'app' },
            ],
          }),
      },
      identity: { getUserTypeRules: () => Effect.succeed(rules()), ...identity },
    }),
  })

const write = (answer: unknown = { ok: true }) =>
  vi.fn((_: { params?: unknown; payload?: unknown; query?: unknown }) => Effect.succeed(answer))
const sent = (call: ReturnType<typeof write>) =>
  vi.waitFor(() => {
    expect(call).toHaveBeenCalledOnce()
    return call.mock.calls[0]![0]
  })
const button = (name: string | RegExp) => page.getByRole('button', { name })
const tick = (type: string, what: string) =>
  page.getByRole('button', { name: `${type}，${what}`, exact: true })
const foot = () => page.getByRole('status').filter({ hasText: '未保存' })
const nothing = { allow: [], forbid: [] }

describe('every kind of person at once', () => {
  beforeEach(() => page.viewport(1440, 900))

  it('stands in its own shape while it is read', async () => {
    await page.viewport(1440, 900)
    const all = later(rules())
    await open('', { getUserTypeRules: all.read })
    await expect.element(page.getByRole('status', { name: '加载中' })).toBeInTheDocument()
    const title = page.getByRole('heading', { level: 2, name: '全部类型' })
    const before = standing(title)
    all.come()
    await expect.element(page.getByRole('table')).toBeVisible()
    expect(standing(title)).toEqual(before)
  })

  it('saves where people may stand and how they sign in together', async () => {
    const change = write()
    await open('', { changeUserTypeRules: change })
    await expect.element(tick('学生', '班级')).toHaveAttribute('aria-pressed', 'true')
    await tick('教职工', '学校').click()
    await tick('教职工', '邮箱密码').click()
    await expect.element(foot()).toMatchTextContent('2 处修改未保存')
    // what matters is who can come in now
    await expect.element(page.getByText('「教职工」的 9 人可以使用邮箱密码登录')).toBeVisible()
    await button('保存').click()
    expect(await sent(change)).toEqual({
      payload: {
        units: {
          allow: [{ userTypeId: PEOPLE.staff, orgTypeId: PLACES.school }],
          forbid: [],
          everywhere: [],
        },
        ways: { allow: [{ userTypeId: PEOPLE.staff, providerId: DOORS.local }], forbid: [] },
      },
    })
    await expect.poll(() => foot().elements().length).toBe(0)
  })

  it('takes away nothing people stand on, and shows who they are', async () => {
    await open()
    await tick('学生', '班级').click()
    const question = page.getByRole('alertdialog')
    await expect.element(question).toMatchTextContent('1,200 名「学生」归属于「班级」')
    await question.getByRole('button', { name: '查看这些用户' }).click()
    await expect.poll(() => decodeURIComponent(addressNow())).toContain('/people?f=')
    expect(decodeURIComponent(addressNow())).toContain(
      `{"type":["${PEOPLE.student}"],"kind":["${PLACES.klass}"]}`,
    )
  })

  it('says before saving how many are signed out by it', async () => {
    const change = write()
    await open('', { changeUserTypeRules: change })
    await tick('学生', '统一身份认证').click()
    await button('保存').click()
    const question = page.getByRole('alertdialog')
    await expect.element(question).toMatchTextContent('12 名用户将退出登录')
    expect(change).not.toHaveBeenCalled()
    await question.getByRole('button', { name: '保存' }).click()
    expect(await sent(change)).toMatchObject({
      payload: { ways: { forbid: [{ userTypeId: PEOPLE.student, providerId: DOORS.campus }] } },
    })
  })

  it('writes one kind of unit out of a kind that may stand anywhere', async () => {
    const change = write()
    await open('', { changeUserTypeRules: change })
    await expect.element(tick('访客', '学校')).toHaveAttribute('aria-pressed', 'true')
    await tick('访客', '学校').click()
    await expect.element(tick('访客', '学院')).toHaveAttribute('aria-pressed', 'true')
    await button('保存').click()
    expect(await sent(change)).toEqual({
      payload: {
        units: {
          allow: [],
          forbid: [{ userTypeId: PEOPLE.guest, orgTypeId: PLACES.school }],
          everywhere: [],
        },
        ways: nothing,
      },
    })
  })

  it('leaves the built-in kind where it stands, and says who cannot sign in', async () => {
    await open()
    await expect.element(tick('系统账户', '邮箱密码')).toBeVisible()
    expect(tick('系统账户', '学校').elements()).toHaveLength(0)
    const told = page.getByTestId('user-types-shut')
    await expect.element(told).toMatchTextContent('「教职工」有 9 人无法登录')
    await told.getByRole('button', { name: '设置' }).click()
    await expect.poll(addressNow).toContain(`type=${PEOPLE.staff}`)
  })

  it('changes nothing for a reader who may not, and the doors only for whoever keeps them', async () => {
    await open('', {
      getUserTypeRules: () =>
        Effect.succeed(rules({ capabilities: { canManage: true, canArrangeWays: false } })),
    })
    await expect.element(tick('教职工', '学校')).toBeVisible()
    expect(tick('教职工', '邮箱密码').elements()).toHaveLength(0)
    await expect.element(page.getByRole('img', { name: '系统账户，邮箱密码' })).toBeVisible()
  })

  it('reads without a key to press where the rules are not the reader’s', async () => {
    await open('', {
      getUserTypeRules: () =>
        Effect.succeed(rules({ capabilities: { canManage: false, canArrangeWays: false } })),
    })
    await expect.element(page.getByRole('table', { name: '用户类型' })).toBeVisible()
    expect(page.getByRole('button', { name: /，/ }).elements()).toHaveLength(0)
    expect(button('新建用户类型').elements()).toHaveLength(0)
  })

  it('says a refusal in words, and keeps what was turned', async () => {
    await open('', {
      changeUserTypeRules: () => Effect.fail(apiError('RECOVERY_CHANNEL_REQUIRED')),
    })
    await tick('系统账户', '邮箱密码').click()
    await button('保存').click()
    await expect.element(page.getByText(/系统账户必须保留/)).toBeVisible()
    expect(page.getByText('RECOVERY_CHANNEL_REQUIRED').elements()).toHaveLength(0)
    await expect.element(foot()).toMatchTextContent('1 处修改未保存')
  })

  it('says the rules could not be read right now, with another try', async () => {
    await open('', { getUserTypeRules: () => Effect.fail(apiError('SERVICE_UNAVAILABLE')) })
    const state = () => document.querySelector('[data-slot="resource-state"]')
    await expect.poll(() => state()?.getAttribute('data-state')).toBe('unavailable')
    await expect.element(button('重试')).toBeVisible()
  })
})

describe('one kind of person', () => {
  beforeEach(() => page.viewport(1440, 900))

  it('says how each way in tells its people apart, and how many it could not', async () => {
    await open(`?type=${PEOPLE.student}`)
    await expect
      .element(page.getByTestId('way-campus'))
      .toMatchTextContent('按学工号识别，1,200 人均已填写')
    await expect
      .element(page.getByTestId('way-local'))
      .toMatchTextContent('按邮箱识别，1,180 人未填写邮箱')
    await expect.element(page.getByRole('switch', { name: '统一身份认证' })).toBeChecked()
    const about = page.getByRole('complementary', { name: '使用情况' })
    await expect.element(about).toMatchTextContent('1,200 名用户')
    expect(
      decodeURIComponent(
        about.getByRole('link', { name: '从未登录' }).element().getAttribute('href') ?? '',
      ),
    ).toContain(`{"type":["${PEOPLE.student}"],"state":["never"]}`)
  })

  it('may stand anywhere, or only where it is said to: two rules, not one empty list', async () => {
    const change = write()
    await open(`?type=${PEOPLE.guest}`, { changeUserTypeRules: change })
    const anywhere = page.getByRole('switch', { name: '不限单位类型' })
    await expect.element(anywhere).toBeChecked()
    expect(page.getByRole('group', { name: '可归属的单位类型' }).elements()).toHaveLength(0)
    await anywhere.click()
    await page
      .getByRole('group', { name: '可归属的单位类型' })
      .getByRole('button', { name: '学校' })
      .click()
    await button('保存').click()
    expect(await sent(change)).toEqual({
      payload: {
        units: {
          allow: [],
          forbid: [{ userTypeId: PEOPLE.guest, orgTypeId: PLACES.school }],
          everywhere: [{ userTypeId: PEOPLE.guest, on: false }],
        },
        ways: nothing,
      },
    })
  })

  it('has the same changes on its own page as in the table', async () => {
    await open(`?type=${PEOPLE.staff}`)
    await page.getByRole('switch', { name: '邮箱密码' }).click()
    await button(/^全部类型/).click()
    await expect.element(tick('教职工', '邮箱密码')).toHaveAttribute('aria-pressed', 'true')
    await expect.element(foot()).toMatchTextContent('1 处修改未保存')
    await button('放弃修改').click()
    await expect.element(tick('教职工', '邮箱密码')).toHaveAttribute('aria-pressed', 'false')
  })

  it('is taken out of service or deleted only once nobody is of it', async () => {
    const remove = write()
    await open(`?type=${PEOPLE.student}`, { deleteUserType: remove })
    await button('「学生」的更多操作').click()
    await page.getByRole('menuitem', { name: '删除' }).click()
    const question = page.getByRole('alertdialog')
    await expect.element(question).toMatchTextContent('还有 1,200 名用户属于该类型')
    await question.getByRole('button', { name: '取消' }).click()
    await button(/^访客/).click()
    await button('「访客」的更多操作').click()
    await page.getByRole('menuitem', { name: '删除' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '删除' }).click()
    expect(await sent(remove)).toEqual({
      params: { userTypeId: PEOPLE.guest },
      query: { version: '3' },
    })
    await expect.poll(addressNow).not.toContain('type=')
  })

  it('is given other words, stating the version it was read at', async () => {
    const save = vi.fn(() => Effect.fail(apiError('USER_TYPE_CONFLICT')))
    await open(`?type=${PEOPLE.staff}`, { updateUserType: save })
    await button('「教职工」的更多操作').click()
    await page.getByRole('menuitem', { name: '修改名称与说明' }).click()
    const form = page.getByRole('dialog')
    await form.getByRole('textbox', { name: '类型名称' }).fill('学生')
    await form.getByRole('button', { name: '保存' }).click()
    expect(save).toHaveBeenCalledWith({
      params: { userTypeId: PEOPLE.staff },
      payload: { version: 3, name: '学生', description: null },
    })
    await expect.element(form.getByText('已存在同名的用户类型')).toBeVisible()
  })

  it('is made with where its people may stand and how they sign in, once', async () => {
    // a call that stays in flight: the point is what the form does while one
    // is outstanding, so this effect is never allowed to settle
    const make = vi.fn((_: { payload: unknown }) => Effect.never as Effect.Effect<{ id: string }>)
    await open('', { createUserType: make })
    await button('新建用户类型').click()
    const form = page.getByRole('dialog', { name: '新建用户类型' })
    const submit = form.getByRole('button', { name: '新建', exact: true })
    await form.getByRole('textbox', { name: '类型名称' }).fill(' 校友 ')
    // until it says where its people may stand there is nothing to make
    await expect.element(submit).toBeDisabled()
    await form.getByRole('button', { name: '学院' }).click()
    await form.getByRole('button', { name: '邮箱密码' }).click()
    await submit.click()
    await expect.element(submit).toBeDisabled()
    await submit.click({ force: true })
    expect(make).toHaveBeenCalledOnce()
    expect(make.mock.calls[0]![0]).toEqual({
      payload: {
        name: '校友',
        placementPolicy: { mode: 'allow-list', orgTypeIds: [PLACES.college] },
        providerIds: [DOORS.local],
      },
    })
  })
})

describe('the kinds of people in the hand', () => {
  beforeEach(() => page.viewport(390, 844))

  it('are lines that say where each belongs, and open', async () => {
    await open()
    const lines = page.getByTestId('user-types-lines')
    await expect.element(lines).toMatchTextContent('归属于班级')
    await expect.element(lines).toMatchTextContent('不限单位类型')
    expect(page.getByRole('table').elements()).toHaveLength(0)
    await lines.getByRole('button', { name: /^教职工/ }).click()
    await expect.poll(addressNow).toContain(`type=${PEOPLE.staff}`)
    await page.getByRole('switch', { name: '邮箱密码' }).click()
    await expect.element(foot()).toMatchTextContent('1 处修改未保存')
  })
})

it('draws the place of every tick, whether or not there is one in it', async () => {
  await page.viewport(1280, 800)
  await open(`?type=${PEOPLE.guest}`, {
    getUserTypeRules: () =>
      Effect.succeed(
        rules({
          userTypes: [
            kind({
              id: PEOPLE.guest,
              name: '访客',
              placementPolicy: { mode: 'allow-list', orgTypeIds: [] },
            }),
          ],
        }),
      ),
  })
  const places = page.getByRole('group', { name: '可归属的单位类型' })
  await expect.element(places.getByRole('button', { name: '学院' })).toBeVisible()
  const cards = places.getByRole('button').elements()
  expect(cards).toHaveLength(3)
  for (const card of cards) {
    const box = card.querySelector('[data-slot="tick-box"]')!.getBoundingClientRect()
    expect([box.width, box.height]).toEqual([16, 16])
    expect(box.left - card.getBoundingClientRect().left).toBeLessThan(16)
  }
  const tick = () => cards[1]!.querySelector('svg')
  expect(tick()).toBeNull()
  await places.getByRole('button', { name: '学院' }).click()
  await expect.poll(tick).not.toBeNull()
})

describe('what the first page of the application says of them in the hand', () => {
  const told = async (userTypes: readonly UserType[], navigationId = 'auth/user-types/nav') => {
    const getUserTypeRules = vi.fn(() => Effect.succeed(rules({ userTypes })))
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(emptyManifest()) },
        identity: {
          getUserTypeRules,
          listAuthProviders: () =>
            Effect.succeed({
              providers: [{ status: 'active' }, { status: 'active' }, { status: 'disabled' }],
              capabilities: { canManage: true, canManageTrust: true },
            }),
        },
      }),
      children: (
        <p data-testid="figure">
          <FrontFigures context={{ navigationId }} />
        </p>
      ),
    })
    return getUserTypeRules
  }
  const figure = () => page.getByTestId('figure')

  it('says how many cannot sign in before it says how many kinds there are', async () => {
    await told(kinds)
    await expect.element(figure()).toHaveTextContent('9 人无法登录')
  })

  it('says how many kinds there are while everybody in use has a way in', async () => {
    // somebody of a kind that is out of use is not waited for
    await told(
      kinds.map((one) => ({ ...one, ...(one.states.shut > 0 && { status: 'disabled' as const }) })),
    )
    await expect.poll(() => figure().element().textContent).toBe('4')
  })

  it('says how many ways in are in service, and asks for nothing else', async () => {
    const asked = await told(kinds, 'auth/login-methods/nav')
    await expect.poll(() => figure().element().textContent).toBe('2')
    expect(asked).not.toHaveBeenCalled()
  })
})
