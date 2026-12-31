import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Locator, page, userEvent } from 'vitest/browser'
import type { ClientOf } from '@qualy/web-runtime/api'
import type { PersonContext } from '@qualy/ui-contract'
import type { authApi } from '@qualy/plugin-auth/client/api'
import SignInsSide from '../src/client/iam/users/SignInsSide.tsx'
import UsersPage from '../src/client/iam/UsersPage.tsx'
import {
  bound,
  detail,
  DOOR,
  entrance,
  frame,
  id,
  type Line,
  line,
  people,
  person,
  TYPE,
  UNIT,
} from './support/people.ts'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The people of the organization: a list of them that is narrowed and changed
// together, and whoever is opened beside it, with a side to whatever each
// plugin keeps about them.

type Calls = ClientOf<typeof authApi>['identity']
type Stubs = Partial<Record<keyof Calls, (...args: never[]) => unknown>>

/** a unit over the college, and one beside it */
const UNIT_ABOVE = id(2, 8)
const OFFICE = id(2, 9)
const YEAR = id(2, 7)

const some: readonly Line[] = [
  line(1, {
    displayName: '林听澜',
    state: 'active',
    // of this year, which is not said
    lastSignInAt: `${String(new Date().getFullYear())}-05-01T04:00:00.000Z`,
  }),
  line(2, {
    displayName: '沈嘉禾',
    unit: { id: UNIT.two, name: '2班' },
    roles: [
      { id: 'r-1', name: '班长' },
      { id: 'r-2', name: '团支书' },
    ],
  }),
  line(3, { displayName: '周屿', state: 'disabled' }),
  line(4, { displayName: '他院同学', manageable: false }),
]
const plan = (over: object = {}) =>
  Effect.succeed({ refusals: [], changing: 1, effects: [], ...over })

const open = (
  identity: Stubs = {},
  {
    route = '/organization/users',
    manifest = {},
    slots = {},
  }: {
    route?: string
    manifest?: object
    slots?: Record<string, Record<string, unknown>>
  } = {},
) =>
  renderScreen({
    route,
    client: fakeClient({
      app: { getManifest: () => Effect.succeed({ ...emptyManifest(), ...manifest }) },
      identity: {
        getPeopleFrame: () => Effect.succeed(frame),
        listPeople: () => Effect.succeed(people(some)),
        getUser: () => Effect.succeed(detail()),
        listUserEntrances: () => Effect.succeed({ entrances: [], manageable: true }),
        planPeopleChange: () => plan(),
        ...identity,
      },
    }),
    registry: { slots: slots as never },
    children: <UsersPage />,
  })

const asked = (call: { mock: { calls: unknown[][] } }) =>
  (call.mock.calls.at(-1)![0] as { query: Record<string, string> }).query
const changed = (call: { mock: { calls: unknown[][] } }) =>
  (call.mock.calls.at(-1)![0] as { payload: { userIds: string[]; change: unknown } }).payload
/** what the address says under a name */
const said = (key: string) => new URL(addressNow(), 'http://qualy.test').searchParams.get(key)
/** some words somewhere in what a part of the page says */
const holds = (part: Locator, words: string) =>
  expect.poll(() => part.element().textContent).toContain(words)
const pick = async (...names: string[]) => {
  for (const name of names) await page.getByRole('checkbox', { name }).click()
}
const panel = () => page.getByTestId('person-panel')

beforeEach(() => page.viewport(1440, 900))
afterEach(() => vi.restoreAllMocks())

