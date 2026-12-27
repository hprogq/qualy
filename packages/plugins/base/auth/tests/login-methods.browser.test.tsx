import LoginMethodsPage from '../src/client/iam/LoginMethodsPage.tsx'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { ApiResult } from '@qualy/web-runtime/api'
import type { authApi } from '@qualy/plugin-auth/client/api'
import { Effect } from 'effect'
import { later, standing } from '@qualy/testkit/browser'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The ways into the workspace: how the sign-in page has them, dragged into
// order beside a picture of it, and each of them by itself with one bar that
// saves what was changed.

type ProviderDto = ApiResult<typeof authApi, 'identity', 'listAuthProviders'>['providers'][number]
type DetailDto = ApiResult<typeof authApi, 'identity', 'getAuthProvider'>
type KindDto = ApiResult<typeof authApi, 'identity', 'listAuthProviderKinds'>['kinds'][number]
type UserTypeDto = ApiResult<typeof authApi, 'identity', 'listUserTypes'>['userTypes'][number]
type ActivityDto = ApiResult<typeof authApi, 'identity', 'getAuthProviderActivity'>
type TrialDto = ApiResult<typeof authApi, 'identity', 'getAuthProviderTrial'>

const PASSWORD_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const CAS_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const STUDENT_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const FACULTY_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

const provider = (over: Partial<ProviderDto> = {}): ProviderDto => ({
  id: PASSWORD_ID,
  code: 'password',
  type: 'password',
  kindLabel: '邮箱密码',
  name: '账号密码',
  status: 'active',
  setup: 'complete',
  isSystem: false,
  sortOrder: 0,
  prominence: 'primary',
  recommended: false,
  icon: { kind: 'builtin', key: 'mail' },
  iconChosen: false,
  version: 4,
  createdAt: '2024-02-19T01:30:00.000Z',
  audience: { mode: 'unrestricted' },
  ...over,
})

const usage = (over: Partial<DetailDto['usage']> = {}): DetailDto['usage'] => ({
  bindings: 0,
  sessions: 0,
  sessionsByUserType: [],
  onlyWay: 0,
  ...over,
})

const detail = (row: ProviderDto, over: Partial<Omit<DetailDto, 'provider'>> = {}): DetailDto => ({
  provider: row,
  missing: [],
  callbackUrl: null,
  triable: false,
  config: {},
  secrets: [],
  usage: usage(),
  ...over,
})

// every field a driver declares arrives flat: what a kind does not use is null
const box = {
  hint: null,
  section: 'basic' as const,
  visibleWhen: null,
  options: [],
  defaultValue: null,
  min: null,
  max: null,
  step: null,
}

// a kind of entrance an installed driver lets a tenant add: an address, and a
// secret the server keeps
const casKind: KindDto = {
  type: 'cas',
  label: '统一认证系统',
  about: '接入机构已有的统一认证系统',
  icon: { kind: 'builtin', key: 'campus' },
  fields: [
    { ...box, key: 'server', label: '服务地址', kind: 'url', required: true },
    { ...box, key: 'clientSecret', label: '客户端密钥', kind: 'secret', required: true },
  ],
}
const hubKind: KindDto = {
  ...casKind,
  type: 'github',
  label: 'GitHub',
  about: null,
  icon: { kind: 'builtin', key: 'github' },
}

// a kind whose boxes depend on each other: a choice that reveals a box, and
// settings folded away until somebody asks
const shapedKind: KindDto = {
  ...casKind,
  fields: [
    {
      ...box,
      key: 'source',
      label: '身份来源',
      kind: 'choice',
      required: true,
      options: [
        { value: 'principal', label: '登录名' },
        { value: 'attribute', label: '属性' },
      ],
      defaultValue: 'principal',
    },
    {
      ...box,
      key: 'attribute',
      label: '属性名',
      kind: 'text',
      required: true,
      visibleWhen: { field: 'source', equals: 'attribute' },
    },
    {
      ...box,
      key: 'renew',
      label: '每次都重新登录',
      kind: 'toggle',
      required: false,
      section: 'advanced',
      defaultValue: 'false',
    },
    {
      ...box,
      key: 'skew',
      label: '时钟容差',
      kind: 'number',
      required: false,
      section: 'advanced',
      defaultValue: '60',
      min: 0,
      max: 300,
      step: 1,
    },
  ],
}

const cas = (over: Partial<ProviderDto> = {}) =>
  provider({ id: CAS_ID, code: 'cas', type: 'cas', name: '统一身份认证', ...over })

const userType = (over: Partial<UserTypeDto> = {}): UserTypeDto => ({
  id: STUDENT_ID,
  code: 'student',
  name: '学生',
  description: null,
  status: 'active',
  isSystem: false,
  sortOrder: 0,
  version: 1,
  userCount: 1200,
  createdAt: '2024-02-19T01:30:00.000Z',
  placementPolicy: { mode: 'unrestricted' },
  ...over,
})

