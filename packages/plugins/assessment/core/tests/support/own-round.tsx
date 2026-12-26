import { Effect } from 'effect'
import { useNavigate } from 'react-router'
import { vi } from 'vitest'
import type { assessmentApi } from '../../src/client/api.ts'
import type { ApiResult, ClientOf } from '@qualy/web-runtime/api'
import BatchOverviewPage from '../../src/client/BatchOverviewPage.tsx'
import MyEntriesPage from '../../src/client/entry/MyEntriesPage.tsx'
import MyResultPage from '../../src/client/result/MyResultPage.tsx'
import type { CourseDto } from '../../src/client/claims/model.ts'
import type { HistoryDto } from '../../src/client/claims/sheet/trail.ts'
import type { ActivityItem } from '../../src/client/claims/activity.ts'
import type { OverviewDto, TaskStage } from '../../src/client/desk/tasks.ts'
import type { EntryDto, ItemDto } from '../../src/client/entry/model.ts'
import { emptyManifest, fakeClient, renderScreen } from './screen.tsx'

// A round as one of its participants has it: three groups of questions, a
// claim in each state there is, and the pages that show them. A case says
// what is different; what it does not say is as it is here.

export const BATCH_ID = '11111111-1111-4111-8111-111111111111'
export const PARTICIPANT_ID = '44444444-4444-4444-8444-444444444444'

type Stubs = Partial<
  Record<keyof ClientOf<typeof assessmentApi>['assessment'], (...args: never[]) => unknown>
>
type BatchDto = ApiResult<typeof assessmentApi, 'assessment', 'getBatch'>['batch']
export type ResultDto = ApiResult<typeof assessmentApi, 'assessment', 'getMyResult'>
export type MovesDto = ApiResult<typeof assessmentApi, 'assessment', 'listMyScoreMoves'>

const DAY = 86_400_000
const HOUR = 3_600_000
/**
 * Waits for something to come true. What opens over a list of claims is
 * fetched when it is first asked for, and the first time takes its while.
 */
export const until = <T,>(check: () => T | Promise<T>) =>
  vi.waitFor(check, { timeout: 12_000, interval: 40 })

/** so long from now, or so long ago */
export const at = (ms: number) => new Date(Date.now() + ms).toISOString()
export const ago = (days: number, hours = 0) => at(-days * DAY - hours * HOUR)

export const id = (kind: string, n: number) =>
  `${kind.padEnd(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`

const available = { state: 'available', reason: null } as const
const hidden = { state: 'hidden', reason: null } as const
export const held = (reason: string) => ({ state: 'blocked', reason }) as const

export const batch = (over: Partial<BatchDto> = {}): BatchDto => ({
  id: BATCH_ID,
  name: '2026 春季综测',
  descriptionMd: null,
  manageable: false,
  reviewReasons: { reject: [], escalate: [] },
  response: null,
  capabilities: {
    personal: true,
    review: false,
    record: false,
    manage: false,
    redetermine: false,
    readAll: false,
    statistics: false,
  },
  participantCount: 12,
  materialRange: { start: '2026-03-01', end: '2026-09-01' },
  timezone: 'Asia/Shanghai',
  status: 'active',
  configRevision: 1,
  currentPhaseId: null,
  currentPhaseName: '材料填报',
  createdAt: '2026-02-01T00:00:00.000Z',
  ...over,
})

export const stage = (
  name: string,
  status: 'ended' | 'current' | 'future',
  from: string | null,
  over: Partial<TaskStage & { description: string; entryNote: string }> = {},
) => ({
  phaseId: id('a', name.length),
  displayName: name,
  description: `${name}的说明`,
  entryNote: '',
  status,
  entry: {
    kind: from === null ? ('pending' as const) : status === 'future' ? 'planned' : 'entered',
    at: from,
  },
  reviewing: false,
  submitting: false,
  recording: false,
  operations: [],
  scope: { items: null, participantsLimited: false, includesReader: null },
  ...over,
})

const FILING = [
  'assessment.entry.create',
  'assessment.entry.edit',
  'assessment.entry.submit',
  'assessment.entry.withdraw',
  'assessment.entry.abandon',
]

