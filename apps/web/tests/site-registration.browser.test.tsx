import type { ReactElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { layoutComponents, pageComponents } from 'virtual:qualy/plugins'
import { SIGN_IN_PAGE } from '@qualy/auth-contract/sign-in-failure'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/harness.tsx'
import { Effect } from 'effect'

const BlankShell = (await layoutComponents['blank-shell/v1']!()).default
const AppShell = (await layoutComponents['app-shell/v1']!()).default
const WorkspaceShell = (await layoutComponents['workspace-shell/v1']!()).default
const LoginPage = (await pageComponents[SIGN_IN_PAGE]!()).default

const registration = {
  icp: { record: '京ICP备00000000号-0', href: 'https://beian.miit.gov.cn/' },
  publicSecurity: {
    record: '京公网安备00000000000000号',
    href: 'https://beian.mps.gov.cn/#/query/webSearch?code=00000000000000',
  },
}

afterEach(() => page.viewport(1280, 800))

const login = (
  locale: 'zh-CN' | 'en-US',
  context: Record<string, unknown>,
  methods: readonly unknown[] = [],
) =>
  renderScreen({
    locale,
    client: fakeClient({
      app: { getManifest: { ...emptyManifest(), context } },
      auth: {
        getSession: () => Effect.fail(apiError('AUTH_REQUIRED')),
        listLoginMethods: {
          tenant: { name: 'Demo school' },
          methods,
          passwordRule: { minLength: 15, maxLength: 128 },
        },
      },
    }),
    route: '/login',
    routes: [{ path: '/login', element: <BlankShell />, children: [{ element: <LoginPage /> }] }],
  })

describe('deployment registration in the page shells', () => {
  it('adds no registration footer when nothing is configured', async () => {
    await login('zh-CN', {})
    await expect.element(page.getByTestId('auth-shell')).toBeVisible()
    await expect.element(page.getByTestId('site-registration')).not.toBeInTheDocument()
    expect(page.getByTestId('auth-shell').element().getBoundingClientRect().height).toBe(800)
  })

  it.each(['zh-CN', 'en-US'] as const)(
    'keeps the record text unchanged and localizes accessible labels in %s',
    async (locale) => {
      await login(locale, { 'site/registration': registration })
      const icp = page.getByRole('link', {
        name: `${locale === 'en-US' ? 'ICP registration: ' : 'ICP备案：'}${registration.icp.record}`,
      })
      await expect.element(icp).toHaveTextContent(registration.icp.record)
      await expect.element(icp).toHaveAttribute('href', registration.icp.href)
      await expect.element(icp).toHaveAttribute('rel', 'noopener noreferrer')
      const security = page.getByRole('link', {
        name: `${locale === 'en-US' ? 'Public security registration: ' : '公安联网备案：'}${registration.publicSecurity.record}`,
      })
      await expect.element(security).toHaveTextContent(registration.publicSecurity.record)
      await expect.element(security).toHaveAttribute('href', registration.publicSecurity.href)
      // the filing emblem leads the public security record, named by its link
      const emblem = security.element().querySelector('img')
      expect(emblem).not.toBeNull()
      expect(emblem!.getAttribute('alt')).toBe('')
      expect(emblem!.getAttribute('src')).toMatch(/^data:image\/png;base64,/)
    },
  )

  it.each([320, 1024, 1280])('fits the login and footer within a %ipx viewport', async (width) => {
    await page.viewport(width, 800)
    await login('zh-CN', { 'site/registration': registration })
    await expect.element(page.getByTestId('sign-in-tenant')).toBeVisible()
    const footer = page.getByTestId('site-registration').element()
    // drawn inside the sign-in frame rather than under it: the frame keeps
    // the whole viewport and nothing is pushed up to make room
    const shell = page.getByTestId('auth-shell').element()
    expect(shell.contains(footer)).toBe(true)
    expect(shell.getBoundingClientRect().height).toBe(800)
    const bounds = footer.getBoundingClientRect()
    expect(bounds.left).toBeGreaterThanOrEqual(0)
    expect(bounds.right).toBeLessThanOrEqual(width)
    expect(bounds.bottom).toBeLessThanOrEqual(800)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
    const [icp, security] = footer.querySelectorAll('a')
    const [first, second] = [icp!.getBoundingClientRect(), security!.getBoundingClientRect()]
    // on the sheet the page is written on, at its lower edge
    expect(footer.closest('main')).not.toBeNull()
    if (width === 320) {
      // one goes under the other where both do not fit, and neither is broken
      expect(second.top).toBeGreaterThanOrEqual(first.bottom)
    } else {
      // one line, from the one edge of the page's column to the other
      const column = page.getByTestId('sign-in-tenant').element().parentElement!
      const { left, right } = column.getBoundingClientRect()
      expect(Math.abs(second.top - first.top)).toBeLessThanOrEqual(1)
      expect(Math.abs(first.left - left)).toBeLessThanOrEqual(1)
      expect(Math.abs(second.right - right)).toBeLessThanOrEqual(1)
    }
  })

  it.each([320, 1280])(
    'keeps the shared-device choice apart from the records at %ipx',
    async (width) => {
      await page.viewport(width, 800)
      await login('zh-CN', { 'site/registration': registration }, [
        {
          code: 'cas',
          type: 'cas',
          name: 'CAS',
          prominence: 'primary',
          recommended: false,
          icon: null,
          mode: 'redirect',
          href: '/api/auth/cas/cas/start',
        },
      ])
      const seat = page.getByTestId('sign-in-shared-device-seat')
      await expect.element(seat).toBeVisible()
      // both at the lower edge of the sheet, the choice over the records and a step apart
      const records = page.getByTestId('site-registration').element().getBoundingClientRect()
      const choice = seat.element().getBoundingClientRect()
      expect(records.top - choice.bottom).toBeGreaterThanOrEqual(8)
      expect(800 - records.bottom).toBeLessThanOrEqual(24)
      const way = page.getByTestId('sign-in-primary').element().getBoundingClientRect()
      expect(choice.top - way.bottom).toBeGreaterThan(80)
    },
  )

  it.each([768, 1280])(
    'shows the configured ICP record in the %ipx application shell',
    async (width) => {
      await page.viewport(width, 800)
      await renderScreen({
        client: fakeClient({
          app: {
            getManifest: {
              ...emptyManifest(),
              viewer: 'authenticated',
              context: { 'site/registration': { icp: registration.icp } },
            },
          },
        }),
        routes: [
          { path: '/', element: <AppShell />, children: [{ element: <p>Page content</p> }] },
        ],
      })
      await expect.element(page.getByTestId('site-registration')).toBeVisible()
      await expect
        .element(page.getByRole('link', { name: /ICP备案/ }))
        .toHaveTextContent(registration.icp.record)
      expect(page.getByTestId('site-registration').element().querySelectorAll('a')).toHaveLength(1)
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
    },
  )

  const twoApps = {
    'app-shell/navigation-groups': [
      { id: 'app/one', label: 'One', order: 1 },
      { id: 'app/two', label: 'Two', order: 2 },
    ],
    'app-shell/navigation-primary': [
      {
        id: 'nav/one',
        label: 'First',
        group: 'app/one',
        target: { kind: 'page', pageId: 'one/page', path: '/one' },
      },
      {
        id: 'nav/two',
        label: 'Second',
        group: 'app/two',
        target: { kind: 'page', pageId: 'two/page', path: '/two' },
      },
    ],
  }

  const authenticated = (shell: ReactElement) =>
    renderScreen({
      client: fakeClient({
        app: {
          getManifest: {
            ...emptyManifest(),
            viewer: 'authenticated',
            context: { 'site/registration': registration },
            collections: twoApps,
          },
        },
      }),
      route: '/one',
      routes: [
        {
          path: '/one',
          element: shell,
          children: [{ element: <div style={{ minHeight: 1200 }}>Page content</div> }],
        },
      ],
    })

  it.each([
    { width: 1100, line: true, second: true },
    { width: 560, line: false, second: true },
    { width: 420, line: false, second: false },
  ])(
    'keeps the foot to one line, giving way in order, in $width px of measure',
    async ({ width, line, second }) => {
      await authenticated(<AppShell />)
      await expect.element(page.getByText('Page content')).toBeVisible()
      const foot = document.querySelector<HTMLElement>('[data-shell-foot]')!
      // the room the page keeps beside a docked panel, which is less than the window's
      foot.style.width = `${String(width)}px`
      const row = foot
        .querySelector('a')!
        .closest('[data-testid="site-registration"]')!.parentElement!
      const bounds = row.getBoundingClientRect()
      const shown = (element: Element) => {
        const box = element.getBoundingClientRect()
        return box.bottom <= bounds.bottom + 0.5 && box.right <= bounds.right + 0.5
      }
      await expect
        .poll(() => shown(page.getByRole('link', { name: /ICP备案/ }).element()))
        .toBe(true)
      expect(shown(page.getByText('让每一份成长都有回响。').element())).toBe(line)
      expect(shown(page.getByRole('link', { name: /公安联网备案/ }).element())).toBe(second)
      if (second) {
        // the ICP record first, then the second one, apart and on one centre line
        const icp = page
          .getByRole('link', { name: /ICP备案/ })
          .element()
          .getBoundingClientRect()
        const mps = page
          .getByRole('link', { name: /公安联网备案/ })
          .element()
          .getBoundingClientRect()
        expect(mps.left - icp.right).toBeGreaterThanOrEqual(16)
        expect(Math.abs(icp.top + icp.height / 2 - (mps.top + mps.height / 2))).toBeLessThan(1)
      }
      // one line: nothing has wrapped under the wordmark
      expect(bounds.height).toBeLessThan(48)
    },
  )

  it('folds the application records away with the footer on a phone', async () => {
    await page.viewport(320, 800)
    await authenticated(<AppShell />)
    await expect.element(page.getByText('Page content')).toBeVisible()
    await expect.element(page.getByTestId('site-registration')).not.toBeVisible()
  })

  it.each([320, 1280])('leaves the records out of a feature shell at %ipx', async (width) => {
    await page.viewport(width, 800)
    await authenticated(<WorkspaceShell />)
    await expect.element(page.getByText('Page content')).toBeVisible()
    await expect.element(page.getByTestId('site-registration')).not.toBeInTheDocument()
  })
})