/** a month in which one door was tried on its last two days */
const activity = (providerId: string): ActivityDto => ({
  starts: Array.from({ length: 30 }, (_, day) => Date.UTC(2026, 10, 28 + day) - 28_800_000),
  doors: [
    {
      providerId,
      people: 7,
      days: Array.from({ length: 30 }, (_, day) =>
        day < 28 ? { succeeded: 0, failed: 0 } : { succeeded: 9, failed: day - 28 },
      ),
      reasons: [{ reason: 'external-rejected', times: 1 }],
    },
  ],
})

const ALL = { canManage: true, canManageTrust: true }
/** the doors as the list answers them, with what this reader may do to them */
const doorsOf = (providers: readonly ProviderDto[], capabilities = ALL) => ({
  providers,
  capabilities,
})

const at = (
  route: string,
  rows: readonly ProviderDto[],
  over: Record<string, unknown> = {},
  { capabilities = ALL, icon }: { capabilities?: typeof ALL; icon?: unknown } = {},
) => {
  const id = new URLSearchParams(route).get('provider')
  const open = rows.find((row) => row.id === id) ?? rows[0]!
  return renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [
              { id: 'auth/login-methods', path: '/doors', layout: 'app' },
              { id: 'audit/events', path: '/trail', layout: 'app' },
            ],
          }),
      },
      auth: { getSession: () => Effect.succeed({ user: { tenant: { name: '示例大学' } } }) },
      identity: {
        listAuthProviders: () => Effect.succeed(doorsOf(rows, capabilities)),
        getAuthProvider: () => Effect.succeed(detail(open)),
        listAuthProviderKinds: () => Effect.succeed({ kinds: [casKind] }),
        getAuthProviderActivity: () => Effect.succeed(activity(CAS_ID)),
        getAuthProviderTrial: () => Effect.never,
        listUserTypes: () =>
          Effect.succeed({
            userTypes: [
              userType(),
              userType({ id: FACULTY_ID, code: 'faculty', name: '教职工', userCount: 9 }),
            ],
            capabilities: { canManage: true },
          }),
        ...over,
      },
      ...(icon === undefined ? {} : { loginIcon: { setProviderIcon: icon } }),
    }),
    route: `/doors${route}`,
    routes: [{ path: '/doors', element: <LoginMethodsPage /> }],
  })
}

const write = (answer: unknown = { ok: true }) =>
  vi.fn((_: { params?: unknown; payload?: unknown; query?: unknown }) => Effect.succeed(answer))
const sent = (call: ReturnType<typeof write>) =>
  vi.waitFor(() => {
    expect(call).toHaveBeenCalledOnce()
    return call.mock.calls[0]![0]
  })
const button = (name: string | RegExp) => page.getByRole('button', { name })
const save = () => button('保存')
const cards = () => page.getByRole('group', { name: '适用的用户类型' })
const one = `?provider=${CAS_ID}`
const settled = {
  config: { server: 'https://cas.example.edu' },
  secrets: [{ key: 'clientSecret', stored: true, readable: true }],
}
const secret = () => document.querySelector<HTMLInputElement>('input[name="entrance-clientSecret"]')

beforeEach(() => page.viewport(1440, 900))

describe('the ways in', () => {
  it('stands in its own shape while it is read', async () => {
    await page.viewport(1440, 900)
    const doors = later(doorsOf([provider(), cas()]))
    await at('', [provider(), cas()], { listAuthProviders: doors.read })
    await expect.element(page.getByRole('status', { name: '加载中' })).toBeInTheDocument()
    const parts = [
      page.getByRole('heading', { level: 2, name: '登录页' }),
      page.getByRole('heading', { level: 3, name: '主要登录方式' }),
      page.getByRole('heading', { level: 3, name: '预览' }),
    ]
    const before = standing(...parts)
    doors.come()
    await expect.element(page.getByTestId('door-row').first()).toBeVisible()
    expect(standing(...parts)).toEqual(before)
  })

  it('could not be shown to this reader, with nothing to try again', async () => {
    await at('', [provider()], {
      listAuthProviders: () => Effect.fail(apiError('ACCESS_DENIED')),
    })
    const state = () => document.querySelector('[data-slot="resource-state"]')
    await expect.poll(() => state()?.getAttribute('data-state')).toBe('denied')
    expect(button('重试').query()).toBeNull()
  })

  it('are listed with how often each was used, and which is not finished', async () => {
    await at('', [
      provider(),
      cas(),
      cas({ id: FACULTY_ID, code: 'x', name: '校友账号', status: 'disabled', setup: 'incomplete' }),
    ])
    const listed = page.getByRole('navigation', { name: '登录方式' })
    await expect.element(listed).toMatchTextContent('统一身份认证19')
    await expect.element(listed).toMatchTextContent('账号密码0')
    await expect.element(page.getByRole('img', { name: '未完成配置' })).toBeVisible()
  })

  it('goes on without the figures for whoever may not read them', async () => {
    await at(one, [provider(), cas()], {
      getAuthProviderActivity: () => Effect.fail(apiError('ACCESS_DENIED')),
    })
    await expect.element(page.getByText(/^所有用户类型均可使用/)).toBeVisible()
    expect(page.getByText('近 30 天登录').elements()).toHaveLength(0)
  })
})

