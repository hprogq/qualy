import { Effect, Stream } from 'effect'
import { useNavigate } from 'react-router'
import type { assessmentApi } from '@qualy/plugin-assessment/client/api'
import type { ApiResult } from '@qualy/web-runtime/api'
import RoundClaimsPage from '../../src/client/round-claims/RoundClaimsPage.tsx'
import {
  ago,
  available,
  type BatchDto,
  batchOf,
  BATCH_ID,
  DAY,
  DEFAULT_VIEWPORT,
  entryId,
  GROUP_ID,
  groupsOf,
  type HistoryDto,
  historyOf,
  INNER_GROUP_ID,
  ITEM_ID,
  OTHER_ITEM_ID,
  reviewOf,
  timelineOf,
  UNIT_ID,
} from './bench.tsx'
import { emptyManifest, fakeClient, renderScreen } from './screen.tsx'

// The claims of a round on stand-ins for the api, answered the way the server
// answers: narrowed to a question, to some people, to words and to what a
// column holds, a page at a time.

export type ClaimsDto = ApiResult<typeof assessmentApi, 'assessment', 'listClaims'>
export type ClaimDto = ClaimsDto['items'][number]
export type ActsDto = ApiResult<typeof assessmentApi, 'assessment', 'listRoundActs'>
export type ActDto = ActsDto['items'][number]
export type FindingsDto = ApiResult<typeof assessmentApi, 'assessment', 'getQuestionFindings'>
export type RoundFindingsDto = ApiResult<typeof assessmentApi, 'assessment', 'getRoundFindings'>
export type EntryDto = ApiResult<typeof assessmentApi, 'assessment', 'getEntry'>['entry']

export {
  ago,
  available,
  BATCH_ID,
  batchOf,
  DAY,
  DEFAULT_VIEWPORT,
  entryId,
  INNER_GROUP_ID,
  ITEM_ID,
  OTHER_ITEM_ID,
  UNIT_ID,
}
export const RECORDED_ITEM_ID = '22222222-2222-4222-8222-222222222224'
export const participantId = (n: number) => `44444444-4444-4444-8444-${String(n).padStart(12, '0')}`
export const hidden = { state: 'hidden', reason: null } as const

const NAMES = ['周予安', '李明', '王晓', '陈楠', '林越', '周予安']

/** whoever runs the round, and may put right what was decided in it */
export const managedBatch = (over: Partial<BatchDto> = {}): BatchDto =>
  batchOf({
    manageable: true,
    capabilities: {
      personal: false,
      review: true,
      record: true,
      manage: true,
      redetermine: true,
      readAll: true,
      statistics: false,
    },
    ...over,
  })

export const claimOf = (n: number, over: Partial<ClaimDto> = {}): ClaimDto => ({
  entryId: entryId(n),
  itemId: ITEM_ID,
  itemTitle: '学科竞赛',
  participantId: participantId(n),
  participantName: NAMES[n - 1] ?? `参评人${String(n)}`,
  unitName: '软件2023级2班',
  businessNo: String(2023011046 + n),
  name: [
    { label: null, value: '全国大学生数学竞赛' },
    { label: null, value: '国家级' },
  ],
  found: null,
  filedAt: ago((n + 1) * DAY),
  worth: '3.00',
  cells: { 'field:name': '全国大学生数学竞赛', 'field:level': 'national' },
  was: {},
  state: 'settled',
  recorded: false,
  wants: null,
  dueAt: null,
  decidedAt: ago(DAY),
  reason: null,
  done: 1,
  total: 1,
  step: null,
  waitingSince: null,
  corrections: {
    returnForRevision: available,
    reopen: available,
    redetermine: available,
  },
  ...over,
})

