import { Effect } from 'effect'
import { beforeEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import type { ApiResult } from '@qualy/web-runtime/api'
import RolesAside from '../src/client/account/RolesAside.tsx'
import RolesFigure from '../src/client/account/RolesFigure.tsx'
import AccountRolesPage from '../src/client/AccountRolesPage.tsx'
import type { accessApi } from '../src/client/api.ts'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The reader's own roles: each under the unit it is held at, with how far it
// reaches and for how long; what all of them let the reader do; and how many
// there are, beside the page and beside who the reader is.

type Told = ApiResult<typeof accessApi, 'access', 'listSelfRoles'>
type Role = Told['roles'][number]

const units = [
  { id: 'top', name: '示例大学', kind: '学校' },
  { id: 'own', name: '软件学院', kind: '学院' },
]
const at = (orgNodeId: string, orgNodeName: string, coverage: 'self' | 'subtree' = 'subtree') => ({
  kind: 'org-node' as const,
  orgNodeId,
  orgNodeName,
  coverage,
})
const role = (grantId: string, over: Partial<Role> = {}): Role => ({
  grantId,
  roleName: '辅导员',
  target: at('own', '软件学院'),
  resource: null,
  validFrom: null,
  validUntil: null,
  allPermissions: false,
  permissions: [],
  ...over,
})
const may = (name: string, group: string | null = null) => ({ code: `x.${name}`, name, group })

const show = (roles: readonly Role[] | Effect.Effect<never>, children = <AccountRolesPage />) =>
  renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [{ id: 'rbac/account-roles', path: '/account/roles', layout: 'blank' }],
          }),
      },
      access: {
        listSelfRoles: () =>
          Array.isArray(roles) ? Effect.succeed({ units, roles } satisfies Told) : roles,
      },
    }),
    route: '/account/roles',
    children,
  })
const steps = () =>
  [...document.querySelectorAll('[data-testid="unit-steps"] > li')].map((one) => one.textContent)
const permissions = () =>
  [...document.querySelectorAll('[data-testid="account-permissions"] dl > div')].map((one) =>
    [...one.children].map((cell) => cell.textContent),
  )

beforeEach(() => page.viewport(1280, 900))

describe('the reader’s own roles', () => {
  it('stand under the unit each is held at, from the whole institution down', async () => {
    await show([
      role('g1', { validUntil: '2099-06-30T15:59:59.000Z' }),
      role('g2', { roleName: '规则维护', target: { kind: 'tenant' } }),
      role('g3', { roleName: '评议员', target: at('far', '外国语学院', 'self') }),
    ])
    await expect
      .poll(steps)
      .toEqual([
        '全机构规则维护长期有效',
        '示例大学学校',
        '软件学院学院所属单位辅导员含下级单位至 2099年6月30日',
        '外国语学院评议员仅本单位长期有效',
      ])
    await expect.element(page.getByText('暂无权限')).toBeVisible()
  })

  it('let the reader do each thing once, under what it is about', async () => {
    await show([
      role('g1', { permissions: [may('审核申报', '综合测评'), may('使用助手', 'AI 助手')] }),
      role('g2', { permissions: [may('审核申报', '综合测评'), may('管理批次', '综合测评')] }),
      role('g3', { permissions: [may('其他事项')] }),
    ])
    await expect.poll(permissions).toEqual([
      ['综合测评', '审核申报、管理批次'],
      ['AI 助手', '使用助手'],
      ['其他', '其他事项'],
    ])
    await expect.element(page.getByText('4 项')).toBeVisible()
  })

  it('that carry everything say so, and are not listed one by one', async () => {
    await show([
      role('g', {
        roleName: '系统管理员',
        target: { kind: 'tenant' },
        allPermissions: true,
        permissions: [may('审核申报', '综合测评')],
      }),
    ])
    await expect.element(page.getByText('拥有系统中的全部权限')).toBeVisible()
    expect(permissions()).toEqual([])
  })

  it('held inside one thing alone are told apart, and let the reader do nothing elsewhere', async () => {
    await show([
      role('g', {
        roleName: '临时审核员',
        resource: { namespace: 'probe', type: 'thing', id: 't' },
        permissions: [may('审核申报', '综合测评')],
      }),
    ])
    await expect
      .element(page.getByRole('heading', { name: '仅在指定业务中有效的角色' }))
      .toBeVisible()
    await expect.element(page.getByTestId('grant-origin-plain')).toBeVisible()
    expect(steps()).toEqual(['示例大学学校', '软件学院学院所属单位'])
    expect(permissions()).toEqual([])
  })

  // A server that cannot serve right now is told apart from one that failed,
  // and the state stands under the page's own heading.
  it('say they could not be read the way the reading failed', async () => {
    await show(Effect.fail(apiError('SERVICE_UNAVAILABLE')) as never)
    const state = () => document.querySelector('[data-slot="resource-state"]')
    await expect.poll(() => state()?.getAttribute('data-state')).toBe('unavailable')
    await expect.element(page.getByRole('button', { name: '重试' })).toBeVisible()
    expect(state()?.querySelector('h3')).not.toBeNull()
  })
})

describe('beside the reader’s account', () => {
  const held = [role('g1'), role('g2', { roleName: '规则维护', target: { kind: 'tenant' } })]

  it('are counted at the end of their own section, and of no other', async () => {
    await show(
      held,
      <>
        <i data-testid="own">
          <RolesFigure context={{ navigationId: 'rbac/account/roles' }} />
        </i>
        <i data-testid="other">
          <RolesFigure context={{ navigationId: 'auth/account/profile' }} />
        </i>
      </>,
    )
    await expect.element(page.getByTestId('own')).toHaveTextContent('2')
    expect(page.getByTestId('other').element().textContent).toBe('')
  })

  it('are named with where each is held, and lead to the page', async () => {
    await show(held, <RolesAside />)
    await expect.element(page.getByText('辅导员')).toBeVisible()
    await expect.element(page.getByText('全机构')).toBeVisible()
    await expect
      .element(page.getByRole('link', { name: '查看' }))
      .toHaveAttribute('href', '/account/roles')
  })
})
