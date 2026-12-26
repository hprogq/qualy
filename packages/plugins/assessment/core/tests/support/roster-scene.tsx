import { Effect, Stream } from 'effect'
import { useNavigate } from 'react-router'
import type { assessmentApi } from '@qualy/plugin-assessment/client/api'
import type { ApiResult } from '@qualy/web-runtime/api'
import RosterPage from '../../src/client/roster/RosterPage.tsx'
import {
  ago,
  BATCH_ID,
  type ClaimDto,
  claimOf,
  claimsPageOf,
  CONTRACT,
  DAY,
  entryDto,
  historyFor,
  managedBatch,
  participantId,
  questionsOf,
} from './claims-pages.tsx'
import { type BatchDto, GROUP_ID, groupsOf, INNER_GROUP_ID, ITEM_ID, timelineOf } from './bench.tsx'
import { emptyManifest, fakeClient, renderScreen } from './screen.tsx'

// The people of a round on stand-ins for the api, answered the way the server
// answers: narrowed to a unit, to words, to numbers and to how they have got
// on, a page at a time, in the order they are asked for.

export { ago, BATCH_ID, claimOf, DAY, managedBatch, participantId }

export type RosterDto = ApiResult<typeof assessmentApi, 'assessment', 'getRoster'>
export type PeopleDto = ApiResult<typeof assessmentApi, 'assessment', 'listRoster'>
export type PersonDto = PeopleDto['items'][number]
export type MovedDto = ApiResult<typeof assessmentApi, 'assessment', 'listParticipantPlacements'>
export type MovedRow = MovedDto['items'][number]
export type RemovedRow = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listRemovedParticipants'
>['items'][number]
export type ChangeRow = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listRosterChanges'
>['items'][number]
export type MemberDto = ApiResult<typeof assessmentApi, 'assessment', 'getParticipant'>
export type SourcesDto = ApiResult<typeof assessmentApi, 'assessment', 'getRosterSources'>
export type Candidate = ApiResult<
  typeof assessmentApi,
  'assessment',
  'findCandidates'
>['free']['people'][number]

const unitId = (n: number) => `88888888-8888-4888-8888-${String(n).padStart(12, '0')}`
export const COLLEGE = unitId(1)
export const SOFTWARE = unitId(2)
export const CLASS_1 = unitId(3)
export const CLASS_2 = unitId(4)
export const NETWORK = unitId(5)
export const CLASS_3 = unitId(6)
export const STUDENT = unitId(90)
export const STAFF = unitId(91)

const UNITS = [
  { id: COLLEGE, name: '信息学院', parentId: null },
  { id: SOFTWARE, name: '软件工程', parentId: COLLEGE },
  { id: CLASS_1, name: '软件 1 班', parentId: SOFTWARE },
  { id: CLASS_2, name: '软件 2 班', parentId: SOFTWARE },
  { id: NETWORK, name: '网络工程', parentId: COLLEGE },
  { id: CLASS_3, name: '网工 3 班', parentId: NETWORK },
] as const

const NAMES = ['孙成', '李心靖', '王航', '黄安鑫', '王诗昊', '胡靖浩', '张鑫诗', '李豪思']
const CLASSES = [CLASS_1, CLASS_2, CLASS_3]
export const numberOf = (n: number) => String(2023140100 + n)

const NOTHING: PersonDto['claims'] = {
  all: 0,
  stuck: 0,
  owner: 0,
  review: 0,
  refused: 0,
  settled: 0,
}
export const filed = (over: Partial<PersonDto['claims']>): PersonDto['claims'] => {
  const claims = { ...NOTHING, ...over }
  const { stuck, owner, review, refused, settled } = claims
  return { ...claims, all: stuck + owner + review + refused + settled }
}

/** the ways somebody can stand, one after another down the list */
const STANDS: readonly Partial<PersonDto>[] = [
  { claims: NOTHING, lastAt: null },
  { claims: filed({ review: 2, settled: 1 }), waitingSince: ago(4 * DAY) },
  { claims: filed({ settled: 2 }) },
  {
    claims: filed({ owner: 1, settled: 1 }),
    dueAt: new Date(Date.now() + 2 * DAY + 3_600_000).toISOString(),
  },
  { claims: filed({ stuck: 2, review: 1 }), waitingSince: ago(DAY) },
]