/** one of each way a claim can stand, the last of them on another question */
export const standingClaims: readonly ClaimDto[] = [
  claimOf(1),
  claimOf(2, {
    state: 'review',
    worth: null,
    decidedAt: null,
    done: 0,
    step: { label: '班级审核', nodeName: null, roleNames: [] },
    waitingSince: ago(2 * DAY),
    corrections: { returnForRevision: available, reopen: hidden, redetermine: hidden },
  }),
  claimOf(3, {
    state: 'refused',
    worth: null,
    done: 0,
    reason: '证明材料无法清晰辨识',
    corrections: { returnForRevision: hidden, reopen: available, redetermine: available },
  }),
  claimOf(4, {
    state: 'owner',
    wants: 'revision',
    worth: null,
    done: 0,
    decidedAt: null,
    dueAt: new Date(Date.now() + 2 * DAY).toISOString(),
    corrections: { returnForRevision: hidden, reopen: hidden, redetermine: hidden },
  }),
  claimOf(5, {
    state: 'stuck',
    worth: null,
    done: 0,
    decidedAt: null,
    step: { label: '班级审核', nodeName: null, roleNames: [] },
    waitingSince: ago(DAY),
    corrections: { returnForRevision: available, reopen: hidden, redetermine: hidden },
  }),
  claimOf(6, {
    itemId: OTHER_ITEM_ID,
    itemTitle: '创新实践',
    name: [{ label: null, value: '数学建模训练营' }],
    cells: { 'field:name': '数学建模训练营' },
    businessNo: '2023011099',
  }),
]

const FIELDS: ClaimsDto['fields'] = [
  {
    key: 'field:name',
    name: '竞赛名称',
    kind: 'text',
    whole: false,
    options: [],
    judged: false,
    staff: false,
  },
  {
    key: 'field:level',
    name: '获奖级别',
    kind: 'choice',
    whole: false,
    options: [
      { value: 'national', label: '国家级' },
      { value: 'provincial', label: '省部级' },
    ],
    judged: true,
    staff: false,
  },
]

export type Asked = {
  readonly [key: string]: unknown
  readonly page?: string
  readonly limit?: string
  readonly search?: string
  readonly itemId?: string
  readonly people?: string | readonly string[]
  readonly filter?: string
  readonly basis?: string
}

const said = (row: ClaimDto): string =>
  [row.participantName, row.businessNo, row.itemTitle, ...row.name.map((part) => part.value)]
    .join(' ')
    .toLowerCase()

const heldBy = (rows: readonly ClaimDto[], query: Asked): readonly ClaimDto[] => {
  const people = query.people === undefined ? [] : [query.people].flat()
  const filter = (query.filter === undefined ? {} : JSON.parse(query.filter)) as Record<
    string,
    readonly string[]
  >
  return rows.filter(
    (row) =>
      (query.itemId === undefined || row.itemId === query.itemId) &&
      (people.length === 0 || people.includes(row.participantId)) &&
      said(row).includes(query.search?.toLowerCase() ?? '') &&
      Object.entries(filter).every(([column, values]) =>
        column === 'state'
          ? values.includes(row.state)
          : column.startsWith('moved:')
            ? row.was[column.slice('moved:'.length)] !== undefined
            : values.includes(row.cells[column] ?? ''),
      ),
  )
}

