import BatchOverviewPage from '../src/client/BatchOverviewPage.tsx'
import BatchSettingsPage from '../src/client/BatchSettingsPage.tsx'
import MyEntriesPage from '../src/client/entry/MyEntriesPage.tsx'
import WorkspaceShell from '@qualy/plugin-layout-default/client/WorkspaceShell'
import { lazy, type ReactNode } from 'react'
import { Link, Route, Routes, useNavigate } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '@qualy/plugin-assessment/client/api'
import { settings } from './support/batch-pages.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

/**
 * The elements a reader sees at this width. The shell draws its rail for a
 * wide window and for a phone and its stylesheet shows one, so a server that
 * cannot measure the window draws the right one; the other is in the
 * document, not on screen.
 */
const shown = <E extends Element = Element>(selector: string): E[] =>
  [...document.querySelectorAll<E>(selector)].filter(
    (element) => element.getClientRects().length > 0,
  )

// The workspace around one batch, when the batch is not there for the reader
// and when a screen of it is not theirs (§32.96); and what the front page asks
// of whoever administers it, with the dots beside the rail entries it points
// at (§32.97). Mounted inside the real workspace shell wherever what is being
// asserted is the shell folding or the rail, because half of it lives there.

type BatchDto = ApiResult<typeof assessmentApi, 'assessment', 'getBatch'>['batch']
type Alerts = ApiResult<typeof assessmentApi, 'assessment', 'reviewAlerts'>

const BATCH_ID = '11111111-1111-4111-8111-111111111111'
const NODE_ID = '55555555-5555-4555-8555-555555555555'

const batch = (over: Partial<BatchDto> = {}): BatchDto => ({
  id: BATCH_ID,
  name: '2026 春季综测',
  descriptionMd: null,
  manageable: true,
  reviewReasons: { reject: [], escalate: [] },
  response: null,
  capabilities: {
    personal: false,
    review: false,
    record: false,
    manage: true,
    redetermine: false,
    readAll: false,
  },
  participantCount: 12,
  materialRange: { start: '2026-03-01', end: '2026-09-01' },
  timezone: 'Asia/Shanghai',
  status: 'active',
  configRevision: 0,
  currentPhaseId: null,
  currentPhaseName: null,
  createdAt: '2026-02-01T00:00:00.000Z',
  ...over,
})

const quiet: Alerts = {
  groups: [],
  blocked: { groupPage: 1, groupTotal: 0, pageSize: 20, waiting: 0, units: 0 },
  unreachable: { routes: [], cannotSubmit: 0, cannotAppeal: 0 },
}

/** a round with something stopped in each of the ways an administrator mends */
const stopped: Alerts = {
  groups: [
    {
      nodeId: NODE_ID,
      nodeName: '软件2401',
      unitPath: ['软件学院', '软件2401'],
      roleIds: [],
      roleNames: ['班长', '学习委员'],
      reason: 'no-assignee',
      waiting: 3,
    },
    {
      nodeId: null,
      nodeName: null,
      unitPath: [],
      roleIds: [],
      roleNames: ['辅导员'],
      reason: 'no-assignee',
      waiting: 2,
    },
  ],
  blocked: { groupPage: 1, groupTotal: 2, pageSize: 20, waiting: 5, units: 1 },
  unreachable: {
    routes: [
      {
        itemId: 'item-a',
        itemTitle: '学业成绩',
        route: 'normal',
        participants: 1,
        levelNames: ['班级'],
      },
      {
        itemId: 'item-b',
        itemTitle: '竞赛获奖',
        route: 'escalation',
        participants: 4,
        levelNames: ['年级'],
      },
    ],
    cannotSubmit: 1,
    cannotAppeal: 4,
  },
}

type Stub = (...args: never[]) => unknown

const stubs = (over: Record<string, Stub> = {}): Record<string, Stub> => ({
  getBatch: () => Effect.succeed({ batch: batch() }),
  getBatchSettings: () => Effect.succeed(settings()),
  getTimeline: () => Effect.succeed({ timeline: [] }),
  getMyOverview: () => Effect.succeed({ participant: null, reviewer: null }),
  listMyActivity: () => Effect.succeed({ items: [], nextCursor: null }),
  reviewAlerts: () => Effect.succeed(quiet),
  listParticipantPlacements: () =>
    Effect.succeed({ items: [], nextCursor: null, changedTotal: 0, unavailableTotal: 0 }),
  previewAccessSync: () =>
    Effect.succeed({ items: [], nextCursor: null, pendingTotal: 0, lapsedTotal: 0 }),
  // what a participant's page is made of; asked of nobody who is not one
  listMyEntries: () =>
    Effect.succeed({ entries: [], attention: {}, nextCursor: null, filing: {}, capabilities: {} }),
  listMyCourses: () => Effect.succeed({ courses: [] }),
  getMyResult: () => Effect.succeed({ total: '0', groups: [], lines: [] }),
  listItems: () => Effect.succeed({ items: [], capabilities: { canManage: false } }),
  listScoreGroups: () =>
    Effect.succeed({ groups: [], version: 1, capabilities: { canManage: false } }),
  // the switch in the bar above the rail, which reads the list only when opened
  listBatches: () =>
    Effect.succeed({ items: [], nextCursor: null, total: 0, capabilities: { create: false } }),
  ...over,
})

