import { Effect } from 'effect'
import { renderScreen as render, withDocumentContext } from '@qualy/testkit/browser'
// the host's stylesheet, because a screen asserted unstyled is a screen
// nobody sees; it is the product's one stylesheet wherever a screen renders
import '../../../../../../apps/web/src/app.css'
import { emptyManifest, fakeClient } from '@qualy/testkit/browser'
import type {
  OwnPublication,
  PublicationAccounts,
  PublicationAudience,
  PublicationChecks,
  PublicationDetail,
  PublicationResults,
  PublicationStage,
  PublicationSummary,
  PublicationUnit,
  Seen,
  SeenMine,
  SeenPeople,
  SeenPerson,
  SeenStanding,
} from '../../src/client/api.ts'

// A round with one paper in two groups, three people in it, and its
// publications, for the pages that show them.

export { addressNow, apiError } from '@qualy/testkit/browser'

export const BATCH_ID = '11111111-1111-4111-8111-111111111111'
export const FIRST = '01920000-0000-7000-8000-000000000001'
export const SECOND = '01920000-0000-7000-8000-000000000002'
export const LI = '01920000-0000-7000-8000-0000000000a1'
export const ZHANG = '01920000-0000-7000-8000-0000000000a2'
export const WANG = '01920000-0000-7000-8000-0000000000a3'
const id = (last: string) => `01920000-0000-7000-8000-0000000001${last}`
export const SHEET = id('00')
export const CONDUCT = id('01')
export const SPORTS = id('02')
export const CADRES = id('03')
export const EVENTS = id('04')
export const SERVICE = id('11')
export const OFFENCE = id('12')
export const RACE = id('13')
export const CLASS = id('21')
export const COLLEGE = id('22')
export const ONE = id('23')
export const TWO = id('24')
export const FILLING = id('31')
export const SHOWING = id('32')
export const APPEALING = id('33')
export const CLAIM_RACE = id('41')
export const CLAIM_SERVICE = id('42')

export const PAGES = [
  { id: 'assessment/batch', path: '/assessment/batches/:batchId' },
  { id: 'assessment/batch-my-entries', path: '/assessment/batches/:batchId/my-entries' },
  { id: 'assessment/batch-my-result', path: '/assessment/batches/:batchId/my-result' },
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
  order: 'name',
  numbers: false,
  ranks: [],
  ties: [],
}

export const stages: readonly PublicationStage[] = [
  {
    id: FILLING,
    name: '填报',
    startsAt: '2026-03-01T00:00:00.000Z',
    endsAt: '2026-03-10T16:00:00.000Z',
    appeals: false,
  },
  {
    id: APPEALING,
    name: '结果申诉',
    startsAt: '2026-03-10T16:00:00.000Z',
    endsAt: '2026-03-20T16:00:00.000Z',
    appeals: true,
  },
  { id: SHOWING, name: '结果公示', startsAt: null, endsAt: null, appeals: false },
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
  groups: [
    { id: CONDUCT, name: '品德', inside: [] },
    { id: SPORTS, name: '文体', inside: [] },
    { id: CADRES, name: '学生工作', inside: ['文体'] },
    { id: EVENTS, name: '文体活动', inside: ['文体'] },
  ],
  items: (
    [
      [SERVICE, '志愿服务', CONDUCT, '品德', 'participant'],
      [OFFENCE, '违纪扣分', CONDUCT, '品德', 'administrative'],
      [RACE, '体育竞赛', SPORTS, '文体', 'participant'],
    ] as const
  ).map(([one, title, groupId, group, channel]) => ({
    id: one,
    title,
    groupId,
    group,
    channels: [channel],
  })),
  levels: [
    { id: CLASS, name: '班级', units: 2, least: 1, most: 2, same: [] },
    { id: COLLEGE, name: '学院', units: 1, least: 3, most: 3, same: ['学校'] },
  ],
  appeals: true,
  replaces: null,
  previous: null,
  seen: null,
  ...over,
})

export const units: readonly PublicationUnit[] = [
  {
    id: ONE,
    parentId: null,
    level: CLASS,
    name: '软件一班',
    people: 2,
    mean: '4.50',
    unseen: null,
  },
  {
    id: TWO,
    parentId: null,
    level: CLASS,
    name: '软件二班',
    people: 1,
    mean: '0.50',
    unseen: null,
  },
]

const lie = (one: string | null, name: string, mean: string) => ({
  id: one,
  name,
  mean,
  median: mean,
  deviation: '1.00',
  lowest: '-0.50',
  highest: '7.00',
  bins: Array.from({ length: 56 }, (_, at) => (at % 28 === 0 ? 1 : 0)),
  at: { lower: 0, median: 28, upper: 40 },
  beside: null,
})

