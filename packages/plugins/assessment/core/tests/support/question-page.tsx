import type { ReactNode } from 'react'
import { lazy, useEffect, type ComponentType } from 'react'
import { Link, Route, Routes, useNavigate } from 'react-router'
import { expect, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { Effect } from 'effect'
import WorkspaceShell from '@qualy/plugin-layout-default/client/WorkspaceShell'
import type { ReviewGap } from '../../src/client/batch/admin-alert-reads.ts'
import ItemSettingsPage from '../../src/client/items/ItemSettingsPage.tsx'
// what the page brings a moment later is here from the start, so that no case waits for its code
import '../../src/client/items/preview/Preview.tsx'
import '../../src/client/items/setup/SetupPage.tsx'
import { LOOKUP_REF, tableOf, type ScoreTable } from '../../src/scoring/score-table.ts'
import type {
  QuestionBasisContext,
  QuestionMakingContext,
  QuestionReviewContext,
} from '../../src/surfaces.ts'
import { apiError, emptyManifest, fakeClient, renderScreen } from './screen.tsx'
import { fixedScoring } from '../../src/scoring/configuration.ts'

// A round's questions as whoever sets them up meets them: all of them, one of
// them, the pages it is set up on, and a server that keeps what it is told.

export const BATCH_ID = '11111111-1111-4111-8111-111111111111'
export const PAPER_ID = '22222222-2222-4222-8222-222222222222'
export const ORG_TYPE_ID = '33333333-3333-4333-8333-333333333333'
export const ROLE_ID = '44444444-4444-4444-8444-444444444444'
export const SECTION_ID = '55555555-5555-4555-8555-555555555555'
export const ITEM_ID = '66666666-6666-4666-8666-666666666666'
export const OTHER_ID = '66666666-6666-4666-8666-6666666666e1'
export const REVISION_ID = '77777777-7777-4777-8777-777777777777'
export const FORMULA_VERSION_ID = '01920000-0000-7000-8000-0000000000f1'
export const RECOGNITION_ID = '01920000-0000-7000-8000-0000000000f2'

export const PAGES = [
  {
    id: 'assessment/batch-items',
    path: '/assessment/batches/:batchId/items',
    object: { type: 'assessment-item', param: 'question', in: 'query' as const },
    within: { type: 'assessment-batch', param: 'batchId' },
  },
  { id: 'assessment/batch-access', path: '/assessment/batches/:batchId/access' },
].map((entry) => ({ ...entry, layout: 'admin' }))

/** the pages of the round a question leads on to */
const LED_TO = [
  { id: 'assessment/batch-claims', path: '/assessment/batches/:batchId/claims' },
  { id: 'assessment/batch-statistics', path: '/assessment/batches/:batchId/statistics' },
].map((entry) => ({ ...entry, layout: 'admin' }))

export const batch = () => ({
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
    statistics: false,
  },
  participantCount: 12,
  materialRange: { start: '2026-03-01', end: '2026-09-01' },
  timezone: 'Asia/Shanghai',
  status: 'draft',
  configRevision: 0,
  currentPhaseId: null,
  currentPhaseName: null,
  createdAt: '2026-02-01T00:00:00.000Z',
})

export const paper = {
  id: PAPER_ID,
  parentGroupId: null,
  name: '综合素质测评',
  cap: null,
  floor: null,
  sortOrder: 0,
  itemCount: 0,
}

/** a saved question scored by a fixed amount, with one finished review step */
export const officerItem = () => ({
  id: ITEM_ID,
  batchId: BATCH_ID,
  itemType: 'evidence',
  title: '学生干部任职',
  scoreGroupId: PAPER_ID,
  maxEntries: 5,
  sortOrder: 0,
  status: 'active',
  voidReason: null,
  currentRevision: {
    id: REVISION_ID,
    revisionNo: 1,
    entryChannels: ['participant'],
    formConfig: {
      files: {},
      fields: [{ id: 'claimed-level', key: 'claimed-level', label: '获奖级别', type: 'text' }],
    },
    scoringConfig: fixedScoring('2.00', { ref: 'max@1', config: {} }),
    reviewPolicy: {
      normal: {
        stages: [
          {
            id: 's-first',
            label: '班委初审',
            selector: { kind: 'roleAt', nodeTypeId: ORG_TYPE_ID, roleIds: [ROLE_ID] },
            quorum: { type: 'any' },
          },
        ],
      },
      escalation: { stages: [] },
    },
    displayConfig: {},
    reason: null,
    createdAt: '2026-02-01T00:00:00.000Z',
  },
  createdAt: '2026-02-01T00:00:00.000Z',
})

