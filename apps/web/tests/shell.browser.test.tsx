import { lazy, Suspense, useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { Link, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { commands, page } from 'vitest/browser'
import { Effect } from 'effect'
import { layoutComponents, slotComponents } from 'virtual:qualy/plugins'
import { useQuery } from '@qualy/web-runtime/query'
import {
  isRecordId,
  LoadFailure,
  NavigationProgressScope,
  ScreenFill,
  SubjectAbsence,
  ScreenFoot,
  useLoadFailure,
  usePageRouteParams,
  usePageTitle,
} from '@qualy/web-runtime'
import { Folio, FolioHead, FolioLevel, FolioPage, FolioSheet } from '@qualy/ui/folio'
import { PageLoading } from '@qualy/ui/spinner'
import '@qualy/ui/fonts.css'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/harness.tsx'

// The two shells, against a manifest rather than against props: what the top
// bar shows, which application counts as open, and what the workspace rail
// does with an entry whose path names a parameter. All three used to be
// decided by hand at each call site, which is exactly where a navigation goes
// quietly wrong - an entry pointing at ":batchId" is a link that 404s, and an
// application whose pages the viewer cannot open is a tab leading nowhere.

const AppShell = (await layoutComponents['app-shell/v1']!()).default
const WorkspaceShell = (await layoutComponents['workspace-shell/v1']!()).default
const AccountShell = (await layoutComponents['account-shell/v1']!()).default

const BATCH_ID = '11111111-1111-4111-8111-111111111111'
const USER_ID = '66666666-6666-4666-8666-666666666666'

/** what a computed colour reads as when nothing is drawn */
const BLANK = 'rgba(0, 0, 0, 0)'

const text = (value: string) => value

const manifest = (entryLabel = '参评名单') => ({
  ...emptyManifest(),
  collections: {
    'app-shell/navigation-groups': [
      { id: 'app/assessment', label: text('测评'), order: 10, icon: 'list-checks' },
      { id: 'app/organization', label: text('组织与权限'), order: 40, icon: 'users' },
      { id: 'batch/admin', label: text('批次管理'), order: 30 },
    ],
    'app-shell/navigation-primary': [
      {
        id: 'nav/batches',
        label: text('全部测评'),
        target: { kind: 'page', pageId: 'assessment/batches', path: '/assessment/batches' },
        group: 'app/assessment',
        order: 10,
      },
      {
        id: 'nav/users',
        label: text('用户管理'),
        target: { kind: 'page', pageId: 'auth/users', path: '/organization/users' },
        group: 'app/organization',
        order: 20,
      },
      {
        id: 'nav/roles',
        label: text('角色管理'),
        target: { kind: 'page', pageId: 'rbac/roles', path: '/organization/roles' },
        group: 'app/organization',
        order: 30,
      },
    ],
    'workspace-shell/navigation': [
      {
        id: 'rail/phases',
        label: text('阶段安排'),
        target: {
          kind: 'page',
          pageId: 'assessment/batch-phases',
          path: '/assessment/batches/:batchId/phases',
        },
        group: 'batch/admin',
        order: 10,
      },
      {
        id: 'rail/review',
        label: text('审核'),
        target: {
          kind: 'page',
          pageId: 'assessment/batch-reviews',
          path: '/assessment/batches/:batchId/reviews',
        },
        group: 'batch/admin',
        order: 15,
        capability: 'assessment/review',
      },
      {
        id: 'rail/review',
        label: text('审核'),
        target: {
          kind: 'page',
          pageId: 'assessment/batch-reviews',
          path: '/assessment/batches/:batchId/reviews',
        },
        group: 'batch/admin',
        order: 15,
        capability: 'assessment/review',
      },
      {
        id: 'rail/entries',
        label: text(entryLabel),
        icon: 'users',
        target: {
          kind: 'page',
          pageId: 'assessment/batch-entries',
          path: '/assessment/batches/:batchId/entries',
        },
        group: 'batch/admin',
        order: 12,
      },
      {
        id: 'rail/elsewhere',
        label: text('别处'),
        target: {
          kind: 'page',
          pageId: 'other/page',
          path: '/other/:otherId/thing',
        },
        group: 'batch/admin',
        order: 20,
      },
    ],
    'account-shell/navigation': [
      {
        id: 'auth/account/profile',
        label: text('个人资料'),
        target: { kind: 'page', pageId: 'auth/account-profile', path: '/account' },
        order: 0,
      },
      {
        id: 'auth/account/logins',
        label: text('登录方式'),
        target: { kind: 'page', pageId: 'auth/account-logins', path: '/account/logins' },
        order: 20,
      },
    ],
  },
})

// The same manifest with nothing waiting on the open workspace's say-so.
//
// The rail and the bar at the foot both hold their places open until the
// workspace has published what this reader may do - the case above pins
// that - so a test about what the bar DOES with its entries has to be given
// a rail that is already settled.
const settledManifest = () => {
  const full = manifest()
  const rail = full.collections['workspace-shell/navigation']
  return {
    ...full,
    collections: {
      ...full.collections,
      'workspace-shell/navigation': rail.filter(
        (entry) => (entry as { capability?: string }).capability === undefined,
      ),
    },
  }
}

// the same manifest with one application in it: the reader who can open
// only their own assessment, which is most of this product's readers
const oneAppManifest = () => {
  const full = manifest()
  const groups = full.collections['app-shell/navigation-groups']
  const pages = full.collections['app-shell/navigation-primary']
  return {
    ...full,
    collections: {
      ...full.collections,
      'app-shell/navigation-groups': groups.filter((group) => group.id !== 'app/organization'),
      'app-shell/navigation-primary': pages.filter((entry) => entry.group !== 'app/organization'),
    },
  }
}

// a page that hands the shell its name, the way a real one does
function NamedPage() {
  const heading = usePageTitle('用户管理')
  return (
    <div data-testid="named" style={{ height: 3000 }}>
      <h1 ref={heading}>用户管理</h1>
    </div>
  )
}

/** the strip held down the right of a scrolling box for its scrollbar, without the box's own edge */
const stripOf = (box: Element) => {
  const { borderLeftWidth, borderRightWidth } = getComputedStyle(box)
  return Math.round(
    box.getBoundingClientRect().width -
      box.clientWidth -
      Number.parseFloat(borderLeftWidth) -
      Number.parseFloat(borderRightWidth),
  )
}

const shell = (element: React.ReactNode, path: string, route: string) =>
  renderScreen({
    client: fakeClient({ app: { getManifest: () => Effect.succeed(manifest()) } }),
    routes: [{ path, element }],
    route,
  })

describe('the application shell', () => {
  it("stands the open application's sections down the side of a wide window, and in a row on a narrow one", async () => {
    await page.viewport(1440, 900)
    await shell(<AppShell />, '/organization/users', '/organization/users')
    const side = page.getByTestId('side-nav')
    await expect.element(side).toBeVisible()
    await expect
      .element(side.getByRole('link', { name: '用户管理' }))
      .toHaveAttribute('aria-current', 'page')
    await expect.element(side.getByRole('link', { name: '角色管理' })).toBeVisible()
    // the page is a sheet of paper, and the open section is part of it
    const chosen = side.element().querySelector('[data-rail-mark]')!.getBoundingClientRect()
    const edge = side.element().getBoundingClientRect().right
    expect(chosen.right).toBeCloseTo(edge, 0)
    // with less room every name stands under its icon
    await page.viewport(800, 900)
    await expect.poll(() => side.element().getBoundingClientRect().width).toBe(88)
    await expect.element(side.getByRole('link', { name: '角色管理' })).toBeVisible()
    // one or the other carries the sections, never both
    await page.viewport(390, 844)
    await expect.element(page.getByTestId('side-nav')).not.toBeVisible()
    await expect.element(page.getByRole('link', { name: '角色管理' })).toBeVisible()
    await page.viewport(1280, 800)
  })

  it('shows one tab per application and the sections of the open one', async () => {
    await shell(<AppShell />, '/organization/users', '/organization/users')

    // the brand leads the bar, named by its wordmark's title and nothing else
    await expect.element(page.getByRole('link', { name: 'Qualy' })).toBeVisible()
    expect(page.getByRole('link', { name: 'Qualy' }).elements()).toHaveLength(1)
    // an application is a tab; its sections are a row of their own, and only
    // when there is more than one to choose between
    await expect.element(page.getByRole('link', { name: '组织与权限' })).toBeVisible()
    await expect.element(page.getByRole('link', { name: '测评' })).toBeVisible()
    await expect.element(page.getByRole('link', { name: '用户管理' })).toBeVisible()
    await expect.element(page.getByRole('link', { name: '角色管理' })).toBeVisible()
    // the open application is the one this location is inside
    await expect
      .element(page.getByRole('link', { name: '组织与权限' }))
      .toHaveAttribute('aria-current', 'page')
    // the assessment application has a single section, so no second row
    expect(page.getByRole('link', { name: '全部测评' }).elements()).toHaveLength(0)
  })

  // A tab's underline answers a pointer on that tab, and nowhere else: the
  // shell's own root once carried the marker the tabs ask, and a pointer
  // anywhere in the window underlined every one of them.
  it('underlines only the tab under the pointer', async () => {
    await shell(<AppShell />, '/organization/users', '/organization/users')
    const tab = page.getByRole('link', { name: '测评' })
    await expect.element(tab).toBeVisible()
    const underline = () => getComputedStyle(tab.element().firstElementChild!, '::after').transform
    const shown = 'matrix(1, 0, 0, 1, 0, 0)'
    await page.getByRole('main').hover()
    await expect.poll(underline).not.toBe(shown)
    await tab.hover()
    await expect.poll(underline).toBe(shown)
    await page.getByRole('link', { name: '组织与权限' }).hover()
    await expect.poll(underline).not.toBe(shown)
  })

  it('says when the page has moved under its bars, and only then', async () => {
    // the bars sit inside the scrolling element; a page taller than it
    // puts them to the test
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(manifest()) } }),
      route: '/organization/users',
      children: (
        <Routes>
          <Route element={<AppShell />}>
            <Route
              path="/organization/users"
              element={<div data-testid="tall" style={{ height: 3000 }} />}
            />
          </Route>
        </Routes>
      ),
    })
    await expect.element(page.getByTestId('tall')).toBeInTheDocument()
    const head = document.querySelector('[data-shell-head]')!
    await vi.waitFor(() => expect(head.hasAttribute('data-scrolled')).toBe(false))
    // and until it has, the bar draws no line at all: here the page is what
    // lies underneath, so the hairline is earned rather than stated. The
    // workspace shell, where a second bar lies underneath instead and never
    // moves, states it - the case further down.
    const bar = page.getByRole('link', { name: 'Qualy' }).element().parentElement!
    expect(getComputedStyle(bar).borderBottomColor).toBe(BLANK)
    const main = document.querySelector('main')!
    main.scrollTo({ top: 400 })
    await vi.waitFor(() => expect(head.hasAttribute('data-scrolled')).toBe(true))
    await vi.waitFor(() => expect(getComputedStyle(bar).borderBottomColor).not.toBe(BLANK))
    // the bars are still where they were: stuck to the top of the scrollport
    expect(head.getBoundingClientRect().top).toBeCloseTo(main.getBoundingClientRect().top, 0)
    main.scrollTo({ top: 0 })
    await vi.waitFor(() => expect(head.hasAttribute('data-scrolled')).toBe(false))
  })

  it('keeps the sections over the page where they are while another is on its way', async () => {
    await page.viewport(390, 844)
    let release!: () => void
    const Coming = lazy(
      () =>
        new Promise<{ default: () => ReactNode }>((resolve) => {
          release = () =>
            resolve({
              default: () => (
                <FolioPage title="用户管理" opened="">
                  <FolioSheet>
                    <FolioHead ruled page="用户管理" title="用户管理" />
                  </FolioSheet>
                </FolioPage>
              ),
            })
        }),
    )
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(manifest()) } }),
      route: '/organization/users',
      children: (
        <Routes>
          <Route element={<AppShell />}>
            <Route
              path="/organization/users"
              element={
                <Suspense fallback={<PageLoading />}>
                  <Coming />
                </Suspense>
              }
            />
          </Route>
        </Routes>
      ),
    })
    await expect.element(page.getByRole('link', { name: 'Qualy' })).toBeVisible()
    await expect.element(page.getByRole('status')).toBeInTheDocument()
    const chips = page.getByTestId('section-chips')
    await expect.element(chips).toBeVisible()
    const before = chips.element().getBoundingClientRect()
    release()
    const heading = page.getByRole('heading', { name: '用户管理' }).first()
    await expect.element(heading).toBeVisible()
    const after = chips.element().getBoundingClientRect()
    expect(after.top).toBe(before.top)
    expect(after.bottom).toBeLessThanOrEqual(heading.element().getBoundingClientRect().top)
    // it scrolls to the screen's edge, while its first chip starts where the words do
    const main = document.querySelector('main')!
    expect(after.left).toBeCloseTo(main.getBoundingClientRect().left, 0)
    const first = chips.element().querySelector('a')!
    expect(first.getBoundingClientRect().left).toBeCloseTo(
      heading.element().getBoundingClientRect().left,
      0,
    )
    await page.viewport(1280, 800)
  })

  it('holds its scrollbar\u2019s room whether or not the page is long, so pages do not shift', async () => {
    await shell(<AppShell />, '/organization/users', '/organization/users')
    await expect.element(page.getByRole('link', { name: 'Qualy' })).toBeVisible()
    expect(getComputedStyle(document.querySelector('main')!).scrollbarGutter).toBe('stable')
    // the bar holds none: it runs over the scrollbar to the window's edge, where
    // the shells whose page scrolls under their bars have it
    const bar = document.querySelector('[data-shell-head]')!
    expect(getComputedStyle(bar).scrollbarGutter).toBe('auto')
  })

  it('carries the applications at the foot as well, and only where there are two', async () => {
    await shell(<AppShell />, '/organization/users', '/organization/users')
    await expect.element(page.getByRole('link', { name: 'Qualy' })).toBeVisible()
    const foot = document.querySelector('[data-shell-bottom]')
    expect(foot).not.toBeNull()
    // the same applications as the bar at the top, in the same order
    expect([...foot!.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual([
      '/assessment/batches',
      '/organization/users',
    ])
  })

  it('signs the page without links that lead nowhere', async () => {
    await shell(<AppShell />, '/organization/users', '/organization/users')
    await expect.element(page.getByRole('link', { name: 'Qualy' })).toBeVisible()
    const signature = document.querySelector('[data-shell-foot]')
    expect(signature).not.toBeNull()
    // an address that only returns to the top of the page is not a place
    const nowhere = [...signature!.querySelectorAll('a')].filter((link) => {
      const href = link.getAttribute('href')
      return href === null || href === '' || href.startsWith('#')
    })
    expect(nowhere).toEqual([])
  })

  it('leaves the foot bare for a reader with one application', async () => {
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(oneAppManifest()) } }),
      routes: [{ path: '/assessment/batches', element: <AppShell /> }],
      route: '/assessment/batches',
    })
    await expect.element(page.getByRole('link', { name: 'Qualy' })).toBeVisible()
    expect(document.querySelector('[data-shell-bottom]')).toBeNull()
  })

  it("says the page's own name once its heading has gone under the bars", async () => {
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(manifest()) } }),
      route: '/organization/users',
      children: (
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/organization/users" element={<NamedPage />} />
          </Route>
        </Routes>
      ),
    })
    await expect.element(page.getByTestId('named')).toBeInTheDocument()
    // while the heading is in view the bar says nothing: two names, one screen
    await vi.waitFor(() => expect(document.querySelector('[data-shell-title]')).toBeNull())
    const main = document.querySelector('main')!
    main.scrollTo({ top: 400 })
    await vi.waitFor(() =>
      expect(document.querySelector('[data-shell-title]')?.textContent).toBe('用户管理'),
    )
    main.scrollTo({ top: 0 })
    await vi.waitFor(() => expect(document.querySelector('[data-shell-title]')).toBeNull())
  })

  it('sends an application tab to its first page', async () => {
    await shell(<AppShell />, '/organization/users', '/organization/users')
    await expect
      .element(page.getByRole('link', { name: '测评' }))
      .toHaveAttribute('href', '/assessment/batches')
  })
})

