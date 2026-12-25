import { Effect } from 'effect'
import { page } from 'vitest/browser'
import { LedgerPage } from './ledger-page.tsx'
import { emptyManifest, fakeClient, renderScreen } from './screen.tsx'

// The account as a ledger: one column of it, an outline beside it at a desk
// and a row of chips over it on a phone, and claims listed in place. The
// office's view of somebody and what was published of them stand on it.
// Facts are read off data-* hooks; the copy is the catalog's business.

export const BATCH_ID = '11111111-1111-4111-8111-111111111111'
export const PARTICIPANT_ID = '22222222-2222-4222-8222-222222222222'

export const PAGES = [
  { id: 'assessment/batch-my-result', path: '/assessment/batches/:batchId/my-result' },
  { id: 'assessment/batch-my-entries', path: '/assessment/batches/:batchId/my-entries' },
].map((entry) => ({ ...entry, layout: 'admin' }))

export const batch = {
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
  },
  participantCount: 12,
  materialRange: { start: '2026-03-01', end: '2026-09-01' },
  timezone: 'Asia/Shanghai',
  status: 'active',
  configRevision: 1,
  currentPhaseId: null,
  currentPhaseName: '填报期',
  createdAt: '2026-02-01T00:00:00.000Z',
}

export type Group = {
  groupId: string
  parentGroupId: string | null
  depth: number
  name: string
  itemsTotal: string
  childrenTotal: string
  raw: string
  final: string
  cap: string | null
  floor: string | null
}

export const group = (
  groupId: string,
  name: string,
  figures: { final: string; raw?: string; cap?: string | null; parent?: string },
): Group => ({
  groupId,
  parentGroupId: figures.parent ?? null,
  depth: figures.parent === undefined ? 0 : 1,
  name,
  itemsTotal: figures.raw ?? figures.final,
  childrenTotal: '0.00',
  raw: figures.raw ?? figures.final,
  final: figures.final,
  cap: figures.cap ?? null,
  floor: null,
})

const FORM = {
  fields: [
    { id: 'name', key: 'name', type: 'text', label: '名称' },
    { id: 'level', key: 'level', type: 'text', label: '级别' },
  ],
}

export const item = (
  id: string,
  scoreGroupId: string,
  title: string,
  over: {
    channels?: ('participant' | 'administrative')[]
    each?: string
    status?: string
    itemType?: string
  } = {},
) => ({
  id,
  batchId: BATCH_ID,
  itemType: over.itemType ?? 'evidence',
  title,
  scoreGroupId,
  maxEntries: null,
  sortOrder: 0,
  status: over.status ?? 'active',
  voidReason: null,
  currentRevision: {
    id: `${id}-rev`,
    revisionNo: 1,
    entryChannels: over.channels ?? (['participant'] as ('participant' | 'administrative')[]),
    formConfig: FORM,
    scoringConfig:
      over.each === undefined
        ? null
        : { calculator: { ref: 'fixed@1', config: { value: over.each } } },
    reviewPolicy: null,
    displayConfig: null,
    reason: null,
    createdAt: '2026-03-01T00:00:00.000Z',
  },
  createdAt: '2026-03-01T00:00:00.000Z',
})

export type Availability = { state: 'available' | 'blocked' | 'hidden'; reason: string | null }
export const hidden: Availability = { state: 'hidden', reason: null }

export type Refusal = {
  kind: string
  reason: string | null
  comment: string | null
  suggestedPayload: unknown
  actorName: string | null
  at: string
}

export const entry = (
  id: string,
  itemId: string,
  status: string,
  over: {
    source?: string
    name?: string
    level?: string
    supplement?: boolean
    refusal?: Refusal
    capabilities?: Record<'edit' | 'submit' | 'withdraw' | 'appeal' | 'abandon', Availability>
  } = {},
) => ({
  id,
  batchId: BATCH_ID,
  itemId,
  participantId: PARTICIPANT_ID,
  status,
  source: over.source ?? 'self',
  currentRevision: {
    id: `${id}-rev`,
    revisionNo: 1,
    itemRevisionId: `${itemId}-rev`,
    payload: { name: over.name ?? `${id} 名称`, level: over.level ?? '校级' },
    note: null,
    source: over.source ?? 'self',
    actorId: PARTICIPANT_ID,
    subjectId: PARTICIPANT_ID,
    attachments: [],
    createdAt: '2026-03-02T00:00:00.000Z',
  },
  currentReviewInstanceId: null,
  reviseBy: null,
  createdAt: '2026-03-02T00:00:00.000Z',
  supplement:
    over.supplement === true
      ? {
          requestId: `${id}-ask`,
          instanceId: `${id}-round`,
          requestNo: 1,
          instructions: '请补充证明',
          requirements: [],
          requestedByName: null,
          requestedAt: '2026-03-03T00:00:00.000Z',
          dueAt: null,
        }
      : null,
  refusal: over.refusal ?? null,
  openRound: null,
  recognition:
    status === 'approved'
      ? {
          id: `${id}-rec`,
          source: over.source === 'record' ? 'record' : 'review',
          entryRevisionId: `${id}-rev`,
          fields: [],
          values: {},
          createdAt: '2026-03-10T02:00:00.000Z',
          actorName: null,
          byPanel: false,
        }
      : null,
  capabilities: over.capabilities ?? {
    edit: hidden,
    submit: hidden,
    withdraw: hidden,
    appeal: hidden,
    abandon: hidden,
  },
})