describe('whom a way in takes', () => {
  const listed = cas({ audience: { mode: 'allow-list', userTypeIds: [STUDENT_ID] } })

  it('is replaced whole, stating the version it was read at', async () => {
    const change = write({ version: 5 })
    await at(one, [provider(), listed], { setAuthProviderAudience: change })
    await expect
      .element(cards().getByRole('button', { name: '学生' }))
      .toHaveAttribute('aria-pressed', 'true')
    await cards().getByRole('button', { name: '教职工' }).click()
    await save().click()
    expect(await sent(change)).toEqual({
      params: { providerId: CAS_ID },
      payload: {
        version: 4,
        audience: { mode: 'allow-list', userTypeIds: [STUDENT_ID, FACULTY_ID] },
      },
    })
    await expect.poll(() => save().query()).toBeNull()
  })

  it('is everybody, or a list: two rules, and an empty list opens it to nobody', async () => {
    const change = write({ version: 5 })
    await at(one, [provider(), cas()], { setAuthProviderAudience: change })
    const everybody = page.getByRole('switch', { name: '不限用户类型' })
    await expect.element(everybody).toBeChecked()
    await everybody.click()
    // written down as it was: whoever could come in still can
    await expect
      .element(cards().getByRole('button', { name: '教职工' }))
      .toHaveAttribute('aria-pressed', 'true')
    await cards().getByRole('button', { name: '教职工' }).click()
    await save().click()
    expect(await sent(change)).toMatchObject({
      payload: { audience: { mode: 'allow-list', userTypeIds: [STUDENT_ID] } },
    })
  })

  it('is asked about first where it signs people out, saying how many', async () => {
    const change = write({ version: 5 })
    await at(one, [provider(), listed], {
      getAuthProvider: () =>
        Effect.succeed(
          detail(listed, {
            usage: usage({
              sessions: 20,
              sessionsByUserType: [
                { userTypeId: STUDENT_ID, sessions: 14 },
                { userTypeId: FACULTY_ID, sessions: 6 },
              ],
            }),
          }),
        ),
      setAuthProviderAudience: change,
    })
    await cards().getByRole('button', { name: '学生' }).click()
    await cards().getByRole('button', { name: '教职工' }).click()
    await expect.element(page.getByText('保存后将结束 14 个登录会话')).toBeVisible()
    await save().click()
    const question = page.getByRole('alertdialog')
    await expect.element(question).toMatchTextContent('14 个登录会话将结束')
    expect(change).not.toHaveBeenCalled()
    await question.getByRole('button', { name: '保存' }).click()
    expect(await sent(change)).toMatchObject({
      payload: { audience: { userTypeIds: [FACULTY_ID] } },
    })
  })

  it('is not saved before it is known whom that would sign out', async () => {
    await at(one, [provider(), listed], { getAuthProvider: () => Effect.never })
    await cards().getByRole('button', { name: '学生' }).click()
    await expect.element(save()).toBeDisabled()
    // nor can it be closed before it is said who has no other way in
    await button('停用').click()
    expect(
      page
        .getByRole('dialog')
        .getByRole('button', { name: '停用' })
        .query()
        ?.hasAttribute('disabled') ?? true,
    ).toBe(true)
  })

  it('is only read by a reader who may only look', async () => {
    await at(
      one,
      [provider(), listed],
      {},
      {
        capabilities: { canManage: false, canManageTrust: false },
      },
    )
    await expect.element(cards()).toMatchTextContent('学生')
    expect(cards().getByRole('button').elements()).toHaveLength(0)
    await expect.element(page.getByRole('textbox', { name: '显示名称' })).toBeDisabled()
    expect(button('停用').query()).toBeNull()
    expect(button('更换').query()).toBeNull()
    expect(button('新建登录方式').query()).toBeNull()
  })
})