/** the same question with the escalation step a staff record's appeals are heard on */
export const officerWithAppeals = () => {
  const officer = officerItem()
  return {
    ...officer,
    currentRevision: {
      ...officer.currentRevision,
      reviewPolicy: {
        ...officer.currentRevision.reviewPolicy,
        escalation: {
          stages: [
            {
              id: 's-appeal',
              label: '学院复核',
              selector: { kind: 'roleAt', nodeTypeId: ORG_TYPE_ID, roleIds: [ROLE_ID] },
              quorum: { type: 'any' },
            },
          ],
        },
      },
    },
  }
}

/** the decimal the formula's parameter takes */
export const GRADE = {
  type: 'string',
  format: 'qualy-decimal',
  'x-qualy-maxScale': 1,
  'x-qualy-minimum': '60',
  'x-qualy-maximum': '100',
}

export const LEVEL = {
  type: 'string',
  enum: ['school', 'city', 'province'],
  'x-qualy-enumLabels': { school: '校级', city: '市级', province: '省级' },
}

/** a saved question scored by a published formula: one graded determination, seeded by a field */
export const formulaItem = (
  over: {
    defaultFromFieldId?: string | null
    bindings?: Record<string, unknown>
    reviewPolicy?: unknown
    entryChannels?: string[]
  } = {},
) => ({
  ...officerItem(),
  title: '竞赛获奖',
  currentRevision: {
    ...officerItem().currentRevision,
    ...(over.entryChannels === undefined ? {} : { entryChannels: over.entryChannels }),
    ...(over.reviewPolicy === undefined ? {} : { reviewPolicy: over.reviewPolicy }),
    scoringConfig: {
      version: 1,
      calculator: { ref: 'formula@1', config: { versionId: FORMULA_VERSION_ID } },
      aggregator: { ref: 'max@1', config: {} },
      recognitions: {
        [RECOGNITION_ID]: {
          label: '认定级别',
          refinement: { ...GRADE },
          defaultFromFieldId:
            over.defaultFromFieldId === undefined ? 'claimed-level' : over.defaultFromFieldId,
        },
      },
      bindings: {
        level: { kind: 'recognition', recognitionId: RECOGNITION_ID },
        ...over.bindings,
      },
    },
  },
})

export const CALCULATOR_SURFACES = {
  collections: {
    'assessment/calculator-authoring-options': [
      {
        id: 'assessment/fixed-calculator',
        ref: 'fixed@1',
        label: '固定分值',
        picture: 'amount',
        order: 10,
      },
    ],
  },
  slots: {
    'assessment/calculator-editor': [{ id: 'assessment/fixed-calculator-editor', order: 10 }],
  },
}

/** the methods this plugin brings itself: one amount, and a table of them */
export const OWN_CALCULATORS = {
  collections: {
    'assessment/calculator-authoring-options': [
      ...CALCULATOR_SURFACES.collections['assessment/calculator-authoring-options'],
      {
        id: 'assessment/table-calculator',
        ref: LOOKUP_REF,
        label: '分值表',
        picture: 'cells',
        order: 15,
      },
    ],
  },
  slots: {
    'assessment/calculator-editor': [
      ...CALCULATOR_SURFACES.slots['assessment/calculator-editor'],
      { id: 'assessment/table-calculator-editor', order: 15 },
    ],
  },
}

/** one amount, and what the formula plugin brings beside it */
export const BOTH_CALCULATORS = {
  collections: {
    'assessment/calculator-authoring-options': [
      ...CALCULATOR_SURFACES.collections['assessment/calculator-authoring-options'],
      {
        id: 'assessment-formula/calculator',
        ref: 'formula@1',
        label: '公式',
        picture: 'rule',
        order: 20,
      },
    ],
  },
  slots: {
    'assessment/calculator-editor': [
      ...CALCULATOR_SURFACES.slots['assessment/calculator-editor'],
      { id: 'assessment-formula/calculator-editor', order: 20 },
    ],
  },
}

/** what the server answers about a candidate's arithmetic */
export const previewFor = (ref: string, over: { parameters?: Record<string, unknown> } = {}) => ({
  calculator: { ref, contractHash: 'contract-1' },
  inputSchema:
    ref === 'formula@1'
      ? {
          type: 'object',
          properties: over.parameters ?? { level: { ...GRADE, title: '等级分' } },
          required: Object.keys(over.parameters ?? { level: 0 }),
          additionalProperties: false,
        }
      : { type: 'object', properties: {}, required: [], additionalProperties: false },
  form: { valid: true, issues: [] },
  bindableFields: [],
})

