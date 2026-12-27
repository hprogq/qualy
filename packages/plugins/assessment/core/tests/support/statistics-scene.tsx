import { Effect } from 'effect'
import type { assessmentApi } from '@qualy/plugin-assessment/client/api'
import type { ApiResult } from '@qualy/web-runtime/api'
import StatisticsPage from '../../src/client/statistics/StatisticsPage.tsx'
import { axisOf, lineOf, placesOf, type Quota } from '../../src/statistics/figures.ts'
import { levelsOf, locatedOf, under, unitsOf, unitStatistics } from '../../src/statistics/places.ts'
import { sheetOf, type SheetFrame } from '../../src/statistics/sheet.ts'
import {
  groupStatistics,
  itemStatistics,
  spreadOfTally,
  tallyOf,
} from '../../src/statistics/tally.ts'
import { ago, BATCH_ID, managedBatch, participantId } from './claims-pages.tsx'
import { type BatchDto, timelineOf } from './bench.tsx'
import { emptyManifest, fakeClient, renderScreen } from './screen.tsx'

// The statistics of a round on stand-ins for the api, worked out from a
// hundred people the way the server works them out: the totals go from 50.00
// to 89.60 in even steps, so that where any line falls can be told by hand.

// what lets others have a turn between two parts of a large round, on the server
globalThis.setImmediate ??= ((run: () => void) => setTimeout(run, 0)) as never

export { BATCH_ID, participantId }
export type FrameDto = ApiResult<typeof assessmentApi, 'assessment', 'getStatistics'>
export type ReviewsDto = ApiResult<typeof assessmentApi, 'assessment', 'getReviewStatistics'>
export type ReviewerDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'getReviewerStatistics'
>['reviewers'][number]

const id = (n: number) => `99999999-9999-4999-8999-${String(n).padStart(12, '0')}`
export const COLLEGE = id(1)
export const SOFTWARE = id(2)
export const NETWORK = id(3)
export const CLASS_1 = id(4)
export const CLASS_2 = id(5)
export const CLASS_3 = id(6)
export const COPY = id(20)
const MAJOR_KIND = id(11)
const CLASS_KIND = id(12)
const TOP_KIND = id(13)
export const MARKS = id(31)
export const AWARDS = id(32)
export const RESEARCH = id(33)

const unit = (unitId: string, typeId: string) => ({ id: unitId, typeId })
const PEOPLE = Array.from({ length: 100 }, (_, n) => n)
const placed = locatedOf(
  [
    [CLASS_1, SOFTWARE, (n: number) => n < 20],
    [CLASS_2, SOFTWARE, (n: number) => n >= 20 && n < 60],
    [CLASS_3, NETWORK, (n: number) => n >= 60],
  ].map(([own, major, holds]) => ({
    units: [
      unit(own as string, CLASS_KIND),
      unit(major as string, MAJOR_KIND),
      unit(COLLEGE, TOP_KIND),
    ],
    people: PEOPLE.filter(holds as (n: number) => boolean).map(participantId),
  })),
  {
    named: [
      [COLLEGE, '信息学院'],
      [SOFTWARE, '软件工程'],
      [NETWORK, '网络工程'],
      [CLASS_1, '软件 1 班'],
      [CLASS_2, '软件 2 班'],
      [CLASS_3, '网工 3 班'],
    ].map(([unitId, name], sortOrder) => ({ id: unitId!, name: name!, sortOrder })),
    types: [
      { id: MAJOR_KIND, name: '专业' },
      { id: CLASS_KIND, name: '班级' },
      { id: TOP_KIND, name: '学院' },
    ],
  },
)

