import { Effect, Stream } from 'effect'
import { useNavigate } from 'react-router'
import type { assessmentApi } from '@qualy/plugin-assessment/client/api'
import type { ApiResult } from '@qualy/web-runtime/api'
import OfficePage from '../../src/client/office/OfficePage.tsx'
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
  INNER_GROUP_ID,
  opening,
  timelineOf,
} from './bench.tsx'
import { emptyManifest, fakeClient, renderScreen } from './screen.tsx'

// What the office records in a round, on stand-ins for the api that answer
// the way the server answers: a class recorded on already, one that is not,
// and a unit people stand at beside the class below it.

export type RecordsDto = ApiResult<typeof assessmentApi, 'assessment', 'listOfficeRecords'>
export type RecordDto = RecordsDto['items'][number]
export type UnrecordedRow = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listUnrecorded'
>['items'][number]
export type RevokedRow = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listRevokedRecords'
>['items'][number]
export type ActRow = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listOfficeActs'
>['items'][number]
export type ActDto = ApiResult<typeof assessmentApi, 'assessment', 'getOfficeAct'>
export type TargetsDto = ApiResult<typeof assessmentApi, 'assessment', 'getRecordTargets'>
export type TargetPerson = ApiResult<
  typeof assessmentApi,
  'assessment',
  'findRecordTargets'
>['people'][number]
export type PreviewDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'previewAdministrativeImport'
>
export type EntryDto = ApiResult<typeof assessmentApi, 'assessment', 'getEntry'>['entry']

export { ago, available, BATCH_ID, batchOf, DAY, DEFAULT_VIEWPORT, entryId }
export const hidden = { state: 'hidden', reason: null } as const

const id = (kind: string, n: number) =>
  `${kind.repeat(8)}-${kind.repeat(4)}-4${kind.repeat(3)}-8${kind.repeat(3)}-${String(n).padStart(12, '0')}`
export const participantId = (n: number) => id('4', n)
export const unitId = (n: number) => id('5', n)
export const actId = (n: number) => id('6', n)
/** absences counted, once each; and titles won, up to three each */
export const ABSENCE = id('2', 1)
export const AWARD = id('2', 2)

export const COLLEGE = unitId(1)
export const SOFTWARE = unitId(2)
export const CLASS_1 = unitId(3)
export const CLASS_2 = unitId(4)
export const NETWORK = unitId(5)
export const CLASS_3 = unitId(6)
const UNIT_NAME: Readonly<Record<string, string>> = {
  [COLLEGE]: '信息学院',
  [SOFTWARE]: '软件工程',
  [CLASS_1]: '软件 1 班',
  [CLASS_2]: '软件 2 班',
  [NETWORK]: '网络工程',
  [CLASS_3]: '网工 3 班',
}

export const numberOf = (n: number) => String(2023140100 + n)
const PEOPLE = [
  ['周予安', CLASS_1],
  ['李明', CLASS_1],
  ['王晓', CLASS_1],
  ['陈楠', CLASS_2],
  ['林越', CLASS_2],
  ['何慧', NETWORK],
  ['赵磊', CLASS_3],
] as const

/** somebody the office may record on, or may not */
export const targetOf = (n: number, over: Partial<TargetPerson> = {}): TargetPerson => ({
  participantId: participantId(n),
  name: PEOPLE[n - 1]![0],
  businessNo: numberOf(n),
  unitId: PEOPLE[n - 1]![1],
  unitName: UNIT_NAME[PEOPLE[n - 1]![1]]!,
  has: 0,
  refused: null,
  ...over,
})

/** 周予安 has one already, and 陈楠 is nobody this stage is for */
export const TARGETS: readonly TargetPerson[] = [
  targetOf(1, { has: 1, refused: 'max-entries-reached' }),
  targetOf(2),
  targetOf(3),
  targetOf(4, { refused: 'participant-out-of-scope' }),
  targetOf(5),
  targetOf(6),
  targetOf(7),
]