const text = (value: string) => value
const railEntry = (id: string, pageId: string, path: string, label: string, order: number) => ({
  id,
  label: text(label),
  target: { kind: 'page', pageId, path },
  capability: 'assessment/manage',
  order,
})

const PAGES = [
  { id: 'assessment/batches', path: '/assessment/batches' },
  { id: 'assessment/batch', path: '/assessment/batches/:batchId' },
  { id: 'assessment/batch-items', path: '/assessment/batches/:batchId/items' },
  { id: 'assessment/batch-phases', path: '/assessment/batches/:batchId/phases' },
  { id: 'assessment/batch-results', path: '/assessment/batches/:batchId/results' },
  { id: 'assessment/batch-access', path: '/assessment/batches/:batchId/access' },
  { id: 'assessment/batch-settings', path: '/assessment/batches/:batchId/settings' },
  { id: 'assessment/batch-my-entries', path: '/assessment/batches/:batchId/my-entries' },
  { id: 'assessment/batch-reviews', path: '/assessment/batches/:batchId/reviews' },
].map((entry) => ({ ...entry, layout: 'admin' }))

const manifest = () => ({
  ...emptyManifest(),
  viewer: 'authenticated' as const,
  pages: PAGES,
  collections: {
    'workspace-shell/navigation': [
      railEntry(
        'assessment/batch-phases/rail',
        'assessment/batch-phases',
        '/assessment/batches/:batchId/phases',
        '阶段安排',
        10,
      ),
      railEntry(
        'assessment/batch-items/rail',
        'assessment/batch-items',
        '/assessment/batches/:batchId/items',
        '项目配置',
        15,
      ),
      railEntry(
        'assessment/batch-results/rail',
        'assessment/batch-results',
        '/assessment/batches/:batchId/results',
        '参评名单',
        20,
      ),
      railEntry(
        'assessment/batch-access/rail',
        'assessment/batch-access',
        '/assessment/batches/:batchId/access',
        '人员权限',
        30,
      ),
    ],
  },
  slots: {
    'workspace-shell/context': [{ id: 'assessment/batch-context', order: 0 }],
    'workspace-shell/navigation-badge': [{ id: 'assessment/batch-admin-alerts', order: 0 }],
  },
})

const registry = {
  slots: {
    'workspace-shell/context': {
      'assessment/batch-context': lazy(() => import('../src/client/batch/BatchContextBar.tsx')),
    },
    'workspace-shell/navigation-badge': {
      'assessment/batch-admin-alerts': lazy(
        () => import('../src/client/batch/AdminAlertBadge.tsx'),
      ),
    },
  },
}

/** one section of the batch inside the shell the workspace really has */
const shelled = (
  route: string,
  over: Record<string, Stub> = {},
  section: { path: string; element: ReactNode } = {
    path: '/assessment/batches/:batchId',
    element: <BatchOverviewPage />,
  },
) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(manifest()) },
      assessment: stubs(over),
    }),
    registry,
    route,
    children: (
      <Routes>
        <Route element={<WorkspaceShell />}>
          <Route path={section.path} element={section.element} />
        </Route>
      </Routes>
    ),
  })

/** the state standing where the pages would have been, when the shell folded */
const absence = () => page.getByTestId('subject-absence')
const stateIn = (seat: Element | null) =>
  seat?.querySelector('[data-slot="resource-state"]')?.getAttribute('data-state')