export const personOf = (n: number, over: Partial<PersonDto> = {}): PersonDto => {
  const at = CLASSES[(n - 1) % CLASSES.length]!
  return {
    participantId: participantId(n),
    userId: `user-${String(n)}`,
    name: NAMES[n - 1] ?? `参评人${String(n)}`,
    businessNo: numberOf(n),
    unitId: at,
    unitName: UNITS.find(({ id }) => id === at)!.name,
    userTypeId: STUDENT,
    moved: false,
    joinedAt: ago(20 * DAY),
    lastAt: ago(DAY),
    dueAt: null,
    waitingSince: null,
    total: (60 + n / 4).toFixed(2),
    points: [(50 + n / 8).toFixed(2), (10 + n / 8).toFixed(2)],
    claims: NOTHING,
    ...STANDS[(n - 1) % STANDS.length],
    ...over,
  }
}

/** as many people, class after class */
export const peopleOf = (many: number): readonly PersonDto[] =>
  Array.from({ length: many }, (_, at) => personOf(at + 1))

export type Asked = {
  readonly page?: string
  readonly limit?: string
  readonly search?: string
  readonly unitId?: string
  readonly numbers?: string
  readonly filter?: string
  readonly sort?: string
  readonly focus?: string
  readonly kind?: string
}

const progressOf = ({ claims }: PersonDto) =>
  claims.stuck > 0
    ? 'stuck'
    : claims.owner > 0
      ? 'owner'
      : claims.review > 0
        ? 'review'
        : claims.all > 0
          ? 'done'
          : 'none'

/** a unit and everything below it */
const under = (id: string): readonly string[] => [
  id,
  ...UNITS.filter(({ parentId }) => parentId === id).flatMap((unit) => under(unit.id)),
]

const heldBy = (people: readonly PersonDto[], query: Asked): readonly PersonDto[] => {
  const words = query.search?.toLowerCase() ?? ''
  const numbers = query.numbers?.split(',')
  const filter = (query.filter === undefined ? {} : JSON.parse(query.filter)) as Record<
    string,
    readonly string[] | { from: number | null; to: number | null }
  >
  const at = query.unitId === undefined ? null : new Set(under(query.unitId))
  return people.filter(
    (one) =>
      (at === null || at.has(one.unitId)) &&
      (numbers === undefined || numbers.includes(one.businessNo ?? '')) &&
      [one.name, one.businessNo, one.unitName].join(' ').toLowerCase().includes(words) &&
      Object.entries(filter).every(([column, how]) =>
        column === 'state'
          ? (how as readonly string[]).includes(progressOf(one))
          : column === 'total'
            ? Number(one.total) >= ((how as { from: number | null }).from ?? -Infinity) &&
              Number(one.total) <= ((how as { to: number | null }).to ?? Infinity)
            : true,
      ),
  )
}

const stoodIn = (people: readonly PersonDto[]): RosterDto['units'] =>
  UNITS.map((unit) => ({
    ...unit,
    many: people.filter((one) => one.unitId === unit.id).length,
    within: people.filter((one) => under(unit.id).includes(one.unitId)).length,
  })).filter(({ within }) => within > 0)

export const rosterOf = (
  people: readonly PersonDto[],
  over: Partial<RosterDto> = {},
): RosterDto => ({
  begun: true,
  people: people.length,
  units: stoodIn(people),
  types: [{ id: STUDENT, name: '学生', many: people.length }],
  ...over,
})

const scaleOf = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (share: number) => sorted[Math.floor(share * (sorted.length - 1))]!
  const [least, most] = [at(0), at(1)]
  const bins = Array.from({ length: 48 }, () => 0)
  for (const value of values)
    bins[most === least ? 0 : Math.min(47, Math.floor(((value - least) / (most - least)) * 48))]! +=
      1
  return {
    least,
    quarter: at(0.25),
    middle: at(0.5),
    threeQuarters: at(0.75),
    most,
    mean: values.reduce((sum, one) => sum + one, 0) / values.length,
    deviation: values.length > 1 ? 2.5 : null,
    bins,
    few: null,
  }
}