export const counted = (entryId: string, itemId: string, value: string, label = 'label') => ({
  lineId: `entry:${entryId}`,
  kind: 'entry' as const,
  label,
  value,
  itemId,
  provenance: { entryId },
})

export const PAPER = 'paper'

/**
 * The one paper a batch is (§32.61), over the groups given: they become the
 * parts inside it, and the paper's figures are the account's own.
 */
export const onPaper = <Round extends { result: { total: string; groups: Group[] } }>(
  round: Round,
  cap: string | null = '100.00',
): Round => ({
  ...round,
  result: {
    ...round.result,
    groups: [
      ...round.result.groups.map((one) => ({
        ...one,
        parentGroupId: one.parentGroupId ?? PAPER,
        depth: one.depth + 1,
      })),
      {
        groupId: PAPER,
        parentGroupId: null,
        depth: 0,
        name: '综合素质测评',
        itemsTotal: '0.00',
        childrenTotal: round.result.total,
        raw: round.result.total,
        final: round.result.total,
        cap,
        floor: null,
      },
    ],
  },
})

// The shape the design is drawn on: five parts on the paper, groups inside
// groups, a limit that bites twice over, a question with dozens of claims,
// records the office made, one it took back, and a deduction.
const volunteering = Array.from({ length: 78 }, (_, index) => `vol-${String(index)}`)
export const normal = () => onPaper(flatNormal())
const flatNormal = () => {
  const groups: Group[] = [
    group('g1', '思想品德', { final: '0.00', cap: '10.00' }),
    group('g21', '学术与科研', { final: '18.00', cap: '25.00', parent: 'g2' }),
    group('g22', '课程学习', { final: '9.50', cap: '20.00', parent: 'g2' }),
    {
      ...group('g2', '学业与科研', { final: '27.50', cap: '45.00' }),
      itemsTotal: '0.00',
      childrenTotal: '27.50',
    },
    group('g31', '志愿服务', { final: '12.00', raw: '78.00', cap: '12.00', parent: 'g3' }),
    group('g32', '社会实践', { final: '12.00', cap: '12.00', parent: 'g3' }),
    {
      ...group('g3', '实践与志愿', { final: '20.00', raw: '24.00', cap: '20.00' }),
      itemsTotal: '0.00',
      childrenTotal: '24.00',
    },
    group('g4', '综合表现', { final: '4.00', cap: '25.00' }),
    group('g5', '纪律扣分', { final: '-2.00' }),
  ]
  const items = [
    item('q1', 'g1', '思想政治表现', { channels: ['administrative'] }),
    item('q2', 'g1', '集体活动参与', { each: '1' }),
    item('q3', 'g21', '学术竞赛获奖', { each: '6' }),
    item('q4', 'g21', '科研论文与专利', { each: '8' }),
    item('q6', 'g22', '学业基础分', { channels: ['administrative'] }),
    item('q7', 'g31', '志愿服务时长', { each: '1' }),
    item('q8', 'g32', '社会实践', { each: '3' }),
    item('q9', 'g4', '文体竞赛获奖', { each: '4' }),
    item('q11', 'g4', '校级荣誉称号', { itemType: 'constant', each: '2', channels: [] }),
    item('q13', 'g4', '学生干部任职（旧）', { status: 'voided' }),
    item('q10', 'g4', '创新创业训练', { each: '5' }),
    item('q14', 'g4', '体测加分', { channels: ['administrative'] }),
    item('q15', 'g5', '违纪扣分', { channels: ['administrative'], each: '-2' }),
    item('q16', 'g5', '宿舍卫生扣分', { channels: ['administrative'], each: '-1' }),
  ]
  const entries = [
    ...['a', 'b', 'c'].map((key) => entry(`q3-${key}`, 'q3', 'approved', { name: `竞赛${key}` })),
    ...['d', 'e', 'f', 'g'].map((key) => entry(`q3-${key}`, 'q3', 'in_review')),
    entry('q3-h', 'q3', 'needs_revision'),
    entry('q4-a', 'q4', 'in_review'),
    entry('q4-b', 'q4', 'in_review'),
    entry('q6-a', 'q6', 'approved', { source: 'record', name: '课程加权平均分 95.02', level: '' }),
    ...volunteering.map((id) =>
      entry(id, 'q7', 'approved', { name: '社区养老院陪护', level: '4 小时' }),
    ),
    ...['x', 'y', 'z'].map((key) => entry(`q7-${key}`, 'q7', 'in_review')),
    entry('q7-ask', 'q7', 'in_review', { supplement: true }),
    ...['a', 'b', 'c', 'd'].map((key) =>
      entry(`q8-${key}`, 'q8', 'approved', { name: `调研${key}` }),
    ),
    entry('q9-a', 'q9', 'draft'),
    // one refused, one its owner gave up after submitting it
    entry('q10-a', 'q10', 'rejected'),
    entry('q10-b', 'q10', 'voided'),
    entry('q14-a', 'q14', 'approved', { source: 'record', name: '体质健康测试良好', level: '' }),
    entry('q15-a', 'q15', 'approved', { source: 'record', name: '校级通报批评', level: '' }),
    entry('q16-a', 'q16', 'voided', { source: 'record', name: '宿舍检查不合格', level: '' }),
  ]
  const lines = [
    ...['a', 'b', 'c'].map((key) => counted(`q3-${key}`, 'q3', '6.00')),
    counted('q6-a', 'q6', '9.50'),
    ...volunteering.map((id) => counted(id, 'q7', '1.00')),
    {
      lineId: 'grp:g31:cap',
      kind: 'group-adjustment' as const,
      label: '志愿服务',
      value: '-66.00',
    },
    ...['a', 'b', 'c', 'd'].map((key) => counted(`q8-${key}`, 'q8', '3.00')),
    {
      lineId: 'grp:g3:cap',
      kind: 'group-adjustment' as const,
      label: '实践与志愿',
      value: '-4.00',
    },
    {
      lineId: 'derived:q11',
      kind: 'derived' as const,
      label: '校级荣誉称号',
      value: '2.00',
      itemId: 'q11',
    },
    {
      lineId: 'item:q13:voided',
      kind: 'item-voided' as const,
      label: '学生干部任职（旧）',
      value: '0.00',
      itemId: 'q13',
    },
    ...['q10-a', 'q10-b'].map((entryId) => ({
      lineId: `entry:${entryId}`,
      kind: 'excluded-evidence' as const,
      label: '创新创业训练',
      value: '0.00',
      itemId: 'q10',
      provenance: { entryId },
    })),
    counted('q14-a', 'q14', '2.00'),
    counted('q15-a', 'q15', '-2.00'),
    {
      lineId: 'entry:q16-a',
      kind: 'excluded-evidence' as const,
      label: '宿舍卫生扣分',
      value: '0.00',
      itemId: 'q16',
      revoked: true,
      provenance: { entryId: 'q16-a' },
    },
  ]
  return {
    result: { mode: 'provisional' as const, total: '49.50', groups, lines },
    items,
    entries,
  }
}