/** a round with more sections than a phone has cells */
const many = () => {
  const full = settledManifest()
  const rail = full.collections['workspace-shell/navigation']
  return {
    ...full,
    collections: {
      ...full.collections,
      'workspace-shell/navigation': [
        ...rail,
        ...['settings', 'staff', 'items', 'results'].map((name, index) => ({
          id: `rail/${name}`,
          label: text(name),
          target: {
            kind: 'page' as const,
            pageId: `assessment/batch-${name}`,
            path: `/assessment/batches/:batchId/${name}`,
          },
          group: 'batch/admin',
          order: 30 + index,
        })),
      ],
    },
  }
}

describe('the workspace shell', () => {
  it('fills the rail entries with the parameters of the route it is mounted at', async () => {
    // the rail is a column on a desktop and a drawer on a phone, and this
    // case is about the column
    await page.viewport(1280, 800)
    await shell(
      <WorkspaceShell />,
      '/assessment/batches/:batchId/phases',
      `/assessment/batches/${BATCH_ID}/phases`,
    )

    await expect
      .element(page.getByRole('link', { name: '阶段安排' }))
      .toHaveAttribute('href', `/assessment/batches/${BATCH_ID}/phases`)
    // an entry this route cannot address is not shown pointing at a literal
    // ":otherId"
    expect(page.getByRole('link', { name: '别处' }).elements()).toHaveLength(0)
    // an entry gated on a workspace capability stays hidden while nothing
    // has published one: unloaded is not "unfiltered"
    expect(page.getByRole('link', { name: '审核' }).elements()).toHaveLength(0)
    // an entry gated on a workspace capability stays hidden while nothing
    // has published one: unloaded is not "unfiltered"
    expect(page.getByRole('link', { name: '审核' }).elements()).toHaveLength(0)
    // the applications stay above it: a workspace is somewhere inside the
    // product, not a place the product disappears from
    await expect.element(page.getByRole('link', { name: '组织与权限' })).toBeVisible()
  })

  it('lays the page as a sheet on the ground its top bar and rail share', async () => {
    // No rule under the bar: what lies under it is the ground it stands on
    // itself, and the page is told from both by an edge of its own. The entry
    // of the open page is a piece of that sheet, so the two touch.
    await page.viewport(1280, 800)
    await shell(
      <WorkspaceShell />,
      '/assessment/batches/:batchId/phases',
      `/assessment/batches/${BATCH_ID}/phases`,
    )
    const brand = page.getByRole('link', { name: 'Qualy' })
    await expect.element(brand).toBeVisible()
    expect(getComputedStyle(brand.element().parentElement!).borderBottomColor).toBe(BLANK)
    const sheet = page.getByRole('main').element()
    expect(getComputedStyle(sheet).borderTopWidth).toBe('1px')
    expect(getComputedStyle(sheet).borderTopColor).not.toBe(BLANK)
    const open = page.getByRole('link', { name: '阶段安排' })
    await expect.element(open).toBeVisible()
    const piece = open.element().querySelector('[data-rail-mark]')!
    expect(getComputedStyle(piece).backgroundColor).toBe(getComputedStyle(sheet).backgroundColor)
    expect(piece.getBoundingClientRect().right).toBeGreaterThanOrEqual(
      sheet.getBoundingClientRect().left,
    )
  })

  it('hands the bar at the foot of a phone to the open workspace\u2019s own sections', async () => {
    await page.viewport(390, 844)
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(settledManifest()) } }),
      routes: [{ path: '/assessment/batches/:batchId/phases', element: <WorkspaceShell /> }],
      route: `/assessment/batches/${BATCH_ID}/phases`,
    })

    // for as long as the reader is inside a batch, every move is a move
    // between its sections - so that is what the easiest place on the
    // screen holds, and the modules are not there at all
    const foot = page.getByTestId('bottom-bar')
    await expect.element(foot).toBeVisible()
    await expect.element(foot.getByRole('link', { name: '阶段安排' })).toBeVisible()
    expect(foot.getByRole('link', { name: '测评' }).elements()).toHaveLength(0)

    // the bar at the top is gone with them: a phone inside a batch spends
    // its head on the batch, not on the product's own mark
    expect(page.getByRole('link', { name: 'Qualy' }).elements()).toHaveLength(0)

    // and the rail beside the page is folded away, because there is no
    // room beside a page this narrow: the same entry is reachable once,
    // at the foot, not twice
    expect(
      page
        .getByRole('link', { name: '阶段安排' })
        .elements()
        .filter((el) => el.checkVisibility()),
    ).toHaveLength(1)
  })

  // A phone has one head at the top of its window: the workspace's on the pages its
  // sections lead to, and on what is opened from one of those the way back and a name.
  it('gives the head of a phone to a page that is under another, and to no other width', async () => {
    await page.viewport(390, 844)
    const phases = `/assessment/batches/${BATCH_ID}/phases`
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...settledManifest(),
              slots: {
                'workspace-shell/context': [{ id: 'probe/head', order: 0 }],
                'app-shell/header-actions': [{ id: 'probe/action', order: 0 }],
                'app-shell/user-menu': [{ id: 'probe/reader', order: 0 }],
              },
            }),
        },
      }),
      registry: {
        slots: {
          'workspace-shell/context': { 'probe/head': () => <p>this round</p> },
          'app-shell/header-actions': { 'probe/action': () => <button>help</button> },
          'app-shell/user-menu': { 'probe/reader': () => <button>who I am</button> },
        },
      },
      routes: [
        {
          path: '/assessment/batches/:batchId',
          element: <WorkspaceShell />,
          children: [
            { path: 'phases', element: <Link to="one">open one</Link> },
            {
              path: 'phases/one',
              element: (
                <>
                  <ScreenFill />
                  <Folio>
                    <FolioSheet
                      level={
                        <FolioLevel
                          name="the one that is open"
                          back={(key) => <Link to={phases} aria-label="back" {...key} />}
                        />
                      }
                    >
                      <div style={{ height: 3000 }} />
                    </FolioSheet>
                  </Folio>
                </>
              ),
            },
          ],
        },
      ],
      route: phases,
    })
    const rail = page.getByTestId('workspace-rail')
    await expect.element(rail.getByText('this round')).toBeVisible()
    // what is at hand on every page stays there; who the reader is, the way out leads to
    await expect.element(rail.getByRole('button', { name: 'help' })).toBeVisible()
    expect(rail.getByText('who I am').elements()).toHaveLength(0)

    await page.getByRole('link', { name: 'open one' }).click()
    const name = page.getByRole('heading', { level: 1, name: 'the one that is open' })
    await expect.element(name).toBeVisible()
    expect(rail.element().checkVisibility()).toBe(false)
    const back = page.getByRole('link', { name: 'back' })
    const from = back.element().getBoundingClientRect()
    expect(from.top).toBeGreaterThanOrEqual(0)
    expect(from.bottom).toBeLessThan(60)
    // the sections stay at the foot, and the head where it is while the page goes by
    await expect.element(page.getByTestId('bottom-bar')).toBeVisible()
    const scroller = document.querySelector<HTMLElement>('[data-slot="folio-scroll"]')!
    expect(scroller.getBoundingClientRect().top).toBeGreaterThanOrEqual(from.bottom)
    scroller.scrollTop = 1200
    await expect.poll(() => scroller.scrollTop).toBe(1200)
    expect(back.element().getBoundingClientRect().top).toBe(from.top)

    // beside a rail there is room for both, and the page has its contents there
    await page.viewport(1280, 800)
    await expect.poll(() => rail.element().checkVisibility()).toBe(true)
    expect(back.elements()).toHaveLength(0)
    await page.viewport(390, 844)
    await expect.poll(() => rail.element().checkVisibility()).toBe(false)
    await back.click()
    await expect.poll(() => rail.element().checkVisibility()).toBe(true)
    await page.viewport(1280, 800)
  })

  it('lets the last row of a long page scroll clear of the bar at the foot of a phone', async () => {
    await page.viewport(390, 844)
    // a section longer than the screen, as a round's structure is
    const rows = Array.from({ length: 60 }, (_, at) => at)
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(settledManifest()) } }),
      routes: [
        {
          path: '/assessment/batches/:batchId/phases',
          element: <WorkspaceShell />,
          children: [
            {
              element: (
                <ul>
                  {rows.map((at) => (
                    <li key={at} data-testid={at === rows.length - 1 ? 'last-row' : undefined}>
                      row {at}
                    </li>
                  ))}
                </ul>
              ),
            },
          ],
        },
      ],
      route: `/assessment/batches/${BATCH_ID}/phases`,
    })
    const foot = page.getByTestId('bottom-bar')
    await expect.element(foot).toBeVisible()
    const last = page.getByTestId('last-row')
    await expect.element(last).toBeInTheDocument()

    // as far down as the reader can scroll, whichever box it is that scrolls
    for (let node: Element | null = last.element(); node !== null; node = node.parentElement) {
      node.scrollTop = node.scrollHeight
    }
    document.scrollingElement!.scrollTop = document.scrollingElement!.scrollHeight
    await new Promise((resolve) => requestAnimationFrame(resolve))

    const lastBottom = last.element().getBoundingClientRect().bottom
    const barTop = foot.element().getBoundingClientRect().top
    expect(lastBottom).toBeLessThanOrEqual(barTop + 1)
  })

  it('keeps as many sections as fit across the foot and opens the rest behind one cell', async () => {
    // A batch has more sections than a phone has cells. The bar keeps the
    // first few in the rail's own order and hands the remainder to the last
    // cell, which is lit while what is open is one of them - or the bar
    // would read as though the reader were nowhere.
    await page.viewport(390, 844)
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(many()) } }),
      routes: [{ path: '/assessment/batches/:batchId/results', element: <WorkspaceShell /> }],
      route: `/assessment/batches/${BATCH_ID}/results`,
    })

    const foot = page.getByTestId('bottom-bar')
    await expect.element(foot).toBeVisible()
    // four of the six, then the way to the rest
    expect(foot.getByRole('link').elements()).toHaveLength(4)
    const more = page.getByTestId('bottom-more')
    await expect.element(more).toBeVisible()
    // what is open is behind it, so it carries the ink
    expect(getComputedStyle(more.element()).fontWeight).toBe('500')

    // and it opens the drawer holding every section plus the way out
    await more.click()
    const sheet = page.getByRole('dialog')
    await expect.element(sheet).toBeVisible()
    await expect.element(sheet.getByRole('link', { name: 'results' })).toBeVisible()
    await expect.element(sheet.getByTestId('drawer-modules')).toBeVisible()
  })

  it('opens the rest with the press, and is no stop on the way back from a page of it', async () => {
    await page.viewport(390, 844)
    const steps: string[] = []
    function Step({ name }: { name: string }) {
      const navigate = useNavigate()
      const { pathname } = useLocation()
      useEffect(() => {
        const at = pathname.split('/').at(-1)!
        if (steps.at(-1) !== at) steps.push(at)
      }, [pathname])
      return (
        <>
          <WorkspaceShell />
          <h1>{name}</h1>
          <button type="button" onClick={() => void navigate(-1)}>
            the phone’s own back
          </button>
        </>
      )
    }
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(many()) } }),
      routes: ['phases', 'results'].map((name) => ({
        path: `/assessment/batches/:batchId/${name}`,
        element: <Step name={name} />,
      })),
      route: `/assessment/batches/${BATCH_ID}/phases`,
    })
    const more = () => page.getByTestId('bottom-more')
    const sheet = () => page.getByRole('dialog')
    const heading = () => page.getByRole('heading', { level: 1 })
    const back = () =>
      document
        .querySelector<HTMLElement>('h1 + button')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    // there with the press: nothing it has to do with the history is waited for
    ;(more().element() as HTMLElement).click()
    await vi.waitFor(() => expect(sheet().elements()).toHaveLength(1), { interval: 1, timeout: 60 })
    // by now it is a step in the history as well: the back key closes it, and
    // leaves the page alone
    await new Promise((resolve) => setTimeout(resolve, 60))
    back()
    await expect.element(sheet()).not.toBeInTheDocument()
    await expect.element(heading()).toHaveTextContent('phases')

    await more().click()
    await sheet().getByRole('link', { name: 'results' }).click()
    await expect.element(heading()).toHaveTextContent('results')
    await expect.element(sheet()).not.toBeInTheDocument()
    // from there back is the page it was opened over, without it
    back()
    await expect.element(heading()).toHaveTextContent('phases')
    expect(sheet().elements()).toHaveLength(0)
    expect(steps).toEqual(['phases', 'results', 'phases'])
  })

  it('keeps the control that closes the rail inside the rail, and offers it back', async () => {
    await page.viewport(1280, 800)
    await shell(
      <WorkspaceShell />,
      '/assessment/batches/:batchId/phases',
      `/assessment/batches/${BATCH_ID}/phases`,
    )

    // the rail has arrived before anything is counted
    await expect.element(page.getByRole('link', { name: '阶段安排' })).toBeVisible()

    // one control, in the rail, while the rail is there to be closed
    const toggle = page.getByRole('button', { name: '收起或展开侧边栏' })
    expect(toggle.elements()).toHaveLength(1)
    await toggle.click()

    // folded to its icons, the entries stay within reach, and so does the
    // control: a rail that closed over its own handle would send somebody
    // back up to the bar to find it
    expect(page.getByRole('link', { name: '阶段安排' }).elements()).toHaveLength(1)
    expect(page.getByRole('button', { name: '收起或展开侧边栏' }).elements()).toHaveLength(1)
    await page.getByRole('button', { name: '收起或展开侧边栏' }).click()
    await expect.element(page.getByRole('link', { name: '阶段安排' })).toBeVisible()
  })
})