describe('the people as a list', () => {
  it('says of each where they stand, what they hold and how their account stands', async () => {
    const listPeople = vi.fn(() => Effect.succeed(people(some)))
    await open({ listPeople })
    const table = page.getByTestId('claims-table')
    await expect.element(table.getByText('林听澜')).toBeVisible()
    const cells = (n: number) =>
      [...document.querySelectorAll(`[data-row="${person(n)}"] td[data-of]`)].map(
        (cell) => cell.textContent,
      )
    expect(cells(1)).toEqual(['林听澜230990101', '1班', '学生', '', '5月1日 12:00', '正常'])
    expect(cells(2)).toEqual(['沈嘉禾230990102', '2班', '学生', '班长 等 2 项', '', '从未登录'])
    expect(asked(listPeople)).toEqual({ page: '1', limit: '50' })
    // the contents say how many there are, at each unit and below it
    const figure = (of: string) => document.querySelector(`[data-line="${of}"]`)?.textContent
    await expect.poll(() => [figure('all'), figure(UNIT.two)]).toEqual(['全部用户4', '2班1'])
  })

  it('goes to a unit without letting go of what it was narrowed to', async () => {
    const listPeople = vi.fn(() => Effect.succeed(people(some)))
    await open({ listPeople })
    const states = page.getByRole('group', { name: '状态' }).first()
    await expect.element(states).toBeVisible()
    const sheet = document.querySelector('[data-slot="folio-sheet"]')
    await states.getByRole('button', { name: /已停用/ }).click()
    await expect.poll(() => asked(listPeople)['filter']).toBe('{"state":["disabled"]}')
    await expect.element(page.getByText('符合条件 4 人')).toBeVisible()
    const contents = page.getByRole('navigation', { name: '用户' })
    await contents.getByRole('button', { name: /^2班/ }).click()
    await expect
      .poll(() => asked(listPeople))
      .toEqual({
        page: '1',
        limit: '50',
        filter: '{"state":["disabled"]}',
        unitId: UNIT.two,
      })
    await expect.element(page.getByRole('heading', { name: '2班' })).toBeVisible()
    await page.getByRole('button', { name: '清除筛选' }).first().click()
    await expect.poll(() => asked(listPeople)).toEqual({ page: '1', limit: '50', unitId: UNIT.two })
    // it is one list all along, with whatever is open over it
    expect(document.querySelector('[data-slot="folio-sheet"]')).toBe(sheet)
  })

  it('takes a pasted list of numbers, and says which of them nobody has', async () => {
    const listPeople = vi.fn(({ query }: { query: { numbers?: string } }) =>
      Effect.succeed(people(some, query.numbers === undefined ? {} : { missing: ['2399'] })),
    )
    await open({ listPeople })
    const field = page.getByRole('searchbox', { name: '姓名、学工号或邮箱' })
    await field.click()
    const data = new DataTransfer()
    data.setData('text/plain', '230990101\n230990102\n2399')
    field
      .element()
      .dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
    await expect.poll(() => asked(listPeople as never)['numbers']).toBe('230990101,230990102,2399')
    await holds(page.getByTestId('numbers-missing'), '1 个学工号未找到：2399')
    expect(said('no')).toBe('230990101,230990102,2399')
  })

  it('finds by numbers that are typed in', async () => {
    const listPeople = vi.fn(() => Effect.succeed(people(some)))
    await open({ listPeople })
    await page.getByRole('button', { name: '按学工号查找' }).click()
    const dialog = page.getByRole('dialog', { name: '按学工号查找' })
    await dialog.getByRole('textbox', { name: '学工号' }).fill('T01、T02 T01')
    await dialog.getByRole('button', { name: '查找' }).click()
    await expect.poll(() => asked(listPeople)['numbers']).toBe('T01,T02')
  })

  it('takes out whom it lists, with as much of each as is ticked', async () => {
    const exportPeople = vi.fn(() => Effect.never)
    await open({ exportPeople }, { route: `/organization/users?q=林&unit=${UNIT.one}` })
    await page.getByTestId('people-export').click()
    await expect.element(page.getByText('当前列出的 4 人')).toBeVisible()
    // a mailbox goes out only when it is asked for
    await page.getByRole('checkbox', { name: '邮箱' }).click()
    await page.getByRole('checkbox', { name: '角色' }).click()
    await page.getByTestId('people-export-take').click()
    await expect.poll(() => exportPeople.mock.calls.length).toBe(1)
    const [{ payload }] = exportPeople.mock.calls[0] as unknown as [{ payload: object }]
    expect(payload).toMatchObject({
      search: '林',
      unitId: UNIT.one,
      says: ['email', 'type', 'unit', 'last', 'state'],
    })
  })

  it('says there is nobody, and how there will be somebody', async () => {
    await open({ listPeople: () => Effect.succeed(people([])) })
    const none = page.getByTestId('people-empty')
    await holds(none, '暂无用户')
    await expect.element(none.getByRole('button', { name: '新建用户' })).toBeVisible()
  })

  it('says a reading failed, and reads again', async () => {
    let away = true
    await open({
      listPeople: () =>
        Effect.suspend(() =>
          away ? Effect.fail(apiError('INTERNAL')) : Effect.succeed(people(some)),
        ),
    })
    const again = page.getByRole('button', { name: '重试' })
    await expect.element(again).toBeVisible()
    away = false
    await again.click()
    await expect.element(page.getByText('沈嘉禾')).toBeVisible()
  })
})