export const targetsOf = (
  people: readonly TargetPerson[],
  maxEntries: number | null = 1,
): TargetsDto => {
  const at = (unit: string) => people.filter((one) => one.unitId === unit)
  return {
    units: [
      [COLLEGE, null],
      [SOFTWARE, COLLEGE],
      [CLASS_1, SOFTWARE],
      [CLASS_2, SOFTWARE],
      [NETWORK, COLLEGE],
      [CLASS_3, NETWORK],
    ].map(([unit, parentId]) => ({
      id: unit!,
      name: UNIT_NAME[unit!]!,
      parentId: parentId ?? null,
      free: at(unit!).filter((one) => one.refused === null).length,
      full: at(unit!).filter((one) => one.refused?.includes('reached') === true).length,
      shut: at(unit!).filter((one) => one.refused === 'participant-out-of-scope').length,
    })),
    shut: null,
    maxEntries,
  }
}

const TIMES = { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 2, title: '缺勤次数' }
export const LEVEL = {
  type: 'string',
  enum: ['national', 'provincial'],
  title: '认定级别',
  'x-qualy-enumLabels': { national: '国家级', provincial: '省部级' },
}

export const FORMS = {
  [ABSENCE]: {
    fields: [{ id: 'times', key: 'times', type: 'integer', label: '缺勤次数', required: true }],
  },
  [AWARD]: {
    fields: [
      { id: 'name', key: 'name', type: 'text', label: '荣誉名称', required: true },
      {
        id: 'level',
        key: 'level',
        type: 'choice',
        label: '荣誉级别',
        required: true,
        options: [
          { value: 'national', label: '国家级' },
          { value: 'provincial', label: '省部级' },
        ],
      },
      { id: 'proof', key: 'proof', type: 'attachment', label: '证明材料', maxCount: 3 },
    ],
  },
} as const

/** the absences are converted on the way to what is determined; the level is what is determined */
export const CONTRACTS = {
  [ABSENCE]: {
    itemRevisionId: 'absence-1',
    fields: [{ id: 'rec-times', schema: TIMES }],
    defaults: [
      {
        recognitionId: 'rec-times',
        payloadKey: 'times',
        assignment: { kind: 'convert' as const, converter: 'integer-to-decimal@1' as const },
      },
    ],
  },
  [AWARD]: {
    itemRevisionId: 'award-1',
    fields: [{ id: 'rec-level', schema: LEVEL }],
    defaults: [
      { recognitionId: 'rec-level', payloadKey: 'level', assignment: { kind: 'direct' as const } },
    ],
  },
}

export const questionsOf = () => ({
  items: (
    [
      [ABSENCE, '早晚自习缺勤', GROUP_ID, 1, 'absence-1'],
      [AWARD, '荣誉称号', INNER_GROUP_ID, 3, 'award-1'],
    ] as const
  ).map(([itemId, title, scoreGroupId, maxEntries, revision], sortOrder) => ({
    id: itemId,
    title,
    scoreGroupId,
    batchId: BATCH_ID,
    itemType: 'evidence',
    status: 'active',
    maxEntries,
    sortOrder,
    voidReason: null,
    currentRevision: {
      id: revision,
      revisionNo: 1,
      entryChannels: ['administrative'],
      formConfig: FORMS[itemId],
      scoringConfig: {
        recognitions: Object.fromEntries(
          CONTRACTS[itemId]!.fields.map((field, at) => [
            field.id,
            {
              schema: field.schema,
              defaultFromFieldId: CONTRACTS[itemId]!.defaults[at]!.payloadKey,
            },
          ]),
        ),
      },
      reviewPolicy: null,
      displayConfig: null,
      reason: null,
      createdAt: ago(30 * DAY),
    },
    createdAt: ago(30 * DAY),
  })),
})

/** a round that does not record now, and will in ten days */
export const recordingFrom = () => {
  const { timeline } = timelineOf({ recording: false })
  const { operations: _, ...later } = timeline[1]!
  return { timeline: [timeline[0]!, opening({ ...later, recording: true })] }
}

/** a round that records now, and stops in ten days */
export const recordingUntil = (over: Record<string, unknown> = {}) =>
  timelineOf({ recording: true, ...over })