// --- the press, heard before the address moves --------------------------------

/**
 * A page whose code arrives when the test says so.
 *
 * The promise is made up front: React calls a lazy loader only once it first
 * renders the page, and a test that let it go before that found nothing to
 * call.
 */
const slowPage = () => {
  let release!: () => void
  const arrived = new Promise<{ default: () => ReactNode }>((resolve) => {
    release = () => resolve({ default: () => <main data-testid="page-entries" /> })
  })
  const Page = lazy(() => arrived)
  return { Page, release, arrived }
}

describe('the account shell', () => {
  const account = (
    route: string,
    over: Partial<ReturnType<typeof manifest>> = {},
    body: ReactNode = <FolioHead page="这一页" title="这一页" />,
  ) => ({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...manifest(),
            collections: {
              ...manifest().collections,
              'app-shell/navigation-primary': [
                ...manifest().collections['app-shell/navigation-primary'],
                {
                  id: 'auth/account',
                  label: text('我的'),
                  target: { kind: 'page' as const, pageId: 'auth/account', path: '/account' },
                  order: 10_000,
                },
              ],
              'account-shell/navigation': [
                {
                  id: 'probe/rounds',
                  label: text('参评批次'),
                  target: {
                    kind: 'page' as const,
                    pageId: 'probe/rounds',
                    path: '/account/rounds',
                  },
                  group: 'probe/group',
                  order: 0,
                },
                {
                  id: 'auth/account/logins',
                  label: text('登录与安全'),
                  target: { kind: 'page' as const, pageId: 'auth/logins', path: '/account/logins' },
                  order: 20,
                },
                {
                  id: 'auth/account/profile',
                  label: text('个人资料'),
                  target: { kind: 'page' as const, pageId: 'auth/own', path: '/account/profile' },
                  order: 0,
                },
              ],
              'app-shell/navigation-groups': [
                ...manifest().collections['app-shell/navigation-groups'],
                { id: 'probe/group', label: text('测评记录'), order: 5 },
              ],
            },
            ...over,
          }),
      },
    }),
    route,
    children: (
      <Routes>
        <Route element={<AccountShell />}>
          <Route path="/account/*" element={body} />
        </Route>
      </Routes>
    ),
  })
  const entries = () =>
    [...document.querySelectorAll<HTMLElement>('[data-testid="side-nav"] [data-rail-entry]')].map(
      (entry) => [entry.dataset['railEntry'], entry.dataset['railChosen'] !== undefined],
    )

  it('has the sections beside the page, whoever files them, the first of them open at its own address', async () => {
    await page.viewport(1280, 800)
    const { unmount } = await renderScreen(account('/account'))
    // what nobody filed under a heading, and then each heading with its own
    await expect.poll(entries).toEqual([
      ['auth/account/profile', true],
      ['auth/account/logins', false],
      ['probe/rounds', false],
    ])
    await expect.element(page.getByTestId('side-nav').getByText('测评记录')).toBeVisible()
    // where the sections stand beside it, no page needs a way back to them
    expect(page.getByRole('link', { name: '返回用户中心' }).elements()).toHaveLength(0)
    await unmount()
    await renderScreen(account('/account/logins'))
    await expect.poll(entries).toEqual([
      ['auth/account/profile', false],
      ['auth/account/logins', true],
      ['probe/rounds', false],
    ])
  })

  it('has them on a page of their own on a phone, and on every other the way back to it', async () => {
    await page.viewport(390, 844)
    const { unmount } = await renderScreen(account('/account/logins'))
    const back = page.getByRole('link', { name: '返回用户中心' })
    await expect.element(back).toBeVisible()
    await expect.element(back).toHaveAttribute('href', '/account')
    await expect.element(page.getByTestId('side-nav')).not.toBeVisible()
    // one's own account is not somewhere the product disappears from
    await expect
      .element(page.getByTestId('bottom-bar').getByRole('link', { name: '测评' }))
      .toBeVisible()
    await unmount()
    await renderScreen(account('/account'))
    await expect.element(page.getByRole('heading', { level: 1, name: '这一页' })).toBeVisible()
    expect(back.elements()).toHaveLength(0)
    await page.viewport(1280, 800)
  })

  // A phone has one bar at its head: the product's on the first page, and on
  // the ones under it the way back, which stays there as the page goes by.
  it('has the way back in the place of the product’s own bar on a phone, and keeps it there', async () => {
    await page.viewport(390, 844)
    const long = (
      <>
        <ScreenFill />
        <FolioPage title="这一页" opened="">
          <FolioSheet>
            <FolioHead page="这一页" title="这一页" />
            <div style={{ height: 3000 }} />
          </FolioSheet>
        </FolioPage>
      </>
    )
    const { unmount } = await renderScreen(account('/account/logins', {}, long))
    const back = page.getByRole('link', { name: '返回用户中心' })
    const product = () => document.querySelector<HTMLElement>('[data-shell-head]')!
    await expect.element(back).toBeVisible()
    expect(product().checkVisibility()).toBe(false)
    const from = back.element().getBoundingClientRect()
    expect(from.top).toBeGreaterThanOrEqual(0)
    expect(from.bottom).toBeLessThan(80)
    const scroller = document.querySelector<HTMLElement>('[data-slot="folio-scroll"]')!
    scroller.scrollTop = 1200
    await expect.poll(() => scroller.scrollTop).toBe(1200)
    expect(back.element().getBoundingClientRect().top).toBe(from.top)
    // at a desk the page stands beside the sections, under the product's bar
    await page.viewport(1280, 800)
    await expect.poll(() => product().checkVisibility()).toBe(true)
    await expect.poll(() => back.elements().length).toBe(0)
    await unmount()
    // and the first page of the account is under nothing
    await page.viewport(390, 844)
    await renderScreen(account('/account', {}, long))
    await expect.element(page.getByRole('heading', { level: 1, name: '这一页' })).toBeVisible()
    expect(product().checkVisibility()).toBe(true)
    await page.viewport(1280, 800)
  })

  it('keeps the sections where they are while who the reader is is on the way', async () => {
    await page.viewport(1280, 800)
    const me = {
      id: USER_ID,
      displayName: '张三',
      businessNo: '20990001',
      email: null,
      emailVerified: false,
      userType: { id: 'ut', name: '学生' },
      unit: { id: 'n', name: '示例学院' },
      unitLineage: [{ id: 'n', name: '示例学院', typeName: '学院' }],
      passwordStatus: 'unset',
    }
    let arrive!: () => void
    const header = lazy(
      () =>
        new Promise<{ default: () => ReactNode }>((resolve) => {
          arrive = () =>
            void (
              slotComponents['account-shell/header']!['auth/account-header']!() as Promise<{
                default: () => ReactNode
              }>
            ).then(resolve)
        }),
    )
    const { route, children } = account('/account')
    const base = manifest()
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...base,
              slots: { 'account-shell/header': [{ id: 'auth/account-header', order: 0 }] },
            }),
        },
        self: { getSelf: () => Effect.succeed(me) },
      }),
      registry: { slots: { 'account-shell/header': { 'auth/account-header': header } } },
      route,
      children,
    })
    await expect.element(page.getByTestId('account-head-bones')).toBeInTheDocument()
    const first = () =>
      document.querySelector('[data-testid="side-nav"] [data-rail-entry]')!.getBoundingClientRect()
        .top
    const held = first()
    arrive()
    await expect.element(page.getByTestId('account-header').getByText('20990001')).toBeVisible()
    expect(Math.abs(first() - held)).toBeLessThanOrEqual(1)
  })
})