describe('the people in the hand', () => {
  beforeEach(() => page.viewport(390, 844))
  const PAGES = { pages: [{ id: 'auth/users', path: '/organization/users', layout: 'app' }] }
  const contents = () => page.getByTestId('people-contents')
  const row = (name: string) => contents().getByRole('button', { name: new RegExp(`^${name}`) })
  const back = () => page.getByRole('link', { name: '返回用户' })

  it('begins with the units people stand at, and has no list there', async () => {
    await open({}, { manifest: PAGES })
    await expect.element(row('全部用户')).toMatchTextContent('全部用户4 人')
    // the one unit everything stands under is everybody, and is not said twice
    expect(
      contents()
        .getByRole('button', { name: /^软件学院/ })
        .elements(),
    ).toHaveLength(0)
    await expect.element(row('1班')).toMatchTextContent('1班3')
    await expect.element(row('2班')).toMatchTextContent('2班1')
    await expect.element(row('3班')).toMatchTextContent('3班0')
    expect(page.getByText('沈嘉禾').elements()).toHaveLength(0)
    // it is the first of its pages: nothing leads back from it
    expect(back().elements()).toHaveLength(0)
    expect(document.documentElement.scrollWidth).toBe(390)
  })

  it('opens a unit as a page of its own, under its name, and leads back', async () => {
    const listPeople = vi.fn(() => Effect.succeed(people(some)))
    await open({ listPeople }, { manifest: PAGES })
    await row('2班').click()
    await expect.poll(() => said('unit')).toBe(UNIT.two)
    await expect.element(page.getByRole('heading', { level: 1, name: '2班' })).toBeVisible()
    await expect.poll(() => asked(listPeople)['unitId']).toBe(UNIT.two)
    await expect.element(page.getByRole('button', { name: /^沈嘉禾/ })).toBeVisible()
    await back().click()
    await expect.element(contents()).toBeVisible()
    expect(addressNow()).toBe('/organization/users')
  })

  it('shows two levels of the units, the upper one as the heading of its card', async () => {
    const [college, ...classes] = frame.units
    const units = [
      { ...college!, id: UNIT_ABOVE, name: '示例大学' },
      { ...college!, parentId: UNIT_ABOVE },
      ...classes,
      { ...college!, id: OFFICE, name: '教务处', parentId: UNIT_ABOVE },
    ]
    await open({ getPeopleFrame: () => Effect.succeed({ ...frame, units }) }, { manifest: PAGES })
    const part = contents().getByRole('region', { name: '软件学院' })
    await expect.element(part.getByRole('heading', { name: /^软件学院/ })).toBeVisible()
    await expect.element(part.getByRole('button', { name: /^1班/ })).toBeVisible()
    // what holds none of its own is on a card at the end
    const others = contents().getByRole('region', { name: '其他单位' })
    await expect.element(others.getByRole('button', { name: /^教务处/ })).toBeVisible()
    // one that holds others leads to the page of those, with everybody of it on top
    await part.getByRole('button', { name: /^软件学院/ }).click()
    await expect.poll(() => said('within')).toBe(UNIT.college)
    await expect.element(page.getByRole('heading', { level: 1, name: '软件学院' })).toBeVisible()
    await row('全部用户').click()
    await expect.poll(() => said('unit')).toBe(UNIT.college)
    expect(said('within')).toBeNull()
    // the college is on the first page of the contents
    await expect.element(back()).toHaveAttribute('href', '/organization/users')
  })

  it('leads from a unit further down back to the page that lists it, by its name', async () => {
    const [college, one, ...classes] = frame.units
    const units = [
      { ...college!, id: UNIT_ABOVE, name: '示例大学' },
      { ...college!, parentId: UNIT_ABOVE },
      { ...college!, id: YEAR, name: '2023级', parentId: UNIT.college },
      { ...one!, parentId: YEAR },
      ...classes,
    ]
    await open(
      { getPeopleFrame: () => Effect.succeed({ ...frame, units }) },
      { route: `/organization/users?unit=${UNIT.one}`, manifest: PAGES },
    )
    const link = page.getByRole('link', { name: '返回软件学院' })
    await expect.element(link).toHaveAttribute('href', `/organization/users?within=${UNIT.college}`)
    await link.click()
    const year = contents().getByRole('region', { name: '2023级' })
    await expect.element(year.getByRole('button', { name: /^1班/ })).toBeVisible()
  })

  it('begins with every unit the reader may see where none of them stands over the others', async () => {
    // a college whose university is somebody else's to see, and an office beside it
    const [college, ...classes] = frame.units
    const units = [
      { ...college!, parentId: UNIT_ABOVE },
      ...classes,
      { ...college!, id: OFFICE, name: '教务处', parentId: UNIT_ABOVE },
    ]
    await open({ getPeopleFrame: () => Effect.succeed({ ...frame, units }) }, { manifest: PAGES })
    const part = contents().getByRole('region', { name: '软件学院' })
    await expect.element(part.getByRole('button', { name: /^1班/ })).toBeVisible()
    await expect.element(row('教务处')).toBeVisible()
    // a class is listed on this very page, and leads back to it
    await part.getByRole('button', { name: /^1班/ }).click()
    await expect.element(back()).toHaveAttribute('href', '/organization/users')
  })

  it('finds a person or a unit from the contents, and opens one of them over what was found', async () => {
    const listPeople = vi.fn(() => Effect.succeed(people(some)))
    await open({ listPeople }, { manifest: PAGES })
    await page.getByRole('searchbox', { name: '姓名、学工号、邮箱或单位' }).fill('班')
    await expect.poll(() => said('q')).toBe('班')
    const units = page.getByRole('region', { name: '单位' })
    await expect.element(units.getByRole('button', { name: /^1班/ })).toBeVisible()
    await page.getByRole('button', { name: /^沈嘉禾/ }).click()
    await expect.element(panel().getByRole('heading', { name: '学生1' })).toBeVisible()
    expect(said('person')).toBe(person(2))
    expect(said('q')).toBe('班')
    await panel().getByRole('button', { name: '关闭' }).first().click()
    await expect.element(panel()).not.toBeInTheDocument()
    await expect.element(units.getByRole('button', { name: /^2班/ })).toBeVisible()
  })

  it('says that nothing is called so only where neither a person nor a unit is', async () => {
    const listPeople = vi.fn(() => Effect.succeed(people([])))
    await open({ listPeople }, { manifest: PAGES })
    const field = page.getByRole('searchbox', { name: '姓名、学工号、邮箱或单位' })
    await field.fill('2班')
    await expect.poll(() => asked(listPeople)['search']).toBe('2班')
    await expect.element(page.getByRole('button', { name: /^2班/ })).toBeVisible()
    await expect.element(page.getByTestId('people-empty')).not.toBeInTheDocument()
    await field.fill('9班')
    await expect.element(page.getByText('没有符合条件的用户或单位')).toBeVisible()
  })

  it('turns through whom it found without going anywhere', async () => {
    const listPeople = vi.fn(() => Effect.succeed(people(some, { total: 120 })))
    await open({ listPeople }, { route: '/organization/users?q=学', manifest: PAGES })
    await page.getByRole('button', { name: '2', exact: true }).click()
    await expect.poll(() => asked(listPeople)['page']).toBe('2')
    await expect
      .element(page.getByRole('searchbox', { name: '姓名、学工号、邮箱或单位' }))
      .toHaveValue('学')
    await expect.element(page.getByRole('heading', { level: 1, name: '用户' })).toBeVisible()
  })

  it('is lines in a list of them, and opens somebody from below', async () => {
    await open({}, { route: '/organization/users?view=all', manifest: PAGES })
    await expect.element(page.getByRole('heading', { level: 1, name: '全部用户' })).toBeVisible()
    await page.getByRole('button', { name: /^沈嘉禾/ }).click()
    await expect.element(panel().getByRole('heading', { name: '学生1' })).toBeVisible()
    expect(said('person')).toBe(person(2))
  })

  it('has the key for a new one at the end of its first line', async () => {
    await open({}, { route: `/organization/users?unit=${UNIT.one}`, manifest: PAGES })
    const key = page.getByRole('button', { name: '新建用户' })
    await expect.element(key).toBeVisible()
    const line = document.querySelector('[data-slot="folio-under"]')!
    expect(line.contains(key.element())).toBe(true)
    const { width, height } = key.element().getBoundingClientRect()
    expect([width, height]).toEqual([44, 44])
  })
})

