import { Effect, Stream } from 'effect'
import { Link } from 'react-router'
import type { assessmentApi } from '@qualy/plugin-assessment/client/api'
import type { ApiResult } from '@qualy/web-runtime/api'
import StagesPage from '../../src/client/stages/StagesPage.tsx'
import {
  batchOf,
  BATCH_ID,
  type BatchDto,
  GROUP_ID,
  groupsOf,
  INNER_GROUP_ID,
  ITEM_ID,
  itemsOf,
  OTHER_ITEM_ID,
} from './bench.tsx'
import { addressNow, emptyManifest, fakeClient, renderScreen } from './screen.tsx'

// The stages of a round on a stand-in that keeps them the way the server
// does: what has not begun is arranged as a whole, against the plan it was
// looked at in, and what a stage opens is written beside that.
//
// It is just before 15:40 on 5 March 2024 in Shanghai: the first stage of five
// is in force and ends that night.

export { BATCH_ID, GROUP_ID, INNER_GROUP_ID, ITEM_ID, OTHER_ITEM_ID }

export type PhaseDto = ApiResult<typeof assessmentApi, 'assessment', 'getPhases'>['phases'][number]
export type ChangeDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listPhaseChanges'
>['items'][number]
type PeopleDto = ApiResult<typeof assessmentApi, 'assessment', 'getPhasePeople'>
type Person = PeopleDto['people'][number]

/** a moment said on the clock of the round's place, which is eight hours ahead */
export const on = (said: string, ahead = '+08:00') =>
  new Date(`${said.replace(' ', 'T')}:00.000${ahead}`).toISOString()
export const NOW = Date.parse(on('2024-03-05 15:39')) + 30_000

const id = (kind: string, n: number) =>
  `${kind.repeat(8)}-${kind.repeat(4)}-4${kind.repeat(3)}-8${kind.repeat(3)}-${String(n).padStart(12, '0')}`
export const stageId = (n: number) => id('3', n)
export const unitId = (n: number) => id('5', n)
export const personId = (n: number) => id('4', n)

export const FILE = ['create', 'edit', 'submit', 'withdraw', 'abandon'].map(
  (act) => `assessment.entry.${act}`,
)
export const JUDGE = ['assessment.review.process', 'assessment.review.escalate']
export const APPEAL = 'assessment.entry.appeal'

/** a stage as the server keeps it; one that is said to have begun did so at its time */
export const phaseOf = (
  n: number,
  name: string,
  at: string | null,
  over: Partial<PhaseDto> & { begun?: boolean } = {},
): PhaseDto => {
  const { begun = false, ...rest } = over
  return {
    id: stageId(n),
    ordinal: n - 1,
    phaseKey: `stage-${String(n)}`,
    displayName: name,
    description: '',
    entryNote: '',
    plannedEntryAt: at,
    actualEntryAt: begun ? at : null,
    permissionProfile: [],
    itemScope: [],
    admits: null,
    sourceTemplateId: null,
    sourceTemplateVersion: null,
    ...rest,
  }
}

/** filing runs, and four more are to come */
export const TERM: readonly PhaseDto[] = [
  phaseOf(1, '材料填报', on('2024-03-01 08:00'), {
    begun: true,
    permissionProfile: FILE,
    description: '提交本学期的加分材料，每项附证明。',
  }),
  phaseOf(2, '审核整理', on('2024-03-06 00:00'), { permissionProfile: JUDGE }),
  phaseOf(3, '结果申诉', on('2024-03-10 09:00'), { permissionProfile: [APPEAL, ...JUDGE] }),
  phaseOf(4, '申诉处理', on('2024-03-12 17:00'), { permissionProfile: JUDGE }),
  phaseOf(5, '结果公示', on('2024-03-14 09:30')),
]

export const UNITS: PeopleDto['units'] = [
  { id: unitId(1), name: '软件学院', parentId: null, many: 0 },
  { id: unitId(2), name: '软件 1 班', parentId: unitId(1), many: 3 },
  { id: unitId(3), name: '软件 2 班', parentId: unitId(1), many: 2 },
]
export const PEOPLE: readonly Person[] = (
  [
    [1, '孙小雨', 2],
    [2, '钱明远', 2],
    [3, '李思齐', 2],
    [4, '周文博', 3],
    [5, '吴静怡', 3],
  ] as const
).map(([n, name, unit]) => ({
  participantId: personId(n),
  name,
  businessNo: `2023010${String(n)}`,
  unitId: unitId(unit),
  unitName: unit === 2 ? '软件 1 班' : '软件 2 班',
  above: '软件学院',
}))