export const results = (over: Partial<PublicationResults> = {}): PublicationResults => ({
  unit: null,
  people: 3,
  holds: [{ kind: '班级', units: 2 }],
  rows: [lie(null, '', '3.17'), lie(CONDUCT, '品德', '1.50'), lie(SPORTS, '文体', '1.67')],
  seen: null,
  ...over,
})

type AccountRow = PublicationAccounts['items'][number]

export const accountRow = (over: Partial<AccountRow> = {}): AccountRow => ({
  participantId: LI,
  displayName: '李四',
  businessNo: '20260003',
  unit: '软件一班',
  places: [2, 2],
  total: '2.00',
  groups: ['0.00', '2.00'],
  change: null,
  seenAt: null,
  ...over,
})

export const accounts = (over: Partial<PublicationAccounts> = {}): PublicationAccounts => {
  const items = over.items ?? [
    accountRow({
      participantId: ZHANG,
      displayName: '张三',
      businessNo: '20260001',
      places: [1, 1],
      total: '7.00',
      groups: ['5.00', '2.00'],
    }),
    accountRow(),
    accountRow({
      participantId: WANG,
      displayName: '王五',
      businessNo: '20260005',
      unit: '软件二班',
      places: [3, 1],
      total: '-0.50',
      groups: ['-0.50', '0.00'],
    }),
  ]
  return {
    total: items.length,
    page: 1,
    pageSize: 50,
    levels: [
      { id: COLLEGE, name: '学院' },
      { id: CLASS, name: '班级' },
    ],
    moved: null,
    unseen: null,
    ...over,
    items,
  }
}

export const checks = (over: Partial<PublicationChecks> = {}): PublicationChecks => ({
  uncounted: { reviewing: 0, unsent: 0 },
  ties: { people: 0, groups: 0 },
  previous: null,
  checked: null,
  ...over,
})

/** 李四's account: a race that counted, and a claim of service that did not */
const ledger = {
  account: {
    total: '2.00',
    groups: (
      [
        [SHEET, null, 0, '综合测评', '2.00', '100.00'],
        [CONDUCT, SHEET, 1, '品德', '0.00', '5.00'],
        [SPORTS, SHEET, 1, '文体', '2.00', '10.00'],
      ] as const
    ).map(([groupId, parentGroupId, depth, name, final, cap]) => ({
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
        provenance: { entryId: CLAIM_RACE },
      },
      {
        lineId: 'line-2',
        kind: 'excluded-evidence' as const,
        label: '志愿服务',
        value: '0.00',
        itemId: SERVICE,
        provenance: { entryId: CLAIM_SERVICE },
      },
    ],
  },
  items: (
    [
      [SERVICE, '志愿服务', CONDUCT, 'participant'],
      [OFFENCE, '违纪扣分', CONDUCT, 'administrative'],
      [RACE, '体育竞赛', SPORTS, 'participant'],
    ] as const
  ).map(([one, title, scoreGroupId, channel], sortOrder) => ({
    id: one,
    title,
    itemType: 'evidence',
    status: 'active' as const,
    scoreGroupId,
    sortOrder,
    currentRevision: {
      id: `${one}-1`,
      entryChannels: [channel],
      formConfig: {
        fields: [
          { id: 'name', key: 'name', type: 'text', label: '名称' },
          { id: 'place', key: 'place', type: 'text', label: '地点' },
        ],
      },
      displayConfig: null,
      scoringConfig: null,
    },
  })),
  claims: (
    [
      [CLAIM_RACE, RACE, 'approved', '校运会百米'],
      [CLAIM_SERVICE, SERVICE, 'rejected', '图书馆志愿服务'],
    ] as const
  ).map(([one, itemId, status, name]) => ({
    id: one,
    itemId,
    source: 'self',
    status,
    createdAt: '2026-03-02T00:00:00.000Z',
    currentRevision: {
      id: `${one}-1`,
      payload: { name, place: '东操场' },
      createdAt: '2026-03-02T00:00:00.000Z',
    },
    recognition:
      status === 'approved'
        ? { id: `${one}-r`, createdAt: '2026-03-05T00:00:00.000Z', values: {} }
        : null,
    worth: status === 'approved' ? '2.00' : null,
  })),
}

export const mine = (over: Partial<SeenMine> = {}): SeenMine => ({
  displayName: '李四',
  businessNo: '20260003',
  units: [
    { id: ONE, name: '软件一班' },
    { id: id('25'), name: '软件学院' },
  ],
  places: [],
  previous: null,
  ...ledger,
  since: [],
  ...over,
})

export const places: SeenMine['places'] = [
  { level: CLASS, unit: { id: ONE, name: '软件一班' }, kind: '班级', place: 2, of: 12 },
  { level: COLLEGE, unit: { id: id('25'), name: '软件学院' }, kind: '学院', place: 40, of: 300 },
]

export const seen = (over: Partial<Seen> = {}): Seen => ({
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
  appeals: { open: false, until: null },
  seenAt: '2026-03-11T01:02:03.000Z',
  list: null,
  listOver: false,
  mine: mine(),
  ...over,
})

export const list = (over: Partial<NonNullable<Seen['list']>> = {}): NonNullable<Seen['list']> => ({
  shows: 'groups',
  numbers: false,
  order: 'rank',
  orders: ['rank', 'name'],
  within: null,
  columns: [
    { id: CONDUCT, name: '品德' },
    { id: SPORTS, name: '文体' },
  ],
  ...over,
})

export const standing = (over: Partial<SeenStanding> = {}): SeenStanding => ({
  people: 12,
  rows: [
    [null, '', '2.00', '1.25'],
    [CONDUCT, '品德', '0.00', '0.75'],
    [SPORTS, '文体', '2.00', '0.50'],
  ].map(([one, name, own, mean]) => ({
    id: one ?? null,
    name: name!,
    own: own!,
    mean: mean!,
    bins: Array.from({ length: 56 }, (_, at) => (at < 12 ? 1 : 0)),
    at: 11,
  })),
  ...over,
})

export const person = (over: Partial<SeenPerson> = {}): SeenPerson => ({
  id: 'row-1',
  displayName: '李四',
  businessNo: null,
  tag: null,
  unit: '软件一班',
  self: true,
  total: '2.00',
  place: 2,
  values: ['0.00', '2.00'],
  ...over,
})

export const people = (over: Partial<SeenPeople> = {}): SeenPeople => {
  const items = over.items ?? [
    person({
      id: 'row-0',
      displayName: '张三',
      tag: '0001',
      self: false,
      total: '7.00',
      place: 1,
      values: ['5.00', '2.00'],
    }),
    person(),
  ]
  return {
    total: items.length,
    page: 1,
    pageSize: 50,
    own: null,
    ownPage: 1,
    parts: [],
    partsOf: null,
    unitsOf: null,
    ...over,
    items,
  }
}

export const owned = (over: Partial<OwnPublication> = {}): OwnPublication => ({
  id: FIRST,
  name: '第一次公示',
  state: 'open',
  opensAt: '2026-03-11T00:00:00.000Z',
  closesAt: null,
  total: '2.00',
  seenAt: null,
  ...over,
})

export const pageOf = <T,>(items: readonly T[], over: Record<string, unknown> = {}) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 20,
  ...over,
})