const FRAME: SheetFrame = {
  groups: [
    { id: 'all', parentId: null, name: '总分', cap: null, floor: null, order: 0 },
    { id: 'study', parentId: 'all', name: '学业表现', cap: '90', floor: null, order: 0 },
    { id: 'life', parentId: 'all', name: '文体表现', cap: '10', floor: null, order: 1 },
    { id: 'contest', parentId: 'life', name: '竞赛与科研', cap: '10', floor: null, order: 0 },
  ],
  items: [
    { id: MARKS, title: '学业成绩', groupId: 'study', order: 0, by: 'office' },
    { id: AWARDS, title: '学科竞赛', groupId: 'contest', order: 0, by: 'participant' },
    { id: RESEARCH, title: '科研成果', groupId: 'contest', order: 1, by: 'participant' },
  ],
}
/** `shift` is what everybody had more or less when a copy was taken */
const sheetAt = (shift: number) =>
  sheetOf(
    FRAME,
    PEOPLE.map((n) => ({
      id: participantId(n),
      items: Object.entries({
        [MARKS]: (50 + n * 0.32 + shift).toFixed(2),
        [AWARDS]: (n * 0.08).toFixed(2),
      }),
    })),
  )
const NOW = sheetAt(0)
const THEN = sheetAt(-1)

export interface Asked {
  readonly source?: string
  readonly unitIds?: string | readonly string[]
  readonly share?: string
  readonly places?: string
  readonly within?: string
  readonly level?: string
  readonly order?: string
  readonly page?: string
  readonly limit?: string
  readonly step?: string
}

const unitIdsOf = ({ unitIds }: Asked): readonly string[] =>
  unitIds === undefined ? [] : typeof unitIds === 'string' ? [unitIds] : unitIds
const quotaOf = ({ share, places }: Asked): Quota =>
  places === undefined
    ? { by: 'share', share: Number(share ?? 20) }
    : { by: 'places', places: Number(places) }
const tallied = (asked: Asked) =>
  tallyOf(asked.source === undefined ? NOW : THEN, under(placed, unitIdsOf(asked)))
const pagedBy = <Row,>(rows: readonly Row[], { page = '1', limit }: Asked, size: number) => {
  const pageSize = Number(limit ?? size)
  return {
    items: rows.slice((Number(page) - 1) * pageSize, Number(page) * pageSize),
    total: rows.length,
    page: Number(page),
    pageSize,
  }
}

export const frameOf = (over: Partial<FrameDto> = {}): FrameDto => ({
  copies: [{ id: COPY, name: '第一次公示', asOf: ago(86_400_000) }],
  whole: true,
  people: 100,
  units: [...unitsOf(placed)],
  types: [...placed.types],
  ...over,
})

const HOUR = 3_600_000
const DAY = 24 * HOUR
const today = Math.floor(Date.now() / DAY) * DAY

const column = (
  at: number,
  passed: number,
  refused: number,
  reviewing: number,
  waiting: number,
) => ({
  at,
  passed,
  refused,
  reviewing,
  waiting,
})

/** a round whose reviews are under way: 40 a day are concluded, and 90 are left */
export const reviewsOf = (over: Partial<ReviewsDto> = {}): ReviewsDto => {
  const from = today - 6 * DAY
  const columns = Array.from({ length: 6 }, (_, k) =>
    column(from + (k + 1) * DAY, k * 36, k * 4, 90, k === 5 ? 6 : 0),
  )
  return {
    asOf: new Date(today).toISOString(),
    flow: {
      from,
      width: DAY,
      columns,
      ahead: [column(today + DAY, 216, 24, 56, 0), column(today + 2 * DAY, 252, 28, 16, 0)],
      now: { passed: 180, refused: 20, reviewing: 90, waiting: 6 },
      pace: 40,
      clearedAt: today + 2.4 * DAY,
      concludedAt: null,
    },
    stages: [
      { name: '材料填报', at: from, here: false },
      { name: '材料审核', at: from + 3 * DAY, here: true },
    ],
    reviewEndsAt: today + 2 * DAY,
    middle: 39 * 3600,
    ninetieth: 66 * 3600,
    reach: 96 * 3600,
    steps: [
      {
        key: 'normal:班级审核',
        route: 'normal',
        label: '班级审核',
        roleNames: [],
        pending: 88,
        since: today - 5 * DAY,
        done: 180,
        passed: 162,
        refused: 18,
        times: {
          cells: Array.from({ length: 48 }, (_, k) => (k > 8 && k < 30 ? 9 : 0)),
          middle: 39 * 3600,
          ninetieth: 66 * 3600,
        },
      },
      {
        key: 'escalation:',
        route: 'escalation',
        label: null,
        roleNames: ['辅导员', '学工办'],
        pending: 2,
        since: today - DAY,
        done: 20,
        passed: 18,
        refused: 2,
        times: {
          cells: Array.from({ length: 48 }, (_, k) => (k < 4 ? 5 : 0)),
          middle: 5 * 3600,
          ninetieth: 7 * 3600,
        },
      },
    ],
    again: [
      { by: 'later', many: 40, other: 2 },
      { by: 'appeal', many: 5, other: 3 },
      { by: 'reopen', many: 0, other: 0 },
      { by: 'anew', many: 1, other: 1 },
    ],
    reasons: [
      { reasonId: 'incomplete', words: '申报信息不完整', many: 15 },
      { reasonId: 'overdue', words: '逾期未处理', many: 5 },
    ],
    ...over,
  }
}

