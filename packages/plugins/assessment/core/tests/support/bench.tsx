import type { ComponentType } from 'react'
import { Effect, Stream } from 'effect'
import type { assessmentApi } from '@qualy/plugin-assessment/client/api'
import type { ApiResult } from '@qualy/web-runtime/api'
import ReviewInboxPage from '../../src/client/review/ReviewInboxPage.tsx'
import ReviewInstancePage from '../../src/client/review/ReviewInstancePage.tsx'
import { apiError, emptyManifest, fakeClient, renderScreen } from './screen.tsx'

// A reviewer's work on stand-ins for the api: a round with a few claims that
// wait, answered the way the server answers - narrowed, less what was dealt
// with a moment ago, a page at a time - and the claim that stands open.

export type BatchDto = ApiResult<typeof assessmentApi, 'assessment', 'getBatch'>['batch']
export type ReviewDto = ApiResult<typeof assessmentApi, 'assessment', 'getReviewInstance'>['review']
export type QueueDto = ApiResult<typeof assessmentApi, 'assessment', 'listReviewQueue'>
export type WaitingDto = QueueDto['items'][number]
export type HistoryDto = ApiResult<typeof assessmentApi, 'assessment', 'getEntryHistory'>
export type HintsDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'getReviewAdvice'
>['advice'][number]
export type OtherDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listOtherClaims'
>['items'][number]

export const BATCH_ID = '11111111-1111-4111-8111-111111111111'
export const ITEM_ID = '22222222-2222-4222-8222-222222222222'
export const OTHER_ITEM_ID = '22222222-2222-4222-8222-222222222223'
export const GROUP_ID = '66666666-6666-4666-8666-666666666666'
export const INNER_GROUP_ID = '66666666-6666-4666-8666-666666666667'
export const UNIT_ID = '77777777-7777-4777-8777-777777777777'
export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

/** the id of the nth claim's round, and of the claim itself */
export const roundId = (n: number) => `55555555-5555-4555-8555-${String(n).padStart(12, '0')}`
export const entryId = (n: number) => `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`
export const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

/** what the runner gives every other suite, so these hand it back */
export const DEFAULT_VIEWPORT = { width: 414, height: 896 }

export const PAGES = [
  { id: 'assessment/batch-reviews', path: '/assessment/batches/:batchId/reviews' },
  { id: 'assessment/review-instance', path: '/assessment/batches/:batchId/reviews/:instanceId' },
].map((entry) => ({ ...entry, layout: 'admin' }))

export const REASONS = {
  reject: [
    { id: 'illegible', label: '证明材料无法清晰辨识' },
    { id: 'duplicate', label: '与已有申报重复' },
  ],
  escalate: [{ id: 'doubtful', label: '材料真实性存疑' }],
}

export const batchOf = (over: Partial<BatchDto> = {}): BatchDto => ({
  id: BATCH_ID,
  name: '2026 春季综测',
  descriptionMd: null,
  participantCount: 12,
  materialRange: { start: '2026-03-01', end: '2026-09-01' },
  timezone: 'Asia/Shanghai',
  status: 'active',
  configRevision: 1,
  currentPhaseId: null,
  currentPhaseName: '填报期',
  createdAt: '2026-02-01T00:00:00.000Z',
  manageable: false,
  reviewReasons: { reject: [], escalate: [] },
  response: null,
  capabilities: {
    personal: true,
    review: true,
    record: true,
    manage: false,
    redetermine: false,
    readAll: false,
    statistics: false,
  },
  ...over,
})

const stage = (
  id: string,
  index: number,
  label: string | null,
  over: Partial<ReviewDto['chain']['normal'][number]> = {},
): ReviewDto['chain']['normal'][number] => ({
  id,
  index,
  veiled: false,
  label,
  nodeName: '软件2023级2班',
  roleNames: ['审核员'],
  reviewers: ['张老师'],
  skipped: null,
  opinions: null,
  ...over,
})
export { stage }

export const available = { state: 'available', reason: null } as const