describe('a way in, from added to gone', () => {
  it('is added as a kind, a name and an address, then opened to be set up', async () => {
    const make = write({ id: CAS_ID })
    await at('', [provider(), cas({ status: 'disabled', setup: 'incomplete' })], {
      listAuthProviderKinds: () => Effect.succeed({ kinds: [casKind, hubKind] }),
      createAuthProvider: make,
    })
    await button('新建登录方式').click()
    const form = page.getByRole('dialog')
    await expect.element(form).toMatchTextContent('接入机构已有的统一认证系统')
    // what the kind needs is not asked for here
    expect(document.querySelector('input[name="entrance-server"]')).toBeNull()
    await form.getByRole('radio', { name: '统一认证系统' }).click()
    await form.getByRole('textbox', { name: '显示名称' }).fill('统一身份认证')
    await form.getByRole('textbox', { name: '地址标识' }).fill('CAS')
    await form.getByRole('button', { name: '新建并配置' }).click()
    expect(await sent(make)).toEqual({
      payload: { type: 'cas', code: 'cas', name: '统一身份认证' },
    })
    await expect.poll(addressNow).toContain(`provider=${CAS_ID}`)
  })

  it('is set up over saves, and offered for service only once it has everything', async () => {
    const update = write({ version: 5 })
    const row = cas({ status: 'disabled', setup: 'incomplete' })
    await at(one, [provider(), row], {
      getAuthProvider: () =>
        Effect.succeed(
          detail(row, {
            missing: [
              { kind: 'field', key: 'server' },
              { kind: 'field', key: 'clientSecret' },
            ],
            secrets: [{ key: 'clientSecret', stored: false, readable: true }],
          }),
        ),
      updateAuthProvider: update,
    })
    await expect
      .element(page.getByTestId('door-missing'))
      .toMatchTextContent('还需要填写服务地址、客户端密钥')
    await expect.element(button('启用')).toBeDisabled()
    // part of it is enough to save
    await page.getByRole('textbox', { name: '服务地址' }).fill('https://cas.example.edu')
    await page.getByLabelText('客户端密钥', { exact: false }).fill('s3cret')
    await save().click()
    expect(await sent(update)).toEqual({
      params: { providerId: CAS_ID },
      payload: {
        version: 4,
        values: { server: 'https://cas.example.edu', clientSecret: 's3cret' },
      },
    })
  })

  it('saves whom it takes first, and what it is told at the version that left', async () => {
    const audience = write({ version: 5 })
    const update = write({ version: 6 })
    await at(one, [provider(), cas({ audience: { mode: 'allow-list', userTypeIds: [] } })], {
      setAuthProviderAudience: audience,
      updateAuthProvider: update,
    })
    await cards().getByRole('button', { name: '学生' }).click()
    await page.getByRole('textbox', { name: '显示名称' }).fill('校园账号')
    await expect.element(page.getByText('2 处修改未保存')).toBeVisible()
    await save().click()
    expect(await sent(audience)).toMatchObject({ payload: { version: 4 } })
    expect(await sent(update)).toMatchObject({ payload: { version: 5, name: '校园账号' } })
  })

  // Arranging doors and deciding what one believes are two grants: whoever
  // may only arrange them renames a door, and is offered neither a new one
  // nor its settings.
  it('is renamed by whoever may only arrange doors, and nothing it believes', async () => {
    const update = write({ version: 5 })
    const row = cas({ status: 'disabled', setup: 'incomplete' })
    await at(
      one,
      [provider(), row],
      {
        getAuthProvider: () =>
          Effect.succeed(detail(row, { missing: [{ kind: 'field', key: 'server' }] })),
        updateAuthProvider: update,
      },
      { capabilities: { canManage: true, canManageTrust: false } },
    )
    await expect.element(page.getByRole('textbox', { name: '服务地址' })).toBeDisabled()
    await page.getByRole('textbox', { name: '显示名称' }).fill('学校统一认证')
    await save().click()
    expect(await sent(update)).toEqual({
      params: { providerId: CAS_ID },
      payload: { version: 4, name: '学校统一认证' },
    })
    await button(/^登录页$/).click()
    await expect.element(page.getByTestId('doors-arranged')).toBeVisible()
    expect(button('新建登录方式').query()).toBeNull()
  })

  it('asks for a secret that no longer decrypts to be typed again, apart from what is missing', async () => {
    const update = write({ version: 5 })
    const serving = cas({ setup: 'incomplete' })
    await at(one, [provider(), serving], {
      getAuthProvider: () =>
        Effect.succeed(
          detail(serving, {
            ...settled,
            missing: [{ kind: 'secret-unreadable', key: 'clientSecret' }],
            secrets: [{ key: 'clientSecret', stored: true, readable: false }],
          }),
        ),
      updateAuthProvider: update,
    })
    await expect.element(page.getByTestId('door-unreadable')).toMatchTextContent('客户端密钥')
    // nothing is missing: the box holds a value, one this deployment cannot open
    expect(page.getByTestId('door-missing').query()).toBeNull()
    await expect.poll(() => secret()?.getAttribute('data-readable')).toBe('false')
    await page.getByLabelText('客户端密钥', { exact: false }).first().fill('n3w')
    await save().click()
    expect(await sent(update)).toEqual({
      params: { providerId: CAS_ID },
      payload: { version: 4, values: { clientSecret: 'n3w' } },
    })
  })

  it('keeps what a way in service needs', async () => {
    await at(one, [provider(), cas()], {
      getAuthProvider: () => Effect.succeed(detail(cas(), settled)),
    })
    // a stored secret never comes back; the box says there is one
    await expect.poll(() => secret()?.getAttribute('data-stored')).toBe('true')
    expect(secret()?.value).toBe('')
    // empty, but not blank: marks stand where the value would be
    expect(secret()?.placeholder).not.toBe('')
    await expect.element(page.getByTestId('secret-clear')).toBeDisabled()
    // emptying a required box of a door in service is not saved, and says why
    const address = page.getByRole('textbox', { name: '服务地址' })
    await expect.element(address).toHaveValue('https://cas.example.edu')
    await address.fill('')
    await expect.element(page.getByText('已启用的登录方式需要填写服务地址')).toBeVisible()
    await expect.element(save()).toBeDisabled()
  })

  it('lets a stored secret go once the way in is out of service', async () => {
    const clear = write({ version: 5 })
    const resting = cas({ status: 'disabled' })
    await at(one, [provider(), resting], {
      getAuthProvider: () => Effect.succeed(detail(resting, settled)),
      deleteAuthProviderSecret: clear,
    })
    await expect.element(page.getByTestId('secret-clear')).toBeEnabled()
    await page.getByTestId('secret-clear').click()
    expect(await sent(clear)).toEqual({
      params: { providerId: CAS_ID, key: 'clientSecret' },
      query: { version: '4' },
    })
  })

  it('shows a box only while another asks for it, and folds the rest away', async () => {
    const update = write({ version: 5 })
    const row = cas({ status: 'disabled' })
    await at(one, [provider(), row], {
      listAuthProviderKinds: () => Effect.succeed({ kinds: [shapedKind] }),
      // the detail echoes what each box holds, defaults included
      getAuthProvider: () =>
        Effect.succeed(
          detail(row, { config: { source: 'principal', renew: 'false', skew: '60' } }),
        ),
      updateAuthProvider: update,
    })
    const source = page.getByRole('combobox', { name: '身份来源' })
    await expect.element(source).toBeInTheDocument()
    expect(document.querySelector('input[name="entrance-attribute"]')).toBeNull()
    await source.click()
    await page.getByRole('option', { name: '属性' }).click()
    await page.getByRole('textbox', { name: '属性名' }).fill('employeeNumber')
    // folded until opened; opened, they hold their defaults
    const advanced = page.getByTestId('method-advanced')
    await expect.element(advanced).toHaveAttribute('data-state', 'closed')
    await advanced.getByRole('button').first().click()
    await expect.element(page.getByRole('spinbutton', { name: '时钟容差' })).toHaveValue(60)
    await page.getByRole('checkbox', { name: '每次都重新登录' }).click()
    await save().click()
    expect(await sent(update)).toEqual({
      params: { providerId: CAS_ID },
      payload: {
        version: 4,
        values: { source: 'attribute', attribute: 'employeeNumber', renew: 'true' },
      },
    })
  })

  it('is closed only after saying who has no other way in and what ends', async () => {
    const close = write({ version: 5 })
    await at(one, [provider(), cas()], {
      getAuthProvider: () =>
        Effect.succeed(detail(cas(), { usage: usage({ sessions: 23, onlyWay: 1193 }) })),
      setAuthProviderStatus: close,
    })
    await button('停用').click()
    const question = page.getByRole('dialog')
    await expect.element(question).toMatchTextContent('1,193 名用户没有其他可用的登录方式')
    await expect.element(question).toMatchTextContent('23 个会话将立即结束')
    expect(close).not.toHaveBeenCalled()
    await question.getByRole('button', { name: '停用' }).click()
    expect(await sent(close)).toEqual({
      params: { providerId: CAS_ID },
      payload: { version: 4, status: 'disabled' },
    })
  })

  it('is deleted only after saying what goes with it', async () => {
    const remove = write()
    await at(one, [provider(), cas()], {
      getAuthProvider: () => Effect.succeed(detail(cas(), { usage: usage({ bindings: 37 }) })),
      deleteAuthProvider: remove,
    })
    await expect.element(page.getByText('37 人')).toBeVisible()
    await button('「统一身份认证」的更多操作').click()
    await page.getByRole('menuitem', { name: '删除' }).click()
    const question = page.getByRole('alertdialog')
    await expect.element(question).toMatchTextContent('37 个已绑定的账号也会解除')
    expect(remove).not.toHaveBeenCalled()
    await question.getByRole('button', { name: '删除' }).click()
    expect(await sent(remove)).toEqual({
      params: { providerId: CAS_ID },
      query: { version: '4' },
    })
    await expect.poll(addressNow).not.toContain('provider=')
  })

  it('keeps the platform’s own door: closed, never deleted', async () => {
    const own = provider({ isSystem: true })
    await at(`?provider=${PASSWORD_ID}`, [own])
    await expect.element(button('停用')).toBeVisible()
    expect(button('「账号密码」的更多操作').query()).toBeNull()
  })

  it('keeps a long callback address inside the sheet, and copies it whole', async () => {
    const address =
      'https://qualy.school.edu.cn/api/auth/cas/campus-unified-identity-authentication/callback'
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
    await page.viewport(390, 844)
    await at(one, [cas()], {
      getAuthProvider: () => Effect.succeed(detail(cas(), { callbackUrl: address })),
    })
    const shown = page.getByTestId('copy-value')
    await expect.element(shown).toHaveTextContent(address)
    expect(shown.element().getBoundingClientRect().right).toBeLessThanOrEqual(390)
    await button('复制回调地址').click()
    await vi.waitFor(() => expect(copy).toHaveBeenCalledWith(address))
    copy.mockRestore()
  })

  it('tells how it was used lately, and what the failures were for', async () => {
    await at(one, [provider(), cas()])
    const figures = page.getByTestId('door-figures')
    await expect.element(figures).toMatchTextContent('次成功18')
    await expect.element(figures).toMatchTextContent('人7')
    await expect.element(figures).toMatchTextContent('次失败1')
    await expect.element(page.getByText('认证未通过')).toBeVisible()
    expect(
      decodeURIComponent(
        page.getByRole('link', { name: '登录记录' }).element().getAttribute('href') ?? '',
      ),
    ).toBe(`/trail?view=sign-ins&f={"door":["${CAS_ID}"]}`)
  })
})