export const recordOf = (n: number, over: Partial<RecordDto> = {}): RecordDto => ({
  entryId: entryId(n),
  itemId: ABSENCE,
  itemTitle: '早晚自习缺勤',
  participantId: participantId(n),
  participantName: PEOPLE[n - 1]?.[0] ?? `参评人${String(n)}`,
  unitName: '软件 1 班',
  businessNo: numberOf(n),
  name: [{ label: '缺勤次数', value: '5' }],
  found: null,
  filedAt: ago(n * DAY),
  worth: '-2.50',
  cells: { 'field:times': '5' },
  was: {},
  state: 'settled',
  recorded: true,
  wants: null,
  dueAt: null,
  decidedAt: ago(n * DAY),
  reason: null,
  done: 0,
  total: 0,
  step: null,
  waitingSince: null,
  corrections: { returnForRevision: hidden, reopen: hidden, redetermine: available },
  basis: '年级考勤通报',
  recordedAt: ago(n * DAY),
  recordedBy: '蔡老师',
  recordedById: null,
  act: {
    by: 'record',
    id: actId(1),
    at: ago(n * DAY),
    byId: null,
    byName: '蔡老师',
    many: 3,
    rowNo: null,
  },
  revoke: available,
  ...over,
})

/** one that stands, one somebody contests, and one brought in from a file on another question */
export const RECORDS: readonly RecordDto[] = [
  recordOf(1),
  recordOf(2, {
    state: 'review',
    done: 0,
    total: 3,
    step: { label: '年级审核', nodeName: null, roleNames: [] },
  }),
  recordOf(3, {
    itemId: AWARD,
    itemTitle: '荣誉称号',
    name: [{ label: null, value: '优秀团员' }],
    cells: { 'field:name': '优秀团员', 'field:level': 'provincial' },
    worth: '2.00',
    basis: '校团委表彰决定',
    act: {
      by: 'import',
      id: actId(2),
      at: ago(3 * DAY),
      byId: null,
      byName: '张老师',
      many: 2,
      rowNo: 7,
    },
  }),
]

export type Asked = {
  readonly [key: string]: unknown
  readonly page?: string
  readonly itemId?: string
  readonly unitId?: string
  readonly search?: string
  readonly filter?: string
  readonly act?: string
}

const field = (
  key: string,
  name: string,
  kind: RecordsDto['fields'][number]['kind'],
  options: RecordsDto['fields'][number]['options'] = [],
): RecordsDto['fields'][number] => ({
  key,
  name,
  kind,
  whole: kind === 'number',
  options,
  judged: false,
  staff: false,
})
export const FIELDS: Readonly<Record<string, RecordsDto['fields']>> = {
  [ABSENCE]: [field('field:times', '缺勤次数', 'number')],
  [AWARD]: [
    field('field:name', '荣誉名称', 'text'),
    field('field:level', '荣誉级别', 'choice', [
      { value: 'national', label: '国家级' },
      { value: 'provincial', label: '省部级' },
    ]),
  ],
}

const units = (many: number): RecordsDto['units'] => [
  { id: SOFTWARE, name: '软件工程', parentId: null, many: 0, within: many },
  { id: CLASS_1, name: '软件 1 班', parentId: SOFTWARE, many, within: many },
]

/** the records as the server lists them */
export const recordsPageOf = (rows: readonly RecordDto[], query: Asked = {}): RecordsDto => {
  const filter = (query.filter === undefined ? {} : JSON.parse(query.filter)) as Record<
    string,
    readonly string[]
  >
  const among = rows.filter(
    (row) =>
      (query.itemId === undefined || row.itemId === query.itemId) &&
      (query.act === undefined || query.act === `${row.act!.by}:${row.act!.id}`) &&
      [
        row.participantName,
        row.businessNo,
        row.itemTitle,
        row.basis,
        ...row.name.map(({ value }) => value),
      ]
        .join(' ')
        .includes(query.search ?? ''),
  )
  const held = among.filter((row) => filter['state']?.includes(row.state) ?? true)
  const states = new Map<string, number>()
  for (const row of among) states.set(row.state, (states.get(row.state) ?? 0) + 1)
  return {
    items: held,
    total: held.length,
    page: 1,
    pageSize: 50,
    fields: query.itemId === undefined ? [] : FIELDS[query.itemId]!,
    facts: [
      {
        column: 'state',
        filled: among.length,
        blank: 0,
        kinds: states.size,
        values: [...states].map(([key, many]) => ({ key, many })),
        repeated: 0,
        lengths: null,
        scale: null,
      },
    ],
    people: held.length,
    units: units(held.length),
    firstId: held[0]?.entryId ?? null,
    at: null,
  }
}