/** filing now, reviewed at the same time, and then reviewed alone for two days */
export const STAGES = [
  stage('材料填报', 'current', ago(4), { submitting: true, reviewing: true, operations: FILING }),
  stage('审核整理', 'future', at(DAY), { reviewing: true }),
  stage('结果申诉', 'future', at(3 * DAY)),
  stage('结果公示', 'future', null),
]

export const GROUPS = [
  { id: id('90', 1), parentGroupId: null, name: '学业表现', sortOrder: 0 },
  { id: id('90', 2), parentGroupId: null, name: '文体表现', sortOrder: 1 },
  { id: id('90', 3), parentGroupId: id('90', 2), name: '文体活动', sortOrder: 0 },
].map((group) => ({ ...group, cap: '10.00', floor: null, itemCount: 1 }))

const field = (key: string, type: string, label: string, over: object = {}) => ({
  id: `f-${key}`,
  key,
  type,
  label,
  required: true,
  ...over,
})

export const item = (
  n: number,
  title: string,
  group: number,
  over: Partial<ItemDto> = {},
  revision: Partial<NonNullable<ItemDto['currentRevision']>> = {},
): ItemDto => ({
  id: id('20', n),
  batchId: BATCH_ID,
  itemType: 'evidence',
  title,
  scoreGroupId: id('90', group),
  maxEntries: 5,
  sortOrder: n,
  status: 'active',
  voidReason: null,
  currentRevision: {
    id: id('30', n),
    revisionNo: 1,
    entryChannels: ['participant'],
    formConfig: {
      fields: [
        field('title', 'text', '活动名称'),
        field('hours', 'integer', '时长'),
        field('note', 'text', '补充说明', { required: false }),
      ],
    },
    scoringConfig: {
      recognitions: {
        'r-hours': { label: '认定时长', refinement: null, defaultFromFieldId: 'f-hours' },
        'r-level': { label: '认定级别', refinement: null },
      },
    },
    reviewPolicy: {
      normal: {
        stages: [
          { id: 's1', label: '班级审核' },
          { id: 's2', label: '辅导员确认' },
        ],
      },
      escalation: { stages: [] },
    },
    displayConfig: { description: '同一活动只申报一条', basis: '每小时计 0.1 分' },
    reason: null,
    createdAt: ago(20),
    ...revision,
  },
  createdAt: ago(20),
  ...over,
})

export const CONTEST = item(1, '学科竞赛', 1)
export const CULTURE = item(2, '校园文化活动', 3)
export const SERVICE = item(3, '志愿服务', 3, { maxEntries: null })
export const GRADES = item(4, '学业成绩', 1, {}, { entryChannels: ['administrative'] })
export const ITEMS = [CONTEST, CULTURE, SERVICE, GRADES]

export const claim = (
  n: number,
  of: ItemDto,
  title: string,
  status: EntryDto['status'],
  over: Partial<EntryDto> = {},
): EntryDto => ({
  id: id('e0', n),
  batchId: BATCH_ID,
  itemId: of.id,
  participantId: PARTICIPANT_ID,
  status,
  source: 'self',
  currentRevision: {
    id: id('50', n),
    revisionNo: 1,
    itemRevisionId: of.currentRevision!.id,
    payload: { title, hours: n },
    note: null,
    source: 'self',
    actorId: PARTICIPANT_ID,
    subjectId: PARTICIPANT_ID,
    attachments: [],
    createdAt: ago(3, n),
  },
  currentReviewInstanceId: null,
  reviseBy: null,
  createdAt: ago(3, n),
  supplement: null,
  refusal: null,
  openRound: null,
  recognition: null,
  capabilities: {
    edit: status === 'draft' || status === 'needs_revision' ? available : hidden,
    submit: status === 'draft' || status === 'needs_revision' ? available : hidden,
    withdraw: hidden,
    appeal: status === 'approved' || status === 'rejected' ? available : hidden,
    abandon: available,
  },
  ...over,
})

export const ask = (n: number, over: Partial<NonNullable<EntryDto['supplement']>> = {}) => ({
  requestId: id('80', n),
  instanceId: id('70', n),
  requestNo: 1,
  instructions: '请重新拍摄证书',
  requirements: [
    { key: 'photo', label: '获奖证书', kind: 'file' as const, required: true },
    { key: 'words', label: '情况说明', kind: 'text' as const, required: false },
  ],
  requestedByName: null,
  requestedAt: ago(0, 4),
  dueAt: at(12 * HOUR),
  ...over,
})

