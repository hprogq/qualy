import { type ReactNode, useLayoutEffect } from 'react'
import { useLocation, useNavigationType } from 'react-router'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { layoutComponents } from 'virtual:qualy/plugins'
import type { NavigationBadgeContext } from '@qualy/ui-contract'
import {
  ContentsLine,
  FolioBody,
  FolioHead,
  FolioKey,
  FolioPage,
  FolioSheet,
} from '@qualy/ui/folio'
import { PlusIcon } from 'lucide-react'
import { LinkIntent, ScreenFill, usePageQueryState, useWayBack } from '@qualy/web-runtime'
import { ApplicationFront } from '@qualy/web-runtime/application-front'
import { emptyManifest, fakeClient, renderScreen } from './support/harness.tsx'

// The pages of an application in the hand: the first of them lists the others, and
// every other has the way back to what it was opened from in its first line. A desk
// has the list beside the page, and sees nothing of this.

const AppShell = (await layoutComponents['app-shell/v1']!()).default

const entry = (id: string, label: string, group: string, order: number) => ({
  id: `${id}/nav`,
  label,
  target: { kind: 'page', pageId: id, path: `/organization/${id.split('/')[1]!}` },
  icon: 'users',
  group,
  order,
})
const manifest = (entries = 3, home: object = { home: '/organization' }) => ({
  ...emptyManifest(),
  viewer: 'authenticated' as const,
  pages: ['tree', 'users', 'roles'].map((name) => ({
    id: `test/${name}`,
    path: `/organization/${name}`,
    layout: 'app-shell/v1',
  })),
  collections: {
    'app-shell/navigation-groups': [
      { id: 'app/rounds', label: '测评', order: 10, icon: 'list-checks' },
      { id: 'app/organization', label: '组织与权限', order: 40, icon: 'users', ...home },
      { id: 'app/structure', label: '组织', order: 10, parent: 'app/organization' },
      { id: 'app/people', label: '用户与权限', order: 20, parent: 'app/organization' },
    ],
    'app-shell/navigation-primary': [
      {
        id: 'rounds/nav',
        label: '全部测评',
        target: { kind: 'page', pageId: 'test/rounds', path: '/rounds' },
        group: 'app/rounds',
        order: 10,
      },
      ...[
        entry('test/tree', '组织结构', 'app/structure', 10),
        entry('test/users', '用户', 'app/people', 20),
        entry('test/roles', '角色', 'app/people', 30),
      ].slice(0, entries),
    ],
  },
  slots: { 'app-front/navigation-figure': [{ id: 'test/figures', order: 0 }] },
})

function Figures({ context }: { context: NavigationBadgeContext }) {
  return context.navigationId === 'test/users/nav' ? <>1,208</> : null
}

/** what the history has gone through, by how each address came */
const came: string[] = []
function Steps() {
  const { pathname, search } = useLocation()
  const how = useNavigationType()
  useLayoutEffect(() => {
    const step = `${how} ${pathname}${search}`
    if (came.at(-1) !== step) came.push(step)
  }, [how, pathname, search])
  return <LinkIntent />
}

/** a page that begins with its list, as those of the organization do */
function Roles() {
  const [role, setRole] = usePageQueryState('role', '', { history: 'push' })
  const back = useWayBack({ page: 'test/roles', by: ['role'], label: '返回角色' })
  const line = (id: string) => (
    <button key={id} type="button" onClick={() => setRole(id)}>
      open {id}
    </button>
  )
  return (
    <>
      <ScreenFill />
      <FolioPage
        title="角色"
        opened={role}
        back={back}
        lines={<ContentsLine id="tutor" name="tutor" chosen={false} onPick={() => {}} />}
      >
        <FolioSheet>
          <FolioHead
            page="角色"
            title={role === '' ? '全部角色' : role}
            within={role === '' ? '' : '软件学院'}
            handKeys={role === '' && <FolioKey label="变更记录" onClick={() => {}} />}
            keys={<FolioKey icon={PlusIcon} label="新建角色" />}
          />
          <FolioBody>
            {['tutor', 'lead'].filter((id) => id !== role).map(line)}
            {role === '' && <div style={{ height: 600 }} />}
          </FolioBody>
        </FolioSheet>
      </FolioPage>
    </>
  )
}