describe('people changed together', () => {
  it('moves them, once it has said where they may go and what it comes to', async () => {
    const planPeopleChange = vi.fn(() =>
      plan({
        changing: 2,
        effects: [
          { key: 'test/rounds', label: '测评批次', says: '1 个批次将提示组织变更', due: false },
        ],
      }),
    )
    const changePeople = vi.fn(() => Effect.succeed({ changed: 2 }))
    await open({ planPeopleChange, changePeople })
    await pick('选择林听澜', '选择沈嘉禾')
    await page.getByRole('button', { name: '调动' }).click()
    const dialog = page.getByRole('dialog', { name: '调动 2 人' })
    const act = dialog.getByRole('button', { name: '调动' })
    await expect.element(act).toBeDisabled()
    const unit = (name: string) => dialog.getByRole('treeitem', { name: new RegExp(`^${name}`) })
    // a pupil stands in a class and nowhere else, and only where the reader manages
    await expect.element(unit('软件学院')).toHaveAttribute('aria-disabled', 'true')
    await expect.element(unit('3班')).toHaveAttribute('title', '不在您的管理范围内')
    await unit('2班').click()
    await holds(dialog.getByTestId('change-effects'), '测评批次')
    await dialog.getByRole('checkbox', { name: '同时撤销在原单位担任的角色' }).click()
    await expect.element(act).toBeEnabled()
    await act.click()
    await expect.poll(() => changePeople.mock.calls.length).toBe(1)
    expect(changed(changePeople)).toEqual({
      userIds: [person(1), person(2)],
      change: { kind: 'move', unitId: UNIT.two, dropRoles: true },
    })
    // done: the window goes, and they are let go of
    await expect.element(dialog).not.toBeInTheDocument()
    await expect.element(page.getByText('已选择 2 人')).not.toBeInTheDocument()
  })

  it('names the ones it cannot change, and changes the others', async () => {
    const changePeople = vi.fn(() => Effect.succeed({ changed: 1 }))
    await open({
      planPeopleChange: () =>
        plan({
          refusals: [{ userId: person(2), displayName: '沈嘉禾', refusal: 'authority' }],
        }),
      changePeople,
    })
    await pick('选择林听澜', '选择沈嘉禾')
    await page.getByRole('button', { name: '停用' }).click()
    const dialog = page.getByRole('dialog', { name: '停用 2 人' })
    await holds(dialog.getByTestId('change-refused'), '1 人不能更改：沈嘉禾 拥有您无权授予的角色')
    await dialog.getByRole('button', { name: '停用其余 1 人' }).click()
    await expect.poll(() => changePeople.mock.calls.length).toBe(1)
    expect(changed(changePeople)).toEqual({
      userIds: [person(1)],
      change: { kind: 'status', status: 'disabled' },
    })
  })

  it('offers each what can be done to it, and leaves out whom the reader does not manage', async () => {
    await open()
    await pick('选择林听澜', '选择周屿', '选择他院同学')
    const keys = page.getByRole('group', { name: '已选择 3 人' })
    for (const [name, many] of [
      ['调动', 2],
      ['停用', 1],
      ['启用', 1],
    ] as const)
      await holds(keys.getByRole('button', { name: new RegExp(`^${name}`) }), String(many))
  })

  it('makes them of another type, with another unit where that type cannot stay', async () => {
    const planPeopleChange = vi.fn(
      ({ payload }: { payload: { change: { dropRoles?: boolean } } }) =>
        plan(
          payload.change.dropRoles === true
            ? {}
            : { refusals: [{ userId: person(5), displayName: '江老师', refusal: 'roles' }] },
        ),
    )
    const changePeople = vi.fn(() => Effect.succeed({ changed: 1 }))
    const teacher = line(5, {
      displayName: '江老师',
      unit: { id: UNIT.college, name: '软件学院' },
      userType: { id: TYPE.staff, name: '教职工' },
    })
    await open({
      listPeople: () => Effect.succeed(people([teacher])),
      planPeopleChange,
      changePeople,
    })
    await pick('选择江老师')
    await page.getByRole('button', { name: '更改类型' }).click()
    const dialog = page.getByRole('dialog', { name: '更改「江老师」的用户类型' })
    const type = (name: string) => dialog.getByRole('radio', { name })
    await expect.element(type('教职工')).toBeChecked()
    await expect.element(type('教职工')).toBeDisabled()
    // out of service, and offered to nobody
    await expect.element(type('临时人员')).not.toBeInTheDocument()
    await type('学生').click()
    await expect.element(type('学生')).toBeChecked()
    await dialog.getByRole('treeitem', { name: /^1班/ }).click()
    await expect.element(dialog.getByText('担任了不适用于新类型的角色')).toBeVisible()
    const act = dialog.getByRole('button', { name: '更改类型' })
    await expect.element(act).toBeDisabled()
    await dialog.getByRole('checkbox', { name: '同时撤销不适用于学生的角色' }).click()
    await expect.element(act).toBeEnabled()
    await act.click()
    await expect.poll(() => changePeople.mock.calls.length).toBe(1)
    expect(changed(changePeople).change).toEqual({
      kind: 'type',
      userTypeId: TYPE.pupil,
      unitId: UNIT.one,
      dropRoles: true,
    })
  })

  it('asks who cannot be changed again when that was found out only by changing', async () => {
    const refusals = [{ userId: person(1), displayName: '林听澜', refusal: 'gone' }]
    let gone = false
    await open({
      planPeopleChange: () => Effect.suspend(() => plan(gone ? { refusals } : {})),
      changePeople: () =>
        Effect.suspend(() => {
          gone = true
          return Effect.fail(apiError('PEOPLE_REFUSED', { refusals }))
        }),
    })
    await pick('选择林听澜')
    await page.getByRole('button', { name: '删除' }).click()
    const dialog = page.getByRole('dialog', { name: '删除「林听澜」' })
    await dialog.getByRole('button', { name: '删除' }).click()
    await holds(dialog.getByTestId('change-refused'), '不存在，或不在您的管理范围内')
    await expect.element(dialog.getByRole('button', { name: '删除' })).toBeDisabled()
  })
})

