import LoginPage from '../src/client/LoginPage.tsx'
import { Home } from '../src/client/sign-in/Home.tsx'
import { lazy } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { Effect } from 'effect'
import { TooManyAttempts } from '@qualy/auth-contract/session'
import { CredentialRenewalRequired } from '@qualy/auth-contract/sign-in-failure'
import { CaptchaRequired } from '@qualy/plugin-captcha/contract'
import { InvalidCredentials } from '@qualy/plugin-auth-local/api'
import { registerCaptchaProvider, type CaptchaClientState } from '@qualy/plugin-captcha/client'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

beforeEach(() => {
  document.cookie = 'qualy_login_method=; Path=/; Max-Age=0'
})

// The sign-in screen finds a driver's renderer by the driver's TYPE.
//
// It used to find it by a string the server derived from the driver plugin's
// package and source file and put in the method list, so every anonymous
// visitor was told which package implements the way in. `local` is what a
// way of signing in is called, the build files the renderer under the same
// word, and this is the only test that walks that resolution.

const password = {
  code: 'password',
  type: 'local',
  name: '账号密码',
  prominence: 'primary' as const,
  recommended: false,
  icon: { kind: 'builtin' as const, key: 'mail' as const },
  mode: 'component' as const,
}

/** the public login context: a workspace by name, its ways in, and its password rule */
const context = (methods: readonly unknown[]) => ({
  tenant: { name: '示范大学' },
  methods,
  passwordRule: { minLength: 15, maxLength: 128 },
})

/** nobody is signed in: the session read is refused, as it is for a visitor */
const anonymous = { getSession: () => Effect.fail(apiError('AUTH_REQUIRED', undefined)) }

const away = (code: string, name: string, over: Record<string, unknown> = {}) => ({
  code,
  type: 'cas',
  name,
  prominence: 'secondary' as const,
  recommended: false,
  icon: null,
  mode: 'redirect' as const,
  href: `/api/auth/cas/${code}/start`,
  ...over,
})

/** the password and another way beside it, so there is something to choose */
const two = [password, away('cas', '统一身份认证')]

const screen = (login: Record<string, ReturnType<typeof lazy>>) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: emptyManifest() },
      auth: { ...anonymous, listLoginMethods: context(two) },
    }),
    registry: { login },
    // the method is chosen in the address, so the screen opens on the
    // driver's own form rather than on the list
    route: '/login?method=password',
    children: <LoginPage />,
  })

