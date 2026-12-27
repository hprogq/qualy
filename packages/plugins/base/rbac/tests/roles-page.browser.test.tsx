import { Effect } from 'effect'
import { later, standing } from '@qualy/testkit/browser'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { addressNow } from '@qualy/testkit/browser'
import type { ApiResult, ClientOf } from '@qualy/web-runtime/api'
import type { accessApi } from '../src/client/api.ts'
import RolesPage from '../src/client/RolesPage.tsx'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The roles: all of them at once by what they may do, whom they may appoint
// and who may hold them, and one by one. Whatever is changed anywhere on the
// page is one set of changes, saved by one bar.

type Rules = ApiResult<typeof accessApi, 'access', 'getRoleRules'>
type Role = Rules['roles'][number]
type Permission = ApiResult<typeof accessApi, 'access', 'listPermissions'>['permissions'][number]
type Grant = ApiResult<typeof accessApi, 'access', 'listRoleGrants'>['items'][number]
type Calls = ClientOf<typeof accessApi>['access']
type Changes = Parameters<Calls['changeRoleRules']>[0]['payload']

const id = (kind: number, n: number) =>
  `${String(kind).repeat(8)}-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`
const STUDENT = id(1, 1)
const STAFF = id(1, 2)
const COLLEGE = id(2, 1)
const CLASS = id(2, 2)
const ROLE = {
  tutor: id(3, 1),
  dean: id(3, 2),
  monitor: id(3, 3),
  draft: id(3, 4),
  admin: id(3, 5),
  desk: id(3, 6),
} as const

const role = (over: Partial<Role> & Pick<Role, 'id' | 'name'>): Role => ({
  code: over.id,
  description: null,
  kind: 'org',
  status: 'active',
  holdsEveryPermission: false,
  systemKey: null,
  assignable: true,
  version: 3,
  grantCount: over.people ?? 0,
  everGranted: (over.people ?? 0) > 0,
  permissions: ['test.review'],
  unavailablePermissions: [],
  holderPolicy: { mode: 'allow-list', userTypeIds: [STAFF] },
  anchorPolicy: { mode: 'allow-list', orgTypeIds: [COLLEGE] },
  appoints: [],
  people: 0,
  grantable: true,
  byUserType: [],
  byOrgType: [],
  ...over,
})

const permission = (over: Partial<Permission> & Pick<Permission, 'code' | 'name'>): Permission => ({
  plugin: 'test',
  description: null,
  groupKey: 'work',
  group: '业务',
  target: 'org-node',
  ...over,
})

const permissions: readonly Permission[] = [
  permission({ code: 'test.review', name: '审核申报', description: '审核提交的申报' }),
  permission({ code: 'test.read', name: '查看申报' }),
  permission({ code: 'iam.grant.manage', name: '授予角色', groupKey: 'access', group: '授权' }),
  permission({ code: 'test.formula', name: '编写公式', target: 'tenant' }),
  permission({
    code: 'iam.tenant-grant.manage',
    name: '授予机构级角色',
    groupKey: 'access',
    group: '授权',
    target: 'tenant',
  }),
]

const rules = (over: Partial<Rules> = {}): Rules => ({
  roles: [
    role({
      id: ROLE.admin,
      name: '机构管理员',
      kind: 'tenant',
      systemKey: 'tenant-admin',
      holdsEveryPermission: true,
      holderPolicy: { mode: 'allow-list', userTypeIds: [] },
      anchorPolicy: null,
      people: 1,
      byUserType: [{ id: STAFF, people: 1 }],
    }),
    role({
      id: ROLE.desk,
      name: '公式编写',
      kind: 'tenant',
      permissions: ['test.formula'],
      anchorPolicy: null,
    }),
    role({
      id: ROLE.dean,
      name: '院长',
      permissions: ['test.review', 'iam.grant.manage'],
      appoints: [ROLE.tutor],
      people: 2,
      byUserType: [{ id: STAFF, people: 2 }],
      byOrgType: [{ id: COLLEGE, people: 2 }],
    }),
    role({ id: ROLE.monitor, name: '督查', holderPolicy: { mode: 'unrestricted' } }),
    role({
      id: ROLE.tutor,
      name: '辅导员',
      description: '审核所在年级的申报',
      people: 58,
      byUserType: [{ id: STAFF, people: 58 }],
      byOrgType: [{ id: COLLEGE, people: 58 }],
    }),
    role({
      id: ROLE.draft,
      name: '审核助理',
      status: 'draft',
      anchorPolicy: { mode: 'allow-list', orgTypeIds: [] },
    }),
  ],
  userTypes: [
    { id: STAFF, name: '教职工' },
    { id: STUDENT, name: '学生' },
  ],
  orgTypes: [
    { id: COLLEGE, name: '学院' },
    { id: CLASS, name: '班级' },
  ],
  capabilities: { canManage: true, canAppoint: true },
  ...over,
})