export const determined = (n: number, values: Record<string, unknown>) => ({
  id: id('60', n),
  source: 'review' as const,
  entryRevisionId: id('50', n),
  fields: [
    { id: 'r-hours', schema: { type: 'integer', title: '认定时长' } },
    { id: 'r-level', schema: { type: 'string', title: '认定级别' } },
  ],
  values,
  createdAt: ago(1, n),
  actorName: null,
  byPanel: false,
})

/** a claim in each state there is, and one given up */
export const CLAIMS = {
  asked: claim(1, CULTURE, '校园歌手大赛', 'in_review', {
    supplement: ask(1),
    openRound: { origin: 'initial' },
  }),
  returned: claim(2, CONTEST, '数学建模竞赛', 'needs_revision', {
    reviseBy: at(2 * DAY + 3 * HOUR),
    refusal: {
      kind: 'returned-for-revision',
      reason: '材料不清晰',
      comment: '证书编号与照片不一致',
      suggestedPayload: null,
      actorName: null,
      at: ago(0, 6),
    },
  }),
  draft: claim(3, SERVICE, '图书馆整理', 'draft', {
    currentRevision: {
      ...claim(3, SERVICE, '', 'draft').currentRevision!,
      payload: { title: '图书馆整理' },
    },
  }),
  review: claim(4, CONTEST, '程序设计竞赛', 'in_review', { openRound: { origin: 'initial' } }),
  refused: claim(5, CULTURE, '心理情景剧', 'rejected', {
    refusal: {
      kind: 'rejected',
      reason: '时间不在范围内',
      comment: '活动在下一学期举办',
      suggestedPayload: null,
      actorName: null,
      at: ago(1),
    },
  }),
  settled: claim(6, CONTEST, '英语竞赛', 'approved', {
    recognition: determined(6, { 'r-hours': 5, 'r-level': '省部级' }),
  }),
  gone: claim(7, CULTURE, '迎新晚会', 'voided'),
} as const

export const course = (entry: EntryDto, over: Partial<CourseDto> = {}): CourseDto => ({
  entryId: entry.id,
  roundNo: 1,
  origin: 'initial',
  done: 0,
  total: 2,
  step: { label: '班级审核', nodeName: null, roleNames: [] },
  waitingSince: null,
  expectedAt: null,
  ...over,
})

export const COURSES: readonly CourseDto[] = [
  course(CLAIMS.asked),
  course(CLAIMS.returned),
  course(CLAIMS.review, {
    done: 1,
    step: { label: '辅导员确认', nodeName: null, roleNames: [] },
    waitingSince: ago(1, 2),
    expectedAt: at(2 * DAY),
  }),
  course(CLAIMS.refused, { done: 1, step: null }),
  course(CLAIMS.settled, { done: 2, step: null }),
]

export const RESULT: ResultDto = {
  mode: 'provisional',
  total: '3.50',
  groups: GROUPS.map((group, index) => ({
    groupId: group.id,
    parentGroupId: group.parentGroupId,
    name: group.name,
    itemsTotal: '0.00',
    childrenTotal: '0.00',
    raw: '0.00',
    final: index === 0 ? '1.50' : '10.00',
    cap: group.cap,
    floor: null,
  })),
  lines: [
    {
      lineId: 'l6',
      kind: 'entry',
      label: '英语竞赛',
      value: '1.50',
      itemId: CONTEST.id,
      provenance: { entryId: CLAIMS.settled.id },
    },
  ],
} as unknown as ResultDto

type Round = HistoryDto['rounds'][number]

export const event = (
  n: number,
  kind: string,
  over: Partial<Round['events'][number]> = {},
): Round['events'][number] => ({
  id: id('b0', n),
  kind,
  route: 'normal',
  stageId: 's1',
  actorId: null,
  actorName: null,
  byRound: false,
  reason: null,
  comment: null,
  suggestedPayload: null,
  at: ago(2, 20 - n),
  ...over,
})

export const step = (
  stageId: string,
  label: string,
  state: 'done' | 'current' | 'ahead',
  route: 'normal' | 'escalation' = 'normal',
): Round['steps'][number] => ({
  route,
  stageId,
  label,
  nodeName: null,
  roleNames: [],
  state,
  at: null,
})