describe('the sign-in screen', () => {
  it('replaces the initial skeleton in place as soon as the login context arrives', async () => {
    let answer!: (value: ReturnType<typeof context>) => void
    const waiting = new Promise<ReturnType<typeof context>>((resolve) => {
      answer = resolve
    })
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        auth: { ...anonymous, listLoginMethods: () => Effect.promise(() => waiting) },
      }),
      route: '/login',
      children: <LoginPage />,
    })
    await expect.element(page.getByTestId('sign-in-waiting')).toBeVisible()
    const column = page.getByTestId('sign-in-waiting').element().parentElement!
    answer(context([password]))
    await expect.element(page.getByTestId('sign-in-tenant')).toBeVisible()
    expect(page.getByTestId('sign-in-tenant').element().parentElement!.parentElement).toBe(column)
    expect(getComputedStyle(column).opacity).toBe('1')
    expect(document.querySelector('[data-testid="sign-in-waiting"]')).toBeNull()
  })

  it('renders the driver filed under the type the method names', async () => {
    await screen({ local: lazy(() => import('@qualy/plugin-auth-local/client/LoginMethod')) })
    // the local driver's own form, which is the only thing that proves the
    // renderer was resolved rather than the shell drawing an empty card
    await expect.element(page.getByLabelText('邮箱')).toBeVisible()
    await expect.element(page.getByLabelText('密码')).toBeVisible()
    // exact, because the page it stands on is called by more than that
    await expect.element(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
  })

  it('goes from the address to the password on Tab, and only then to a forgotten password', async () => {
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: [{ id: 'auth/reset-password', path: '/reset-password', layout: 'blank' }],
            }),
        },
        auth: { ...anonymous, listLoginMethods: context([password]) },
      }),
      registry: {
        login: { local: lazy(() => import('@qualy/plugin-auth-local/client/LoginMethod')) },
      },
      route: '/login?method=password',
      children: <LoginPage />,
    })
    const forgot = page.getByRole('link', { name: '忘记密码？' })
    await expect.element(forgot).toBeVisible()
    await page.getByLabelText('邮箱').click()
    await userEvent.tab()
    await expect.element(page.getByLabelText('密码')).toHaveFocus()
    await userEvent.tab()
    await expect.element(forgot).toHaveFocus()
  })

  it('sends nothing it can tell is wrong, and holds the button for the wait a refusal names', async () => {
    let tried = 0
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        auth: { ...anonymous, listLoginMethods: context([password]) },
        authLocal: {
          login: () =>
            Effect.suspend(() => {
              tried += 1
              return Effect.fail(new TooManyAttempts({ retryAfterSeconds: 125 }))
            }),
        },
      }),
      registry: {
        login: { local: lazy(() => import('@qualy/plugin-auth-local/client/LoginMethod')) },
      },
      route: '/login?method=password',
      children: <LoginPage />,
    })
    const submit = page.getByTestId('local-submit')
    await page.getByLabelText('邮箱').fill('not an address')
    await page.getByLabelText('密码').fill('short')
    await submit.click()
    await expect.element(page.getByLabelText('邮箱')).toHaveAttribute('aria-invalid', 'true')
    await expect.element(page.getByLabelText('密码')).toHaveAttribute('aria-invalid', 'true')
    expect(tried).toBe(0)

    await page.getByLabelText('邮箱').fill('ada@school.edu')
    await page.getByLabelText('密码').fill('a long enough password')
    await submit.click()
    await expect.element(submit).toBeDisabled()
    await expect.element(submit).toHaveAttribute('data-wait', '125')
    // a press while it waits is no request
    await submit.click({ force: true })
    expect(tried).toBe(1)
  })

  it('meets a challenge without being asked twice, and never sends a proof again', async () => {
    // a provider the suite drives: it reports working, and solves when told
    const reports: ((state: CaptchaClientState) => void)[] = []
    const unregister = registerCaptchaProvider({
      code: 'fake',
      start: ({ onStateChange }) => {
        reports.push(onStateChange)
        onStateChange({ kind: 'working' })
        return Promise.resolve({ dispose: () => undefined })
      },
    })
    const sent: { email: string; captcha?: { provider: string; response: string } }[] = []
    try {
      await renderScreen({
        client: fakeClient({
          app: { getManifest: emptyManifest() },
          auth: { ...anonymous, listLoginMethods: context([password]) },
          authLocal: {
            login: ({ payload }: { payload: (typeof sent)[number] }) =>
              Effect.suspend((): Effect.Effect<never, CaptchaRequired | InvalidCredentials> => {
                sent.push(payload)
                // the door asks for a challenge whenever no proof came with the attempt
                return payload.captcha === undefined
                  ? Effect.fail(
                      new CaptchaRequired({ provider: 'fake', challenge: { n: sent.length } }),
                    )
                  : Effect.fail(new InvalidCredentials())
              }),
          },
        }),
        registry: {
          login: { local: lazy(() => import('@qualy/plugin-auth-local/client/LoginMethod')) },
        },
        route: '/login?method=password',
        children: <LoginPage />,
      })
      const submit = page.getByTestId('local-submit')
      await page.getByLabelText('邮箱').fill('ada@school.edu')
      await page.getByLabelText('密码').fill('a long enough password')
      await submit.click()
      // asked for a challenge: checking, not refused - no pause, no shake
      await expect.element(submit).toHaveAttribute('data-captcha', 'working')
      await expect.element(submit).toBeDisabled()
      expect(submit.element().getAttribute('data-wait')).toBeNull()
      // the provider needs the person: the button waits on them, still shut
      reports.at(-1)!({ kind: 'interaction-required' })
      await expect.element(submit).toHaveAttribute('data-captcha', 'interaction')
      await expect.element(submit).toBeDisabled()
      // met: the same attempt goes again by itself, with the proof
      reports.at(-1)!({ kind: 'solved', response: 'proof-1' })
      await expect.poll(() => sent.length).toBe(2)
      expect(sent[1]).toMatchObject({
        email: 'ada@school.edu',
        captcha: { provider: 'fake', response: 'proof-1' },
      })
      // the password was wrong after all: the proof is gone with it, so the
      // next press is a plain attempt the door answers afresh
      await expect.element(submit).toHaveAttribute('data-captcha', 'idle')
      // a refusal holds the button for a second (the form's PAUSE_MS), which
      // is also a poll's default patience: wait past it
      await expect
        .poll(() => submit.element().hasAttribute('disabled'), { timeout: 3_000 })
        .toBe(false)
      await submit.click()
      await expect.poll(() => sent.length).toBe(3)
      expect(sent[2]?.captcha).toBeUndefined()
    } finally {
      unregister()
    }
  })

  it('sets a challenge aside when the address changes, and a late proof sends nothing', async () => {
    const reports: ((state: CaptchaClientState) => void)[] = []
    const unregister = registerCaptchaProvider({
      code: 'fake',
      start: ({ onStateChange }) => {
        reports.push(onStateChange)
        onStateChange({ kind: 'working' })
        return Promise.resolve({ dispose: () => undefined })
      },
    })
    let asked = 0
    try {
      await renderScreen({
        client: fakeClient({
          app: { getManifest: emptyManifest() },
          auth: { ...anonymous, listLoginMethods: context([password]) },
          authLocal: {
            login: () =>
              Effect.suspend(() => {
                asked += 1
                return Effect.fail(new CaptchaRequired({ provider: 'fake', challenge: {} }))
              }),
          },
        }),
        registry: {
          login: { local: lazy(() => import('@qualy/plugin-auth-local/client/LoginMethod')) },
        },
        route: '/login?method=password',
        children: <LoginPage />,
      })
      const submit = page.getByTestId('local-submit')
      await page.getByLabelText('邮箱').fill('ada@school.edu')
      await page.getByLabelText('密码').fill('a long enough password')
      await submit.click()
      await expect.element(submit).toHaveAttribute('data-captcha', 'working')
      const late = reports.at(-1)!
      await page.getByLabelText('邮箱').fill('grace@school.edu')
      await expect.element(submit).toHaveAttribute('data-captcha', 'idle')
      late({ kind: 'solved', response: 'for the old address' })
      await new Promise((settle) => setTimeout(settle, 300))
      expect(asked).toBe(1)
    } finally {
      unregister()
    }
  })

  it('offers a demo deployment’s accounts, and opens the password form filled in', async () => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        auth: {
          ...anonymous,
          listLoginMethods: {
            ...context([password]),
            demoAccounts: [
              {
                label: '学生',
                email: 'student@demo.example.edu',
                publicPassword: 'quiet-harbor-lantern-7',
              },
              {
                label: '辅导员',
                email: 'counsellor@demo.example.edu',
                publicPassword: 'amber-field-river-3',
              },
            ],
          },
        },
      }),
      registry: {
        login: { local: lazy(() => import('@qualy/plugin-auth-local/client/LoginMethod')) },
      },
      route: '/login',
      children: <LoginPage />,
    })
    await expect.element(page.getByTestId('sign-in-demo')).toBeVisible()
    expect(page.getByTestId('sign-in-demo-account').elements()).toHaveLength(2)
    await page.getByRole('button', { name: '辅导员' }).click()
    await expect.element(page.getByLabelText('邮箱')).toHaveValue('counsellor@demo.example.edu')
    await expect.element(page.getByLabelText('密码')).toHaveValue('amber-field-river-3')
  })

  it('offers no demo accounts where the deployment names none', async () => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        auth: { ...anonymous, listLoginMethods: context(two) },
      }),
      route: '/login',
      children: <LoginPage />,
    })
    await expect.element(page.getByTestId('sign-in-primary').first()).toBeVisible()
    expect(page.getByTestId('sign-in-demo').elements()).toHaveLength(0)
  })

  it('fills in the address this browser was asked to keep', async () => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        auth: { ...anonymous, listLoginMethods: context([password]) },
      }),
      registry: {
        login: { local: lazy(() => import('@qualy/plugin-auth-local/client/LoginMethod')) },
      },
      route: '/login?method=password',
      storage: { 'qualy:sign-in-email': 'kept@school.edu' },
      children: <LoginPage />,
    })
    await expect.element(page.getByLabelText('邮箱')).toHaveValue('kept@school.edu')
    await expect.element(page.getByTestId('remember-email')).toBeChecked()
    // the address is there already, so the password is where typing goes
    await expect.element(page.getByLabelText('密码')).toHaveFocus()
  })

  it('catches a renderer that throws instead of taking the screen down', async () => {
    // the sign-in screen used to render the driver itself, outside the
    // surface boundary: a driver that threw on its first render took the
    // whole door with it and nothing said which way in had failed
    const Broken = () => {
      throw new Error('this driver exploded')
    }
    await screen({ local: lazy(() => Promise.resolve({ default: Broken })) })
    await expect
      .element(page.getByTestId('login-renderer'))
      .toHaveAttribute('data-renderer', 'missing')
    // and the way out is still there, which is the whole point of catching it
    await expect.element(page.getByRole('button', { name: '返回', exact: true })).toBeVisible()
  })

  it('fails closed when this build carries no renderer for that type', async () => {
    // a deployment whose api offers a driver the browser bundle does not
    // have: the screen says so and offers the way back, rather than showing
    // a card with nothing in it
    await screen({})
    await expect
      .element(page.getByTestId('login-renderer'))
      .toHaveAttribute('data-renderer', 'missing')
    await expect.element(page.getByLabelText('用户名')).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: '返回', exact: true })).toBeVisible()
  })

  it('says why a sign-in that went elsewhere came back, and reads only codes', async () => {
    const back = (route: string) =>
      renderScreen({
        client: fakeClient({
          app: { getManifest: emptyManifest() },
          auth: { ...anonymous, listLoginMethods: context(two) },
        }),
        route,
        children: <LoginPage />,
      })
    await back('/login?error=AUTH_PERSON_NOT_FOUND')
    await expect
      .element(page.getByTestId('sign-in-failure'))
      .toHaveAttribute('data-code', 'AUTH_PERSON_NOT_FOUND')
    // the way on is still offered beside it
    await expect.element(page.getByRole('button', { name: '账号密码' })).toBeVisible()
  })

  it('shows the offered driver failure without importing its implementation', async () => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        auth: {
          ...anonymous,
          listLoginMethods: {
            ...context([away('campus', '校园登录')]),
            failureMessages: { CAMPUS_PROOF_REJECTED: '校园身份校验未通过' },
          },
        },
      }),
      route: '/login?error=CAMPUS_PROOF_REJECTED',
      children: <LoginPage />,
    })
    await expect
      .element(page.getByTestId('sign-in-failure'))
      .toHaveTextContent('校园身份校验未通过')
  })

  it('shows nothing for an error that is not a code', async () => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        auth: { ...anonymous, listLoginMethods: context(two) },
      }),
      route: `/login?error=${encodeURIComponent('<b>hello</b>')}`,
      children: <LoginPage />,
    })
    await expect.element(page.getByRole('button', { name: '账号密码' })).toBeVisible()
    expect(document.querySelector('[data-testid="sign-in-failure"]')).toBeNull()
  })
})