describe('one of the account\u2019s sections', () => {
  it('has the room beside the sections to fill, so a failure stands in its middle', async () => {
    await page.viewport(1280, 800)
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(manifest()) } }),
      route: '/account',
      children: (
        <Routes>
          <Route element={<AccountShell />}>
            <Route
              path="/account"
              element={<div data-testid="section" style={{ flexGrow: 1 }} />}
            />
          </Route>
        </Routes>
      ),
    })
    const section = page.getByTestId('section')
    await expect.element(section).toBeInTheDocument()
    await vi.waitFor(() =>
      expect(section.element().getBoundingClientRect().height).toBeGreaterThan(300),
    )
  })
})

// The RSC router loads the next document before rendering its client page.
// Hold that response as well as the client module: a lazy-only fixture has
// no in-flight router navigation once its synchronous data has committed.
const slowManifest = (
  slow: ReturnType<typeof slowPage>,
  view: ReturnType<typeof emptyManifest> = manifest(),
) => {
  let reads = 0
  return fakeClient({
    app: {
      getManifest: () =>
        Effect.promise(async () => {
          if (reads++ > 0) await slow.arrived
          return view
        }),
    },
  })
}

describe('a press on the rail', () => {
  it('takes the paper over to the entry then, in every shell, and not once more as the page comes', async () => {
    await page.viewport(1280, 800)
    await commands.emulateMedia({ reducedMotion: 'no-preference' })
    const slow = slowPage()
    const copies: string[] = []
    const watch = new MutationObserver((records) => {
      for (const { addedNodes } of records)
        for (const node of addedNodes)
          if (node instanceof HTMLElement && node.dataset['slot'] === 'sliding-mark')
            copies.push(window.location.pathname)
    })
    watch.observe(document.body, { childList: true, subtree: true })
    try {
      await renderScreen({
        client: slowManifest(slow),
        routes: [
          { path: '/organization/users', element: <AppShell /> },
          { path: '/organization/roles', element: <AppShell /> },
        ],
        route: '/organization/users',
      })
      const entry = page.getByTestId('side-nav').getByRole('link', { name: '角色管理' })
      await expect.element(entry).toBeVisible()
      await entry.click()
      await expect.element(entry).toHaveAttribute('data-pending', '')
      // on its way while the page is still being waited for
      await expect.poll(() => copies).toHaveLength(1)
      slow.release()
      await expect.element(entry).toHaveAttribute('aria-current', 'page')
      await expect.poll(() => document.querySelector('[data-slot="sliding-mark"]')).toBeNull()
      expect(copies).toHaveLength(1)
    } finally {
      watch.disconnect()
      await commands.emulateMedia({ reducedMotion: 'reduce' })
    }
  })

  it('lights the entry at once and keeps its icon while the open page stays', async () => {
    await page.viewport(1280, 800)
    const slow = slowPage()
    const label = 'Administrative records'
    // the same tree at both addresses, so the boundary the next page
    // suspends in is the one the open page already fills: that is what
    // holds the open page up, in the product and here
    const screen = (content: ReactNode) => (
      <>
        <WorkspaceShell />
        <Suspense fallback={<div data-testid="page-fallback" />}>{content}</Suspense>
      </>
    )
    await renderScreen({
      client: slowManifest(slow, manifest(label)),
      routes: [
        {
          path: '/assessment/batches/:batchId/phases',
          element: screen(<main data-testid="page-phases" />),
        },
        { path: '/assessment/batches/:batchId/entries', element: screen(<slow.Page />) },
      ],
      route: `/assessment/batches/${BATCH_ID}/phases`,
    })
    await expect.element(page.getByTestId('page-phases')).toBeInTheDocument()

    const entry = page.getByRole('link', { name: label })
    const word = page.getByText(label, { exact: true }).element()
    const measured = () => {
      const range = document.createRange()
      range.selectNodeContents(word)
      return range.getBoundingClientRect().width
    }
    expect(await document.fonts.load(getComputedStyle(word).font, label)).not.toHaveLength(0)
    const idleWidth = measured()
    const idleWeight = getComputedStyle(word).fontWeight
    expect(getComputedStyle(word).webkitTextStrokeColor).toBe('rgba(0, 0, 0, 0)')
    await entry.click()
    // heard: pending before the address has moved, the open page still up
    await expect.element(entry).toHaveAttribute('data-pending', '')
    await expect.element(entry).toHaveAttribute('aria-busy', 'true')
    await expect.element(page.getByTestId('page-phases')).toBeInTheDocument()
    expect(page.getByTestId('page-fallback').elements()).toHaveLength(0)
    expect(entry.element().querySelector('svg')).not.toBeNull()
    expect(entry.element().querySelector('[data-seg]')).toBeNull()
    await expect
      .poll(() => {
        const { webkitTextStrokeColor, color } = getComputedStyle(word)
        return webkitTextStrokeColor === color
      })
      .toBe(true)
    expect(getComputedStyle(word).fontWeight).toBe(idleWeight)
    expect(measured()).toBeCloseTo(idleWidth, 1)
    expect(word.scrollWidth).toBeLessThanOrEqual(word.clientWidth)

    slow.release()
    await expect.element(page.getByTestId('page-entries')).toBeInTheDocument()
    await expect.element(entry).toHaveAttribute('aria-current', 'page')
    await expect.element(entry).not.toHaveAttribute('data-pending')
    await expect.element(entry).not.toHaveAttribute('aria-busy')
    expect(measured()).toBeCloseTo(idleWidth, 1)
  })

  it('lights only the latest destination when another rail link supersedes a pending one', async () => {
    await page.viewport(1280, 800)
    const slow = slowPage()
    const base = settledManifest()
    const view = {
      ...base,
      collections: {
        ...base.collections,
        'workspace-shell/navigation': [
          ...base.collections['workspace-shell/navigation'],
          {
            id: 'rail/settings',
            label: '批次设置',
            target: {
              kind: 'page',
              pageId: 'assessment/batch-settings',
              path: '/assessment/batches/:batchId/settings',
            },
          },
        ],
      },
    }
    const phases = '/assessment/batches/:batchId/phases'
    const route = (path: string) => ({ path, element: <WorkspaceShell /> })
    await renderScreen({
      client: slowManifest(slow, view),
      routes: [
        route(phases),
        route(phases.replace('phases', 'entries')),
        route(phases.replace('phases', 'settings')),
      ],
      route: phases.replace(':batchId', BATCH_ID),
    })
    const rail = page.getByTestId('workspace-rail')
    const previous = rail.getByRole('link', { name: '阶段安排' })
    const first = rail.getByRole('link', { name: '参评名单' })
    const last = rail.getByRole('link', { name: '批次设置' })
    await expect.element(previous).toHaveAttribute('aria-current', 'page')
    const ground = (link: typeof previous) => {
      const piece = link.element().querySelector('[data-rail-mark]')
      return piece === null ? BLANK : getComputedStyle(piece).backgroundColor
    }
    const selected = ground(previous)
    expect(selected).not.toBe(BLANK)
    try {
      await first.click()
      await expect.element(first).toHaveAttribute('data-pending', '')
      expect(ground(previous)).toBe(BLANK)
      expect(ground(first)).toBe(selected)
      await last.click()
      await expect.element(last).toHaveAttribute('data-pending', '')
      await expect.element(first).not.toHaveAttribute('data-pending')
      expect(ground(previous)).toBe(BLANK)
      expect(ground(first)).toBe(BLANK)
      expect(ground(last)).toBe(selected)
      await expect.element(previous).toHaveAttribute('aria-current', 'page')
    } finally {
      slow.release()
    }
    await expect.element(last).toHaveAttribute('aria-current', 'page')
  })

  /** the application shell over the users page, with one more page whose code is slow */
  const shellWithSlow = async (slowPath: string, view = manifest()) => {
    const slow = slowPage()
    await renderScreen({
      client: slowManifest(slow, view),
      route: '/organization/users',
      children: (
        <NavigationProgressScope>
          <Routes>
            <Route element={<AppShell />}>
              <Route
                element={
                  <Suspense fallback={<div data-testid="page-fallback" />}>
                    <Outlet />
                  </Suspense>
                }
              >
                <Route path="/organization/users" element={<main data-testid="page-users" />} />
                <Route path={slowPath} element={<slow.Page />} />
              </Route>
            </Route>
          </Routes>
        </NavigationProgressScope>
      ),
    })
    return slow
  }

  it('marks the requested section while the open section remains the current page', async () => {
    await page.viewport(390, 844)
    const slow = await shellWithSlow('/organization/roles')
    await expect.element(page.getByTestId('page-users')).toBeInTheDocument()
    const open = page.getByTestId('section-chip').filter({ hasText: '用户管理' })
    const pressed = page.getByTestId('section-chip').filter({ hasText: '角色管理' })
    await pressed.click()
    await expect.element(pressed).toHaveAttribute('data-pending', '')
    // Visual selection follows the destination, but aria-current still identifies the visible page.
    await expect.element(open).toHaveAttribute('aria-current', 'page')
    await expect.element(pressed).not.toHaveAttribute('aria-current')
    const ground = (chip: typeof open) => getComputedStyle(chip.element()).backgroundColor
    expect(ground(pressed)).not.toBe(ground(open))
    slow.release()
    await expect.element(page.getByTestId('page-entries')).toBeInTheDocument()
    await expect.element(pressed).toHaveAttribute('aria-current', 'page')
    await expect.element(pressed).not.toHaveAttribute('data-pending')
    await page.viewport(1280, 800)
  })

  it('answers a press at the foot at once without replacing the icon', async () => {
    await page.viewport(390, 844)
    const slow = await shellWithSlow('/assessment/batches')
    await expect.element(page.getByTestId('page-users')).toBeInTheDocument()
    const foot = page.getByTestId('bottom-bar')
    const cell = foot.getByRole('link', { name: '测评' })
    const raised = () =>
      [...foot.element().querySelectorAll('[data-bar-mark]')]
        .map((mark) => mark.closest('a')?.textContent)
        .filter((name) => name !== undefined)
    expect(raised()).toEqual(['组织与权限'])
    await cell.click()
    await expect.element(cell).toHaveAttribute('data-pending', '')
    await expect.element(page.getByTestId('page-users')).toBeInTheDocument()
    // one of them is the open one, and from the press on that is this; what is
    // read out is still where the reader is
    expect(raised()).toEqual(['测评'])
    await expect
      .element(foot.getByRole('link', { name: '组织与权限' }))
      .toHaveAttribute('aria-current', 'page')
    expect(cell.element().querySelector('svg')).not.toBeNull()
    expect(cell.element().querySelector('[data-seg]')).toBeNull()
    slow.release()
    await expect.element(page.getByTestId('page-entries')).toBeInTheDocument()
    await expect.element(cell).toHaveAttribute('aria-current', 'page')
    await page.viewport(1280, 800)
  })

  const pulses = (link: Element) =>
    link.getAnimations({ subtree: true }).some((animation) => animation instanceof CSSAnimation)

  it('only pulses the destination application on a cross-application navigation', async () => {
    await page.viewport(1280, 800)
    await commands.emulateMedia({ reducedMotion: 'no-preference' })
    const slow = await shellWithSlow('/assessment/batches')
    const tab = page.getByTestId('top-bar-apps').getByRole('link', { name: '测评' })
    try {
      await tab.click()
      await expect.element(page.getByRole('progressbar')).toBeVisible()
      await expect.poll(() => pulses(tab.element())).toBe(true)
      await expect.element(tab).not.toHaveAttribute('aria-current', 'page')
      slow.release()
      await expect.element(tab).toHaveAttribute('aria-current', 'page')
      await expect.poll(() => pulses(tab.element())).toBe(false)
    } finally {
      slow.release()
      await commands.emulateMedia({ reducedMotion: 'reduce' })
    }
  })

  it('does not animate the application underline when changing its section', async () => {
    await page.viewport(1280, 800)
    await commands.emulateMedia({ reducedMotion: 'no-preference' })
    const slow = await shellWithSlow('/organization/roles')
    const tab = page.getByTestId('top-bar-apps').getByRole('link', { name: '组织与权限' })
    try {
      await page.getByTestId('side-nav').getByRole('link', { name: '角色管理' }).click()
      await expect.element(page.getByRole('progressbar')).toBeVisible()
      expect(pulses(tab.element())).toBe(false)
      await expect.element(tab).toHaveAttribute('aria-current', 'page')
    } finally {
      slow.release()
      await commands.emulateMedia({ reducedMotion: 'reduce' })
    }
  })

  it('keeps the outgoing application section selected while another application loads', async () => {
    await page.viewport(1280, 800)
    const slow = await shellWithSlow('/assessment/batches')
    const side = page.getByTestId('side-nav')
    const open = side.getByRole('link', { name: '用户管理' })
    await expect.element(open).toHaveAttribute('aria-current', 'page')
    const mark = () => side.element().querySelector('[data-rail-mark]')
    const under = () => mark()?.closest('[data-rail-chosen]')?.contains(open.element())
    expect(under()).toBe(true)
    try {
      const app = page.getByTestId('top-bar-apps').getByRole('link', { name: '测评' })
      await app.click()
      await expect.element(app).toHaveAttribute('data-pending', '')
      expect(under()).toBe(true)
      await expect.element(page.getByTestId('page-users')).toBeInTheDocument()
    } finally {
      slow.release()
    }
    await expect.element(page.getByTestId('page-entries')).toBeInTheDocument()
  })

  it('keeps the top links in place while selection moves to the next application', async () => {
    await page.viewport(1280, 800)
    const view = manifest()
    const groups = 'app-shell/navigation-groups'
    view.collections[groups] = view.collections[groups].map((group) => ({
      ...group,
      label:
        group.id === 'app/assessment'
          ? 'Assessment'
          : group.id === 'app/organization'
            ? 'Organization & access'
            : group.label,
    }))
    const slow = await shellWithSlow('/assessment/batches', view)
    await expect.element(page.getByTestId('page-users')).toBeInTheDocument()
    const bar = page.getByTestId('top-bar-apps')
    const pressed = bar.getByRole('link', { name: 'Assessment' })
    const word = bar.getByText('Assessment', { exact: true }).element()
    const positions = () =>
      bar
        .getByRole('link')
        .elements()
        .map((link) => {
          const { left, width } = link.getBoundingClientRect()
          return [left, width]
        })
    await document.fonts.ready
    const before = positions()
    const idleWeight = getComputedStyle(word).fontWeight
    await pressed.click()
    await expect.element(pressed).toHaveAttribute('data-pending', '')
    await expect
      .poll(() => {
        const { webkitTextStrokeColor, color } = getComputedStyle(word)
        return webkitTextStrokeColor === color
      })
      .toBe(true)
    expect(getComputedStyle(word).fontWeight).toBe(idleWeight)
    expect(positions()).toEqual(before)
    await expect
      .element(bar.getByRole('link', { name: 'Organization & access' }))
      .toHaveAttribute('aria-current', 'page')
    await expect.element(pressed).not.toHaveAttribute('aria-current')
    slow.release()
    await expect.element(page.getByTestId('page-entries')).toBeInTheDocument()
    await expect.element(pressed).toHaveAttribute('aria-current', 'page')
    expect(positions()).toEqual(before)
  })

  it('does not fetch client page implementations from the server-owned registry', async () => {
    await page.viewport(1280, 800)
    const preload = vi.fn(() => Promise.resolve())
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(settledManifest()) } }),
      route: `/assessment/batches/${BATCH_ID}/phases`,
      registry: { pages: { 'assessment/batches': Object.assign(() => null, { preload }) } },
      children: <AppShell />,
    })
    await page.getByTestId('top-bar-apps').getByRole('link', { name: '测评' }).hover()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(preload).not.toHaveBeenCalled()
  })
})