/** the claim on the bench: the first of a contest, with nothing said about it yet */
export const reviewOf = (over: Partial<ReviewDto> = {}): ReviewDto => ({
  id: roundId(1),
  state: 'active',
  outcome: null,
  roundNo: 1,
  origin: 'initial',
  entryId: entryId(1),
  batchId: BATCH_ID,
  itemId: ITEM_ID,
  itemTitle: '学科竞赛',
  name: [
    { label: null, value: '全国大学生数学竞赛' },
    { label: null, value: '国家级' },
  ],
  participantName: '周予安',
  businessNo: '2023011047',
  unitName: '软件2023级2班',
  unitPath: ['示例大学', '软件学院', '软件2023级2班'],
  submittedAt: ago(2 * DAY),
  completedAt: null,
  revision: {
    revisionNo: 1,
    payload: { name: '全国大学生数学竞赛', level: 'national' },
    note: null,
    attachments: [],
  },
  form: {
    itemType: 'evidence',
    formConfig: {
      fields: [
        { key: 'name', type: 'text', label: '竞赛名称' },
        {
          key: 'level',
          type: 'choice',
          label: '获奖级别',
          options: [
            { value: 'national', label: '国家级' },
            { value: 'provincial', label: '省部级' },
          ],
        },
      ],
    },
  },
  context: {
    basis: '第十二条 学科竞赛获奖的，按级别计分。',
    worth: {
      maxEntries: 3,
      approved: 0,
      groups: [
        { name: '能力拓展', cap: null },
        { name: '竞赛与科研', cap: '10.00' },
      ],
      materialRange: { start: '2026-01-01', end: '2026-06-30' },
    },
  },
  chain: {
    route: 'normal',
    stageId: 'class',
    normal: [stage('class', 0, '班级审核')],
    escalation: [],
  },
  actions: {
    approve: available,
    reject: available,
    escalate: { state: 'blocked', reason: 'no-route' },
    supplement: available,
    rejectionReturns: true,
    approvalConcludes: true,
  },
  events: [
    {
      kind: 'submitted',
      actorId: null,
      actorName: '周予安',
      reason: null,
      comment: null,
      suggestedPayload: null,
      at: ago(2 * DAY),
    },
  ],
  supplements: [],
  recognitionForm: null,
  capabilities: { canDecide: true, canCancelSupplement: false, canAnswerSupplement: false },
  ...over,
})

export const FILES = ['one', 'two', 'three'].map((name, index) => ({
  id: `88888888-8888-4888-8888-${String(index + 1).padStart(12, '0')}`,
  filename: `证明-${name}.txt`,
  declaredMime: 'text/plain',
  size: '2048',
  status: 'bound' as const,
}))

/** a claim that came with files, the last of them handed in when more was asked for */
export const withFiles = (over: Partial<ReviewDto> = {}): ReviewDto => {
  const base = reviewOf()
  return {
    ...base,
    files: FILES,
    revision: {
      ...base.revision,
      payload: {
        ...(base.revision.payload as object),
        proof: [FILES[0]!.id, FILES[1]!.id],
      },
    },
    form: {
      ...base.form,
      formConfig: {
        fields: [
          ...(base.form.formConfig as { fields: readonly unknown[] }).fields,
          { key: 'proof', type: 'attachment', label: '获奖证书' },
        ],
      },
    },
    supplements: [
      {
        id: 'ask-1',
        requestNo: 1,
        status: 'answered',
        instructions: '请上传公示名单截图',
        requirements: [{ key: 'list', label: '公示名单截图', kind: 'file', required: true }],
        requestedBy: 'someone',
        requestedByName: '张老师',
        requestedAt: ago(30 * HOUR),
        dueAt: null,
        answeredAt: ago(20 * HOUR),
        cancelledAt: null,
        response: {
          payload: { list: [FILES[2]!.id] },
          attachments: [{ attachmentId: FILES[2]!.id, position: 0 }],
          respondedAt: ago(20 * HOUR),
        },
      },
    ],
    ...over,
  }
}

export const waitingOf = (n: number, over: Partial<WaitingDto> = {}): WaitingDto => ({
  instanceId: roundId(n),
  entryId: entryId(n),
  itemId: ITEM_ID,
  itemTitle: '学科竞赛',
  participantId: `44444444-4444-4444-8444-${String(n).padStart(12, '0')}`,
  participantName: ['周予安', '李明', '王晓', '陈楠', '林越'][n - 1] ?? `参评人${String(n)}`,
  businessNo: String(2023011046 + n),
  unitName: '软件2023级2班',
  name: [{ label: null, value: '全国大学生数学竞赛' }],
  sort: 'first',
  roundNo: 1,
  done: 0,
  total: 1,
  step: null,
  waitingSince: ago(2 * DAY),
  submittedAt: ago(2 * DAY),
  cells: {},
  ...over,
})

type Asked = {
  readonly [key: string]: unknown
  readonly page?: string
  readonly limit?: string
  readonly search?: string
  readonly itemId?: string
  readonly focus?: string
  readonly exclude?: string | readonly string[]
}

