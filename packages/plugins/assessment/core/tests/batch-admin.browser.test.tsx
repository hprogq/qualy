import BatchListPage from '../src/client/BatchListPage.tsx'
import BatchPhasesPage from '../src/client/BatchPhasesPage.tsx'
import ParticipantResultsPage from '../src/client/result/ParticipantResultsPage.tsx'
import BatchAccessPage from '../src/client/BatchAccessPage.tsx'
import BatchOverviewPage from '../src/client/BatchOverviewPage.tsx'
import BatchSettingsPage from '../src/client/BatchSettingsPage.tsx'
import WorkspaceShell from '@qualy/plugin-layout-default/client/WorkspaceShell'
import { lazy, useState, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { hydrateRoot } from 'react-dom/client'
import { UiProvider } from '@qualy/ui/provider'
import { ScheduleDialog } from '../src/client/phase/PhaseDialogs.tsx'
import { BatchLocalTime, BatchZone } from '../src/client/batch/BatchZone.tsx'
import { Link, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { commands, page, userEvent } from 'vitest/browser'
import { Effect, Queue, Stream } from 'effect'
import type { ApiResult, ClientOf } from '@qualy/web-runtime/api'
import { DocumentNow, WorkspaceCapabilityScope, useWorkspaceCapabilities } from '@qualy/web-runtime'
import type { assessmentApi } from '@qualy/plugin-assessment/client/api'
import { AccessAdjustDialog } from '../src/client/access/AccessAdjustDialog.tsx'
import { BatchProgress } from '../src/client/batch/BatchProgress.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

const OrgNodePickerView = lazy(() => import('@qualy/plugin-auth/client/iam/OrgNodePickerView'))
const PeoplePickerView = lazy(() => import('@qualy/plugin-auth/client/iam/PeoplePickerView'))

// loaded through the registry the host actually uses, so a screen that lost
// its key would fail here rather than at runtime
// the picker iam contributes, held the way the registry holds one
// the bar the workspace shell puts above its rail: which batch is open, where
// it stands, and what can be done to it. Mounted here the way the shell
// mounts it, because half of what these cases drive lives in it.
const BatchContextBar = (await (() => import('../src/client/batch/BatchContextBar.tsx'))()).default
// the shell these sections actually live in, mounted as their layout so the
// page scrolls where the app scrolls it

// What a service test cannot see: that a plan can be built with no template
// at all, that the two template kinds stay in their own pickers and both stay
// optional, that the stage panel offers only the permissions a stage may
// govern, that an engine refusal reaches the administrator as a sentence, and
// that each organizational drift gets the one action that answers it.

type BatchDto = ApiResult<typeof assessmentApi, 'assessment', 'getBatch'>['batch']
type PhaseDto = ApiResult<typeof assessmentApi, 'assessment', 'getPhases'>['phases'][number]

/** what a screen sends: params in the path, payload in the body */
interface Request {
  params?: Record<string, string>
  payload?: Record<string, unknown>
  query?: Record<string, string>
}

type Clients = ClientOf<typeof assessmentApi>
type Stubs = Partial<Record<keyof Clients['assessment'], (...args: never[]) => unknown>>

const BATCH_ID = '11111111-1111-4111-8111-111111111111'
const TIMELINE_ID = '22222222-2222-4222-8222-222222222222'
const PRESET_ID = '88888888-8888-4888-8888-888888888888'
const ENTRY_PHASE_ID = '33333333-3333-4333-8333-333333333333'
const REVIEW_PHASE_ID = '44444444-4444-4444-8444-444444444444'
const NODE_ID = '55555555-5555-4555-8555-555555555555'
/** one unit this round covers, as the staff options serve it */
const UNIT = { id: NODE_ID, name: '软件学院', parentId: null, orgTypeId: NODE_ID }
const USER_ID = '66666666-6666-4666-8666-666666666666'
const PARTICIPANT_ID = '77777777-7777-4777-8777-777777777777'
const SOURCE_ID = '99999999-9999-4999-8999-999999999999'
const ASSIGNMENT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ROLE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

const batch = (over: Partial<BatchDto> = {}): BatchDto => ({
  id: BATCH_ID,
  name: '2026 春季综测',
  descriptionMd: null,
  manageable: true,
  reviewReasons: { reject: [], escalate: [] },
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
  status: 'draft',
  configRevision: 0,
  currentPhaseId: null,
  currentPhaseName: null,
  createdAt: '2026-02-01T00:00:00.000Z',
  ...over,
})

const phase = (over: Partial<PhaseDto> & { id: string; phaseKey: string }): PhaseDto => ({
  ordinal: 0,
  displayName: over.phaseKey,
  description: '',
  entryNote: '',
  plannedEntryAt: null,
  actualEntryAt: null,
  permissionProfile: [],
  itemScope: [],
  participantScope: [],
  sourceTemplateId: null,
  sourceTemplateVersion: null,
  ...over,
})

/** one accepted assignment, as the access page reads it */
const source = (over: Record<string, unknown> = {}) => ({
  sourceId: SOURCE_ID,
  assignmentId: ASSIGNMENT_ID,
  roleId: ROLE_ID,
  roleName: '学院审核员',
  origin: 'inherited' as const,
  orgNodeId: NODE_ID,
  orgNodeName: '软件学院',
  coverage: 'subtree' as const,
  accepted: ['assessment.review.process'],
  current: ['assessment.review.process'],
  active: true,
  lapse: null,
  removable: false,
  ...over,
})

const subject = (over: Record<string, unknown> = {}) => ({
  userId: USER_ID,
  displayName: '王审核',
  businessNo: 'T0001',
  sources: [source()],
  denied: [],
  effective: ['assessment.review.process'],
  manageable: true,
  ...over,
})

/** one page of a round's staff, as the access page is answered */
const staffPage = (staff: readonly unknown[], over: Record<string, unknown> = {}) => ({
  staff,
  total: staff.length,
  page: 1,
  pageSize: 25,
  roles: [{ id: ROLE_ID, name: '学院审核员', count: staff.length }],
  ...over,
})

const emptyPlan = { newSources: [], widened: [], lapsed: [] }

// one template of each kind: the pickers must keep them apart, which this
// stub verifies by construction - ask without a kind and you would see both
const templates = (request: Request) =>
  Effect.succeed({
    items:
      request.query?.kind === 'phase'
        ? [
            {
              id: PRESET_ID,
              name: '填报阶段预设',
              kind: 'phase' as const,
              version: 1,
              phases: [
                {
                  phaseKey: 'entry',
                  displayName: '正式填报' as const,
                  description: '',
                  permissionProfile: ['assessment.entry.create', 'assessment.entry.submit'],
                  itemScope: [],
                  participantScope: [],
                },
              ],
            },
          ]
        : [
            {
              id: TIMELINE_ID,
              name: '常规四阶段',
              kind: 'timeline' as const,
              version: 1,
              phases: [],
            },
          ],
    nextCursor: null,
  })

/** a row as the list receives it: the batch, plus its derived timeline */
const listRow = (over: Partial<BatchDto> = {}, timeline: unknown[] = []) => ({
  ...batch(over),
  timeline,
})

const assessmentStubs = (over: Stubs = {}): Stubs => {
  const listBatches =
    over.listBatches ??
    (() =>
      Effect.succeed({
        items: [listRow()],
        nextCursor: null,
        total: 1,
        capabilities: { create: true },
      }))
  return {
    listBatches,
    listMyStanding: () => Effect.succeed({ items: [], running: { items: [], hasMore: false } }),
    getBatch: () => Effect.succeed({ batch: batch() }),
    getPhases: () => Effect.succeed({ phases: [], planFingerprint: 'plan-empty' }),
    getTimeline: () => Effect.succeed({ timeline: [] }),
    // the participant's desk on the overview: this harness plays an
    // administrator, whose desk is empty by design
    getMyOverview: () => Effect.succeed({ participant: null, reviewer: null }),
    listMyActivity: () => Effect.succeed({ items: [], total: 0, page: 1, pageSize: 50 }),
    listTemplates: templates,
    // the paper a stage's item allowance is chosen from
    listItems: () => Effect.succeed({ items: [], capabilities: { canManage: true } }),
    listScoreGroups: () =>
      Effect.succeed({
        groups: [],
        version: 1,
        capabilities: { canManage: true },
      }),
    listScopeOptions: () =>
      Effect.succeed({
        nodes: [{ id: NODE_ID, name: '软件学院', path: 'r.se', depth: 1, orgTypeId: NODE_ID }],
      }),
    createBatch: () => Effect.succeed({ batch: batch() }),
    listUserTypeOptions: () =>
      Effect.succeed({ userTypes: [{ id: USER_ID, code: 'student', name: '学生' }] }),
    listParticipants: () => Effect.succeed({ items: [], nextCursor: null }),
    // the results page's own roster: its page, its totals, its units, and the
    // people its add dialog offers
    listParticipantAccounts: () => Effect.succeed({ items: [], total: 0, page: 1, pageSize: 20 }),
    // The drilldown builds its disabled observers even without a selected person.
    getParticipant: () => Effect.die('No participant selected'),
    getParticipantResult: () => Effect.die('No participant selected'),
    listParticipantEntries: () => Effect.die('No participant selected'),
    listParticipantScores: () => Effect.succeed({ scores: [] }),
    listRosterUnits: () => Effect.succeed({ units: [] }),
    listParticipantCandidates: () => Effect.succeed({ items: [], total: 0, page: 1, pageSize: 20 }),
    listParticipantPlacements: () =>
      Effect.succeed({ items: [], nextCursor: null, changedTotal: 0, unavailableTotal: 0 }),
    // the roster's standing warning and the overview's administration lane:
    // nothing stopped here
    reviewAlerts: () =>
      Effect.succeed({
        groups: [],
        blocked: { groupPage: 1, groupTotal: 0, pageSize: 20, waiting: 0, units: 0 },
        unreachable: { routes: [], cannotSubmit: 0, cannotAppeal: 0 },
      }),
    previewImport: () => Effect.succeed({ candidates: 0 }),
    staffOptions: () => Effect.succeed({ nodes: [], roles: [] }),
    listAccess: () => Effect.succeed(staffPage([subject()])),
    previewAccessSync: () => Effect.succeed(emptyPlan),
    ...over,
  }
}

// the batch pages as the manifest carries them: a link between them resolves
// through this, the same way it does in the running application
const PAGES = [
  { id: 'assessment/batches', path: '/assessment/batches' },
  { id: 'assessment/batch', path: '/assessment/batches/:batchId' },
  { id: 'assessment/batch-phases', path: '/assessment/batches/:batchId/phases' },
  { id: 'assessment/batch-results', path: '/assessment/batches/:batchId/results' },
  { id: 'assessment/batch-access', path: '/assessment/batches/:batchId/access' },
  { id: 'assessment/batch-settings', path: '/assessment/batches/:batchId/settings' },
  // where the card's agenda lines lead; no route is mounted for them here,
  // only the manifest entry that makes the links resolve
  { id: 'assessment/batch-my-entries', path: '/assessment/batches/:batchId/my-entries' },
  { id: 'assessment/batch-reviews', path: '/assessment/batches/:batchId/reviews' },
].map((page) => ({ ...page, layout: 'admin' }))

/** a section of the batch, inside the chrome the workspace shell gives it */
const workspace = (element: ReactNode) => (
  <>
    <BatchContextBar />
    {element}
  </>
)

const screen = (
  over: Stubs = {},
  route = `/assessment/batches/${BATCH_ID}/phases`,
  locale: 'zh-CN' | 'en-US' = 'zh-CN',
) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
      assessment: assessmentStubs(over),
    }),
    routes: [
      { path: '/assessment/batches', element: <BatchListPage /> },
      { path: '/assessment/batches/:batchId', element: workspace(<BatchOverviewPage />) },
      { path: '/assessment/batches/:batchId/phases', element: workspace(<BatchPhasesPage />) },
      {
        path: '/assessment/batches/:batchId/results',
        element: workspace(<ParticipantResultsPage />),
      },
      { path: '/assessment/batches/:batchId/access', element: workspace(<BatchAccessPage />) },
      { path: '/assessment/batches/:batchId/settings', element: workspace(<BatchSettingsPage />) },
    ],
    route,
    locale,
  })

// New York keeps GMT-4 in summer and GMT-5 in winter, so the offset after a
// time is the one of that time's own day. A moment is put in the half of the
// year opposite today's, where an offset taken from today cannot pass for it.
const NEW_YORK = 'America/New_York'
// 23:59 on 19 December and on 19 July, New York time
const WINTER = '2030-12-20T04:59:00.000Z'
const SUMMER = '2030-07-20T03:59:00.000Z'
const offsetAt = (timeZone: string, at: string | number) =>
  new Intl.DateTimeFormat('zh-CN', { timeZone, timeZoneName: 'shortOffset' })
    .formatToParts(new Date(at))
    .find((part) => part.type === 'timeZoneName')!.value
/** of the two, the one whose offset in New York is not today's */
const otherHalf = () =>
  offsetAt(NEW_YORK, Date.now()) === offsetAt(NEW_YORK, WINTER) ? SUMMER : WINTER

describe('numbered batch activity', () => {
  it.each([1280, 390])('aligns the pending feed with its rows at %ipx', async (width) => {
    type ActivityPage = ApiResult<typeof assessmentApi, 'assessment', 'listMyActivity'>
    const row = (id: string, at: string, withIdentity: boolean): ActivityPage['items'][number] => ({
      id,
      at,
      perspective: 'participant',
      kind: 'review-approved',
      entryId: 'entry',
      itemId: 'item',
      itemTitle: '竞赛与科研',
      subjectName: null,
      instanceId: null,
      actorName: '审核员',
      reason: null,
      comment: null,
      summary: withIdentity
        ? [
            { label: '组别', value: '校级' },
            { label: '等级', value: '二等奖' },
          ]
        : [],
    })
    const activity: ActivityPage = {
      total: 3,
      page: 1,
      pageSize: 50,
      version: '3:initial',
      items: [
        row('one', '2026-03-03T10:00:00.000Z', true),
        row('two', '2026-03-03T09:00:00.000Z', false),
        row('three', '2026-03-02T09:00:00.000Z', true),
      ],
    }
    let finish!: (answer: ActivityPage) => void
    const pending = new Promise<ActivityPage>((resolve) => {
      finish = resolve
    })

    const shape = (card: Element) => {
      const day = card.firstElementChild!
      const header = day.firstElementChild!
      const first = day.children[1]!
      const words = first.children[1]!
      const clock =
        width >= 1024 ? first.firstElementChild! : words.firstElementChild!.lastElementChild!
      const bounds = card.getBoundingClientRect()
      return {
        column: words.getBoundingClientRect().left - bounds.left,
        clock: clock.getBoundingClientRect().right - bounds.left,
        header: header.getBoundingClientRect().height,
        row: first.getBoundingClientRect().height,
        foot: card.lastElementChild!.getBoundingClientRect().height,
        height: bounds.height,
      }
    }

    await page.viewport(width, 800)
    try {
      await screen(
        {
          getMyOverview: () =>
            Effect.succeed({
              participant: { unreadEntryIds: [], actions: [] },
              reviewer: { pendingCount: 0, answeredAskCount: 0, queueGroups: [], answeredAsks: [] },
            }),
          listMyActivity: () => Effect.promise(() => pending),
        },
        `/assessment/batches/${BATCH_ID}`,
      )

      const skeleton = page.getByTestId('activity-bones')
      const region = page.getByRole('region', { name: '最近动态' })
      await expect.element(region).toHaveAttribute('aria-busy', 'true')
      await expect.element(skeleton).toBeVisible()
      expect(skeleton.element().querySelector('button')).toBeNull()
      const before = shape(skeleton.element())

      finish(activity)
      const feed = page.getByTestId('overview-activity')
      await expect.element(feed).toBeVisible()
      await expect.element(region).toHaveAttribute('aria-busy', 'false')
      await expect.element(skeleton).not.toBeInTheDocument()
      const after = shape(feed.element())
      expect(before.column).toBeCloseTo(after.column, 0)
      // The narrow clock's placeholder can be wider than the real digits,
      // but their right edges and the row/footer positions should agree.
      expect(before.clock).toBeCloseTo(after.clock, 0)
      expect(Math.abs(before.header - after.header)).toBeLessThanOrEqual(2)
      expect(Math.abs(before.row - after.row)).toBeLessThanOrEqual(3)
      expect(Math.abs(before.foot - after.foot)).toBeLessThanOrEqual(2)
      expect(Math.abs(before.height - after.height)).toBeLessThanOrEqual(6)
    } finally {
      finish(activity)
      await page.viewport(1280, 800)
    }
  })

  it('offers an explicit refresh only when the activity actually changes', async () => {
    let wake = (_kind: string) => {}
    let version = 'first'
    let refuseRefresh = false
    let holdRefresh = false
    let releaseRefresh: (() => void) | undefined
    const reads: Request[] = []
    const watchBatch = () =>
      Effect.succeed(
        Stream.callback<{ kind: string }>((queue) =>
          Effect.sync(() => {
            wake = (kind) => void Queue.offerUnsafe(queue, { kind })
          }),
        ),
      )
    await screen(
      {
        watchBatch,
        getMyOverview: () =>
          Effect.succeed({
            participant: { unreadEntryIds: [], actions: [] },
            reviewer: { pendingCount: 0, answeredAskCount: 0, queueGroups: [], answeredAsks: [] },
          }),
        listMyActivity: (request: Request) => {
          reads.push(request)
          if (refuseRefresh && request.query?.['limit'] !== '1')
            return Effect.fail(apiError('SERVICE_UNAVAILABLE'))
          const number = Number(request.query?.['page'] ?? 1)
          const response = {
            version,
            total: 101,
            page: number,
            pageSize: 50,
            items: [
              {
                id: `event-${number}-${version}`,
                perspective: 'participant',
                kind: 'review-approved',
                entryId: 'entry',
                itemId: 'item',
                itemTitle: `Activity ${number} ${version}`,
                subjectName: null,
                instanceId: null,
                actorName: null,
                reason: null,
                comment: null,
                summary: [],
                at: '2026-03-02T09:00:00.000Z',
              },
            ],
          }
          if (holdRefresh && request.query?.['limit'] !== '1') {
            return Effect.promise(
              () =>
                new Promise<typeof response>((resolve) => {
                  releaseRefresh = () => resolve(response)
                }),
            )
          }
          return Effect.succeed(response)
        },
      },
      `/assessment/batches/${BATCH_ID}`,
    )
    await expect
      .poll(() => page.getByTestId('overview-activity').element().textContent)
      .toContain('Activity 1 first')
    const initial = reads.length
    wake('sync')
    await expect.poll(() => reads.length, { timeout: 4_000 }).toBeGreaterThan(initial)
    expect(page.getByTestId('activity-updates').elements()).toHaveLength(0)
    version = 'second'
    wake('entries-changed')
    await expect.element(page.getByTestId('activity-updates')).toBeVisible()
    expect(page.getByTestId('overview-activity').element().textContent).toContain(
      'Activity 1 first',
    )
    await page.getByTestId('activity-pager').getByRole('button', { name: '3', exact: true }).click()
    await expect.element(page.getByTestId('activity-pager')).toHaveAttribute('data-page', '3')
    await expect.element(page.getByTestId('activity-updates')).toBeVisible()
    refuseRefresh = true
    await page.getByTestId('activity-updates').click()
    await expect.element(page.getByTestId('activity-updates')).toBeVisible()
    await expect.element(page.getByTestId('activity-updates')).toBeEnabled()
    refuseRefresh = false
    await page.getByTestId('activity-updates').click()
    await expect.element(page.getByTestId('activity-updates')).not.toBeInTheDocument()
    await expect.element(page.getByTestId('activity-pager')).toHaveAttribute('data-page', '3')
    expect(addressNow()).toContain('activityPage=3')
    await page.getByRole('tab', { name: '审核', exact: true }).click()
    await expect.element(page.getByTestId('activity-pager')).toHaveAttribute('data-page', '1')
    version = 'third'
    wake('sync')
    await expect.element(page.getByTestId('activity-updates')).toBeVisible()
    holdRefresh = true
    await page.getByTestId('activity-updates').click()
    await expect.poll(() => releaseRefresh !== undefined).toBe(true)
    version = 'fourth'
    const beforeWake = reads.length
    wake('entries-changed')
    await expect.poll(() => reads.length).toBeGreaterThan(beforeWake)
    holdRefresh = false
    releaseRefresh?.()
    await expect.element(page.getByTestId('activity-updates')).toBeVisible()
    await expect.element(page.getByTestId('activity-updates')).toBeEnabled()
    await page.getByTestId('activity-updates').click()
    await expect.element(page.getByTestId('activity-updates')).not.toBeInTheDocument()
    expect(addressNow()).toContain('activityLane=reviewer')
  })

  it('jumps without accumulating rows and resets the page with its perspective', async () => {
    await page.viewport(320, 800)
    try {
      const seen: Request[] = []
      await screen(
        {
          getMyOverview: () =>
            Effect.succeed({
              participant: { unreadEntryIds: [], actions: [] },
              reviewer: { pendingCount: 0, answeredAskCount: 0, queueGroups: [], answeredAsks: [] },
            }),
          listMyActivity: (request: Request) => {
            seen.push(request)
            const number = Number(request.query?.['page'] ?? 1)
            return Effect.succeed({
              total: 101,
              page: number,
              pageSize: 50,
              items: [
                {
                  id: `event-${number}`,
                  perspective: request.query?.['perspective'] ?? 'participant',
                  kind: 'review-approved',
                  entryId: 'entry',
                  itemId: 'item',
                  itemTitle: `Activity ${number}`,
                  subjectName: null,
                  instanceId: null,
                  actorName: null,
                  reason: null,
                  comment: null,
                  summary: [],
                  at: '2026-03-02T09:00:00.000Z',
                },
              ],
            })
          },
        },
        `/assessment/batches/${BATCH_ID}`,
      )
      const pager = page.getByTestId('activity-pager')
      await expect.element(pager).toHaveAttribute('data-page', '1')
      await pager.getByRole('button', { name: '3', exact: true }).click()
      await expect.element(pager).toHaveAttribute('data-page', '3')
      expect(page.getByTestId('overview-activity').element().textContent).toContain('Activity 3')
      expect(page.getByTestId('overview-activity').element().textContent).not.toContain(
        'Activity 1',
      )
      expect(addressNow()).toContain('activityPage=3')
      expect(document.activeElement?.contains(pager.element())).toBe(true)
      const bounds = pager.element().getBoundingClientRect()
      expect(bounds.right).toBeLessThanOrEqual(321)
      expect(bounds.left).toBeGreaterThanOrEqual(0)
      await page.getByRole('tab', { name: '审核', exact: true }).click()
      await vi.waitFor(() =>
        expect(seen.at(-1)?.query).toMatchObject({ page: '1', perspective: 'reviewer' }),
      )
      expect(
        seen.some(
          (request) =>
            request.query?.['perspective'] === 'reviewer' && request.query?.['page'] !== '1',
        ),
      ).toBe(false)
    } finally {
      await page.viewport(1280, 800)
    }
  })
})

