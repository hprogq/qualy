import { Effect } from 'effect'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import AccountSecurityPage from '../src/client/account/AccountSecurityPage.tsx'
import {
  accountStubs,
  CAMPUS,
  campus,
  HUB,
  hub,
  local,
  own,
  shown,
  unboundHub,
} from './support/account.tsx'
import { addressNow, apiError, fakeClient, renderScreen } from './support/screen.tsx'

// How the reader comes in and how well that is kept. What the page has to get
// right is what it offers and what it sends: what would raise the score and
// never that anything must be done, a password only where one may be set, an
// account let go only where the server said it may be - and that whatever
// decides who can reach the account is shown first to be asked by them.

const show = (
  self: Record<string, unknown> = {},
  over: { route?: string; auth?: Record<string, unknown> } = {},
) =>
  renderScreen({
    client: fakeClient(accountStubs(self, over.auth === undefined ? {} : { auth: over.auth })),
    route: over.route ?? '/account/security',
    children: <AccountSecurityPage />,
  })
const safety = () => page.getByTestId('account-safety')
const kept = (what: 'password' | 'email') =>
  page.getByTestId('account-kept').element().querySelector<HTMLElement>(`[data-kept="${what}"]`)!
const ways = () => page.getByTestId('account-ways')
const wayOf = (type: string) => ways().element().querySelector<HTMLElement>(`[data-way="${type}"]`)!
const steps = () =>
  [...document.querySelectorAll<HTMLElement>('[data-step]')].map((step) => step.dataset['step'])

beforeEach(() => page.viewport(1280, 900))

describe('how well the account is kept', () => {
  it('is a score, with what would raise it and what each is good for', async () => {
    const verify = vi.fn(() => Effect.succeed({ sent: true }))
    await show({
      getSelf: () => Effect.succeed(own({ emailVerified: false, passwordStatus: 'unset' })),
      listSelfEntrances: () =>
        Effect.succeed({ entrances: [campus(), local({ bound: null }), unboundHub()] }),
      createSelfEmailVerification: verify,
    })
    await expect.element(page.getByTestId('safety-ring')).toHaveAttribute('data-score', '60')
    expect(steps()).toEqual(['email', 'second'])
    await expect.element(safety().getByText('完成验证后，可便于您找回密码')).toBeVisible()
    expect(safety().getByText('可提升 20 分').elements()).toHaveLength(2)
    await safety().getByRole('button', { name: '发送验证邮件' }).click()
    await vi.waitFor(() => expect(verify).toHaveBeenCalledTimes(1))
    // a password waits for the address; what can be bound now is offered now
    expect(safety().getByRole('button', { name: '设置密码' }).elements()).toHaveLength(0)
    await expect.element(safety().getByRole('button', { name: '绑定代码托管' })).toBeVisible()
  })

  it('asks for nothing once there is nothing left to do', async () => {
    await show()
    await expect.element(page.getByTestId('safety-ring')).toHaveAttribute('data-score', '100')
    await expect.element(safety().getByText('您已完成全部安全设置')).toBeVisible()
    expect(steps()).toEqual([])
  })
})