describe('a screen’s own column, in the rail’s place', () => {
  // A screen that has one thing open - all there is of one question - draws a
  // column of its own beside its work, marked in its html, and the shell
  // stands its rail down for as long as the column is there: the
  // stylesheet's doing, so html a server drew is already laid out so.
  function Beside({ fills = false }: { fills?: boolean }) {
    const [holding, setHolding] = useState(true)
    return (
      <div data-testid="beside">
        {fills && <ScreenFill />}
        {holding && (
          <aside data-screen-aside="" aria-label="郭航旗">
            <div data-testid="own-column">郭航旗</div>
          </aside>
        )}
        <button type="button" onClick={() => setHolding(false)}>
          give back
        </button>
      </div>
    )
  }
  const mount = (fills = false) =>
    renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(settledManifest()) } }),
      route: `/assessment/batches/${BATCH_ID}/phases`,
      children: (
        <Routes>
          <Route element={<WorkspaceShell />}>
            <Route path="/assessment/batches/:batchId/phases" element={<Beside fills={fills} />} />
          </Route>
        </Routes>
      ),
    })

  it('puts the rail away while the screen’s column stands, and back once it goes', async () => {
    await page.viewport(1280, 800)
    await mount()
    await expect.element(page.getByTestId('own-column')).toBeVisible()
    const rail = page.getByTestId('workspace-rail')
    await expect.element(rail).not.toBeVisible()
    // a landmark a reader can find by the person it is about, and only one
    await expect.element(page.getByRole('complementary', { name: '郭航旗' })).toBeVisible()

    await page.getByRole('button', { name: 'give back' }).click()
    await expect.element(rail).toBeVisible()
    await expect.element(rail.getByRole('link', { name: '阶段安排' })).toBeVisible()
    await expect.element(rail).not.toHaveAttribute('aria-label')
  })

  it('runs the open screen to the window’s edge while its column stands', async () => {
    await page.viewport(1280, 800)
    await mount()
    const main = page.getByRole('main')
    // the strip a scrollbar would take, held open whether or not one shows
    const gutter = () => stripOf(main.element())
    await expect.element(page.getByTestId('own-column')).toBeVisible()
    await expect.poll(gutter).toBe(0)
    // gone, the sections' pages keep the room they hold for one
    await page.getByRole('button', { name: 'give back' }).click()
    await expect.poll(gutter).toBeGreaterThan(0)
  })

  it('takes the place of the folded rail as well, on a window as narrow as a tablet', async () => {
    await page.viewport(800, 900)
    try {
      await mount()
      const main = page.getByRole('main')
      await expect.element(page.getByTestId('own-column')).toBeVisible()
      await expect.element(page.getByTestId('workspace-rail')).not.toBeVisible()
      await expect.poll(() => stripOf(main.element())).toBe(0)
      await page.getByRole('button', { name: 'give back' }).click()
      await expect.element(page.getByTestId('workspace-rail')).toBeVisible()
      await expect.poll(() => stripOf(main.element())).toBeGreaterThan(0)
    } finally {
      await page.viewport(1280, 800)
    }
  })

  // One that scrolls inside itself has no use for the strip at any width,
  // column or no column.
  it('keeps no strip there for a screen that fills the room it is given', async () => {
    await page.viewport(800, 900)
    try {
      await mount(true)
      const main = page.getByRole('main')
      await expect.element(page.getByTestId('beside')).toBeVisible()
      await expect.poll(() => stripOf(main.element())).toBe(0)
    } finally {
      await page.viewport(1280, 800)
    }
  })
})