export const peoplePageOf = (
  people: readonly PersonDto[],
  query: Asked = {},
  over: Partial<PeopleDto> = {},
): PeopleDto => {
  const held = [...heldBy(people, query)]
  const down = query.sort?.startsWith('-') === true
  if (query.sort?.replace('-', '') === 'total')
    held.sort((a, b) => (Number(a.total) - Number(b.total)) * (down ? -1 : 1))
  const pageSize = Number(query.limit ?? 50)
  const focused = held.findIndex((one) => one.participantId === query.focus)
  const last = Math.max(1, Math.ceil(held.length / pageSize))
  const page =
    focused !== -1
      ? Math.floor(focused / pageSize) + 1
      : Math.max(1, Math.min(Number(query.page ?? 1), last))
  const { state: _, ...rest } = (
    query.filter === undefined ? {} : JSON.parse(query.filter)
  ) as Record<string, unknown>
  const everyState = heldBy(people, { ...query, filter: JSON.stringify(rest) })
  const counted = (values: readonly string[]) =>
    [...new Set(values)]
      .map((key) => ({ key, many: values.filter((one) => one === key).length }))
      .sort((a, b) => b.many - a.many)
  const words = (column: string, values: readonly string[]): PeopleDto['facts'][number] => ({
    column,
    filled: values.length,
    blank: 0,
    kinds: new Set(values).size,
    values: counted(values),
    repeated: 0,
    lengths: null,
    scale: null,
  })
  const amounts = (column: string, values: readonly number[]): PeopleDto['facts'][number] => ({
    column,
    filled: values.length,
    blank: held.length - values.length,
    kinds: 0,
    values: [],
    repeated: 0,
    lengths: null,
    scale: values.length === 0 ? null : scaleOf(values),
  })
  return {
    items: held.slice((page - 1) * pageSize, page * pageSize),
    total: held.length,
    page,
    pageSize,
    facts: [
      words(
        'unit',
        held.map((one) => one.unitId),
      ),
      words('state', everyState.map(progressOf)),
      amounts(
        'filed',
        held.map((one) => one.claims.all),
      ),
      amounts(
        'total',
        held.map((one) => Number(one.total)),
      ),
    ],
    units: stoodIn(heldBy(people, { ...query, unitId: undefined })),
    firstId: held[0]?.participantId ?? null,
    at:
      focused === -1
        ? null
        : {
            place: focused + 1,
            previousId: held[focused - 1]?.participantId ?? null,
            nextId: held[focused + 1]?.participantId ?? null,
          },
    groups: [
      { id: GROUP_ID, name: '学业表现', cap: '75.00' },
      { id: INNER_GROUP_ID, name: '品德行为', cap: '15.00' },
    ],
    scoredAt: ago(60_000),
    scoring: false,
    missing: (query.numbers?.split(',') ?? [])
      .filter((number) => !people.some((one) => one.businessNo === number))
      .map((number) => ({ number, name: null, removedAt: null, unitName: null })),
    ...over,
  }
}

const placed = (...units: readonly (readonly [string, string | null])[]) => ({
  units: units.map(([id, name]) => ({ id, name })),
  userType: { id: STUDENT, name: '学生' },
})
const AT_1 = placed([COLLEGE, '信息学院'], [SOFTWARE, '软件工程'], [CLASS_1, '软件 1 班'])
const AT_2 = placed([COLLEGE, '信息学院'], [SOFTWARE, '软件工程'], [CLASS_2, '软件 2 班'])

export const movedOf = (n: number, over: Partial<MovedRow> = {}): MovedRow => ({
  participantId: participantId(n),
  displayName: NAMES[n - 1] ?? `参评人${String(n)}`,
  businessNo: numberOf(n),
  kind: 'unit',
  unavailable: null,
  changes: ['placement'],
  frozen: AT_1,
  current: AT_2,
  canSync: true,
  closedBySync: 0,
  observedFingerprint: `seen-${String(n)}`,
  ...over,
})