export const reviewerOf = (n: number, over: Partial<ReviewerDto> = {}): ReviewerDto => ({
  userId: id(100 + n),
  name: `审核人${String(n)}`,
  unitName: '软件 1 班',
  judged: 40 + n,
  passed: 36 + n,
  expected: (40 + n) * 0.9,
  variance: (40 + n) * 0.09,
  middle: 30 * 3600,
  ...over,
})
/** three as anybody would expect, one who passes far fewer, and one of too few claims to say */
export const REVIEWERS: readonly ReviewerDto[] = [
  reviewerOf(1),
  reviewerOf(2),
  reviewerOf(3),
  reviewerOf(4, {
    name: '严格',
    unitName: '网工 3 班',
    judged: 60,
    passed: 30,
    expected: 54,
    variance: 5.4,
  }),
  reviewerOf(5, { judged: 6, passed: 1, expected: 5.4, variance: 0.54 }),
]

export interface StatisticsScene {
  readonly batch?: BatchDto
  readonly frame?: Partial<FrameDto>
  readonly reviews?: Partial<ReviewsDto>
  readonly reviewers?: readonly ReviewerDto[]
  /** what is refused instead of being answered, by what was asked */
  readonly refused?: (query: Asked) => Effect.Effect<never, unknown> | null
  readonly stubs?: Record<string, unknown>
  readonly locale?: 'zh-CN' | 'en-US'
  readonly at?: string
}

export const statisticsBatch = (over: Partial<BatchDto> = {}): BatchDto =>
  managedBatch({ name: '2023 级综合素质测评', ...over })

