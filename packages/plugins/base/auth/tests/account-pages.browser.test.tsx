import { Effect } from 'effect'
import { lazy } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import AccountActivityPage from '../src/client/account/AccountActivityPage.tsx'
import AccountHeader from '../src/client/account/AccountHeader.tsx'
import AccountHomePage from '../src/client/account/AccountHomePage.tsx'
import AccountProfilePage from '../src/client/account/AccountProfilePage.tsx'
import { ACCOUNT_PAGES, accountStubs, own } from './support/account.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The reader's own account: who they are at the head of its sections, what is
// on file about them, what has happened to it, and the sections themselves,
// which are the first page of it on a phone.

const show = (children: React.ReactNode, self: Record<string, unknown> = {}, route = '/account') =>
  renderScreen({ client: fakeClient(accountStubs(self)), route, children })
const state = () =>
  document.querySelector('[data-slot="resource-state"]')?.getAttribute('data-state')

beforeEach(() => page.viewport(1280, 900))

describe('who the reader is, at the head of their account', () => {
  it('is their name, their number and their unit, with the whole way down to it', async () => {
    await show(<AccountHeader />)
    const header = page.getByTestId('account-header')
    await expect.element(header.getByRole('paragraph')).toHaveTextContent('张三')
    await expect.element(header.getByText('20990001')).toBeVisible()
    await expect
      .element(header.getByText('示例学院'))
      .toHaveAttribute('title', '示例大学 / 示例学院')
  })

  it('leaves out a number they do not have, which is not theirs to fill in', async () => {
    await show(<AccountHeader />, { getSelf: () => Effect.succeed(own({ businessNo: null })) })
    const header = page.getByTestId('account-header')
    await expect.element(header.getByText('示例学院')).toBeVisible()
    expect(header.element().textContent).toBe('张三张三示例学院')
  })

  // The page beside it reads the same record and offers the one retry: a
  // reading that failed once is not said twice with a press each.
  it('keeps its place when their record would not come, and leaves the retry to the page', async () => {
    const answers = { down: true }
    await show(
      <>
        <AccountHeader />
        <AccountProfilePage />
      </>,
      {
        getSelf: () =>
          Effect.suspend(() =>
            answers.down ? Effect.fail(apiError('INTERNAL_FAILURE')) : Effect.succeed(own()),
          ),
      },
    )
    await expect.element(page.getByTestId('account-header')).toHaveAttribute('data-state', 'unread')
    expect(document.querySelector('[role="alert"]')).toBeNull()
    await expect.poll(state).toBe('failed')
    expect(page.getByRole('button', { name: '重试' }).elements()).toHaveLength(1)
    answers.down = false
    await page.getByRole('button', { name: '重试' }).click()
    // the page's press brings the head back with it: one reading, one answer
    await expect.element(page.getByTestId('account-header').getByText('20990001')).toBeVisible()
  })
})

describe('what is on file about the reader', () => {
  it('is what they are known by and where they stand, each unit with its kind', async () => {
    await show(<AccountProfilePage />)
    const facts = page.getByTestId('account-facts')
    await expect.element(facts.getByText('20990001')).toBeVisible()
    const steps = () =>
      [...document.querySelectorAll('[data-testid="unit-steps"] li')].map((one) => one.textContent)
    expect(steps()).toEqual(['示例大学学校', '示例学院学院所属单位'])
    await expect.element(page.getByTestId('account-mailbox')).toMatchTextContent('已验证')
  })

  it('says what an address is good for to somebody who has none, and lets them bind one', async () => {
    const change = vi.fn(() => Effect.succeed({ ok: true as const }))
    await show(<AccountProfilePage />, {
      getSelf: () => Effect.succeed(own({ email: null, emailVerified: false })),
      createSelfEmailChange: change,
    })
    await expect.element(page.getByText('绑定邮箱并完成验证后，可便于您找回密码')).toBeVisible()
    await page.getByRole('button', { name: '绑定邮箱' }).click()
    const dialog = page.getByRole('dialog', { name: '绑定邮箱' })
    await dialog.getByRole('textbox', { name: '邮箱' }).fill('zhang@school.edu')
    await dialog.getByRole('button', { name: '发送验证邮件' }).click()
    await vi.waitFor(() =>
      expect(change).toHaveBeenCalledWith({ payload: { newEmail: 'zhang@school.edu' } }),
    )
  })

  // A server that cannot serve right now is told apart from a reading that failed.
  it('says it could not be read the way the reading failed', async () => {
    await show(<AccountProfilePage />, {
      getSelf: () => Effect.fail(apiError('SERVICE_UNAVAILABLE')),
    })
    await expect.poll(state).toBe('unavailable')
  })

  it('keeps the language with the account, and asks before the page is opened anew', async () => {
    const save = vi.fn(() => Effect.succeed({ locale: 'en-US' as const }))
    await renderScreen({
      client: fakeClient(
        accountStubs(
          { getSelf: () => Effect.succeed(own({ preferredLocale: 'zh-CN' })) },
          { auth: { putLocale: save } },
        ),
      ),
      route: '/account',
      children: <AccountProfilePage />,
    })
    const languages = page.getByRole('radiogroup', { name: '语言' })
    await expect.element(languages.getByRole('radio', { name: '简体中文' })).toBeChecked()
    await languages.getByRole('radio', { name: 'English' }).click()
    await expect.element(page.getByRole('alertdialog')).toBeVisible()
    expect(save).not.toHaveBeenCalled()
  })

  it('has the looks chosen by what they look like', async () => {
    await show(<AccountProfilePage />)
    const looks = page.getByRole('radiogroup', { name: '外观' })
    await expect.element(looks).toBeVisible()
    const names = () =>
      [...looks.element().querySelectorAll('label')].map((look) => look.textContent)
    expect(names()).toEqual(['浅色', '深色', '跟随系统'])
    try {
      await looks.getByText('深色').click()
      await expect.element(looks.getByRole('radio', { name: '深色' })).toBeChecked()
    } finally {
      await looks.getByText('跟随系统').click()
    }
  })
})

