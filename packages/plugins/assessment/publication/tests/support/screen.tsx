import { Effect } from 'effect'
import { renderScreen as render, withDocumentContext } from '@qualy/testkit/browser'
// the host's stylesheet, because a screen asserted unstyled is a screen
// nobody sees; it is the product's one stylesheet wherever a screen renders
import '../../../../../../apps/web/src/app.css'
import { emptyManifest, fakeClient } from '@qualy/testkit/browser'
import type {
  PublicationAudience,
  PublicationDetail,
  PublicationShown,
  PublicationSummary,
} from '../../src/client/api.ts'

// A round with one paper in two groups, and its publications, for the pages
// that show them.

export { addressNow, apiError } from '@qualy/testkit/browser'

export const BATCH_ID = '11111111-1111-4111-8111-111111111111'
export const FIRST = '01920000-0000-7000-8000-000000000001'
export const SECOND = '01920000-0000-7000-8000-000000000002'
export const LI = '01920000-0000-7000-8000-0000000000a1'
export const ZHANG = '01920000-0000-7000-8000-0000000000a2'
const id = (last: string) => `01920000-0000-7000-8000-0000000001${last}`
export const SHEET = id('00')
export const CONDUCT = id('01')
export const SPORTS = id('02')
export const SERVICE = id('11')
export const OFFENCE = id('12')
export const RACE = id('13')
export const CLASS = id('21')
export const COLLEGE = id('22')
export const FILLING = id('31')
export const SHOWING = id('32')

export const PAGES = [
  { id: 'assessment/batch', path: '/assessment/batches/:batchId' },
  { id: 'assessment/batch-my-entries', path: '/assessment/batches/:batchId/my-entries' },
  { id: 'assessment/batch-my-result', path: '/assessment/batches/:batchId/my-result' },
  { id: 'assessment/batch-results', path: '/assessment/batches/:batchId/results' },
  { id: 'assessment-publication/round', path: '/assessment/batches/:batchId/published' },
  { id: 'assessment-publication/manage', path: '/assessment/batches/:batchId/publications' },
].map((entry) => ({ ...entry, layout: 'admin' }))

const batch = (capabilities: { personal: boolean; manage: boolean }) => ({
  id: BATCH_ID,
  name: '2026 春季综测',
  descriptionMd: null,
  manageable: capabilities.manage,
  reviewReasons: { reject: [], escalate: [] },
  response: null,
  capabilities: {
    review: false,
    record: false,
    redetermine: false,
    readAll: false,
    ...capabilities,
  },
  participantCount: 3,
  materialRange: { start: '2026-03-01', end: '2026-09-01' },
  timezone: 'Asia/Shanghai',
  status: 'active',
  configRevision: 1,
  currentPhaseId: null,
  currentPhaseName: null,
  createdAt: '2026-02-01T00:00:00.000Z',
})

export const audience: PublicationAudience = {
  others: 'none',
  items: [SERVICE, RACE],
  within: null,
  ranks: false,
  rankWithin: null,
  ties: [],
}

export const stages = [
  {
    id: FILLING,
    name: '填报',
    startsAt: '2026-03-01T00:00:00.000Z',
    endsAt: '2026-03-10T16:00:00.000Z',
  },
  { id: SHOWING, name: '结果公示', startsAt: null, endsAt: null },
]

export const summary = (over: Partial<PublicationSummary> = {}): PublicationSummary => ({
  id: FIRST,
  name: '第一次公示',
  state: 'draft',
  asOf: '2026-03-10T16:00:00.000Z',
  people: 3,
  opensAt: null,
  closesAt: null,
  closedBy: null,
  timing: { kind: 'times', opensAt: null, closesAt: null },
  stage: null,
  audience,
  confirmedAt: null,
  ...over,
})

export const detail = (over: Partial<PublicationDetail> = {}): PublicationDetail => ({
  ...summary(),
  notes: '',
  revision: 1,
  contentHash: 'hash-1',
  madeAt: '2026-03-11T01:00:00.000Z',
  madeBy: '李老师',
  confirmedBy: null,
  endReason: null,
  timezone: 'Asia/Shanghai',
  round: {
    name: '2026 春季综测',
    timezone: 'Asia/Shanghai',
    materialRange: '[2026-03-01,2026-09-01)',
    groups: [
      { id: SHEET, parentId: null, name: '综合测评', cap: '100.00', floor: null, order: 0 },
      { id: CONDUCT, parentId: SHEET, name: '品德', cap: '5.00', floor: null, order: 1 },
      { id: SPORTS, parentId: SHEET, name: '文体', cap: '10.00', floor: null, order: 2 },
    ],
    items: (
      [
        [SERVICE, '志愿服务', CONDUCT, 'participant'],
        [OFFENCE, '违纪扣分', CONDUCT, 'administrative'],
        [RACE, '体育竞赛', SPORTS, 'participant'],
      ] as const
    ).map(([one, title, groupId, channel], order) => ({
      id: one,
      title,
      type: 'evidence',
      status: 'active' as const,
      groupId,
      order,
      revisionId: `${one}-1`,
      revisionNo: 1,
      channels: [channel],
    })),
    unitTypes: [
      { id: CLASS, name: '班级' },
      { id: COLLEGE, name: '学院' },
    ],
  },
  figures: {
    people: 3,
    highest: '7.00',
    lowest: '-0.50',
    mean: '3.17',
    median: '3.00',
    zero: 0,
    capped: 1,
    claims: { counted: 4, uncounted: 1, undecided: 2, unsent: 0 },
    spread: [
      { from: '-0.50', to: '3.25', people: 2 },
      { from: '3.26', to: '7.01', people: 1 },
    ],
  },
  appeals: true,
  replaces: null,
  ...over,
})