it('shows the clock notice outside the layout once per batch visit', async () => {
  const other = '22222222-2222-4222-8222-222222222222'
  const home = `/assessment/batches/${BATCH_ID}`
  await renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(manifest()) },
      assessment: stubs({
        getBatch: ({ params }: { params: { batchId: string } }) =>
          Effect.succeed({
            batch:
              params.batchId === BATCH_ID
                ? batch({ timezone: 'UTC' })
                : batch({ id: other, name: '同一时区的批次' }),
          }),
      }),
    }),
    registry,
    route: `${home}/settings`,
    children: (
      <>
        <Link to={home}>First batch overview</Link>
        <Link to={`/assessment/batches/${other}`}>Second batch overview</Link>
        <Routes>
          <Route element={<WorkspaceShell />}>
            <Route path="/assessment/batches/:batchId" element={<BatchOverviewPage />} />
            <Route path="/assessment/batches/:batchId/settings" element={<BatchSettingsPage />} />
          </Route>
        </Routes>
      </>
    ),
  })

  const field = page.getByLabelText('批次时区')
  await expect.element(field).toBeVisible()
  const top = field.element().getBoundingClientRect().top
  const notice = page.getByText(
    '本批次的时间按协调世界时（UTC+00:00）显示，可能与你的本地时间不同。',
  )
  await expect.element(notice).toBeVisible()
  const popup = page.getByTestId('batch-zone-notice')
  await expect.element(popup.getByText('批次时区', { exact: true })).toBeVisible()
  const seat = popup.element().closest('[data-sonner-toaster]')
  expect(seat?.getAttribute('data-x-position')).toBe('right')
  expect(seat?.getAttribute('data-y-position')).toBe('bottom')
  expect(field.element().getBoundingClientRect().top).toBe(top)
  await expect.element(notice).not.toBeInTheDocument()
  expect(field.element().getBoundingClientRect().top).toBe(top)

  await page.getByRole('link', { name: 'First batch overview' }).click()
  await expect.element(page.getByTestId('desk-clear')).toBeVisible()
  // Observe past the short opening delay to catch a duplicate on a lateral move.
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(notice.elements()).toHaveLength(0)

  await page.getByRole('link', { name: 'Second batch overview' }).click()
  await expect
    .element(page.getByTestId('batch-context-bar').getByText('同一时区的批次'))
    .toBeVisible()
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(notice.elements()).toHaveLength(0)

  await page.getByRole('link', { name: 'First batch overview' }).click()
  await expect.element(notice).toBeVisible()
  const close = popup.getByRole('button', { name: '关闭', exact: true })
  await expect.element(close).toBeVisible()
  expect(close.element().textContent).toBe('')
  const button = close.element().getBoundingClientRect()
  const card = popup.element().getBoundingClientRect()
  expect(button.top - card.top).toBeLessThan(12)
  expect(card.right - button.right).toBeLessThan(12)
  await close.click()
  await expect.element(notice).not.toBeInTheDocument()
})

describe('a batch that is not there for the reader', () => {
  it('folds the workspace away and says so where the page would be', async () => {
    await page.viewport(1280, 800)
    await shelled(`/assessment/batches/${BATCH_ID}`, {
      getBatch: () => Effect.fail(apiError('ASSESSMENT_BATCH_NOT_FOUND')),
    })
    await expect.element(absence()).toBeVisible()
    expect(stateIn(absence().element())).toBe('missing')
    // nothing bound to the batch stays: no rail, no band naming a section
    // of it, and the band above the rail folded rather than taken down
    expect(page.getByTestId('workspace-rail').elements()).toHaveLength(0)
    expect(page.getByTestId('batch-band').elements()).toHaveLength(0)
    await expect.element(page.getByTestId('shell-context')).toHaveAttribute('data-folded', 'true')
    // what another try cannot change offers none, only the way back
    expect(absence().element().querySelectorAll('button')).toHaveLength(0)
    const back = absence().element().querySelector('a[data-way-back]')
    expect(back?.getAttribute('href')).toBe('/assessment/batches')
    // the reader who cannot see it is taken to what happened
    const heading = absence().getByRole('heading', { level: 1 })
    await vi.waitFor(() => expect(document.activeElement).toBe(heading.element()))
  })

  it('knows an address that names no batch without asking the server', async () => {
    await page.viewport(1280, 800)
    const getBatch = vi.fn(() => Effect.succeed({ batch: batch() }))
    await shelled('/assessment/batches/not-a-batch', { getBatch })
    await expect.element(absence()).toBeVisible()
    expect(stateIn(absence().element())).toBe('missing')
    expect(getBatch).not.toHaveBeenCalled()
  })

  it('offers another try when the batch could not be read, and unfolds once it is', async () => {
    await page.viewport(1280, 800)
    let reachable = false
    await shelled(`/assessment/batches/${BATCH_ID}`, {
      getBatch: () =>
        reachable
          ? Effect.succeed({ batch: batch() })
          : Effect.fail(apiError('SERVICE_UNAVAILABLE')),
    })
    await expect.element(absence()).toBeVisible()
    expect(stateIn(absence().element())).toBe('unavailable')
    reachable = true
    await absence().getByRole('button', { name: '重试' }).click()
    await expect.element(page.getByTestId('desk-clear')).toBeVisible()
    expect(page.getByTestId('subject-absence').elements()).toHaveLength(0)
    await expect.element(page.getByTestId('workspace-rail')).toBeInTheDocument()
  })

  it('draws no band for a section of nothing where no shell folds for it', async () => {
    await page.viewport(1280, 800)
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(manifest()) },
        assessment: stubs({ getBatch: () => Effect.fail(apiError('ASSESSMENT_BATCH_NOT_FOUND')) }),
      }),
      route: `/assessment/batches/${BATCH_ID}`,
      routes: [{ path: '/assessment/batches/:batchId', element: <BatchOverviewPage /> }],
    })
    // the pane itself, not the first page heading to arrive: on a slow
    // machine another one can be drawn before the refusal lands
    const seat = page.getByResourceState()
    await expect.element(seat).toHaveAttribute('data-state', 'missing')
    await expect.element(seat).toHaveAttribute('data-size', 'page')
    // and the page's own heading is the pane's
    expect(seat.element().querySelector('h1')).not.toBeNull()
    expect(page.getByTestId('batch-band').elements()).toHaveLength(0)
  })
})