describe('the ways in, as the page lays them out', () => {
  const open = (
    methods: readonly unknown[],
    route = '/login',
    login?: Record<string, ReturnType<typeof lazy>>,
  ) =>
    renderScreen({
      ...(login === undefined ? {} : { registry: { login } }),
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        auth: { ...anonymous, listLoginMethods: context(methods) },
      }),
      route,
      children: <LoginPage />,
    })

  it('names the workspace once, lists the main ways as equals and the rest as tiles', async () => {
    await open([
      password,
      away('cas', '统一身份认证', { prominence: 'primary' }),
      away('github', 'GitHub', { icon: { kind: 'builtin', key: 'github' } }),
    ])
    await expect.element(page.getByTestId('sign-in-tenant')).toHaveTextContent('示范大学')
    await expect.element(page.getByTestId('sign-in-primary').first()).toBeVisible()
    expect(page.getByTestId('sign-in-primary').elements()).toHaveLength(2)
    // nobody recommended one, so none of them is set apart
    expect(
      page
        .getByTestId('sign-in-primary')
        .elements()
        .map((key) => key.getAttribute('data-recommended')),
    ).toEqual(['false', 'false'])
    expect(page.getByTestId('sign-in-tile').elements()).toHaveLength(1)
    await expect.element(page.getByRole('button', { name: '使用 GitHub 登录' })).toBeVisible()
    expect(page.getByTestId('sign-in-more').elements()).toHaveLength(0)
  })

  it('marks the way this browser last signed in by', async () => {
    document.cookie = 'qualy_login_method=github; Path=/; SameSite=Lax'
    try {
      await renderScreen({
        client: fakeClient({
          app: { getManifest: emptyManifest() },
          auth: {
            ...anonymous,
            listLoginMethods: context([
              password,
              away('cas', '统一身份认证', { prominence: 'primary' }),
              away('github', 'GitHub'),
            ]),
          },
        }),
        route: '/login',
        children: <LoginPage />,
      })
      await expect.element(page.getByTestId('sign-in-tile')).toHaveAttribute('data-last', 'true')
      expect(
        page
          .getByTestId('sign-in-primary')
          .elements()
          .map((key) => key.getAttribute('data-last')),
      ).toEqual(['false', 'false'])
      // the mark on it is said in words to whoever rests on it
      await page.getByTestId('sign-in-tile').hover()
      await expect.element(page.getByText('使用 GitHub 登录，上次使用')).toBeVisible()
    } finally {
      document.cookie = 'qualy_login_method=; Path=/; Max-Age=0'
    }
  })

  /** the first view while the browser is on its way to one of the ways in */
  const leaving = async (going: string) => {
    const onChoose = vi.fn()
    const onStay = vi.fn()
    await renderScreen({
      client: fakeClient({ app: { getManifest: emptyManifest() } }),
      children: (
        <Home
          last={null}
          header={null}
          methods={
            [
              away('cas', '统一身份认证', { prominence: 'primary' }),
              password,
              away('github', 'GitHub'),
              away('wecom', '企业微信'),
            ] as never
          }
          failed={undefined}
          demoAccounts={[]}
          onDismiss={() => {}}
          onChoose={onChoose}
          onMore={() => {}}
          onDemo={() => {}}
          going={going}
          onStay={onStay}
        />
      ),
    })
    return { onChoose, onStay }
  }

  it('says in the key that was pressed where it leads, and can be told to stay', async () => {
    const { onChoose, onStay } = await leaving('cas')
    const key = page.getByRole('button', { name: '正在前往统一身份认证…' })
    await expect.element(key).toBeVisible()
    ;(key.element() as HTMLElement).click()
    expect(onChoose).not.toHaveBeenCalled()
    // the rest answer nobody meanwhile
    await expect.element(page.getByRole('button', { name: '账号密码' })).toBeDisabled()
    for (const tile of page.getByTestId('sign-in-tile').elements())
      expect(tile).toHaveProperty('disabled', true)
    await page.getByRole('button', { name: '取消' }).click()
    expect(onStay).toHaveBeenCalledOnce()
  })

  it('says it under the tiles for one of those', async () => {
    const { onStay } = await leaving('github')
    await expect.element(page.getByText('正在前往 GitHub…')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '统一身份认证' })).toBeDisabled()
    await page.getByRole('button', { name: '取消' }).click()
    expect(onStay).toHaveBeenCalledOnce()
  })

  it('draws the recommended way by the version for its filled ground', async () => {
    await open([
      away('cas', '统一身份认证', {
        prominence: 'primary',
        recommended: true,
        icon: { kind: 'image', version: 'light-one', onDark: 'dark-one' },
      }),
      away('sso', '门户', {
        prominence: 'primary',
        icon: { kind: 'image', version: 'light-two', onDark: 'dark-two' },
      }),
    ])
    await expect.element(page.getByTestId('sign-in-primary').first()).toBeVisible()
    const [recommended, plain] = page.getByTestId('sign-in-primary').elements()
    // a light page: the filled button is dark, the plain one is not
    const drawn = (key: Element) =>
      [...key.querySelectorAll('[data-icon]')].find((one) => one.getClientRects().length > 0)!
    expect(drawn(recommended!).getAttribute('data-surface')).toBe('dark')
    expect(drawn(recommended!).getAttribute('data-version')).toBe('dark-one')
    expect(drawn(plain!).getAttribute('data-surface')).toBe('light')
    expect(drawn(plain!).getAttribute('data-version')).toBe('light-two')
  })

  it('sets apart only the way the tenant recommends', async () => {
    await open([
      password,
      away('cas', '统一身份认证', { prominence: 'primary', recommended: true }),
    ])
    await expect.element(page.getByTestId('sign-in-primary').first()).toBeVisible()
    expect(
      page
        .getByTestId('sign-in-primary')
        .elements()
        .map((key) => key.getAttribute('data-recommended')),
    ).toEqual(['false', 'true'])
  })

  it('opens every other way from the last tile, and searches them when there are many', async () => {
    const many = Array.from({ length: 10 }, (_, index) => away(`way${index}`, `方式${index}`))
    await open([password, ...many])
    // six tiles in a row: five ways and the way to all of them
    await expect.element(page.getByTestId('sign-in-more')).toBeVisible()
    expect(page.getByTestId('sign-in-tile').elements()).toHaveLength(5)
    await page.getByTestId('sign-in-more').click()
    await expect.element(page.getByTestId('sign-in-all')).toBeVisible()
    expect(page.getByTestId('sign-in-listed').elements()).toHaveLength(10)
    await page.getByRole('searchbox').fill('方式3')
    await expect.poll(() => page.getByTestId('sign-in-listed').elements().length).toBe(1)
    // and back to where it started
    await page.getByRole('button', { name: '返回' }).click()
    await expect.element(page.getByTestId('sign-in-more')).toBeVisible()
  })

  it('says an expired sign-in in grey, not as an error, and lets it be put down', async () => {
    await open(two, '/login?error=AUTH_FLOW_REJECTED')
    const notice = page.getByTestId('sign-in-failure')
    await expect.element(notice).toHaveAttribute('data-tone', 'info')
    await notice.getByRole('button', { name: '关闭' }).click()
    await expect.poll(() => document.querySelector('[data-testid="sign-in-failure"]')).toBeNull()
    await expect.element(page.getByRole('button', { name: '账号密码' })).toBeVisible()
  })

  it('is the form itself where that is the only way in', async () => {
    await open([password], '/login?error=AUTH_FLOW_REJECTED', {
      local: lazy(() => import('@qualy/plugin-auth-local/client/LoginMethod')),
    })
    await expect.element(page.getByLabelText('邮箱')).toBeVisible()
    await expect.element(page.getByTestId('sign-in-tenant')).toHaveTextContent('示范大学')
    expect(page.getByTestId('sign-in-primary').elements()).toHaveLength(0)
    expect(page.getByRole('button', { name: '返回', exact: true }).elements()).toHaveLength(0)
    // what became of the last attempt is said there too
    const notice = page.getByTestId('sign-in-failure')
    await notice.getByRole('button', { name: '关闭' }).click()
    await expect.poll(() => document.querySelector('[data-testid="sign-in-failure"]')).toBeNull()
    await expect.element(page.getByLabelText('邮箱')).toBeVisible()
  })

  it('goes nowhere by itself where the only way in leads elsewhere', async () => {
    await open([away('cas', '统一身份认证', { prominence: 'primary' })])
    await expect.element(page.getByTestId('sign-in-primary')).toBeVisible()
  })

  it('offers nothing to choose when there is nothing to choose', async () => {
    await open([])
    await expect.element(page.getByTestId('sign-in-empty')).toBeVisible()
  })
})

