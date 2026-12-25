import { Effect } from 'effect'
import ReviewInboxPage from '../../src/client/review/ReviewInboxPage.tsx'
import { reviewClient } from './review-client.tsx'
import { emptyManifest, renderScreen } from './screen.tsx'

// The review desk and its queue, on stand-ins for the api.

// The only suite that needs the real stylesheet: what it asserts is which
// parts a width shows, and without the sheet every breakpoint is the same
// screen. Test files run in their own frame, so this stays here.

// The workbench at the widths it is actually used at.
//
// Three columns is what it is on a desk. On a tablet the terms lose their
// column and become a layer; on a phone the columns become one page with a
// strip that says where in it the reader is; and where the pointer is a
// thumb, sending is a press held down rather than a tap. Each of those is a
// different screen built from the same parts, and none of them is exercised
// by a test that only ever runs at one width.

export const BATCH_ID = '11111111-1111-4111-8111-111111111111'
export const ITEM_ID = '22222222-2222-4222-8222-222222222222'
export const ENTRY_ID = '33333333-3333-4333-8333-333333333333'
export const PARTICIPANT_ID = '44444444-4444-4444-8444-444444444444'
export const INSTANCE_ID = '55555555-5555-4555-8555-555555555555'

/** what the runner gives every other suite, so this one hands it back */
export const DEFAULT_VIEWPORT = { width: 414, height: 896 }

export const PAGES = [
  { id: 'assessment/batch-reviews', path: '/assessment/batches/:batchId/reviews' },
  { id: 'assessment/review-instance', path: '/assessment/batches/:batchId/reviews/:instanceId' },
].map((entry) => ({ ...entry, layout: 'admin' }))

export const batch = () => ({
  id: BATCH_ID,
  name: '2026 春季综测',
  descriptionMd: null,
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
  },
  participantCount: 12,
  materialRange: { start: '2026-03-01', end: '2026-09-01' },
  timezone: 'Asia/Shanghai',
  status: 'active',
  configRevision: 1,
  currentPhaseId: null,
  currentPhaseName: '填报期',
  createdAt: '2026-02-01T00:00:00.000Z',
})

export const review = {
  id: INSTANCE_ID,
  state: 'active' as const,
  outcome: null,
  roundNo: 1,
  entryId: ENTRY_ID,
  batchId: BATCH_ID,
  itemId: ITEM_ID,
  itemTitle: '学科竞赛获奖',
  participantName: '周予安',
  businessNo: '2023011047',
  unitName: '软件2023级2班',
  unitPath: ['示例大学', '软件学院', '软件2023级2班'],
  submittedAt: '2026-03-03T00:00:00.000Z',
  completedAt: null,
  revision: {
    revisionNo: 1,
    payload: { name: '中国机器人大赛', note: '团队赛，本人为队长。'.repeat(20) },
    note: null,
    attachments: [],
  },
  form: {
    itemType: 'evidence',
    formConfig: {
      fields: [
        { key: 'name', type: 'text', label: '竞赛名称' },
        { key: 'note', type: 'text', label: '说明' },
      ],
    },
  },
  chain: {
    route: 'normal' as const,
    stageId: 'class',
    normal: [
      {
        id: 'class',
        index: 0,
        label: null,
        nodeName: '软件2023级2班',
        roleNames: ['审核员'],
        reviewers: ['张老师'],
        skipped: null,
        opinions: null,
      },
    ],
    escalation: [],
  },
  context: {
    basis: '第十二条 市级以上竞赛获奖的，按级别计分。',
    worth: {
      each: '3.00',
      maxEntries: 3,
      groupName: '学业加分',
      groupCap: '75.00',
      materialRange: { start: '2026-01-01', end: '2026-06-30' },
    },
    siblings: [],
    previous: null,
  },
  events: [
    {
      kind: 'submitted',
      actorId: PARTICIPANT_ID,
      actorName: '周予安',
      reason: null,
      comment: null,
      suggestedPayload: null,
      at: '2026-03-03T00:00:00.000Z',
    },
  ],
  supplements: [],
  actions: {
    approve: { state: 'available' as const, reason: null },
    reject: { state: 'available' as const, reason: null },
    escalate: { state: 'blocked' as const, reason: 'no-route' },
    supplement: { state: 'available' as const, reason: null },
    // a normal-route round: a rejection here goes back to whoever filed
    rejectionReturns: true,
    approvalConcludes: true,
  },
  recognitionForm: null,
  capabilities: {
    canDecide: true,
    canCancelSupplement: false,
    canAnswerSupplement: false,
  },
}

export const inboxRow = (over: Record<string, unknown> = {}) => ({
  instanceId: INSTANCE_ID,
  entryId: ENTRY_ID,
  batchId: BATCH_ID,
  batchName: '2026 春季综测',
  itemId: ITEM_ID,
  itemTitle: '学科竞赛获奖',
  participantName: '周予安',
  businessNo: '2023011047',
  unitId: null,
  unitName: '软件2023级2班',
  roundNo: 1,
  route: 'normal' as const,
  values: [{ label: '竞赛名称', value: '中国机器人大赛', files: null }],
  attachmentCount: 0,
  submittedAt: '2026-03-03T00:00:00.000Z',
  ...over,
})

export const queue = (inbox?: Record<string, unknown>, search = '') =>
  renderScreen({
    client: reviewClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            viewer: 'authenticated' as const,
            identity: 'test-reader',
            pages: PAGES,
          }),
      },
      assessment: {
        getBatch: () => Effect.succeed({ batch: batch() }),
        listReviewInbox: () =>
          Effect.succeed(
            inbox ?? {
              items: [inboxRow(), inboxRow({ instanceId: '99999999-9999-4999-8999-999999999999' })],
              nextCursor: null,
              handledToday: 0,
              judging: true,
            },
          ),
        listAwaitingSupplements: () => Effect.succeed({ items: [], nextCursor: null }),
      },
    }),
    routes: [
      { path: '/assessment/batches/:batchId/reviews', element: <ReviewInboxPage /> },
    ] as never,
    route: `/assessment/batches/${BATCH_ID}/reviews${search}`,
  })