export const removedOf = (n: number, over: Partial<RemovedRow> = {}): RemovedRow => ({
  participantId: participantId(n),
  name: NAMES[n - 1] ?? `参评人${String(n)}`,
  businessNo: numberOf(n),
  unitName: '软件 1 班',
  removedAt: ago(2 * DAY),
  byName: '蔡昕',
  reason: '本次不参评',
  claims: 3,
  ...over,
})

export const changeOf = (n: number, over: Partial<ChangeRow> = {}): ChangeRow => ({
  id: `99999999-9999-4999-8999-${String(n).padStart(12, '0')}`,
  kind: 'included',
  at: ago(n * DAY),
  byName: '蔡昕',
  reason: null,
  many: 1,
  units: null,
  move: null,
  people: [
    {
      participantId: participantId(n),
      name: NAMES[n - 1]!,
      businessNo: numberOf(n),
      unitName: '软件 1 班',
      onRoster: true,
    },
  ],
  ...over,
})

export const memberOf = (person: PersonDto, over: Partial<MemberDto> = {}): MemberDto => {
  const {
    unitId: at,
    unitName: _,
    userTypeId,
    moved: __,
    total: ___,
    points: ____,
    ...said
  } = person
  const line: { id: string; name: string }[] = []
  for (
    let unit = UNITS.find(({ id }) => id === at);
    unit !== undefined;
    unit = UNITS.find(({ id }) => id === unit.parentId)
  )
    line.unshift({ id: unit.id, name: unit.name })
  return {
    ...said,
    units: line,
    userType: { id: userTypeId, name: '学生' },
    removed: null,
    opensClaims: true,
    moved: null,
    reviewers: [],
    record: [
      {
        id: `added-${person.participantId}`,
        kind: 'included',
        at: person.joinedAt,
        byId: null,
        byName: '蔡昕',
        reason: null,
        byUnit: true,
        move: null,
      },
    ],
    ...over,
  }
}

/** an account of one group with one question, which one claim counts on */
export const accountOf = (
  total: string,
  entryId: string = claimOf(1).entryId,
): ApiResult<typeof assessmentApi, 'assessment', 'getParticipantResult'> => ({
  mode: 'provisional',
  total,
  groups: [
    {
      groupId: GROUP_ID,
      parentGroupId: null,
      depth: 0,
      name: '能力拓展',
      itemsTotal: '0.00',
      childrenTotal: total,
      raw: total,
      final: total,
      cap: '75.00',
      floor: null,
    },
    {
      groupId: INNER_GROUP_ID,
      parentGroupId: GROUP_ID,
      depth: 1,
      name: '竞赛与科研',
      itemsTotal: total,
      childrenTotal: '0.00',
      raw: total,
      final: total,
      cap: '75.00',
      floor: null,
    },
  ],
  lines: [
    {
      lineId: `entry:${entryId}`,
      kind: 'entry',
      label: '学科竞赛',
      value: total,
      itemId: ITEM_ID,
      provenance: { entryId },
    },
  ],
})

const NOBODY = { people: [], many: 0 }

export interface RosterScene {
  readonly batch?: BatchDto
  readonly people?: readonly PersonDto[]
  readonly roster?: Partial<RosterDto>
  readonly moved?: readonly MovedRow[]
  readonly removed?: readonly RemovedRow[]
  readonly changes?: readonly ChangeRow[]
  /** the claims of whoever is opened */
  readonly claims?: readonly ClaimDto[]
  readonly stubs?: Record<string, unknown>
  readonly locale?: 'zh-CN' | 'en-US'
  readonly at?: string
}

