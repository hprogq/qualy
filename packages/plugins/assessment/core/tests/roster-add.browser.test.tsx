import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { DEFAULT_VIEWPORT } from './support/claims-pages.tsx'
import {
  ago,
  type Candidate,
  CLASS_1,
  CLASS_2,
  CLASS_3,
  COLLEGE,
  DAY,
  NETWORK,
  numberOf,
  openRoster,
  type RosterScene,
  SOFTWARE,
  type SourcesDto,
  STAFF,
  STUDENT,
} from './support/roster-scene.tsx'
import { apiError } from './support/screen.tsx'

// Adding people to a round: a unit ticked with everybody in it, somebody
// looked up, or a list of numbers pasted, all in one place and added at once.

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

const person = (n: number, over: Partial<Candidate> = {}): Candidate => ({
  userId: `new-${String(n)}`,
  name: `新人${String(n)}`,
  businessNo: numberOf(500 + n),
  unitId: CLASS_1,
  unitName: '软件 1 班',
  userTypeId: STUDENT,
  stands: 'free',
  removedAt: null,
  reason: null,
  ...over,
})

const at = (
  id: string,
  name: string,
  parentId: string | null,
  [free, gone, inside]: readonly [number, number, number],
  over: Partial<SourcesDto['units'][number]> = {},
): SourcesDto['units'][number] => ({
  id,
  name,
  parentId,
  people: [{ userTypeId: STUDENT, free, gone, inside }],
  shut: 'none',
  ...over,
})

/** two students are left in the first class, one in the second was taken off, and the third is all there */
const SOURCES: SourcesDto = {
  units: [
    at(COLLEGE, '信息学院', null, [0, 0, 0], {
      people: [{ userTypeId: STAFF, free: 3, gone: 0, inside: 0 }],
      shut: 'all',
    }),
    at(SOFTWARE, '软件工程', COLLEGE, [0, 0, 0]),
    at(CLASS_1, '软件 1 班', SOFTWARE, [2, 0, 30]),
    at(CLASS_2, '软件 2 班', SOFTWARE, [0, 1, 31]),
    at(NETWORK, '网络工程', COLLEGE, [0, 0, 0]),
    at(CLASS_3, '网工 3 班', NETWORK, [0, 0, 33]),
  ],
  types: [
    { id: STUDENT, name: '学生', system: false },
    { id: STAFF, name: '教职工', system: false },
    { id: 'robots', name: '系统账户', system: true },
  ],
}

const GONE = person(9, {
  name: '何慧杰',
  unitId: CLASS_2,
  unitName: '软件 2 班',
  stands: 'gone',
  removedAt: ago(3 * DAY),
  reason: '误操作移出',
})
const PEOPLE = [person(1), person(2), GONE]

type Sought = { readonly query: { unitId?: string; search?: string } }
type Payload = { readonly payload: Record<string, unknown> }

const some = (people: readonly Candidate[]) => ({ people, many: people.length })
const findCandidates = ({ query }: Sought) => {
  const found = PEOPLE.filter(
    (one) =>
      (query.unitId === undefined ||
        query.unitId === one.unitId ||
        (query.unitId === SOFTWARE && one.unitId !== CLASS_3)) &&
      (query.search === undefined ||
        one.name.includes(query.search) ||
        one.businessNo!.includes(query.search)),
  )
  return Effect.succeed({
    free: some(found.filter((one) => one.stands === 'free')),
    gone: some(found.filter((one) => one.stands === 'gone')),
    inside: some([]),
  })
}

const dialog = () => page.getByTestId('add-people')
/** a unit of the tree: the box that takes it whole, and the key that opens its people */
const box = (name: string) => dialog().getByRole('checkbox', { name: `选择${name}`, exact: true })
const unit = (name: string) =>
  dialog()
    .getByRole('region', { name: '单位' })
    .getByRole('button', { name: new RegExp(`^${name}`) })
const group = (name: string) => dialog().getByRole('region', { name })
const find = () => dialog().getByRole('searchbox', { name: '搜索人员' })
const many = () => dialog().getByTestId('taken-many')

const open = async (scene: RosterScene = {}, width = 1440, height = 900) => {
  await page.viewport(width, height)
  const addParticipants = vi.fn((_: Payload) => Effect.succeed({ added: 2, readmitted: 1 }))
  await openRoster({
    ...scene,
    stubs: {
      getRosterSources: () => Effect.succeed(SOURCES),
      findCandidates,
      addParticipants,
      ...scene.stubs,
    },
  })
  await page.getByRole('button', { name: width < 768 ? '添加' : '添加参评人', exact: true }).click()
  await expect.element(dialog()).toBeVisible()
  return addParticipants
}

const paste = (text: string) => {
  const data = new DataTransfer()
  data.setData('text/plain', text)
  find()
    .element()
    .dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
}