/** what a case does not play is asked for and never answers */
const silent = Object.fromEntries(
  [
    'getMyPublication',
    'getMyStanding',
    'listPublicationPeople',
    'previewPublication',
    'previewStanding',
    'previewPeople',
    'getPublication',
    'getPublicationAppeals',
    'getPublicationChecks',
    'getPublicationResults',
    'getPublicationSince',
    'getMoments',
    'getMomentCounts',
    'getMomentMoves',
    'listPublicationAccounts',
    'listPublicationDifferences',
    'listPublicationEvents',
    'listPublicationTies',
    'listPublicationUncounted',
    'listPublicationUnits',
  ].map((name) => [name, () => Effect.never]),
)

/** a moment as the pages write it: with its year in any year but that one */
export const moment = (said: string) => new RegExp(`(2026年)?${said.replaceAll('+', '\\+')}`)

/** the room the shell of the product gives a page, which scrolls within it */
const Room = ({ children }: { children: React.ReactNode }) => (
  <div
    data-testid="page-room"
    style={{
      display: 'flex',
      height: '100dvh',
      boxSizing: 'border-box',
      flexDirection: 'column',
      overflow: 'hidden',
    }}
  >
    {children}
  </div>
)

/** one of the round's pages, over whatever of the plugin's endpoints the case plays */
export const renderPage = (
  page: React.ReactNode,
  route: string,
  endpoints: Record<string, unknown>,
  as: { personal?: boolean; manage?: boolean; assessment?: Record<string, unknown> } = {},
) => {
  const element = <Room>{page}</Room>
  return render({
    client: withDocumentContext(
      fakeClient({
        app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
        assessment: {
          getBatch: () =>
            Effect.succeed({
              batch: batch({ personal: as.personal ?? true, manage: as.manage ?? false }),
            }),
          getReviewTracking: () => Effect.succeed({ available: false }),
          ...as.assessment,
        },
        assessmentPublication: { ...silent, ...endpoints },
      }),
      { 'settings/terms': { 'auth/business-number': '学工号' } },
    ),
    routes: [
      { path: '/assessment/batches/:batchId/published', element },
      { path: '/assessment/batches/:batchId/publications', element },
      { path: '/assessment/batches/:batchId', element },
      { path: '/assessment/batches/:batchId/my-entries', element: <div>claims</div> },
      { path: '/assessment/batches/:batchId/my-result', element: <div>current</div> },
    ] as never,
    route,
  })
}