const grant = (n: number, over: Partial<Grant> = {}): Grant => ({
  id: id(4, n),
  userId: id(5, n),
  userDisplayName: `教师${String(n)}`,
  userBusinessNo: `T${String(n)}`,
  grantedAt: '2026-09-01T02:00:00.000Z',
  roleId: ROLE.tutor,
  roleCode: 'tutor',
  roleName: '辅导员',
  roleKind: 'org',
  roleStatus: 'active',
  target: { kind: 'org-node', orgNodeId: id(6, 1), orgNodeName: '软件学院', coverage: 'subtree' },
  manageable: true,
  scoped: false,
  resource: null,
  validFrom: null,
  validUntil: null,
  ...over,
})

const saved = vi.fn((_: { payload: Changes }) => Effect.succeed({ ok: true as const }))
const made = vi.fn((_: Parameters<Calls['createRole']>[0]) =>
  Effect.succeed({ id: ROLE.draft, status: 'draft' as const, version: 1 }),
)
const status = vi.fn((_: Parameters<Calls['setRoleStatus']>[0]) => Effect.succeed({ version: 4 }))
const back = vi.fn((_: Parameters<Calls['takeRolesBack']>[0]) =>
  Effect.succeed({ ok: true as const }),
)

const open = (address = '/roles', over: Partial<Rules> = {}, stubs: object = {}) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      access: {
        getRoleRules: () => Effect.succeed(rules(over)),
        listPermissions: () => Effect.succeed({ permissions }),
        listRoleGrants: ({ query }: { query: { search?: string } }) => {
          const items = [
            grant(1),
            grant(2, {
              scoped: true,
              resource: { namespace: 'test', type: 'round', id: '1' },
              validUntil: '2026-12-31T15:59:59.000Z',
            }),
            grant(3),
          ].filter((one) => one.userDisplayName.includes(query.search ?? ''))
          return Effect.succeed({
            items,
            nextCursor: null,
            total: items.length,
            page: 1,
            pageSize: 50,
          })
        },
        changeRoleRules: saved,
        createRole: made,
        setRoleStatus: status,
        takeRolesBack: back,
        ...stubs,
      },
    }),
    routes: [{ path: '/roles', element: <RolesPage /> }],
    route: address,
  })

const none = { allow: [], forbid: [] }
const NOTHING: Changes = {
  permissions: none,
  userTypes: { ...none, everybody: [] },
  orgTypes: { ...none, everywhere: [] },
  appointments: none,
}
const tick = (row: string, column: string) =>
  page.getByRole('button', { name: `${row}，${column}`, exact: true })
const save = async () => {
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect.poll(() => saved.mock.calls.length).toBe(1)
  return saved.mock.calls[0]![0].payload
}

afterEach(() => {
  for (const one of [saved, made, status, back]) one.mockClear()
})