describe('a folded workspace rail', () => {
  // Folded to give a wide page the room, it stays folded on the next page
  // and the next visit: the reader meant it for the work, not for one screen.
  const mount = (
    layoutPreferences: { 'workspace-rail-folded'?: boolean } = {},
    view = settledManifest(),
  ) =>
    renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(view) } }),
      routes: [{ path: '/assessment/batches/:batchId/phases', element: <WorkspaceShell /> }],
      route: `/assessment/batches/${BATCH_ID}/phases`,
      layoutPreferences,
    })

  it('remembers being folded, and comes back folded', async () => {
    await page.viewport(1280, 800)
    await mount()
    const toggle = page.getByRole('button', { name: '收起或展开侧边栏' })
    await expect.element(toggle).toHaveAttribute('aria-expanded', 'true')
    await toggle.click()
    await expect.element(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(
      JSON.parse(localStorage.getItem('qualy.ui') ?? '{}').values['workspace-rail-folded'],
    ).toBe(true)
  })

  it('opens folded for a reader who folded it before, and unfolds on a press', async () => {
    await page.viewport(1280, 800)
    await mount({ 'workspace-rail-folded': true })
    const toggle = page.getByRole('button', { name: '收起或展开侧边栏' })
    await expect.element(toggle).toHaveAttribute('aria-expanded', 'false')
    // the same entries in the same order either way, and the key that did it
    // still under the finger
    const names = () =>
      page
        .getByTestId('workspace-rail')
        .getByRole('link')
        .elements()
        .map((one) => one.textContent)
    const folded = names()
    expect(folded.length).toBeGreaterThan(1)
    await toggle.click()
    await expect.element(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(names()).toEqual(folded)
    expect(document.activeElement).toBe(toggle.element())
    expect(
      JSON.parse(localStorage.getItem('qualy.ui') ?? '{}').values['workspace-rail-folded'],
    ).toBe(false)
  })

  // The entries are the same ones in both shapes, and are seen to go over from
  // where they were: a rail that went blank and came back was another rail.
  it('takes every icon and name over to its other place as it is pressed', async () => {
    await page.viewport(1280, 800)
    await commands.emulateMedia({ reducedMotion: 'no-preference' })
    try {
      await mount()
      const toggle = page.getByRole('button', { name: '收起或展开侧边栏' })
      await expect.element(toggle).toBeEnabled()
      const entry = page.getByTestId('workspace-rail').getByRole('link', { name: '阶段安排' })
      const kept = entry.element()
      const parts = () => [...kept.querySelectorAll('[data-rail-part]')]
      const icon = () => parts()[0]!.getBoundingClientRect()
      const stood = icon()
      ;(toggle.element() as HTMLElement).click()
      const going = () => parts()[0]!.getAnimations()
      await expect.poll(() => going().length).toBe(1)
      expect(entry.element()).toBe(kept)
      // its way begins where it was seen last, and ends in its other place
      going()[0]!.pause()
      going()[0]!.currentTime = 0
      expect(icon().top + icon().height / 2).toBeCloseTo(stood.top + stood.height / 2, 0)
      expect(parts()[1]!.getAnimations()).toHaveLength(1)
      going()[0]!.finish()
      await expect.poll(() => Math.abs(icon().top - stood.top)).toBeGreaterThan(4)
    } finally {
      await commands.emulateMedia({ reducedMotion: 'reduce' })
    }
  })

  it('has the key that folds it in line with the icons over it, and on its way as well', async () => {
    await page.viewport(1280, 800)
    await commands.emulateMedia({ reducedMotion: 'no-preference' })
    try {
      await mount()
      const toggle = page.getByRole('button', { name: '收起或展开侧边栏' })
      await expect.element(toggle).toBeEnabled()
      const entry = page.getByTestId('workspace-rail').getByRole('link', { name: '阶段安排' })
      const middle = (thing: Element) => {
        const { left, width } = thing.getBoundingClientRect()
        return left + width / 2
      }
      const sign = () => toggle.element().querySelector('svg')!
      const column = () => middle(entry.element().querySelector('[data-rail-part]')!)
      const [open, key] = [column(), toggle.element().getBoundingClientRect()]
      expect(middle(sign())).toBeCloseTo(open, 0)
      ;(toggle.element() as HTMLElement).click()
      await expect.poll(() => sign().getAnimations().length).toBe(1)
      for (const one of document.getAnimations()) one.finish()
      await expect.poll(column).toBeGreaterThan(open + 4)
      expect(middle(sign())).toBeCloseTo(column(), 0)
      // and whoever pressed it on its sign has it under the pointer still
      const now = toggle.element().getBoundingClientRect()
      expect(middle(sign())).toBeLessThan(key.right)
      expect(open).toBeGreaterThan(now.left)
    } finally {
      await commands.emulateMedia({ reducedMotion: 'reduce' })
    }
  })

  // Under their icons the names take more height than beside them: in a low
  // window the open entry would be out of sight for having folded the rail.
  it.for(['reduce', 'no-preference'] as const)(
    'has the page that is open in sight, folded and unfolded again (%s)',
    async (reducedMotion) => {
      await page.viewport(1280, 560)
      await commands.emulateMedia({ reducedMotion })
      try {
        const view = settledManifest()
        const rail = view.collections['workspace-shell/navigation']
        await mount(
          {},
          {
            ...view,
            collections: {
              ...view.collections,
              'workspace-shell/navigation': [
                ...Array.from({ length: 8 }, (_, at) => ({
                  ...rail[0]!,
                  id: `rail/before-${String(at)}`,
                  label: text(`前${String(at + 1)}项`),
                  target: {
                    kind: 'page' as const,
                    pageId: `test/before-${String(at)}`,
                    path: `/assessment/batches/:batchId/before-${String(at)}`,
                  },
                  order: at,
                })),
                ...rail,
              ],
            },
          },
        )
        const toggle = page.getByRole('button', { name: '收起或展开侧边栏' })
        await expect.element(toggle).toBeEnabled()
        const list = page.getByTestId('rail-entries').element()
        const open = page.getByTestId('workspace-rail').getByRole('link', { name: '阶段安排' })
        const seen = () => {
          const [room, one] = [list.getBoundingClientRect(), open.element().getBoundingClientRect()]
          return one.top >= room.top && one.bottom <= room.bottom
        }
        await expect.poll(seen).toBe(true)
        expect(list.scrollHeight).toBe(list.clientHeight)
        ;(toggle.element() as HTMLElement).click()
        await expect.element(toggle).toHaveAttribute('aria-expanded', 'false')
        await expect.poll(() => list.scrollTop).toBeGreaterThan(40)
        await expect.poll(seen).toBe(true)
        ;(toggle.element() as HTMLElement).click()
        await expect.element(toggle).toHaveAttribute('aria-expanded', 'true')
        await expect.poll(seen).toBe(true)
      } finally {
        await commands.emulateMedia({ reducedMotion: 'reduce' })
        await page.viewport(1280, 800)
      }
    },
  )

  // Folding takes the width, not the words: every section keeps its name,
  // under its icon.
  it('keeps every section by name while folded', async () => {
    await page.viewport(1280, 800)
    await mount({ 'workspace-rail-folded': true })
    const rail = page.getByTestId('workspace-rail')
    const entry = rail.getByRole('link', { name: '阶段安排' })
    await expect.element(entry).toBeInTheDocument()
    expect(entry.element().closest('[inert]')).toBeNull()
    expect(entry.element().closest('[aria-hidden="true"]')).toBeNull()
    await expect.poll(() => rail.element().getBoundingClientRect().width).toBe(88)
    const word = entry.getByText('阶段安排')
    await expect.element(word).toBeVisible()
    const under = word.element().getBoundingClientRect()
    const column = rail.element().getBoundingClientRect()
    expect(under.left).toBeGreaterThanOrEqual(column.left)
    expect(under.right).toBeLessThanOrEqual(column.right)
    // the toggle stands at the rail's foot, below every entry
    const toggle = page.getByRole('button', { name: '收起或展开侧边栏' }).element()
    expect(toggle.getBoundingClientRect().top).toBeGreaterThan(
      entry.element().getBoundingClientRect().bottom,
    )
  })

  // Between a hand's width and a full desk the rail stands folded of itself,
  // whatever the reader last chose, and there is nothing to fold.
  it('stands folded on a window too narrow for all of it', async () => {
    await page.viewport(1180, 800)
    try {
      await mount()
      const rail = page.getByTestId('workspace-rail')
      await expect.element(rail.getByRole('link', { name: '阶段安排' })).toBeInTheDocument()
      await expect.poll(() => rail.element().getBoundingClientRect().width).toBe(88)
      // nothing to fold: the control is not drawn at this width
      await expect
        .poll(() => page.getByRole('button', { name: '收起或展开侧边栏' }).elements().length)
        .toBe(0)
    } finally {
      await page.viewport(1280, 800)
    }
  })
})