export const unrecordedOf = (n: number, over: Partial<UnrecordedRow> = {}): UnrecordedRow => ({
  ...targetOf(n),
  above: '软件工程',
  ...over,
})

export const revokedOf = (n: number, over: Partial<RevokedRow> = {}): RevokedRow => ({
  entryId: entryId(80 + n),
  itemId: ABSENCE,
  itemTitle: '早晚自习缺勤',
  participantId: participantId(n),
  participantName: PEOPLE[n - 1]![0],
  businessNo: numberOf(n),
  unitName: '软件 1 班',
  name: [{ label: '缺勤次数', value: '9' }],
  at: ago(DAY),
  byName: '蔡老师',
  reason: '次数填写有误',
  ...over,
})

/** what a determination is told as in the record of acts */
export const actOf = (n: number, over: Partial<ActRow> = {}): ActRow => ({
  id: actId(n),
  kind: 'recorded',
  at: ago(n * DAY),
  byName: '蔡老师',
  itemId: ABSENCE,
  itemTitle: '早晚自习缺勤',
  many: 3,
  left: 3,
  whole: true,
  name: [{ label: '缺勤次数', value: '5' }],
  reason: '年级考勤通报',
  filename: null,
  entryId: null,
  ...over,
})

export const ACTS: readonly ActRow[] = [
  actOf(1),
  actOf(2, {
    kind: 'imported',
    itemId: AWARD,
    itemTitle: '荣誉称号',
    many: 2,
    left: 1,
    name: [],
    reason: null,
    filename: '荣誉称号（第一批）.xlsx',
  }),
  actOf(3, { kind: 'revoked', many: 1, left: 0, name: [], reason: '次数填写有误' }),
]

export const actDetail = (act: ActRow, over: Partial<ActDto> = {}): ActDto => ({
  ...act,
  fields: act.kind === 'recorded' ? FIELDS[act.itemId]! : [],
  cells: act.kind === 'recorded' ? { 'field:times': '5' } : {},
  people: act.whole
    ? [1, 2, 3].slice(0, act.many).map((n) => ({
        entryId: entryId(n),
        participantId: participantId(n),
        name: PEOPLE[n - 1]![0],
        businessNo: numberOf(n),
        unitName: '软件 1 班',
        gone: act.left < act.many && n === 1,
      }))
    : [],
  reached: act.whole ? act.many : 0,
  revoke: act.kind === 'revoked' || act.left === 0 ? hidden : available,
  ...over,
})

/** a record as it is kept, for its drawer */
export const entryOf = (row: RecordDto, over: Partial<EntryDto> = {}): EntryDto =>
  ({
    id: row.entryId,
    batchId: BATCH_ID,
    itemId: row.itemId,
    participantId: row.participantId,
    status: row.state === 'gone' ? 'voided' : 'approved',
    source: row.act?.by ?? 'record',
    currentRevision: {
      id: 'version-1',
      revisionNo: 1,
      itemRevisionId: row.itemId === ABSENCE ? 'absence-1' : 'award-1',
      payload: row.itemId === ABSENCE ? { times: 5 } : { name: '优秀团员', level: 'provincial' },
      note: row.basis,
      source: row.act?.by ?? 'record',
      actorId: 'staff-1',
      subjectId: 'someone',
      attachments: [],
      createdAt: row.recordedAt,
    },
    currentReviewInstanceId: null,
    createdAt: row.recordedAt,
    reviseBy: null,
    supplement: null,
    refusal: null,
    openRound: row.state === 'review' ? { id: 'round-1', origin: 'appeal' } : null,
    recognition:
      row.state === 'gone'
        ? null
        : {
            id: 'determination-1',
            source: 'record',
            entryRevisionId: 'version-1',
            fields: CONTRACTS[row.itemId]!.fields,
            values: row.itemId === ABSENCE ? { 'rec-times': '5' } : { 'rec-level': 'provincial' },
            createdAt: row.recordedAt,
            actorName: row.recordedBy,
            byPanel: false,
          },
    capabilities: {
      edit: hidden,
      submit: hidden,
      withdraw: hidden,
      appeal: hidden,
      abandon: hidden,
    },
    ...over,
  }) as unknown as EntryDto