export const bindingOptions = () => ({
  items: [],
  nextCursor: null,
  current: {
    versionId: FORMULA_VERSION_ID,
    functionId: '01920000-0000-7000-8000-0000000000e1',
    functionName: '竞赛加分',
    functionDescription: null,
    versionNo: 3,
    releaseName: '2025 秋季规则',
    releaseNotes: null,
    publishedAt: '2026-01-01T00:00:00.000Z',
    parameters: {
      type: 'object',
      properties: { level: { ...GRADE, title: '等级分' } },
      required: ['level'],
      additionalProperties: false,
    },
    bindableForNew: false,
  },
})

/** a minted determination id, the way the server hands one back */
export const MINTED_ID = '01920000-0000-7000-8000-0000000000f9'

/**
 * A save as the server answers it: the question as stored, with the pen's
 * draft language for the arithmetic settled into its stored shape - handles
 * dropped, a determination without an id given one.
 */
export const storedAfter = (
  base: Record<string, any>,
  payload: {
    title?: string
    scoreGroupId?: string
    maxEntries?: number | null
    config?: Record<string, any>
  },
) => {
  const scoring = payload.config?.['scoringConfig'] as Record<string, any> | undefined
  const settled =
    scoring !== undefined && Array.isArray(scoring['recognitions'])
      ? (() => {
          const drafted = scoring['recognitions'] as Record<string, any>[]
          const idOf = new Map(drafted.map((one) => [one['handle'], one['id'] ?? MINTED_ID]))
          return {
            ...scoring,
            recognitions: Object.fromEntries(
              drafted.map((one) => [
                idOf.get(one['handle']),
                {
                  label: one['label'],
                  refinement: one['refinement'],
                  defaultFromFieldId: one['defaultFromFieldId'],
                },
              ]),
            ),
            bindings: Object.fromEntries(
              Object.entries(scoring['bindings'] as Record<string, Record<string, any>>).map(
                ([parameter, binding]) => [
                  parameter,
                  binding['kind'] === 'recognition'
                    ? { kind: 'recognition', recognitionId: idOf.get(binding['handle']) }
                    : binding,
                ],
              ),
            ),
          }
        })()
      : scoring
  return {
    ...base,
    ...(payload.title === undefined ? {} : { title: payload.title }),
    ...(payload.scoreGroupId === undefined ? {} : { scoreGroupId: payload.scoreGroupId }),
    ...(payload.maxEntries === undefined ? {} : { maxEntries: payload.maxEntries }),
    currentRevision:
      payload.config === undefined
        ? base['currentRevision']
        : {
            ...base['currentRevision'],
            ...payload.config,
            ...(settled === undefined ? {} : { scoringConfig: settled }),
          },
  }
}

/** what the round's alerts say when every route reaches everybody */
export const NOBODY_UNREACHABLE = { routes: [], cannotSubmit: 0, cannotAppeal: 0 }

/** what the workspace shell draws its rail from: the round's own pages */
export const SHELL_COLLECTIONS = {
  'app-shell/navigation-groups': [],
  'app-shell/navigation-primary': [],
  'workspace-shell/navigation': [
    ['assessment/batch-items', '项目配置', 10],
    ['assessment/batch-access', '人员权限', 20],
  ].map(([pageId, label, order]) => ({
    id: `${pageId}/rail`,
    label: label,
    target: {
      kind: 'page',
      pageId,
      path: PAGES.find((one) => one.id === pageId)!.path,
    },
    order,
  })),
}

/** a question tried out, as the page sends it */
export interface TrialCall {
  readonly itemId?: string
  readonly itemType: string
  readonly config: Record<string, any>
  readonly records: readonly {
    readonly payload: Record<string, unknown>
    readonly recognition: Record<string, unknown>
  }[]
}

/** one record as a trial answers it, nothing wrong with it unless said */
export const triedRecord = (over: Record<string, unknown> = {}) => ({
  issues: [],
  recognition: {},
  unresolved: [],
  amount: null,
  counted: null,
  refusal: null,
  failed: false,
  ...over,
})

/** a trial's answer, from what each record is worth: all of them added up */
export const triedWith = (amounts: readonly (string | null)[]) => {
  const worth = amounts.filter((one) => one !== null)
  return {
    issues: [],
    records: amounts.map((amount) => triedRecord({ amount, counted: amount })),
    total: worth.length === 0 ? null : worth.reduce((sum, one) => sum + Number(one), 0).toFixed(2),
  }
}

