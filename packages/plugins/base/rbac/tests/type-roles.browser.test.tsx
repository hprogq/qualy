import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import { SaveFoot } from '@qualy/ui/folio'
import { useSheetDrafts } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import type { accessApi } from '../src/client/api.ts'
import TypeRoles from '../src/client/TypeRoles.tsx'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// Which roles a kind of person may hold, as a part of a page that is another
// plugin's: what is changed in it is saved by the bar of that page.

type Rules = ApiResult<typeof accessApi, 'access', 'getRoleRules'>
type Role = Rules['roles'][number]

const STUDENT = '11111111-1111-4111-8111-111111111101'
const ROLES = {
  reviewer: '22222222-2222-4222-8222-222222222201',
  tutor: '22222222-2222-4222-8222-222222222202',
  admin: '22222222-2222-4222-8222-222222222203',
  draft: '22222222-2222-4222-8222-222222222204',
} as const

const role = (over: Partial<Role> & Pick<Role, 'id' | 'name'>): Role => ({
  code: over.id,
  description: null,
  kind: 'org',
  status: 'active',
  holdsEveryPermission: false,
  systemKey: null,
  assignable: true,
  version: 1,
  grantCount: 0,
  everGranted: false,
  permissions: [],
  unavailablePermissions: [],
  holderPolicy: { mode: 'allow-list', userTypeIds: [] },
  anchorPolicy: { mode: 'unrestricted' },
  appoints: [],
  people: 0,
  grantable: true,
  byUserType: [],
  byOrgType: [],
  ...over,
})

const rules = (canManage = true): Rules => ({
  roles: [
    role({
      id: ROLES.reviewer,
      name: '班级审核员',
      holderPolicy: { mode: 'allow-list', userTypeIds: [STUDENT] },
      people: 3,
      byUserType: [{ id: STUDENT, people: 3 }],
    }),
    role({ id: ROLES.tutor, name: '辅导员' }),
    role({
      id: ROLES.admin,
      name: '机构管理员',
      kind: 'tenant',
      systemKey: 'tenant-admin',
      holdsEveryPermission: true,
    }),
    role({ id: ROLES.draft, name: '未启用的角色', status: 'draft' }),
  ],
  userTypes: [{ id: STUDENT, name: '学生' }],
  orgTypes: [],
  capabilities: { canManage, canAppoint: false },
})

/** the page of a kind of person, with nothing on it but the part and the bar */
function Sheet() {
  const { count, says, saving, save, drop, hold } = useSheetDrafts(null)
  return (
    <>
      <TypeRoles context={{ userTypeId: STUDENT, name: '学生', hold }} />
      {count > 0 && (
        <SaveFoot
          says={`${String(count)} changed`}
          note={says[0]}
          dropLabel="drop"
          saveLabel="save"
          saving={saving}
          onDrop={drop}
          onSave={() => void save()}
        />
      )}
    </>
  )
}

const open = (access: Record<string, unknown> = {}) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      access: { getRoleRules: () => Effect.succeed(rules()), ...access },
    }),
    children: <Sheet />,
  })
const card = (name: string) => page.getByTestId('type-roles').getByRole('button', { name })

describe('the roles a kind of person may hold', () => {
  beforeEach(() => page.viewport(1000, 700))

  it('are saved by the bar of the page they stand on', async () => {
    const change = vi.fn((_: { payload: unknown }) => Effect.succeed({ ok: true }))
    await open({ changeRoleRules: change })
    await expect.element(card('班级审核员')).toHaveAttribute('aria-pressed', 'true')
    // what every tenant keeps as it is, and what is not in use yet, are no choice here
    expect(card('机构管理员').elements()).toHaveLength(0)
    expect(card('未启用的角色').elements()).toHaveLength(0)
    await card('辅导员').click()
    await expect.element(page.getByRole('status')).toMatchTextContent('1 changed')
    await expect.element(page.getByText('1 个角色的任职条件')).toBeVisible()
    await page.getByRole('button', { name: 'save' }).click()
    await vi.waitFor(() => expect(change).toHaveBeenCalledOnce())
    expect(change.mock.calls[0]![0]).toMatchObject({
      payload: {
        userTypes: {
          allow: [{ roleId: ROLES.tutor, userTypeId: STUDENT }],
          forbid: [],
          everybody: [],
        },
      },
    })
    await expect.poll(() => page.getByRole('status').elements().length).toBe(0)
  })

  it('stay changed where saving was refused, and are put back by the page', async () => {
    await open({ changeRoleRules: () => Effect.fail(apiError('ACCESS_DENIED')) })
    await card('辅导员').click()
    await page.getByRole('button', { name: 'save' }).click()
    await expect.element(card('辅导员')).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'drop' }).click()
    await expect.element(card('辅导员')).toHaveAttribute('aria-pressed', 'false')
  })

  it('lose no role somebody of the kind holds', async () => {
    await open()
    await card('班级审核员').click()
    const question = page.getByRole('alertdialog')
    await expect.element(question).toMatchTextContent('3 名「学生」正在担任「班级审核员」')
    await question.getByRole('button', { name: '取消' }).click()
    await expect.element(card('班级审核员')).toHaveAttribute('aria-pressed', 'true')
    expect(page.getByRole('status').elements()).toHaveLength(0)
  })

  it('are only read by whoever may not change roles', async () => {
    await open({ getRoleRules: () => Effect.succeed(rules(false)) })
    await expect.element(page.getByTestId('type-roles')).toMatchTextContent('班级审核员')
    expect(page.getByTestId('type-roles').getByRole('button').elements()).toHaveLength(0)
    expect(page.getByText('辅导员').elements()).toHaveLength(0)
  })
})