/** what became of a record since: contested, taken back, or nothing */
export const historyOf = (row: RecordDto): HistoryDto =>
  ({
    reviewersShown: true,
    recognitions: [
      {
        id: 'determination-1',
        source: 'record',
        entryRevisionId: 'version-1',
        fields: CONTRACTS[row.itemId]!.fields,
        values: row.itemId === ABSENCE ? { 'rec-times': '5' } : { 'rec-level': 'provincial' },
        createdAt: row.recordedAt,
        actorName: row.recordedBy,
        byPanel: false,
        reviewInstanceId: null,
        reviewEventId: null,
      },
    ],
    entry: entryOf(row),
    revisions: [
      {
        ...(entryOf(row) as unknown as { currentRevision: object }).currentRevision,
        formConfig: FORMS[row.itemId]!,
      },
    ],
    events:
      row.state === 'gone'
        ? [
            {
              kind: 'voided-by-staff',
              actorId: 'staff-1',
              actorName: '蔡老师',
              reason: '次数填写有误',
              at: ago(DAY),
            },
          ]
        : [],
    rounds:
      row.state !== 'review'
        ? []
        : [
            {
              id: 'round-1',
              roundNo: 1,
              state: 'active',
              outcome: null,
              revisionId: 'version-1',
              origin: 'appeal',
              supersedesInstanceId: null,
              appealedInstanceId: null,
              appealedRecognitionId: 'determination-1',
              effect: null,
              submittedAt: ago(DAY),
              completedAt: null,
              steps: [
                {
                  label: '年级审核',
                  nodeName: null,
                  roleNames: [],
                  route: 'normal',
                  stageId: 's1',
                  state: 'current',
                  at: null,
                },
              ],
              waitingSince: ago(DAY),
              expectedAt: null,
              events: [
                {
                  id: 'said-1',
                  kind: 'appealed',
                  route: null,
                  stageId: null,
                  actorId: 'someone',
                  actorName: null,
                  byRound: false,
                  reason: '当周已请假',
                  comment: null,
                  suggestedPayload: null,
                  at: ago(DAY),
                },
              ],
              supplements: [],
            },
          ],
  }) as unknown as HistoryDto

export interface OfficeScene {
  readonly batch?: BatchDto
  readonly rows?: readonly RecordDto[]
  readonly open?: readonly UnrecordedRow[]
  readonly revoked?: readonly RevokedRow[]
  readonly acts?: readonly ActRow[]
  readonly people?: readonly TargetPerson[]
  readonly timeline?: { readonly timeline: readonly unknown[] }
  readonly stubs?: Record<string, unknown>
  readonly locale?: 'zh-CN' | 'en-US'
  /** the rest of the address: `?item=…` */
  readonly at?: string
}

const paged = <Row,>(items: readonly Row[]) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 50,
  units: units(items.length),
})