export const TEMPLATES = [
  {
    id: id('2', 1),
    name: '学期综合素质测评',
    kind: 'timeline' as const,
    version: 1,
    phases: [
      { phaseKey: 'filing', displayName: '材料填报', permissionProfile: FILE },
      { phaseKey: 'review', displayName: '审核', permissionProfile: JUDGE },
    ],
  },
  {
    id: id('2', 2),
    name: '补充填报',
    kind: 'phase' as const,
    version: 1,
    phases: [
      {
        phaseKey: 'supplement',
        displayName: '补充填报',
        description: '材料不全的参评人补充提交。',
        permissionProfile: FILE,
      },
    ],
  },
]

export interface Asked {
  readonly params?: Record<string, string>
  readonly query?: Record<string, string>
  readonly payload?: unknown
}
type Stub = (asked: never) => unknown

export interface StagesScene {
  readonly phases?: readonly PhaseDto[]
  readonly batch?: Partial<BatchDto>
  /** the reader may enter a stage before its time */
  readonly forces?: boolean
  readonly changes?: readonly ChangeDto[]
  readonly stubs?: Readonly<Record<string, Stub>>
  /** which stage is open, in the address */
  readonly at?: string
  readonly locale?: 'zh-CN' | 'en-US'
  /** a way off the page stands over it */
  readonly elsewhere?: boolean
}

/** which stage the address names; none is all of them */
export const addressStage = () =>
  new URL(addressNow(), 'http://localhost').searchParams.get('stage') ?? ''

/** what came back to the server, in the order it did */
export interface Sent {
  readonly what: string
  readonly payload: unknown
}