describe('the batch list', () => {
  it('searches by name, filters by status and reads the next page', async () => {
    const seen: Request[] = []
    const listBatches = vi.fn((request: Request) => {
      seen.push(request)
      const at = request.query?.['page']
      if (at === '2') {
        return Effect.succeed({
          items: [listRow({ id: 'second', name: '2025 秋季综测' })],
          page: 2,
          pageSize: 20,
          total: 21,
          capabilities: { create: true },
        })
      }
      return Effect.succeed({
        items: [listRow()],
        page: 1,
        pageSize: 20,
        total: 21,
        capabilities: { create: true },
      })
    })
    await screen({ listBatches }, '/assessment/batches')

    // the first page knows where it sits in the whole
    await expect.element(page.getByRole('link', { name: '2026 春季综测' })).toBeVisible()
    // which page and how many, as the fact rather than as the sentence
    await expect.element(page.getByTestId('batch-pager')).toHaveAttribute('data-page', '1')
    await expect.element(page.getByTestId('batch-pager')).toHaveAttribute('data-pages', '2')

    await page.getByRole('button', { name: '下一页' }).click()
    // the second page replaces the first, requested by its number
    await expect.element(page.getByRole('link', { name: '2025 秋季综测' })).toBeVisible()
    expect(seen.at(-1)?.query).toMatchObject({ page: '2' })
    await expect.element(page.getByTestId('batch-pager')).toHaveAttribute('data-page', '2')

    // and going back restores the first page
    await page.getByRole('button', { name: '上一页' }).click()
    await expect.element(page.getByRole('link', { name: '2026 春季综测' })).toBeVisible()

    // a status choice and a typed name reach the server as query parameters,
    // and the chosen filter is the one that looks chosen
    await page.getByRole('radio', { name: '草稿' }).click()
    await expect.element(page.getByRole('radio', { name: '草稿' })).toBeChecked()
    await vi.waitFor(() => expect(seen.at(-1)?.query).toMatchObject({ status: 'draft' }))
    await page.getByRole('textbox', { name: '搜索批次名称' }).fill('春季')
    await vi.waitFor(() => expect(seen.at(-1)?.query).toMatchObject({ q: '春季' }), {
      timeout: 3000,
    })
  })

  it('keeps the desktop table header and row heights from its loading state', async () => {
    let finish!: () => void
    const waiting = new Promise<void>((resolve) => {
      finish = resolve
    })
    const view = await screen(
      {
        listBatches: () =>
          Effect.promise(async () => {
            await waiting
            return {
              items: [listRow()],
              total: 1,
              page: 1,
              pageSize: 20,
              capabilities: { create: true },
            }
          }),
      },
      '/assessment/batches',
    )
    try {
      const loading = page.getByTestId('batch-list-skeleton')
      await expect.element(loading).toBeVisible()
      const heights = (element: Element) =>
        [...element.querySelectorAll('thead tr, tbody tr:first-child')].map(
          (row) => row.getBoundingClientRect().height,
        )
      const before = heights(loading.element())
      expect(before).toHaveLength(2)
      finish()
      const list = page.getByTestId('batch-list')
      await expect.element(list).toBeVisible()
      const after = heights(list.element())
      expect(after).toHaveLength(2)
      before.forEach((height, at) => expect(Math.abs(height - after[at]!)).toBeLessThan(1))
    } finally {
      finish()
      await view.unmount()
    }
  })

  it('respects a new search and page from navigation within the same route', async () => {
    const seen: Request[] = []
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
        assessment: assessmentStubs({
          listBatches: (request: Request) => {
            seen.push(request)
            return Effect.succeed({
              items: [listRow()],
              total: 80,
              page: Number(request.query?.['page'] ?? 1),
              pageSize: 20,
              capabilities: { create: true },
            })
          },
        }),
      }),
      routes: [
        {
          path: '/assessment/batches',
          element: (
            <>
              <Link to="?q=Autumn&page=2">Change saved search</Link>
              <BatchListPage />
            </>
          ),
        },
      ],
      route: '/assessment/batches?q=Spring&page=3',
    })
    await expect.element(page.getByRole('textbox', { name: '搜索批次名称' })).toHaveValue('Spring')
    await page.getByRole('link', { name: 'Change saved search' }).click()
    await expect.element(page.getByRole('textbox', { name: '搜索批次名称' })).toHaveValue('Autumn')
    await vi.waitFor(() => expect(seen.at(-1)?.query).toMatchObject({ q: 'Autumn', page: '2' }))
    // Wait through the debounce window: the old draft must not overwrite navigation.
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(addressNow()).toContain('q=Autumn&page=2')
  })

  it('jumps straight to the last batch page on a narrow screen and keeps focus on the list', async () => {
    await page.viewport(320, 800)
    try {
      const seen: number[] = []
      await screen(
        {
          listBatches: (request: Request) => {
            const number = Number(request.query?.['page'] ?? 1)
            seen.push(number)
            return Effect.succeed({
              items: [listRow({ name: `Batch ${number}` })],
              total: 141,
              page: number,
              pageSize: 20,
              capabilities: { create: true },
            })
          },
        },
        '/assessment/batches?page=2',
      )
      const pager = page.getByTestId('batch-pager')
      await expect.element(pager).toHaveAttribute('data-page', '2')
      await pager.getByRole('button', { name: '8', exact: true }).click()
      await expect.element(page.getByRole('link', { name: /^Batch 8(?: |$)/ })).toBeVisible()
      expect(new Set(seen)).toEqual(new Set([2, 8]))
      expect(addressNow()).toContain('page=8')
      expect(document.activeElement).toBe(page.getByTestId('batch-list').element())
      const bounds = pager.element().getBoundingClientRect()
      expect(bounds.left).toBeGreaterThanOrEqual(0)
      expect(bounds.right).toBeLessThanOrEqual(321)
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it('resets the page and disables navigation while a new filter is loading', async () => {
    let finishDraft: (() => void) | undefined
    const listBatches = vi.fn((request: Request) => {
      if (request.query?.['status'] === 'draft') {
        return Effect.promise(
          () =>
            new Promise((resolve) => {
              finishDraft = () =>
                resolve({
                  items: [],
                  page: 1,
                  pageSize: 20,
                  total: 0,
                  capabilities: { create: true },
                })
            }),
        )
      }
      return Effect.succeed({
        items: [listRow()],
        page: Number(request.query?.['page'] ?? 1),
        pageSize: 20,
        total: 21,
        capabilities: { create: true },
      })
    })
    await screen({ listBatches }, '/assessment/batches')
    await expect.element(page.getByRole('button', { name: '下一页' })).toBeEnabled()

    await page.getByRole('radio', { name: '草稿' }).click()
    await expect.element(page.getByRole('button', { name: '下一页' })).toBeDisabled()
    expect(
      listBatches.mock.calls.some(
        ([request]) => request.query?.['page'] !== '1' && request.query?.['status'] === 'draft',
      ),
    ).toBe(false)
    finishDraft?.()
  })

  it('reads the server-owned running projection without walking active list pages', async () => {
    const pending = Array.from({ length: 20 }, (_, index) =>
      listRow({
        id: `pending-${String(index)}`,
        name: `Pending ${String(index)}`,
        currentPhaseId: null,
      }),
    )
    const running = listRow({
      id: 'older-running',
      name: '较早的进行中批次',
      status: 'active',
      currentPhaseId: ENTRY_PHASE_ID,
    })
    const listBatches = vi.fn((_request: Request) =>
      Effect.succeed({
        items: pending,
        nextCursor: null,
        total: pending.length,
        capabilities: { create: true },
      }),
    )
    const listMyStanding = vi.fn(() =>
      Effect.succeed({
        items: [],
        running: { items: [running], hasMore: false },
      }),
    )

    await screen({ listBatches, listMyStanding }, '/assessment/batches')
    await expect.element(page.getByRole('heading', { name: '较早的进行中批次' })).toBeVisible()
    expect(listBatches).toHaveBeenCalled()
    expect(listBatches.mock.calls.some(([request]) => request.query?.['status'] === 'active')).toBe(
      false,
    )
    expect(listMyStanding).toHaveBeenCalled()
  })

  it('keeps the running card and its selection through list filters, pages and searches', async () => {
    const running = [
      listRow({
        id: 'first-running',
        name: '进行中甲',
        status: 'active',
        currentPhaseId: ENTRY_PHASE_ID,
      }),
      listRow({
        id: 'second-running',
        name: '进行中乙',
        status: 'active',
        currentPhaseId: ENTRY_PHASE_ID,
      }),
    ]
    const listMyStanding = vi.fn(() =>
      Effect.succeed({ items: [], running: { items: running, hasMore: false } }),
    )
    const listBatches = vi.fn((request: Request) =>
      Effect.succeed({
        items: [listRow({ id: `${request.query?.status ?? 'all'}-${request.query?.page ?? '1'}` })],
        page: Number(request.query?.page ?? 1),
        pageSize: 20,
        total: 21,
        capabilities: { create: true },
      }).pipe(Effect.delay(30)),
    )
    const view = await screen({ listBatches, listMyStanding }, '/assessment/batches')
    try {
      await expect
        .element(page.getByTestId('batch-hero'))
        .toHaveAttribute('data-batch', 'first-running')
      await page.getByRole('button', { name: '下一个批次' }).click()
      await expect
        .element(page.getByTestId('batch-hero'))
        .toHaveAttribute('data-batch', 'second-running')
      const card = page.getByTestId('batch-hero').element()
      const calls = listMyStanding.mock.calls.length
      let replaced = false
      const changes = new MutationObserver(() => {
        if (!card.isConnected || document.querySelector('[data-testid="batch-hero-skeleton"]'))
          replaced = true
      })
      changes.observe(document.body, { childList: true, subtree: true })
      try {
        for (const [label, status] of [
          ['进行中', 'active'],
          ['已结束', 'archived'],
          ['草稿', 'draft'],
          ['全部', 'all'],
        ]) {
          await page.getByRole('radio', { name: label, exact: true }).click()
          await expect
            .poll(() => document.querySelector(`tr[data-batch="${status}-1"]`))
            .not.toBeNull()
          expect(page.getByTestId('batch-hero').element()).toBe(card)
        }
        await page.getByRole('button', { name: '下一页' }).click()
        await expect.poll(() => document.querySelector('tr[data-batch="all-2"]')).not.toBeNull()
        await page.getByRole('textbox', { name: '搜索批次名称' }).fill('秋季')
        await expect.poll(() => listBatches.mock.calls.at(-1)?.[0].query?.q).toBe('秋季')
        expect(page.getByTestId('batch-hero').element()).toBe(card)
        expect(replaced).toBe(false)
        expect(listMyStanding).toHaveBeenCalledTimes(calls)
      } finally {
        changes.disconnect()
      }
    } finally {
      await view.unmount()
    }
  })

  /** the hero's running card, held back until `finish` is called */
  const heldHero = async (duties: number, longName = false) => {
    const row = listRow(
      {
        ...(longName ? { name: '2026 学年度软件学院学生综合素质测评批次' } : {}),
        status: 'active',
        currentPhaseId: ENTRY_PHASE_ID,
        currentPhaseName: '正式填报',
      },
      [
        {
          phaseId: ENTRY_PHASE_ID,
          displayName: '正式填报',
          description: '',
          entryNote: '',
          status: 'current',
          entry: { kind: 'entered', at: '2026-01-01T00:00:00Z' },
        },
        {
          phaseId: REVIEW_PHASE_ID,
          displayName: '审核',
          description: '',
          entryNote: '',
          status: 'future',
          entry: { kind: 'planned', at: '2030-01-01T00:00:00Z' },
        },
      ],
    )
    let finish!: () => void
    const waiting = new Promise<void>((resolve) => {
      finish = resolve
    })
    const view = await screen(
      {
        listMyStanding: () =>
          Effect.promise(async () => {
            await waiting
            return {
              running: { items: [row], hasMore: false },
              items: [
                {
                  batchId: BATCH_ID,
                  reviewsWaiting: duties > 0 ? 2 : null,
                  myEntries:
                    duties > 1
                      ? {
                          toAnswer: 0,
                          toFix: 0,
                          draft: 1,
                          rejected: 0,
                          submitted: 0,
                          approved: 0,
                          filing: 'open',
                          continuable: { draft: true, toFix: true },
                        }
                      : null,
                },
              ],
            }
          }),
      },
      '/assessment/batches',
    )
    return { finish, view }
  }

  // A card is as tall as what it holds: a floor for the tallest shape left
  // a strip of nothing above the way in on every card that was not the
  // tallest, on a phone and on a wide screen alike.
  const packed = (card: Element) => {
    const gap = Number.parseFloat(getComputedStyle(card).rowGap) || 0
    const parts = [...card.children].map((part) => part.getBoundingClientRect())
    return parts.every((part, at) => at === 0 || part.top - parts[at - 1]!.bottom <= gap + 1)
  }

  // The skeleton is drawn in the shape most cards take - one line of name,
  // both lines of work - and to the pixel: there the card takes its place
  // without anything under it moving at all. Every other shape eases.
  const shapes = [
    { duties: 0, longName: false, common: false },
    { duties: 1, longName: false, common: false },
    { duties: 2, longName: false, common: true },
    { duties: 2, longName: true, common: false },
  ]
  for (const width of [390, 800, 900, 1280]) {
    for (const { duties, longName, common } of shapes) {
      it(`settles the hero from its skeleton at ${width}px with ${duties} agenda rows${longName ? ' and a long name' : ''}`, async () => {
        await page.viewport(width, 900)
        const { finish, view } = await heldHero(duties, longName)
        try {
          const skeleton = page.getByTestId('batch-hero-skeleton')
          await expect.element(skeleton).toBeVisible()
          const before = skeleton.element().getBoundingClientRect()
          finish()
          const card = page.getByTestId('batch-hero')
          await expect.element(card).toBeVisible()
          const after = card.element().getBoundingClientRect()
          expect(Math.abs(after.width - before.width)).toBeLessThan(1)
          expect(card.element().scrollHeight).toBeLessThanOrEqual(Math.ceil(after.height))
          // the common shape is the skeleton's own, at every width
          if (common) expect(Math.abs(after.height - before.height)).toBeLessThan(1)
          expect(packed(card.element())).toBe(true)
          // nor inside it: the way in follows the plan, whatever the work beside it
          for (const part of card.element().children) expect(packed(part)).toBe(true)
          // and the region around them comes to what it holds
          const region = page.getByTestId('batch-hero-region').element()
          await expect
            .poll(() =>
              Math.abs(
                region.getBoundingClientRect().height -
                  region.firstElementChild!.getBoundingClientRect().height,
              ),
            )
            .toBeLessThan(1)
        } finally {
          finish()
          await view.unmount()
          await page.viewport(1280, 800)
        }
      })
    }
  }

  // The two heights differ by a line or a row, and the list under the hero
  // slides by the difference instead of being knocked down it.
  for (const [duties, longName] of [
    [0, false],
    [2, true],
  ] as const) {
    it(`eases the hero region to the card's height with ${duties} agenda rows${longName ? ' and a long name' : ''}`, async () => {
      await commands.emulateMedia({ reducedMotion: 'no-preference' })
      await expect
        .poll(() => matchMedia('(prefers-reduced-motion: no-preference)').matches)
        .toBe(true)
      await page.viewport(390, 900)
      const { finish, view } = await heldHero(duties, longName)
      try {
        await expect.element(page.getByTestId('batch-hero-skeleton')).toBeVisible()
        const region = page.getByTestId('batch-hero-region').element() as HTMLElement
        // The region eases from a height its observer has written, a frame
        // after the skeleton is laid out; from `auto` nothing eases. Full
        // local runs had the card land before that frame: an empty inline
        // height, with the transition rule already in place.
        await expect.poll(() => region.style.height).not.toBe('')
        const from = region.getBoundingClientRect().height
        const transitions: string[] = []
        region.addEventListener('transitionrun', (event) => {
          if (event.target === region && event instanceof TransitionEvent)
            transitions.push(event.propertyName)
        })
        // what the region held when the card came, should it still not ease
        const before = `inline height '${region.style.height}', transition '${getComputedStyle(region).transitionProperty}', from ${String(from)}`
        finish()
        await expect
          .poll(() => transitions.includes('height'), {
            message: `no height transition ran; before the card: ${before}`,
          })
          .toBe(true)
        const contentHeight = () => region.firstElementChild!.getBoundingClientRect().height
        expect(Math.abs(contentHeight() - from)).toBeGreaterThan(4)
        await expect
          .poll(() => Math.abs(region.getBoundingClientRect().height - contentHeight()))
          .toBeLessThan(1)
      } finally {
        finish()
        await view.unmount()
        await commands.emulateMedia({ reducedMotion: 'reduce' })
        await page.viewport(1280, 800)
      }
    })
  }

  it('retries the running projection after it fails', async () => {
    let reachable = false
    let failedRequests = 0
    const running = listRow({
      id: 'hidden-running',
      name: '稍后恢复的进行中批次',
      status: 'active',
      currentPhaseId: ENTRY_PHASE_ID,
    })
    const listMyStanding = vi.fn(() => {
      if (!reachable) {
        failedRequests += 1
        return Effect.fail(apiError('SERVICE_UNAVAILABLE'))
      }
      return Effect.succeed({
        items: [],
        running: { items: [running], hasMore: false },
      })
    })

    const view = await screen({ listMyStanding }, '/assessment/batches')
    try {
      await vi.waitFor(() => expect(failedRequests).toBeGreaterThan(0), { timeout: 5_000 })
      const afterBoundedRetry = failedRequests
      await new Promise((resolve) => setTimeout(resolve, 500))
      expect(failedRequests).toBe(afterBoundedRetry)
      const state = () => document.querySelector('[data-slot="resource-state"]')
      expect(state()?.getAttribute('data-state')).toBe('unavailable')

      reachable = true
      await page.getByRole('button', { name: '重试' }).click()
      await expect.element(page.getByRole('heading', { name: running.name })).toBeVisible()
      expect(state()).toBeNull()
    } finally {
      await view.unmount()
    }
  })

  it('says when the running card is bounded and opens the matching list', async () => {
    await screen(
      {
        listMyStanding: () =>
          Effect.succeed({
            items: [],
            running: {
              items: [listRow({ status: 'active', currentPhaseId: ENTRY_PHASE_ID })],
              hasMore: true,
            },
          }),
      },
      '/assessment/batches',
    )

    await expect.element(page.getByTestId('running-overflow')).toBeVisible()
    await page.getByRole('button', { name: '在列表中查看' }).click()
    await expect.element(page.getByRole('radio', { name: '进行中' })).toBeChecked()
  })

  it('offers neither creation nor drafts to somebody who administers nothing', async () => {
    await screen(
      {
        listBatches: () =>
          Effect.succeed({
            items: [listRow({ status: 'active', currentPhaseId: ENTRY_PHASE_ID })],
            nextCursor: null,
            total: 1,
            capabilities: { create: false },
          }),
        listMyStanding: () =>
          Effect.succeed({
            items: [],
            running: {
              items: [listRow({ status: 'active', currentPhaseId: ENTRY_PHASE_ID })],
              hasMore: false,
            },
          }),
      },
      '/assessment/batches',
    )

    // a running round leads the page as its card, and sits in the table too
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    await expect.element(page.getByRole('link', { name: '2026 春季综测' })).toBeVisible()
    // the rounds they take part in are still theirs to read
    expect(page.getByRole('button', { name: '新建批次' }).elements()).toHaveLength(0)
    // and a filter that could only ever answer with an empty page is not offered
    expect(page.getByRole('radio', { name: '草稿' }).elements()).toHaveLength(0)
  })

  // A list that could not be read says what happened, on a card of its own
  // on the page's bare ground, under the page's own heading: another try
  // where one can help, and none for a reading the reader may not make.
  it('says a list it could not read by what went wrong, and reads it again on the word', async () => {
    let reachable = false
    await screen(
      {
        listBatches: () =>
          reachable
            ? Effect.succeed({
                items: [listRow()],
                nextCursor: null,
                total: 1,
                capabilities: { create: true },
              })
            : Effect.fail(apiError('SERVICE_UNAVAILABLE')),
      },
      '/assessment/batches',
    )
    const state = () => document.querySelector('[data-slot="resource-state"]')
    await vi.waitFor(() => expect(state()?.getAttribute('data-state')).toBe('unavailable'), {
      timeout: 8_000,
    })
    expect(state()?.querySelector('h2')).not.toBeNull()
    reachable = true
    await page.getByRole('button', { name: '重试' }).click()
    await expect.element(page.getByRole('link', { name: '2026 春季综测' })).toBeVisible()
    expect(state()).toBeNull()
  })

  it('offers no other try for a list the reader may not read', async () => {
    await screen(
      { listBatches: () => Effect.fail(apiError('ACCESS_DENIED')) },
      '/assessment/batches',
    )
    const state = () => document.querySelector('[data-slot="resource-state"]')
    await vi.waitFor(() => expect(state()?.getAttribute('data-state')).toBe('denied'))
    expect(state()?.querySelectorAll('button')).toHaveLength(0)
  })

  // The lines above the table are drawn from the reader's standing in the
  // round, not from the counts: the counts say WHAT a line says, the
  // standing says WHETHER there is one. Asserted through the rows' own
  // facts rather than through their words, which are copy.
  interface Filings {
    toAnswer: number
    toFix: number
    draft: number
    rejected: number
    submitted: number
    approved: number
    filing: 'open' | 'upcoming' | 'closed' | 'unreachable'
    continuable: { draft: boolean; toFix: boolean }
  }
  const NOTHING: Filings = {
    toAnswer: 0,
    toFix: 0,
    draft: 0,
    rejected: 0,
    submitted: 0,
    approved: 0,
    filing: 'open',
    // whatever was left, the reader could send it now
    continuable: { draft: true, toFix: true },
  }
  const STUCK = { draft: false, toFix: false }
  const standing = (mine: Partial<Filings> | null, reviewsWaiting: number | null) => ({
    listBatches: () =>
      Effect.succeed({
        items: [listRow({ status: 'active', currentPhaseId: ENTRY_PHASE_ID })],
        nextCursor: null,
        total: 1,
        capabilities: { create: true },
      }),
    listMyStanding: () =>
      Effect.succeed({
        items: [
          {
            batchId: BATCH_ID,
            myEntries: mine === null ? null : { ...NOTHING, ...mine },
            reviewsWaiting,
          },
        ],
        running: {
          items: [listRow({ status: 'active', currentPhaseId: ENTRY_PHASE_ID })],
          hasMore: false,
        },
      }),
  })

  const agendaStates = async () =>
    page
      .getByTestId('hero-agenda')
      .elements()
      .map((node) => node.getAttribute('data-agenda-state'))

  it('keeps a line for every standing the reader holds, empty or not', async () => {
    await screen(standing({}, 0), '/assessment/batches')
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    // a judge with an empty queue is still a judge, and somebody on the
    // roster who has filed nothing is still expected to - and the one with
    // something to get on with leads
    expect(await agendaStates()).toEqual(['none', 'clear'])
  })

  it('draws no line for a standing the reader does not hold', async () => {
    await screen(standing(null, null), '/assessment/batches')
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    expect(await agendaStates()).toEqual([])
  })

  it('puts what is waiting on the reader above what is not', async () => {
    // nothing in the queue, work of their own to redo: their own goes first
    await screen(standing({ toFix: 2 }, 0), '/assessment/batches')
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    expect(await agendaStates()).toEqual(['toFix', 'clear'])
  })

  // A draft or a claim sent back is something to get on with only while the
  // reader can edit and send it, which the server says; when nobody can, the
  // line says what was left and no longer asks, so it no longer leads either.
  const asking = async () =>
    page
      .getByTestId('hero-agenda')
      .elements()
      .map((node) => [
        node.getAttribute('data-agenda-state'),
        node.getAttribute('data-agenda-asks'),
      ])

  // Somebody every open question's review cannot reach has nothing they
  // could start: the line says why, the way each question says it on their
  // own page, and does not send them to file (§32.93③).
  it('does not ask somebody to file where no question they could file can reach review', async () => {
    try {
      for (const [width, height] of [
        [390, 844],
        [1280, 800],
      ] as const) {
        await page.viewport(width, height)
        const view = await screen(standing({ filing: 'unreachable' }, null), '/assessment/batches')
        try {
          await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
          const line = page.getByTestId('hero-agenda')
          await expect.element(line).toHaveAttribute('data-agenda-state', 'unreachable')
          await expect.element(line).toHaveAttribute('data-agenda-asks', 'false')
          expect(line.element().querySelector('[data-agenda-note]')).not.toBeNull()
        } finally {
          await view.unmount()
        }
      }
    } finally {
      // the width every other case here is written for
      await page.viewport(1280, 800)
    }
  })

  it('only reports drafts nobody can send now', async () => {
    await screen(
      standing({ draft: 1, filing: 'open', continuable: STUCK }, 0),
      '/assessment/batches',
    )
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    expect(await asking()).toEqual([
      ['clear', 'false'],
      ['draft', 'false'],
    ])
  })

  // a stage for finishing what was started takes no new filings, and still
  // waits on the reader to send their draft
  it('asks for a draft the reader can still send when new filings are over', async () => {
    await screen(
      standing({ draft: 1, filing: 'closed', continuable: { draft: true, toFix: false } }, 0),
      '/assessment/batches',
    )
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    expect(await asking()).toEqual([
      ['draft', 'true'],
      ['clear', 'false'],
    ])
  })

  it('leads on from a line that is asking, and from one that is only open', async () => {
    await screen(standing({ submitted: 3 }, 4), '/assessment/batches')
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    expect(await agendaStates()).toEqual(['waiting', 'submitted'])
    // the queue asks; filings already with the reviewers are the reader's
    // to look over whenever they like, so that line is open too
    await expect.element(page.getByRole('link', { name: '开始审核' })).toBeVisible()
    await expect.element(page.getByRole('link', { name: '查看' })).toBeVisible()
  })

  // A participant whose filings were all settled has not "not started", and
  // one who filed nothing is only told to start while filing is open. Each
  // line says the first thing still in play, what waits on the reader first.
  it.each([
    [{ approved: 4 }, 'approved'],
    [{ approved: 3, rejected: 1 }, 'rejected'],
    [{ rejected: 1, submitted: 2 }, 'rejected'],
    [{ submitted: 2, toAnswer: 1 }, 'toAnswer'],
    [{ toAnswer: 1, toFix: 1 }, 'toAnswer'],
    [{}, 'none'],
    [{ filing: 'upcoming' }, 'upcoming'],
    [{ filing: 'closed' }, 'missed'],
    [{ approved: 2, filing: 'closed' }, 'approved'],
    // a draft nobody can send now gives way to a refusal the reader may
    // still answer; while it can be sent the draft is the work, whether or
    // not new filings are taken
    [{ draft: 1, rejected: 1, filing: 'closed', continuable: STUCK }, 'rejected'],
    [{ toFix: 1, rejected: 1, filing: 'upcoming', continuable: STUCK }, 'rejected'],
    [{ toFix: 1, rejected: 1, continuable: { draft: true, toFix: false } }, 'rejected'],
    [{ draft: 1, rejected: 1 }, 'draft'],
    [
      { draft: 1, rejected: 1, filing: 'closed', continuable: { draft: true, toFix: false } },
      'draft',
    ],
  ] as const)('says what became of the reader’s filings: %o reads as %s', async (mine, state) => {
    await screen(standing(mine, null), '/assessment/batches')
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    expect(await agendaStates()).toEqual([state])
  })

  it('leads on from a line that asks nothing, in a quieter voice', async () => {
    await screen(standing(null, 0), '/assessment/batches')
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    expect(await agendaStates()).toEqual(['clear'])
    // every line in the block leads somewhere - a block where some lines
    // that look alike can be pressed and others cannot has no rule anybody
    // can state - and the ones asking nothing say so in a quieter word
    await expect.element(page.getByRole('link', { name: '查看' })).toBeVisible()
  })

  it('tells an empty result apart from an empty list', async () => {
    await screen(
      {
        listBatches: () =>
          Effect.succeed({ items: [], nextCursor: null, total: 0, capabilities: { create: true } }),
      },
      '/assessment/batches',
    )
    // nothing here yet: the emptiness says so and offers nothing of its own -
    // the way to make one is the page's own button, once
    const empty = page.getByTestId('batch-list-empty')
    await expect.element(empty).toHaveAttribute('data-empty', 'none')
    expect(page.getByRole('button', { name: '新建批次' }).elements()).toHaveLength(1)
    expect(empty.element().querySelector('button')).toBeNull()

    await page.getByRole('textbox', { name: '搜索批次名称' }).fill('不存在的名字')
    // now the same emptiness means the search matched nothing
    await expect.element(empty).toHaveAttribute('data-empty', 'search')
    await page.getByRole('textbox', { name: '搜索批次名称' }).fill('')
    await expect.element(empty).toHaveAttribute('data-empty', 'none')
    // and a filter that leaves nothing is a third answer
    await page.getByRole('radio', { name: /已结束/ }).click()
    await expect.element(empty).toHaveAttribute('data-empty', 'filtered')
  })

  it('keeps the search in the list\u2019s own row, beside its filters, whoever reads it', async () => {
    await page.viewport(1280, 800)
    await screen(
      {
        listBatches: () =>
          Effect.succeed({
            items: [],
            nextCursor: null,
            total: 0,
            capabilities: { create: false },
          }),
      },
      '/assessment/batches',
    )
    const search = page.getByRole('textbox', { name: '搜索批次名称' })
    await expect.element(search).toBeVisible()
    const filters = page.getByRole('radiogroup', { name: '状态' })
    const row = (element: Element) => element.getBoundingClientRect()
    const middle = (box: DOMRect) => box.top + box.height / 2
    expect(middle(row(search.element()))).toBeCloseTo(middle(row(filters.element())), 0)
    // and the title row carries nothing but the title for a reader who may not create
    const title = page.getByRole('heading', { name: '测评批次' }).element()
    expect(row(search.element()).top).toBeGreaterThan(row(title).bottom)
  })

  it('on a phone, says an empty list in the page rather than in a box, under the title in size', async () => {
    await page.viewport(390, 844)
    await screen(
      {
        listBatches: () =>
          Effect.succeed({
            items: [],
            nextCursor: null,
            total: 0,
            capabilities: { create: false },
          }),
      },
      '/assessment/batches',
    )
    const empty = page.getByTestId('batch-list-empty')
    await expect.element(empty).toHaveAttribute('data-empty', 'none')
    // no card around nothing
    const sheet = empty.element().parentElement!
    expect(getComputedStyle(sheet).boxShadow).toBe('none')
    expect(getComputedStyle(sheet).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    // the state is quieter than the page it is in
    const size = (element: Element) => Number.parseFloat(getComputedStyle(element).fontSize)
    const title = page.getByRole('heading', { name: '测评批次' }).element()
    const said = empty.element().querySelector('[data-slot="empty-title"]')!
    expect(size(said)).toBeLessThan(size(title))
    // no card above the list, so the list has no name of its own to tell it apart
    await expect.element(page.getByText('全部批次', { exact: true })).not.toBeVisible()
    // the search opens out of its glyph, in the title's row
    await page.getByRole('button', { name: '搜索批次名称' }).click()
    const box = page.getByRole('textbox', { name: '搜索批次名称' })
    await expect.element(box).toBeVisible()
    // and once open, whatever clip opened it lies outside the field, so its
    // border and focus ring are whole
    const reach = () => {
      for (let at: Element | null = box.element(); at !== null; at = at.parentElement) {
        const clip = getComputedStyle(at).clipPath
        if (clip.startsWith('inset(')) return clip
      }
      return 'none'
    }
    await expect.poll(reach).toMatch(/^(none|inset\(-8px)/)
    // closed, it folds back into the glyph and the title returns after it
    await page.getByRole('button', { name: '关闭' }).click()
    await expect.element(page.getByRole('button', { name: '搜索批次名称' })).toBeVisible()
    await expect.element(page.getByRole('heading', { name: '测评批次' })).toBeVisible()
    await vi.waitFor(() =>
      expect(document.querySelectorAll('input[name="batches-search"]')).toHaveLength(0),
    )
    await page.viewport(1280, 800)
  })

  const KATHMANDU = 'Asia/Kathmandu'
  // 23:00 in Kathmandu, 01:15 the next day on the Shanghai device
  const CLOSE = '2030-09-04T17:15:00.000Z'
  const runningIn = (
    timezone: string,
    { start = '2026-01-01T00:00:00.000Z', close = CLOSE }: { start?: string; close?: string } = {},
  ) => {
    const row = listRow({ status: 'active', currentPhaseId: ENTRY_PHASE_ID, timezone }, [
      {
        phaseId: ENTRY_PHASE_ID,
        displayName: '正式填报',
        description: '',
        entryNote: '',
        status: 'current',
        entry: { kind: 'entered', at: start },
      },
      {
        phaseId: REVIEW_PHASE_ID,
        displayName: '审核',
        description: '',
        entryNote: '',
        status: 'future',
        entry: { kind: 'planned', at: close },
      },
    ])
    return {
      listBatches: () =>
        Effect.succeed({
          items: [row],
          nextCursor: null,
          total: 1,
          capabilities: { create: true },
        }),
      listMyStanding: () =>
        Effect.succeed({ items: [], running: { items: [row], hasMore: false } }),
    }
  }

  it("shows the batch clock inline and the reader's clock on hover", async () => {
    await page.viewport(1280, 800)
    await screen(runningIn(KATHMANDU), '/assessment/batches')

    const deadline = page.getByTestId('stage-deadline')
    await expect.element(deadline).toHaveAttribute('data-moment', '09.04 23:00')
    const hint = deadline.element().querySelector('[data-local-time]') as HTMLElement
    expect(hint.textContent).toContain('09.04 23:00')
    expect(hint.textContent).not.toContain('UTC')
    expect(getComputedStyle(hint).textDecorationStyle).toBe('dashed')
    await userEvent.hover(hint)
    await expect
      .element(page.getByRole('tooltip'))
      .toHaveTextContent('本地时间：2030年9月5日 01:15')
    await userEvent.unhover(hint)
    expect(
      page.getByTestId('stage-axis').element().querySelectorAll('[data-local-time]'),
    ).toHaveLength(2)
    const when = page.getByTestId('batch-when')
    expect(when.element().textContent).toContain('2030.09.04')
    expect(when.element().querySelector('[data-local-time]')).not.toBeNull()
  })

  it("leaves a round's times bare where the device keeps its clock", async () => {
    await page.viewport(1280, 800)
    await screen(runningIn('Asia/Shanghai'), '/assessment/batches')

    await expect
      .element(page.getByTestId('stage-deadline'))
      .toHaveAttribute('data-moment', '09.05 01:15')
    await expect.element(page.getByTestId('batch-when')).toBeVisible()
    for (const slot of ['stage-deadline', 'stage-axis', 'batch-when']) {
      expect(page.getByTestId(slot).element().querySelector('[data-local-time]')).toBeNull()
    }
  })

  it('reads the endpoints of a stage axis on the batch clock across daylight saving', async () => {
    await page.viewport(1280, 800)
    // 12:00 in New York in January, at GMT-5; close at 23:59 in July, at GMT-4.
    await screen(
      runningIn(NEW_YORK, { start: '2026-01-10T17:00:00.000Z', close: SUMMER }),
      '/assessment/batches',
    )
    await expect
      .element(page.getByTestId('stage-deadline'))
      .toHaveAttribute('data-moment', '07.19 23:59')
    const axis = page.getByTestId('stage-axis')
    const end = axis.getByText('2030.07.19', { exact: true })
    await expect.element(end).toHaveAttribute('data-local-time', '')
    await end.hover()
    await expect
      .element(page.getByRole('tooltip'))
      .toHaveTextContent('本地时间：2030年7月20日 11:59')
  })

  it('opens a batch from the table and comes back', async () => {
    await screen({}, '/assessment/batches')
    await expect.element(page.getByRole('heading', { name: '测评批次' })).toBeVisible()

    await page.getByRole('link', { name: '2026 春季综测' }).click()
    // the batch says which one it is in the bar above its rail, not in a
    // heading the section would have to repeat
    await expect.element(page.getByText('2026 春季综测')).toBeVisible()

    await page.getByRole('link', { name: '全部测评' }).click()
    await expect.element(page.getByRole('heading', { name: '测评批次' })).toBeVisible()
  })
})

// The bar's countdown, which is arithmetic nothing else covers: two units at
// a time, and the smaller one dropped when it is empty.

const HOUR = 3600_000
const at = (ms: number) => new Date(Date.now() + ms).toISOString()
/** a round in its filing stage, with the next one due in so long */
const running = (untilNext: number) => [
  {
    phaseId: ENTRY_PHASE_ID,
    displayName: '正式填报',
    description: '',
    entryNote: '',
    status: 'current' as const,
    entry: { kind: 'entered' as const, at: at(-HOUR) },
  },
  {
    phaseId: REVIEW_PHASE_ID,
    displayName: '审核',
    description: '',
    entryNote: '',
    status: 'future' as const,
    entry: { kind: 'planned' as const, at: at(untilNext) },
  },
]

/** Rows below the clipping line do not paint. The last fitting row wins. */
function paintedClock(clock: Element): HTMLElement {
  const top = clock.getBoundingClientRect().top
  return [...clock.querySelectorAll<HTMLElement>('[data-slot="context-clock-row"]')].findLast(
    (row) => Math.abs(row.getBoundingClientRect().top - top) < 1,
  )!
}

describe('the countdown', () => {
  it('paints the same complete clock at wide and narrow widths before and after hydration', async () => {
    await commands.emulateMedia({ reducedMotion: 'no-preference' })
    const html = document.documentElement
    const locale = html.getAttribute('data-locale')
    html.setAttribute('data-locale', 'zh-CN')
    const host = document.createElement('div')
    host.style.fontSize = '14px'
    document.body.append(host)
    const errors: unknown[] = []
    let root: ReturnType<typeof hydrateRoot> | undefined
    try {
      const now = Date.now()
      const content = (
        <UiProvider scheme="light">
          <DocumentNow at={now}>
            <BatchProgress context="bar" timeline={running(27 * HOUR + 30 * 60_000)} />
          </DocumentNow>
        </UiProvider>
      )
      host.innerHTML = renderToString(content)
      const clock = host.querySelector<HTMLElement>('[data-testid="stage-clock"]')!
      const sample = (width: number) => {
        host.style.width = `${width}px`
        const row = paintedClock(clock)
        const text = row.querySelector<HTMLElement>('[data-slot="context-clock-text"]')!
        const bounds = text.getBoundingClientRect()
        const lane = clock.getBoundingClientRect()
        expect(bounds.left).toBeGreaterThanOrEqual(lane.left - 1)
        expect(bounds.right).toBeLessThanOrEqual(lane.right + 1)
        // A row can fit geometrically yet leak positioned badges over the
        // winning row. Check which row is actually on top at those points.
        const stageNames = clock.querySelectorAll('[data-slot="context-stage"]')
        for (const stageName of stageNames) {
          const at = stageName.getBoundingClientRect()
          const x = at.left + at.width / 2
          const y = at.top + at.height / 2
          if (x < lane.left || x >= lane.right || y < lane.top || y >= lane.bottom) continue
          expect(document.elementFromPoint(x, y)?.closest('[data-slot="context-clock-row"]')).toBe(
            row,
          )
        }
        expect(clock.getAnimations({ subtree: true })).toHaveLength(0)
        return [
          row.dataset['form'],
          row.querySelector('[data-slot="context-stage"]') !== null,
          row.querySelector('[data-slot="current-stage-label"]') !== null,
          row.querySelector('svg') !== null,
          text.textContent,
        ]
      }
      const widths = [58, 82, 160, 215, 320]
      const before = widths.map(sample)
      expect(before).toEqual([
        ['single', false, false, false, '剩余 1 天'],
        ['single', false, false, true, '剩余 1 天'],
        ['single', true, false, false, '剩余 1 天'],
        ['full', true, false, false, '剩余 1 天 3 小时'],
        ['full', true, true, true, '剩余 1 天 3 小时'],
      ])
      root = hydrateRoot(host, content, { onRecoverableError: (error) => errors.push(error) })
      await new Promise<void>((paint) =>
        requestAnimationFrame(() => requestAnimationFrame(() => paint())),
      )
      expect(widths.map(sample)).toEqual(before)
      expect(host.querySelector('[data-testid="stage-clock"]')).toBe(clock)
      expect(errors).toEqual([])
    } finally {
      root?.unmount()
      host.remove()
      if (locale === null) html.removeAttribute('data-locale')
      else html.setAttribute('data-locale', locale)
      await commands.emulateMedia({ reducedMotion: 'reduce' })
    }
  })

  it.each([
    ['zh-CN', '2025–2026 学年本科生综合素质测评及年度奖学金评定批次', '复审审核期'],
    [
      'en-US',
      '2025–2026 Annual Undergraduate Assessment and Scholarships',
      'Departmental Re-review and Independent Verification',
    ],
  ] as const)(
    'keeps the countdown and only shows a stage that fits in %s',
    async (locale, name, phase) => {
      const [current, next] = running(39 * HOUR)
      const timeline = [{ ...current!, displayName: phase }, next!]
      await page.viewport(1920, 900)
      await screen(
        {
          getBatch: () => Effect.succeed({ batch: batch({ name, status: 'active' }) }),
          getTimeline: () => Effect.succeed({ timeline }),
        },
        `/assessment/batches/${BATCH_ID}/phases`,
        locale,
      )
      const context = page.getByTestId('batch-context-bar')
      const clock = context.getByTestId('stage-clock')
      const title = context.getByText(name, { exact: true })
      try {
        await expect.element(clock).toBeVisible()
        for (const width of [1920, 1440, 1280, 1024, 900, 834, 800, 768, 767, 500, 390, 320]) {
          await page.viewport(width, 900)
          await expect.element(clock).toBeVisible()
          await expect.element(title).toHaveAttribute('title', name)
          // The viewport command can return before the new frame's resize
          // observers have run. Inspect the geometry once that frame paints.
          await new Promise<void>((paint) =>
            requestAnimationFrame(() => requestAnimationFrame(() => paint())),
          )
          const root = context.element()
          const ticker = clock.element()
          const lane = ticker.getBoundingClientRect()
          const row = paintedClock(ticker)
          const time = row.getBoundingClientRect()
          const phaseGroup = row.querySelector('[data-slot="context-stage"]')
          const titleBounds = title.element().getBoundingClientRect()
          expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1)
          expect(titleBounds.width).toBeGreaterThan(60)
          expect(time.right).toBeLessThanOrEqual(lane.right + 1)
          expect(time.width, `${width}px`).toBeGreaterThan(50)
          const words = row.querySelector<HTMLElement>('[data-slot="context-clock-text"]')!
          const wordBox = words.getBoundingClientRect()
          expect(wordBox.left).toBeGreaterThanOrEqual(time.left - 1)
          expect(wordBox.right).toBeLessThanOrEqual(time.right + 1)
          expect(
            Math.abs(
              words.getBoundingClientRect().top +
                words.offsetHeight / 2 -
                (lane.top + lane.height / 2),
            ),
          ).toBeLessThan(2)
          expect(words.scrollWidth).toBeLessThanOrEqual(words.clientWidth + 1)
          if (width === 1920) {
            expect(phaseGroup?.getBoundingClientRect().top).toBeGreaterThanOrEqual(lane.top)
            expect(phaseGroup?.querySelector('[data-slot="badge"]')).not.toBeNull()
            expect(phaseGroup?.querySelector('[data-slot="current-stage-label"]')).not.toBeNull()
          }
          if (width === 320) {
            if (locale === 'en-US') expect(phaseGroup).toBeNull()
            else expect(phaseGroup?.getBoundingClientRect().top).toBeGreaterThanOrEqual(lane.top)
            expect(
              phaseGroup?.querySelector('[data-slot="current-stage-label"]') ?? null,
            ).toBeNull()
          }
          if (width >= 768) expect(titleBounds.right).toBeLessThan(time.left)
          else {
            // the corner the shell lays its two keys over stays clear
            const named = title.element().closest('button')!.getBoundingClientRect()
            expect(named.right, `${width}px`).toBeLessThanOrEqual(width - 16 - 72)
          }
        }
      } finally {
        await page.viewport(1280, 800)
      }
    },
  )

  it('reserves the mobile flow height before the context module loads', async () => {
    await page.viewport(390, 844)
    let load!: (value: { default: typeof BatchContextBar }) => void
    const modulePending = new Promise<{ default: typeof BatchContextBar }>((resolve) => {
      load = resolve
    })
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: PAGES,
              slots: { 'workspace-shell/context': [{ id: 'assessment/batch-context', order: 0 }] },
            }),
        },
        assessment: assessmentStubs({
          getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
          getTimeline: () => Effect.succeed({ timeline: running(39 * 60_000) }),
        }),
      }),
      registry: {
        slots: {
          'workspace-shell/context': {
            'assessment/batch-context': lazy(() => modulePending),
          },
        },
      },
      route: `/assessment/batches/${BATCH_ID}/phases`,
      children: (
        <Routes>
          <Route element={<WorkspaceShell />}>
            <Route path="/assessment/batches/:batchId/phases" element={<div />} />
          </Route>
        </Routes>
      ),
    })
    const bones = page.getByTestId('head-bones')
    await expect.element(bones).toBeVisible()
    expect(bones.element().lastElementChild!.getBoundingClientRect().height).toBe(47)
    const shell = page.getByTestId('shell-context')
    const before = shell.element().getBoundingClientRect().height
    load({ default: BatchContextBar })
    await expect.element(page.getByTestId('stage-clock')).toBeVisible()
    expect(shell.element().getBoundingClientRect().height).toBe(before)
  })

  it('keeps the mobile context bar height while the batch and flow arrive', async () => {
    await page.viewport(390, 844)
    let answerBatch!: (value: { batch: ReturnType<typeof batch> }) => void
    let answerTimeline!: (value: { timeline: ReturnType<typeof running> }) => void
    const batchPending = new Promise<{ batch: ReturnType<typeof batch> }>((resolve) => {
      answerBatch = resolve
    })
    const timelinePending = new Promise<{ timeline: ReturnType<typeof running> }>((resolve) => {
      answerTimeline = resolve
    })
    await screen(
      {
        getBatch: () => Effect.promise(() => batchPending),
        getTimeline: () => Effect.promise(() => timelinePending),
      },
      `/assessment/batches/${BATCH_ID}/phases`,
    )
    const bar = page.getByTestId('batch-context-bar')
    await expect.element(bar).toHaveAttribute('data-loading', 'true')
    const before = bar.element().getBoundingClientRect().height
    const strip = bar.element().lastElementChild!
    expect(strip.getBoundingClientRect().height).toBe(47)
    answerBatch({ batch: batch({ status: 'active' }) })
    await expect.element(bar.getByText(batch().name)).toBeVisible()
    expect(strip.getBoundingClientRect().height).toBe(47)
    answerTimeline({ timeline: running(39 * 60_000 + 13_000) })
    await expect.element(page.getByTestId('stage-clock')).toBeVisible()
    await expect.poll(() => bar.element().hasAttribute('data-loading')).toBe(false)
    expect(Math.abs(bar.element().getBoundingClientRect().height - before)).toBeLessThan(1)
  })

  it('says two units, and drops the smaller one when it is empty', async () => {
    // two units is what a bar with room says; the phone case is below
    await page.viewport(1280, 800)
    await screen(
      {
        getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
        getTimeline: () => Effect.succeed({ timeline: running(27 * HOUR + 30 * 60_000) }),
      },
      `/assessment/batches/${BATCH_ID}/phases`,
    )
    // a day and change reads as days and hours, never down to the minute:
    // the units are the decision, the sentence around them is copy
    const clock = page.getByTestId('stage-clock')
    await expect.element(clock).toHaveAttribute('data-unit', 'days')
    await expect.element(clock).toHaveAttribute('data-count', '1')
    await expect.element(clock).toHaveAttribute('data-rest', '3')
  })

  it('says the larger unit alone when nothing is left under it', async () => {
    await page.viewport(1280, 800)
    await screen(
      {
        getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
        // a shade over three hours: exactly three would be two and
        // fifty-nine by the time the component reads the clock
        getTimeline: () => Effect.succeed({ timeline: running(3 * HOUR + 30_000) }),
      },
      `/assessment/batches/${BATCH_ID}/phases`,
    )
    const clock = page.getByTestId('stage-clock')
    await expect.element(clock).toHaveAttribute('data-unit', 'hours')
    await expect.element(clock).toHaveAttribute('data-count', '3')
    // nothing under it, so the smaller unit is not said at all
    await expect.element(clock).toHaveAttribute('data-rest', '0')
  })

  it('uses the plain stage without a label in the mobile flow strip', async () => {
    await page.viewport(390, 844)
    await screen(
      {
        getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
        getTimeline: () => Effect.succeed({ timeline: running(39 * 60_000) }),
      },
      `/assessment/batches/${BATCH_ID}/phases`,
    )
    const clock = page.getByTestId('stage-clock')
    await expect.element(clock).toHaveAttribute('data-unit', 'minutes')
    const phase = paintedClock(clock.element()).querySelector('[data-slot="context-stage"]')
    expect(phase?.textContent).toBe('正式填报')
    expect(phase?.querySelector('[data-slot="badge"]')).toBeNull()
    expect(phase?.querySelector('[data-slot="current-stage-label"]')).toBeNull()
    await page.viewport(1280, 800)
  })
})