describe('all the roles', () => {
  it('stands in its own shape while it is read, of one role or of them all', async () => {
    await page.viewport(1440, 900)
    const all = later(rules())
    const { unmount } = await open('/roles', {}, { getRoleRules: all.read })
    await expect.element(page.getByRole('status', { name: '加载中' })).toBeInTheDocument()
    const parts = [
      page.getByRole('heading', { level: 2, name: '全部角色' }),
      page.getByRole('tab', { name: '权限总表' }),
    ]
    const before = standing(...parts)
    all.come()
    await expect.element(page.getByRole('table', { name: '权限总表' })).toBeVisible()
    expect(standing(...parts)).toEqual(before)
    await unmount()
    // the one an address names is not called by the name of all of them
    await open(`/roles?role=${ROLE.tutor}&tab=people`, {}, { getRoleRules: () => Effect.never })
    await expect
      .element(page.getByRole('tab', { name: '任职人员' }))
      .toHaveAttribute('aria-selected', 'true')
    expect(page.getByRole('heading', { level: 2, name: '全部角色' }).elements()).toHaveLength(0)
  })

  it('stand by how far they reach, with how many hold each', async () => {
    await open()
    const contents = page.getByRole('navigation')
    await expect.element(contents.getByRole('button', { name: '辅导员' })).toBeVisible()
    const said = contents.element().textContent ?? ''
    expect(said.indexOf('机构级')).toBeLessThan(said.indexOf('机构管理员'))
    expect(said.indexOf('组织级')).toBeGreaterThan(said.indexOf('公式编写'))
    expect(said).toContain('58')
    // one that is not in use yet says so
    expect(said).toMatch(/审核助理未启用/)
  })

  it('are told apart by what they may do, and changed there', async () => {
    await open()
    await tick('查看申报', '辅导员').click()
    await tick('审核申报', '院长').click()
    await expect.element(page.getByText('2 处修改未保存')).toBeVisible()
    await expect.element(page.getByText('影响 2 个角色的任职人员')).toBeVisible()
    expect(await save()).toEqual({
      ...NOTHING,
      permissions: {
        allow: [{ roleId: ROLE.tutor, code: 'test.read' }],
        forbid: [{ roleId: ROLE.dean, code: 'test.review' }],
      },
    })
    await expect.element(page.getByText('2 处修改未保存')).not.toBeInTheDocument()
  })

  it('of the whole institution are a table of their own, where one carries everything', async () => {
    await open()
    await page.getByRole('tab', { name: '机构级' }).click()
    await expect.element(tick('编写公式', '公式编写')).toBeVisible()
    // the administrator's ticks are what the role is, and not to be pressed
    expect(tick('编写公式', '机构管理员').query()).toBeNull()
  })

  it('appoint only within their level, never in a circle, and only with the permission to', async () => {
    await open('/roles?tab=appoint')
    const table = page.getByRole('table', { name: '可任命的角色' })
    await expect.element(tick('院长', '督查')).toBeVisible()
    // the tutor carries no permission to give roles, and is no giver
    expect(table.getByRole('rowheader', { name: '辅导员' }).query()).toBeNull()
    expect(tick('院长', '公式编写').query()).toBeNull()
    expect(tick('院长', '院长').query()).toBeNull()
    await tick('院长', '督查').click()
    await tick('院长', '辅导员').click()
    expect((await save()).appointments).toEqual({
      allow: [{ roleId: ROLE.dean, targetRoleId: ROLE.monitor }],
      forbid: [{ roleId: ROLE.dean, targetRoleId: ROLE.tutor }],
    })
  })

  it('lose their appointments with the permission those stood on', async () => {
    await open()
    await tick('授予角色', '院长').click()
    await expect.element(page.getByText('「院长」将不能再任命其他角色')).toBeVisible()
    expect(await save()).toEqual({
      ...NOTHING,
      permissions: { allow: [], forbid: [{ roleId: ROLE.dean, code: 'iam.grant.manage' }] },
      appointments: { allow: [], forbid: [{ roleId: ROLE.dean, targetRoleId: ROLE.tutor }] },
    })
  })

  it('keep a condition somebody stands on, and lead to who that is', async () => {
    await open('/roles?tab=who')
    await tick('辅导员', '教职工').click()
    const dialog = page.getByRole('alertdialog')
    await expect.element(dialog.getByText(/58 名「辅导员」属于「教职工」/)).toBeVisible()
    await dialog.getByRole('button', { name: '查看任职人员' }).click()
    await expect.poll(addressNow).toContain(`role=${ROLE.tutor}`)
    expect(addressNow()).toContain('tab=people')
    expect(saved).not.toHaveBeenCalled()
  })

  it('open to anybody become a list of the others when one kind is taken away', async () => {
    await open('/roles?tab=who')
    await tick('督查', '学生').click()
    await expect.element(tick('督查', '教职工')).toHaveAttribute('aria-pressed', 'true')
    expect((await save()).userTypes).toEqual({
      allow: [],
      forbid: [{ roleId: ROLE.monitor, userTypeId: STUDENT }],
      everybody: [],
    })
  })
})