/** the amount a table gives a record, once everything it asks was filed or determined */
const lookedUp = (
  table: ScoreTable,
  config: Record<string, any>,
  { payload, recognition }: TrialCall['records'][number],
): string | null => {
  const scoring = config['scoringConfig']
  // what nobody determined by hand is taken from the field it starts from
  const filed = (handle: string) => {
    const { defaultFromFieldId } = scoring['recognitions'].find(
      (one: { handle: string }) => one.handle === handle,
    )
    const field = config['formConfig'].fields.find(
      (one: { id: string }) => one.id === defaultFromFieldId,
    )
    return field === undefined ? undefined : payload[field.key]
  }
  const places = table.axes.map((axis) => {
    const binding = scoring['bindings'][axis.key]
    const value =
      binding.kind === 'constant'
        ? binding.value
        : (recognition[binding.handle] ?? filed(binding.handle))
    return axis.options.findIndex((one) => one.value === value)
  })
  return places.includes(-1) ? null : Number(table.amounts[places[0]!]![places[1] ?? 0]!).toFixed(2)
}

/** what each record is worth by a fixed amount or a table, which the harness can work out itself */
const worthEach = (asked: TrialCall) => {
  const scoring = asked.config['scoringConfig']
  const config = scoring?.calculator?.config
  const table = scoring?.calculator?.ref === LOOKUP_REF ? tableOf(config) : null
  if (table !== null) {
    return triedWith(asked.records.map((one) => lookedUp(table, asked.config, one)))
  }
  const amount = config?.value === undefined ? null : Number(config.value).toFixed(2)
  return triedWith(asked.itemType === 'constant' ? [amount] : asked.records.map(() => amount))
}

const REVISIONS_PER_PAGE = 2

/** how a question stands beside what it says: nothing was filed under it unless said */
const stands = (item: Record<string, any>, over: Record<string, unknown> = {}) => ({
  itemId: item['id'],
  claims: 0,
  unfinished: 0,
  passed: 0,
  savedBy: '蔡昕',
  stopped: null,
  news: [],
  ...over,
})

/** somebody on the roster */
export const participant = (id: string, name: string, unit = '一班') => ({
  participantId: id,
  name,
  businessNo: `2026${id.slice(-4)}`,
  unitId: `unit:${unit}`,
  unitName: unit,
})
const rosterUnits = (people: readonly Record<string, unknown>[]) =>
  [...new Map(people.map((one) => [one['unitId'], one['unitName']]))].map(([id, name]) => {
    const many = people.filter((one) => one['unitId'] === id).length
    return { id, name, parentId: null, many, within: many }
  })

/** somebody beside the page who proposes changes to the open question, at a case's word */
export interface Neighbour {
  context?: QuestionReviewContext
}
const seated = (neighbour: Neighbour): ComponentType<{ context: QuestionReviewContext }> =>
  function Seated({ context }) {
    useEffect(() => {
      neighbour.context = context
    })
    return null
  }

const addressOf = (had: { question?: string; panel?: string; group?: string }): string => {
  const query = new URLSearchParams()
  if (had.question !== undefined) query.set('question', had.question)
  if (had.panel !== undefined) query.set('panel', had.panel)
  if (had.group !== undefined) query.set('group', had.group)
  const said = query.toString()
  return `/assessment/batches/${BATCH_ID}/items${said === '' ? '' : `?${said}`}`
}