describe('a way in, tried with an account of one’s own', () => {
  const TRIAL_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
  const trial = (over: Partial<TrialDto> = {}): TrialDto => ({
    triedAt: '2026-12-27T01:30:00.000Z',
    at: 'person',
    reason: null,
    detail: null,
    tookMs: 88,
    told: [
      { name: 'user', value: 'zhangsan' },
      { name: 'employeeNumber', value: 'T2016004' },
    ],
    finds: 'businessNo',
    by: 'T2016004',
    person: { id: 'p', displayName: '张三', businessNo: 'T2016004' },
    ...over,
  })
  const tried = (row: ProviderDto) => () => Effect.succeed(detail(row, { triable: true }))
  const back = (over: Partial<TrialDto>, row = cas({ status: 'disabled' })) =>
    at(`?provider=${CAS_ID}&trial=${TRIAL_ID}`, [row], {
      getAuthProvider: tried(row),
      getAuthProviderTrial: () => Effect.succeed(trial(over)),
    })
  const steps = () =>
    [...document.querySelectorAll<HTMLElement>('[data-testid="trial-steps"] > li')].map((step) => [
      step.dataset['step'],
      step.dataset['state'],
      step.lastElementChild!.textContent,
    ])

  it('says what is about to happen, and goes where the server says', async () => {
    const begin = vi.fn(() => Effect.succeed({ href: '#away' }))
    const row = cas({ status: 'disabled' })
    await at(`?provider=${CAS_ID}`, [row], { getAuthProvider: tried(row), tryAuthProvider: begin })
    await button('测试登录').click()
    const window_ = page.getByRole('dialog', { name: '测试「统一身份认证」' })
    await expect.element(window_).toBeVisible()
    expect(begin).not.toHaveBeenCalled()
    await window_.getByRole('button', { name: '开始测试' }).click()
    await vi.waitFor(() => expect(begin).toHaveBeenCalledWith({ params: { providerId: CAS_ID } }))
    try {
      await expect.poll(() => window.location.hash).toBe('#away')
    } finally {
      window.location.hash = ''
    }
  })

  it('is offered where there is another side to go to, to whoever arranges or configures it', async () => {
    const lone = await at(`?provider=${PASSWORD_ID}`, [provider()])
    await expect.element(page.getByRole('heading', { name: '账号密码' })).toBeVisible()
    await expect.element(page.getByTestId('door-sheet')).toBeVisible()
    expect(button('测试登录').elements()).toHaveLength(0)
    await lone.unmount()
    // what is not finished has nothing to try yet
    const row = cas({ status: 'disabled', setup: 'incomplete' })
    await at(
      `?provider=${CAS_ID}`,
      [row],
      { getAuthProvider: tried(row) },
      { capabilities: { canManage: false, canManageTrust: true } },
    )
    await expect.element(button('测试登录')).toBeDisabled()
    expect(button('启用').elements()).toHaveLength(0)
  })

  it('says step by step how far it got, and what the other side said', async () => {
    await back({})
    const window_ = page.getByRole('dialog', { name: '测试「统一身份认证」' })
    await expect.element(window_).toBeVisible()
    expect(steps()).toEqual([
      ['departure', 'done', '完成'],
      ['return', 'done', '完成'],
      ['proof', 'done', '88 毫秒'],
      ['person', 'done', '张三 T2016004'],
    ])
    await expect
      .element(window_.getByText('测试通过，启用后用户可以使用此方式登录。'))
      .toBeVisible()
    await expect.element(window_.getByText('学工号 T2016004')).toBeVisible()
    await expect.element(window_.getByText('employeeNumber')).toBeVisible()
    // read, it leaves the address, and the page as it was
    await window_.getByRole('button', { name: '完成' }).click()
    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull()
    expect(addressNow()).toBe(`/doors?provider=${CAS_ID}`)
  })

  it('stops at the step that went wrong, with what to look at', async () => {
    const cases: [Partial<TrialDto>, string[], string][] = [
      [
        { at: 'departure', reason: 'external-unavailable', detail: 'timeout' },
        ['failed', 'unreached', 'unreached', 'unreached'],
        '无法连接对方的认证服务，请检查服务器地址和网络。',
      ],
      [
        { at: 'return', reason: 'external-rejected' },
        ['done', 'failed', 'unreached', 'unreached'],
        '对方没有返回登录凭据。请确认已完成登录，并检查对方登记的回调地址。',
      ],
      [
        { at: 'proof', reason: 'external-rejected', detail: 'INVALID_SERVICE' },
        ['done', 'done', 'failed', 'unreached'],
        '对方未确认此次登录，请检查连接配置和对方登记的回调地址。',
      ],
      [
        { reason: 'user-not-found', by: null },
        ['done', 'done', 'done', 'failed'],
        '返回的信息中没有可用于识别用户的内容，请对照下列信息检查连接配置。',
      ],
      [
        { reason: 'user-not-found' },
        ['done', 'done', 'done', 'failed'],
        '没有学工号为 T2016004 的用户，请检查连接配置或用户信息。',
      ],
      // an account nobody has bound is where every such way in begins
      [
        { reason: 'binding-not-found', finds: 'subject', by: '1024' },
        ['done', 'done', 'done', 'open'],
        '对方账号已通过验证，尚未绑定用户。启用后，用户可以在用户中心绑定自己的账号。',
      ],
    ]
    for (const [over, states, says] of cases) {
      const { unmount } = await back({ person: null, ...over })
      await expect.element(page.getByTestId('trial-verdict')).toMatchTextContent(says)
      expect(steps().map(([, state]) => state)).toEqual(states)
      if (over.detail != null) {
        await expect.element(page.getByTestId('trial-facts')).toMatchTextContent(over.detail)
      }
      await unmount()
    }
  })

  it('says a result nobody can read any more is gone, and tries again', async () => {
    const begin = vi.fn(() => Effect.succeed({ href: '#away' }))
    const row = cas()
    await at(`?provider=${CAS_ID}&trial=${TRIAL_ID}`, [row], {
      getAuthProvider: tried(row),
      getAuthProviderTrial: () => Effect.fail(apiError('AUTH_PROVIDER_TRIAL_NOT_FOUND')),
      tryAuthProvider: begin,
    })
    await expect.element(page.getByText('测试结果已过期，请重新测试。')).toBeVisible()
    await button('重新测试').click()
    try {
      await vi.waitFor(() => expect(begin).toHaveBeenCalledOnce())
      await expect.poll(() => window.location.hash).toBe('#away')
    } finally {
      window.location.hash = ''
    }
  })
})