describe('the sign-in screen, for somebody already signed in', () => {
  const signedInAs = () =>
    Effect.succeed({
      user: { id: 'u1', displayName: '张三', email: 'zhang@school.edu', tenantId: 't1' },
    })

  it('sends them home instead of offering a second sign-in', async () => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        auth: { getSession: signedInAs, listLoginMethods: context([password]) },
      }),
      route: '/login',
      children: <LoginPage />,
    })
    await expect.poll(addressNow).toBe('/')
    // the ways in were never offered
    expect(page.getByRole('button', { name: '账号密码' }).elements()).toHaveLength(0)
  })

  it('sends them on to where they were sent from, when that is an address here', async () => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        auth: { getSession: signedInAs, listLoginMethods: context([password]) },
      }),
      routes: [
        { path: '/login', element: <LoginPage /> },
        { path: '/reports', element: <main data-testid="reports" /> },
      ],
      route: `/login?next=${encodeURIComponent('/reports?term=2026#top')}`,
    })
    await expect.element(page.getByTestId('reports')).toBeInTheDocument()
    expect(addressNow()).toBe('/reports?term=2026')
  })

  it('sends them home instead when the way back leads elsewhere', async () => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        auth: { getSession: signedInAs, listLoginMethods: context([password]) },
      }),
      route: `/login?next=${encodeURIComponent('https://elsewhere.example/')}`,
      children: <LoginPage />,
    })
    await expect.poll(addressNow).toBe('/')
  })

  it('offers the ways in when the session it had has lapsed', async () => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        auth: {
          getSession: () => Effect.fail(apiError('SESSION_EXPIRED', undefined)),
          listLoginMethods: context(two),
        },
      }),
      route: '/login',
      children: <LoginPage />,
    })
    await expect.element(page.getByRole('button', { name: '账号密码' })).toBeVisible()
    expect(addressNow()).toBe('/login')
  })
})