export const openOffice = ({
  batch = batchOf(),
  rows = RECORDS,
  open = [
    unrecordedOf(2),
    unrecordedOf(3),
    unrecordedOf(4, { refused: 'participant-out-of-scope' }),
  ],
  revoked = [revokedOf(1)],
  acts = ACTS,
  people = TARGETS,
  timeline = recordingUntil(),
  stubs = {},
  locale = 'zh-CN',
  at = '',
}: OfficeScene = {}) => {
  const one = (entry: string) =>
    rows.find((row) => row.entryId === entry) ??
    recordOf(1, {
      entryId: entry,
      state: 'gone',
      worth: null,
      revoke: hidden,
      corrections: { returnForRevision: hidden, reopen: hidden, redetermine: hidden },
    })
  return renderScreen({
    locale,
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            viewer: 'authenticated' as const,
            pages: [
              {
                id: 'assessment/batch-record',
                path: '/assessment/batches/:batchId/record',
                layout: 'admin',
              },
            ],
          }),
      },
      assessment: {
        getBatch: () => Effect.succeed({ batch }),
        getTimeline: () => Effect.succeed(timeline),
        listItems: () => Effect.succeed(questionsOf()),
        listScoreGroups: () => Effect.succeed(groupsOf()),
        watchBatch: () => Effect.succeed(Stream.never),
        getOfficeContents: () =>
          Effect.succeed({
            items: [ABSENCE, AWARD].map((itemId) => ({
              itemId,
              recorded: rows.filter((row) => row.itemId === itemId).length,
            })),
            people: 7,
            acts: acts.length,
          }),
        countBesideRecords: ({ query }: { query: Asked }) =>
          Effect.succeed({
            open: query.itemId === undefined ? null : open.length,
            revoked: revoked.length,
          }),
        listOfficeRecords: ({ query }: { query: Asked }) =>
          Effect.succeed(recordsPageOf(rows, query)),
        getOfficeRecord: ({ params }: { params: { entryId: string } }) =>
          Effect.succeed({ record: one(params.entryId) }),
        listUnrecorded: ({ query }: { query: Asked }) =>
          Effect.succeed(paged(open.filter((row) => row.name.includes(query.search ?? '')))),
        listRevokedRecords: () => Effect.succeed(paged(revoked)),
        listOfficeActs: () => Effect.succeed({ items: acts, nextCursor: null }),
        getOfficeAct: ({ params }: { params: { actId: string } }) =>
          Effect.succeed(actDetail(acts.find((act) => act.id === params.actId) ?? acts[0]!)),
        getEntry: ({ params }: { params: { entryId: string } }) =>
          Effect.succeed({ entry: entryOf(one(params.entryId)) }),
        getEntryHistory: ({ params }: { params: { entryId: string } }) =>
          Effect.succeed(historyOf(one(params.entryId))),
        getReviewTracking: () => Effect.succeed({ available: false }),
        getRecognitionContract: ({ params }: { params: { itemId: string } }) =>
          Effect.succeed({ contract: CONTRACTS[params.itemId]! }),
        getRecordTargets: ({ params }: { params: { itemId: string } }) =>
          Effect.succeed(targetsOf(people, params.itemId === ABSENCE ? 1 : 3)),
        findRecordTargets: ({ query }: { query: Asked }) => {
          const found = people.filter(
            (person) =>
              (query.unitId === undefined || person.unitId === query.unitId) &&
              `${person.name} ${person.businessNo ?? ''}`.includes(query.search ?? ''),
          )
          return Effect.succeed({ people: found, many: found.length })
        },
        findRecordTargetsByNumber: ({
          payload: { numbers },
        }: {
          payload: { numbers: readonly string[] }
        }) =>
          Effect.succeed({
            people: people.filter((person) => numbers.includes(person.businessNo!)),
            missing: numbers.filter((number) => people.every((one) => one.businessNo !== number)),
          }),
        describeAdministrativeImportSource: () =>
          Effect.succeed({
            id: 'source-1',
            filename: '荣誉称号（第一批）.xlsx',
            declaredMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            size: '8400',
          }),
        previewRecordDetermination: () =>
          Effect.succeed({ issues: [], amount: '-2.50', refusal: null }),
        describeAdministrativeImportColumns: () =>
          Effect.succeed({
            columns: [
              { kind: 'number', key: '', name: '学工号', must: true, type: null, choices: [] },
              { kind: 'name', key: '', name: '姓名', must: false, type: null, choices: [] },
              {
                kind: 'evidence',
                key: 'times',
                name: '缺勤次数',
                must: true,
                type: 'integer',
                choices: [],
              },
              { kind: 'basis', key: '', name: '认定理由', must: false, type: null, choices: [] },
            ],
            mostRows: 2000,
            refused: null,
          }),
        ...stubs,
      },
    }),
    routes: [
      { path: '/assessment/batches/:batchId/record', element: <Room>{<OfficePage />}</Room> },
    ] as never,
    route: `/assessment/batches/${BATCH_ID}/record${at}`,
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
