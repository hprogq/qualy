import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import type { ChosenPeople } from '@qualy/ui-contract'
import type { ApiResult, ClientOf } from '@qualy/web-runtime/api'
import type { authApi } from '../src/client/api.ts'
import PeoplePicker from '../src/client/iam/PeoplePicker.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// Choosing people out of the directory: by unit with how many can be chosen
// there, by name, and by a list of numbers. A unit is chosen as the unit, so
// who that comes to is asked of the directory once it is wanted.

type Sources = ApiResult<typeof authApi, 'identity', 'getPeopleUnits'>
type Person = ApiResult<typeof authApi, 'identity', 'findPeople'>['people'][number]
type Named = Parameters<ClientOf<typeof authApi>['identity']['namePeople']>[0]['payload']

const STAFF = '11111111-1111-4111-8111-111111111101'
const PUPIL = '11111111-1111-4111-8111-111111111102'
const unit = (n: number) => `22222222-2222-4222-8222-22222222220${String(n)}`
const who = (n: number) => `33333333-3333-4333-8333-33333333330${String(n)}`

const sources: Sources = {
  units: [
    { id: unit(1), name: '示例大学', parentId: null, orgTypeId: 'u', people: [] },
    {
      id: unit(2),
      name: '软件学院',
      parentId: unit(1),
      orgTypeId: 'c',
      people: [{ userTypeId: STAFF, many: 3 }],
    },
    {
      id: unit(3),
      name: '一班',
      parentId: unit(2),
      orgTypeId: 'k',
      people: [{ userTypeId: PUPIL, many: 40 }],
    },
    // nobody stands here, nor below it
    { id: unit(4), name: '空学院', parentId: unit(1), orgTypeId: 'c', people: [] },
  ],
  userTypes: [
    { id: STAFF, name: '教职工' },
    { id: PUPIL, name: '学生' },
  ],
  orgTypes: [],
}
const person = (n: number, over: Partial<Person> = {}): Person => ({
  id: who(n),
  displayName: `教师${String(n)}`,
  businessNo: `T00${String(n)}`,
  unitId: unit(2),
  userTypeId: STAFF,
  status: 'active',
  ...over,
})
const people = [
  person(1),
  person(2),
  person(3),
  person(4, { displayName: '停用者', status: 'disabled' }),
  person(5, { displayName: '学生甲', userTypeId: PUPIL, unitId: unit(3) }),
]

const named = vi.fn((_: { payload: Named }) =>
  Effect.succeed({ userIds: [who(1), who(3)], many: 2 }),
)
let chosen: ChosenPeople = { count: 0, people: () => Promise.resolve([]) }

const open = (userTypeIds?: readonly string[]) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      identity: {
        getPeopleUnits: () => Effect.succeed(sources),
        findPeople: ({ query }: { query: { unitId?: string; search?: string } }) => {
          const found = people.filter(
            (one) =>
              (query.unitId === undefined || one.unitId === query.unitId) &&
              (query.search === undefined || one.displayName.includes(query.search)),
          )
          return Effect.succeed({ people: found, many: found.length })
        },
        findPeopleByNumber: ({ payload }: { payload: { numbers: readonly string[] } }) =>
          Effect.succeed({
            people: people.filter((one) => payload.numbers.includes(one.businessNo ?? '')),
            missing: payload.numbers.filter((no) => !people.some((one) => one.businessNo === no)),
          }),
        namePeople: named,
      },
    }),
    children: (
      <div style={{ display: 'flex', width: 400, height: 560, flexDirection: 'column' }}>
        <PeoplePicker
          context={{
            title: '人员',
            ...(userTypeIds === undefined ? {} : { userTypeIds }),
            onChange: (next) => {
              chosen = next
            },
          }}
        />
      </div>
    ),
  })

const unitRow = (id: string) => page.elementLocator(document.querySelector(`[data-unit="${id}"]`)!)
const personRow = (id: string) => document.querySelector<HTMLElement>(`[data-person="${id}"]`)

afterEach(() => {
  named.mockClear()
})

describe('choosing people out of the directory', () => {
  it('counts at each unit whom it may choose, and leaves out the ones with nobody', async () => {
    await open([STAFF])
    await expect.element(page.getByRole('button', { name: /软件学院/ })).toBeVisible()
    expect(unitRow(unit(2)).element().textContent).toContain('3')
    // forty stand there, and none of them of the kind that is wanted
    expect(document.querySelector(`[data-unit="${unit(3)}"]`)).toBeNull()
    expect(document.querySelector(`[data-unit="${unit(4)}"]`)).toBeNull()
  })

  it('chooses a unit as the unit, less whoever is let go of again', async () => {
    await open([STAFF])
    await page.getByRole('checkbox', { name: '选择软件学院' }).click()
    await expect.poll(() => chosen.count).toBe(3)
    await page.getByRole('button', { name: /软件学院/ }).click()
    await page.getByRole('checkbox', { name: '选择教师2' }).click()
    await expect.poll(() => chosen.count).toBe(2)
    expect(await chosen.people()).toEqual([who(1), who(3)])
    expect(named.mock.calls[0]![0].payload).toEqual({
      // everybody who can be chosen anywhere, which the unit above says as well
      units: [{ unitId: unit(1), whole: true }],
      except: [who(2)],
      userTypeIds: [STAFF],
    })
  })

  it('names people taken one by one without asking who they are', async () => {
    await open()
    await page.getByRole('searchbox').fill('教师')
    await page.getByRole('checkbox', { name: '选择教师3' }).click()
    await expect.poll(() => chosen.count).toBe(1)
    expect(await chosen.people()).toEqual([who(3)])
    expect(named).not.toHaveBeenCalled()
  })

  it('finds somebody who cannot be chosen, and says why', async () => {
    await open([STAFF])
    await page.getByRole('searchbox').fill('停用')
    await expect.poll(() => personRow(who(4))?.textContent).toContain('已停用')
    expect(personRow(who(4))!.querySelector('input, [role="checkbox"]')).toBeNull()
    await page.getByRole('searchbox').fill('学生')
    await expect.poll(() => personRow(who(5))?.textContent).toContain('用户类型不符')
    // and where they stand, though nobody is chosen there
    expect(personRow(who(5))!.textContent).toContain('一班')
  })

  it('takes whom a pasted list names, and says which numbers are nobody’s', async () => {
    await open([STAFF])
    const field = page.getByRole('searchbox')
    await field.fill('T001 T002 T004 T900')
    await field
      .element()
      .dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      )
    await expect.poll(() => chosen.count).toBe(2)
    expect(await chosen.people()).toEqual([who(1), who(2)])
    const group = (name: string) => page.getByRole('region', { name }).query()?.textContent
    await expect.poll(() => group('未找到')).toContain('T900')
    expect(group('不能选择')).toContain('停用者')
    // what was typed is not looked for after all, once it would have gone out
    await new Promise((rest) => setTimeout(rest, 400))
    expect(group('未找到')).toContain('T900')
  })
})