describe('one more person', () => {
  it('begins with what most of them are and the unit that is open', async () => {
    const createUser = vi.fn(() => Effect.succeed({ id: person(9) }))
    await open({ createUser }, { route: `/organization/users?unit=${UNIT.one}` })
    await page.getByTestId('user-new').click()
    const dialog = page.getByRole('dialog', { name: '新建用户' })
    await expect
      .element(dialog.getByRole('button', { name: '所属单位: 1班 软件学院' }))
      .toBeVisible()
    await holds(dialog.getByTestId('new-user-ways'), '学生可用的登录方式统一身份认证，按学工号识别')
    await dialog.getByRole('textbox', { name: '姓名' }).fill('新同学')
    await dialog.getByRole('textbox', { name: '学工号' }).fill('230990199')
    await dialog.getByRole('checkbox', { name: '继续新建下一人' }).click()
    await dialog.getByRole('button', { name: '新建' }).click()
    await expect.poll(() => createUser.mock.calls.length).toBe(1)
    expect((createUser.mock.calls[0] as unknown as [{ payload: object }])[0].payload).toEqual({
      displayName: '新同学',
      userTypeId: TYPE.pupil,
      primaryOrgNodeId: UNIT.one,
      businessNo: '230990199',
    })
    // the next one begins at the same unit, with nobody's name
    await expect.element(dialog.getByRole('textbox', { name: '姓名' })).toHaveValue('')
    await expect
      .element(dialog.getByRole('button', { name: '所属单位: 1班 软件学院' }))
      .toBeVisible()
  })

  it('says under the field what somebody else has already', async () => {
    await open(
      { createUser: () => Effect.fail(apiError('USER_CONFLICT')) },
      { route: `/organization/users?unit=${UNIT.one}` },
    )
    await page.getByTestId('user-new').click()
    const dialog = page.getByRole('dialog', { name: '新建用户' })
    await dialog.getByRole('textbox', { name: '姓名' }).fill('新同学')
    const number = dialog.getByRole('textbox', { name: '学工号' })
    await number.fill('230990101')
    await dialog.getByRole('button', { name: '新建' }).click()
    await expect.element(number).toHaveAttribute('aria-invalid', 'true')
    await number.fill('230990102')
    await expect.element(number).not.toHaveAttribute('aria-invalid', 'true')
  })
})

