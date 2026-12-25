// The staff account, as somebody uses it: find a person, read why their
// total is what it is, follow a number back to the filing that earned it,
// and send that filing back for revision.
//
// What a service test cannot see is all of it: that opening a person is a
// level down inside one page rather than a journey to another, that the
// address remembers who is open so a reload lands there, that the browser's
// own back button is the way out, and that a number is a way in to the claim
// behind it.

export const BATCH_ID = '11111111-1111-4111-8111-111111111111'
export const PARTICIPANT_ID = '22222222-2222-4222-8222-222222222222'
export const ITEM_ID = '44444444-4444-4444-8444-444444444444'
export const ENTRY_ID = '55555555-5555-4555-8555-555555555555'
export const GROUP_ID = '66666666-6666-4666-8666-666666666666'
export const REVISION_ID = '77777777-7777-4777-8777-777777777777'

export const batch = {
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
  },
  participantCount: 2,
  materialRange: { start: '2026-03-01', end: '2026-09-01' },
  timezone: 'Asia/Shanghai',
  status: 'active',
  configRevision: 0,
  currentPhaseId: null,
  currentPhaseName: null,
  createdAt: '2026-02-01T00:00:00.000Z',
}

export const participant = (over: Record<string, unknown> = {}) => ({
  id: PARTICIPANT_ID,
  userId: '88888888-8888-4888-8888-888888888888',
  displayName: '郭航旗',
  businessNo: '2023123456',
  userTypeId: '99999999-9999-4999-8999-999999999999',
  anchorNodeId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  anchorPath: 'root.a.a1',
  anchorLineage: [],
  status: 'active' as const,
  includedAt: '2026-02-02T00:00:00.000Z',
  excludedAt: null,
  placement: 'current' as const,
  ...over,
})

export const item = {
  id: ITEM_ID,
  batchId: BATCH_ID,
  itemType: 'evidence',
  title: 'CET-6',
  scoreGroupId: GROUP_ID,
  sortOrder: 0,
  status: 'active',
  maxEntries: 1,
  currentRevision: {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    revisionNo: 1,
    entryChannels: ['participant'],
    formConfig: { files: {} },
    scoringConfig: null,
    reviewPolicy: null,
    createdAt: '2026-02-03T00:00:00.000Z',
  },
}

export const account = {
  mode: 'provisional' as const,
  total: '1.00',
  groups: [
    {
      groupId: GROUP_ID,
      parentGroupId: null,
      depth: 0,
      name: '语言能力',
      itemsTotal: '1.00',
      childrenTotal: '0.00',
      raw: '1.00',
      final: '1.00',
      cap: '5.00',
      floor: null,
    },
  ],
  lines: [
    {
      lineId: `itm:${ITEM_ID}`,
      kind: 'entry' as const,
      label: 'CET-6',
      value: '1.00',
      itemId: ITEM_ID,
      provenance: { entryId: ENTRY_ID, entryRevisionId: REVISION_ID },
    },
  ],
}

export const PAGES = [
  { id: 'assessment/batch-results', path: '/assessment/batches/:batchId/results', layout: 'admin' },
]

export interface Request {
  params?: Record<string, string>
  payload?: Record<string, unknown>
  query?: Record<string, string>
}
