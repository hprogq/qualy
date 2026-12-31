import { lazy } from 'react'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Locator, page } from 'vitest/browser'
import type { ResourceGrantContext } from '@qualy/ui-contract'
import type { ApiResult } from '@qualy/web-runtime/api'
import type { accessApi } from '../src/client/api.ts'
import PeopleKey from '../src/client/person/PeopleKey.tsx'
import PermissionsSide from '../src/client/person/PermissionsSide.tsx'
import PersonRoles from '../src/client/person/PersonRoles.tsx'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The roles of a person, on the page of people: each under the unit it is held
// at, given and taken back there; what all of it lets them do; and one role
// given to several of them at once.

type Grant = ApiResult<typeof accessApi, 'access', 'getUserRoleGrants'>['grants'][number]
type Offer = ApiResult<typeof accessApi, 'access', 'offerRoles'>['roles'][number]

const id = (kind: number, n: number) =>
  `${String(kind).repeat(8)}-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`
const USER = id(1, 1)
const COLLEGE = id(2, 1)
const CLASS = id(2, 2)
const ELSEWHERE = id(2, 3)
const TUTOR = id(3, 1)
const ADMIN = id(3, 2)
const DEAN = id(3, 3)
/** a day is said with its year where that is not this one */
const nextYear = String(new Date().getFullYear() + 1)

const grant = (n: number, over: Partial<Grant> = {}): Grant => ({
  id: id(4, n),
  userId: USER,
  userDisplayName: '张三',
  userBusinessNo: 'T01',
  grantedAt: '2026-01-01T00:00:00.000Z',
  roleId: TUTOR,
  roleCode: 'tutor',
  roleName: '辅导员',
  roleKind: 'org',
  roleStatus: 'active',
  target: { kind: 'org-node', orgNodeId: CLASS, orgNodeName: '1班', coverage: 'self' },
  manageable: true,
  scoped: false,
  resource: null,
  validFrom: null,
  validUntil: null,
  ...over,
})
const offer = (over: Partial<Offer> = {}): Offer => ({
  id: TUTOR,
  name: '辅导员',
  kind: 'org',
  administrator: false,
  places: ['班级'],
  unfit: 0,
  refusal: null,
  ...over,
})
const everywhere = { tenant: true, organization: true }
const units = [
  { id: COLLEGE, name: '软件学院', kind: '学院' },
  { id: CLASS, name: '1班', kind: '班级' },
]
const places = {
  units: [
    { id: COLLEGE, name: '软件学院', parentId: null, orgTypeName: '学院', fits: false },
    { id: CLASS, name: '1班', parentId: COLLEGE, orgTypeName: '班级', fits: true },
    { id: ELSEWHERE, name: '2班', parentId: COLLEGE, orgTypeName: '班级', fits: true },
  ],
}

const show = (
  children: React.ReactNode,
  access: Record<string, unknown> = {},
  over: { manifest?: object; registry?: Parameters<typeof renderScreen>[0]['registry'] } = {},
) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed({ ...emptyManifest(), ...over.manifest }) },
      access: {
        getUserRoleGrants: () => Effect.succeed({ grants: [grant(1)], grantable: everywhere }),
        offerRoles: () => Effect.succeed({ roles: [offer()] }),
        getRolePlaces: () => Effect.succeed(places),
        ...access,
      },
    }),
    ...(over.registry === undefined ? {} : { registry: over.registry }),
    children,
  })
const roles = (over: object = {}) => (
  <PersonRoles
    context={{
      userId: USER,
      name: '张三',
      units,
      onSection: () => {},
      onChanged: () => {},
      ...over,
    }}
  />
)
const steps = () =>
  [...document.querySelectorAll('[data-testid="unit-steps"] > li')].map((step) => step.textContent)
const holds = (part: Locator, words: string) =>
  expect.poll(() => part.element().textContent).toContain(words)
const sent = (call: { mock: { calls: unknown[][] } }) =>
  (call.mock.calls.at(-1)![0] as { payload: unknown }).payload

beforeEach(() => page.viewport(1440, 900))
afterEach(() => vi.restoreAllMocks())