describe('somebody beside the list', () => {
  const at = (query = '') => ({ route: `/organization/users?person=${person(1)}${query}` })

  it('says who they are and where they stand, each unit with what kind it is', async () => {
    await open({}, at())
    await expect.element(panel().getByRole('heading', { name: '学生1' })).toBeVisible()
    const steps = () =>
      [...document.querySelectorAll('[data-testid="unit-steps"] li')].map(
        (step) => step.textContent,
      )
    await expect.poll(steps).toEqual(['软件学院学院', '1班班级所属单位'])
  })

  it('goes along the list by the keys, on the same side of the next one', async () => {
    const getUser = vi.fn(({ params }: { params: { userId: string } }) =>
      Effect.succeed(detail({ user: { id: params.userId, displayName: params.userId.slice(-2) } })),
    )
    await open({ getUser }, at('&side=test/notes'))
    await expect.element(panel().getByRole('heading', { name: '01' })).toBeVisible()
    await expect.element(panel().getByText('1 / 4')).toBeVisible()
    await userEvent.keyboard('j')
    await expect.element(panel().getByRole('heading', { name: '02' })).toBeVisible()
    expect([said('person'), said('side')]).toEqual([person(2), 'test/notes'])
  })

  it('has a side for whatever another plugin keeps about them, under a tab', async () => {
    const Notes = ({ context }: { context: PersonContext }) => <p>{`${context.name}的备注`}</p>
    const Aside = ({ context }: { context: PersonContext }) => (
      <button type="button" onClick={() => context.onSection('test/notes')}>
        全部备注
      </button>
    )
    await open(
      {},
      {
        ...at(),
        manifest: {
          collections: {
            'iam/person-sections': [{ id: 'test/notes', label: '备注', order: 90 }],
          },
          slots: {
            'iam/person-section': [{ id: 'test/notes', order: 0 }],
            'iam/person-aside': [{ id: 'test/notes', order: 0 }],
          },
        },
        slots: {
          'iam/person-section': { 'test/notes': Notes },
          'iam/person-aside': { 'test/notes': Aside },
        },
      },
    )
    await panel().getByRole('button', { name: '全部备注' }).click()
    await expect.element(panel().getByText('学生1的备注')).toBeVisible()
    await expect
      .element(panel().getByRole('tab', { name: '备注' }))
      .toHaveAttribute('aria-selected', 'true')
    await panel().getByRole('tab', { name: '概况' }).click()
    await expect.element(panel().getByRole('heading', { name: '基本资料' })).toBeVisible()
  })

  it('says of an address that names nobody that there is nobody', async () => {
    await open({ getUser: () => Effect.fail(apiError('USER_NOT_FOUND')) }, at())
    await expect.element(panel().getByText('找不到该用户')).toBeVisible()
  })

  it('leaves out whatever the reader may not change', async () => {
    await open(
      {
        getUser: () => Effect.succeed(detail({ accountManageable: false })),
        listUserEntrances: () =>
          Effect.succeed({ entrances: [entrance({ bound: bound() })], manageable: false }),
      },
      at(),
    )
    // their name may be corrected; what lets them in is not this reader's
    await panel().getByRole('button', { name: '编辑' }).click()
    const dialog = page.getByRole('dialog', { name: '编辑基本资料' })
    await expect.element(dialog.getByRole('textbox', { name: '姓名' })).toBeVisible()
    await expect.element(dialog.getByRole('textbox', { name: '邮箱' })).not.toBeInTheDocument()
    await dialog.getByRole('button', { name: '取消' }).click()
    for (const name of ['停用', '调动', '更改', '设置密码', '清除密码']) {
      await expect
        .element(panel().getByRole('button', { name, exact: true }))
        .not.toBeInTheDocument()
    }
  })

  it('changes nothing of the platform’s own account', async () => {
    await open(
      { getUser: () => Effect.succeed(detail({ placement: { mode: 'tenant-root' } })) },
      at(),
    )
    await expect.element(panel().getByText('系统账户由系统维护，不能在此更改')).toBeVisible()
    await expect.element(panel().getByRole('button', { name: '编辑' })).not.toBeInTheDocument()
  })

  it('sends only what was changed, and nothing for what was emptied', async () => {
    const updateUser = vi.fn(() => Effect.succeed({ ok: true }))
    await open({ updateUser }, at())
    await panel().getByRole('button', { name: '编辑' }).click()
    const dialog = page.getByRole('dialog', { name: '编辑基本资料' })
    const save = dialog.getByRole('button', { name: '保存' })
    await expect.element(save).toBeDisabled()
    const email = dialog.getByRole('textbox', { name: '邮箱' })
    await email.fill('not an address')
    await userEvent.tab()
    await expect.element(email).toHaveAttribute('aria-invalid', 'true')
    await expect.element(save).toBeDisabled()
    await email.fill('')
    await save.click()
    await expect.poll(() => updateUser.mock.calls.length).toBe(1)
    expect((updateUser.mock.calls[0] as unknown as [object])[0]).toEqual({
      params: { userId: person(1) },
      payload: { version: 7, email: null },
    })
  })

  it('has a link sent to an address nobody proved', async () => {
    const createUserEmailVerification = vi.fn(() => Effect.succeed({ sent: true }))
    await open({ createUserEmailVerification }, at())
    await panel().getByRole('button', { name: '发送验证邮件' }).click()
    await expect.element(page.getByText('已向 one@example.edu 发送验证邮件')).toBeVisible()
    expect(createUserEmailVerification).toHaveBeenCalledTimes(1)
  })

  it('closes on the one who is deleted, and reads nothing of them again', async () => {
    const getUser = vi.fn(() => Effect.succeed(detail()))
    const changePeople = vi.fn(() => Effect.succeed({ changed: 1 }))
    await open({ getUser, changePeople }, at())
    await panel().getByTestId('person-more').click()
    await page.getByRole('menuitem', { name: '删除用户' }).click()
    const dialog = page.getByRole('dialog', { name: '删除「学生1」' })
    // the ones beside them may be read ahead at any time
    const reads = () =>
      (getUser.mock.calls as unknown as [{ params: { userId: string } }][]).filter(
        ([{ params }]) => params.userId === person(1),
      ).length
    const read = reads()
    await dialog.getByRole('button', { name: '删除' }).click()
    await expect.poll(() => said('person')).toBeNull()
    await expect.element(panel()).not.toBeInTheDocument()
    expect(changed(changePeople).change).toEqual({ kind: 'delete' })
    expect(reads()).toBe(read)
  })
})