/** the queue as the server answers for it */
export const queueOf = (
  rows: readonly WaitingDto[],
  query: Asked = {},
  over: Partial<QueueDto> = {},
): QueueDto => {
  const out = query.exclude === undefined ? [] : [query.exclude].flat()
  const said = query.search?.toLowerCase() ?? ''
  const held = rows.filter(
    (row) =>
      !out.includes(row.instanceId) &&
      (query.itemId === undefined || row.itemId === query.itemId) &&
      (said === '' ||
        [
          row.participantName,
          row.businessNo ?? '',
          row.itemTitle,
          ...row.name.map((part) => part.value),
        ].some((one) => one.toLowerCase().includes(said))),
  )
  const pageSize = Number(query.limit ?? 50)
  const at = held.findIndex((row) => row.instanceId === query.focus)
  const page = Math.max(
    1,
    Math.min(
      at === -1 ? Number(query.page ?? 1) : Math.floor(at / pageSize) + 1,
      Math.ceil(held.length / pageSize),
    ),
  )
  const counted = (of: (row: WaitingDto) => string) => {
    const many = new Map<string, number>()
    for (const row of held) many.set(of(row), (many.get(of(row)) ?? 0) + 1)
    return [...many].map(([key, count]) => ({ key, many: count })).sort((a, b) => b.many - a.many)
  }
  const fact = (column: string, of: (row: WaitingDto) => string): QueueDto['facts'][number] => {
    const values = counted(of)
    return {
      column,
      filled: held.length,
      blank: 0,
      kinds: values.length,
      values,
      repeated: values.filter((value) => value.many > 1).length,
      lengths: null,
      scale: null,
    }
  }
  return {
    items: held.slice((page - 1) * pageSize, page * pageSize),
    total: held.length,
    page,
    pageSize,
    fields: [],
    facts: [
      fact('round', (row) => row.sort),
      fact('item', (row) => row.itemId),
      fact('person', () => UNIT_ID),
      fact('called', (row) => row.name[0]?.value ?? ''),
    ],
    people: new Set(held.map((row) => row.participantId)).size,
    units: [
      {
        id: UNIT_ID,
        name: '软件2023级2班',
        parentId: null,
        many: held.length,
        within: held.length,
      },
    ],
    firstId: held[0]?.instanceId ?? null,
    at:
      at === -1
        ? null
        : {
            place: at + 1,
            previousId: held[at - 1]?.instanceId ?? null,
            nextId: held[at + 1]?.instanceId ?? null,
          },
    ...over,
  }
}

const versionOf = (review: ReviewDto): HistoryDto['revisions'][number] => ({
  id: `version-${String(review.revision.revisionNo)}`,
  revisionNo: review.revision.revisionNo,
  itemRevisionId: 'question-1',
  payload: review.revision.payload,
  note: null,
  source: 'student',
  actorId: 'someone',
  subjectId: 'someone',
  attachments: review.revision.attachments,
  createdAt: review.submittedAt,
  formConfig: review.form.formConfig,
})

/** the claim's own story, which holds the round on the bench and whatever came before */
export const historyOf = (review: ReviewDto, over: Partial<HistoryDto> = {}): HistoryDto => {
  const current = versionOf(review)
  return {
    reviewersShown: true,
    entry: {
      id: review.entryId,
      batchId: BATCH_ID,
      itemId: review.itemId,
      participantId: '44444444-4444-4444-8444-000000000001',
      status: 'in_review',
      origin: 'participant',
    } as unknown as HistoryDto['entry'],
    revisions: [current],
    events: [],
    rounds: [
      {
        id: review.id,
        roundNo: review.roundNo,
        state: review.state,
        outcome: review.outcome,
        revisionId: current.id,
        origin: 'submission',
        supersedesInstanceId: null,
        appealedInstanceId: null,
        appealedRecognitionId: null,
        effect: null,
        submittedAt: review.submittedAt,
        completedAt: review.completedAt,
        steps: [
          {
            label: '班级审核',
            nodeName: null,
            roleNames: [],
            route: 'normal',
            stageId: 'class',
            state: 'current',
            at: null,
          },
        ],
        waitingSince: review.submittedAt,
        expectedAt: null,
        events: [],
        supplements: review.supplements,
      },
    ],
    ...over,
  }
}

export const otherOf = (n: number, over: Partial<OtherDto> = {}): OtherDto => ({
  entryId: `99999999-9999-4999-8999-${String(n).padStart(12, '0')}`,
  itemId: OTHER_ITEM_ID,
  itemTitle: '创新实践',
  batch: null,
  name: [{ label: null, value: `数学建模训练营${String(n)}` }],
  telling: [],
  state: 'settled',
  worth: '2.00',
  done: 1,
  total: 1,
  submittedAt: ago(20 * DAY),
  sameFile: false,
  ...over,
})