describe('the way back after signing in', () => {
  it('stays in the address while a way in is chosen', async () => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        auth: { ...anonymous, listLoginMethods: context(two) },
      }),
      registry: {
        login: { local: lazy(() => import('@qualy/plugin-auth-local/client/LoginMethod')) },
      },
      route: `/login?next=${encodeURIComponent('/reports')}`,
      children: <LoginPage />,
    })
    await page.getByRole('button', { name: '账号密码' }).click()
    await expect.element(page.getByLabelText('邮箱')).toBeVisible()
    expect(new URLSearchParams(addressNow().split('?')[1]).get('next')).toBe('/reports')
  })

  // Opened by a page waiting in another tab for its reader: choosing a way in
  // used to drop what the visit was for, so signing in ended as an ordinary
  // one - sent home - and the waiting page was never told
  /**
   * The page waiting in another tab, as far as the sign-in tab can hear it:
   * it says it waits when asked, and answers a sign-in with `answer`, or
   * says nothing more when that is undefined.
   */
  const waitingPageAnswering = (answer: 'resumed' | 'switched' | undefined) => {
    const heard = { at: 0 }
    const waiting = new BroadcastChannel('qualy:session')
    waiting.onmessage = (event: MessageEvent<{ type?: string }>) => {
      if (event.data.type === 'waiting?') waiting.postMessage({ type: 'waiting' })
      if (event.data.type !== 'signed-in') return
      heard.at = Date.now()
      if (answer !== undefined) waiting.postMessage({ type: answer })
    }
    return { heard, close: () => waiting.close() }
  }

  /** a sign-in opened by a waiting page, signed in through the password form */
  const signInForWaitingPage = async () => {
    let signedIn = false
    let manifestAsked = 0
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.sync(() => {
              manifestAsked += 1
              return emptyManifest()
            }),
        },
        auth: {
          getSession: () =>
            Effect.suspend(() =>
              signedIn
                ? Effect.succeed({
                    user: {
                      id: 'u1',
                      displayName: '张三',
                      email: 'zhang@school.edu',
                      tenantId: 't1',
                    },
                  })
                : Effect.fail(apiError('AUTH_REQUIRED', undefined)),
            ),
          listLoginMethods: context(two),
        },
        authLocal: {
          login: () =>
            Effect.sync(() => {
              signedIn = true
              return {}
            }),
        },
      }),
      registry: {
        login: { local: lazy(() => import('@qualy/plugin-auth-local/client/LoginMethod')) },
      },
      route: '/login?resume=1',
      children: <LoginPage />,
    })
    await page.getByRole('button', { name: '账号密码' }).click()
    await expect.element(page.getByLabelText('邮箱')).toBeVisible()
    expect(new URLSearchParams(addressNow().split('?')[1]).get('resume')).toBe('1')
    // chosen, the form is ready to be typed into
    await expect.element(page.getByLabelText('邮箱')).toHaveFocus()
    await page.getByLabelText('邮箱').fill('zhang@school.edu')
    await page.getByLabelText('密码').fill('a long enough password')
    const askedBeforeSigningIn = manifestAsked
    await page.getByTestId('local-submit').click()
    return { manifestAsked: () => manifestAsked, askedBeforeSigningIn }
  }

  it('keeps a sign-in for a waiting page one through the way chosen, and closes once it carried on', async () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => {})
    const waiting = waitingPageAnswering('resumed')
    try {
      await signInForWaitingPage()
      await expect.element(page.getByTestId('sign-in-resumed')).toBeVisible()
      await expect.poll(() => close.mock.calls.length).toBe(1)
      // still here, not sent on as an ordinary sign-in would be
      expect(addressNow().split('?')[0]).toBe('/login')
    } finally {
      waiting.close()
      close.mockRestore()
    }
  })

  it('goes on as whoever signed in at once, when the waiting page says it was somebody else', async () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => {})
    // from the moment the sign-in is heard: an ending with no answer waits
    // three seconds for one, and this one has its answer at once
    const waiting = waitingPageAnswering('switched')
    try {
      await signInForWaitingPage()
      await expect.poll(addressNow, { timeout: 6_000 }).toBe('/')
      expect(waiting.heard.at).toBeGreaterThan(0)
      expect(Date.now() - waiting.heard.at).toBeLessThan(2_500)
      expect(close).not.toHaveBeenCalled()
      expect(page.getByTestId('sign-in-resumed').elements()).toHaveLength(0)
    } finally {
      waiting.close()
      close.mockRestore()
    }
  })

  // The address can be opened with nobody waiting: bookmarked, shared, or
  // left behind by a page that has since closed. Asked only on signing in,
  // the silence took three seconds to hear, with the waiting skeleton over
  // the form that had just signed in. This tab's manifest is still a
  // visitor's: sent home under it, home was this sign-in page, which found
  // somebody signed in and sent them home again, without end.
  it('ends as an ordinary sign-in at once when no page is waiting, under the identity signed in', async () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => {})
    try {
      const { manifestAsked, askedBeforeSigningIn } = await signInForWaitingPage()
      const signed = Date.now()
      await expect.poll(addressNow, { timeout: 6_000 }).toBe('/')
      expect(Date.now() - signed).toBeLessThan(1_500)
      // the form stayed until the next page took its place
      expect(page.getByTestId('sign-in-waiting').elements()).toHaveLength(0)
      expect(page.getByTestId('sign-in-resumed').elements()).toHaveLength(0)
      // the manifest was asked again, as whoever is signed in now
      expect(manifestAsked()).toBeGreaterThan(askedBeforeSigningIn)
      expect(close).not.toHaveBeenCalled()
    } finally {
      close.mockRestore()
    }
  })

  // A page that waited, and then went before it could answer: closed, or
  // left by its reader. Its answer is waited for, with the form as it was.
  it('ends as an ordinary sign-in when the waiting page never answers, holding the form meanwhile', async () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => {})
    const waiting = waitingPageAnswering(undefined)
    try {
      await signInForWaitingPage()
      await expect.poll(() => waiting.heard.at).toBeGreaterThan(0)
      // nothing claims the page carried on while nobody has said so
      expect(page.getByTestId('sign-in-waiting').elements()).toHaveLength(0)
      expect(page.getByTestId('sign-in-resumed').elements()).toHaveLength(0)
      expect(page.getByTestId('local-submit').elements()).toHaveLength(1)
      await expect.poll(addressNow, { timeout: 6_000 }).toBe('/')
      expect(close).not.toHaveBeenCalled()
    } finally {
      waiting.close()
      close.mockRestore()
    }
  })
})