describe('one role', () => {
  it('shows what it may do group by group, and marks what is not saved yet', async () => {
    await open(`/roles?role=${ROLE.tutor}`)
    await expect.element(page.getByText('审核所在年级的申报')).toBeVisible()
    const row = () => document.querySelector('[data-permission="test.read"]')!
    await page.getByRole('checkbox', { name: '查看申报' }).click()
    await expect.poll(() => row().textContent).toContain('新增')
    // only the permissions a role of its level can carry
    expect(document.querySelector('[data-permission="test.formula"]')).toBeNull()
    await expect.element(page.getByText('影响 58 名任职人员')).toBeVisible()
    // the ones that are nearly the same, by what is on the page now
    const aside = page.getByRole('complementary')
    await expect.element(aside.getByRole('button', { name: '督查' })).toBeVisible()
    expect(aside.element().textContent).toContain('督查相差 1 项')
    await page.getByRole('button', { name: '放弃修改' }).click()
    await expect.poll(() => row().textContent).not.toContain('新增')
  })

  it('takes or drops a whole group at once', async () => {
    await open(`/roles?role=${ROLE.tutor}`)
    await page.getByRole('button', { name: '全选「业务」' }).click()
    await expect.element(page.getByText('1 处修改未保存')).toBeVisible()
    await page.getByRole('button', { name: '取消全选「业务」' }).click()
    expect((await save()).permissions).toEqual({
      allow: [],
      forbid: [{ roleId: ROLE.tutor, code: 'test.review' }],
    })
  })

  it('may be told that anybody holds it, and be a list again', async () => {
    await open(`/roles?role=${ROLE.tutor}&tab=who`)
    const anybody = page.getByRole('switch', { name: '不限用户类型' })
    await anybody.click()
    await expect.element(page.getByText(/包括以后新增的类型/)).toBeVisible()
    await anybody.click()
    expect(page.getByText(/处修改未保存/).query()).toBeNull()
    await anybody.click()
    expect((await save()).userTypes).toEqual({
      ...none,
      everybody: [{ roleId: ROLE.tutor, on: true }],
    })
  })

  it('is offered the permission it appoints others by where it has none', async () => {
    await open(`/roles?role=${ROLE.tutor}&tab=appoint`)
    await expect.element(page.getByText(/不包含「授予角色」权限/)).toBeVisible()
    await page.getByRole('button', { name: '添加该权限' }).click()
    // the dean appoints the tutor already, and a circle cannot be made
    const cards = page.getByRole('group', { name: '可任命的角色' })
    await expect.element(cards.getByRole('button', { name: '院长' })).toBeDisabled()
    await cards.getByRole('button', { name: '督查' }).click()
    expect(await save()).toEqual({
      ...NOTHING,
      permissions: { allow: [{ roleId: ROLE.tutor, code: 'iam.grant.manage' }], forbid: [] },
      appointments: { allow: [{ roleId: ROLE.tutor, targetRoleId: ROLE.monitor }], forbid: [] },
    })
  })

  it('that is a draft says what it still needs, and is put into use from its head', async () => {
    await open(`/roles?role=${ROLE.draft}`)
    await expect
      .poll(() => page.getByTestId('role-draft').element().textContent)
      .toContain('任职单位的类型')
    await page.getByRole('button', { name: '启用角色' }).click()
    expect(status.mock.calls[0]![0]).toMatchObject({
      params: { roleId: ROLE.draft },
      payload: { status: 'active', version: 3 },
    })
  })

  it('that was given to somebody is put out of use rather than deleted', async () => {
    await open(`/roles?role=${ROLE.tutor}`)
    await page.getByTestId('role-more').click()
    expect(page.getByRole('menuitem', { name: '删除' }).query()).toBeNull()
    await page.getByRole('menuitem', { name: '停用' }).click()
    const dialog = page.getByRole('alertdialog')
    await expect.element(dialog.getByText(/58 名任职人员的该项权限立即失效/)).toBeVisible()
    expect(status).not.toHaveBeenCalled()
    await dialog.getByRole('button', { name: '停用', exact: true }).click()
    await expect.poll(() => status.mock.calls[0]?.[0].payload.status).toBe('disabled')
  })

  it('of the administrators is what it is: nothing of it can be changed', async () => {
    await open(`/roles?role=${ROLE.admin}`)
    await expect.element(page.getByText(/该角色拥有全部权限，包括以后新增的权限/)).toBeVisible()
    await expect.element(page.getByRole('checkbox', { name: '编写公式' })).toBeDisabled()
    await page.getByTestId('role-more').click()
    await expect.element(page.getByRole('menuitem', { name: '修改名称与说明' })).toBeVisible()
    expect(page.getByRole('menuitem', { name: '停用' }).query()).toBeNull()
    expect(page.getByRole('menuitem', { name: '复制角色' }).query()).toBeNull()
  })

  it('is only read by whoever may not manage roles', async () => {
    await open(`/roles?role=${ROLE.tutor}`, {
      capabilities: { canManage: false, canAppoint: false },
    })
    await expect.element(page.getByRole('checkbox', { name: '查看申报' })).toBeDisabled()
    expect(page.getByTestId('role-more').query()).toBeNull()
    expect(page.getByRole('button', { name: '全选「业务」' }).query()).toBeNull()
  })

  it('is said not to be there where the address names one that is gone', async () => {
    await open(`/roles?role=${id(3, 9)}`)
    await expect.element(page.getByText('该角色不存在或已删除')).toBeVisible()
  })
})