const plain = (name: string): ReactNode => <h1>{name}</h1>

const open = (route: string, over = manifest()) => {
  came.length = 0
  return renderScreen({
    client: fakeClient({ app: { getManifest: over } }),
    registry: { slots: { 'app-front/navigation-figure': { 'test/figures': Figures } } },
    routes: [
      {
        path: '/organization',
        element: (
          <>
            <Steps />
            <AppShell />
          </>
        ),
        children: [
          { element: <ApplicationFront application="app/organization" /> },
          { path: 'tree', element: plain('the tree') },
          { path: 'users', element: plain('the users') },
          { path: 'roles', element: <Roles /> },
        ],
      },
      { path: '/rounds', element: plain('the rounds') },
    ],
    route,
  })
}

const heading = (name: string) => page.getByRole('heading', { level: 1, name })
const link = (name: string | RegExp) => page.getByRole('link', { name })
const bar = () => page.getByTestId('bottom-bar')

beforeEach(() => page.viewport(390, 844))
afterEach(() => page.viewport(1280, 800))

describe('the first page of an application in the hand', () => {
  it('lists what is filed under it by its parts, with what each has to say for itself', async () => {
    await open('/organization')
    await expect.element(heading('组织与权限')).toBeVisible()
    const people = page.getByRole('navigation', { name: '用户与权限' })
    await expect
      .element(people.getByRole('link', { name: /^用户/ }))
      .toMatchTextContent('用户1,208')
    await expect.element(people.getByRole('link', { name: '角色' })).toBeVisible()
    await expect
      .element(page.getByRole('navigation', { name: '组织', exact: true }).getByRole('link'))
      .toHaveAttribute('href', '/organization/tree')
    // a row can be hit by a thumb, and nothing sticks out of the window
    for (const row of people.getByRole('link').elements())
      expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    expect(document.documentElement.scrollWidth).toBe(390)
    // under nothing: the product's own head is over it
    expect(document.querySelector('[data-shell-head]')!.checkVisibility()).toBe(true)
  })

  it('is where the bar at the foot leads, and not the row at the head of a desk', async () => {
    await open('/organization')
    await expect
      .element(bar().getByRole('link', { name: '组织与权限' }))
      .toHaveAttribute('href', '/organization')
    await page.viewport(1280, 800)
    await expect.element(link('组织与权限')).toHaveAttribute('href', '/organization/tree')
  })

  it('leads a desk on to the first of the pages, and leaves no step behind', async () => {
    await page.viewport(1280, 800)
    await open('/organization')
    await expect.element(heading('the tree')).toBeVisible()
    expect(came.at(-1)).toBe('REPLACE /organization/tree')
  })

  it('leads on whoever may see one page of it and no more', async () => {
    await open('/organization', manifest(1))
    await expect.element(heading('the tree')).toBeVisible()
    // which then is the application, and is under nothing
    expect(link(/^返回/).elements()).toHaveLength(0)
    await expect
      .element(bar().getByRole('link', { name: '组织与权限' }))
      .toHaveAttribute('href', '/organization/tree')
  })
})