export const open = (
  had: {
    items?: readonly unknown[]
    /** what stands beside the page, and is told nothing by it */
    beside?: ReactNode
    saved?: { config?: unknown; itemType?: unknown }[]
    question?: string
    /** the page of the ones it is set up on; the question itself is read where none is named */
    panel?: string
    /** the group whose page is open, or a new question is made in */
    group?: string
    /** every set of records the question was tried out with, in the order asked */
    tried?: TrialCall[]
    /** what trying it out is answered with, instead of the amount each record is worth */
    trial?: (asked: TrialCall) => Effect.Effect<unknown, unknown>
    /** the versions the open question has had, newest first */
    revisions?: readonly unknown[]
    surfaces?: { collections: Record<string, unknown[]>; slots: Record<string, unknown[]> }
    preview?: unknown
    previewRead?: () => Effect.Effect<unknown, unknown>
    /** what the formula plugin offers this round to bind */
    formulas?: unknown
    /** what the live reading finds, asked of each composition as it settles */
    check?: (payload: { config: unknown }) => readonly {
      path: string
      reason: string
      handle?: string
      count?: number
      values?: readonly string[]
    }[]
    /** what already stands determined under the question's determinations */
    standing?: readonly unknown[]
    /** what a save is answered with instead of being taken, one answer per press */
    refuse?: unknown[]
    /** what a change of state is answered with instead of being taken, one answer per press */
    refuseStatus?: unknown[]
    /** every question a write was asked of, in the order asked */
    touched?: string[]
    /** the sections of the paper, when a case needs more than the root */
    groups?: readonly unknown[]
    /** every change of state asked for, in the order asked */
    statuses?: { itemId: string; status: string }[]
    /** the questions deleted, in the order asked */
    removed?: string[]
    /** every tree a section save was asked to store */
    regrouped?: unknown[]
    /** the groups there are once one was saved, and what a save is refused with instead */
    regroupedTo?: readonly unknown[]
    refuseGroups?: unknown[]
    /** held until it settles: a save's answer does not arrive before it */
    answerAfter?: Promise<void>
    /** a press that does what the browser's back button does */
    withBack?: boolean
    /** where review is waiting for somebody to review it */
    alerts?: readonly ReviewGap[]
    /** hold a gap summary while the paper itself arrives */
    alertsAfter?: Promise<void>
    /** whether the reader may give out the round's roles */
    manage?: boolean
    locale?: 'zh-CN' | 'en-US'
    /** who a route being composed finds nowhere, by the unit kinds it asks for */
    unreachable?: (query: { nodeTypeIds?: unknown; page?: string }) => unknown
    /** another page of the round, and a link to it: what leaving the page is */
    elsewhere?: boolean
    /** the reader may open the claims of the round and its figures as well */
    leadsOn?: boolean
    /** how long every read of the questions after the first one takes */
    slowReads?: number
    /** the questions whose current route finds some of the roster nowhere */
    reach?: readonly unknown[]
    cannotSubmit?: number
    cannotAppeal?: number
    /** the units a step's roles are held at, and by how many */
    coverage?: readonly unknown[]
    /** how questions stand beside what they say, by their ids, where it is not nothing */
    stands?: Readonly<Record<string, Record<string, unknown>>>
    /** the steps some unit has nobody for */
    vacancies?: readonly unknown[]
    /** who is on the roster, for whom a way is looked at */
    people?: readonly Record<string, unknown>[]
    /** the steps a claim of somebody would go through, asked with the way as it stands */
    route?: (payload: { participantId: string; policy: unknown }) => readonly unknown[]
    /** what was changed about the paper, latest first, and what of it was asked for */
    changes?: readonly Record<string, unknown>[]
    askedChanges?: Record<string, unknown>[]
    /** where the round stands, when not being set up */
    status?: string
    /** what the round's questions are read as instead, one answer per read */
    itemsRead?: () => Effect.Effect<unknown, unknown>
    /** what the choices a question may be set to are read as instead */
    optionsRead?: () => Effect.Effect<unknown, unknown>
    /** inside the workspace shell the product draws, its rail open */
    inShell?: boolean
    /** another way to make questions, as another plugin brings one */
    making?: ComponentType<{ context: QuestionMakingContext }>
    neighbour?: Neighbour
    /** what else a question is judged by, as another plugin keeps it */
    keeper?: ComponentType<{ context: QuestionBasisContext }>
    /** what this browser keeps from earlier visits */
    storage?: Record<string, string>
  } = {},
) => {
  // what the server holds, so a save is read back as it was stored
  const holding = [...((had.items ?? []) as Record<string, any>[])]
  let reads = 0
  const pages = [
    {
      path: '/assessment/batches/:batchId/items',
      element: (
        <>
          <ItemSettingsPage />
          {had.withBack === true && <BrowserBack />}
          {had.beside}
          {had.elsewhere === true && (
            <Link to={`/assessment/batches/${BATCH_ID}/access`}>elsewhere</Link>
          )}
        </>
      ),
    },
    ...(had.elsewhere === true
      ? [
          {
            path: '/assessment/batches/:batchId/access',
            element: <p data-testid="elsewhere">elsewhere</p>,
          },
        ]
      : []),
  ]
  const surfaces = had.surfaces ?? CALCULATOR_SURFACES
  return renderScreen({
    ...(had.locale === undefined ? {} : { locale: had.locale }),
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: had.leadsOn === true ? [...PAGES, ...LED_TO] : PAGES,
            ...surfaces,
            slots: {
              ...surfaces.slots,
              ...(had.making === undefined
                ? {}
                : { 'assessment/question-making': [{ id: 'neighbour/making', order: 10 }] }),
              ...(had.neighbour === undefined
                ? {}
                : { 'assessment/question-review': [{ id: 'neighbour/review', order: 10 }] }),
              ...(had.keeper === undefined
                ? {}
                : { 'assessment/question-basis': [{ id: 'neighbour/keeper', order: 10 }] }),
            },
            collections: {
              ...surfaces.collections,
              ...(had.inShell === true ? SHELL_COLLECTIONS : {}),
            },
          }),
      },
      assessment: {
        getBatch: () =>
          Effect.succeed({
            batch: {
              ...batch(),
              ...(had.status === undefined ? {} : { status: had.status }),
              capabilities: { ...batch().capabilities, manage: had.manage ?? true },
            },
          }),
        listScoreGroups: () =>
          Effect.succeed({
            groups: had.groups ?? [paper],
            version: 1,
            capabilities: { canManage: true },
          }),
        replaceScoreGroups: (call: { payload: unknown }) => {
          const refusal = had.refuseGroups?.shift()
          if (refusal !== undefined) return Effect.fail(refusal)
          had.regrouped?.push(call.payload)
          return Effect.succeed({
            groups: had.regroupedTo ?? had.groups ?? [paper],
            version: 2,
          })
        },
        listItems: () => {
          if (had.itemsRead !== undefined) return had.itemsRead()
          reads += 1
          // read when it is answered, and a list of its own: what the page
          // holds does not change under it because the server's copy did
          const answer = Effect.sync(() => ({
            items: [...holding],
            capabilities: { canManage: true },
          }))
          return had.slowReads === undefined || reads === 1
            ? answer
            : Effect.promise(
                () => new Promise<void>((settle) => setTimeout(settle, had.slowReads)),
              ).pipe(Effect.andThen(() => answer))
        },
        itemOptions: () =>
          had.optionsRead?.() ??
          Effect.succeed({
            orgTypes: [{ id: ORG_TYPE_ID, code: 'class', name: '班级' }],
            roles: [{ id: ROLE_ID, name: '审核员' }],
          }),
        reviewAlerts: ({ query }: { query: { groupPage?: string } }) => {
          const all = had.alerts ?? []
          const pageSize = 20
          const groupPage = Math.min(
            Math.max(1, Number(query.groupPage) || 1),
            Math.max(1, Math.ceil(all.length / pageSize)),
          )
          const result = {
            groups: all.slice((groupPage - 1) * pageSize, groupPage * pageSize),
            blocked: {
              groupPage,
              groupTotal: all.length,
              pageSize,
              waiting: (had.alerts ?? []).reduce((count, row) => count + row.waiting, 0),
              units: new Set(
                (had.alerts ?? []).flatMap((row) => (row.nodeId === null ? [] : [row.nodeId])),
              ).size,
            },
            unreachable: {
              ...NOBODY_UNREACHABLE,
              routes: had.reach ?? [],
              cannotSubmit: had.cannotSubmit ?? 0,
              cannotAppeal: had.cannotAppeal ?? 0,
            },
          }
          return had.alertsAfter === undefined
            ? Effect.succeed(result)
            : Effect.promise(() => had.alertsAfter!).pipe(Effect.as(result))
        },
        reviewCoverage: () => Effect.succeed({ nodes: had.coverage ?? [] }),
        getQuestionsStanding: () =>
          Effect.sync(() => ({
            items: holding.map((one) => stands(one, had.stands?.[one['id']])),
          })),
        listVacancies: () => Effect.succeed({ steps: had.vacancies ?? [] }),
        getRoster: () =>
          Effect.succeed({
            begun: true,
            people: had.people?.length ?? 0,
            units: rosterUnits(had.people ?? []),
            types: [],
          }),
        listRoster: ({
          query,
        }: {
          query: { unitId?: string; search?: string; limit?: string }
        }) => {
          const { unitId, search = '', limit = '50' } = query
          const items = (had.people ?? []).filter(
            (one) =>
              (unitId === undefined || one['unitId'] === unitId) &&
              String(one['name']).includes(search),
          )
          return Effect.succeed({
            items: items.slice(0, Number(limit)),
            total: items.length,
            page: 1,
            pageSize: Number(limit),
          })
        },
        previewReviewRoutes: (call: { payload: { participantId: string; policy: unknown } }) =>
          Effect.succeed({ stages: had.route?.(call.payload) ?? [] }),
        listPaperChanges: ({ query }: { query: { kind?: string; search?: string } }) => {
          had.askedChanges?.push(query)
          const { kind, search = '' } = query
          return Effect.succeed({
            items: (had.changes ?? []).filter(
              (one) =>
                (kind === undefined || one['kind'] === kind) &&
                (search === '' || String(one['name']).includes(search)),
            ),
            nextCursor: null,
          })
        },
        listUnreachableParticipants: (call: { query: { nodeTypeIds?: unknown; page?: string } }) =>
          had.unreachable === undefined
            ? Effect.succeed({ items: [], total: 0, page: 1, pageSize: 10 })
            : had.unreachable(call.query),
        createItem: (call: { payload: { config?: unknown; itemType?: unknown } }) => {
          const refusal = had.refuse?.shift()
          if (refusal !== undefined) return Effect.fail(refusal)
          had.saved?.push(call.payload)
          const stored = storedAfter(
            {
              ...officerItem(),
              id: ITEM_ID,
              itemType: call.payload.itemType,
              sortOrder: holding.length,
              status: 'draft',
            },
            { ...call.payload } as never,
          )
          holding.push(stored)
          return Effect.succeed({ item: stored })
        },
        setItemStatus: (call: { params: { itemId: string }; payload: { status: string } }) => {
          had.statuses?.push({ itemId: call.params.itemId, status: call.payload.status })
          const refusal = had.refuseStatus?.shift()
          if (refusal !== undefined) return Effect.fail(refusal)
          const at = holding.findIndex((one) => one['id'] === call.params.itemId)
          holding[at] = { ...holding[at]!, status: call.payload.status }
          return Effect.succeed({ item: holding[at] })
        },
        deleteItem: (call: { params: { itemId: string } }) => {
          had.removed?.push(call.params.itemId)
          holding.splice(
            holding.findIndex((one) => one['id'] === call.params.itemId),
            1,
          )
          return Effect.succeed({ ok: true })
        },
        updateItem: (call: {
          params: { itemId: string }
          payload: { config?: Record<string, any>; itemType?: unknown }
        }) => {
          had.touched?.push(call.params.itemId)
          const refusal = had.refuse?.shift()
          if (refusal !== undefined) return Effect.fail(refusal)
          const at = holding.findIndex((one) => one['id'] === call.params.itemId)
          // as the server has it: nothing about a voided question is written
          if (holding[at]?.['status'] === 'voided') {
            return Effect.fail(
              apiError('ASSESSMENT_ITEM_CONFIG_INVALID', {
                issues: [{ path: 'item', reason: 'item-voided' }],
              }),
            )
          }
          had.saved?.push(call.payload)
          const stored = storedAfter(at === -1 ? { id: call.params.itemId } : holding[at]!, {
            ...call.payload,
          })
          if (at !== -1) holding[at] = stored
          return had.answerAfter === undefined
            ? Effect.succeed({ item: stored })
            : Effect.promise(() => had.answerAfter!).pipe(Effect.as({ item: stored }))
        },
        checkItem: (call: { payload: { config: unknown } }) =>
          Effect.succeed({ issues: had.check?.(call.payload) ?? [], standing: had.standing ?? [] }),
        previewScoring: (call: { payload: { calculator: { ref: string } } }) =>
          had.previewRead?.() ??
          Effect.succeed(had.preview ?? previewFor(call.payload.calculator.ref)),
        tryItem: (call: { payload: TrialCall }) => {
          had.tried?.push(call.payload)
          return had.trial?.(call.payload) ?? Effect.succeed(worthEach(call.payload))
        },
        listItemRevisions: (call: { query: { cursor?: string } }) => {
          const all = had.revisions ?? []
          const from = Number(call.query.cursor ?? 0)
          const next = from + REVISIONS_PER_PAGE
          return Effect.succeed({
            revisions: all.slice(from, next),
            nextCursor: next < all.length ? String(next) : null,
          })
        },
      },
      assessmentFormula: {
        listFormulaBindingOptions: () => Effect.succeed(had.formulas ?? bindingOptions()),
        listRoundFormulas: () => Effect.succeed({ questions: [] }),
      },
    }),
    ...(had.inShell === true
      ? {
          children: (
            <Routes>
              <Route element={<WorkspaceShell />}>
                {pages.map((one) => (
                  <Route key={one.path} path={one.path} element={one.element} />
                ))}
              </Route>
            </Routes>
          ),
        }
      : { routes: pages }),
    registry: {
      slots: {
        'assessment/calculator-editor': {
          'assessment/fixed-calculator-editor': lazy(
            () => (() => import('../../src/client/items/FixedCalculatorEditor.tsx'))() as never,
          ),
          'assessment/table-calculator-editor': lazy(
            () => (() => import('../../src/client/items/TableCalculatorEditor.tsx'))() as never,
          ),
          'assessment-formula/calculator-editor': lazy(
            () =>
              (() => import('@qualy/plugin-assessment-formula/client/CalculatorEditor'))() as never,
          ),
        },
        ...(had.making === undefined
          ? {}
          : { 'assessment/question-making': { 'neighbour/making': had.making as never } }),
        ...(had.neighbour === undefined
          ? {}
          : {
              'assessment/question-review': {
                'neighbour/review': seated(had.neighbour) as never,
              },
            }),
        ...(had.keeper === undefined
          ? {}
          : { 'assessment/question-basis': { 'neighbour/keeper': had.keeper as never } }),
      },
    },
    route: addressOf(had),
    ...(had.storage === undefined ? {} : { storage: had.storage }),
  })
}