describe('a screen of the batch that is not for the reader', () => {
  it('tells somebody not on the roster so on their own filings, and asks for none', async () => {
    await page.viewport(1280, 800)
    const listMyEntries = vi.fn(() => Effect.succeed({ items: [], nextCursor: null }))
    await shelled(
      `/assessment/batches/${BATCH_ID}/my-entries`,
      { listMyEntries },
      { path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> },
    )
    const answer = page.getByTestId('batch-standing-missing')
    await expect.element(answer).toBeVisible()
    await expect.element(answer).toHaveAttribute('data-requires', 'personal')
    // one pane's answer inside a workspace that is still there, with the way
    // to the round's front page rather than a retry
    const state = answer.element().querySelector('[data-slot="resource-state"]')
    expect(state?.getAttribute('data-state')).toBe('denied')
    expect(state?.getAttribute('data-size')).toBe('section')
    expect(answer.element().querySelectorAll('button')).toHaveLength(0)
    expect(answer.element().querySelector('a[data-way-back]')?.getAttribute('href')).toBe(
      `/assessment/batches/${BATCH_ID}`,
    )
    await expect.element(page.getByTestId('workspace-rail')).toBeInTheDocument()
    expect(listMyEntries).not.toHaveBeenCalled()
  })

  it('tells somebody who does not manage the round so on its settings', async () => {
    await page.viewport(1280, 800)
    await shelled(
      `/assessment/batches/${BATCH_ID}/settings`,
      {
        getBatch: () =>
          Effect.succeed({
            batch: batch({
              manageable: false,
              capabilities: {
                personal: true,
                review: false,
                record: false,
                manage: false,
                redetermine: false,
                readAll: false,
              },
            }),
          }),
      },
      { path: '/assessment/batches/:batchId/settings', element: <BatchSettingsPage /> },
    )
    await expect
      .element(page.getByTestId('batch-standing-missing'))
      .toHaveAttribute('data-requires', 'manage')
    expect(page.getByRole('textbox').elements()).toHaveLength(0)
  })
})

/** what waits on the reader, and one line of it */
const desk = () => page.getByTestId('desk-tasks')
const row = (task: string) => desk().element().querySelector<HTMLElement>(`[data-task="${task}"]`)
const waiting = (many: number) => expect.element(desk()).toHaveAttribute('data-count', String(many))
/** a reviewer with two claims waiting at one step */
const queued = {
  participant: null,
  reviewer: {
    pendingCount: 2,
    steps: [
      {
        step: { label: '班级审核', nodeName: null, roleNames: [] },
        count: 2,
        items: [{ title: '学业成绩', count: 2 }],
        itemCount: 1,
        waitingSince: '2026-03-01T00:00:00.000Z',
      },
    ],
    answered: [],
    judgedToday: 0,
  },
}
const reviewing = () =>
  batch({
    manageable: false,
    capabilities: {
      personal: false,
      review: true,
      record: false,
      manage: false,
      redetermine: false,
      readAll: false,
    },
  })