describe('the way back from page to page in the hand', () => {
  it('takes the steps back that were taken forward', async () => {
    await open('/organization')
    await link('角色').click()
    await expect.element(heading('角色')).toBeVisible()
    expect(document.querySelector('[data-shell-head]')!.checkVisibility()).toBe(false)
    await page.getByRole('button', { name: 'open tutor' }).click()
    await expect.element(heading('tutor')).toBeVisible()
    // where it belongs is said under its name
    expect(document.querySelector('[data-slot="folio-under"]')!.textContent).toContain('软件学院')
    await link('返回角色').click()
    await expect.element(heading('角色')).toBeVisible()
    await link('返回组织与权限').click()
    await expect.element(heading('组织与权限')).toBeVisible()
    expect(came).toEqual([
      'POP /organization',
      'PUSH /organization/roles',
      'PUSH /organization/roles?role=tutor',
      'POP /organization/roles',
      'POP /organization',
    ])
  })

  it('leads to the list where a page was opened by its address, and takes its place', async () => {
    await open('/organization/roles?role=lead')
    await expect.element(heading('lead')).toBeVisible()
    await link('返回角色').click()
    await expect.element(heading('角色')).toBeVisible()
    await link('返回组织与权限').click()
    await expect.element(heading('组织与权限')).toBeVisible()
    expect(came).toEqual([
      'POP /organization/roles?role=lead',
      'REPLACE /organization/roles',
      'REPLACE /organization',
    ])
  })

  it('goes to the list, and not to whatever else was open before', async () => {
    await open('/organization/roles')
    await page.getByRole('button', { name: 'open lead' }).click()
    await expect.element(heading('lead')).toBeVisible()
    // from one of them to another, as a link inside a page leads
    await page.getByRole('button', { name: 'open tutor' }).click()
    await expect.element(heading('tutor')).toBeVisible()
    await link('返回角色').click()
    await expect.element(heading('角色')).toBeVisible()
    expect(came.at(-1)).toBe('REPLACE /organization/roles')
  })

  it('has what may be done at the end of the first line, and moves nothing down for it', async () => {
    await open('/organization/roles')
    const line = document.querySelector('[data-slot="folio-under"]')!
    const [log, add] = ['变更记录', '新建角色'].map((name) =>
      page.getByRole('button', { name }).element(),
    )
    await expect.element(page.getByRole('button', { name: '新建角色' })).toBeVisible()
    expect([line.contains(log!), line.contains(add!)]).toEqual([true, true])
    expect(log!.getBoundingClientRect().right).toBeLessThanOrEqual(
      add!.getBoundingClientRect().left,
    )
    // the page begins right under it
    const first = page.getByRole('button', { name: 'open tutor' }).element()
    expect(first.getBoundingClientRect().top - line.getBoundingClientRect().bottom).toBeLessThan(24)
    // a desk says them in words, over the page
    await page.viewport(1280, 800)
    await expect
      .element(page.getByRole('button', { name: '新建角色' }))
      .toMatchTextContent('新建角色')
    expect(page.getByRole('button', { name: '变更记录' }).elements()).toHaveLength(0)
  })
})

describe('a window shorter than what is on it', () => {
  const sheet = () => document.querySelector<HTMLElement>('[data-slot="folio-scroll"]')!
  beforeEach(() => page.viewport(390, 420))

  it('is scrolled through down to the last of the pages', async () => {
    await open('/organization')
    await expect.element(heading('组织与权限')).toBeVisible()
    expect(sheet().scrollHeight).toBeGreaterThan(sheet().clientHeight)
    sheet().scrollTop = sheet().scrollHeight
    const last = link('角色').element().getBoundingClientRect()
    expect(last.bottom).toBeLessThan(bar().element().getBoundingClientRect().top)
  })

  it('is found where it was left, on the way back from another page and from one of its own', async () => {
    await open('/organization')
    await expect.element(heading('组织与权限')).toBeVisible()
    const far = sheet().scrollHeight - sheet().clientHeight
    expect(far).toBeGreaterThan(20)
    sheet().scrollTop = far
    // heard of before the next page is asked for, as a reader's own scrolling is
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    link('角色')
      .element()
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await expect.element(heading('角色')).toBeVisible()
    expect(sheet().scrollTop).toBe(0)

    const down = sheet().scrollHeight - sheet().clientHeight
    expect(down).toBeGreaterThan(20)
    sheet().scrollTop = down
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    page
      .getByRole('button', { name: 'open tutor' })
      .element()
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await expect.element(heading('tutor')).toBeVisible()
    expect(sheet().scrollTop).toBe(0)
    await link('返回角色').click()
    await expect.element(heading('角色')).toBeVisible()
    await expect.poll(() => sheet().scrollTop).toBe(down)
    await link('返回组织与权限').click()
    await expect.element(heading('组织与权限')).toBeVisible()
    await expect.poll(() => sheet().scrollTop).toBe(far)
  })
})

describe('an application that has no first page', () => {
  it('has its pages in a row over the page', async () => {
    await open('/organization/users', manifest(3, {}))
    await expect.element(heading('the users')).toBeVisible()
    expect(link(/^返回/).elements()).toHaveLength(0)
    await expect.element(link('组织结构')).toBeVisible()
    await expect.element(link('角色')).toBeVisible()
  })
})