describe('the password form on its way and on its way out', () => {
  it('holds exactly the place the form takes while its code arrives', async () => {
    let arrive!: () => void
    const arrived = new Promise<void>((resolve) => {
      arrive = resolve
    })
    await screen({
      local: lazy(() => arrived.then(() => import('@qualy/plugin-auth-local/client/LoginMethod'))),
    })
    const waiting = page.getByTestId('login-renderer-waiting')
    await expect.element(waiting).toBeVisible()
    const column = waiting.element().parentElement!
    const before = column.getBoundingClientRect().height
    arrive()
    await expect.element(page.getByTestId('local-submit')).toBeVisible()
    expect(column.getBoundingClientRect().height).toBeCloseTo(before, 0)
  })

  // The session read the sign-in asks again on its way answers as signed in.
  // Taken as a visitor who was already signed in, it put the waiting skeleton
  // in place of the form and set off a second change of identity.
  it('keeps the form until home takes its place, and goes there once', async () => {
    let signedIn = false
    let sessionsAfter = 0
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.sync(() =>
              signedIn
                ? { ...emptyManifest(), viewer: 'authenticated' as const, identity: 'u1' }
                : emptyManifest(),
            ),
        },
        auth: {
          getSession: () =>
            Effect.suspend(() => {
              if (!signedIn) return Effect.fail(apiError('AUTH_REQUIRED', undefined))
              sessionsAfter += 1
              return Effect.succeed({
                user: { id: 'u1', displayName: '张三', email: 'zhang@school.edu', tenantId: 't1' },
              })
            }),
          listLoginMethods: context([password]),
        },
        authLocal: {
          login: () =>
            Effect.sync(() => {
              signedIn = true
              return {}
            }),
        },
      }),
      registry: {
        login: { local: lazy(() => import('@qualy/plugin-auth-local/client/LoginMethod')) },
      },
      route: '/login?method=password',
      children: <LoginPage />,
    })
    await page.getByLabelText('邮箱').fill('zhang@school.edu')
    await page.getByLabelText('密码').fill('a long enough password')
    let skeleton = false
    let enabledAgain = false
    const watch = new MutationObserver(() => {
      if (document.querySelector('[data-testid="sign-in-waiting"]') !== null) skeleton = true
      const submit = document.querySelector<HTMLButtonElement>('[data-testid="local-submit"]')
      if (submit !== null && !submit.disabled && signedIn) enabledAgain = true
    })
    watch.observe(document.body, { subtree: true, childList: true, attributes: true })
    try {
      await page.getByTestId('local-submit').click()
      await expect.poll(addressNow).toBe('/')
      await new Promise((settle) => setTimeout(settle, 300))
    } finally {
      watch.disconnect()
    }
    // A new document does not refetch the old login form’s session query.
    expect({ skeleton, enabledAgain, sessionsAfter }).toEqual({
      skeleton: false,
      enabledAgain: false,
      sessionsAfter: 0,
    })
  })
})