describe('the people who hold a role', () => {
  it('are taken back together, except where something else gave them it', async () => {
    await open(`/roles?role=${ROLE.tutor}&tab=people`)
    await expect.element(page.getByText('教师1')).toBeVisible()
    // given inside something, and managed there
    expect(page.getByRole('checkbox', { name: '选择教师2' }).query()).toBeNull()
    await page.getByRole('checkbox', { name: '选择教师1' }).click()
    await page.getByRole('checkbox', { name: '选择教师3' }).click()
    await expect.element(page.getByRole('status').getByText('已选 2 条')).toBeVisible()
    await page.getByRole('button', { name: '撤销角色' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '撤销', exact: true }).click()
    await expect.poll(() => back.mock.calls[0]?.[0].payload.grantIds).toEqual([id(4, 1), id(4, 3)])
  })

  it('could not be read: refused is not tried again, and out of reach is', async () => {
    const state = () => document.querySelector('[data-slot="resource-state"]')
    await open(
      `/roles?role=${ROLE.tutor}&tab=people`,
      {},
      {
        listRoleGrants: () => Effect.fail(apiError('ACCESS_DENIED')),
      },
    )
    await expect.poll(() => state()?.getAttribute('data-state')).toBe('denied')
    expect(page.getByRole('button', { name: '重试' }).query()).toBeNull()
  })
})

describe('making a role', () => {
  it('begins with what another may do, at the level it is for', async () => {
    await open()
    await page.getByTestId('role-new').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox', { name: /角色名称/ }).fill('审核组长')
    await dialog.getByRole('combobox', { name: '初始权限' }).click()
    // only the ones of its own level
    expect(page.getByRole('option', { name: '与「公式编写」相同' }).query()).toBeNull()
    await page.getByRole('option', { name: '与「辅导员」相同' }).click()
    await dialog.getByRole('button', { name: '新建' }).click()
    await expect
      .poll(() => made.mock.calls[0]?.[0].payload)
      .toEqual({ name: '审核组长', kind: 'org', like: { roleId: ROLE.tutor, whole: false } })
    await expect.poll(addressNow).toContain(`role=${ROLE.draft}`)
  })

  it('after another takes everything of it but its people', async () => {
    await open(`/roles?role=${ROLE.tutor}`)
    await page.getByTestId('role-more').click()
    await page.getByRole('menuitem', { name: '复制角色' }).click()
    const dialog = page.getByRole('dialog')
    await expect
      .element(dialog.getByRole('textbox', { name: /角色名称/ }))
      .toHaveValue('辅导员（副本）')
    await dialog.getByRole('button', { name: '新建' }).click()
    await expect
      .poll(() => made.mock.calls[0]?.[0].payload)
      .toMatchObject({ like: { roleId: ROLE.tutor, whole: true } })
  })
})

describe('the roles that could not be read', () => {
  it('say so, with another try where that may help', async () => {
    let away = true
    await open(
      '/roles',
      {},
      {
        getRoleRules: () =>
          away ? Effect.fail(apiError('SERVICE_UNAVAILABLE')) : Effect.succeed(rules()),
      },
    )
    await expect.element(page.getByRole('button', { name: '重试' })).toBeVisible()
    away = false
    await page.getByRole('button', { name: '重试' }).click()
    await expect
      .element(page.getByRole('navigation').getByRole('button', { name: '辅导员' }))
      .toBeVisible()
  })
})