/** the claims as the server lists them */
export const claimsPageOf = (
  rows: readonly ClaimDto[],
  query: Asked = {},
  over: Partial<ClaimsDto> = {},
): ClaimsDto => {
  const { state: _, ...rest } = (
    query.filter === undefined ? {} : JSON.parse(query.filter)
  ) as Record<string, readonly string[]>
  const held = heldBy(rows, query)
  // what a column holds is counted without what it is narrowed to itself
  const everyState = heldBy(rows, { ...query, filter: JSON.stringify(rest) })
  const pageSize = Number(query.limit ?? 50)
  const page = Math.max(
    1,
    Math.min(Number(query.page ?? 1), Math.ceil(held.length / pageSize) || 1),
  )
  const fact = (
    column: string,
    among: readonly ClaimDto[],
    of: (row: ClaimDto) => string | undefined,
  ): ClaimsDto['facts'][number] => {
    const many = new Map<string, number>()
    for (const row of among) {
      const value = of(row)
      if (value !== undefined) many.set(value, (many.get(value) ?? 0) + 1)
    }
    const values = [...many]
      .map(([key, count]) => ({ key, many: count }))
      .sort((a, b) => b.many - a.many)
    const filled = values.reduce((sum, one) => sum + one.many, 0)
    return {
      column,
      filled,
      blank: among.length - filled,
      kinds: values.length,
      values,
      repeated: values.filter((value) => value.many > 1).length,
      lengths: column === 'field:name' ? { mean: 9, most: 9 } : null,
      scale: null,
    }
  }
  return {
    items: held.slice((page - 1) * pageSize, page * pageSize),
    total: held.length,
    page,
    pageSize,
    fields: query.itemId === undefined ? [] : FIELDS,
    facts: [
      fact('state', everyState, (row) => row.state),
      fact('person', held, () => UNIT_ID),
      fact('item', held, (row) => row.itemId),
      fact('called', held, (row) => row.name[0]?.value),
      ...(query.itemId === undefined
        ? []
        : FIELDS.flatMap(({ key, judged }) => [
            fact(key, held, (row) =>
              query.basis === 'filed' ? (row.was[key] ?? row.cells[key]) : row.cells[key],
            ),
            ...(judged && query.basis !== 'filed'
              ? [
                  fact(`moved:${key}`, held, (row) =>
                    row.was[key] === undefined ? undefined : 'yes',
                  ),
                ]
              : []),
          ])),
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
    firstId: held[0]?.entryId ?? null,
    at: null,
    ...over,
  }
}

export const actOf = (n: number, over: Partial<ActDto> = {}): ActDto => ({
  id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(n).padStart(12, '0')}`,
  at: ago(n * DAY),
  verdict: 'pass',
  by: { id: 'reviewer-1', name: '张老师' },
  step: { label: '班级审核', nodeName: null, roleNames: [] },
  entryId: entryId(n),
  itemId: ITEM_ID,
  itemTitle: '学科竞赛',
  participantId: participantId(n),
  participantName: NAMES[n - 1] ?? `参评人${String(n)}`,
  unitName: '软件2023级2班',
  businessNo: String(2023011046 + n),
  name: [{ label: null, value: '全国大学生数学竞赛' }],
  reason: null,
  comment: '材料属实',
  change: null,
  took: 90 * 60_000,
  ...over,
})

export const actsPageOf = (rows: readonly ActDto[], query: Asked = {}): ActsDto => {
  const chosen = (query.filter === undefined ? {} : JSON.parse(query.filter)) as Record<
    string,
    readonly string[]
  >
  const held = rows.filter(
    (row) =>
      (chosen['verdict']?.includes(row.verdict) ?? true) &&
      (chosen['by']?.includes(row.by?.id ?? '') ?? true) &&
      (query['since'] === undefined || row.at >= String(query['since'])),
  )
  const verdicts = new Map<string, number>()
  for (const row of rows) verdicts.set(row.verdict, (verdicts.get(row.verdict) ?? 0) + 1)
  return {
    items: held,
    total: held.length,
    page: 1,
    pageSize: 50,
    fields: [],
    facts: [
      {
        column: 'verdict',
        filled: rows.length,
        blank: 0,
        kinds: verdicts.size,
        values: [...verdicts].map(([key, many]) => ({ key, many })),
        repeated: 0,
        lengths: null,
        scale: null,
      },
    ],
    people: held.length,
    units: [
      {
        id: UNIT_ID,
        name: '软件2023级2班',
        parentId: null,
        many: held.length,
        within: held.length,
      },
    ],
    firstId: held[0]?.id ?? null,
    at: null,
    doers: [
      { id: 'reviewer-1', name: '张老师', many: rows.length },
      { id: 'reviewer-2', name: '赵老师', many: 0 },
    ],
  }
}

/** nothing is worth another look */
export const clearRound: RoundFindingsDto = {
  differ: [],
  again: [],
  files: [],
  moved: [],
  sharedFiles: 0,
}

export const stampOf = (n: number) => String(n).repeat(64)

export const foundOf = (
  n: number,
  over: Partial<NonNullable<FindingsDto['differ']>['items'][number]> = {},
): NonNullable<FindingsDto['differ']>['items'][number] => ({
  key: stampOf(n),
  stamp: stampOf(n),
  name: '',
  words: ['全国大学生数学竞赛'],
  others: [],
  ways: 0,
  values: [
    { said: 'national', many: 3 },
    { said: 'provincial', many: 1 },
  ],
  many: 4,
  people: 4,
  claims: [
    {
      entryId: entryId(2),
      itemId: ITEM_ID,
      itemTitle: '学科竞赛',
      participantId: participantId(2),
      participantName: '李明',
      unitName: '软件2023级2班',
      name: [{ label: null, value: '全国大学生数学竞赛' }],
      status: 'approved',
      filedAt: ago(3 * DAY),
      said: 'provincial',
      was: 'national',
      why: '证书为省赛',
      byName: '张老师',
      determinedAt: ago(DAY),
    },
  ],
  more: 0,
  checked: null,
  ...over,
})

type FoundDto = NonNullable<FindingsDto['differ']>

/** what was found of one kind, counted as the server counts it */
export const foundList = (...items: FoundDto['items'][number][]): FoundDto => {
  const open = items.filter(({ checked }) => checked === null)
  return {
    items,
    many: items.length,
    open: {
      many: open.length,
      claims: open.reduce((sum, { many, values }) => sum + many - (values[0]?.many ?? 0), 0),
      people: open.length,
    },
  }
}

/** how the claims are compared, until a case says otherwise: by name, in the level */
export const comparedOf = (
  over: Partial<NonNullable<FindingsDto['compared']>> = {},
): NonNullable<FindingsDto['compared']> => ({
  by: ['field:name'],
  on: 'field:level',
  calls: false,
  fields: FIELDS.slice(1).map(({ key }) => ({ column: key, compared: 6, differing: 0 })),
  ...over,
})

export const findingsOf = (over: Partial<FindingsDto> = {}): FindingsDto => ({
  compared: comparedOf(),
  by: FIELDS.slice(),
  on: FIELDS.slice(1),
  differ: foundList(),
  again: foundList(),
  files: foundList(),
  moved: [],
  movedClaims: 0,
  ...over,
})

/** a claim as it is kept, for its drawer */
export const entryDto = (row: ClaimDto, over: Partial<EntryDto> = {}): EntryDto =>
  ({
    id: row.entryId,
    batchId: BATCH_ID,
    itemId: row.itemId,
    participantId: row.participantId,
    status:
      row.state === 'settled'
        ? 'approved'
        : row.state === 'refused'
          ? 'rejected'
          : row.state === 'owner'
            ? 'needs_revision'
            : 'in_review',
    source: 'student',
    currentRevision: {
      id: 'version-1',
      revisionNo: 1,
      itemRevisionId: 'question-1',
      payload: { name: '全国大学生数学竞赛', level: 'national' },
      note: null,
      source: 'student',
      actorId: 'someone',
      subjectId: 'someone',
      attachments: [],
      createdAt: row.filedAt,
    },
    currentReviewInstanceId: null,
    createdAt: row.filedAt,
    reviseBy: row.dueAt,
    supplement: null,
    refusal:
      row.state === 'refused' || row.state === 'owner'
        ? {
            kind: 'rejected',
            reason: row.reason,
            comment: '请重新拍摄',
            suggestedPayload: null,
            actorName: '张老师',
            at: ago(DAY),
          }
        : null,
    openRound: null,
    recognition:
      row.state === 'settled'
        ? {
            id: 'determination-1',
            source: 'review',
            entryRevisionId: 'version-1',
            fields: [{ id: 'level', schema: LEVEL }],
            values: { level: 'national' },
            createdAt: ago(DAY),
            actorName: '张老师',
            byPanel: false,
          }
        : null,
    capabilities: {
      edit: hidden,
      submit: hidden,
      withdraw: hidden,
      appeal: hidden,
      abandon: hidden,
    },
    ...over,
  }) as unknown as EntryDto

export const LEVEL = {
  type: 'string',
  enum: ['national', 'provincial'],
  title: '获奖级别',
  'x-qualy-enumLabels': { national: '国家级', provincial: '省部级' },
}

const FORM = {
  fields: [
    { id: 'name', key: 'name', type: 'text', label: '竞赛名称' },
    {
      id: 'level',
      key: 'level',
      type: 'choice',
      label: '获奖级别',
      options: [
        { value: 'national', label: '国家级' },
        { value: 'provincial', label: '省部级' },
      ],
    },
  ],
}

export const questionsOf = () => ({
  items: [
    { id: ITEM_ID, title: '学科竞赛', scoreGroupId: INNER_GROUP_ID, channels: ['participant'] },
    { id: OTHER_ITEM_ID, title: '创新实践', scoreGroupId: GROUP_ID, channels: ['participant'] },
    {
      id: RECORDED_ITEM_ID,
      title: '不及格扣分',
      scoreGroupId: GROUP_ID,
      channels: ['administrative'],
    },
  ].map(({ channels, ...item }, index) => ({
    ...item,
    batchId: BATCH_ID,
    itemType: 'evidence',
    status: 'active',
    maxEntries: null,
    sortOrder: index,
    voidReason: null,
    currentRevision: {
      id: 'question-1',
      revisionNo: 1,
      entryChannels: channels,
      formConfig: FORM,
      scoringConfig: {
        recognitions: { level: { label: '获奖级别', schema: LEVEL, defaultFromFieldId: 'level' } },
      },
      reviewPolicy: null,
      displayConfig: null,
      reason: null,
      createdAt: ago(30 * DAY),
    },
    createdAt: ago(30 * DAY),
  })),
})

/** what a determination on the question consists of */
export const CONTRACT = {
  itemRevisionId: 'question-1',
  fields: [{ id: 'level', schema: LEVEL }],
  defaults: [{ recognitionId: 'level', payloadKey: 'level', assignment: { kind: 'direct' } }],
}

export interface ClaimsScene {
  readonly batch?: BatchDto
  readonly rows?: readonly ClaimDto[]
  readonly acts?: readonly ActDto[]
  readonly round?: RoundFindingsDto
  readonly findings?: FindingsDto
  readonly stubs?: Record<string, unknown>
  readonly locale?: 'zh-CN' | 'en-US'
  /** the rest of the address: `?item=…` */
  readonly at?: string
}

export const historyFor = (row: ClaimDto): HistoryDto =>
  historyOf(
    reviewOf({ entryId: row.entryId, state: row.state === 'review' ? 'active' : 'completed' }),
  )

export const openClaims = ({
  batch = managedBatch(),
  rows = standingClaims,
  acts = [actOf(1), actOf(2, { verdict: 'refuse', reason: '证明材料无法清晰辨识' })],
  round = clearRound,
  findings = findingsOf(),
  stubs = {},
  locale = 'zh-CN',
  at = '',
}: ClaimsScene = {}) => {
  const one = (id: string) => rows.find((row) => row.entryId === id) ?? rows[0]!
  return renderScreen({
    locale,
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            viewer: 'authenticated' as const,
            pages: [
              { id: 'assessment/batch-claims', path: '/assessment/batches/:batchId/claims' },
              { id: 'assessment/batch-results', path: '/assessment/batches/:batchId/results' },
              { id: 'assessment/batch-items', path: '/assessment/batches/:batchId/items' },
            ].map((entry) => ({ ...entry, layout: 'admin' })),
          }),
      },
      assessment: {
        getBatch: () => Effect.succeed({ batch }),
        getTimeline: () => Effect.succeed(timelineOf()),
        listItems: () => Effect.succeed(questionsOf()),
        listScoreGroups: () => Effect.succeed(groupsOf()),
        watchBatch: () => Effect.succeed(Stream.never),
        getClaimContents: ({ query }: { query: Asked }) => {
          const held = heldBy(rows, {
            ...(query.people === undefined ? {} : { people: query.people }),
          })
          const people = query.people === undefined ? [] : [query.people].flat()
          return Effect.succeed({
            items: [ITEM_ID, OTHER_ITEM_ID].map((itemId) => ({
              itemId,
              all: held.filter((row) => row.itemId === itemId).length,
              review: held.filter(
                (row) => row.itemId === itemId && (row.state === 'review' || row.state === 'stuck'),
              ).length,
            })),
            acts: acts.length,
            people: people.flatMap((id) => {
              const row = rows.find((each) => each.participantId === id)
              return row === undefined
                ? []
                : [
                    {
                      participantId: id,
                      name: row.participantName,
                      businessNo: row.businessNo,
                      unitName: row.unitName,
                    },
                  ]
            }),
          })
        },
        listClaims: ({ query }: { query: Asked }) => Effect.succeed(claimsPageOf(rows, query)),
        findClaimants: ({ query }: { query: Asked }) => {
          const people = [query.people ?? []].flat()
          const words = String(query.search).toLowerCase()
          const near = rows.filter(
            (row) =>
              !people.includes(row.participantId) &&
              (row.participantName.includes(words) || row.businessNo?.includes(words) === true),
          )
          return Effect.succeed({
            many: heldBy(rows, query).length,
            found: near.length,
            people: near.slice(0, 6).map((row) => ({
              participantId: row.participantId,
              name: row.participantName,
              businessNo: row.businessNo,
              unitName: row.unitName,
              many: rows.filter((each) => each.participantId === row.participantId).length,
            })),
          })
        },
        listRoundActs: ({ query }: { query: Asked }) => Effect.succeed(actsPageOf(acts, query)),
        getRoundFindings: () => Effect.succeed(round),
        getQuestionFindings: () => Effect.succeed(findings),
        getClaim: ({ params }: { params: { entryId: string } }) =>
          Effect.succeed({ claim: one(params.entryId) }),
        getEntry: ({ params }: { params: { entryId: string } }) =>
          Effect.succeed({ entry: entryDto(one(params.entryId)) }),
        getEntryHistory: ({ params }: { params: { entryId: string } }) =>
          Effect.succeed(historyFor(one(params.entryId))),
        getReviewTracking: () => Effect.succeed({ available: false }),
        getRecognitionContract: () => Effect.succeed({ contract: CONTRACT }),
        ...stubs,
      },
    }),
    routes: [
      { path: '/assessment/batches/:batchId/claims', element: <Room>{<RoundClaimsPage />}</Room> },
      { path: '/assessment/batches/:batchId/results', element: <h1>参评名单</h1> },
    ] as never,
    route: `/assessment/batches/${BATCH_ID}/claims${at}`,
  })
}

/** the room the shell gives a page, so that its parts scroll as they do in the product */
function Room({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate()
  return (
    <div style={{ display: 'flex', height: '100dvh', flexDirection: 'column', overflow: 'hidden' }}>
      {children}
      {/* the browser's own back, which has no key on the page */}
      <button type="button" hidden data-testid="history-back" onClick={() => void navigate(-1)}>
        back
      </button>
    </div>
  )
}

export const goBack = () =>
  (document.querySelector('[data-testid="history-back"]') as HTMLButtonElement).click()