const unit = (name: string) => [
  { id: `${name}-id`, typeId: CLASS, name },
  { id: 'college-id', typeId: COLLEGE, name: '软件学院' },
]

/** 李四's account: a race that counted, and a claim of service that did not */
const ledger = {
  account: {
    total: '2.00',
    groups: [
      [SHEET, null, 0, '综合测评', '2.00', '100.00'] as const,
      [CONDUCT, SHEET, 1, '品德', '0.00', '5.00'] as const,
      [SPORTS, SHEET, 1, '文体', '2.00', '10.00'] as const,
    ].map(([groupId, parentGroupId, depth, name, final, cap]) => ({
      groupId,
      parentGroupId,
      depth,
      name,
      itemsTotal: final,
      childrenTotal: '0.00',
      raw: final,
      final,
      cap,
      floor: null,
    })),
    lines: [
      {
        lineId: 'line-1',
        kind: 'entry' as const,
        label: '体育竞赛',
        value: '2.00',
        itemId: RACE,
        provenance: { entryId: 'claim-race' },
      },
      {
        lineId: 'line-2',
        kind: 'excluded-evidence' as const,
        label: '志愿服务',
        value: '0.00',
        itemId: SERVICE,
        provenance: { entryId: 'claim-service' },
      },
    ],
  },
  items: detail().round.items.map((item) => ({
    id: item.id,
    title: item.title,
    itemType: item.type,
    status: item.status,
    scoreGroupId: item.groupId,
    sortOrder: item.order,
    currentRevision: {
      id: item.revisionId,
      entryChannels: item.channels,
      formConfig: { fields: [{ id: 'name', key: 'name', type: 'text', label: '名称' }] },
      displayConfig: null,
      scoringConfig: null,
    },
  })),
  claims: (
    [
      ['claim-race', RACE, 'approved', '校运会百米'],
      ['claim-service', SERVICE, 'rejected', '图书馆志愿服务'],
    ] as const
  ).map(([one, itemId, status, name]) => ({
    id: one,
    itemId,
    source: 'self',
    status,
    createdAt: '2026-03-02T00:00:00.000Z',
    currentRevision: {
      id: `${one}-1`,
      payload: { name },
      createdAt: '2026-03-02T00:00:00.000Z',
    },
    recognition:
      status === 'approved' ? { id: `${one}-r`, createdAt: '2026-03-05T00:00:00.000Z' } : null,
    worth: status === 'approved' ? '2.00' : null,
  })),
}

export const accountRow = (over: Record<string, unknown> = {}) => ({
  participantId: LI,
  displayName: '李四',
  businessNo: '20260003',
  units: unit('软件一班'),
  total: '2.00',
  rank: { place: 2, of: 3 },
  groups: [
    { id: CONDUCT, value: '0.00' },
    { id: SPORTS, value: '2.00' },
  ],
  ...over,
})
export const account = { ...accountRow(), ...ledger }

export const shown = (over: Partial<PublicationShown> = {}): PublicationShown => ({
  id: FIRST,
  batchId: BATCH_ID,
  name: '第一次公示',
  notes: '',
  state: 'open',
  timezone: 'Asia/Shanghai',
  asOf: '2026-03-10T16:00:00.000Z',
  opensAt: '2026-03-11T00:00:00.000Z',
  closesAt: null,
  closedBy: null,
  endReason: null,
  people: 3,
  appeals: false,
  others: { shown: 'none', within: null },
  mine: {
    displayName: '李四',
    businessNo: '20260003',
    units: unit('软件一班'),
    rank: null,
    rankWithin: null,
    previous: null,
    ...ledger,
    since: [],
  },
  ...over,
})

export const person = (over: Record<string, unknown> = {}) => ({
  id: 'row-1',
  displayName: '李四',
  tag: null,
  units: ['软件一班', '软件学院'],
  self: true,
  total: '2.00',
  rank: { place: 2, of: 3 },
  values: ['0.00', '2.00'],
  ...over,
})

export const pageOf = <T,>(items: readonly T[], over: Record<string, unknown> = {}) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 50,
  ...over,
})

/** one of the round's pages, over whatever of the plugin's endpoints the case plays */
export const renderPage = (
  element: React.ReactNode,
  route: string,
  endpoints: Record<string, unknown>,
  as: { personal?: boolean; manage?: boolean } = {},
) =>
  render({
    client: withDocumentContext(
      fakeClient({
        app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
        assessment: {
          getBatch: () =>
            Effect.succeed({
              batch: batch({ personal: as.personal ?? true, manage: as.manage ?? false }),
            }),
          getReviewTracking: () => Effect.succeed({ available: false }),
        },
        assessmentPublication: endpoints,
      }),
      { 'settings/terms': { 'auth/business-number': '学工号' } },
    ),
    routes: [
      { path: '/assessment/batches/:batchId/published', element },
      { path: '/assessment/batches/:batchId/publications', element },
      { path: '/assessment/batches/:batchId', element },
      { path: '/assessment/batches/:batchId/my-entries', element: <div>claims</div> },
      { path: '/assessment/batches/:batchId/my-result', element: <div>current</div> },
      { path: '/assessment/batches/:batchId/results', element: <div>roster</div> },
    ] as never,
    route,
  })