describe('a screen that fills the room', () => {
  // A workbench scrolls inside itself, so the shell never scrolls around it:
  // the strip held down the right for a scrollbar - there so pages do not
  // shift sideways from one to the next - is an empty band beside one.
  function Filling() {
    const [holding, setHolding] = useState(true)
    const [covering, setCovering] = useState(false)
    return (
      <div data-testid="filling" data-holding={holding}>
        {holding && <ScreenFill cover={covering && 'phone'} />}
        <button type="button" onClick={() => setCovering(!covering)}>
          toggle cover
        </button>
        <button type="button" onClick={() => setHolding(false)}>
          let go
        </button>
      </div>
    )
  }
  const gutterOf = () => stripOf(document.querySelector('main')!)
  const filling = (shellElement: ReactNode, path: string, route: string, shown: unknown) =>
    renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(shown) } }),
      route,
      children: (
        <Routes>
          <Route element={shellElement}>
            <Route path={path} element={<Filling />} />
          </Route>
        </Routes>
      ),
    })

  it('runs the open workbench to the window’s edge in a workspace, and holds the strip again after', async () => {
    await page.viewport(1280, 800)
    await filling(
      <WorkspaceShell />,
      '/assessment/batches/:batchId/phases',
      `/assessment/batches/${BATCH_ID}/phases`,
      settledManifest(),
    )
    await expect.element(page.getByTestId('filling')).toBeVisible()
    await expect.poll(gutterOf).toBe(0)
    // the rail is still the way around the batch
    await expect.element(page.getByRole('link', { name: '阶段安排' })).toBeVisible()
    await page.getByRole('button', { name: 'let go' }).click()
    await expect.poll(gutterOf).toBeGreaterThan(0)
  })

  // A task gone through from end to end has the window to itself, at every
  // width, and brings its own way back; the shell stands down without being
  // taken apart, so leaving it finds the rail as it was.
  it.each([1280, 900, 390])(
    'gives the whole window to a screen that asks for it, at %i px',
    async (width) => {
      function Covering() {
        const [covering, setCovering] = useState(true)
        return (
          <div data-testid="covering" style={{ flexGrow: 1 }}>
            <ScreenFill cover={covering} />
            {covering && <ScreenFoot holding />}
            <button type="button" onClick={() => setCovering(false)}>
              let go
            </button>
          </div>
        )
      }
      await page.viewport(width, 800)
      try {
        await renderScreen({
          client: fakeClient({ app: { getManifest: () => Effect.succeed(settledManifest()) } }),
          route: `/assessment/batches/${BATCH_ID}/phases`,
          children: (
            <Routes>
              <Route element={<WorkspaceShell />}>
                <Route path="/assessment/batches/:batchId/phases" element={<Covering />} />
              </Route>
            </Routes>
          ),
        })
        const screen = page.getByTestId('covering')
        await expect.element(screen).toBeVisible()
        const box = () => screen.element().getBoundingClientRect()
        await expect
          .poll(() => [box().left, box().top, box().width, box().height])
          .toEqual([0, 0, width, 800])
        await page.getByRole('button', { name: 'let go' }).click()
        await expect.poll(() => box().height).toBeLessThan(800)
      } finally {
        await page.viewport(1280, 800)
      }
    },
  )

  it('does the same in the application shell', async () => {
    await page.viewport(1280, 800)
    await filling(<AppShell />, '/organization/users', '/organization/users', manifest())
    await expect.element(page.getByTestId('filling')).toBeVisible()
    await expect.poll(gutterOf).toBe(0)
    await page.getByRole('button', { name: 'let go' }).click()
    await expect.poll(gutterOf).toBeGreaterThan(0)
  })

  it('gives a tool a phone’s whole window where it asks for it, and nothing wider', async () => {
    await page.viewport(390, 844)
    await filling(<AppShell />, '/organization/users', '/organization/users', manifest())
    const screen = page.getByTestId('filling')
    await expect.element(screen).toBeVisible()
    const head = document.querySelector<HTMLElement>('[data-shell-head]')!
    const main = page.getByRole('main').element()
    const foot = page.getByTestId('bottom-bar')
    const check = async (covered: boolean, phone: boolean) => {
      await vi.waitFor(() => {
        const height = head.getBoundingClientRect().height
        if (covered) expect(height).toBe(0)
        else expect(height).toBeGreaterThan(0)
        const { scrollPaddingTop, marginTop, marginBottom } = getComputedStyle(main)
        // the page goes up under the bar of a desk; in the hand it is held
        // between the bars, and what scrolls ends where they begin
        expect(Number.parseFloat(phone ? marginTop : scrollPaddingTop)).toBeCloseTo(height, 0)
        expect(Number.parseFloat(phone ? scrollPaddingTop : marginTop)).toBe(0)
        if (covered || !phone) expect(Number.parseFloat(marginBottom)).toBe(0)
        else expect(Number.parseFloat(marginBottom)).toBeGreaterThan(0)
      })
      if (phone && !covered) await expect.element(foot).toBeVisible()
      else await expect.element(foot).not.toBeVisible()
    }
    const toggle = page.getByRole('button', { name: 'toggle cover' })
    await check(false, true)
    await toggle.click()
    await check(true, true)
    expect(screen.element().getBoundingClientRect().top).toBeCloseTo(0, 0)
    await page.viewport(900, 700)
    await check(false, false)
    await page.viewport(390, 844)
    await check(true, true)
    await page.getByRole('button', { name: 'let go' }).click()
    await check(false, true)
    await page.viewport(1280, 800)
  })

  it('stands the sections down for a screen with a column of its own, paper and all', async () => {
    function Own() {
      const [own, setOwn] = useState(true)
      return (
        <div data-testid="own" data-screen-aside={own ? '' : undefined} style={{ flexGrow: 1 }}>
          <button type="button" onClick={() => setOwn(false)}>
            let go
          </button>
        </div>
      )
    }
    await page.viewport(1280, 800)
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(manifest()) } }),
      route: '/organization/users',
      children: (
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/organization/users" element={<Own />} />
          </Route>
        </Routes>
      ),
    })
    const own = page.getByTestId('own')
    await expect.element(own).toBeVisible()
    await expect.element(page.getByTestId('side-nav')).not.toBeVisible()
    await expect.poll(() => own.element().getBoundingClientRect().left).toBe(0)
    await page.getByRole('button', { name: 'let go' }).click()
    await expect.element(page.getByTestId('side-nav')).toBeVisible()
    await expect.poll(() => own.element().getBoundingClientRect().left).toBeGreaterThan(200)
  })

  it('has the strip gone before the first frame a workbench is opened in can be drawn', async () => {
    // Opened the way a reader opens it - a link, a route change the router
    // makes in a transition - and measured as soon as the commit that
    // brings it has finished, which is as early as the browser may paint
    // it. A claim made later than that, in a passive effect, lands after a
    // frame the browser was free to draw: the whole screen stepping
    // sideways by a scrollbar's width.
    const frames: number[] = []
    function Arriving() {
      useLayoutEffect(() => {
        let here = true
        queueMicrotask(() => {
          // put up once more as the test ends, and gone before it could be measured
          if (here) frames.push(gutterOf())
        })
        return () => {
          here = false
        }
      }, [])
      return (
        <div data-testid="arrived">
          <ScreenFill />
        </div>
      )
    }
    await page.viewport(1280, 800)
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(settledManifest()) } }),
      route: `/assessment/batches/${BATCH_ID}/phases`,
      children: (
        <Routes>
          <Route element={<WorkspaceShell />}>
            <Route
              path="/assessment/batches/:batchId/phases"
              element={<Link to={`/assessment/batches/${BATCH_ID}/entries`}>open the bench</Link>}
            />
            <Route path="/assessment/batches/:batchId/entries" element={<Arriving />} />
          </Route>
        </Routes>
      ),
    })
    await expect.poll(gutterOf).toBeGreaterThan(0)
    await page.getByRole('link', { name: 'open the bench' }).click()
    await expect.element(page.getByTestId('arrived')).toBeInTheDocument()
    await expect.poll(() => frames.length).toBeGreaterThan(0)
    expect(frames[0]).toBe(0)
  })

  it('stands the shell’s foot down before the first frame of a screen with its own bar', async () => {
    // The same timing for the foot of a phone: a screen that ends in a bar
    // of its own must never be drawn, even once, under the shell's.
    const frames: boolean[] = []
    function Footed() {
      useLayoutEffect(() => {
        queueMicrotask(() => {
          const bar = document.querySelector('[data-testid="bottom-bar"]')
          frames.push(bar !== null && getComputedStyle(bar).display !== 'none')
        })
      }, [])
      return (
        <div data-testid="footed">
          <ScreenFoot holding />
        </div>
      )
    }
    await page.viewport(390, 844)
    try {
      await renderScreen({
        client: fakeClient({ app: { getManifest: () => Effect.succeed(settledManifest()) } }),
        route: `/assessment/batches/${BATCH_ID}/phases`,
        children: (
          <Routes>
            <Route element={<WorkspaceShell />}>
              <Route
                path="/assessment/batches/:batchId/phases"
                element={<Link to={`/assessment/batches/${BATCH_ID}/entries`}>open the bench</Link>}
              />
              <Route path="/assessment/batches/:batchId/entries" element={<Footed />} />
            </Route>
          </Routes>
        ),
      })
      await expect.element(page.getByTestId('bottom-bar')).toBeInTheDocument()
      await page.getByRole('link', { name: 'open the bench' }).click()
      await expect.element(page.getByTestId('footed')).toBeInTheDocument()
      await expect.poll(() => frames.length).toBeGreaterThan(0)
      expect(frames[0]).toBe(false)
    } finally {
      await page.viewport(1280, 800)
    }
  })
})