describe('a password set for one sign-in', () => {
  const begin = async (auth: Record<string, unknown>) => {
    let signedIn = false
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.sync(() =>
              signedIn
                ? { ...emptyManifest(), viewer: 'authenticated' as const, identity: 'u1' }
                : emptyManifest(),
            ),
        },
        auth: {
          getSession: () =>
            Effect.suspend(() =>
              signedIn
                ? Effect.succeed({
                    user: { id: 'u1', displayName: '张三', email: null, tenantId: 't1' },
                  })
                : Effect.fail(apiError('AUTH_REQUIRED', undefined)),
            ),
          listLoginMethods: context([password]),
          createCredentialRenewalAssessment: () =>
            Effect.succeed({ checks: { length: true, impersonal: true, unguessable: true } }),
          ...auth,
        },
        authLocal: {
          login: () => Effect.fail(new CredentialRenewalRequired({ ticket: 'sealed' })),
        },
      }),
      registry: {
        login: { local: lazy(() => import('@qualy/plugin-auth-local/client/LoginMethod')) },
      },
      route: '/login?method=password',
      children: <LoginPage />,
    })
    await page.getByLabelText('邮箱').fill('zhang@school.edu')
    await page.getByLabelText('密码').fill('handed over by the office')
    await page.getByTestId('local-submit').click()
    await expect.element(page.getByRole('heading', { name: '设置新密码' })).toBeVisible()
    return { signIn: () => void (signedIn = true) }
  }
  const own = 'quiet river stones at dusk'

  it('is followed by one of their own, and then they are in', async () => {
    const renew = vi.fn()
    const session = await begin({
      createCredentialRenewal: (input: unknown) =>
        Effect.sync(() => {
          renew(input)
          session.signIn()
          return { ok: true as const }
        }),
    })
    // the ticket is nobody's to read off the address
    expect(addressNow()).toBe('/login?method=password')
    const submit = page.getByRole('button', { name: '设置并登录' })
    await page.getByLabelText('新密码', { exact: true }).fill(own)
    await page.getByLabelText('再次输入新密码').fill('something else entirely')
    await submit.click()
    await expect.element(page.getByTestId('password-mismatch')).toBeVisible()
    expect(renew).not.toHaveBeenCalled()
    await page.getByLabelText('再次输入新密码').fill(own)
    await submit.click()
    await expect.poll(addressNow).toBe('/')
    expect(renew.mock.calls).toEqual([[{ payload: { ticket: 'sealed', secret: own } }]])
  })

  it('says why one will not do, and lets them go back and sign in again', async () => {
    const answers = ['AUTH_CREDENTIAL_UNCHANGED', 'AUTH_FLOW_REJECTED']
    await begin({
      createCredentialRenewal: () =>
        Effect.suspend(() => Effect.fail(apiError(answers.shift()!, undefined))),
    })
    await page.getByLabelText('新密码', { exact: true }).fill(own)
    await page.getByLabelText('再次输入新密码').fill(own)
    const submit = page.getByRole('button', { name: '设置并登录' })
    await submit.click()
    await expect.element(page.getByRole('alert')).toHaveTextContent('新密码不能与当前密码相同')
    await submit.click()
    await expect.element(page.getByRole('alert')).toHaveTextContent('操作已超时，请返回后重新登录')
    await page.getByRole('button', { name: '返回', exact: true }).click()
    await expect.element(page.getByTestId('local-submit')).toBeVisible()
  })
})