describe('the roles somebody holds', () => {
  it('stand under the unit they are held at, the ones of the whole first', async () => {
    await show(roles(), {
      getUserRoleGrants: () =>
        Effect.succeed({
          grants: [
            grant(1, { validUntil: `${nextYear}-06-30T16:00:00.000Z` }),
            grant(2, {
              roleName: '学院督查',
              roleStatus: 'disabled',
              manageable: false,
              target: {
                kind: 'org-node',
                orgNodeId: ELSEWHERE,
                orgNodeName: '2班',
                coverage: 'subtree',
              },
            }),
            grant(3, { roleName: '公式编写', manageable: false, target: { kind: 'tenant' } }),
            // held inside something else, and no part of where they stand
            grant(4, {
              roleName: '批次审核人',
              scoped: true,
              resource: { namespace: 'test', type: 'round', id: id(9, 1) },
            }),
          ],
          grantable: everywhere,
        }),
    })
    await expect
      .poll(steps)
      .toEqual([
        '全机构公式编写',
        '软件学院学院',
        `1班班级所属单位辅导员仅本单位至 ${nextYear}年6月30日调整有效期撤销`,
        '2班学院督查含下级单位已停用',
      ])
  })

  it('are taken back one at a time, after asking', async () => {
    const takeRolesBack = vi.fn(() => Effect.succeed({ ok: true }))
    const onChanged = vi.fn()
    await show(roles({ onChanged }), { takeRolesBack })
    await page.getByRole('button', { name: '撤销' }).click()
    expect(takeRolesBack).not.toHaveBeenCalled()
    const asked = page.getByRole('alertdialog', { name: '撤销「张三」的「辅导员」' })
    await holds(asked, '任职单位为1班')
    await asked.getByRole('button', { name: '撤销' }).click()
    await expect.poll(() => takeRolesBack.mock.calls.length).toBe(1)
    expect(sent(takeRolesBack)).toEqual({ grantIds: [id(4, 1)] })
    // whoever drew the page reads again what it tells of them
    await expect.poll(() => onChanged.mock.calls.length).toBe(1)
  })

  it('say why one could not be taken back, and stay', async () => {
    await show(roles(), {
      takeRolesBack: () => Effect.fail(apiError('LAST_ADMINISTRATOR')),
    })
    await page.getByRole('button', { name: '撤销' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '撤销' }).click()
    await expect.element(page.getByText('机构将失去最后一个还能登录的管理员。')).toBeVisible()
    await expect.poll(steps).toHaveLength(2)
  })

  it('may be held until another day, begun from the one there is', async () => {
    const setRoleGrantTerms = vi.fn(() => Effect.succeed({ ok: true }))
    await show(roles(), {
      getUserRoleGrants: () =>
        Effect.succeed({
          grants: [grant(1, { validUntil: '2030-06-30T16:00:00.000Z' })],
          grantable: everywhere,
        }),
      setRoleGrantTerms,
    })
    await page.getByRole('button', { name: '调整有效期' }).click()
    const dialog = page.getByRole('dialog', { name: '调整有效期' })
    await dialog.getByRole('radio', { name: '长期有效' }).click()
    await dialog.getByRole('button', { name: '保存' }).click()
    await expect.poll(() => setRoleGrantTerms.mock.calls.length).toBe(1)
    expect(sent(setRoleGrantTerms)).toEqual({ grantIds: [id(4, 1)], validUntil: null })
  })

  it('offer neither a move nor a role to a reader who may do neither', async () => {
    await show(roles(), {
      getUserRoleGrants: () =>
        Effect.succeed({
          grants: [grant(1, { manageable: false })],
          grantable: { tenant: false, organization: false },
        }),
    })
    await expect.poll(steps).toHaveLength(2)
    expect(page.getByRole('button').elements()).toHaveLength(0)
  })
})