export const openRoster = ({
  batch = managedBatch(),
  people = peopleOf(8),
  roster = {},
  moved = [],
  removed = [],
  changes = [],
  claims = [],
  stubs = {},
  locale = 'zh-CN',
  at = '',
}: RosterScene = {}) => {
  const paged = <Row,>(rows: readonly Row[], query: Asked) => {
    const pageSize = Number(query.limit ?? 50)
    const page = Number(query.page ?? 1)
    return {
      items: rows.slice((page - 1) * pageSize, page * pageSize),
      total: rows.length,
      page,
      pageSize,
    }
  }
  const one = (id: string) => people.find(({ participantId: own }) => own === id) ?? people[0]!
  const claimBy = (id: string) => claims.find(({ entryId }) => entryId === id) ?? claims[0]!
  return renderScreen({
    locale,
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            viewer: 'authenticated' as const,
            pages: [
              { id: 'assessment/batch-results', path: '/assessment/batches/:batchId/results' },
              { id: 'assessment/batch-claims', path: '/assessment/batches/:batchId/claims' },
            ].map((entry) => ({ ...entry, layout: 'admin' })),
          }),
      },
      assessment: {
        getBatch: () => Effect.succeed({ batch }),
        getTimeline: () => Effect.succeed(timelineOf()),
        watchBatch: () => Effect.succeed(Stream.never),
        listItems: () => Effect.succeed(questionsOf()),
        listScoreGroups: () => Effect.succeed(groupsOf()),
        getRoster: () => Effect.succeed(rosterOf(people, roster)),
        listRoster: ({ query }: { query: Asked }) => Effect.succeed(peoplePageOf(people, query)),
        countBesideRoster: () =>
          Effect.succeed({
            moved: batch.capabilities.manage ? moved.length : null,
            removed: removed.length,
          }),
        listParticipantPlacements: ({ query }: { query: Asked }) =>
          Effect.succeed({
            ...paged(
              moved.filter((row) => query.kind === undefined || row.kind === query.kind),
              query,
            ),
            kinds: [...new Set(moved.map(({ kind }) => kind))].map((kind) => ({
              kind,
              many: moved.filter((row) => row.kind === kind).length,
            })),
          }),
        listRemovedParticipants: ({ query }: { query: Asked }) =>
          Effect.succeed(paged(removed, query)),
        listRosterChanges: () => Effect.succeed({ items: changes, nextCursor: null }),
        getRosterChange: ({ params }: { params: { changeId: string } }) => {
          const change = changes.find(({ id }) => id === params.changeId)!
          return Effect.succeed({ many: change.many, people: change.people })
        },
        getParticipant: ({ params }: { params: { participantId: string } }) =>
          Effect.succeed(memberOf(one(params.participantId))),
        getParticipantResult: ({ params }: { params: { participantId: string } }) =>
          Effect.succeed(accountOf(one(params.participantId).total ?? '0.00')),
        listClaims: ({
          query,
        }: {
          query: { people?: string | readonly string[]; page?: string }
        }) => {
          const [whose] = [query.people ?? []].flat()
          return Effect.succeed(
            claimsPageOf(
              claims.map((claim) => ({ ...claim, participantId: whose ?? claim.participantId })),
              { limit: '200', page: query.page ?? '1' },
            ),
          )
        },
        getRecognitionContract: () => Effect.succeed({ contract: CONTRACT }),
        getClaim: ({ params }: { params: { entryId: string } }) =>
          Effect.succeed({ claim: claimBy(params.entryId) }),
        getEntry: ({ params }: { params: { entryId: string } }) =>
          Effect.succeed({ entry: entryDto(claimBy(params.entryId)) }),
        getEntryHistory: ({ params }: { params: { entryId: string } }) =>
          Effect.succeed(historyFor(claimBy(params.entryId))),
        getReviewTracking: () => Effect.succeed({ available: false }),
        getRosterSources: () => Effect.succeed({ units: [], types: [] }),
        findCandidates: () => Effect.succeed({ free: NOBODY, gone: NOBODY, inside: NOBODY }),
        findCandidatesByNumber: () => Effect.succeed({ people: [], missing: [] }),
        previewRemoval: () =>
          Effect.succeed({ people: 1, stamp: 'as-seen', drafts: 0, held: 0, decided: 0 }),
        ...stubs,
      },
    }),
    routes: [
      { path: '/assessment/batches/:batchId/results', element: <Room>{<RosterPage />}</Room> },
      { path: '/assessment/batches/:batchId/claims', element: <h1>申报记录</h1> },
    ] as never,
    route: `/assessment/batches/${BATCH_ID}/results${at}`,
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