/** some instance of the text the user can actually see: a phrase may render
    in both panes of a responsive layout, with CSS hiding one per viewport.
    The phrase is a fragment of the line it sits in, so the match is stated
    as a partial one - text locators are whole-string by default now. */
async function expectVisibleText(text: string) {
  await vi.waitFor(() => {
    const shown = page
      .getByText(text, { exact: false })
      .elements()
      .some((el) => (el as HTMLElement).checkVisibility())
    expect(shown).toBe(true)
  })
}

describe('the batch overview', () => {
  it('keeps the whole flow on the page, beside the desk', async () => {
    await page.viewport(1280, 800)
    await screen(
      {
        getBatch: () =>
          Effect.succeed({ batch: batch({ status: 'active', currentPhaseId: ENTRY_PHASE_ID }) }),
        getTimeline: () => Effect.succeed({ timeline: running(30 * HOUR) }),
      },
      `/assessment/batches/${BATCH_ID}`,
    )

    // the stage plan stands on the page itself now: the current stage and
    // its neighbours are readable without opening anything
    await expectVisibleText('正式填报')
    await expectVisibleText('审核')
    // read-only: nothing here offers to arrange the plan
    expect(page.getByTestId('phase-schedule').elements()).toHaveLength(0)
  })

  it('folds the stages the round has left behind, and opens them on a click', async () => {
    await page.viewport(1280, 800)
    const past = (name: string, hoursAgo: number) => ({
      phaseId: name,
      displayName: name,
      description: '',
      entryNote: '',
      status: 'ended' as const,
      entry: { kind: 'entered' as const, at: at(-hoursAgo * HOUR) },
    })
    await screen(
      {
        getBatch: () =>
          Effect.succeed({ batch: batch({ status: 'active', currentPhaseId: ENTRY_PHASE_ID }) }),
        getTimeline: () =>
          Effect.succeed({
            timeline: [
              past('预填报期', 96),
              past('资格核对', 72),
              past('材料补交', 48),
              past('初审', 24),
              ...running(30 * HOUR),
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}`,
    )

    // the rail opens on where the round is, not on where it started; the
    // strip beside it is the phone's copy and keeps every stage
    // exactly three stages are folded away, and none once it is opened
    await expect.element(page.getByTestId('flow-fold')).toHaveAttribute('data-count', '3')
    await page.getByTestId('flow-fold').click()
    expect(page.getByTestId('flow-fold').elements()).toHaveLength(0)
    await expect.element(page.getByRole('button', { name: /预填报期/ }).first()).toBeVisible()
  })

  it('says which items a stage alone opens, and that it admits only some people', async () => {
    await page.viewport(1280, 800)
    await screen(
      {
        getBatch: () =>
          Effect.succeed({ batch: batch({ status: 'active', currentPhaseId: ENTRY_PHASE_ID }) }),
        getTimeline: () =>
          Effect.succeed({
            timeline: [
              ...running(30 * HOUR),
              {
                phaseId: 'supplement',
                displayName: '补充提交',
                description: '',
                entryNote: '',
                status: 'future' as const,
                entry: { kind: 'pending' as const, at: null },
                scope: {
                  items: [{ id: 'language', title: '语言技能证书' }],
                  participantsLimited: true,
                },
              },
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}`,
    )

    await vi.waitFor(() =>
      expect(page.getByTestId('stage-scope').elements().length).toBeGreaterThan(0),
    )
    // only the stage that is limited says so; the rail and the phone strip
    // draw the same stages, so every mark there is must be this one
    const marks = page.getByTestId('stage-scope').elements()
    expect(marks.map((node) => node.getAttribute('data-items'))).toEqual(marks.map(() => '1'))
    expect(marks.map((node) => node.getAttribute('data-people'))).toEqual(
      marks.map(() => 'limited'),
    )
    // the item by its name, which is the fixture's own
    await expectVisibleText('语言技能证书')
  })

  it('says what a stage with no time is waiting for', async () => {
    await page.viewport(1280, 800)
    await screen(
      {
        getBatch: () =>
          Effect.succeed({ batch: batch({ status: 'active', currentPhaseId: ENTRY_PHASE_ID }) }),
        getTimeline: () =>
          Effect.succeed({
            timeline: [
              ...running(30 * HOUR),
              {
                phaseId: 'appeal',
                displayName: '申诉期',
                description: '',
                entryNote: '待学院审批名单后确定',
                status: 'future' as const,
                entry: { kind: 'pending' as const, at: null },
              },
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}`,
    )

    // the stage carries no time yet, which is the fact; the note under it
    // says why, and that note is the fixture's own words
    await vi.waitFor(() =>
      expect(page.getByTestId('stage-when').elements().length).toBeGreaterThan(0),
    )
    // the rail and the phone strip draw the same stages, so what is asserted
    // is that one of them carries no time and the others do - not how many
    // elements that comes to
    const whens = page
      .getByTestId('stage-when')
      .elements()
      .map((one) => one.getAttribute('data-when'))
    expect(whens).toContain('unscheduled')
    expect(whens).toContain('scheduled')
    await expectVisibleText('待学院审批名单后确定')
  })
})

describe('the batch note on the overview', () => {
  const noted = (descriptionMd: string | null) =>
    screen(
      {
        getBatch: () =>
          Effect.succeed({
            batch: batch({ status: 'active', currentPhaseId: ENTRY_PHASE_ID, descriptionMd }),
          }),
        getTimeline: () => Effect.succeed({ timeline: running(30 * HOUR) }),
      },
      `/assessment/batches/${BATCH_ID}`,
    )

  // What the managers wrote stands under what needs doing, in the small
  // markup a notice is written in - and nothing it was not meant to be.
  it('shows the note under the desk, in its markup and never as html', async () => {
    await page.viewport(1280, 800)
    await noted(
      [
        '请于**十月前**完成填报，详见[学校通知](https://example.edu/notice.pdf)',
        '',
        '- 身份证',
        '- 成绩单',
        '',
        '[点我](javascript:alert(1)) <b>不是标记</b> ![海报](https://example.edu/p.png)',
      ].join('\n'),
    )
    const note = page.getByTestId('batch-note')
    await expect.element(note.getByTestId('note-markdown')).toBeVisible()
    const body = note.element()
    expect(body.querySelector('strong')?.textContent).toBe('十月前')
    const links = [...body.querySelectorAll('a')]
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'https://example.edu/notice.pdf',
    ])
    expect(links[0]!.getAttribute('rel')).toBe('noopener noreferrer')
    expect([...body.querySelectorAll('li')].map((item) => item.textContent)).toEqual([
      '身份证',
      '成绩单',
    ])
    expect(body.querySelector('b, img, script')).toBeNull()
    expect(body.textContent).toContain('[点我](javascript:alert(1))')
    // background to the desk, so it comes after what needs doing
    const desk = page.getByRole('heading', { name: '待办' }).element()
    expect(desk.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('offers nothing to open when the note is short', async () => {
    await page.viewport(1280, 800)
    await noted('本批次为推免专项\n请于十月前完成填报')
    const note = page.getByTestId('batch-note')
    await expect.element(note.getByTestId('note-markdown')).toBeVisible()
    await expect.element(note).toHaveAttribute('data-long', 'false')
    expect(note.element().querySelector('button')).toBeNull()
  })

  it('folds a long note to about four lines, and reads it whole in a dialog', async () => {
    await page.viewport(1280, 800)
    await noted(Array.from({ length: 10 }, (_, n) => `第 ${String(n + 1)} 条说明`).join('\n'))
    const note = page.getByTestId('batch-note')
    await expect.element(note.getByTestId('note-markdown')).toBeVisible()
    await expect.element(note).toHaveAttribute('data-long', 'true')
    const shown = note.element().querySelector('[data-testid="note-markdown"]')!.parentElement!
    const line = parseFloat(getComputedStyle(shown).lineHeight)
    expect(Math.round(shown.getBoundingClientRect().height / line)).toBe(4)
    await note.getByRole('button', { name: '查看全部' }).click()
    const whole = page.getByTestId('batch-note-dialog')
    await expect.element(whole).toBeVisible()
    await expect.poll(() => whole.element().textContent).toContain('第 10 条说明')
  })

  it('says nothing where the managers wrote nothing', async () => {
    await page.viewport(1280, 800)
    await noted('   ')
    await expectVisibleText('正式填报')
    expect(page.getByTestId('batch-note').elements()).toHaveLength(0)
  })
})

describe('the batch lifecycle', () => {
  it('offers to delete a draft, and never says the word activate', async () => {
    const deleteBatch = vi.fn((_request: Request) => Effect.succeed({ deleted: true }))
    // the lifecycle lives on the settings page, not above every section
    await screen({ deleteBatch }, `/assessment/batches/${BATCH_ID}/settings`)

    // a draft has run nothing, so removing it loses only the setup
    await expect
      .element(page.getByTestId('batch-standing').first())
      .toHaveAttribute('data-standing', 'draft')
    expect(page.getByRole('button', { name: '激活' }).elements()).toHaveLength(0)
    await page.getByRole('button', { name: '删除批次' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '删除批次' }).click()
    await vi.waitFor(() => expect(deleteBatch).toHaveBeenCalledTimes(1))
    expect(deleteBatch.mock.calls[0]![0]).toMatchObject({ params: { batchId: BATCH_ID } })
  })

  it('saves the batch it is looking at, and sends only what it holds', async () => {
    const updateBatch = vi.fn((_request: Request) => Effect.succeed({ batch: batch() }))
    await screen({ updateBatch }, `/assessment/batches/${BATCH_ID}/settings`)

    // nothing to save until something differs from what was read
    await expect.element(page.getByRole('button', { name: '保存', exact: false })).toBeDisabled()
    await page.getByRole('textbox', { name: '名称' }).fill('2026 春季综测（改）')
    await page.getByRole('textbox', { name: '批次说明' }).fill('先行试点')
    await page.getByRole('button', { name: '保存', exact: false }).click()

    await vi.waitFor(() => expect(updateBatch).toHaveBeenCalledTimes(1))
    expect(updateBatch.mock.calls[0]![0]).toMatchObject({
      params: { batchId: BATCH_ID },
      payload: { name: '2026 春季综测（改）', descriptionMd: '先行试点' },
    })
  })

  it('searches time zones and saves only the selected identifier', async () => {
    const updateBatch = vi.fn((_request: Request) =>
      Effect.succeed({ batch: batch({ timezone: 'Asia/Tokyo' }) }),
    )
    await screen({ updateBatch }, `/assessment/batches/${BATCH_ID}/settings`)

    const zone = page.getByRole('combobox', { name: '批次时区' })
    const save = page.getByRole('button', { name: '保存', exact: false })
    await expect.element(zone).toHaveValue('Asia/Shanghai (UTC+08:00)')
    await expect.element(zone).toHaveAccessibleDescription(/不会改变已安排阶段/)
    await expect.element(save).toBeDisabled()
    await expect.element(zone).toHaveAttribute('aria-expanded', 'false')
    await zone.fill('Asia/Shang')
    await expect.element(zone).toHaveAttribute('aria-expanded', 'true')
    const shanghai = page.getByRole('option', { name: 'Asia/Shanghai 上海（UTC+08:00）' })
    await expect.element(shanghai).toBeVisible()
    const idLine = shanghai.getByText('Asia/Shanghai', { exact: true }).element()
    const detailLine = shanghai.getByText('上海（UTC+08:00）', { exact: true }).element()
    expect(idLine.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      detailLine.getBoundingClientRect().top,
    )

    await zone.fill('UTC+05:45')
    await expect
      .element(
        page.getByRole('option', { name: /^Asia\/Kat(?:hmandu|mandu) 加德满都（UTC\+05:45）$/ }),
      )
      .toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(zone).toHaveValue('Asia/Shanghai (UTC+08:00)')
    await expect.element(zone).toHaveAttribute('aria-expanded', 'false')
    await expect.element(save).toBeDisabled()

    await zone.fill('Asia/Tokyo')
    await expect
      .element(page.getByRole('option', { name: 'Asia/Tokyo 东京（UTC+09:00）' }))
      .toBeVisible()
    await userEvent.keyboard('{Enter}')
    await expect.element(zone).toHaveValue('Asia/Tokyo (UTC+09:00)')
    expect(updateBatch).not.toHaveBeenCalled()
    await save.click()

    await vi.waitFor(() => expect(updateBatch).toHaveBeenCalledTimes(1))
    expect(updateBatch.mock.calls[0]![0]).toMatchObject({
      params: { batchId: BATCH_ID },
      payload: { timezone: 'Asia/Tokyo' },
    })
  })

  it('uses an English search prompt and empty state in English batch settings', async () => {
    await screen({}, `/assessment/batches/${BATCH_ID}/settings`, 'en-US')
    const zone = page.getByRole('combobox', { name: 'Batch time zone' })
    await expect.element(zone).toHaveValue('Asia/Shanghai (UTC+08:00)')
    await expect.element(zone).toHaveAttribute('placeholder', 'Search by time zone or UTC offset')
    await zone.fill('UTC+9')
    await expect
      .element(page.getByRole('option', { name: 'Asia/Tokyo Tokyo (UTC+09:00)' }))
      .toBeVisible()
    await zone.fill('not a time zone')
    await expect.element(page.getByText('No matching time zones')).toBeVisible()
    await userEvent.keyboard('{Enter}{Escape}')
    await expect.element(zone).toHaveValue('Asia/Shanghai (UTC+08:00)')
  })

  // The window is stored [start, end): the day named by `end` is already
  // outside it. The settings page used to hand that day to the picker as the
  // last one, and send back whatever day was picked as the end - so the day
  // an administrator chose to end on was left out of the window.
  it('keeps the last day picked for the material window inside it', async () => {
    const updateBatch = vi.fn((_request: Request) => Effect.succeed({ batch: batch() }))
    await screen({ updateBatch }, `/assessment/batches/${BATCH_ID}/settings`)

    await expect
      .poll(() => document.querySelector('[data-slot="date-range-picker"]') !== null)
      .toBe(true)
    await userEvent.click(document.querySelector('[data-slot="date-range-picker"]')!)
    await expect.poll(() => document.querySelectorAll('table td button').length > 0).toBe(true)
    const dated = (label: string) =>
      Array.from(document.querySelectorAll('table td button')).find(
        (day) => !day.hasAttribute('data-hidden') && day.ariaLabel === label,
      ) as HTMLElement
    await userEvent.click(dated('2026年3月1日'))
    await userEvent.click(dated('2026年3月30日'))
    await page.getByRole('button', { name: '保存', exact: false }).click()

    await vi.waitFor(() => expect(updateBatch).toHaveBeenCalledTimes(1))
    expect(updateBatch.mock.calls[0]![0]).toMatchObject({
      payload: { materialRange: { start: '2026-03-01', end: '2026-03-31' } },
    })
  })

  it('says on the card the last day the material window takes', async () => {
    await screen(
      {
        listBatches: () =>
          Effect.succeed({
            items: [listRow({ status: 'active', currentPhaseId: ENTRY_PHASE_ID })],
            nextCursor: null,
            total: 1,
            capabilities: { create: true },
          }),
        listMyStanding: () =>
          Effect.succeed({
            items: [],
            running: {
              items: [listRow({ status: 'active', currentPhaseId: ENTRY_PHASE_ID })],
              hasMore: false,
            },
          }),
      },
      '/assessment/batches',
    )
    await expect
      .element(page.getByTestId('material-window').first())
      .toHaveAttribute('data-until', '2026-08-31')
  })

  it('says a scheduled batch has not begun, rather than calling it under way', async () => {
    await screen({
      getBatch: () => Effect.succeed({ batch: batch({ status: 'active', currentPhaseId: null }) }),
    })
    await expect
      .element(page.getByTestId('batch-standing'))
      .toHaveAttribute('data-standing', 'pending')
  })

  it('reopens an archived batch into a stage, and insists on a reason', async () => {
    const setBatchStatus = vi.fn((_request: Request) =>
      Effect.succeed({ batch: batch({ status: 'active' }) }),
    )
    await screen(
      {
        getBatch: () =>
          Effect.succeed({ batch: batch({ status: 'archived', currentPhaseId: ENTRY_PHASE_ID }) }),
        setBatchStatus,
      },
      `/assessment/batches/${BATCH_ID}/settings`,
    )

    await page.getByRole('button', { name: '重新开启' }).click()
    const dialog = page.getByRole('dialog')
    // neither half of it is optional: without both, reopening stays shut
    await expect.element(dialog.getByRole('button', { name: '重新开启' })).toBeDisabled()
    await dialog.getByLabelText('重新开启原因').fill('发现部分材料漏报')
    await dialog.getByLabelText('新增阶段').fill('补充填报期')
    await dialog.getByRole('button', { name: '重新开启' }).click()

    await vi.waitFor(() => expect(setBatchStatus).toHaveBeenCalledTimes(1))
    expect(setBatchStatus.mock.calls[0]![0]).toMatchObject({
      payload: {
        status: 'active',
        reason: '发现部分材料漏报',
        phase: { displayName: '补充填报期' },
        plannedEntryAt: null,
      },
    })
  })
})

describe('creating a batch', () => {
  // A batch is created with the people it covers, chosen from the units the
  // reader manages. With none, the dialog took a name and dates and then
  // offered an empty tree with one grey line under it; it says so first.
  it('says there is no unit to take participants from before anything is typed', async () => {
    await screen(
      { listScopeOptions: () => Effect.succeed({ nodes: [], orgTypes: [] }) },
      '/assessment/batches',
    )
    await page.getByRole('button', { name: '新建批次' }).click()
    const dialog = page.getByRole('dialog')
    await expect
      .element(dialog.getByTestId('new-batch-stuck'))
      .toHaveAttribute('data-kind', 'no-units')
    expect(dialog.getByRole('textbox', { name: '名称' }).elements()).toHaveLength(0)
    expect(dialog.getByRole('button', { name: '下一步' }).elements()).toHaveLength(0)
    await expect.element(dialog.getByRole('button', { name: '关闭' }).first()).toBeVisible()
  })

  it('walks two steps and picks units in place', async () => {
    const createBatch = vi.fn((_request: Request) =>
      Effect.succeed({ batch: { ...batch(), id: 'created' } }),
    )
    await screen({ createBatch }, '/assessment/batches')

    await page.getByRole('button', { name: '新建批次' }).click()
    const dialog = page.getByRole('dialog')

    // the second step is out of reach until the first one is answered
    await expect.element(dialog.getByRole('button', { name: '下一步' })).toBeDisabled()
    await dialog.getByRole('textbox', { name: '名称' }).fill('2026 秋季综测')
    // the calendar names a day by its whole date, so the day is matched inside it
    await dialog.getByRole('button', { name: '材料统计时间范围' }).click()
    await page
      .getByRole('button', { name: /月10日/ })
      .first()
      .click()
    await page
      .getByRole('button', { name: /月20日/ })
      .first()
      .click()
    await dialog.getByRole('button', { name: '下一步' }).click()

    // the units are chosen right here, not in a dialog stacked on this one
    await expect
      .element(dialog.getByRole('checkbox', { name: '软件学院', exact: false }))
      .toBeVisible()
    await dialog.getByRole('checkbox', { name: '软件学院', exact: false }).click()
    await dialog.getByRole('checkbox', { name: '学生', exact: false }).click()
    await dialog.getByRole('button', { name: '创建批次' }).click()

    await vi.waitFor(() => expect(createBatch).toHaveBeenCalledTimes(1))
    const sent = createBatch.mock.calls[0]![0].payload!
    expect(sent['name']).toBe('2026 秋季综测')
    // the units and types are the import's parameters, not a scope the batch
    // will carry afterwards
    expect(sent['import']).toEqual({ orgNodeIds: [NODE_ID], userTypeIds: [USER_ID] })
  })
})

describe('the stage plan', () => {
  const twoPhases = (over: { planned?: string | null; entered?: string | null } = {}) => ({
    phases: [
      phase({
        id: ENTRY_PHASE_ID,
        phaseKey: 'entry',
        displayName: '正式填报',
        ...(over.entered !== undefined ? { actualEntryAt: over.entered } : {}),
        ...(over.planned !== undefined ? { plannedEntryAt: over.planned } : {}),
      }),
      phase({ id: REVIEW_PHASE_ID, phaseKey: 'review', ordinal: 1, displayName: '审核整理' }),
    ],
    planFingerprint: 'plan-two',
  })

  it('builds a stage from nothing, and sends structure without any time', async () => {
    const putPhases = vi.fn((_request: Request) => Effect.succeed({ phases: [], warnings: [] }))
    await screen({ putPhases })

    await expect.element(page.getByTestId('phase-plan-empty')).toBeVisible()

    await page.getByRole('button', { name: '新增阶段', exact: true }).click()
    // a phase is named where a name has room to be read
    await page.getByTestId('phase-row').click()
    const details = page.getByRole('dialog')
    await details.getByLabelText('阶段名称').fill('正式填报')
    await details.getByRole('button', { name: '完成' }).click()
    expect(putPhases).not.toHaveBeenCalled()
    await page.getByRole('button', { name: '保存', exact: false }).click()

    await vi.waitFor(() => expect(putPhases).toHaveBeenCalledTimes(1))
    const sent = putPhases.mock.calls[0]![0]
    expect(sent.params).toMatchObject({ batchId: BATCH_ID })
    const plan = sent.payload!['phases'] as readonly Record<string, unknown>[]
    expect(plan).toHaveLength(1)
    expect(plan[0]).toMatchObject({ displayName: '正式填报', description: '' })
    // a plan write says what the phases are, never when they happen
    expect(plan[0]).not.toHaveProperty('plannedEntryAt')
  })

  it('offers a time to one stage at a time, from the top down', async () => {
    const schedulePhase = vi.fn((_request: Request) => Effect.succeed({ phases: [] }))
    await screen({ schedulePhase, getPhases: () => Effect.succeed(twoPhases()) })

    // the first unscheduled stage is the only one that can take a time; the
    // one behind it waits, which is a fact about the plan rather than the
    // sentence the row happens to print
    await expect.element(page.getByTestId('phase-schedule')).toBeVisible()
    expect(page.getByTestId('phase-schedule').elements()).toHaveLength(1)
    expect(
      page
        .getByTestId('phase-when')
        .elements()
        .filter((el) => el.getAttribute('data-when') === 'unscheduled'),
    ).toHaveLength(2)
  })

  it('withdraws a time from the last stage that has one', async () => {
    const schedulePhase = vi.fn((_request: Request) => Effect.succeed({ phases: [] }))
    await screen({
      schedulePhase,
      getPhases: () => Effect.succeed(twoPhases({ planned: '2027-09-05T16:00:00.000Z' })),
    })

    await page.getByRole('button', { name: '取消排期' }).click()
    const dialog = page.getByRole('alertdialog')
    await expect.element(dialog).toHaveAccessibleDescription(/2027年9月6日 00:00:00.*UTC\+08:00/)
    await dialog.getByRole('button', { name: '取消排期' }).click()

    await vi.waitFor(() => expect(schedulePhase).toHaveBeenCalledTimes(1))
    expect(schedulePhase.mock.calls[0]![0]).toMatchObject({
      params: { batchId: BATCH_ID, phaseId: ENTRY_PHASE_ID },
      payload: { plannedEntryAt: null },
    })
  })

  // Which stage is in hand is the clock's answer and the batch carries it.
  // Counting the rows that have been written down says something else while
  // a boundary that has passed waits to be ratified - and permanently once
  // a round is archived, where the last stage that ran is not a stage in
  // hand at all.
  it('takes the stage in hand from the round, not from what has been written down', async () => {
    await screen({
      // entered, and the round is over: nothing is in hand
      getBatch: () =>
        Effect.succeed({ batch: batch({ status: 'archived', currentPhaseId: null }) }),
      listBatches: () =>
        Effect.succeed({ items: [listRow({ status: 'archived' })], nextCursor: null, total: 1 }),
      getPhases: () => Effect.succeed(twoPhases({ entered: '2027-09-01T16:00:00.000Z' })),
    })

    await vi.waitFor(() => expect(page.getByTestId('phase-standing').elements()).toHaveLength(2))
    const standings = page
      .getByTestId('phase-standing')
      .elements()
      .map((node) => node.getAttribute('data-standing'))
    expect(standings).not.toContain('current')
  })

  it('enters the stage at the front of the queue on the spot', async () => {
    const advancePhase = vi.fn((_request: Request) => Effect.succeed({ phases: [] }))
    await screen({
      advancePhase,
      getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
      listBatches: () =>
        Effect.succeed({ items: [listRow({ status: 'active' })], nextCursor: null, total: 1 }),
      getPhases: () => Effect.succeed(twoPhases()),
    })

    // starting now lives with scheduling: they are the same decision
    await page.getByTestId('phase-schedule').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('radio', { name: /立即开始/ }).click()
    await dialog.getByRole('button', { name: '立即开始' }).click()

    await vi.waitFor(() => expect(advancePhase).toHaveBeenCalledTimes(1))
    expect(advancePhase.mock.calls[0]![0]).toMatchObject({
      payload: { to: ENTRY_PHASE_ID },
    })
  })

  it('offers only the permissions a stage may govern', async () => {
    await screen({ getPhases: () => Effect.succeed(twoPhases()) })

    await page.getByTestId('phase-row').first().click()
    const panel = page.getByRole('dialog')

    // the gate's own registry, and nothing else: the actions themselves,
    // not the words the interface happens to name them with
    const offered = panel
      .getByRole('checkbox')
      .elements()
      .map((box) => box.getAttribute('data-permission'))
    expect(offered).toContain('assessment.entry.submit')
    expect(offered).toContain('assessment.review.process')
    // its own switch: an appeal window opens reviewing without opening escalations
    expect(offered).toContain('assessment.review.escalate')
    // mid-escalation rejection stopped being a phase's word: the ladder's
    // own rules carry it now (§32.66)
    expect(offered).not.toContain('assessment.review.reject-intermediate')
    // nothing from outside the gate's registry - no login, no organization
    // administration, no batch administration
    expect(offered.some((code) => code !== null && !code.startsWith('assessment.'))).toBe(false)
    // and nothing the product does not offer yet: filing on a participant's
    // behalf has no act behind it (ruling of 2026-09-25 #22)
    expect(offered).not.toContain('assessment.entry.proxy')
    expect(offered).toHaveLength(12)
  })

  it('fills one stage from a stage preset, as a starting point only', async () => {
    const putPhases = vi.fn((_request: Request) => Effect.succeed({ phases: [], warnings: [] }))
    await screen({ putPhases, getPhases: () => Effect.succeed(twoPhases()) })

    await page.getByTestId('phase-row').first().click()
    const panel = page.getByRole('dialog')
    await panel.getByLabelText('应用阶段模板').selectOptions('填报阶段预设')
    await panel.getByRole('button', { name: '应用' }).click()
    await expect.element(panel.getByRole('checkbox', { name: '提交审核' })).toBeChecked()
    await expect.element(panel.getByRole('checkbox', { name: '发起申诉' })).not.toBeChecked()
    await panel.getByRole('button', { name: '完成' }).click()

    await page.getByRole('button', { name: '保存', exact: false }).click()
    await vi.waitFor(() => expect(putPhases).toHaveBeenCalledTimes(1))
    const plan = putPhases.mock.calls[0]![0].payload!['phases'] as readonly Record<
      string,
      unknown
    >[]
    expect(plan[0]).toMatchObject({
      displayName: '正式填报',
      permissionProfile: ['assessment.entry.create', 'assessment.entry.submit'],
    })
  })

  it.each(['phase', 'timeline'] as const)(
    'offers the 51st %s template and retries a failed later page',
    async (kind) => {
      let failNext = true
      const listTemplates = vi.fn((request: Request) => {
        const requestedKind = request.query?.['kind']
        const next = request.query?.['cursor'] !== undefined
        if (requestedKind !== kind) return templates(request)
        if (next && failNext) return Effect.fail(apiError('SERVICE_UNAVAILABLE'))
        const names = next ? [51] : Array.from({ length: 50 }, (_, index) => index + 1)
        return Effect.succeed({
          items: names.map((number) => ({
            id: `template-${number}`,
            name: `Template ${number}`,
            kind,
            version: 1,
            phases: [
              {
                phaseKey: 'entry',
                displayName: `Template stage ${number}`,
                description: '',
                permissionProfile: ['assessment.entry.create'],
                itemScope: [],
                participantScope: [],
              },
            ],
          })),
          nextCursor: next ? null : 'next-template-page',
        })
      })
      const putPhases = vi.fn((_request: Request) => Effect.succeed({ phases: [], warnings: [] }))
      await screen({ listTemplates, putPhases, getPhases: () => Effect.succeed(twoPhases()) })
      if (kind === 'phase') await page.getByTestId('phase-row').first().click()
      else {
        await page.getByRole('button', { name: '编辑阶段', exact: false }).click()
        await page.getByRole('button', { name: '从模板添加', exact: false }).click()
      }
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('button', { name: '加载更多', exact: true }).click()
      await expect.element(dialog.getByRole('button', { name: '重试', exact: true })).toBeVisible()
      failNext = false
      await dialog.getByRole('button', { name: '重试', exact: true }).click()
      await dialog
        .getByLabelText(kind === 'phase' ? '应用阶段模板' : '时间线', { exact: false })
        .selectOptions('Template 51')
      if (kind === 'phase') {
        await dialog.getByRole('button', { name: '应用', exact: true }).click()
        await expect
          .element(dialog.getByRole('textbox', { name: '阶段名称' }))
          .toHaveValue('Template stage 51')
      } else {
        await dialog.getByRole('button', { name: '从模板添加', exact: false }).click()
        await vi.waitFor(() => expect(putPhases).toHaveBeenCalledTimes(1))
        expect(putPhases.mock.calls[0]![0].payload).toMatchObject({ fromTemplateId: 'template-51' })
      }
      expect(
        listTemplates.mock.calls.some(
          ([request]) =>
            request.query?.['kind'] === kind && request.query?.['cursor'] === 'next-template-page',
        ),
      ).toBe(true)
    },
  )

  it('adds a timeline template to the end, server-side', async () => {
    const putPhases = vi.fn((_request: Request) => Effect.succeed({ phases: [], warnings: [] }))
    await screen({ putPhases, getPhases: () => Effect.succeed(twoPhases()) })

    await page.getByRole('button', { name: '编辑阶段', exact: false }).click()
    await page.getByRole('button', { name: '从模板添加', exact: false }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabelText('时间线', { exact: false }).selectOptions('常规四阶段')
    await dialog.getByRole('button', { name: '从模板添加', exact: false }).click()

    await vi.waitFor(() => expect(putPhases).toHaveBeenCalledTimes(1))
    // the server copies the template, so the provenance it records is its own
    expect(putPhases.mock.calls[0]![0]).toMatchObject({
      params: { batchId: BATCH_ID },
      payload: { fromTemplateId: TIMELINE_ID },
    })
  })

  // A save restates the whole plan. Naming the plan the edit began from is
  // what lets the server refuse one written over somebody else's change,
  // instead of quietly putting the old plan back.
  it('names the plan an edit began from when it saves', async () => {
    const putPhases = vi.fn((_request: Request) =>
      Effect.fail(
        Object.assign(new Error('ASSESSMENT_PLAN_INVALID'), {
          _tag: 'ASSESSMENT_PLAN_INVALID',
          refusals: [{ reason: 'plan-changed', phaseId: null }],
        }),
      ),
    )
    await screen({ putPhases, getPhases: () => Effect.succeed(twoPhases()) })

    await page.getByTestId('phase-row').nth(1).click()
    const panel = page.getByRole('dialog')
    await panel.getByLabelText('阶段名称').fill('审核整理期')
    await panel.getByRole('button', { name: '完成' }).click()
    await page.getByRole('button', { name: '保存', exact: false }).click()

    await vi.waitFor(() => expect(putPhases).toHaveBeenCalledTimes(1))
    expect(putPhases.mock.calls[0]![0]).toMatchObject({
      payload: { expectedPlanFingerprint: 'plan-two' },
    })
    // refused, the edit is still there to be discarded or kept
    await expect.element(page.getByText('审核整理期').first()).toBeVisible()
  })

  it('says what was refused, next to the stage it names', async () => {
    await screen({
      getPhases: () => Effect.succeed(twoPhases()),
      putPhases: () =>
        Effect.fail(
          Object.assign(new Error('ASSESSMENT_PLAN_INVALID'), {
            _tag: 'ASSESSMENT_PLAN_INVALID',
            refusals: [{ reason: 'scheduled-phase-immutable', phaseId: REVIEW_PHASE_ID }],
          }),
        ),
    })

    await page.getByTestId('phase-row').nth(1).click()
    const panel = page.getByRole('dialog')
    await panel.getByLabelText('阶段名称').fill('审核整理期')
    await panel.getByRole('button', { name: '完成' }).click()
    await page.getByRole('button', { name: '保存', exact: false }).click()
    await expect
      .element(page.getByTestId('phase-refusal'))
      .toHaveAttribute('data-reason', 'scheduled-phase-immutable')
  })

  it('marks the rows an edit changed, and holds the tab until they are saved', async () => {
    await screen({ getPhases: () => Effect.succeed(twoPhases()) })
    await vi.waitFor(() => expect(page.getByTestId('phase-row').elements()).toHaveLength(2))

    // whether the browser would ask before the tab went, as the page answers it
    const held = () => {
      const leaving = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(leaving)
      return leaving.defaultPrevented
    }
    expect(held()).toBe(false)

    await page.getByTestId('phase-row').nth(1).getByText('审核整理').click()
    const panel = page.getByRole('dialog')
    await panel.getByLabelText('阶段名称').fill('审核整理期')
    await panel.getByRole('button', { name: '完成' }).click()

    // the row that changed says so, and the one that did not stays quiet
    const unsaved = () =>
      page
        .getByTestId('phase-standing')
        .elements()
        .map((node) => node.getAttribute('data-unsaved'))
    await vi.waitFor(() => expect(unsaved()).toEqual(['false', 'true']))
    expect(held()).toBe(true)

    // discarded, there is nothing left to lose
    await page.getByRole('button', { name: '取消', exact: true }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '放弃修改' }).click()
    await vi.waitFor(() => expect(unsaved()).toEqual(['false', 'false']))
    expect(held()).toBe(false)
  })

  describe('a stage that opens only some items', () => {
    const PAPER_ID = 'c0000000-0000-4000-8000-000000000000'
    const GROUP_ID = 'c1111111-1111-4111-8111-111111111111'
    const LANGUAGE_ID = 'c2222222-2222-4222-8222-222222222222'
    const CONTEST_ID = 'c3333333-3333-4333-8333-333333333333'
    const item = (id: string, title: string, sortOrder: number) => ({
      id,
      batchId: BATCH_ID,
      itemType: 'evidence',
      title,
      scoreGroupId: GROUP_ID,
      maxEntries: null,
      sortOrder,
      status: 'active',
      voidReason: null,
      currentRevision: null,
      createdAt: '2026-03-01T00:00:00.000Z',
    })
    const paper = {
      listItems: () =>
        Effect.succeed({
          items: [item(LANGUAGE_ID, '语言技能证书', 0), item(CONTEST_ID, '学科竞赛获奖', 1)],
          capabilities: { canManage: true },
        }),
      listScoreGroups: () =>
        Effect.succeed({
          groups: [
            {
              id: PAPER_ID,
              parentGroupId: null,
              name: '综合素质',
              cap: null,
              floor: null,
              sortOrder: 0,
              itemCount: 0,
            },
            {
              id: GROUP_ID,
              parentGroupId: PAPER_ID,
              name: '创新实践',
              cap: null,
              floor: null,
              sortOrder: 0,
              itemCount: 2,
            },
          ],
          version: 1,
          capabilities: { canManage: true },
        }),
    }
    /** a filing stage, then a supplementary one as the test states it */
    const plan = (supplement: Partial<PhaseDto> = {}) => ({
      phases: [
        phase({
          id: ENTRY_PHASE_ID,
          phaseKey: 'entry',
          displayName: '正式填报',
          permissionProfile: ['assessment.entry.create', 'assessment.entry.submit'],
        }),
        phase({
          id: REVIEW_PHASE_ID,
          phaseKey: 'supplement',
          ordinal: 1,
          displayName: '补充提交',
          permissionProfile: ['assessment.entry.create', 'assessment.entry.submit'],
          ...supplement,
        }),
      ],
      planFingerprint: 'plan-scoped',
    })
    const sent = (putPhases: { mock: { calls: [Request][] } }) =>
      putPhases.mock.calls[0]![0].payload!['phases'] as readonly Record<string, unknown>[]

    it('limits a stage to the items ticked, and sends only the allowance it changed', async () => {
      const putPhases = vi.fn((_request: Request) => Effect.succeed({ phases: [], warnings: [] }))
      await screen({ ...paper, putPhases, getPhases: () => Effect.succeed(plan()) })

      await page.getByTestId('phase-row').nth(1).getByText('补充提交').click()
      const panel = page.getByRole('dialog')
      await panel.getByRole('radio', { name: '仅部分项目' }).click()
      // chosen, and nothing ticked yet: the stage would still open everything
      await expect.element(panel.getByTestId('phase-scope-unpicked')).toBeVisible()
      await panel.getByRole('checkbox', { name: '语言技能证书' }).click()
      await panel.getByRole('button', { name: '完成' }).click()

      // the row says it is limited, and to how many
      await expect
        .element(page.getByTestId('phase-row').nth(1).getByTestId('phase-scope'))
        .toHaveAttribute('data-items', '1')

      await page.getByRole('button', { name: '保存', exact: false }).click()
      await vi.waitFor(() => expect(putPhases).toHaveBeenCalledTimes(1))
      const phases = sent(putPhases)
      expect(phases[1]).toMatchObject({ itemScope: [LANGUAGE_ID] })
      // a stage nobody limited says nothing about it, so its stored
      // allowance is left alone rather than restated
      expect(phases[0]).not.toHaveProperty('itemScope')
      expect(phases[0]).not.toHaveProperty('participantScope')
      expect(phases[1]).not.toHaveProperty('participantScope')
    })

    it('opens every item again when the limit is taken off', async () => {
      const putPhases = vi.fn((_request: Request) => Effect.succeed({ phases: [], warnings: [] }))
      await screen({
        ...paper,
        putPhases,
        getPhases: () => Effect.succeed(plan({ itemScope: [LANGUAGE_ID] })),
      })

      await expect
        .element(page.getByTestId('phase-row').nth(1).getByTestId('phase-scope'))
        .toHaveAttribute('data-items', '1')
      await page.getByTestId('phase-row').nth(1).getByText('补充提交').click()
      const panel = page.getByRole('dialog')
      await expect.element(panel.getByRole('checkbox', { name: '语言技能证书' })).toBeChecked()
      await panel.getByRole('radio', { name: '全部项目' }).click()
      await panel.getByRole('button', { name: '完成' }).click()
      expect(page.getByTestId('phase-scope').elements()).toHaveLength(0)

      await page.getByRole('button', { name: '保存', exact: false }).click()
      await vi.waitFor(() => expect(putPhases).toHaveBeenCalledTimes(1))
      // cleared is said out loud: an absent allowance would keep the old one
      expect(sent(putPhases)[1]).toMatchObject({ itemScope: [] })
    })

    it('offers no item limit to a stage that opens no filing', async () => {
      await screen({
        ...paper,
        getPhases: () => Effect.succeed(plan({ permissionProfile: ['assessment.review.process'] })),
      })

      await page.getByTestId('phase-row').nth(1).getByText('补充提交').click()
      const panel = page.getByRole('dialog')
      await expect.element(panel.getByRole('radio', { name: '仅部分项目' })).toBeDisabled()
    })

    it('holds still the allowance a stage that has ended ran under', async () => {
      await screen({
        ...paper,
        getBatch: () =>
          Effect.succeed({ batch: batch({ status: 'active', currentPhaseId: REVIEW_PHASE_ID }) }),
        getPhases: () =>
          Effect.succeed({
            phases: [
              phase({
                id: ENTRY_PHASE_ID,
                phaseKey: 'entry',
                displayName: '正式填报',
                actualEntryAt: '2026-03-01T00:00:00.000Z',
                permissionProfile: ['assessment.entry.create'],
                itemScope: [CONTEST_ID],
              }),
              phase({
                id: REVIEW_PHASE_ID,
                phaseKey: 'review',
                ordinal: 1,
                displayName: '审核整理',
                actualEntryAt: '2026-03-08T00:00:00.000Z',
              }),
            ],
            planFingerprint: 'plan-ended',
          }),
      })

      await page.getByTestId('phase-row').first().getByText('正式填报').click()
      const panel = page.getByRole('dialog')
      await expect.element(panel.getByRole('radio', { name: '全部项目' })).toBeDisabled()
      await expect.element(panel.getByRole('checkbox', { name: '学科竞赛获奖' })).toBeDisabled()
    })

    it('opens a stage kept to some people to everybody again', async () => {
      const putPhases = vi.fn((_request: Request) => Effect.succeed({ phases: [], warnings: [] }))
      await screen({
        ...paper,
        putPhases,
        getPhases: () => Effect.succeed(plan({ participantScope: [PARTICIPANT_ID] })),
      })

      await expect
        .element(page.getByTestId('phase-row').nth(1).getByTestId('phase-scope'))
        .toHaveAttribute('data-people', 'limited')
      await page.getByTestId('phase-row').nth(1).getByText('补充提交').click()
      const panel = page.getByRole('dialog')
      await panel.getByRole('radio', { name: '全部参评人' }).click()
      await panel.getByRole('button', { name: '完成' }).click()

      await page.getByRole('button', { name: '保存', exact: false }).click()
      await vi.waitFor(() => expect(putPhases).toHaveBeenCalledTimes(1))
      expect(sent(putPhases)[1]).toMatchObject({ participantScope: [] })
      expect(sent(putPhases)[1]).not.toHaveProperty('itemScope')
    })
  })

  // A round's times are the school's times. The suite's device keeps
  // Shanghai's clock (the browser config pins it); Kathmandu runs 2:15
  // behind it, an offset no other zone shares, so a time read or typed on
  // the device's clock instead of the batch's cannot pass for the right one.
  const ZONE = 'Asia/Kathmandu'
  const zoned = () => Effect.succeed({ batch: batch({ timezone: ZONE }) })

  it("reads a stage's time on the batch's clock, and says whose clock that is", async () => {
    await screen({
      getBatch: zoned,
      // 18:15 UTC: midnight in Kathmandu, 02:15 the next day on the device
      getPhases: () => Effect.succeed(twoPhases({ planned: '2027-09-04T18:15:00.000Z' })),
    })

    // the time as the reader reads it, against the same moment spelled on
    // each clock: the batch's, and the device's it must not be
    const spelled = (timeZone: string) =>
      new Intl.DateTimeFormat('zh-CN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone,
      }).format(new Date('2027-09-04T18:15:00.000Z'))
    expect(spelled(ZONE)).not.toBe(spelled('Asia/Shanghai'))
    await vi.waitFor(() => {
      const planned = page
        .getByTestId('phase-when')
        .elements()
        .find((node) => node.getAttribute('data-when') === 'planned')
      expect(planned?.querySelector('[data-slot="phase-time"]')?.textContent).toBe(spelled(ZONE))
    })
    await expect.element(page.getByTestId('batch-zone')).toHaveAttribute('data-zone', ZONE)
    await expect.element(page.getByTestId('batch-zone')).toHaveAttribute('data-device', 'different')
    // The page keeps the clock beside the plan; the entry notice is in the toaster.
    const notice = page.getByText(/^本批次的时间按.+显示，可能与你的本地时间不同。$/)
    await expect.element(notice).toBeVisible()
    expect(notice.element().closest('[data-slot="toaster"]')).not.toBeNull()
  })

  it('keeps each local time endpoint on its own line with balanced padding', async () => {
    await page.viewport(320, 800)
    try {
      await renderScreen({
        client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
        children: (
          <BatchLocalTime
            zone="UTC"
            at="2026-09-09T16:00:00.000Z"
            until={Date.parse('2026-09-30T16:00:00.000Z')}
          >
            9月9日 16:00 – 9月30日 16:00
          </BatchLocalTime>
        ),
      })
      await page.getByText('9月9日 16:00 – 9月30日 16:00').hover()
      const tip = page.getByRole('tooltip')
      await expect
        .element(tip)
        .toHaveTextContent('本地时间：2026年9月10日 00:00 至 2026年10月1日 00:00')
      const box = tip.element()
      const endpoint = (label: string) => {
        const range = document.createRange()
        range.selectNodeContents(tip.getByText(label, { exact: true }).element())
        expect(range.getClientRects().length).toBe(1)
        return range.getBoundingClientRect()
      }
      const start = endpoint('本地时间：2026年9月10日 00:00')
      const end = endpoint('至 2026年10月1日 00:00')
      expect(start.bottom).toBeLessThanOrEqual(end.top)
      expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth + 1)
      const bounds = box.getBoundingClientRect()
      for (const words of [start, end]) {
        const left = words.left - bounds.left
        const right = bounds.right - words.right
        expect(Math.min(left, right)).toBeGreaterThan(0)
        expect(Math.abs(left - right)).toBeLessThan(2)
      }
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it('offers local time for a planned batch start in the context bar', async () => {
    await page.viewport(1280, 800)
    const opens = '2030-09-04T17:15:00.000Z'
    await screen({
      getBatch: () => Effect.succeed({ batch: batch({ status: 'active', timezone: ZONE }) }),
      getTimeline: () =>
        Effect.succeed({
          timeline: [
            {
              phaseId: ENTRY_PHASE_ID,
              displayName: '正式填报',
              description: '',
              entryNote: '',
              status: 'future' as const,
              entry: { kind: 'planned' as const, at: opens },
            },
          ],
        }),
    })

    const clock = page.getByTestId('stage-clock')
    await expect.element(clock).toHaveAttribute('data-span', 'starts')
    const planned = clock.getByText('2030年9月4日 23:00', { exact: true })
    await expect.element(planned).toHaveAttribute('data-local-time', '')
    await planned.hover()
    await expect
      .element(page.getByRole('tooltip'))
      .toHaveTextContent('本地时间：2030年9月5日 01:15')
  })

  it('says nothing about the device when it keeps the batch its own clock', async () => {
    await screen({
      getPhases: () => Effect.succeed(twoPhases({ planned: '2027-09-04T16:00:00.000Z' })),
    })

    await expect.element(page.getByTestId('batch-zone')).toHaveAttribute('data-device', 'same')
  })

  it("takes a stage's time as typed on the batch's clock", async () => {
    const schedulePhase = vi.fn((_request: Request) => Effect.succeed({ phases: [] }))
    await screen({ schedulePhase, getBatch: zoned, getPhases: () => Effect.succeed(twoPhases()) })

    await page.getByTestId('phase-schedule').click()
    const dialog = page.getByRole('dialog')
    // the field says whose clock it takes
    const zoneHint = dialog.getByTestId('batch-zone')
    await expect.element(zoneHint).toHaveAttribute('data-zone', ZONE)
    expect(zoneHint.element().hasAttribute('data-offset')).toBe(false)
    await expect
      .element(dialog.getByLabelText('开始时间'))
      .toHaveAccessibleDescription(/开始时间以.*为准/)

    // the calendar opens on this month; the 15th is in every one of them
    const today = new Date()
    const month = String(today.getMonth() + 1).padStart(2, '0')
    const day = new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(new Date(today.getFullYear(), today.getMonth(), 15))
    await dialog.getByLabelText('开始时间').click()
    // picking the day hands the caret to the hour, where the time is typed;
    // Enter hands the time back and closes the calendar over the dialog
    await page.getByRole('button', { name: day }).click()
    await expect.element(page.getByRole('spinbutton', { name: '小时' })).toHaveFocus()
    await userEvent.keyboard('140000{Enter}')
    await dialog.getByRole('button', { name: '确认排期' }).click()

    await vi.waitFor(() => expect(schedulePhase).toHaveBeenCalledTimes(1))
    // 14:00 in Kathmandu is 08:15 UTC; on the device's clock it would be 06:00
    expect(schedulePhase.mock.calls[0]![0]).toMatchObject({
      params: { batchId: BATCH_ID, phaseId: ENTRY_PHASE_ID },
      payload: { plannedEntryAt: `${String(today.getFullYear())}-${month}-15T08:15:00.000Z` },
    })
  })

  // A batch kept on New York's clock, on the morning its clocks jump from
  // 02:00 to 03:00: 02:30 is on nobody's wall there. The dialog keeps it as
  // 03:00 and says so where the time is typed, rather than saving another
  // time without a word.
  it('says where a time the batch clocks skip will be saved instead', async () => {
    function Scheduling() {
      // midnight that morning, New York time: the calendar opens on it
      const [value, setValue] = useState<string | null>('2027-03-14T05:00:00.000Z')
      return (
        <BatchZone zone="America/New_York">
          <ScheduleDialog
            open
            name="审核"
            canStartNow={false}
            value={value}
            pending={false}
            onChange={setValue}
            onCancel={() => {}}
            onSchedule={() => {}}
            onStartNow={() => {}}
          />
        </BatchZone>
      )
    }
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      children: <Scheduling />,
    })

    const dialog = page.getByRole('dialog')
    expect(page.getByTestId('time-skipped').elements()).toHaveLength(0)
    await dialog.getByLabelText('开始时间').click()
    await userEvent.click(page.getByRole('spinbutton', { name: '小时' }))
    await userEvent.keyboard('023000')

    await expect
      .element(page.getByTestId('time-skipped'))
      .toHaveAttribute('data-moved-to', '2027-03-14T07:00:00.000Z')

    // a time the wall does show takes the note away again
    await userEvent.click(page.getByRole('spinbutton', { name: '小时' }))
    await userEvent.keyboard('04')
    await vi.waitFor(() => expect(page.getByTestId('time-skipped').elements()).toHaveLength(0))
  })

  it('does not carry an immediate start to a later stage', async () => {
    const scheduled = vi.fn()
    const advanced = vi.fn()
    function Scheduling() {
      const [target, setTarget] = useState<'first' | 'later' | null>(null)
      return (
        <BatchZone zone="UTC">
          <button type="button" onClick={() => setTarget('first')}>
            First stage
          </button>
          <button type="button" onClick={() => setTarget('later')}>
            Later stage
          </button>
          <ScheduleDialog
            open={target !== null}
            name={target ?? ''}
            canStartNow={target === 'first'}
            value="2027-03-14T05:00:00.000Z"
            pending={false}
            onChange={() => {}}
            onCancel={() => setTarget(null)}
            onSchedule={scheduled}
            onStartNow={advanced}
          />
        </BatchZone>
      )
    }
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      children: <Scheduling />,
    })
    await page.getByRole('button', { name: 'First stage' }).click()
    let dialog = page.getByRole('dialog')
    await dialog.getByRole('radio', { name: /立即开始/ }).click()
    await dialog.getByRole('button', { name: '取消' }).click()
    await expect.element(dialog).not.toBeInTheDocument()
    await page.getByRole('button', { name: 'Later stage' }).click()
    dialog = page.getByRole('dialog')
    await expect.element(dialog.getByLabelText('开始时间')).toBeVisible()
    await dialog.getByRole('button', { name: '确认排期' }).click()
    expect(scheduled).toHaveBeenCalledOnce()
    expect(advanced).not.toHaveBeenCalled()
  })

  it('refuses scheduled input when the device cannot interpret the batch zone', async () => {
    const schedule = vi.fn()
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      children: (
        <BatchZone zone="Unknown/Zone">
          <ScheduleDialog
            open
            name="审核"
            canStartNow={false}
            value="2027-03-14T05:00:00.000Z"
            pending={false}
            onChange={() => {}}
            onCancel={() => {}}
            onSchedule={schedule}
            onStartNow={() => {}}
          />
        </BatchZone>
      ),
    })
    const dialog = page.getByRole('dialog')
    await expect.element(dialog.getByLabelText('开始时间')).toBeDisabled()
    await expect.element(dialog.getByRole('button', { name: '确认排期' })).toBeDisabled()
    await expect.element(dialog.getByText(/当前浏览器无法识别批次时区/)).toBeVisible()
    expect(schedule).not.toHaveBeenCalled()
  })

  it('submits the UTC time typed on the spring transition day', async () => {
    const schedule = vi.fn()
    function Scheduling() {
      const [value, setValue] = useState<string | null>('2027-03-14T00:00:00.000Z')
      return (
        <BatchZone zone="UTC">
          <ScheduleDialog
            open
            name="审核"
            canStartNow={false}
            value={value}
            pending={false}
            onChange={setValue}
            onCancel={() => {}}
            onSchedule={() => schedule(value)}
            onStartNow={() => {}}
          />
        </BatchZone>
      )
    }
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      children: <Scheduling />,
    })
    const dialog = page.getByRole('dialog')
    await dialog.getByLabelText('开始时间').click()
    await userEvent.click(page.getByRole('spinbutton', { name: '小时' }))
    await userEvent.keyboard('023000{Enter}')
    await dialog.getByRole('button', { name: '确认排期' }).click()
    expect(schedule).toHaveBeenCalledWith('2027-03-14T02:30:00.000Z')
  })

  it.each(['zh-CN', 'en-US'] as const)(
    'describes the start time and its offset in %s',
    async (locale) => {
      const value = otherHalf()
      await renderScreen({
        locale,
        client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
        children: (
          <BatchZone zone={NEW_YORK}>
            <ScheduleDialog
              open
              name="审核"
              canStartNow={false}
              value={value}
              pending={false}
              onChange={() => {}}
              onCancel={() => {}}
              onSchedule={() => {}}
              onStartNow={() => {}}
            />
          </BatchZone>
        ),
      })

      const dialog = page.getByRole('dialog')
      const note = dialog.getByTestId('batch-zone')
      await expect.element(note).toHaveAttribute('data-zone', NEW_YORK)
      const offset = value === WINTER ? 'UTC-05:00' : 'UTC-04:00'
      await expect.element(note).toHaveAttribute('data-offset', offset)
      await expect
        .element(dialog.getByLabelText(locale === 'zh-CN' ? '开始时间' : 'Start time'))
        .toHaveAccessibleDescription(
          locale === 'zh-CN'
            ? /开始时间以.*UTC-0[45]:00.*为准。/
            : /The start time is in .*UTC-0[45]:00.*\./,
        )
    },
  )
})

describe('the participants tab', () => {
  it('offers a draft the same two ways in that a running batch has', async () => {
    await screen({}, `/assessment/batches/${BATCH_ID}/results`)
    // the roster exists from the moment the batch does, so a draft is a list
    // to check and add to rather than a screen waiting for a scope
    await expect.element(page.getByRole('button', { name: '从组织导入' })).toBeVisible()
  })

  it('imports from the organization only after saying how many that is', async () => {
    const importParticipants = vi.fn((_request: Request) => Effect.succeed({ added: 3 }))
    // the units and kinds of people come from this domain, as they do for a
    // new batch: running a round does not need the directory's permission
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
        assessment: assessmentStubs({
          getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
          previewImport: () => Effect.succeed({ candidates: 3 }),
          importParticipants,
        }),
      }),
      routes: [
        {
          path: '/assessment/batches/:batchId/results',
          element: workspace(<ParticipantResultsPage />),
        },
      ],
      route: `/assessment/batches/${BATCH_ID}/results`,
    })

    await page.getByRole('button', { name: '从组织导入' }).click()
    // nothing can be imported until something is chosen
    await expect
      .element(page.getByTestId('import-candidates'))
      .toHaveAttribute('data-ready', 'false')

    // ticking a unit, and untucking it again: a selection that cannot be
    // taken back is a trap, and this one was
    const unit = page.getByRole('checkbox', { name: '软件学院', exact: false })
    await unit.click()
    await expect.element(unit).toBeChecked()
    await unit.click()
    await expect.element(unit).not.toBeChecked()
    await unit.click()
    await page.getByRole('checkbox', { name: '学生', exact: false }).click()

    // and the number is said before the button will do anything
    // how many it would add is the number, not the sentence carrying it
    await expect.element(page.getByTestId('import-candidates')).toHaveAttribute('data-count', '3')
    await page.getByRole('button', { name: '导入' }).click()
    await vi.waitFor(() => expect(importParticipants).toHaveBeenCalledTimes(1))
    expect(importParticipants.mock.calls[0]![0]).toMatchObject({
      payload: { orgNodeIds: [NODE_ID], userTypeIds: [USER_ID] },
    })
  })
})

// What this round accepted, which is not what the organization currently says.
//
// The difference is the whole point of the page, and it is a difference no
// service test can show: one half waits for a decision and one half has
// already happened, and they must not look alike on screen.

const accessScreen = (over: Stubs = {}) => screen(over, `/assessment/batches/${BATCH_ID}/access`)

describe('who may work on a batch', () => {
  it('withholds one capability for this round without touching the role', async () => {
    const setAccessDeny = vi.fn((_request: Request) =>
      Effect.succeed({
        staff: [
          subject({
            denied: ['assessment.review.process'],
            effective: [],
          }),
        ],
      }),
    )
    await accessScreen({
      listAccess: () =>
        Effect.succeed(
          staffPage([
            subject({
              sources: [
                source({
                  accepted: ['assessment.review.process', 'assessment.review.track'],
                  current: ['assessment.review.process', 'assessment.review.track'],
                }),
              ],
              effective: ['assessment.review.process', 'assessment.review.track'],
            }),
          ]),
        ),
      setAccessDeny,
    })

    await expect.element(page.getByText('王审核')).toBeVisible()
    await expect
      .element(page.getByTestId('access-source'))
      .toHaveAttribute('data-origin', 'inherited')

    await page.getByRole('button', { name: '调整权限' }).click()
    // the dialog offers exactly what this batch holds, by name
    const box = page.getByTestId('access-permission-assessment.review.process')
    await expect.element(box).toBeChecked()
    await box.click()

    // unticking is not the decision; confirming is
    expect(setAccessDeny).not.toHaveBeenCalled()
    await page.getByRole('button', { name: '保存', exact: false }).click()
    await vi.waitFor(() => expect(setAccessDeny).toHaveBeenCalledTimes(1))
    expect(setAccessDeny.mock.calls[0]![0]).toMatchObject({
      params: { userId: USER_ID, permission: 'assessment.review.process' },
      payload: { denied: true },
    })
  })

  it('offers nothing on the reader\u2019s own row', async () => {
    await accessScreen({
      listAccess: () =>
        Effect.succeed(
          staffPage([
            subject({ displayName: '别人' }),
            subject({
              userId: PARTICIPANT_ID,
              displayName: '我自己',
              manageable: false,
              sources: [source({ sourceId: PARTICIPANT_ID, origin: 'explicit' })],
            }),
          ]),
        ),
    })

    await expect.element(page.getByText('我自己')).toBeVisible()
    // one adjust button for the other person, and none for themselves - an
    // administrator who can withdraw their own authority can lock themselves
    // out of the batch they are responsible for
    expect(page.getByRole('button', { name: '调整权限' }).elements()).toHaveLength(1)
    expect(page.getByTestId('access-actions').elements()).toHaveLength(0)
  })

  // Somebody whose every role lapsed stays on the page until the record is
  // cleared (§32.48), so the row says what it was: the role, the unit, and
  // why it grants nothing. It carried a provenance badge and a sentence
  // repeating it, beside no role at all - and an adjust button opening onto
  // a dialog that said "none" over a save that saved nothing.
  it('names a lapsed role and its unit, and offers nothing to adjust over it', async () => {
    await accessScreen({
      listAccess: () =>
        Effect.succeed(
          staffPage([
            subject({ displayName: '在任的老师' }),
            subject({
              userId: PARTICIPANT_ID,
              displayName: '离任的老师',
              sources: [
                source({
                  sourceId: PARTICIPANT_ID,
                  roleName: '班级综测负责人',
                  orgNodeName: '软件2201班',
                  active: false,
                  lapse: 'revoked',
                  current: [],
                }),
              ],
              effective: [],
            }),
          ]),
        ),
    })

    const lapsed = page.getByTestId('access-source').nth(1)
    await expect.element(lapsed).toHaveAttribute('data-lapse', 'revoked')
    await expect.element(lapsed).toHaveAttribute('data-active', 'false')
    await expect.element(lapsed.getByText('班级综测负责人')).toBeVisible()
    await expect.element(lapsed.getByText('软件2201班')).toBeVisible()
    // one way to adjust, on the row that still has something to adjust
    const rows = page.getByTestId('access-subject')
    await expect.element(rows.nth(1)).toHaveAttribute('data-adjustable', 'false')
    expect(page.getByRole('button', { name: '调整权限' }).elements()).toHaveLength(1)
  })

  it('merges only what was ticked, and never offers to approve a withdrawal', async () => {
    const applyAccessSync = vi.fn((_request: Request) => Effect.succeed({ merged: 1 }))
    await accessScreen({
      previewAccessSync: () =>
        Effect.succeed({
          items: [
            {
              id: ASSIGNMENT_ID,
              kind: 'new' as const,
              userId: USER_ID,
              displayName: '新来的老师',
              businessNo: 'T0002',
              roleName: '学院审核员',
              permissions: ['assessment.review.process', 'assessment.review.track'],
            },
            {
              id: SOURCE_ID,
              kind: 'lapsed' as const,
              userId: PARTICIPANT_ID,
              displayName: '离任的老师',
              businessNo: null,
              roleName: '学院审核员',
              permissions: ['assessment.review.track'],
            },
          ],
          nextCursor: null,
          pendingTotal: 1,
          lapsedTotal: 1,
        }),
      applyAccessSync,
    })

    // the page opens on one line and one action, not on the list
    await expect
      .element(page.getByTestId('access-sync-notice'))
      .toHaveAttribute('data-kind', 'decide')
    expect(page.getByText('新来的老师').elements()).toHaveLength(0)

    await page.getByTestId('access-sync-notice').click()
    await expect.element(page.getByText('新来的老师')).toBeVisible()
    // a withdrawal is stated, and carries no checkbox to approve it
    await expect.element(page.getByText('离任的老师')).toBeVisible()
    expect(page.getByRole('checkbox').elements()).toHaveLength(2)

    // and nothing is taken until something is ticked
    await page.getByTestId('access-permission-assessment.review.process').click()
    await page.getByRole('button', { name: '接受变更' }).click()
    await vi.waitFor(() => expect(applyAccessSync).toHaveBeenCalledTimes(1))
    expect(applyAccessSync.mock.calls[0]![0]).toMatchObject({
      payload: {
        accept: [{ kind: 'new', id: ASSIGNMENT_ID, permissions: ['assessment.review.process'] }],
      },
    })
  })

  // A closed round takes on nobody new and no more of anybody - the server
  // refuses appointing, accepting and lifting a withholding there - so none
  // of them is offered. What takes authority away stays: clearing what the
  // organization withdrew, and withholding more.
  it('offers an archived batch only what takes authority away', async () => {
    const applyAccessSync = vi.fn((_request: Request) => Effect.succeed({ merged: 0, cleared: 1 }))
    await accessScreen({
      getBatch: () => Effect.succeed({ batch: batch({ status: 'archived' }) }),
      listAccess: () =>
        Effect.succeed(
          staffPage([
            subject({
              sources: [
                source({
                  accepted: ['assessment.review.process', 'assessment.review.track'],
                  current: ['assessment.review.process', 'assessment.review.track'],
                }),
              ],
              denied: ['assessment.review.track'],
              effective: ['assessment.review.process'],
            }),
          ]),
        ),
      previewAccessSync: () =>
        Effect.succeed({
          items: [
            {
              id: ASSIGNMENT_ID,
              kind: 'new' as const,
              userId: PARTICIPANT_ID,
              displayName: '新来的老师',
              businessNo: 'T0002',
              roleName: '学院审核员',
              permissions: ['assessment.review.process'],
            },
            {
              id: SOURCE_ID,
              kind: 'lapsed' as const,
              userId: USER_ID,
              displayName: '离任的老师',
              businessNo: null,
              roleName: '学院审核员',
              permissions: ['assessment.review.track'],
            },
          ],
          nextCursor: null,
          pendingTotal: 1,
          lapsedTotal: 1,
        }),
      applyAccessSync,
    })

    await expect.element(page.getByText('王审核')).toBeVisible()
    expect(page.getByRole('button', { name: '添加工作人员' }).elements()).toHaveLength(0)
    // what the organization offers is no decision the round still owes
    await expect
      .element(page.getByTestId('access-sync-notice'))
      .toHaveAttribute('data-kind', 'lapsed')
    await page.getByTestId('access-sync-notice').click()
    const changes = page.getByTestId('access-sync')
    await expect.element(changes.getByText('新来的老师')).toBeVisible()
    expect(changes.getByRole('checkbox').elements()).toHaveLength(0)
    await page.getByRole('button', { name: '清除失效记录' }).click()
    await vi.waitFor(() => expect(applyAccessSync).toHaveBeenCalledTimes(1))
    expect(applyAccessSync.mock.calls[0]![0]).toMatchObject({ payload: { accept: [] } })

    // a capability can still be withheld, but a withheld one stays withheld
    await page.getByRole('button', { name: '调整权限' }).click()
    await expect
      .element(page.getByTestId('access-permission-assessment.review.track'))
      .toBeDisabled()
    await expect
      .element(page.getByTestId('access-permission-assessment.review.process'))
      .toBeEnabled()
  })

  it('says why no role is offered when the selection itself is refused', async () => {
    // the pickers as their owners contribute them, reduced to the one press
    // this case needs: somebody chosen, somewhere chosen
    const PickPeople = ({ context }: { context: { onToggle: (id: string) => void } }) => (
      <button type="button" onClick={() => context.onToggle(USER_ID)}>
        pick people
      </button>
    )
    const PickUnits = ({
      context,
    }: {
      context: { onChange: (ids: string[], picked: []) => void }
    }) => (
      <button type="button" onClick={() => context.onChange([NODE_ID], [])}>
        pick units
      </button>
    )
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: PAGES,
              slots: {
                'iam/people-picker-view': [{ id: 'test/people', order: 0 }],
                'iam/org-node-picker-view': [{ id: 'test/units', order: 0 }],
              },
            }),
        },
        assessment: assessmentStubs({
          getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
          staffOptions: (request: Request) =>
            request.query?.['userIds'] === undefined
              ? Effect.succeed({ nodes: [UNIT], roles: [] })
              : Effect.fail(apiError('ASSESSMENT_ACCESS_INVALID', { reason: 'too-many' })),
        }),
      }),
      routes: [
        { path: '/assessment/batches/:batchId/access', element: workspace(<BatchAccessPage />) },
      ],
      route: `/assessment/batches/${BATCH_ID}/access`,
      registry: {
        slots: {
          'iam/people-picker-view': {
            'test/people': lazy(() => Promise.resolve({ default: PickPeople })),
          },
          'iam/org-node-picker-view': {
            'test/units': lazy(() => Promise.resolve({ default: PickUnits })),
          },
        },
      },
    })

    await page.getByRole('button', { name: '添加工作人员' }).click()
    await page.getByRole('button', { name: 'pick people' }).click()
    await page.getByRole('button', { name: '下一步' }).click()
    await page.getByRole('button', { name: 'pick units' }).click()
    await page.getByRole('button', { name: '下一步' }).click()
    // the refusal is what the step says, not an empty list of roles
    await expect.element(page.getByTestId('add-staff-refused')).toBeVisible()
    expect(page.getByRole('radiogroup').elements()).toHaveLength(0)
    // and it offers the way back to a selection the server will answer
    await page.getByRole('button', { name: '修改选择' }).click()
    await expect.element(page.getByRole('button', { name: 'pick people' })).toBeVisible()
  })

  // Not one role could even be considered for this person at this unit: the
  // step said so in one grey line, and the reader was left to guess that the
  // unit was the thing to change.
  it('says no role can be given at the chosen unit, and goes back to choose another', async () => {
    const PickPeople = ({ context }: { context: { onToggle: (id: string) => void } }) => (
      <button type="button" onClick={() => context.onToggle(USER_ID)}>
        pick people
      </button>
    )
    const PickUnits = ({
      context,
    }: {
      context: { onChange: (ids: string[], picked: []) => void }
    }) => (
      <button type="button" onClick={() => context.onChange([NODE_ID], [])}>
        pick units
      </button>
    )
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: PAGES,
              slots: {
                'iam/people-picker-view': [{ id: 'test/people', order: 0 }],
                'iam/org-node-picker-view': [{ id: 'test/units', order: 0 }],
              },
            }),
        },
        assessment: assessmentStubs({
          getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
          staffOptions: () => Effect.succeed({ nodes: [UNIT], roles: [] }),
        }),
      }),
      routes: [
        { path: '/assessment/batches/:batchId/access', element: workspace(<BatchAccessPage />) },
      ],
      route: `/assessment/batches/${BATCH_ID}/access`,
      registry: {
        slots: {
          'iam/people-picker-view': {
            'test/people': lazy(() => Promise.resolve({ default: PickPeople })),
          },
          'iam/org-node-picker-view': {
            'test/units': lazy(() => Promise.resolve({ default: PickUnits })),
          },
        },
      },
    })

    await page.getByRole('button', { name: '添加工作人员' }).click()
    await page.getByRole('button', { name: 'pick people' }).click()
    await page.getByRole('button', { name: '下一步' }).click()
    await page.getByRole('button', { name: 'pick units' }).click()
    await page.getByRole('button', { name: '下一步' }).click()
    await expect.element(page.getByTestId('add-staff-no-roles')).toBeVisible()
    await page.getByRole('button', { name: '更换单位' }).click()
    await expect.element(page.getByRole('button', { name: 'pick units' })).toBeVisible()
  })

  // Staff are appointed at the units this round's people stand in. With none
  // in reach the dialog walked the reader through choosing a person and then
  // offered an empty unit tree; it says so before the first step.
  it('says there is nowhere to appoint staff before anybody is chosen', async () => {
    await accessScreen({
      getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
      staffOptions: () => Effect.succeed({ nodes: [], roles: [] }),
    })
    await page.getByRole('button', { name: '添加工作人员' }).first().click()
    const nowhere = page.getByTestId('add-staff-nowhere')
    await expect.element(nowhere).toBeVisible()
    await expect.element(nowhere.getByRole('link', { name: '前往参评名单' })).toBeVisible()
    // no steps to walk and nothing to confirm, only the way out
    expect(page.getByRole('button', { name: '下一步' }).elements()).toHaveLength(0)
    await expect.element(page.getByRole('button', { name: '关闭' }).first()).toBeVisible()
  })

  // A round's administrator need not browse the directory: whom they may
  // bring in, and where, is read from this round and drawn by the views that
  // ask for no permission of their own.
  it('brings somebody in without the directory, from the people and units of this round', async () => {
    const addStaff = vi.fn((_request: Request) => Effect.succeed({ staff: [] }))
    const probed = vi.fn((request: Request) =>
      Effect.succeed({
        nodes: [{ id: NODE_ID, name: '软件学院', parentId: null, orgTypeId: NODE_ID }],
        roles:
          request.query?.['userIds'] === undefined
            ? []
            : [{ id: 'role-reviewer', name: '学院审核员', refusal: null }],
      }),
    )
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: PAGES,
              // the directory's own pickers are not delivered to this reader
              slots: {
                'iam/people-picker-view': [{ id: 'auth/people-picker-view', order: 0 }],
                'iam/org-node-picker-view': [{ id: 'auth/org-node-picker-view', order: 0 }],
              },
            }),
        },
        assessment: assessmentStubs({
          getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
          staffOptions: probed,
          listParticipantCandidates: () =>
            Effect.succeed({
              items: [
                {
                  userId: USER_ID,
                  displayName: '王老师',
                  businessNo: 'T001',
                  userTypeName: '教职工',
                  roster: null,
                },
              ],
              total: 1,
              page: 1,
              pageSize: 20,
            }),
          addStaff,
        }),
      }),
      routes: [
        { path: '/assessment/batches/:batchId/access', element: workspace(<BatchAccessPage />) },
      ],
      route: `/assessment/batches/${BATCH_ID}/access`,
      registry: {
        slots: {
          'iam/people-picker-view': { 'auth/people-picker-view': PeoplePickerView },
          'iam/org-node-picker-view': { 'auth/org-node-picker-view': OrgNodePickerView },
        },
      },
    })

    await page.getByRole('button', { name: '添加工作人员' }).click()
    await page.getByRole('checkbox', { name: '王老师' }).click()
    await page.getByRole('button', { name: '下一步' }).click()
    await page.getByRole('checkbox', { name: '软件学院' }).click()
    await page.getByRole('button', { name: '下一步' }).click()
    await page.getByRole('radio', { name: '学院审核员' }).click()
    await page.getByRole('button', { name: '添加', exact: true }).click()
    await vi.waitFor(() => expect(addStaff).toHaveBeenCalledTimes(1))
    expect(addStaff.mock.calls[0]![0].payload).toMatchObject({
      userIds: [USER_ID],
      orgNodeIds: [NODE_ID],
      roleId: 'role-reviewer',
    })
  })

  // Whom a role may be given to is the appointment rules' question, and the
  // directory reaches people whose place is outside what this reader
  // manages. So a reader the directory's picker is delivered to chooses from
  // it, and the round's own candidates are not even asked for.
  it('brings somebody in from the directory where the reader may browse it', async () => {
    const candidates = vi.fn(() => Effect.succeed({ items: [], total: 0, page: 1, pageSize: 20 }))
    const probed = vi.fn((request: Request) =>
      Effect.succeed({
        nodes: [{ id: NODE_ID, name: '软件学院', parentId: null, orgTypeId: NODE_ID }],
        roles:
          request.query?.['userIds'] === undefined
            ? []
            : [{ id: 'role-reviewer', name: '学院审核员', refusal: null }],
      }),
    )
    // the directory's picker as auth contributes it, reduced to one press
    const Directory = ({
      context,
    }: {
      context: { value: readonly string[]; onChange: (ids: readonly string[]) => void }
    }) => (
      <button
        type="button"
        data-chosen={context.value.length}
        onClick={() => context.onChange([USER_ID])}
      >
        pick from the directory
      </button>
    )
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: PAGES,
              slots: {
                'iam/people-picker': [{ id: 'test/directory', order: 0 }],
                'iam/people-picker-view': [{ id: 'auth/people-picker-view', order: 0 }],
                'iam/org-node-picker-view': [{ id: 'auth/org-node-picker-view', order: 0 }],
              },
            }),
        },
        assessment: assessmentStubs({
          getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
          staffOptions: probed,
          listParticipantCandidates: candidates,
        }),
      }),
      routes: [
        { path: '/assessment/batches/:batchId/access', element: workspace(<BatchAccessPage />) },
      ],
      route: `/assessment/batches/${BATCH_ID}/access`,
      registry: {
        slots: {
          'iam/people-picker': {
            'test/directory': lazy(() => Promise.resolve({ default: Directory })),
          },
          'iam/people-picker-view': { 'auth/people-picker-view': PeoplePickerView },
          'iam/org-node-picker-view': { 'auth/org-node-picker-view': OrgNodePickerView },
        },
      },
    })

    await page.getByRole('button', { name: '添加工作人员' }).click()
    const directory = page.getByRole('button', { name: 'pick from the directory' })
    await directory.click()
    await expect.element(directory).toHaveAttribute('data-chosen', '1')
    // the round's own list of people is neither drawn nor asked for
    expect(page.getByRole('dialog').getByRole('searchbox').elements()).toHaveLength(0)
    expect(candidates).not.toHaveBeenCalled()

    await page.getByRole('button', { name: '下一步' }).click()
    await page.getByRole('checkbox', { name: '软件学院' }).click()
    await page.getByRole('button', { name: '下一步' }).click()
    await expect.element(page.getByRole('radio', { name: '学院审核员' })).toBeVisible()
    const asked = probed.mock.calls.at(-1)![0].query!
    expect([asked['userIds']].flat()).toEqual([USER_ID])
  })

  it('only offers to remove somebody this round brought in, and asks first', async () => {
    const removeStaff = vi.fn((_request: Request) => Effect.succeed({ staff: [] }))
    await accessScreen({
      listAccess: () =>
        Effect.succeed(
          staffPage([
            subject({ displayName: '组织来的', sources: [source()] }),
            subject({
              userId: PARTICIPANT_ID,
              displayName: '临时来的',
              sources: [source({ sourceId: PARTICIPANT_ID, origin: 'explicit', removable: true })],
            }),
          ]),
        ),
      removeStaff,
    })

    // two people, one of them this batch's own doing: only that one may be
    // removed here, which is a fact about where the authority came from
    await expect.element(page.getByTestId('access-source').first()).toBeVisible()
    const origins = page
      .getByTestId('access-source')
      .elements()
      .map((line) => line.getAttribute('data-origin'))
    expect(origins).toEqual(['inherited', 'explicit'])
    // one way in, on the row this batch is responsible for, and the
    // appointment itself a press further: not a cross beside the role name
    const more = page.getByTestId('access-actions')
    await expect.element(more).toBeVisible()
    expect(more.elements()).toHaveLength(1)
    await more.click()
    const remove = page.getByTestId('access-remove')
    await expect.element(remove).toHaveAttribute('data-source', PARTICIPANT_ID)
    await remove.click()

    // and it is a question before it is an action
    const confirm = page.getByRole('alertdialog')
    await expect.element(confirm).toBeVisible()
    expect(removeStaff).not.toHaveBeenCalled()
    await confirm.getByRole('button', { name: '撤销授权' }).click()
    await vi.waitFor(() => expect(removeStaff).toHaveBeenCalledTimes(1))
    expect(removeStaff.mock.calls[0]![0]).toMatchObject({ params: { sourceId: PARTICIPANT_ID } })
  })

  // Taking an appointment back asks what making it did, so running the
  // roster is not enough: the server says, source by source, which ones this
  // reader could have made, and a press that can only be refused is not on
  // the page.
  it('offers a removal only where the server says the reader may make it', async () => {
    await accessScreen({
      listAccess: () =>
        Effect.succeed(
          staffPage([
            subject({
              displayName: '学校任命的',
              sources: [source({ origin: 'explicit', removable: false })],
            }),
            subject({
              userId: PARTICIPANT_ID,
              displayName: '学院任命的',
              sources: [source({ sourceId: PARTICIPANT_ID, origin: 'explicit', removable: true })],
            }),
          ]),
        ),
    })

    await expect.element(page.getByText('学校任命的')).toBeVisible()
    // both are this round's own appointments on somebody else's row
    expect(
      page
        .getByTestId('access-source')
        .elements()
        .map((line) => line.getAttribute('data-origin')),
    ).toEqual(['explicit', 'explicit'])
    // and only the one this reader could have made can be taken back here
    const menus = page.getByTestId('access-actions')
    expect(menus.elements()).toHaveLength(1)
    await menus.click()
    const presses = page.getByTestId('access-remove').elements()
    expect(presses.map((press) => press.getAttribute('data-source'))).toEqual([PARTICIPANT_ID])
  })

  // Who may review here, whose authority lapsed, where something was turned
  // off: asked of the server, by the address, and answered with a count.
  // The list used to take nothing but a cursor, and its "N people" counted
  // only the rows of the page on screen.
  it('narrows the staff by name, role, capability and standing, and says how many', async () => {
    const listAccess = vi.fn((request: Request) =>
      Effect.succeed(
        staffPage([subject()], {
          total: 60,
          page: Number(request.query?.['page'] ?? '1'),
          roles: [
            { id: ROLE_ID, name: '学院审核员', count: 40 },
            { id: NODE_ID, name: '班级综测负责人', count: 20 },
          ],
        }),
      ),
    )
    await accessScreen({ listAccess })

    // the whole count, not the page's
    await expect.element(page.getByTestId('access-pager')).toHaveAttribute('data-total', '60')
    await expect.element(page.getByTestId('access-pager')).toHaveAttribute('data-pages', '3')

    await page.getByTestId('access-filter-role').click()
    await page.getByRole('option', { name: '班级综测负责人' }).click()
    await vi.waitFor(() => expect(listAccess.mock.calls.at(-1)![0].query).toHaveProperty('roleId'))
    expect(listAccess.mock.calls.at(-1)![0].query).toMatchObject({ roleId: NODE_ID, page: '1' })

    await page.getByTestId('access-filter-permission').click()
    await page.getByRole('option', { name: '审核申报' }).click()
    await vi.waitFor(() =>
      expect(listAccess.mock.calls.at(-1)![0].query).toMatchObject({
        roleId: NODE_ID,
        permission: 'assessment.review.process',
      }),
    )

    await page.getByTestId('access-filter-standing').click()
    await page.getByRole('option', { name: '有失效授权' }).click()
    await vi.waitFor(() =>
      expect(listAccess.mock.calls.at(-1)![0].query).toMatchObject({ standing: 'lapsed' }),
    )

    await page.getByRole('searchbox').fill('T0001')
    await vi.waitFor(() =>
      expect(listAccess.mock.calls.at(-1)![0].query).toMatchObject({ q: 'T0001' }),
    )
    // every narrowing is kept in the address, so a reload asks it again
    expect(addressNow()).toContain('standing=lapsed')
    expect(addressNow()).toContain(`role=${NODE_ID}`)
  })

  it('draws what each person may do as a grid where there is the width for one', async () => {
    await page.viewport(1600, 900)
    try {
      await accessScreen({
        listAccess: () =>
          Effect.succeed(
            staffPage([
              subject({
                sources: [
                  source({
                    accepted: ['assessment.review.process', 'assessment.review.track'],
                    current: ['assessment.review.process', 'assessment.review.track'],
                  }),
                ],
                denied: ['assessment.review.track'],
                effective: ['assessment.review.process'],
              }),
            ]),
          ),
      })
      const staff = page.getByTestId('access-staff')
      await expect.element(staff).toHaveAttribute('data-shape', 'matrix')
      const cell = (code: string) =>
        staff
          .getByTestId('access-grant')
          .elements()
          .find((element) => element.getAttribute('data-permission') === code)
          ?.getAttribute('data-state')
      expect(cell('assessment.review.process')).toBe('granted')
      expect(cell('assessment.review.track')).toBe('withheld')
      expect(cell('assessment.entry.record')).toBe('none')
      const roleWidth = staff
        .getByTestId('access-source')
        .first()
        .element()
        .getBoundingClientRect().width
      expect(roleWidth / staff.element().getBoundingClientRect().width).toBeLessThan(0.24)
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it('answers an empty round with the way to staff it, and an empty search with the way back', async () => {
    await accessScreen({
      getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
      listAccess: () => Effect.succeed(staffPage([], { roles: [] })),
    })

    // nobody at all: the way to bring somebody in, in the answer itself
    const blank = page.getByTestId('access-blank')
    await expect.element(blank).toHaveAttribute('data-kind', 'empty')
    await expect.element(blank.getByRole('button', { name: '添加工作人员' })).toBeVisible()

    // nobody matching: the way back to everybody
    await page.getByRole('searchbox').fill('nobody')
    await expect.element(blank).toHaveAttribute('data-kind', 'no-match')
    await blank.getByRole('button', { name: '清除筛选' }).click()
    await expect.element(blank).toHaveAttribute('data-kind', 'empty')
    expect(addressNow()).not.toContain('q=')
  })

  // Another administrator settled the changes between the notice and the
  // press: the dialog says there is nothing left, and offers nothing but
  // the way out - no pages to turn, no count of nothing, no greyed apply.
  it('says the round is in step with the organization when nothing is left to review', async () => {
    await accessScreen({
      previewAccessSync: (request: Request) =>
        Effect.succeed({
          items: [],
          nextCursor: null,
          pendingTotal: request.query?.['limit'] === '1' ? 2 : 0,
          lapsedTotal: 0,
        }),
    })
    await page.getByTestId('access-sync-notice').click()
    const dialog = page.getByTestId('access-sync')
    await expect.element(dialog.getByTestId('access-sync-quiet')).toBeVisible()
    expect(dialog.getByRole('checkbox').elements()).toHaveLength(0)
    expect(dialog.getByRole('button', { name: '接受变更' }).elements()).toHaveLength(0)
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    await expect.element(dialog).not.toBeInTheDocument()
  })
})

describe('the notice of organization changes', () => {
  it.each([390, 900, 1600])(
    'does not move the staff table when the change summary arrives at %i px',
    async (width) => {
      await page.viewport(width, 900)
      let reply: (value: {
        items: never[]
        nextCursor: null
        pendingTotal: number
        lapsedTotal: number
      }) => void = () => {}
      const answer = new Promise<{
        items: never[]
        nextCursor: null
        pendingTotal: number
        lapsedTotal: number
      }>((resolve) => {
        reply = resolve
      })
      await accessScreen({ previewAccessSync: () => Effect.promise(() => answer) })
      await expect.element(page.getByTestId('access-toolbar')).toBeVisible()
      // Reveal enters from 8px below. Its first frame is already visible,
      // so measure the notice only after that independent entrance settles.
      await expect
        .poll(() => {
          let node: HTMLElement | null = page.getByTestId('access-toolbar').element() as HTMLElement
          while (node !== null) {
            if (getComputedStyle(node).transform !== 'none') return false
            node = node.parentElement
          }
          return true
        })
        .toBe(true)
      const top = page.getByTestId('access-toolbar').element().getBoundingClientRect().top
      reply({ items: [], nextCursor: null, pendingTotal: 3, lapsedTotal: 1 })
      await expect.element(page.getByTestId('access-sync-notice')).toBeVisible()
      expect(page.getByTestId('access-toolbar').element().getBoundingClientRect().top).toBe(top)
      const dock = page.getByTestId('page-notices').element()
      const viewport = document.querySelector('[data-slot="batch-notice-viewport"]')!
      expect(getComputedStyle(viewport).position).toBe('fixed')
      expect(dock.contains(page.getByTestId('access-sync-notice').element())).toBe(true)
      expect(dock.getBoundingClientRect().bottom).toBeCloseTo(window.innerHeight - 64, 0)
      expect(page.getByTestId('batch-band').element().contains(dock)).toBe(false)
      await page.viewport(1280, 800)
    },
  )

  it('keeps the information directly actionable in the common phone warning dock', async () => {
    await page.viewport(390, 844)
    await accessScreen({
      previewAccessSync: () =>
        Effect.succeed({ items: [], nextCursor: null, pendingTotal: 0, lapsedTotal: 12 }),
    })
    const notice = page.getByTestId('access-sync-notice')
    await expect.element(notice).toHaveAttribute('data-kind', 'lapsed')
    const bounds = notice.element().getBoundingClientRect()
    expect(notice.element().tagName).toBe('BUTTON')
    expect(notice.element().querySelector('[title]')).toBeNull()
    expect(notice.element().hasAttribute('title')).toBe(false)
    const dock = page.getByTestId('page-notices').element()
    expect(dock.contains(notice.element())).toBe(true)
    expect(getComputedStyle(dock.parentElement!).position).toBe('sticky')
    expect(bounds.left).toBeGreaterThanOrEqual(0)
    expect(bounds.right).toBeLessThanOrEqual(390)
    await notice.click()
    await expect.element(page.getByTestId('access-sync')).toBeVisible()
    await page.viewport(1280, 800)
  })

  // The entire pill is the action; its label remains legible in both languages.
  it('keeps the English warning text inside its single action', async () => {
    await page.viewport(900, 800)
    try {
      await renderScreen({
        locale: 'en-US',
        client: fakeClient({
          app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
          assessment: assessmentStubs({
            previewAccessSync: () =>
              Effect.succeed({ items: [], nextCursor: null, pendingTotal: 3, lapsedTotal: 0 }),
          }),
        }),
        routes: [
          { path: '/assessment/batches/:batchId/access', element: workspace(<BatchAccessPage />) },
        ],
        route: `/assessment/batches/${BATCH_ID}/access`,
      })
      const notice = page.getByTestId('access-sync-notice')
      await expect.element(notice).toHaveAttribute('data-kind', 'decide')
      const button = notice.element().getBoundingClientRect()
      const words = notice
        .getByText('3 permission changes', { exact: true })
        .element()
        .getBoundingClientRect()
      expect(words.left).toBeGreaterThan(button.left)
      expect(words.right).toBeLessThan(button.right)
      expect(words.top).toBeGreaterThanOrEqual(button.top)
      expect(words.bottom).toBeLessThanOrEqual(button.bottom)
      expect(notice.element().querySelector('button')).toBeNull()
      expect(notice.element().querySelector('[title]')).toBeNull()
      expect(notice.element().hasAttribute('title')).toBe(false)
      expect(page.getByTestId('batch-band').element().contains(notice.element())).toBe(false)
      const dock = page.getByTestId('page-notices').element()
      expect(getComputedStyle(dock.parentElement!).position).toBe('sticky')
      expect(dock.contains(notice.element())).toBe(true)
      expect(button.bottom).toBeLessThanOrEqual(800)
      expect(button.top).toBeGreaterThan(
        page.getByTestId('access-toolbar').element().getBoundingClientRect().bottom,
      )
      await notice.click()
      await expect.element(page.getByTestId('access-sync')).toBeVisible()
    } finally {
      await page.viewport(1280, 800)
    }
  })
})

describe('adjusting one person', () => {
  // Opened, or refreshed while open, onto somebody the round no longer hands
  // anything: it answered "none" over a disabled save.
  it('says why there is nothing to adjust, and where the lapsed record is cleared', async () => {
    const onReview = vi.fn()
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      children: (
        <AccessAdjustDialog
          subject={subject({
            sources: [source({ active: false, lapse: 'expired', current: [] })],
            effective: [],
          })}
          archived={false}
          open
          pending={false}
          onSave={() => {}}
          onReview={onReview}
          onClose={() => {}}
        />
      ),
    })
    const dialog = page.getByTestId('access-adjust')
    await expect.element(dialog).toHaveAttribute('data-empty', 'true')
    expect(dialog.getByRole('checkbox').elements()).toHaveLength(0)
    expect(dialog.getByRole('button', { name: '保存' }).elements()).toHaveLength(0)
    await dialog.getByRole('button', { name: '查看变更' }).click()
    expect(onReview).toHaveBeenCalledTimes(1)
  })

  // A capability turned off here that nothing offers any more cannot be
  // turned back on to any effect, so it is said rather than offered.
  it('offers only what something still grants', async () => {
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      children: (
        <AccessAdjustDialog
          subject={subject({
            sources: [source()],
            denied: ['assessment.review.track'],
            effective: ['assessment.review.process'],
          })}
          archived={false}
          open
          pending={false}
          onSave={() => {}}
          onClose={() => {}}
        />
      ),
    })
    const dialog = page.getByTestId('access-adjust')
    await expect
      .element(dialog.getByTestId('access-permission-assessment.review.process'))
      .toBeVisible()
    expect(dialog.getByTestId('access-permission-assessment.review.track').elements()).toHaveLength(
      0,
    )
    await expect.element(dialog.getByTestId('access-stale')).toBeVisible()
  })
})

describe('what the open round offers the rail', () => {
  function Published() {
    const capabilities = useWorkspaceCapabilities()
    return (
      <output
        data-testid="published"
        data-values={
          capabilities.status === 'ready' ? [...capabilities.values].sort().join(' ') : 'loading'
        }
      />
    )
  }
  const open = (capabilities: BatchDto['capabilities']) =>
    renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
        assessment: assessmentStubs({
          getBatch: () => Effect.succeed({ batch: batch({ manageable: false, capabilities }) }),
        }),
      }),
      routes: [
        {
          path: '/assessment/batches/:batchId',
          element: (
            <WorkspaceCapabilityScope>
              <BatchContextBar />
              <Published />
            </WorkspaceCapabilityScope>
          ),
        },
      ],
      route: `/assessment/batches/${BATCH_ID}`,
    })
  const none = {
    personal: false,
    review: false,
    record: false,
    manage: false,
    redetermine: false,
    readAll: false,
  }

  // re-determining reads the accounts it covers (ruling of 2026-09-25 #33),
  // so the results section is offered without the roster's own doors
  it('offers the results to whoever re-determines here, and no administration with them', async () => {
    await open({ ...none, redetermine: true, readAll: false })
    await expect
      .element(page.getByTestId('published'))
      .toHaveAttribute('data-values', 'assessment/results')
  })

  // recording reads the accounts it covers too (assessment-design §30 #12)
  it('offers the results to whoever records here, beside the record page', async () => {
    await open({ ...none, record: true })
    await expect
      .element(page.getByTestId('published'))
      .toHaveAttribute('data-values', 'assessment/record assessment/results')
  })

  it('offers nothing of the results to a reviewer', async () => {
    await open({ ...none, review: true })
    await expect
      .element(page.getByTestId('published'))
      .toHaveAttribute('data-values', 'assessment/review')
  })
})

describe('the batch switcher', () => {
  // The switch loads nothing until it is opened, so the first open is a round
  // trip somebody is waiting through: it has to say it is working. What it
  // then offers is a handful, with a search above it for everything else -
  // a menu that grew with the tenant would be the list page in the wrong
  // place.
  it('says it is loading, offers a bounded few, and narrows them by name', async () => {
    const asked: (Record<string, string> | undefined)[] = []
    let release: (() => void) | undefined
    const listBatches = vi.fn((request: Request) => {
      asked.push(request.query)
      const q = request.query?.['q']
      const rows =
        q === undefined
          ? [
              listRow({ id: BATCH_ID, name: '2026 春季综测' }),
              listRow({ id: 'other', name: '2025 秋季综测' }),
            ]
          : [listRow({ id: 'other', name: '2025 秋季综测' })]
      const answer = Effect.succeed({
        items: rows,
        nextCursor: null,
        total: rows.length,
        capabilities: { create: true },
      })
      // the first call is held open, so the waiting state is a state the test
      // can actually stand in rather than a frame it has to catch
      // only the switcher's own call is held: the page around it asks for
      // batches too, and holding whichever came first spent the pause on
      // somebody else's request
      return request.query?.['limit'] === '10' && release === undefined
        ? Effect.flatMap(
            Effect.promise(
              () =>
                new Promise<void>((resolve) => {
                  release = resolve
                }),
            ),
            () => answer,
          )
        : answer
    })
    await screen({ listBatches }, `/assessment/batches/${BATCH_ID}`)
    const switcher = page.getByRole('button', { name: /^切换批次/ })
    await expect.element(switcher).toBeVisible()
    // named by what it does and then by the round it shows, so the words on
    // it are words it can be asked for by
    await expect.element(switcher).toHaveAccessibleName(new RegExp(batch().name))
    await switcher.click()

    // the menu lives in a portal, which the page locators do not walk
    const menu = () => document.querySelector('[data-slot="popover-content"]')
    const rows = () => [...(menu()?.querySelectorAll('li button') ?? [])]

    // held open: it says it is working rather than showing "none"
    await expect
      .poll(() => menu()?.querySelector('[data-testid="switcher-loading"]') !== null)
      .toBe(true)
    release!()
    await expect.poll(() => rows().length).toBe(2)

    // the open round is first and ticked, in the same shape as every other
    expect(rows()[0]?.getAttribute('data-testid')).toBe('switcher-current')
    expect(rows()[0]?.textContent).toContain('2026 春季综测')
    expect(rows()[1]?.textContent).toContain('2025 秋季综测')

    // and the menu never asks for more than it means to show
    expect(asked.find((one) => one?.['limit'] === '10')).toBeDefined()

    // React owns this input's value, so the setter it patched is the one that
    // has to be called; assigning the property behind its back is ignored
    const box = menu()!.querySelector('input')!
    box.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, '2025')
    box.dispatchEvent(new Event('input', { bubbles: true }))
    await expect.poll(() => asked.some((one) => one?.['q'] === '2025')).toBe(true)
    await expect.poll(() => rows().length).toBe(1)

    // closed before leaving: an open radix layer marks the rest of the
    // document aria-hidden, and the next case would find no roles at all
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => menu()).toBe(null)
  })
})

describe('a section inside the workspace shell', () => {
  it('scrolls in its own region and never grows the page behind it', async () => {
    // A narrow screen with a long form: the shell holds the viewport and its
    // main scrolls. If anything reaches past that - and a visually hidden
    // label with no positioned ancestor does, taking the page itself as its
    // containing block - the window grows a second scrollbar over a strip of
    // nothing, which is what a reader sees before anyone can explain it.
    await page.viewport(430, 820)
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
        assessment: assessmentStubs({
          getBatch: () =>
            Effect.succeed({
              batch: batch({
                // the chips are what put a hidden label halfway down the page
                reviewReasons: {
                  reject: ['材料与所填不符', '缺少证明文件', '证明文件不清晰', '重复提交'],
                  escalate: ['需要学院复核', '涉及跨院系认定'],
                },
              }),
            }),
        }),
      }),
      registry: {
        slots: {
          'workspace-shell/context': {
            'assessment/batch-context': lazy(
              () => import('../src/client/batch/BatchContextBar.tsx'),
            ),
          },
        },
      },
      route: `/assessment/batches/${BATCH_ID}/settings`,
      children: (
        <Routes>
          <Route element={<WorkspaceShell />}>
            <Route
              path="/assessment/batches/:batchId/settings"
              element={workspace(<BatchSettingsPage />)}
            />
          </Route>
        </Routes>
      ),
    })
    await expect.element(page.getByRole('main')).toBeInTheDocument()
    // the form is long enough for its own region to scroll
    await expect
      .poll(() => {
        const main = document.querySelector('main')
        return main !== null && main.scrollHeight > main.clientHeight
      })
      .toBe(true)
    const doc = document.documentElement
    expect(doc.scrollHeight).toBe(doc.clientHeight)
    expect(doc.scrollWidth).toBe(doc.clientWidth)
  })
})