describe('what a round asks of whoever administers it', () => {
  it('lists what stops the round, one line each with the way to mend it', async () => {
    await page.viewport(1280, 800)
    await shelled(`/assessment/batches/${BATCH_ID}`, {
      reviewAlerts: () => Effect.succeed(stopped),
      listParticipantPlacements: () =>
        Effect.succeed({ items: [], nextCursor: null, changedTotal: 2, unavailableTotal: 1 }),
      previewAccessSync: () =>
        Effect.succeed({ items: [], nextCursor: null, pendingTotal: 3, lapsedTotal: 0 }),
    })
    await waiting(5)
    expect(row('admin-review-gap')?.getAttribute('data-count')).toBe('5')
    // who cannot submit and who cannot appeal, each on a line of their own
    expect(row('admin-unreachable')?.getAttribute('data-count')).toBe('1')
    expect(row('admin-unappealable')?.getAttribute('data-count')).toBe('4')
    expect(row('admin-placements')?.getAttribute('data-count')).toBe('2')
    expect(row('admin-access')?.getAttribute('data-count')).toBe('3')
    // an administrator with nothing of their own here has no story to follow
    expect(page.getByTestId('desk-news').elements()).toHaveLength(0)
    expect(page.getByTestId('desk-judged').elements()).toHaveLength(0)
    // each row goes to the page that mends it
    row('admin-access')!.querySelectorAll('button')[1]!.click()
    await vi.waitFor(() => expect(addressNow()).toBe(`/assessment/batches/${BATCH_ID}/access`))
  })

  // On a wide page a line has its key at the end of it, level with its words;
  // in the hand the key has a line of its own under them, wide enough for a
  // finger. Either way what is said is never pushed into the key.
  it.each([
    [1280, 800],
    [390, 844],
  ] as const)('keeps every key by its words at %i px', async (width, height) => {
    await page.viewport(width, height)
    await shelled(`/assessment/batches/${BATCH_ID}`, {
      reviewAlerts: () => Effect.succeed(stopped),
      listParticipantPlacements: () =>
        Effect.succeed({ items: [], nextCursor: null, changedTotal: 2, unavailableTotal: 1 }),
      previewAccessSync: () =>
        Effect.succeed({ items: [], nextCursor: null, pendingTotal: 3, lapsedTotal: 0 }),
    })
    await waiting(5)
    for (const task of ['admin-unreachable', 'admin-placements', 'admin-access']) {
      const line = row(task)!
      const bounds = line.getBoundingClientRect()
      const [open, key] = [...line.querySelectorAll('button')].map((one) =>
        one.getBoundingClientRect(),
      )
      expect(key!.right, task).toBeLessThanOrEqual(bounds.right + 0.5)
      if (width >= 768) {
        expect(key!.left, task).toBeGreaterThanOrEqual(open!.right)
        const middle = (box: DOMRect) => box.top + box.height / 2
        expect(Math.abs(middle(open!) - middle(key!)), task).toBeLessThan(2)
      } else {
        expect(key!.top, task).toBeGreaterThanOrEqual(open!.bottom - 0.5)
        expect(key!.height, task).toBeGreaterThanOrEqual(44)
      }
    }
  })

  // An ordinary route that misses somebody stops them filing; an escalation
  // route that misses them only stops an appeal. Said as one line, a
  // question people can file into read as one they cannot, and the people
  // who cannot appeal went unsaid.
  it('tells the questions nobody can file into from the ones nobody can appeal', async () => {
    await page.viewport(1280, 800)
    await shelled(`/assessment/batches/${BATCH_ID}`, {
      reviewAlerts: () =>
        Effect.succeed({
          groups: [],
          blocked: { groupPage: 1, groupTotal: 0, pageSize: 20, waiting: 0, units: 0 },
          unreachable: {
            routes: [
              ...stopped.unreachable.routes,
              {
                itemId: 'item-c',
                itemTitle: '社会实践',
                route: 'normal',
                participants: 2,
                levelNames: ['班级'],
              },
              {
                itemId: 'item-c',
                itemTitle: '社会实践',
                route: 'escalation',
                participants: 2,
                levelNames: ['年级'],
              },
            ],
            cannotSubmit: 2,
            cannotAppeal: 5,
          },
        }),
    })
    await waiting(2)
    const itemsOf = (action: string) => row(action)?.getAttribute('data-items')?.split(' ')
    expect(row('admin-unreachable')?.getAttribute('data-count')).toBe('2')
    expect(itemsOf('admin-unreachable')).toEqual(['item-a', 'item-c'])
    expect(row('admin-unappealable')?.getAttribute('data-count')).toBe('5')
    expect(itemsOf('admin-unappealable')).toEqual(['item-b', 'item-c'])
  })

  // Past three names a line says how many there are, where a reader sees it.
  it('names three of many and says how many there are', async () => {
    await page.viewport(1024, 768)
    const units = ['一', '二', '三', '四', '五', '六', '七', '九'].map((at) => `软件工程${at}班`)
    const titles = [
      '前三学年平均学分绩与专业排名',
      '学科竞赛获奖（国家级及以上）',
      '社会实践与志愿服务',
      '学生干部任职',
      '科研论文发表',
      '创新创业项目',
      '文体活动获奖',
    ]
    await shelled(`/assessment/batches/${BATCH_ID}`, {
      reviewAlerts: () =>
        Effect.succeed({
          blocked: {
            groupPage: 1,
            groupTotal: units.length,
            pageSize: 20,
            waiting: units.length,
            units: units.length,
          },
          groups: units.map((unit, at) => ({
            nodeId: `${NODE_ID.slice(0, -1)}${at}`,
            nodeName: unit,
            unitPath: ['软件学院', unit],
            roleIds: [],
            roleNames: ['班长', '学习委员', '团支书', '班级综测负责人'],
            reason: 'no-assignee' as const,
            waiting: 1,
          })),
          unreachable: {
            routes: titles.map((itemTitle, at) => ({
              itemId: `item-${at}`,
              itemTitle,
              route: 'normal' as const,
              participants: 1,
              levelNames: ['班级'],
            })),
            cannotSubmit: 1,
            cannotAppeal: 0,
          },
        }),
    })
    await waiting(2)
    // what the line says is all in sight, the count at its end included
    const whole = (task: string) => {
      const line = row(task)!
      const words = line.querySelector('button')!
      expect(words.scrollWidth, task).toBeLessThanOrEqual(words.clientWidth + 1)
      expect(words.scrollHeight, task).toBeLessThanOrEqual(words.clientHeight + 1)
      return words.textContent
    }
    expect(whole('admin-review-gap')).toContain(String(units.length))
    expect(whole('admin-review-gap')).toContain('软件工程三班')
    expect(whole('admin-review-gap')).not.toContain('软件工程四班')
    expect(whole('admin-unreachable')).toContain(String(titles.length))
    expect(whole('admin-unreachable')).not.toContain('学生干部任职')
  })

  it('says only the appeals when every question can still be filed into', async () => {
    await page.viewport(1280, 800)
    await shelled(`/assessment/batches/${BATCH_ID}`, {
      reviewAlerts: () =>
        Effect.succeed({
          groups: [],
          blocked: { groupPage: 1, groupTotal: 0, pageSize: 20, waiting: 0, units: 0 },
          unreachable: {
            routes: stopped.unreachable.routes.filter((one) => one.route === 'escalation'),
            cannotSubmit: 0,
            cannotAppeal: 4,
          },
        }),
    })
    await waiting(1)
    expect(row('admin-unreachable')).toBeNull()
    expect(row('admin-unappealable')?.getAttribute('data-items')).toBe('item-b')
  })

  // An archived batch takes no appointment, no roster change and no change
  // to its questions, so nothing that would be listed could be mended there:
  // the staff page counts none of it for the same reason (§32.97).
  it('lists nothing on an archived batch, and lights no dot beside its rail', async () => {
    await page.viewport(1280, 800)
    const reviewAlerts = vi.fn(() => Effect.succeed(stopped))
    const listParticipantPlacements = vi.fn(() =>
      Effect.succeed({ items: [], nextCursor: null, changedTotal: 2, unavailableTotal: 1 }),
    )
    const previewAccessSync = vi.fn(() =>
      Effect.succeed({ items: [], nextCursor: null, pendingTotal: 3, lapsedTotal: 0 }),
    )
    await shelled(`/assessment/batches/${BATCH_ID}`, {
      getBatch: () => Effect.succeed({ batch: batch({ status: 'archived' }) }),
      reviewAlerts,
      listParticipantPlacements,
      previewAccessSync,
    })
    // the desk is still there for a manager with nothing else here, and
    // says there is nothing to do
    await expect.element(page.getByTestId('desk-clear')).toBeVisible()
    await expect.element(page.getByTestId('workspace-rail')).toBeInTheDocument()
    // The access badge is a lazy rail slot, independent of the overview.
    await vi.waitFor(() => expect(previewAccessSync).toHaveBeenCalled())
    await waiting(0)
    expect(shown('[data-testid="rail-alert"]')).toHaveLength(0)
    expect(reviewAlerts).not.toHaveBeenCalled()
    expect(listParticipantPlacements).not.toHaveBeenCalled()
  })

  it('says what stands behind each administration entry of the rail with a dot', async () => {
    await page.viewport(1280, 800)
    await shelled(`/assessment/batches/${BATCH_ID}`, {
      reviewAlerts: () => Effect.succeed(stopped),
      listParticipantPlacements: () =>
        Effect.succeed({ items: [], nextCursor: null, changedTotal: 0, unavailableTotal: 0 }),
      previewAccessSync: () =>
        Effect.succeed({ items: [], nextCursor: null, pendingTotal: 1, lapsedTotal: 4 }),
    })
    const dots = () =>
      shown('[data-testid="rail-alert"]').map((dot) => dot.getAttribute('data-navigation'))
    await vi.waitFor(() =>
      expect(dots().sort((a, b) => (a ?? '').localeCompare(b ?? ''))).toEqual([
        'assessment/batch-access/rail',
        'assessment/batch-items/rail',
      ]),
    )
    // the entry reads as one that needs attention to whoever hears the rail
    const items = page.getByRole('link', { name: /项目配置/ })
    expect(items.element().querySelector('[role="img"][aria-label]')).not.toBeNull()
    expect(
      shown(
        '[data-navigation="assessment/batch-access/rail"][data-testid="rail-alert"]',
      )[0]?.getAttribute('data-tone'),
    ).toBe('warning')
  })

  it('lights only project configuration when two people cannot submit', async () => {
    await page.viewport(1280, 800)
    await shelled(`/assessment/batches/${BATCH_ID}`, {
      reviewAlerts: () =>
        Effect.succeed({
          groups: [],
          blocked: { groupPage: 1, groupTotal: 0, pageSize: 20, waiting: 0, units: 0 },
          unreachable: {
            routes: [
              {
                itemId: 'item-a',
                itemTitle: '志愿服务活动',
                route: 'normal',
                participants: 2,
                levelNames: ['专业方向'],
              },
            ],
            cannotSubmit: 2,
            cannotAppeal: 0,
          },
        }),
    })
    const dots = () => shown('[data-testid="rail-alert"]')
    await expect.poll(() => dots().length).toBe(1)
    expect(
      dots()
        .map((dot) => dot.getAttribute('data-navigation'))
        .sort((a, b) => (a ?? '').localeCompare(b ?? '')),
    ).toEqual(['assessment/batch-items/rail'])
    expect(dots().every((dot) => dot.getAttribute('data-tone') === 'warning')).toBe(true)
    expect(row('admin-placements')).toBeNull()
    expect(row('admin-unreachable')?.getAttribute('data-count')).toBe('2')
  })

  it('keeps roster and authority changes on their own navigation entries', async () => {
    await page.viewport(1280, 800)
    await shelled(`/assessment/batches/${BATCH_ID}`, {
      listParticipantPlacements: () =>
        Effect.succeed({ items: [], nextCursor: null, changedTotal: 2, unavailableTotal: 0 }),
      previewAccessSync: () =>
        Effect.succeed({ items: [], nextCursor: null, pendingTotal: 1, lapsedTotal: 0 }),
    })
    const dots = () =>
      shown('[data-testid="rail-alert"]')
        .map((dot) => dot.getAttribute('data-navigation'))
        .sort((a, b) => (a ?? '').localeCompare(b ?? ''))
    await expect
      .poll(dots)
      .toEqual(['assessment/batch-access/rail', 'assessment/batch-results/rail'])
  })

  for (const status of ['active', 'archived'] as const) {
    it(`shows an information dot for withdrawn authority on an ${status} batch`, async () => {
      await page.viewport(1280, 800)
      await shelled(`/assessment/batches/${BATCH_ID}`, {
        getBatch: () => Effect.succeed({ batch: batch({ status }) }),
        previewAccessSync: () =>
          Effect.succeed({
            items: [],
            nextCursor: null,
            pendingTotal: status === 'archived' ? 3 : 0,
            lapsedTotal: 2,
          }),
      })
      const dot = () =>
        shown('[data-navigation="assessment/batch-access/rail"][data-testid="rail-alert"]')[0]
      await vi.waitFor(() => expect(dot()?.getAttribute('data-tone')).toBe('info'))
      expect(dot()?.getAttribute('aria-label')).toBeTruthy()
      // Information about an effective withdrawal is never listed as authority to accept.
      expect(document.querySelector('[data-task="admin-access"]')).toBeNull()
    })
  }

  it('says to a pure administrator on a phone that nothing waits', async () => {
    await page.viewport(390, 844)
    await shelled(`/assessment/batches/${BATCH_ID}`)
    // nothing stopped: the desk says so rather than the page standing empty
    const heading = page.getByRole('heading', { name: '待办' })
    await expect.element(heading).toBeVisible()
    expect(heading.element().getBoundingClientRect().height).toBeGreaterThan(0)
    await expect.element(page.getByTestId('desk-clear')).toBeVisible()
  })

  it('asks for none of it on behalf of somebody who does not administer the round', async () => {
    await page.viewport(1280, 800)
    const reviewAlerts = vi.fn(() => Effect.succeed(stopped))
    const listParticipantPlacements = vi.fn(() =>
      Effect.succeed({ items: [], nextCursor: null, changedTotal: 2, unavailableTotal: 0 }),
    )
    const previewAccessSync = vi.fn(() =>
      Effect.succeed({ items: [], nextCursor: null, pendingTotal: 2, lapsedTotal: 0 }),
    )
    await shelled(`/assessment/batches/${BATCH_ID}`, {
      getBatch: () => Effect.succeed({ batch: reviewing() }),
      getMyOverview: () => Effect.succeed(queued),
      reviewAlerts,
      listParticipantPlacements,
      previewAccessSync,
    })
    await waiting(1)
    expect(row('review:0')?.getAttribute('data-count')).toBe('2')
    expect(shown('[data-testid="rail-alert"]')).toHaveLength(0)
    expect(reviewAlerts).not.toHaveBeenCalled()
    expect(listParticipantPlacements).not.toHaveBeenCalled()
    expect(previewAccessSync).not.toHaveBeenCalled()
  })

  it('says when the counts could not be read, and reads them again on the word', async () => {
    await page.viewport(1280, 800)
    let reachable = false
    let asked = 0
    let answer: () => void = () => {}
    const answered = new Promise<void>((done) => {
      answer = done
    })
    await shelled(`/assessment/batches/${BATCH_ID}`, {
      reviewAlerts: () =>
        Effect.suspend(() => {
          asked += 1
          return reachable
            ? Effect.promise(() => answered).pipe(Effect.as(stopped))
            : Effect.fail(apiError('SERVICE_UNAVAILABLE'))
        }),
    })
    const unread = desk().getByRole('status')
    await expect.element(unread, { timeout: 8_000 }).toBeVisible()
    // a reading that failed is not one more thing waiting on the reader, and
    // nothing says that nothing waits
    await waiting(0)
    await expect.element(page.getByTestId('desk-clear')).not.toBeInTheDocument()
    reachable = true
    const before = asked
    const retry = unread.getByRole('button').element() as HTMLButtonElement
    retry.click()
    // asking again, a second press asks nothing more
    await vi.waitFor(() => expect(retry.getAttribute('aria-busy')).toBe('true'))
    retry.click()
    answer()
    await vi.waitFor(() => expect(row('admin-review-gap')).not.toBeNull())
    await expect.element(unread).not.toBeInTheDocument()
    expect(asked - before).toBe(1)
  })
})