describe('how somebody comes in', () => {
  const at = { route: `/organization/users?person=${person(1)}` }
  const cas = entrance({
    providerId: DOOR.cas,
    code: 'cas',
    name: '统一身份认证',
    type: 'cas',
    resolution: { mode: 'user-field', field: 'businessNo' },
    binding: null,
  })
  const github = entrance({
    providerId: DOOR.github,
    code: 'github',
    name: 'GitHub',
    type: 'github',
    resolution: { mode: 'binding-subject' },
    binding: { mode: 'self' },
  })
  const ways = () =>
    [...document.querySelectorAll('[data-testid="person-ways"] [data-way]')].map((way) =>
      [
        way.getAttribute('data-way'),
        way.getAttribute('data-open'),
        // after how it is drawn: its name, what it goes by and what can be done
        ...[...way.children].slice(1).map((part) => part.textContent),
      ].join('|'),
    )

  it('says of every way what it finds them by, and what is still wanting', async () => {
    await open(
      {
        getUser: () => Effect.succeed(detail({ user: { email: null } })),
        listUserEntrances: () =>
          Effect.succeed({
            entrances: [cas, entrance(), github, entrance({ ...github, admits: false })],
            manageable: true,
          }),
      },
      at,
    )
    await expect
      .poll(ways)
      .toEqual([
        'cas|true|统一身份认证按学工号 230990101 识别|',
        'local|false|邮箱密码需要先填写邮箱|填写邮箱',
        'github|false|GitHub尚未绑定，由本人登录后绑定|',
        'github|false|GitHub不适用于学生|',
      ])
    // what is wanting is filled in where they are edited
    await panel().getByRole('button', { name: '填写邮箱' }).click()
    await expect
      .element(page.getByRole('dialog').getByRole('textbox', { name: '邮箱' }))
      .toHaveFocus()
  })

  it('makes a password for them, to be handed over', async () => {
    const putUserAuthBinding = vi.fn(() => Effect.succeed({ id: 'b-1' }))
    await open(
      {
        listUserEntrances: () => Effect.succeed({ entrances: [entrance()], manageable: true }),
        putUserAuthBinding,
      },
      at,
    )
    await panel().getByRole('button', { name: '设置密码' }).click()
    const dialog = page.getByRole('dialog', { name: '设置「学生1」的登录密码' })
    const made = dialog.getByTestId('made-password').element().textContent
    expect(made).toMatch(/^(\w{4}-){3}\w{4}$/)
    await dialog.getByRole('button', { name: '重新生成' }).click()
    const again = dialog.getByTestId('made-password').element().textContent
    expect(again).not.toBe(made)
    await dialog.getByRole('button', { name: '设置密码' }).click()
    await expect.poll(() => putUserAuthBinding.mock.calls.length).toBe(1)
    expect((putUserAuthBinding.mock.calls[0] as unknown as [object])[0]).toEqual({
      params: { userId: person(1), providerId: DOOR.local },
      payload: { secret: again, temporary: false },
    })
  })

  it('makes one good for a single sign-in when that is asked for', async () => {
    const putUserAuthBinding = vi.fn(() => Effect.succeed({ id: 'b-1' }))
    await open(
      {
        listUserEntrances: () =>
          Effect.succeed({
            entrances: [entrance({ bound: bound({ hasCredential: true, temporary: true }) })],
            manageable: true,
          }),
        putUserAuthBinding,
      },
      at,
    )
    // what the last one was set for is said where it is changed
    await holds(panel().getByTestId('person-ways'), '下次登录时须修改密码')
    await panel().getByRole('button', { name: '重置密码' }).click()
    const dialog = page.getByRole('dialog', { name: '重置「学生1」的登录密码' })
    const once = dialog.getByRole('checkbox', { name: '要求下次登录时修改密码' })
    await expect.element(once).not.toBeChecked()
    await once.click()
    await dialog.getByRole('button', { name: '重置密码' }).click()
    await expect.poll(() => putUserAuthBinding.mock.calls.length).toBe(1)
    expect((putUserAuthBinding.mock.calls[0] as unknown as [object])[0]).toMatchObject({
      payload: { temporary: true },
    })
  })

  it('takes one that is typed only once it would do', async () => {
    const putUserAuthBinding = vi.fn(() => Effect.succeed({ id: 'b-1' }))
    await open(
      {
        listUserEntrances: () =>
          Effect.succeed({
            entrances: [entrance({ bound: bound({ hasCredential: true }) })],
            manageable: true,
          }),
        createUserAuthBindingAssessment: () => Effect.succeed({ checks: [] }),
        putUserAuthBinding,
      },
      at,
    )
    await panel().getByRole('button', { name: '重置密码' }).click()
    const dialog = page.getByRole('dialog', { name: '重置「学生1」的登录密码' })
    await dialog.getByRole('tab', { name: '手动输入' }).click()
    const field = dialog.getByLabelText('密码', { exact: true })
    await field.fill('short')
    await dialog.getByRole('button', { name: '重置密码' }).click()
    expect(putUserAuthBinding).not.toHaveBeenCalled()
    await field.fill('long enough for this')
    await expect.element(dialog.getByRole('button', { name: '重置密码' })).toBeEnabled()
    await dialog.getByRole('button', { name: '重置密码' }).click()
    await expect.poll(() => putUserAuthBinding.mock.calls.length).toBe(1)
  })

  it('takes a password away only after asking', async () => {
    const deleteUserAuthBinding = vi.fn(() => Effect.succeed({ ok: true }))
    await open(
      {
        listUserEntrances: () =>
          Effect.succeed({
            entrances: [entrance({ bound: bound({ hasCredential: true }) })],
            manageable: true,
          }),
        deleteUserAuthBinding,
      },
      at,
    )
    await panel().getByRole('button', { name: '清除密码' }).click()
    expect(deleteUserAuthBinding).not.toHaveBeenCalled()
    await page.getByRole('alertdialog').getByRole('button', { name: '清除密码' }).click()
    await expect.poll(() => deleteUserAuthBinding.mock.calls.length).toBe(1)
  })

  it('says of somebody no way takes that they cannot come in', async () => {
    await open(
      {
        listPeople: () => Effect.succeed(people([line(1, { state: 'shut' })])),
        listUserEntrances: () =>
          Effect.succeed({ entrances: [entrance({ admits: false })], manageable: true }),
      },
      at,
    )
    await holds(panel().getByTestId('person-shut'), '没有适用于学生的登录方式，该用户无法登录')
  })
})