/** what each read was asked with, one after another */
export const openStatistics = async ({
  batch = statisticsBatch(),
  frame = {},
  reviews = {},
  reviewers = REVIEWERS,
  refused = () => null,
  stubs = {},
  locale = 'zh-CN',
  at = '',
}: StatisticsScene = {}) => {
  const asked: { readonly read: string; readonly query: Asked }[] = []
  const told =
    <Answer,>(read: string, answer: (query: Asked) => Effect.Effect<Answer>) =>
    ({ query }: { query: Asked }) => {
      asked.push({ read, query })
      return refused(query) ?? answer(query)
    }
  const rendered = await renderScreen({
    locale,
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            viewer: 'authenticated' as const,
            pages: [
              {
                id: 'assessment/batch-statistics',
                path: '/assessment/batches/:batchId/statistics',
              },
              { id: 'assessment/batch-results', path: '/assessment/batches/:batchId/results' },
              { id: 'assessment/batch-claims', path: '/assessment/batches/:batchId/claims' },
            ].map((entry) => ({ ...entry, layout: 'admin' })),
          }),
      },
      assessment: {
        getBatch: () => Effect.succeed({ batch }),
        getTimeline: () => Effect.succeed(timelineOf()),
        getStatistics: told('frame', () => Effect.succeed(frameOf(frame))),
        getScoreSpread: told('spread', (query) =>
          Effect.succeed({
            asOf: ago(query.source === undefined ? 0 : 86_400_000),
            ready: true,
            missing: 0,
            ...spreadOfTally(tallied(query)),
          }),
        ),
        getGroupStatistics: told('groups', (query) => {
          const tally = tallied(query)
          const { groups } = tally.sheet
          return Effect.map(groupStatistics(tally, quotaOf(query)), ({ places, groups: rows }) => ({
            places,
            groups: rows.map((row) => {
              const { id: groupId, name, cap, depth, within } = groups[row.group]!
              const above = within === null ? undefined : groups[within]
              return {
                ...row,
                id: groupId,
                name,
                cap,
                depth: depth!,
                parentId: above === undefined || above.depth === null ? null : above.id,
              }
            }),
          }))
        }),
        listUnitStatistics: told('units', (query) => {
          const tally = tallied(query)
          const spread = spreadOfTally(tally)
          const axis = axisOf(spread, 84)
          const places = placesOf(quotaOf(query), tally.who.length)
          const levels = levelsOf(placed, tally)
          const level = levels.find(({ typeId }) => typeId === query.level) ?? levels[0]
          const told_ =
            level === undefined
              ? { rows: [], between: null, expected: null }
              : unitStatistics(
                  placed,
                  tally,
                  level.typeId,
                  axis,
                  lineOf(spread, places)?.cut ?? null,
                )
          return Effect.succeed({
            ...pagedBy(
              told_.rows.toSorted((a, b) => b.median - a.median),
              query,
              40,
            ),
            places,
            levels,
            level: level?.typeId ?? null,
            from: axis.from,
            to: axis.to,
            between: told_.between,
            expected: told_.expected,
          })
        }),
        listPeopleNearLine: told('near', (query) => {
          const tally = tallied(query)
          const cut =
            lineOf(spreadOfTally(tally), placesOf(quotaOf(query), tally.who.length))?.cut ?? null
          const near = [...tally.totals]
            .map((total, index) => ({ total, id: tally.sheet.people[tally.who[index]!]! }))
            .filter(({ total }) => Math.abs(total - (cut ?? 0)) <= Number(query.within) * 100)
            .toSorted((a, b) => b.total - a.total)
          return Effect.succeed({
            ...pagedBy(
              near.map(({ total, id: person }) => ({
                participantId: person,
                name: `参评人${String(Number(person.slice(-12)))}`,
                businessNo: null,
                unitName: '网工 3 班',
                total,
              })),
              query,
              50,
            ),
            cut,
          })
        }),
        getItemStatistics: told('items', (query) => {
          const tally = tallied(query)
          return Effect.map(itemStatistics(tally, quotaOf(query)), ({ places, items }) => ({
            asOf: ago(0),
            ready: true,
            people: tally.who.length,
            places,
            items: items.map((row) => {
              const { id: itemId, title, by } = tally.sheet.items[row.item]!
              return {
                ...row,
                id: itemId,
                title,
                by,
                groupId: itemId === MARKS ? 'study' : 'life',
                claims:
                  itemId === RESEARCH
                    ? { filed: 0, passed: 0, refused: 0, middle: null }
                    : itemId === MARKS
                      ? { filed: 100, passed: 100, refused: 0, middle: null }
                      : { filed: 240, passed: 190, refused: 10, middle: 40 * 3600 },
              }
            }),
            groups: [
              { id: 'study', name: '学业表现' },
              { id: 'life', name: '文体表现' },
            ],
          }))
        }),
        getReviewStatistics: told('reviews', () => Effect.succeed(reviewsOf(reviews))),
        getReviewerStatistics: told('reviewers', ({ step }) =>
          Effect.succeed({ step: step ?? 'normal:班级审核', reviewers: [...reviewers] }),
        ),
        ...stubs,
      },
    }),
    routes: [
      {
        path: '/assessment/batches/:batchId/statistics',
        // the room the shell gives a page, which scrolls within it at a desk
        // and with it in the hand
        element: (
          <div
            data-testid="page-scroller"
            style={{
              display: 'flex',
              height: '100dvh',
              boxSizing: 'border-box',
              flexDirection: 'column',
              overflowX: 'hidden',
              overflowY: 'auto',
            }}
          >
            <StatisticsPage />
          </div>
        ),
      },
      { path: '/assessment/batches/:batchId/results', element: <h1>参评名单</h1> },
      { path: '/assessment/batches/:batchId/claims', element: <h1>申报记录</h1> },
    ] as never,
    route: `/assessment/batches/${BATCH_ID}/statistics${at}`,
  })
  return {
    ...rendered,
    asked,
    /** the last of what one read was asked with */
    last: (read: string) => asked.findLast((one) => one.read === read)?.query,
  }
}