describe('a shell whose record is gone', () => {
  // Whoever fills the band reads the record and says when it is not there,
  // handing over what to show instead; the shell folds away everything
  // bound to the record and keeps the product's own bar as the way out.
  // The probe below does what the owner of rounds does with the answer to
  // "which is this" - the shell knows nothing about rounds.
  const answers = { record: (): Promise<{ name: string }> => Promise.resolve({ name: '春季综测' }) }
  const asked = vi.fn()

  function Owner({ missing }: { missing: string }) {
    const { recordId } = usePageRouteParams('recordId')
    const describe = useLoadFailure()
    const addressable = isRecordId(recordId)
    const record = useQuery({
      queryKey: ['shell-subject', recordId],
      queryFn: () => {
        asked()
        return answers.record()
      },
      enabled: addressable,
      retry: false,
    })
    const failure = addressable
      ? describe.subject(record, { missing: [missing] })
      : describe.missing()
    return (
      <div data-testid="subject-owner">
        {record.data?.name}
        {failure !== null && (
          <SubjectAbsence>
            <LoadFailure
              failure={failure}
              onRetry={() => void record.refetch()}
              retrying={record.isFetching}
              back={{ page: 'auth/users', label: '回到名单' }}
            />
          </SubjectAbsence>
        )}
      </div>
    )
  }
  const OwnerOfBatches = lazy(() =>
    Promise.resolve({ default: () => <Owner missing="BATCH_NOT_FOUND" /> }),
  )
  const batchAt = (route: string) =>
    renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...settledManifest(),
              pages: [{ id: 'auth/users', path: '/organization/users', layout: 'app-shell/v1' }],
              slots: { 'workspace-shell/context': [{ id: 'probe/owner', order: 0 }] },
            }),
        },
      }),
      registry: { slots: { 'workspace-shell/context': { 'probe/owner': OwnerOfBatches } } },
      route,
      children: (
        <Routes>
          <Route element={<WorkspaceShell />}>
            <Route
              path="/assessment/batches/:recordId/phases"
              element={<div data-testid="section-page">section</div>}
            />
          </Route>
        </Routes>
      ),
    })
  const stateOf = () =>
    page
      .getByTestId('subject-absence')
      .element()
      .querySelector('[data-state]')
      ?.getAttribute('data-state')

  it('says so where the page would be, with the way out and no other try', async () => {
    await page.viewport(1280, 800)
    answers.record = () => Promise.reject(apiError('BATCH_NOT_FOUND'))
    await batchAt(`/assessment/batches/${BATCH_ID}/phases`)
    await expect.element(page.getByTestId('subject-absence')).toBeVisible()
    expect(stateOf()).toBe('missing')
    // whoever reads the record is still there, to read it again
    expect(page.getByTestId('subject-owner').elements()).toHaveLength(1)
    // what another try cannot change offers none, and the way back instead
    expect(page.getByRole('button', { name: '重试' }).elements()).toHaveLength(0)
    await expect
      .element(page.getByRole('link', { name: '回到名单' }))
      .toHaveAttribute('href', '/organization/users')
    // and a reader who cannot see it is taken to what happened
    const heading = page.getByRole('heading', { level: 1 })
    await vi.waitFor(() => expect(document.activeElement).toBe(heading.element()))
  })

  it('knows an address that names nobody without asking the server', async () => {
    await page.viewport(1280, 800)
    asked.mockClear()
    await batchAt('/assessment/batches/not-an-id/phases')
    await expect.element(page.getByTestId('subject-absence')).toBeVisible()
    expect(stateOf()).toBe('missing')
    expect(asked).not.toHaveBeenCalled()
  })

  it('unfolds once another try finds the record', async () => {
    await page.viewport(1280, 800)
    answers.record = () => Promise.reject(apiError('SERVICE_UNAVAILABLE'))
    await batchAt(`/assessment/batches/${BATCH_ID}/phases`)
    await expect.element(page.getByTestId('subject-absence')).toBeVisible()
    expect(stateOf()).toBe('unavailable')
    answers.record = () => Promise.resolve({ name: '春季综测' })
    await page.getByRole('button', { name: '重试' }).click()
    await expect.element(page.getByTestId('section-page')).toBeVisible()
    await expect.element(page.getByTestId('workspace-rail')).not.toHaveAttribute('data-folded')
    expect(page.getByTestId('subject-absence').elements()).toHaveLength(0)
  })

  it('takes a workspace’s rail away on a desk, with no outline left waiting for it', async () => {
    await page.viewport(1280, 800)
    answers.record = () => Promise.reject(apiError('BATCH_NOT_FOUND'))
    await batchAt(`/assessment/batches/${BATCH_ID}/phases`)
    await expect.element(page.getByTestId('subject-absence')).toBeVisible()
    expect(page.getByTestId('rail-entries').elements()).toHaveLength(0)
    await expect.element(page.getByTestId('workspace-rail')).toHaveAttribute('data-folded', 'true')
    expect(page.getByTestId('rail-bones').elements()).toHaveLength(0)
    expect(page.getByTestId('section-page').elements()).toHaveLength(0)
    await expect.element(page.getByRole('link', { name: 'Qualy' })).toBeVisible()
  })

  it('gives a phone the product’s bars back, top and foot, in place of the workspace’s own', async () => {
    await page.viewport(390, 844)
    try {
      answers.record = () => Promise.reject(apiError('BATCH_NOT_FOUND'))
      await batchAt(`/assessment/batches/${BATCH_ID}/phases`)
      await expect.element(page.getByTestId('subject-absence')).toBeVisible()
      // the head the batch owned on a phone gives way to the product's
      await expect.element(page.getByRole('link', { name: 'Qualy' })).toBeVisible()
      // and the foot carries the applications, not the sections of nothing
      const foot = page.getByTestId('bottom-bar')
      await expect.element(foot.getByRole('link', { name: '组织与权限' })).toBeVisible()
      expect(foot.getByRole('link', { name: '阶段安排' }).elements()).toHaveLength(0)
    } finally {
      await page.viewport(1280, 800)
    }
  })
})