describe('giving a role to people', () => {
  it('asks which one first, then where, and gives it', async () => {
    const giveRole = vi.fn(() => Effect.succeed({ given: 1, already: 0 }))
    const offerRoles = vi.fn(() =>
      Effect.succeed({
        roles: [offer(), offer({ id: DEAN, name: '院长', places: ['学院'], unfit: 1 })],
      }),
    )
    await show(roles(), { giveRole, offerRoles })
    await page.getByRole('button', { name: '授予角色' }).click()
    const window = page.getByTestId('give-people')
    expect(sent(offerRoles)).toEqual({ userIds: [USER] })
    const act = window.getByRole('button', { name: '授予', exact: true })
    await expect.element(act).toBeDisabled()
    await expect.element(window.getByText('请先选择角色，再设置任职单位和有效期')).toBeVisible()
    // nobody chosen can hold it, so it cannot be chosen
    await expect.element(window.getByRole('option', { name: /院长/ })).toBeDisabled()
    await holds(window.getByRole('option', { name: /院长/ }), '不适用于所选用户的类型')
    await window.getByRole('option', { name: /辅导员/ }).click()
    await window.getByRole('radio', { name: '所属单位' }).click()
    await window.getByRole('radio', { name: '仅本单位' }).click()
    await act.click()
    await expect.poll(() => giveRole.mock.calls.length).toBe(1)
    expect(sent(giveRole)).toEqual({
      roleId: TUTOR,
      userIds: [USER],
      at: { kind: 'own-unit', coverage: 'self' },
      validUntil: null,
    })
    await expect.element(window).not.toBeInTheDocument()
  })

  it('names the ones who cannot hold it there, and gives it to the others', async () => {
    const giveRole = vi
      .fn()
      .mockReturnValueOnce(
        Effect.fail(
          apiError('GRANTS_REFUSED', {
            refusals: [{ userId: id(1, 2), displayName: '李四', refusal: 'person-disabled' }],
          }),
        ),
      )
      .mockReturnValue(Effect.succeed({ given: 1, already: 0 }))
    const onDone = vi.fn()
    await show(
      <PeopleKey
        context={{
          people: [
            { id: USER, name: '张三' },
            { id: id(1, 2), name: '李四' },
          ],
          onDone,
        }}
      />,
      { giveRole, offerRoles: () => Effect.succeed({ roles: [offer({ unfit: 1 })] }) },
    )
    await page.getByRole('button', { name: '授予角色' }).click()
    const window = page.getByTestId('give-people')
    await holds(window.getByRole('option', { name: /辅导员/ }), '1 人不适用')
    await window.getByRole('option', { name: /辅导员/ }).click()
    await window.getByRole('radio', { name: '各自所属单位' }).click()
    await window.getByRole('button', { name: '授予', exact: true }).click()
    await holds(window.getByTestId('give-refused'), '李四')
    await window.getByRole('button', { name: '授予其余 1 人' }).click()
    await expect.poll(() => giveRole.mock.calls.length).toBe(2)
    expect(sent(giveRole)).toMatchObject({ userIds: [USER] })
    await expect.poll(() => onDone.mock.calls.length).toBe(1)
  })

  it('asks once more before the role that carries everything', async () => {
    const giveRole = vi.fn(() => Effect.succeed({ given: 1, already: 0 }))
    await show(roles(), {
      giveRole,
      offerRoles: () =>
        Effect.succeed({
          roles: [
            offer({
              id: ADMIN,
              name: '机构管理员',
              kind: 'tenant',
              administrator: true,
              places: null,
            }),
          ],
        }),
    })
    await page.getByRole('button', { name: '授予角色' }).click()
    const window = page.getByTestId('give-people')
    await window.getByRole('option', { name: /机构管理员/ }).click()
    // it is held at no unit, so none is asked for
    await expect.element(window.getByText('任职单位')).not.toBeInTheDocument()
    await window.getByRole('button', { name: '授予', exact: true }).click()
    expect(giveRole).not.toHaveBeenCalled()
    await page.getByRole('alertdialog').getByRole('button', { name: '授予' }).click()
    await expect.poll(() => giveRole.mock.calls.length).toBe(1)
    expect(sent(giveRole)).toMatchObject({ roleId: ADMIN, at: { kind: 'tenant' } })
  })

  it('has the ones the reader will look for after them, each with why it is not theirs to give', async () => {
    await show(roles(), {
      offerRoles: () =>
        Effect.succeed({
          roles: [
            offer({ id: DEAN, name: '院长', refusal: 'authority' }),
            offer({ id: ADMIN, name: '往届辅导员', refusal: 'closed' }),
            offer(),
          ],
        }),
    })
    await page.getByRole('button', { name: '授予角色' }).click()
    const listed = page.getByRole('listbox', { name: '角色' }).getByRole('option')
    await expect.element(listed.first()).toBeVisible()
    expect(
      listed
        .elements()
        .map((one) => [one.textContent, (one as HTMLButtonElement).disabled] as const),
    ).toEqual([
      ['辅导员可在班级任职', false],
      ['院长您没有授予该角色的权限', true],
      ['往届辅导员该角色已暂停授予', true],
    ])
  })

  it('says so where there is none the reader can give', async () => {
    await show(roles(), { offerRoles: () => Effect.succeed({ roles: [] }) })
    await page.getByRole('button', { name: '授予角色' }).click()
    await expect.element(page.getByText('没有您可以授予的角色')).toBeVisible()
  })

  it('takes one half after the other in the hand', async () => {
    await page.viewport(390, 844)
    await show(roles())
    await page.getByRole('button', { name: '授予角色' }).click()
    const window = page.getByTestId('give-people')
    const next = window.getByRole('button', { name: '下一步' })
    await expect.element(next).toBeDisabled()
    await window.getByRole('option', { name: /辅导员/ }).click()
    await next.click()
    await expect.element(window.getByRole('radio', { name: '指定单位' })).toBeVisible()
    await expect.element(window.getByRole('option', { name: /辅导员/ })).not.toBeInTheDocument()
  })
})