export const openStages = async ({
  phases = TERM,
  batch = {},
  forces = true,
  changes = [],
  stubs = {},
  at = '',
  locale = 'zh-CN',
  elsewhere = false,
}: StagesScene = {}) => {
  let kept = [...phases]
  let turn = 1
  const sent: Sent[] = []
  const stamp = () => `arranged-${String(turn)}`
  const plan = () => ({
    phases: kept,
    planFingerprint: `plan-${String(turn)}`,
    arrangement: stamp(),
    forces,
  })
  const now = () => kept.findLast(({ actualEntryAt }) => actualEntryAt !== null) ?? null
  const wrong = (reason: string) =>
    Effect.fail({
      _tag: 'ASSESSMENT_PLAN_INVALID' as const,
      refusals: [{ reason, phaseId: null, code: null, index: null }],
    })
  const keep = (next: readonly PhaseDto[]) => {
    kept = next.map((phase, ordinal) => ({ ...phase, ordinal }))
    turn += 1
    return Effect.succeed({ phases: kept, warnings: [] })
  }
  const note = (what: string) => (payload: unknown) => sent.push({ what, payload })
  const answers: Record<string, Stub> = {
    getBatch: () => {
      const current = batch.status === 'archived' ? null : now()
      return Effect.succeed({
        batch: batchOf({
          manageable: true,
          capabilities: {
            personal: false,
            review: false,
            record: false,
            manage: true,
            redetermine: false,
            readAll: false,
            statistics: false,
          },
          name: '2023 级综合素质测评',
          status: 'active',
          currentPhaseId: current?.id ?? null,
          currentPhaseName: current?.displayName ?? null,
          ...batch,
        }),
      })
    },
    getPhases: () => Effect.succeed(plan()),
    listItems: () => Effect.succeed({ ...itemsOf(), capabilities: { canManage: true } }),
    listScoreGroups: () =>
      Effect.succeed({ ...groupsOf(), version: 1, capabilities: { canManage: true } }),
    listTemplates: ({ query }: { query: { kind?: string } }) =>
      Effect.succeed({
        items: TEMPLATES.filter(({ kind }) => kind === (query.kind ?? 'timeline')),
        nextCursor: null,
      }),
    listPhaseChanges: () => Effect.succeed({ items: changes, nextCursor: null }),
    getPhasePeople: ({ query }: { query: { phaseId?: string } }) =>
      Effect.succeed({
        units: UNITS,
        people:
          (kept.find((one) => one.id === query.phaseId)?.admits ?? null) === null
            ? []
            : PEOPLE.slice(0, 2),
      }),
    findPhasePeople: ({ query }: { query: { unitId?: string; search?: string } }) => {
      const people = PEOPLE.filter(
        ({ name, unitId: stands }) =>
          (query.unitId === undefined || stands === query.unitId) &&
          (query.search === undefined || name.includes(query.search)),
      )
      return Effect.succeed({ people, many: people.length })
    },
    findPhasePeopleByNumber: ({ payload }: { payload: { numbers: readonly string[] } }) =>
      Effect.succeed({
        people: PEOPLE.filter(({ businessNo }) => payload.numbers.includes(businessNo ?? '')),
        missing: payload.numbers.filter(
          (number) => !PEOPLE.some(({ businessNo }) => businessNo === number),
        ),
      }),
    choosePhasePeople: ({
      payload,
    }: {
      payload: {
        units: readonly { unitId: string; whole: boolean }[]
        except: readonly string[]
        people: readonly string[]
      }
    }) => {
      note('choosePhasePeople')(payload)
      const inside = (unit: string | null): boolean =>
        unit !== null &&
        (payload.units.some(({ unitId: taken }) => taken === unit) ||
          inside(UNITS.find(({ id: own }) => own === unit)?.parentId ?? null))
      return Effect.succeed({
        participantIds: PEOPLE.filter(
          ({ participantId, unitId: stands }) =>
            payload.people.includes(participantId) ||
            (inside(stands) && !payload.except.includes(participantId)),
        ).map(({ participantId }) => participantId),
      })
    },
    arrangePhases: ({
      payload,
    }: {
      payload: {
        expected: string
        phases: readonly {
          id?: string
          add?: { displayName: string; description?: string; permissionProfile?: readonly string[] }
          plannedEntryAt: string | null
        }[]
      }
    }) => {
      note('arrangePhases')(payload)
      if (payload.expected !== stamp()) return wrong('plan-changed')
      return keep([
        ...kept.filter(({ actualEntryAt }) => actualEntryAt !== null),
        ...payload.phases.map((one, index) =>
          one.id === undefined
            ? phaseOf(90 + index, one.add!.displayName, one.plannedEntryAt, {
                permissionProfile: one.add!.permissionProfile ?? [],
                description: one.add!.description ?? '',
              })
            : {
                ...kept.find((phase) => phase.id === one.id)!,
                plannedEntryAt: one.plannedEntryAt,
              },
        ),
      ])
    },
    putPhases: ({
      payload,
    }: {
      payload: {
        fromTemplateId?: string
        expectedPlanFingerprint?: string
        phases?: readonly (Partial<PhaseDto> & { participantScope?: readonly string[] })[]
      }
    }) => {
      note('putPhases')(payload)
      if (payload.fromTemplateId !== undefined) {
        const template = TEMPLATES.find((one) => one.id === payload.fromTemplateId)!
        return keep([
          ...kept,
          ...template.phases.map(({ displayName, permissionProfile }, index) =>
            phaseOf(80 + index, displayName, null, { permissionProfile }),
          ),
        ])
      }
      if (payload.expectedPlanFingerprint !== `plan-${String(turn)}`) return wrong('plan-changed')
      return keep(
        payload.phases!.map(({ participantScope, ...one }) => ({
          ...kept.find((phase) => phase.id === one.id)!,
          ...one,
          ...(participantScope === undefined
            ? {}
            : { admits: participantScope.length === 0 ? null : participantScope.length }),
        })),
      )
    },
    advancePhase: ({ payload }: { payload: { to: string } }) => {
      note('advancePhase')(payload)
      return keep(
        kept.map((phase) =>
          phase.id === payload.to
            ? { ...phase, actualEntryAt: new Date(Date.now()).toISOString() }
            : phase,
        ),
      )
    },
    ...stubs,
  }
  await renderScreen({
    locale,
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            viewer: 'authenticated' as const,
            pages: [
              {
                id: 'assessment/batch-phases',
                path: '/assessment/batches/:batchId/phases',
                layout: 'admin',
              },
              { id: 'assessment/batches', path: '/assessment/batches', layout: 'admin' },
            ],
          }),
      },
      assessment: { ...answers, watchBatch: () => Effect.succeed(Stream.never) } as never,
    }),
    routes: [
      { path: '/assessment/batches', element: <p>all the rounds</p> },
      {
        path: '/assessment/batches/:batchId/phases',
        element: (
          <>
            {elsewhere && <Link to="/assessment/batches">elsewhere</Link>}
            <StagesPage />
          </>
        ),
      },
    ],
    route: `/assessment/batches/${BATCH_ID}/phases${at === '' ? '' : `?stage=${at}`}`,
  })
  return {
    sent,
    /** the last thing that came back under a name */
    last: (what: string) => sent.findLast((one) => one.what === what)?.payload,
    /** the plan as it is kept now */
    plan: () => kept,
    /** somebody else changes it meanwhile */
    elsewhere: (change: (phases: readonly PhaseDto[]) => readonly PhaseDto[]) => {
      void keep(change(kept))
    },
  }
}