export const round = (over: Partial<Round> = {}): Round => ({
  id: id('70', 1),
  roundNo: 1,
  state: 'active',
  outcome: null,
  revisionId: id('50', 4),
  origin: 'initial',
  supersedesInstanceId: null,
  appealedInstanceId: null,
  appealedRecognitionId: null,
  effect: null,
  submittedAt: ago(2),
  completedAt: null,
  steps: [step('s1', '班级审核', 'done'), step('s2', '辅导员确认', 'current')],
  waitingSince: ago(1, 2),
  expectedAt: at(2 * DAY),
  events: [event(1, 'submitted'), event(2, 'approved', { comment: '证书与报名信息一致' })],
  supplements: [],
  ...over,
})

export const history = (entry: EntryDto, over: Partial<HistoryDto> = {}): HistoryDto => ({
  files: [],
  reviewersShown: false,
  recognitions: [],
  entry: { ...entry, files: [] } as HistoryDto['entry'],
  revisions: [
    {
      ...entry.currentRevision!,
      formConfig: CONTEST.currentRevision!.formConfig,
    },
  ],
  events: [],
  rounds: [round()],
  ...over,
})

export const row = (
  n: number,
  kind: ActivityItem['kind'],
  of: EntryDto,
  question: ItemDto,
  over: Partial<ActivityItem> = {},
): ActivityItem => ({
  id: id('c0', n),
  perspective: 'participant',
  kind,
  entryId: of.id,
  itemId: question.id,
  itemTitle: question.title,
  name: [
    {
      label: null,
      value: String((of.currentRevision?.payload as { title?: string } | null)?.title ?? ''),
    },
  ],
  subjectName: null,
  instanceId: null,
  reason: null,
  comment: null,
  dueAt: null,
  changed: null,
  answer: [],
  at: ago(0, n),
  ...over,
})

export const DESK: OverviewDto = {
  participant: {
    unreadEntryIds: [CLAIMS.settled.id],
    actions: [
      {
        kind: 'supplement',
        entryId: CLAIMS.asked.id,
        itemId: CULTURE.id,
        itemTitle: CULTURE.title,
        name: [{ label: null, value: '校园歌手大赛' }],
        at: ago(0, 4),
        who: null,
        summary: '请重新拍摄证书',
        dueAt: at(12 * HOUR),
      },
      {
        kind: 'revision',
        entryId: CLAIMS.returned.id,
        itemId: CONTEST.id,
        itemTitle: CONTEST.title,
        name: [{ label: null, value: '数学建模竞赛' }],
        at: ago(0, 6),
        who: null,
        summary: '证书编号与照片不一致',
        dueAt: at(2 * DAY + 3 * HOUR),
      },
    ],
    drafts: [
      {
        entryId: CLAIMS.draft.id,
        itemId: SERVICE.id,
        itemTitle: SERVICE.title,
        name: [{ label: null, value: '图书馆整理' }],
        savedAt: ago(1),
        missing: 1,
      },
    ],
  },
  reviewer: null,
}

const PAGES = [
  { id: 'assessment/batch', path: '/assessment/batches/:batchId' },
  { id: 'assessment/batch-my-entries', path: '/assessment/batches/:batchId/my-entries' },
  { id: 'assessment/batch-my-result', path: '/assessment/batches/:batchId/my-result' },
  { id: 'assessment/batch-reviews', path: '/assessment/batches/:batchId/reviews' },
  { id: 'assessment/review-instance', path: '/assessment/batches/:batchId/reviews/:instanceId' },
  { id: 'assessment/batch-access', path: '/assessment/batches/:batchId/access' },
  { id: 'assessment/batch-items', path: '/assessment/batches/:batchId/items' },
  { id: 'assessment/batch-results', path: '/assessment/batches/:batchId/results' },
  { id: 'assessment/batch-phases', path: '/assessment/batches/:batchId/phases' },
  { id: 'assessment/batch-settings', path: '/assessment/batches/:batchId/settings' },
].map((entry) => ({ ...entry, layout: 'admin' }))

/** the browser's own back key, which a router held in memory has no button for */
function BackKey() {
  const navigate = useNavigate()
  return (
    <button type="button" hidden data-testid="history-back" onClick={() => void navigate(-1)}>
      back
    </button>
  )
}