describe('what somebody may do', () => {
  const source = (over: object = {}) => ({
    roleId: TUTOR,
    roleCode: 'tutor',
    roleName: '辅导员',
    grantId: id(4, 1),
    target: { kind: 'org-node', orgNodeId: CLASS, orgNodeName: '1班', coverage: 'self' },
    ...over,
  })
  const side = (
    <PermissionsSide
      context={{ userId: USER, name: '张三', onSection: () => {}, onChanged: () => {} }}
    />
  )

  it('says of each permission which role gives it, and where', async () => {
    await show(side, {
      getUserEffectivePermissions: () =>
        Effect.succeed({
          permissions: [
            {
              code: 'test.review',
              name: '审核申报',
              group: '业务',
              target: 'org-node',
              sources: [
                source(),
                source({
                  grantId: id(4, 2),
                  target: {
                    kind: 'org-node',
                    orgNodeId: COLLEGE,
                    orgNodeName: '软件学院',
                    coverage: 'subtree',
                  },
                }),
                source({
                  roleId: ADMIN,
                  roleName: '机构管理员',
                  grantId: id(4, 3),
                  target: { kind: 'tenant' },
                }),
              ],
            },
          ],
        }),
    })
    const cells = () => [...document.querySelectorAll('tbody td')].map((cell) => cell.textContent)
    await expect
      .poll(cells)
      .toEqual(['审核申报', '业务', '辅导员 1班、软件学院及下级单位机构管理员 全机构'])
  })

  it('tells what is held inside one thing by whoever knows that thing', async () => {
    const Round = ({ context }: { context: ResourceGrantContext }) => (
      <span>{`春季批次 ${context.grant.roleName}`}</span>
    )
    await show(
      side,
      {
        getUserEffectivePermissions: () => Effect.succeed({ permissions: [] }),
        getUserRoleGrants: () =>
          Effect.succeed({
            grants: [
              grant(1),
              grant(4, {
                roleName: '批次审核人',
                scoped: true,
                resource: { namespace: 'test', type: 'round', id: id(9, 1) },
              }),
            ],
            grantable: everywhere,
          }),
      },
      {
        manifest: {
          collections: {
            'iam/resource-grant-presenters': [
              { id: 'test/round', namespace: 'test', type: 'round', renderer: 'test/round' },
            ],
          },
          slots: { 'iam/resource-grant-renderer': [{ id: 'test/round', order: 0 }] },
        },
        registry: {
          slots: {
            'iam/resource-grant-renderer': {
              'test/round': lazy(() => Promise.resolve({ default: Round as never })),
            },
          },
        },
      },
    )
    await expect.element(page.getByText('仅在指定业务中有效的角色')).toBeVisible()
    await expect.element(page.getByText('春季批次 批次审核人')).toBeVisible()
    await expect.element(page.getByText('暂无权限')).toBeVisible()
  })
})