describe('a row on the desk', () => {
  /** where the row leads, with the browser's own way back */
  function Reviews() {
    const navigate = useNavigate()
    return (
      <button type="button" onClick={() => void navigate(-1)}>
        back
      </button>
    )
  }

  // A line and the key at its end lead to the same place: a press of either
  // must go there once, or one press of back leaves the reader where they were.
  it.each([
    ['the line', 0],
    ['its key', 1],
  ] as const)('goes once for a press of %s, so one step back returns', async (_, pressed) => {
    await page.viewport(1280, 800)
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(manifest()) },
        assessment: stubs({
          getBatch: () => Effect.succeed({ batch: reviewing() }),
          getMyOverview: () => Effect.succeed(queued),
        }),
      }),
      route: `/assessment/batches/${BATCH_ID}`,
      routes: [
        { path: '/assessment/batches/:batchId', element: <BatchOverviewPage /> },
        { path: '/assessment/batches/:batchId/reviews', element: <Reviews /> },
      ],
    })
    await waiting(1)
    row('review:0')!.querySelectorAll('button')[pressed]!.click()
    await vi.waitFor(() => expect(addressNow()).toBe(`/assessment/batches/${BATCH_ID}/reviews`))
    await page.getByRole('button', { name: 'back' }).click()
    await vi.waitFor(() => expect(addressNow()).toBe(`/assessment/batches/${BATCH_ID}`))
  })
})