/** what somebody has to say who looked at a claim before and found nothing to remark */
export const NO_HINTS: HintsDto = {
  source: 'test',
  name: '核对提示',
  caution: null,
  state: 'ready',
  progress: null,
  mark: '1',
  compared: null,
  note: null,
  fields: [],
  conditions: [],
  answers: [],
  notices: [],
  repeats: [],
  values: [],
  unread: [],
}

export const itemsOf = () => ({
  items: [
    { id: ITEM_ID, title: '学科竞赛', scoreGroupId: INNER_GROUP_ID },
    { id: OTHER_ITEM_ID, title: '创新实践', scoreGroupId: GROUP_ID },
  ].map((item, index) => ({
    ...item,
    batchId: BATCH_ID,
    itemType: 'evidence',
    status: 'active',
    required: false,
    maxEntries: null,
    sortOrder: index,
    currentRevision: { formConfig: { fields: [] }, displayConfig: null },
  })),
})

export const groupsOf = () => ({
  groups: [
    { id: GROUP_ID, parentGroupId: null, name: '能力拓展', cap: null, sortOrder: 0 },
    { id: INNER_GROUP_ID, parentGroupId: GROUP_ID, name: '竞赛与科研', cap: '10.00', sortOrder: 0 },
  ],
})

/** a round that takes claims and judges them now, and stops in ten days */
/** a stage with the acts it opens said as the server says them, by what it is for */
export const opening = <S extends object>(stage: S) => {
  const { reviewing, submitting, recording } = stage as Readonly<Record<string, unknown>>
  return {
    description: '',
    entryNote: '',
    operations: [
      ...(submitting === true ? ['assessment.entry.submit'] : []),
      ...(reviewing === true ? ['assessment.review.process'] : []),
      ...(recording === true ? ['assessment.entry.record'] : []),
    ],
    ...stage,
  }
}

export const timelineOf = (over: Record<string, unknown> = {}) => ({
  timeline: [
    opening({
      id: 'stage-1',
      displayName: '审核阶段',
      status: 'current',
      entry: { kind: 'entered', at: ago(5 * DAY) },
      reviewing: true,
      submitting: true,
      scope: { items: null, participantsLimited: false, includesReader: true },
      ...over,
    }),
    opening({
      id: 'stage-2',
      displayName: '公示',
      status: 'future',
      entry: { kind: 'planned', at: new Date(Date.now() + 10 * DAY).toISOString() },
      reviewing: false,
      submitting: false,
      scope: { items: null, participantsLimited: false, includesReader: true },
    }),
  ],
})

export interface Scene {
  readonly batch?: BatchDto
  /** the claims that wait, in the order of the queue */
  readonly rows?: readonly WaitingDto[]
  /** what each round is, by its id; the first claim where none is said */
  readonly reviews?: readonly ReviewDto[]
  readonly others?: readonly OtherDto[]
  /** told of every read of them, with what was asked */
  readonly onOthers?: (query: { readonly order?: string }) => void
  readonly shared?: readonly { readonly attachmentId: string; readonly entryId: string }[]
  /** what somebody who looked at the material before has to say; nothing where it is left out */
  readonly hints?: HintsDto
  /** what other plugins draw at the desk, by the slot it stands in */
  readonly slots?: Readonly<Record<string, ComponentType<never>>>
  /** answers of its own for single reads and writes */
  readonly stubs?: Record<string, unknown>
  readonly locale?: 'zh-CN' | 'en-US'
  /** who reads it; somebody new each time, as what is half written is kept for them in the browser */
  readonly reader?: string
  /** the identity the session says, where it is not the document's */
  readonly sessionIdentity?: string
  readonly storage?: Record<string, string>
  /** where the reader goes; a path of the batch */
  readonly at?: string
}

const known = (reviews: readonly ReviewDto[], id: string): ReviewDto => {
  const found = reviews.find((one) => one.id === id)
  if (found !== undefined) return found
  const n = Number(id.slice(-12))
  return {
    ...reviews[0]!,
    id,
    entryId: entryId(n),
    participantName: waitingOf(n).participantName,
    businessNo: waitingOf(n).businessNo,
  }
}

export const identityOf = (reader: string) => `identity-${reader}`