describe('the reader’s ways in', () => {
  it('offers to let go only of what the server says may go', async () => {
    const release = vi.fn(() => Effect.succeed({ signedOut: false }))
    await show({
      listSelfEntrances: () =>
        Effect.succeed({
          entrances: [
            local(),
            hub(),
            hub({
              providerId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
              type: 'another',
              unbindable: false,
            }),
          ],
        }),
      deleteSelfAuthBinding: release,
    })
    await expect.element(ways().getByText('已绑定 zhang-dev').first()).toBeVisible()
    const offered = page.getByRole('button', { name: '解除绑定' })
    expect(offered.elements()).toHaveLength(1)
    await offered.click()
    const asked = page.getByRole('alertdialog')
    await expect.element(asked).toBeVisible()
    expect(release).not.toHaveBeenCalled()
    await asked.getByRole('button', { name: '解除绑定' }).click()
    await vi.waitFor(() => expect(release).toHaveBeenCalledWith({ params: { providerId: HUB } }))
  })

  it('says what a way in finds them by, and whose it is to fill in what is wanting', async () => {
    await show({
      getSelf: () => Effect.succeed(own({ email: null, emailVerified: false, businessNo: null })),
      listSelfEntrances: () => Effect.succeed({ entrances: [local({ bound: null }), campus()] }),
    })
    await expect.element(ways()).toBeVisible()
    expect(wayOf('local').textContent).toContain('需要先填写邮箱')
    // their number is the institution's to give: said, and nothing to press
    expect(wayOf('cas').textContent).toContain('需要学工号，请联系所属单位')
    expect(wayOf('cas').querySelector('a, button')).toBeNull()
  })

  it('binds where a way takes an account, and says why a bind came back', async () => {
    await show(
      { listSelfEntrances: () => Effect.succeed({ entrances: [local(), unboundHub()] }) },
      { route: '/account/security?error=AUTH_BINDING_SUBJECT_TAKEN' },
    )
    const failure = page.getByTestId('account-failure')
    await expect.element(failure).toMatchTextContent('该账号已绑定至其他用户')
    await expect.element(ways()).toBeVisible()
    expect(wayOf('local').querySelector('button')).toBeNull()
    expect(wayOf('github').querySelector('button')?.textContent).toBe('绑定')
    // read, and put away: it leaves the address with it
    await failure.getByRole('button', { name: '关闭' }).click()
    await expect.poll(() => document.querySelector('[data-testid="account-failure"]')).toBeNull()
    expect(addressNow()).not.toContain('error=')
  })

  it('tells a refusal of a driver’s own in the words the driver has for it', async () => {
    await show(
      {},
      {
        route: '/account/security?error=ACME_BINDING_REFUSED',
        auth: {
          listLoginMethods: () =>
            Effect.succeed({
              tenant: null,
              methods: [],
              passwordRule: null,
              failureMessages: { ACME_BINDING_REFUSED: '外部登录服务拒绝了此次绑定。' },
            }),
        },
      },
    )
    await expect
      .element(page.getByTestId('account-failure'))
      .toMatchTextContent('外部登录服务拒绝了此次绑定。')
  })

  it('asks to sign in again first where that is how the account shows it is theirs', async () => {
    await show({
      listSelfEntrances: () => Effect.succeed({ entrances: [unboundHub()] }),
      getSelfReauthentication: () =>
        Effect.succeed(
          shown({
            method: 'sign-in',
            until: null,
            entrances: [
              {
                providerId: CAMPUS,
                name: '统一身份认证',
                type: 'cas',
                href: '/api/auth/cas/campus/start',
              },
            ],
          }),
        ),
    })
    await ways().getByRole('button', { name: '绑定' }).click()
    await expect
      .element(page.getByTestId('reauthentication'))
      .toHaveAttribute('data-method', 'sign-in')
    // one way to sign in again for each way the server named
    await expect
      .element(page.getByTestId('reauthentication-entrance'))
      .toHaveAttribute('data-provider-id', CAMPUS)
  })
})