describe('the account on a phone', () => {
  const Figure = lazy(() =>
    Promise.resolve({
      default: ({ context }: { context: { navigationId: string } }) =>
        context.navigationId === 'probe/kept' ? 4 : null,
    }),
  )
  const entry = (id: string, label: string, path: string, order: number, group?: string) => ({
    id,
    label,
    target: { kind: 'page', pageId: id, path },
    order,
    ...(group === undefined ? {} : { group }),
  })

  it('begins with its sections, whoever keeps them, and the way out', async () => {
    await page.viewport(390, 844)
    const leave = vi.fn(() => Effect.succeed({ ok: true as const }))
    await renderScreen({
      client: fakeClient(
        accountStubs(
          { getSelf: () => Effect.succeed(own({ emailVerified: false })) },
          {
            app: {
              getManifest: () =>
                Effect.succeed({
                  ...emptyManifest(),
                  pages: ACCOUNT_PAGES,
                  collections: {
                    'account-shell/navigation': [
                      entry('probe/kept', '保存的内容', '/account/kept', 40),
                      entry('auth/profile', '个人资料', '/account/profile', 0),
                      entry('probe/rounds', '参评批次', '/account/rounds', 10, 'probe/group'),
                    ],
                    'app-shell/navigation-groups': [
                      { id: 'probe/group', label: '测评', order: 10 },
                      { id: 'probe/empty', label: '别处', order: 20 },
                    ],
                  },
                  slots: {
                    'account-shell/navigation-figure': [{ id: 'probe/figure', order: 0 }],
                  },
                }),
            },
            auth: { endSession: leave },
          },
        ),
      ),
      registry: {
        slots: { 'account-shell/navigation-figure': { 'probe/figure': Figure as never } },
      },
      route: '/account',
      children: <AccountHomePage />,
    })
    const home = page.getByTestId('account-home')
    await expect.element(home.getByRole('heading', { name: '张三' })).toBeVisible()
    const sections = () =>
      [...document.querySelectorAll<HTMLElement>('[data-section]')].map((one) => [
        one.dataset['section'],
        one.getAttribute('href'),
        one.textContent,
      ])
    await expect.poll(sections).toEqual([
      ['auth/profile', '/account/profile', '个人资料'],
      ['probe/kept', '/account/kept', '保存的内容4'],
      ['probe/rounds', '/account/rounds', '参评批次'],
    ])
    // a heading with nothing under it is left out
    expect(
      home
        .getByRole('heading', { level: 2 })
        .elements()
        .map((one) => one.textContent),
    ).toEqual(['测评'])
    // the score leads to where it is raised, and nothing is said to be due
    await expect
      .element(home.getByRole('link', { name: /^80 分 账号安全评分/ }))
      .toHaveAttribute('href', '/account/security')
    await home.getByRole('button', { name: '退出登录' }).click()
    await page.getByTestId('confirm-accept').click()
    await vi.waitFor(() => expect(leave).toHaveBeenCalledTimes(1))
  })

  it('is the first of its sections where they stand beside it', async () => {
    await show(<AccountHomePage />)
    await expect.element(page.getByTestId('account-facts')).toBeVisible()
    expect(document.querySelector('[data-testid="account-home"]')).toBeNull()
  })
})