/** the shell the pages are built for: a window-high frame that hands them its room */
const framed = (screen: React.ReactNode) => (
  <div style={{ display: 'flex', height: '100dvh', flexDirection: 'column', overflow: 'hidden' }}>
    <main
      data-testid="page-scroller"
      style={{
        display: 'flex',
        minHeight: 0,
        flex: '1 1 0%',
        flexDirection: 'column',
        overflowY: 'auto',
      }}
    >
      {screen}
    </main>
    <BackKey />
  </div>
)

export const base = `/assessment/batches/${BATCH_ID}`
export const mine = `${base}/my-entries`
export const score = `${base}/my-result`

export const show = (
  route: string,
  {
    entries = Object.values(CLAIMS),
    items = ITEMS,
    courses = COURSES,
    unread = [CLAIMS.settled.id],
    stages = STAGES,
    round: of = batch(),
    desk = DESK,
    news = [],
    judged = [],
    gate = () => available,
    stubs = {},
    locale = 'zh-CN',
  }: {
    entries?: readonly EntryDto[]
    items?: readonly ItemDto[]
    courses?: readonly CourseDto[]
    unread?: readonly string[]
    stages?: readonly unknown[]
    round?: BatchDto
    desk?: OverviewDto
    /** what the lists of what happened answer with, the participant's and the reviewer's */
    news?: readonly ActivityItem[]
    judged?: readonly ActivityItem[]
    /** the phase gate's word on beginning a claim on a question */
    gate?: (item: ItemDto) => { state: 'available' | 'blocked' | 'hidden'; reason: string | null }
    stubs?: Stubs
    locale?: 'zh-CN' | 'en-US'
  } = {},
) =>
  renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            viewer: 'authenticated' as const,
            identity: 'test-reader',
            pages: PAGES,
          }),
      },
      assessment: {
        getBatch: () => Effect.succeed({ batch: of }),
        getTimeline: () => Effect.succeed({ timeline: stages }),
        listItems: () => Effect.succeed({ items, capabilities: { canManage: false } }),
        listScoreGroups: () =>
          Effect.succeed({ groups: GROUPS, version: 1, capabilities: { canManage: false } }),
        getMyResult: () => Effect.succeed(RESULT),
        listMyScoreMoves: () =>
          Effect.succeed({ items: [], nextCursor: null, points: [] } satisfies MovesDto),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries,
            filing: items.map((one) => ({ itemId: one.id, create: gate(one), submit: available })),
            nextCursor: null,
            attention: { unreadEntryIds: unread },
          }),
        listMyCourses: () => Effect.succeed({ courses }),
        listMyActivity: ({ query }: { query: { perspective?: string } }) =>
          Effect.succeed({
            items: query.perspective === 'reviewer' ? judged : news,
            nextCursor: null,
          }),
        getMyOverview: () => Effect.succeed(desk),
        getEntryHistory: ({ params }: { params: { entryId: string } }) =>
          Effect.succeed(history(entries.find((one) => one.id === params.entryId)!)),
        // what only an administrator owes the round; nothing, unless a case says otherwise
        reviewAlerts: () =>
          Effect.succeed({
            groups: [],
            blocked: { groupPage: 1, groupTotal: 0, pageSize: 20, waiting: 0, units: 0 },
            unreachable: { routes: [], cannotSubmit: 0, cannotAppeal: 0 },
          }),
        countBesideRoster: () => Effect.succeed({ moved: 0, removed: 0 }),
        countAccess: () => Effect.succeed({ pending: 0 }),
        markMyEntryRead: () => Effect.succeed({ ok: true }),
        markMyEntriesRead: () => Effect.succeed({ ok: true }),
        ...stubs,
      },
    }),
    route,
    locale,
    routes: [
      { path: '/assessment/batches/:batchId', element: framed(<BatchOverviewPage />) },
      { path: '/assessment/batches/:batchId/my-entries', element: framed(<MyEntriesPage />) },
      { path: '/assessment/batches/:batchId/my-result', element: framed(<MyResultPage />) },
      ...['reviews', 'reviews/:instanceId', 'access', 'items', 'results'].map((path) => ({
        path: `/assessment/batches/:batchId/${path}`,
        element: <p data-testid="elsewhere">{path}</p>,
      })),
    ] as never,
  })