describe('adding people to a round', () => {
  it('begins where the roster was drawn from, with only the units that have somebody left', async () => {
    await open()
    // everybody on the roster is under the college, and nobody new is a student there
    await expect.element(unit('软件 1 班')).toMatchTextContent('软件 1 班2')
    await expect.element(unit('软件 2 班')).toBeVisible()
    expect(unit('网工 3 班').elements()).toHaveLength(0)
    await expect.element(dialog()).toMatchTextContent('另有 1 个单位的人员均已在名单中')
    await dialog()
      .getByRole('button', { name: /另有 1 个单位/ })
      .click()
    await expect.element(unit('网工 3 班')).toBeVisible()
    // an account of the system's own is no kind anybody is asked about
    await dialog().getByRole('button', { name: '人员类型' }).click()
    const kinds = page.getByRole('dialog', { name: '人员类型' })
    await expect.element(kinds.getByRole('checkbox', { name: /学生/ })).toBeChecked()
    expect(kinds.getByText('系统账户').elements()).toHaveLength(0)
  })

  it('shows the first level of a large organization folded, and what is under it once opened', async () => {
    // seventy classes under two majors, and nobody standing at the college itself
    const majors = [SOFTWARE, NETWORK]
    const classes = Array.from({ length: 70 }, (_, n) =>
      at(`class-${String(n)}`, `${String(n + 1)} 班`, majors[n % 2]!, [1, 0, 0]),
    )
    await open({
      stubs: {
        getRosterSources: () =>
          Effect.succeed({
            ...SOURCES,
            units: [
              at(COLLEGE, '信息学院', null, [0, 0, 0]),
              at(SOFTWARE, '软件工程', COLLEGE, [0, 0, 0]),
              ...classes.filter(({ parentId }) => parentId === SOFTWARE),
              at(NETWORK, '网络工程', COLLEGE, [0, 0, 0]),
              ...classes.filter(({ parentId }) => parentId === NETWORK),
            ],
          }),
      },
    })
    await expect.element(unit('软件工程')).toMatchTextContent('软件工程35')
    await expect.element(unit('网络工程')).toMatchTextContent('网络工程35')
    // what everything is under is no choice, and says nothing of what is folded
    expect(unit('信息学院').elements()).toHaveLength(0)
    const software = dialog().getByRole('button', { name: /软件工程$/, expanded: true })
    await software.click()
    await expect.element(unit('1 班')).not.toBeInTheDocument()
    await dialog()
      .getByRole('button', { name: /软件工程$/, expanded: false })
      .click()
    await box('1 班').click()
    await expect.element(many()).toHaveTextContent('已选 1 人')
  })

  it('takes a unit whole and lets one of its people go again', async () => {
    const add = await open()
    // everybody left anywhere under the unit that is open, which here is all there are
    await dialog().getByRole('button', { name: '全选', exact: true }).click()
    await expect.element(many()).toHaveTextContent('已选 2 人')
    await expect.element(box('软件 1 班')).toBeChecked()
    await unit('软件 1 班').click()
    await expect.element(box('新人1')).toBeChecked()
    await box('新人1').click()
    await expect.element(many()).toHaveTextContent('已选 1 人')
    // somebody who was taken off is not taken back with their unit, only by name
    await unit('软件 2 班').click()
    await expect.element(group('曾移出名单')).toMatchTextContent(/何慧杰.*误操作移出/)
    await expect.element(box('何慧杰')).not.toBeChecked()
    await box('何慧杰').click()
    await expect.element(dialog().getByTestId('add-warning')).toMatchTextContent('1 人曾移出名单')
    await dialog().getByRole('button', { name: '添加 2 人' }).click()
    await expect.poll(() => add.mock.calls.length).toBe(1)
    expect(add.mock.calls[0]![0].payload).toEqual({
      units: [{ unitId: COLLEGE, whole: true }],
      userTypeIds: [STUDENT],
      except: ['new-1'],
      userIds: ['new-9'],
    })
    await expect.element(dialog()).not.toBeInTheDocument()
  })

  it('finds somebody by name or number, and units by what they are called', async () => {
    await open()
    await find().fill('何')
    await expect.element(group('曾移出名单')).toMatchTextContent(/何慧杰.*软件 2 班/)
    await box('何慧杰').click()
    await find().fill('软件 1')
    await group('符合条件的单位').getByRole('checkbox').click()
    await expect.element(many()).toHaveTextContent('已选 3 人')
    await dialog().getByRole('button', { name: '查看所选' }).click()
    await expect.element(dialog()).toMatchTextContent(/软件 1 班.*2 人/)
    await expect.element(dialog().getByText('何慧杰')).toBeVisible()
    await dialog().getByRole('button', { name: '清空' }).click()
    await expect.element(dialog()).toMatchTextContent('尚未选择人员')
  })

  it('takes whoever a pasted list finds, and says what became of the others', async () => {
    const findCandidatesByNumber = vi.fn((_: Payload) =>
      Effect.succeed({
        people: [...PEOPLE, person(30, { name: '孙成', stands: 'inside' })],
        missing: ['2023149901'],
      }),
    )
    await open({ stubs: { findCandidatesByNumber } })
    await find().click()
    paste(`${numberOf(501)}\n${numberOf(502)}\n${numberOf(509)}\n${numberOf(530)}\n2023149901`)
    await expect.element(dialog()).toMatchTextContent('粘贴的 5 个学工号')
    expect(findCandidatesByNumber.mock.calls[0]![0].payload['numbers']).toHaveLength(5)
    await expect.element(group('未找到')).toMatchTextContent('2023149901')
    await expect.element(group('曾移出名单')).toMatchTextContent('何慧杰')
    await expect.element(group('已在名单中')).toMatchTextContent('已在名单中')
    expect(group('已在名单中').getByRole('checkbox').elements()).toHaveLength(0)
    // whoever is new is what the list was pasted for; the others wait to be asked for
    await expect.element(many()).toHaveTextContent('已选 2 人')
    await expect.element(box('何慧杰')).not.toBeChecked()
    await dialog().getByRole('button', { name: '清除' }).click()
    await expect.element(unit('软件 1 班')).toBeVisible()
    await expect.element(many()).toHaveTextContent('已选 2 人')
  })

  it('says before anybody is added who could not file anything from where they stand', async () => {
    await open()
    await dialog().getByRole('button', { name: '人员类型' }).click()
    await page
      .getByRole('dialog', { name: '人员类型' })
      .getByRole('checkbox', { name: /教职工/ })
      .click()
    await userEvent.keyboard('{Escape}')
    await box('信息学院').click()
    await expect.element(many()).toHaveTextContent('已选 5 人')
    await expect
      .element(dialog().getByTestId('add-warning'))
      .toMatchTextContent('3 人加入后不能申报任何项目')
  })

  it('opens on the numbers a list was found without', async () => {
    const people = [person(1)]
    await page.viewport(1440, 900)
    await openRoster({
      stubs: {
        getRosterSources: () => Effect.succeed(SOURCES),
        findCandidates,
        findCandidatesByNumber: () => Effect.succeed({ people, missing: [] }),
        listRoster: () =>
          Effect.succeed({
            items: [],
            total: 0,
            page: 1,
            pageSize: 50,
            facts: [],
            units: [],
            firstId: null,
            at: null,
            groups: [],
            scoredAt: null,
            scoring: false,
            missing: [
              {
                number: numberOf(501),
                name: '新人1',
                removedAt: null,
                unitName: '软件 1 班',
              },
            ],
          }),
      },
      at: `?no=${numberOf(501)}`,
    })
    await page.getByTestId('missing-numbers').click()
    await page.getByRole('button', { name: '添加到名单' }).click()
    await expect.element(box('新人1')).toBeChecked()
    await expect.element(many()).toHaveTextContent('已选 1 人')
  })

  it('says why where there is nobody somebody could add', async () => {
    await open({ stubs: { getRosterSources: () => Effect.succeed({ units: [], types: [] }) } })
    await expect.element(dialog()).toMatchTextContent('你还没有可管理的组织单位')
    await expect.element(dialog().getByRole('button', { name: '添加', exact: true })).toBeDisabled()
  })

  it('keeps what was chosen where it could not be added, and says why', async () => {
    await open({
      stubs: { addParticipants: () => Effect.fail(apiError('ASSESSMENT_BATCH_READ_ONLY')) },
    })
    await box('软件 1 班').click()
    await dialog().getByRole('button', { name: '添加 2 人' }).click()
    await expect.element(dialog().getByRole('alert')).toBeVisible()
    await expect.element(many()).toHaveTextContent('已选 2 人')
  })
})

describe('the same in the hand', () => {
  it('has the units first, and the people of one after it was opened', async () => {
    const add = await open({}, 390, 844)
    await expect.element(unit('软件 1 班')).toBeVisible()
    expect(dialog().getByText('新人1').elements()).toHaveLength(0)
    await unit('软件 1 班').click()
    await dialog().getByText('新人1').click()
    await expect.element(many()).toHaveTextContent('已选 1 人')
    await dialog().getByRole('button', { name: '返回单位' }).click()
    await expect.element(box('软件 1 班')).toBePartiallyChecked()
    await dialog().getByRole('button', { name: '添加 1 人' }).click()
    await expect.poll(() => add.mock.calls.length).toBe(1)
    expect(add.mock.calls[0]![0].payload).toEqual({ userIds: ['new-1'] })
  })
})