/** the page a question is set up on that is open */
export const sheet = () => page.getByTestId('setup-page')
/** as it stands beside the page's name: in use or not, and which version it is */
export const standing = () => page.getByTestId('setup-standing')
/**
 * The browser's back button, as the router hears it. The harness routes in
 * memory, so the press goes to the router itself; what the page sees is the
 * same pop of the address a real back press is.
 */
export function BrowserBack() {
  const navigate = useNavigate()
  return (
    <button type="button" data-testid="browser-back" onClick={() => void navigate(-1)}>
      back
    </button>
  )
}

/** the pages of a question composed under a name of its own, which was never saved */
export const NEW = 'draft:new'
export const compose = (had: Parameters<typeof open>[0] = {}) =>
  open({ question: NEW, panel: 'basics', group: PAPER_ID, ...had })

/** the entry of a page in the rail beside the one that is open */
export const railKey = (panel: string) => page.getByTestId(`rail-${panel}`)
/** to another page of the same question, as the reader goes there */
export const turnTo = async (panel: string) => {
  await railKey(panel).click()
  await expect.element(sheet()).toHaveAttribute('data-leaf', panel)
}

/** what a question is called, first on its first page */
export const nameBox = () => page.getByTestId('setup-title')
/** what a claim to it is worth, where that is one amount */
export const amountBox = () => page.getByTestId('fixed-amount')
export const saveKey = () => page.getByTestId('setup-save')
/** the pages with something on them that keeps it from being saved, once somebody tried */
export const stoppedAt = () =>
  [...document.querySelectorAll<HTMLElement>('[data-testid^="setup-owes-"]')].map((one) =>
    one.dataset['testid']!.replace('setup-owes-', ''),
  )