describe('a computer others use', () => {
  const COOKIE = 'qualy_sign_in_device'
  const said = () => document.cookie.split('; ').find((part) => part.startsWith(`${COOKIE}=`))
  const forget = () => {
    document.cookie = `${COOKIE}=; Path=/; Max-Age=0`
  }

  it('is asked under the ways in, and the answer goes with whichever way is taken', async () => {
    forget()
    try {
      await renderScreen({
        client: fakeClient({
          app: { getManifest: emptyManifest() },
          auth: {
            ...anonymous,
            listLoginMethods: context([password, away('cas', '统一身份认证')]),
          },
        }),
        route: '/login',
        children: <LoginPage />,
      })
      const box = page.getByTestId('sign-in-shared-device')
      await expect.element(box).not.toBeChecked()
      await box.click()
      await expect.element(box).toBeChecked()
      // a cookie of the page's own, so a redirect's first step carries it too
      expect(said()).toBe(`${COOKIE}=shared`)
      await box.click()
      await expect.element(box).not.toBeChecked()
      expect(said()).toBe(`${COOKIE}=personal`)
    } finally {
      forget()
    }
  })

  it('is remembered at this browser for the next person', async () => {
    document.cookie = `${COOKIE}=shared; Path=/`
    try {
      await renderScreen({
        client: fakeClient({
          app: { getManifest: emptyManifest() },
          auth: { ...anonymous, listLoginMethods: context([password]) },
        }),
        route: '/login',
        children: <LoginPage />,
      })
      await expect.element(page.getByTestId('sign-in-shared-device')).toBeChecked()
    } finally {
      forget()
    }
  })

  it('keeps nobody’s address after a sign-in, whatever the address box said', async () => {
    document.cookie = `${COOKIE}=shared; Path=/`
    try {
      await renderScreen({
        client: fakeClient({
          app: { getManifest: emptyManifest() },
          auth: { ...anonymous, listLoginMethods: context([password]) },
          authLocal: { login: () => Effect.succeed({}) },
        }),
        registry: {
          login: { local: lazy(() => import('@qualy/plugin-auth-local/client/LoginMethod')) },
        },
        route: '/login?method=password',
        storage: { 'qualy:sign-in-email': 'earlier@school.edu' },
        children: <LoginPage />,
      })
      await expect.element(page.getByTestId('remember-email')).toBeChecked()
      await page.getByLabelText('邮箱').fill('ada@school.edu')
      await page.getByLabelText('密码').fill('a long enough password')
      await page.getByTestId('local-submit').click()
      await expect.poll(() => window.localStorage.getItem('qualy:sign-in-email')).toBeNull()
    } finally {
      forget()
    }
  })
})

describe('the appearance corner', () => {
  it('shows how the page looks while following the system, and the rule in its menu', async () => {
    const root = document.documentElement
    const before = root.dataset['mode']
    localStorage.setItem('qualy.theme', 'system')
    // what the boot script resolved for a system that prefers dark
    root.dataset['mode'] = 'dark'
    try {
      await renderScreen({
        client: fakeClient({
          app: { getManifest: emptyManifest() },
          auth: { ...anonymous, listLoginMethods: context([password]) },
        }),
        route: '/login',
        children: <LoginPage />,
      })
      const corner = page.getByTestId('sign-in-theme')
      await expect.element(corner).toBeVisible()
      // both marks are drawn and the scheme on the root shows one, so a page
      // a server drew shows the right one before any script has run
      const shown = () =>
        [...corner.element().querySelectorAll('svg')]
          .filter((icon) => getComputedStyle(icon).display !== 'none')
          .map((icon) => (icon.classList.contains('lucide-moon') ? 'moon' : 'sun'))
      // a moon for a dark page, never a third mark for "system"
      expect(shown()).toEqual(['moon'])
      // pressing it asks rather than switches
      await corner.click()
      const system = page.getByRole('menuitem').nth(2)
      await expect.element(system).toBeVisible()
      expect(system.element().querySelector('svg.lucide-monitor')).not.toBeNull()
      expect(root.dataset['mode']).toBe('dark')
      await page.getByRole('menuitem').nth(0).click()
      await expect.poll(shown).toEqual(['sun'])
    } finally {
      localStorage.removeItem('qualy.theme')
      if (before === undefined) delete root.dataset['mode']
      else root.dataset['mode'] = before
    }
  })
})