export const openScene = ({
  batch = batchOf(),
  rows = [waitingOf(1), waitingOf(2), waitingOf(3)],
  reviews = [reviewOf()],
  others = [],
  onOthers,
  shared = [],
  hints,
  slots = {},
  stubs = {},
  locale = 'zh-CN',
  reader = crypto.randomUUID(),
  sessionIdentity,
  storage,
  at = `/reviews/${roundId(1)}`,
}: Scene = {}) => {
  const read = (instanceId: string) => known(reviews, instanceId)
  return renderScreen({
    locale,
    ...(storage === undefined ? {} : { storage }),
    client: fakeClient({
      auth: {
        getSession: () =>
          Effect.succeed({
            user: { id: reader },
            identity: sessionIdentity ?? identityOf(reader),
          }),
      },
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            viewer: 'authenticated' as const,
            identity: identityOf(reader),
            pages: PAGES,
            slots: Object.fromEntries(
              Object.keys(slots).map((key) => [key, [{ id: 'another/part', order: 0 }]]),
            ),
          }),
      },
      assessment: {
        getBatch: () => Effect.succeed({ batch }),
        getTimeline: () => Effect.succeed(timelineOf()),
        listItems: () => Effect.succeed(itemsOf()),
        listScoreGroups: () => Effect.succeed(groupsOf()),
        watchBatch: () => Effect.succeed(Stream.never),
        // named because a wake-up stales the rail's count with the queue;
        // nothing on these pages reads it
        getMyOverview: () => Effect.fail(apiError('SERVICE_UNAVAILABLE')),
        getReviewDesk: () =>
          Effect.succeed({
            judging: true,
            waiting: rows.length,
            asked: 0,
            judgedToday: 0,
            items: [...new Set(rows.map((row) => row.itemId))].map((itemId) => ({
              itemId,
              waiting: rows.filter((row) => row.itemId === itemId).length,
            })),
          }),
        listReviewQueue: ({ query }: { query: Asked }) => Effect.succeed(queueOf(rows, query)),
        listAwaitingSupplements: () =>
          Effect.succeed({ items: [], total: 0, page: 1, pageSize: 50 }),
        listReviewActs: () =>
          Effect.succeed({ items: [], nextCursor: null, days: [], itemIds: [] }),
        getReviewInstance: ({ params }: { params: { instanceId: string } }) =>
          Effect.succeed({ review: read(params.instanceId) }),
        getEntryHistory: ({ params }: { params: { entryId: string } }) =>
          Effect.succeed(
            historyOf(
              reviews.find((one) => one.entryId === params.entryId) ?? {
                ...reviews[0]!,
                entryId: params.entryId,
              },
            ),
          ),
        listOtherClaims: ({
          query,
        }: {
          query: { search?: string; place?: string; order?: string }
        }) => {
          onOthers?.(query)
          const said = query.search ?? ''
          const placeOf = (one: OtherDto) =>
            one.batch !== null ? 'elsewhere' : one.itemId === ITEM_ID ? 'item' : 'round'
          const items = others.filter(
            (one) =>
              (one.name[0]?.value ?? '').includes(said) &&
              (query.place === undefined || placeOf(one) === query.place),
          )
          const at = (place: string) => others.filter((one) => placeOf(one) === place).length
          return Effect.succeed({
            items,
            page: 1,
            pageSize: 50,
            total: items.length,
            all: others.length,
            many: { item: at('item'), round: at('round'), elsewhere: at('elsewhere') },
            shared,
          })
        },
        getReviewAdvice: () => Effect.succeed({ advice: hints === undefined ? [] : [hints] }),
        wantReviewAdvice: () => Effect.succeed(undefined),
        // nothing to work the amount out by on the page, unless a case brings it
        getReviewRule: () => Effect.fail(apiError('ASSESSMENT_REVIEW_NOT_FOUND')),
        previewDetermination: () => Effect.succeed({ issues: [], amount: '3.00', refusal: null }),
        listStagedAttachmentDescriptors: () => Effect.succeed({ attachments: [] }),
        ...stubs,
      },
    }),
    routes: [
      {
        path: '/assessment/batches/:batchId/reviews',
        element: <Room>{<ReviewInboxPage />}</Room>,
      },
      {
        path: '/assessment/batches/:batchId/reviews/:instanceId',
        element: <Room>{<ReviewInstancePage />}</Room>,
      },
    ] as never,
    registry: {
      slots: Object.fromEntries(
        Object.entries(slots).map(([key, part]) => [key, { 'another/part': part }]),
      ),
    } as never,
    route: `/assessment/batches/${BATCH_ID}${at}`,
  })
}

/** the room the shell gives a page, so that its parts scroll as they do in the product */
function Room({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', height: '100dvh', flexDirection: 'column', overflow: 'hidden' }}>
      {children}
    </div>
  )
}