describe('the side of how somebody comes in', () => {
  const session = (n: number, over: object = {}) => ({
    id: `00000000-0000-4000-8000-00000000000${String(n)}`,
    current: false,
    entrance: { name: '邮箱密码' },
    createdAt: '2026-05-01T04:00:00.000Z',
    lastUsedAt: '2026-05-02T04:00:00.000Z',
    expiresAt: '2026-06-01T04:00:00.000Z',
    clientIp: '10.0.0.8',
    userAgent: null,
    ...over,
  })
  const side = (identity: Stubs) =>
    renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(emptyManifest()) },
        identity: {
          getUser: () => Effect.succeed(detail()),
          listUserSessions: () =>
            Effect.succeed({ items: [session(1), session(2)], nextCursor: null }),
          listUserSignIns: () =>
            Effect.succeed({
              items: [
                {
                  id: 'a-1',
                  occurredAt: '2026-05-01T04:00:00.000Z',
                  outcome: 'failure',
                  entrance: null,
                  current: false,
                  clientIp: '10.0.0.9',
                  userAgent: null,
                },
              ],
              total: 1,
              page: 1,
              pageSize: 20,
            }),
          ...identity,
        },
      }),
      children: (
        <SignInsSide
          context={{
            userId: person(1),
            name: '学生1',
            onSection: () => {},
            onChanged: () => {},
          }}
        />
      ),
    })

  it('ends one session of theirs, or all of them, after asking', async () => {
    const deleteUserSession = vi.fn(() => Effect.succeed({ ok: true }))
    const deleteUserSessions = vi.fn(() => Effect.succeed({ ended: 2 }))
    await side({ deleteUserSession, deleteUserSessions })
    await expect.element(page.getByText('失败')).toBeVisible()
    await page.getByRole('button', { name: '结束会话' }).first().click()
    await page.getByRole('alertdialog').getByRole('button', { name: '结束会话' }).click()
    await expect.poll(() => deleteUserSession.mock.calls.length).toBe(1)
    await page.getByRole('button', { name: '结束全部会话' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '结束全部会话' }).click()
    await expect.poll(() => deleteUserSessions.mock.calls.length).toBe(1)
  })

  it('says so once to a reader beyond the account, and asks nothing of it', async () => {
    const listUserSessions = vi.fn(() => Effect.succeed({ items: [], nextCursor: null }))
    await side({
      getUser: () => Effect.succeed(detail({ accountManageable: false })),
      listUserSessions,
    })
    await expect.element(page.getByTestId('person-sign-ins-denied')).toBeVisible()
    expect(listUserSessions).not.toHaveBeenCalled()
  })
})