describe('the overview when its own reads fail', () => {
  it('stands a state with another try where the desk would be, not a line of red', async () => {
    await page.viewport(1280, 800)
    let reachable = false
    // a reviewer, whose desk is the overview's own read and nothing else
    await shelled(`/assessment/batches/${BATCH_ID}`, {
      getBatch: () => Effect.succeed({ batch: reviewing() }),
      getMyOverview: () =>
        reachable ? Effect.succeed(queued) : Effect.fail(apiError('ASSESSMENT_INTERNAL')),
      listMyActivity: () =>
        reachable
          ? Effect.succeed({ items: [], nextCursor: null })
          : Effect.fail(apiError('SERVICE_UNAVAILABLE')),
    })
    const failed = () =>
      page
        .getByRole('main')
        .element()
        .querySelector('[data-slot="resource-state"][data-state="failed"]')
    await vi.waitFor(() => expect(failed()).not.toBeNull())
    reachable = true
    await page.getByRole('main').getByRole('button', { name: '重试' }).click()
    await waiting(1)
    expect(failed()).toBeNull()
  })

  it('says what was decided could not be read, and not that nothing was', async () => {
    await page.viewport(1280, 800)
    await shelled(`/assessment/batches/${BATCH_ID}`, {
      getBatch: () => Effect.succeed({ batch: reviewing() }),
      getMyOverview: () => Effect.succeed(queued),
      listMyActivity: () => Effect.fail(apiError('ASSESSMENT_INTERNAL')),
    })
    await waiting(1)
    const judged = page.getByTestId('desk-judged')
    await expect.element(judged.getByRole('status')).toBeVisible()
    await expect.element(judged.getByRole('button', { name: '重试' })).toBeVisible()
    await expect.element(judged.getByText('尚无审核记录')).not.toBeInTheDocument()
  })

  it('says nothing of where the round is until its timetable has been read', async () => {
    await page.viewport(1280, 800)
    let answer: () => void = () => {}
    const answered = new Promise<void>((done) => {
      answer = done
    })
    await shelled(`/assessment/batches/${BATCH_ID}`, {
      getTimeline: () =>
        Effect.promise(() => answered).pipe(Effect.as({ timeline: [] as readonly never[] })),
    })
    await expect.element(page.getByTestId('desk-clear')).toBeVisible()
    await expect.element(page.getByText('当前没有进行中的阶段')).not.toBeInTheDocument()
    answer()
    await expect.element(page.getByText('当前没有进行中的阶段')).toBeVisible()
  })
})
