import type { ApiResult } from '@qualy/web-runtime/api'
import type { authApi } from '@qualy/plugin-auth/client/api'

// People as the page of them is answered: typed from the api, so that a
// fixture that no longer matches it does not compile.

type Answer<Name extends 'getPeopleFrame' | 'listPeople' | 'getUser' | 'listUserEntrances'> =
  ApiResult<typeof authApi, 'identity', Name>
export type Line = Answer<'listPeople'>['items'][number]
export type Detail = Answer<'getUser'>
export type Entrance = Answer<'listUserEntrances'>['entrances'][number]

export const id = (kind: number, n: number) =>
  `${String(kind).repeat(8)}-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`

export const KIND = { college: id(1, 1), class: id(1, 2) } as const
export const UNIT = { college: id(2, 1), one: id(2, 2), two: id(2, 3), away: id(2, 4) } as const
export const TYPE = { pupil: id(3, 1), staff: id(3, 2), closed: id(3, 3) } as const
export const DOOR = { cas: id(5, 1), local: id(5, 2), github: id(5, 3) } as const
export const person = (n: number) => id(4, n)

export const frame: Answer<'getPeopleFrame'> = {
  units: [
    {
      id: UNIT.college,
      name: '软件学院',
      parentId: null,
      orgTypeId: KIND.college,
      manageable: true,
    },
    { id: UNIT.one, name: '1班', parentId: UNIT.college, orgTypeId: KIND.class, manageable: true },
    { id: UNIT.two, name: '2班', parentId: UNIT.college, orgTypeId: KIND.class, manageable: true },
    {
      id: UNIT.away,
      name: '3班',
      parentId: UNIT.college,
      orgTypeId: KIND.class,
      manageable: false,
    },
  ],
  orgTypes: [
    { id: KIND.college, name: '学院' },
    { id: KIND.class, name: '班级' },
  ],
  userTypes: [
    { id: TYPE.pupil, name: '学生', assignable: true, stands: [KIND.class] },
    { id: TYPE.staff, name: '教职工', assignable: true, stands: null },
    { id: TYPE.closed, name: '临时人员', assignable: false, stands: null },
  ],
  ways: [
    { id: DOOR.cas, name: '统一身份认证', takes: null, by: 'businessNo' },
    { id: DOOR.local, name: '邮箱密码', takes: [TYPE.staff], by: 'email' },
  ],
}

export const line = (n: number, over: Partial<Line> = {}): Line => ({
  id: person(n),
  displayName: `学生${String(n)}`,
  businessNo: `2309901${String(n).padStart(2, '0')}`,
  email: null,
  unit: { id: UNIT.one, name: '1班' },
  userType: { id: TYPE.pupil, name: '学生' },
  roles: [],
  lastSignInAt: null,
  state: 'never',
  manageable: true,
  ...over,
})

const counted = <Row>(rows: readonly Row[], of: (row: Row) => string) => {
  const many = new Map<string, number>()
  for (const row of rows) many.set(of(row), (many.get(of(row)) ?? 0) + 1)
  return [...many].map(([key, count]) => ({ key, many: count }))
}
const facts = (column: string, values: readonly { key: string; many: number }[]) => ({
  column,
  filled: values.reduce((sum, { many }) => sum + many, 0),
  blank: 0,
  kinds: values.length,
  values: [...values],
  repeated: 0,
  lengths: null,
  scale: null,
})

export const people = (
  items: readonly Line[],
  over: Partial<Answer<'listPeople'>> = {},
): Answer<'listPeople'> => ({
  total: items.length,
  page: 1,
  pageSize: 50,
  facts: [
    facts(
      'state',
      counted(items, ({ state }) => state),
    ),
    facts(
      'type',
      counted(items, ({ userType }) => userType.id),
    ),
  ],
  firstId: items[0]?.id ?? null,
  at: null,
  items: [...items],
  units: counted(items, ({ unit }) => unit.id).map(({ key, many }) => ({ id: key, many })),
  roles: [],
  missing: [],
  ...over,
})

export const detail = (
  over: Omit<Partial<Detail>, 'user'> & { readonly user?: Partial<Detail['user']> } = {},
): Detail => {
  const { user, ...rest } = over
  return {
    user: {
      id: person(1),
      displayName: '学生1',
      businessNo: '230990101',
      email: 'one@example.edu',
      emailVerifiedAt: null,
      status: 'active',
      version: 7,
      userType: { id: TYPE.pupil, code: 'pupil', name: '学生' },
      primaryOrgNode: { id: UNIT.one, name: '1班' },
      manageable: true,
      ...user,
    },
    preferredLocale: null,
    orgPath: [
      { id: UNIT.college, name: '软件学院', orgTypeName: '学院' },
      { id: UNIT.one, name: '1班', orgTypeName: '班级' },
    ],
    placement: { mode: 'allow-list', orgTypeIds: [KIND.class] },
    roles: [],
    lastSignInAt: null,
    accountManageable: true,
    ...rest,
  }
}

export const entrance = (over: Partial<Entrance> = {}): Entrance => ({
  providerId: DOOR.local,
  code: 'local',
  name: '邮箱密码',
  type: 'local',
  icon: null,
  status: 'active',
  admits: true,
  resolution: { mode: 'user-field', field: 'email' },
  binding: {
    mode: 'managed',
    secret: { label: '密码', hint: null, minLength: 12, maxLength: 128 },
  },
  lastSignInAt: null,
  bound: null,
  ...over,
})
export const bound = (over: Partial<NonNullable<Entrance['bound']>> = {}) => ({
  id: id(6, 1),
  subject: null,
  displayLabel: null,
  boundAt: '2026-01-05T08:00:00.000Z',
  lastUsedAt: null,
  hasCredential: false,
  temporary: false,
  ...over,
})