describe('the reader’s password', () => {
  it('is changed with the one there is', async () => {
    const put = vi.fn(() => Effect.succeed({ ok: true as const }))
    await show({ putSelfPassword: put })
    await page.getByRole('button', { name: '修改密码' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabelText(/^当前密码/).fill('old password here')
    await dialog.getByLabelText(/^新密码/).fill('new password here')
    // held to the same list as every other form that sets a password
    await expect
      .poll(() =>
        document
          .querySelector('[data-testid="password-checklist"] [data-check="unguessable"]')
          ?.getAttribute('data-state'),
      )
      .toBe('met')
    // two that differ are told apart before anything is sent
    await dialog.getByLabelText(/^再次输入新密码/).fill('another password')
    await dialog.getByRole('button', { name: '修改密码' }).click()
    await expect.element(dialog.getByText('两次输入的密码不一致')).toBeVisible()
    expect(put).not.toHaveBeenCalled()
    await dialog.getByLabelText(/^再次输入新密码/).fill('new password here')
    await dialog.getByRole('button', { name: '修改密码' }).click()
    await vi.waitFor(() =>
      expect(put).toHaveBeenCalledWith({
        payload: { newPassword: 'new password here', currentPassword: 'old password here' },
      }),
    )
  })

  it('is not offered before the address is proven, nor where none is taken', async () => {
    const { unmount } = await show({
      getSelf: () => Effect.succeed(own({ passwordStatus: 'unset', emailVerified: false })),
    })
    await expect.element(page.getByTestId('account-kept')).toBeVisible()
    expect(kept('password').textContent).toContain('验证邮箱后可以设置密码')
    expect(kept('password').querySelector('button')).toBeNull()
    await unmount()
    await show({ getSelf: () => Effect.succeed(own({ passwordStatus: 'unavailable' })) })
    await expect.element(page.getByTestId('account-kept')).toBeVisible()
    expect(kept('password')).toBeNull()
  })

  it('is set for the first time by somebody who has shown it is them, with a code to their address', async () => {
    let until: string | null = null
    const send = vi.fn(() => Effect.succeed({ ok: true as const }))
    const prove = vi.fn(() => {
      until = new Date(Date.now() + 600_000).toISOString()
      return Effect.succeed({ until })
    })
    await show({
      getSelf: () => Effect.succeed(own({ passwordStatus: 'unset' })),
      getSelfReauthentication: () => Effect.sync(() => shown({ method: 'email', until })),
      createSelfReauthenticationCode: send,
      putSelfReauthentication: prove,
    })
    await page.getByTestId('account-kept').getByRole('button', { name: '设置密码' }).click()
    const asked = page.getByTestId('reauthentication')
    await expect.element(asked).toHaveAttribute('data-method', 'email')
    await page.getByRole('button', { name: '发送验证码' }).click()
    await expect.element(asked).toHaveAttribute('data-code-sent', 'true')
    await page.getByLabelText('验证码').fill('123456')
    await page.getByRole('button', { name: '继续' }).click()
    await vi.waitFor(() =>
      expect(prove).toHaveBeenCalledWith({ payload: { method: 'code', code: '123456' } }),
    )
    // the form the code was for
    await expect.element(page.getByLabelText(/^新密码/)).toBeInTheDocument()
  })
})

describe('the reader’s address', () => {
  it('moves once they have shown it is them, and is told it takes a link to finish', async () => {
    let until: string | null = null
    const prove = vi.fn(() => {
      until = new Date(Date.now() + 600_000).toISOString()
      return Effect.succeed({ until })
    })
    const change = vi.fn(() => Effect.succeed({ ok: true as const }))
    await show({
      getSelfReauthentication: () => Effect.sync(() => shown({ until })),
      putSelfReauthentication: prove,
      createSelfEmailChange: change,
    })
    await page.getByRole('button', { name: '更改' }).click()
    await expect
      .element(page.getByTestId('reauthentication'))
      .toHaveAttribute('data-method', 'password')
    // the address form waits until the reader has shown it
    expect(document.querySelector('input[type="email"]')).toBeNull()
    await page.getByLabelText('当前密码').fill('current password here')
    await page.getByRole('button', { name: '继续' }).click()
    await vi.waitFor(() =>
      expect(prove).toHaveBeenCalledWith({
        payload: { method: 'password', password: 'current password here' },
      }),
    )
    await page.getByRole('textbox', { name: '新邮箱' }).fill('zhang.new@school.edu')
    await page.getByRole('dialog').getByRole('button', { name: '发送验证邮件' }).click()
    await vi.waitFor(() =>
      expect(change).toHaveBeenCalledWith({ payload: { newEmail: 'zhang.new@school.edu' } }),
    )
  })

  it('says under the field what is wrong with it, once the typing has settled', async () => {
    const change = vi.fn(() => Effect.fail(apiError('USER_EMAIL_CONFLICT')))
    await show({ createSelfEmailChange: change })
    await page.getByRole('button', { name: '更改' }).click()
    const dialog = page.getByRole('dialog')
    const address = dialog.getByRole('textbox', { name: '新邮箱' })
    const send = dialog.getByRole('button', { name: '发送验证邮件' })
    await expect.element(address).toHaveAttribute('aria-required', 'true')
    await expect.element(send).toBeDisabled()

    // not an address: said once it has settled, and not sent
    await address.fill('zhang.new')
    await expect.element(dialog.getByTestId('field-error')).toBeVisible()
    await expect.element(send).toBeDisabled()

    // somebody else's: said under the field too, not above the form
    await address.fill('taken@school.edu')
    await expect.element(send).toBeEnabled()
    await send.click()
    await vi.waitFor(() => expect(change).toHaveBeenCalledTimes(1))
    await expect.element(address).toHaveAttribute('aria-invalid', 'true')

    // put away, it keeps nothing for the next time
    await dialog.getByRole('button', { name: '取消' }).click()
    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull()
    await page.getByRole('button', { name: '更改' }).click()
    await expect.element(address).toHaveValue('')
    expect(document.querySelector('[data-testid="field-error"]')).toBeNull()
  })

  it('offers nothing to press where the account has no way to show whose it is', async () => {
    const change = vi.fn(() => Effect.succeed({ ok: true as const }))
    await show({
      getSelf: () => Effect.succeed(own({ passwordStatus: 'unavailable', emailVerified: false })),
      getSelfReauthentication: () => Effect.succeed(shown({ method: 'unavailable', until: null })),
      createSelfEmailChange: change,
    })
    await page.getByRole('button', { name: '更改' }).click()
    const asked = page.getByTestId('reauthentication')
    await expect.element(asked).toHaveAttribute('data-method', 'unavailable')
    expect(page.getByRole('button', { name: '继续' }).elements()).toHaveLength(0)
    expect(document.querySelector('input[type="email"]')).toBeNull()
    // said as a state with a title, not a stray line, and the one press left closes it
    expect(asked.element().querySelector('[data-slot="empty"]')).not.toBeNull()
    expect(page.getByRole('button', { name: '取消' }).elements()).toHaveLength(0)
    await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).last().click()
    await expect.poll(() => document.querySelector('[data-testid="reauthentication"]')).toBeNull()
    expect(change).not.toHaveBeenCalled()
  })
})

describe('where the reader is signed in', () => {
  const CHROME_MAC =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0 Safari/537.36'
  const SAFARI_PHONE =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'
  const session = (id: string, current: boolean, userAgent: string) => ({
    id,
    current,
    entrance: { name: '邮箱密码', type: 'local' },
    createdAt: '2026-09-20T08:00:00.000Z',
    lastUsedAt: '2026-09-23T08:00:00.000Z',
    expiresAt: '2026-10-20T08:00:00.000Z',
    clientIp: '203.0.113.7',
    userAgent,
  })
  const devices = () => page.getByTestId('account-devices')

  it('ends one other device, or every other at once, and never offers the one in hand', async () => {
    const endOne = vi.fn(() => Effect.succeed({ ok: true as const }))
    const endAll = vi.fn(() => Effect.succeed({ ended: 1 }))
    await show({
      listSelfSessions: () =>
        Effect.succeed({
          items: [session('s-here', true, CHROME_MAC), session('s-phone', false, SAFARI_PHONE)],
          nextCursor: null,
        }),
      deleteSelfSession: endOne,
      deleteSelfSessions: endAll,
    })
    // the device in the words a person knows it by
    await expect.element(devices().getByText('Chrome - macOS')).toBeVisible()
    await expect.element(devices().getByText('Safari - iOS')).toBeVisible()
    const line = (id: string) =>
      devices().element().querySelector<HTMLElement>(`[data-session="${id}"]`)!
    expect(line('s-here').textContent).toContain('本设备')
    expect(line('s-here').querySelector('button')).toBeNull()
    line('s-phone').querySelector('button')!.click()
    await vi.waitFor(() =>
      expect(endOne).toHaveBeenCalledWith({ params: { sessionId: 's-phone' } }),
    )

    await devices().getByRole('button', { name: '退出其他设备' }).click()
    const asked = page.getByRole('alertdialog')
    await expect.element(asked).toBeVisible()
    expect(endAll).not.toHaveBeenCalled()
    await asked.getByRole('button', { name: '退出其他设备' }).click()
    await vi.waitFor(() => expect(endAll).toHaveBeenCalledTimes(1))
  })

  it('is told beside how they last came in, which leads to the whole record', async () => {
    await show({
      listSelfSignIns: () =>
        Effect.succeed({
          items: [
            {
              id: 'a',
              occurredAt: '2026-09-23T08:00:00.000Z',
              outcome: 'failure' as const,
              entrance: { name: '邮箱密码', type: 'local' },
              current: false,
              clientIp: '203.0.113.7',
              userAgent: SAFARI_PHONE,
            },
          ],
          total: 1,
          page: 1,
          pageSize: 5,
        }),
    })
    const beside = page.getByRole('complementary', { name: '最近登录' })
    await expect.element(beside.getByText('Safari - iOS')).toBeVisible()
    await expect.element(beside.getByText('失败')).toBeVisible()
    await expect
      .element(beside.getByRole('link', { name: '查看全部' }))
      .toHaveAttribute('href', '/account/activity')
  })
})