describe('what has happened to the account', () => {
  const DAY = 86_400_000
  const FIRST = Date.parse('2026-09-01T00:00:00.000Z')
  const attempt = (n: number) => ({
    id: `a${String(n)}`,
    occurredAt: '2026-09-23T08:00:00.000Z',
    outcome: n % 3 === 1 ? ('failure' as const) : ('success' as const),
    entrance: { name: '邮箱密码', type: 'local' },
    current: n === 0,
    clientIp: '203.0.113.7',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36',
  })
  const records = () => {
    const listSelfSignIns = vi.fn(({ query }: { query: Record<string, string> }) => {
      const kept = Array.from({ length: 30 }, (_, n) => attempt(n)).filter(
        ({ outcome }) => query['outcome'] === undefined || query['outcome'] === outcome,
      )
      const at = Number(query['page'])
      const size = Number(query['limit'])
      return Effect.succeed({
        items: kept.slice((at - 1) * size, at * size),
        total: kept.length,
        page: at,
        pageSize: size,
      })
    })
    const getSelfSignInDays = vi.fn(() =>
      Effect.succeed({
        starts: Array.from({ length: 30 }, (_, n) => FIRST + n * DAY),
        days: Array.from({ length: 30 }, (_, n) => ({
          succeeded: n < 20 ? 1 : 0,
          failed: n < 10 ? 1 : 0,
        })),
      }),
    )
    return { listSelfSignIns, getSelfSignInDays }
  }
  const asked = (call: { mock: { calls: { query: Record<string, string> }[][] } }) =>
    call.mock.calls.at(-1)![0]!.query
  const rows = () => [...document.querySelectorAll('tbody tr')]

  it('is every attempt, a page at a time, narrowed to how it ended', async () => {
    const stubs = records()
    await show(<AccountActivityPage />, stubs, '/account/activity')
    await expect.poll(() => rows().length).toBe(20)
    expect(rows()[0]!.textContent).toContain('本次登录')
    expect(rows()[1]!.textContent).toContain('失败')
    await expect.element(page.getByText('登录 20 次')).toBeVisible()
    await expect.element(page.getByText('失败 10 次')).toBeVisible()
    await page.getByRole('button', { name: '2', exact: true }).click()
    await expect.poll(() => rows().length).toBe(10)
    // another question begins at its first page
    await page.getByRole('radio', { name: '失败' }).click()
    await expect
      .poll(() => asked(stubs.listSelfSignIns))
      .toEqual({ outcome: 'failure', page: '1', limit: '20' })
  })

  it('is narrowed to the days somebody draws over, and let go of again', async () => {
    const stubs = records()
    await show(<AccountActivityPage />, stubs, '/account/activity')
    const bars = page.getByTestId('day-bars')
    await expect.element(bars).toBeVisible()
    const { width, height } = bars.element().getBoundingClientRect()
    await bars.click({ position: { x: (width / 30) * 4.5, y: height / 3 } })
    await expect
      .poll(() => asked(stubs.listSelfSignIns))
      .toEqual({
        from: new Date(FIRST + 4 * DAY).toISOString(),
        to: new Date(FIRST + 5 * DAY).toISOString(),
        page: '1',
        limit: '20',
      })
    await page.getByRole('button', { name: '全部日期' }).click()
    await expect.poll(() => asked(stubs.listSelfSignIns)).toEqual({ page: '1', limit: '20' })
  })

  it('has what was changed under a tab of its own, and says by whom', async () => {
    const change = (id: string, actor: 'self' | 'other') => ({
      id,
      occurredAt: '2026-09-20T08:00:00.000Z',
      name: `变更 ${id}`,
      actor,
    })
    await show(
      <AccountActivityPage />,
      {
        ...records(),
        listSelfAccountChanges: () =>
          Effect.succeed({
            items: [change('c1', 'self'), change('c2', 'other')],
            total: 2,
            page: 1,
            pageSize: 20,
          }),
      },
      '/account/activity',
    )
    await page.getByRole('tab', { name: '账号变更' }).click()
    await expect
      .poll(() =>
        rows().map((row) =>
          [...row.querySelectorAll('td')].slice(1).map((cell) => cell.textContent),
        ),
      )
      .toEqual([
        ['变更 c1', '本人'],
        ['变更 c2', '管理员'],
      ])
    expect(addressNow()).toContain('tab=changes')
  })
})
