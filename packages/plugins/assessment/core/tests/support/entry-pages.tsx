import { Effect } from 'effect'
import type { assessmentApi } from '@qualy/plugin-assessment/client/api'
import type { ApiResult, ClientOf } from '@qualy/web-runtime/api'
import { reviewClient } from './review-client.tsx'
import { emptyManifest, renderScreen } from './screen.tsx'

// The entry workflow as a person drives it: filing a claim on a question,
// following what a reviewer did to it, judging one from the queue, and
// reading one's own standing. Every case runs the real screens over a
// stubbed wire and asserts by role and label, the way a person would look.

type BatchDto = ApiResult<typeof assessmentApi, 'assessment', 'getBatch'>['batch']
type ItemDto = ApiResult<typeof assessmentApi, 'assessment', 'listItems'>['items'][number]
type EntryDto = ApiResult<typeof assessmentApi, 'assessment', 'listMyEntries'>['entries'][number]

type Clients = ClientOf<typeof assessmentApi>
type Stubs = Partial<Record<keyof Clients['assessment'], (...args: never[]) => unknown>>

export const BATCH_ID = '11111111-1111-4111-8111-111111111111'
export const ITEM_ID = '22222222-2222-4222-8222-222222222222'
export const ENTRY_ID = '33333333-3333-4333-8333-333333333333'
export const PARTICIPANT_ID = '44444444-4444-4444-8444-444444444444'
export const INSTANCE_ID = '55555555-5555-4555-8555-555555555555'
export const REVISION_ID = '66666666-6666-4666-8666-666666666666'
export const GROUP_ID = '77777777-7777-4777-8777-777777777777'
export const REQUEST_ID = '88888888-8888-4888-8888-888888888888'
export const ITEM2_ID = '99999999-8888-4888-8888-888888888888'
export const ITEM3_ID = '99999999-7777-4777-8777-777777777777'

const PAGES = [
  { id: 'assessment/batch-my-entries', path: '/assessment/batches/:batchId/my-entries' },
  { id: 'assessment/batch-overview', path: '/assessment/batches/:batchId' },
  { id: 'assessment/batch-reviews', path: '/assessment/batches/:batchId/reviews' },
  {
    id: 'assessment/review-instance',
    path: '/assessment/batches/:batchId/reviews/:instanceId',
  },
  { id: 'assessment/batch-my-result', path: '/assessment/batches/:batchId/my-result' },
].map((entry) => ({ ...entry, layout: 'admin' }))

export const batch = (): BatchDto => ({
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

export const item = (over: Partial<ItemDto> = {}): ItemDto => ({
  id: ITEM_ID,
  batchId: BATCH_ID,
  itemType: 'evidence',
  title: '退役复学',
  scoreGroupId: GROUP_ID,
  maxEntries: 1,
  sortOrder: 0,
  status: 'active',
  voidReason: null,
  currentRevision: {
    id: REVISION_ID,
    revisionNo: 1,
    entryChannels: ['participant'],
    formConfig: {
      fields: [{ key: 'summary', type: 'text', label: '事项说明', required: true }],
    },
    scoringConfig: {},
    reviewPolicy: {},
    displayConfig: null,
    reason: null,
    createdAt: '2026-03-01T00:00:00.000Z',
  },
  createdAt: '2026-03-01T00:00:00.000Z',
  ...over,
})

export const entry = (over: Partial<EntryDto> = {}): EntryDto => ({
  id: ENTRY_ID,
  batchId: BATCH_ID,
  itemId: ITEM_ID,
  participantId: PARTICIPANT_ID,
  status: 'draft',
  source: 'self',
  currentRevision: {
    id: REVISION_ID,
    revisionNo: 1,
    itemRevisionId: REVISION_ID,
    payload: { summary: '2024 年入伍，2026 年退役复学' },
    note: null,
    source: 'self',
    actorId: PARTICIPANT_ID,
    subjectId: PARTICIPANT_ID,
    attachments: [],
    createdAt: '2026-03-02T00:00:00.000Z',
  },
  currentReviewInstanceId: null,
  reviseBy: null,
  createdAt: '2026-03-02T00:00:00.000Z',
  supplement: null,
  refusal: null,
  openRound: null,
  recognition: null,
  capabilities: {
    edit: { state: 'available' as const, reason: null },
    submit: { state: 'available' as const, reason: null },
    withdraw: { state: 'hidden' as const, reason: null },
    appeal: { state: 'hidden' as const, reason: null },
    abandon: { state: 'available' as const, reason: null },
  },
  ...over,
})

/** the reads every batch screen makes before it draws anything */
const ambient = {
  getBatch: () => Effect.succeed({ batch: batch() }),
  // the result page reads the filings for its counts; empty unless a case
  // says otherwise
  listMyEntries: () =>
    Effect.succeed({
      participantId: PARTICIPANT_ID,
      entries: [],
      nextCursor: null,
      attention: { unreadEntryIds: [] },
    }),
  // the queue's other half; empty unless a case says otherwise
  listAwaitingSupplements: () => Effect.succeed({ items: [], nextCursor: null }),
  getEntryHistory: () => Effect.succeed({ entry: entry(), revisions: [], events: [], rounds: [] }),
  listScoreGroups: () =>
    Effect.succeed({
      groups: [
        {
          id: GROUP_ID,
          parentGroupId: null,
          name: '文体活动',
          cap: '10.00',
          floor: null,
          sortOrder: 0,
          itemCount: 1,
        },
      ],
      version: 1,
      capabilities: { canManage: false },
    }),
  getMyResult: () =>
    Effect.succeed({
      mode: 'provisional' as const,
      total: '0.00',
      groups: [],
      lines: [],
    }),
}

export const screen = (
  stubs: Stubs,
  route: string,
  elements: { path: string; element: unknown }[],
) =>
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
      assessment: { ...ambient, ...stubs },
    }),
    routes: elements as never,
    route,
  })