/** one of the cards on a page, by what it stands for */
export const pick = async (value: string) =>
  userEvent.click(await seat(`[data-testid="setup-page"] [data-pick="${value}"]`))

/** the one element a data attribute names, once it is on screen */
export const seat = async (selector: string) => {
  await vi.waitFor(() => {
    if (document.querySelector(selector) === null)
      throw new Error(`${selector} is not on screen yet`)
  })
  return page.elementLocator(document.querySelector<HTMLElement>(selector)!)
}

/** the rows of the lists of fields, by what each is of */
export const parameterRow = (parameter: string) =>
  seat(`[data-parameter="${parameter}"][data-testid="parameter-row"]`)
export const judgedRows = () => page.getByTestId('fields-judged').getByRole('button')
export const filedRows = () => page.getByTestId('filed-row')
/** a tick in a row, or over its column, by what it says */
export const tick = async (label: string | RegExp) => {
  const at = page.getByRole('checkbox', { name: label })
  await expect.element(at).toBeInTheDocument()
  const box = at.element()
  await userEvent.click(page.elementLocator(box.closest<HTMLElement>('label')!))
}
/** whether a parameter is determined for each claim, ticked in its row */
export const determine = async (parameter: string) => {
  const at = (await parameterRow(parameter)).getByRole('checkbox')
  await expect.element(at).toBeInTheDocument()
  const box = at.element()
  await userEvent.click(page.elementLocator(box.closest<HTMLElement>('label')!))
}
/** one of a few words side by side, by what it stands for; the last such, where something is open over the page */
export const choose = async (value: string) => {
  await seat(`input[value="${value}"]`)
  const all = document.querySelectorAll<HTMLElement>(`input[value="${value}"]`)
  await userEvent.click(page.elementLocator(all[all.length - 1]!))
}
/** the group its points are added to */
export const pickGroup = async (id: string) => userEvent.click(await seat(`[data-group="${id}"]`))
