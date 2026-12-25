import { Effect } from 'effect'
import type { ReactNode } from 'react'
import type { assessmentApi } from '@qualy/plugin-assessment/client/api'
import type { ApiResult, ClientOf } from '@qualy/web-runtime/api'
import BatchAccessPage from '../../src/client/BatchAccessPage.tsx'
import BatchListPage from '../../src/client/BatchListPage.tsx'
import BatchOverviewPage from '../../src/client/BatchOverviewPage.tsx'
import BatchPhasesPage from '../../src/client/BatchPhasesPage.tsx'
import BatchSettingsPage from '../../src/client/BatchSettingsPage.tsx'
import ParticipantResultsPage from '../../src/client/result/ParticipantResultsPage.tsx'
import { emptyManifest, fakeClient, renderScreen } from './screen.tsx'

// One round as its administrator meets it: the round and its stages, the
// people who work on it, and the pages of its workspace on stand-ins.

// loaded through the registry the host actually uses, so a screen that lost
// its key would fail here rather than at runtime
// the picker iam contributes, held the way the registry holds one
// the bar the workspace shell puts above its rail: which batch is open, where
// it stands, and what can be done to it. Mounted here the way the shell
// mounts it, because half of what these cases drive lives in it.
export const BatchContextBar = (
  await (() => import('../../src/client/batch/BatchContextBar.tsx'))()
).default
// the shell these sections actually live in, mounted as their layout so the
// page scrolls where the app scrolls it

// What a service test cannot see: that a plan can be built with no template
// at all, that the two template kinds stay in their own pickers and both stay
// optional, that the stage panel offers only the permissions a stage may
// govern, that an engine refusal reaches the administrator as a sentence, and
// that each organizational drift gets the one action that answers it.

export type BatchDto = ApiResult<typeof assessmentApi, 'assessment', 'getBatch'>['batch']

/** what a screen sends: params in the path, payload in the body */
export interface Request {
  params?: Record<string, string>
  payload?: Record<string, unknown>
  query?: Record<string, string>
}

type Clients = ClientOf<typeof assessmentApi>
export type Stubs = Partial<Record<keyof Clients['assessment'], (...args: never[]) => unknown>>

export const BATCH_ID = '11111111-1111-4111-8111-111111111111'
export const TIMELINE_ID = '22222222-2222-4222-8222-222222222222'
const PRESET_ID = '88888888-8888-4888-8888-888888888888'
export const ENTRY_PHASE_ID = '33333333-3333-4333-8333-333333333333'
export const REVIEW_PHASE_ID = '44444444-4444-4444-8444-444444444444'
export const NODE_ID = '55555555-5555-4555-8555-555555555555'
export const USER_ID = '66666666-6666-4666-8666-666666666666'
export const PARTICIPANT_ID = '77777777-7777-4777-8777-777777777777'
export const SOURCE_ID = '99999999-9999-4999-8999-999999999999'
export const ASSIGNMENT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
export const ROLE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

export const batch = (over: Partial<BatchDto> = {}): BatchDto => ({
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
  status: 'draft',
  configRevision: 0,
  currentPhaseId: null,
  currentPhaseName: null,
  createdAt: '2026-02-01T00:00:00.000Z',
  ...over,
})

export type SettingsDto = ApiResult<typeof assessmentApi, 'assessment', 'getBatchSettings'>
export type ReasonRow = SettingsDto['reasons']['reject'][number]

export const reason = (id: string, label: string, over: Partial<ReasonRow> = {}): ReasonRow => ({
  id,
  kind: 'preset',
  label,
  enabled: true,
  used: 0,
  fixed: false,
  ...over,
})

/** what the settings page reads beside the round: a round nobody has begun yet */
export const settings = (over: Partial<SettingsDto> = {}): SettingsDto => ({
  created: { at: '2026-02-01T00:00:00.000Z', by: '李老师' },
  scheduledAt: null,
  startsAt: null,
  endedAt: null,
  stages: 0,
  reasons: {
    reject: [
      reason('duplicate', '与已有申报重复', { used: 7 }),
      reason('other', '其他原因', { fixed: true }),
      reason('own-used', '未加盖公章', { kind: 'custom', used: 12 }),
      reason('own-spare', '非本人参加', { kind: 'custom' }),
      reason('overdue', '逾期未处理', { kind: 'system', fixed: true, used: 2 }),
    ],
    escalate: [
      reason('authenticity', '材料真实性存疑', { used: 9 }),
      reason('escalate-other', '其他原因', { fixed: true }),
    ],
  },
  ending: { lastStage: null, unsettled: 0 },
  ...over,
})

/** one accepted assignment, as the access page reads it */
export const source = (over: Record<string, unknown> = {}) => ({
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

export const subject = (over: Record<string, unknown> = {}) => ({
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
export const staffPage = (staff: readonly unknown[], over: Record<string, unknown> = {}) => ({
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
export const templates = (request: Request) =>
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
export const listRow = (over: Partial<BatchDto> = {}, timeline: unknown[] = []) => ({
  ...batch(over),
  timeline,
})

export const assessmentStubs = (over: Stubs = {}): Stubs => {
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
    getBatchSettings: () => Effect.succeed(settings()),
    listBatchChanges: () => Effect.succeed({ items: [], nextCursor: null }),
    getTimeline: () => Effect.succeed({ timeline: [] }),
    // the participant's desk on the overview: this harness plays an
    // administrator, whose desk is empty by design
    getMyOverview: () => Effect.succeed({ participant: null, reviewer: null }),
    listMyActivity: () => Effect.succeed({ items: [], nextCursor: null }),
    // and what a participant's page is made of, asked of nobody who is not one
    listMyEntries: () =>
      Effect.succeed({
        participantId: PARTICIPANT_ID,
        entries: [],
        nextCursor: null,
        filing: [],
        attention: { unreadEntryIds: [] },
      }),
    listMyCourses: () => Effect.succeed({ courses: [] }),
    getMyResult: () =>
      Effect.succeed({ mode: 'provisional' as const, total: '0.00', groups: [], lines: [] }),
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
export const PAGES = [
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
export const workspace = (element: ReactNode) => (
  <>
    <BatchContextBar />
    {element}
  </>
)

export const screen = (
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
export const NEW_YORK = 'America/New_York'
export const SUMMER = '2030-07-20T03:59:00.000Z'

// The bar's countdown, which is arithmetic nothing else covers: two units at
// a time, and the smaller one dropped when it is empty.

export const HOUR = 3600_000
export const at = (ms: number) => new Date(Date.now() + ms).toISOString()
/** a round in its filing stage, with the next one due in so long */
export const running = (untilNext: number) => [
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