export type Paper = ReturnType<typeof normal>

export const screen = (
  paper: Paper,
  over: Record<string, unknown> = {},
  locale: 'zh-CN' | 'en-US' = 'zh-CN',
) =>
  renderScreen({
    locale,
    client: fakeClient({
      app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
      assessment: {
        getBatch: () => Effect.succeed({ batch }),
        getTimeline: () => Effect.succeed({ timeline: [] }),
        getMyResult: () => Effect.succeed(paper.result),
        listMyCourses: () => Effect.succeed({ courses: [] }),
        getMyOverview: () => Effect.succeed({ participant: null, reviewer: null }),
        listMyActivity: () => Effect.succeed({ items: [], nextCursor: null }),
        // what a claim's drawer reads beside it
        getEntryHistory: () => Effect.succeed({ revisions: [], events: [], rounds: [] }),
        listItems: () => Effect.succeed({ items: paper.items, capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: paper.entries,
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        ...over,
      },
    }),
    routes: [
      {
        path: '/assessment/batches/:batchId/my-result',
        // the shell's own scroller, which is what the bands and the
        // outline hold to
        element: (
          <div data-testid="scroller" style={{ height: '100dvh', overflowY: 'auto' }}>
            <LedgerPage />
          </div>
        ),
      },
      {
        path: '/assessment/batches/:batchId/my-entries',
        element: <p data-testid="entries-page" />,
      },
    ],
    route: `/assessment/batches/${BATCH_ID}/my-result`,
  })

export const scroller = () => page.getByTestId('scroller').element() as HTMLElement
export const sectionOf = (groupId: string) =>
  document.querySelector<HTMLElement>(`[data-testid="ledger-group"][data-group="${groupId}"]`)!
export const itemRow = (itemId: string) =>
  document.querySelector<HTMLElement>(`[data-testid="ledger-item"][data-item="${itemId}"]`)!
export const bandOf = (groupId: string) => sectionOf(groupId).firstElementChild as HTMLElement