describe('the sign-in page, as its administrator arranges it', () => {
  const [A, B] = ['eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'ffffffff-ffff-4fff-8fff-ffffffffffff']
  const four = [
    provider({ recommended: true }),
    cas({ id: A, code: 'a', name: 'A 门' }),
    cas({ id: B, code: 'b', name: 'B 门' }),
    cas({ prominence: 'secondary' }),
  ]
  const three = four.filter((door) => door.id !== B)
  /** takes a door by its handle, as the keyboard does */
  const grip = async (name: string) => {
    const handle = button(`调整「${name}」的位置`)
    await expect.element(handle).toBeVisible()
    ;(handle.element() as HTMLElement).focus()
  }
  const rowsOf = (group: string) =>
    [...document.querySelectorAll(`[data-testid="door-row"][data-group="${group}"]`)].map((row) =>
      row.getAttribute('data-code'),
    )

  it('has the main ways in apart from the rest, with a picture of how that looks', async () => {
    await at('', [
      ...four,
      cas({ id: FACULTY_ID, code: 'off', name: '停用的门', status: 'disabled' }),
    ])
    await expect.poll(() => rowsOf('primary')).toEqual(['password', 'a', 'b'])
    expect(rowsOf('secondary')).toEqual(['cas'])
    // one out of service is not on the page, and takes none of its room
    await expect.element(page.getByTestId('door-resting')).toMatchTextContent('停用的门')
    const preview = page.getByRole('img', { name: '登录页预览' })
    await expect.element(preview).toMatchTextContent('示例大学')
    expect(
      [...preview.element().querySelectorAll('[data-testid="sign-in-primary"]')].map(
        (door) => door.textContent,
      ),
    ).toEqual(['账号密码', 'A 门', 'B 门'])
    expect(preview.element().textContent).not.toContain('停用的门')
    await button('手机').click()
    await button('深色').click()
    await expect.element(preview).toHaveAttribute('data-shape', 'hand')
    await expect.element(preview).toHaveAttribute('data-scheme', 'dark')
  })

  it('moves a way in by the arrow keys from its handle, past the line between the groups', async () => {
    const arrange = write()
    await at('', three, { setAuthProviderOrder: arrange })
    await grip('A 门')
    await userEvent.keyboard('{ArrowDown}')
    expect(await sent(arrange)).toEqual({
      payload: { primary: [PASSWORD_ID], secondary: [A, CAS_ID] },
    })
  })

  it('names the ones out of service as well, each where it was', async () => {
    const arrange = write()
    await at('', [...three, cas({ id: B, code: 'b', name: 'B 门', status: 'disabled' })], {
      setAuthProviderOrder: arrange,
    })
    await grip('A 门')
    await userEvent.keyboard('{ArrowUp}')
    expect(await sent(arrange)).toEqual({
      payload: { primary: [A, PASSWORD_ID, B], secondary: [CAS_ID] },
    })
  })

  it('has room for three main ways in, and says so instead of taking a fourth', async () => {
    const arrange = write()
    await at('', four, { setAuthProviderOrder: arrange })
    await grip('统一身份认证')
    await userEvent.keyboard('{ArrowUp}')
    await expect.element(page.getByText('主要登录方式最多 3 种，请先移出一种')).toBeVisible()
    expect(arrange).not.toHaveBeenCalled()
  })

  it('is arranged from a menu in the hand', async () => {
    await page.viewport(390, 844)
    const arrange = write()
    await at('', four, { setAuthProviderOrder: arrange })
    await button('「统一身份认证」的更多操作').click()
    await expect
      .element(page.getByRole('menuitem', { name: '移到主要登录方式' }))
      .toHaveAttribute('data-disabled')
    await userEvent.keyboard('{Escape}')
    await button('「账号密码」的更多操作').click()
    await page.getByRole('menuitem', { name: '移到其他登录方式' }).click()
    expect(await sent(arrange)).toEqual({
      payload: { primary: [A, B], secondary: [CAS_ID, PASSWORD_ID] },
    })
  })

  it('recommends one of the main ways in, or none', async () => {
    const recommend = write()
    await at('', four, { setRecommendedAuthProvider: recommend })
    await expect.element(page.getByRole('switch', { name: '推荐「账号密码」' })).toBeChecked()
    // one of the rest cannot be the one recommended
    expect(page.getByRole('switch', { name: '推荐「统一身份认证」' }).elements()).toHaveLength(0)
    await page.getByRole('switch', { name: '推荐「A 门」' }).click()
    expect(await sent(recommend)).toEqual({ payload: { providerId: A } })
  })

  it('is only looked at by a reader who may not arrange it', async () => {
    await at('', four, {}, { capabilities: { canManage: false, canManageTrust: false } })
    await expect.poll(() => rowsOf('primary')).toEqual(['password', 'a', 'b'])
    expect(page.getByRole('switch').elements()).toHaveLength(0)
    expect(button(/^调整/).elements()).toHaveLength(0)
  })

  it('draws a door by the icon chosen for it', async () => {
    const icon = write({ icon: { kind: 'builtin', key: 'github' }, iconChosen: true })
    await at(one, four, {}, { icon })
    await button('更换').click()
    await page.getByTestId('icon-picker').getByRole('button', { name: 'GitHub' }).click()
    expect(await sent(icon)).toEqual({
      params: { providerId: CAS_ID },
      payload: { icon: { kind: 'builtin', key: 'github' } },
    })
  })

  it('takes an image for each ground, the dark one only beside a light one', async () => {
    const icon = write({ icon: { kind: 'image', version: 'v1', onDark: null }, iconChosen: true })
    await at(one, four, {}, { icon })
    // the door as it stands on either ground
    await expect.element(page.getByTestId('method-icon-light')).toBeVisible()
    await expect.element(page.getByTestId('method-icon-dark')).toBeVisible()
    await button('更换').click()
    // nothing of its own yet: nothing to put a dark version beside
    await expect
      .element(page.getByTestId('icon-slot-dark').getByRole('button', { name: '上传图片' }))
      .toBeDisabled()
    // an SVG goes as it is, for the light ground
    const markup =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1H0z"/></svg>'
    await userEvent.upload(
      page.getByTestId('icon-file'),
      new File([markup], 'mark.svg', { type: 'image/svg+xml' }),
    )
    expect(await sent(icon)).toEqual({
      params: { providerId: CAS_ID },
      payload: { icon: { kind: 'svg', markup, surface: 'light' } },
    })
  })

  it('takes away the dark version and keeps the light one', async () => {
    const icon = write({ icon: { kind: 'image', version: 'v1', onDark: null }, iconChosen: true })
    const drawn = cas({
      prominence: 'secondary',
      icon: { kind: 'image', version: 'v1', onDark: 'v2' },
      iconChosen: true,
    })
    await at(one, [...four.slice(0, 3), drawn], {}, { icon })
    await button('更换').click()
    await page.getByTestId('icon-slot-dark').getByRole('button', { name: '移除' }).click()
    expect(await sent(icon)).toEqual({
      params: { providerId: CAS_ID },
      payload: { icon: { kind: 'clear', surface: 'dark' } },
    })
  })
})
