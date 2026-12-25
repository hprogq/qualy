import { Effect } from 'effect'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'
import WorkspaceShell from '@qualy/plugin-layout-default/client/WorkspaceShell'
import MyEntriesPage from '../../src/client/entry/MyEntriesPage.tsx'
import { emptyManifest, fakeClient, renderScreen } from './screen.tsx'

// The entries workspace as a reader moves through it: the structure down
// one side, one question or section opened beside it, and the claims under
// that question read a page at a time. Every width has its own shape - three
// columns at a desk, two on a tablet with the requirements in a sheet, and
// on a phone the structure first and one question after it - so each case
// names the window it is about.

export const BATCH_ID = '11111111-1111-4111-8111-111111111111'
const ENTRIES_PATH = '/assessment/batches/:batchId/my-entries'
export const PARTICIPANT_ID = '44444444-4444-4444-8444-444444444444'
export const ROOT = '70000000-7777-4777-8777-777777777770'
export const BAND_A = '70000000-7777-4777-8777-777777777771'
export const BAND_B = '70000000-7777-4777-8777-777777777772'
export const SUB_B = '70000000-7777-4777-8777-777777777773'
export const DEEP_B = '70000000-7777-4777-8777-777777777774'
export const itemId = (n: number) =>
  `20000000-2222-4222-8222-2222222222${String(n).padStart(2, '0')}`
export const TAIL = itemId(9)
export const entryId = (n: number) =>
  `e0000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`

export const question = (
  n: number,
  title: string,
  group: string,
  over: Record<string, unknown> = {},
  revision: Record<string, unknown> = {},
) => ({
  id: itemId(n),
  batchId: BATCH_ID,
  itemType: 'evidence' as const,
  title,
  scoreGroupId: group,
  maxEntries: 3,
  sortOrder: n,
  status: 'active' as const,
  voidReason: null,
  currentRevision: {
    id: `30000000-3333-4333-8333-3333333333${String(n).padStart(2, '0')}`,
    revisionNo: 1,
    entryChannels: ['participant'] as const,
    formConfig: { fields: [{ key: 'summary', type: 'text', label: '事项说明', required: true }] },
    scoringConfig: { calculator: { config: { value: '1.00' } } },
    reviewPolicy: { normal: { stages: [{ id: 's1', label: '班委初审' }] } },
    displayConfig: { description: '按学校规定提交材料', basis: '第七条 按实际参加次数计分。' },
    reason: null,
    createdAt: '2026-03-01T00:00:00.000Z',
    ...revision,
  },
  createdAt: '2026-03-01T00:00:00.000Z',
  ...over,
})

/** a question the office records, scored by one figure the record carries */
export const recorded = (n: number, title: string, fields: readonly unknown[]) =>
  question(
    n,
    title,
    BAND_B,
    { itemType: 'evidence', maxEntries: 1 },
    {
      entryChannels: ['administrative'],
      formConfig: { fields },
      scoringConfig: {},
      reviewPolicy: null,
    },
  )

export const hidden = { state: 'hidden' as const, reason: null }

export const claim = (
  n: number,
  item: string,
  status: 'draft' | 'in_review' | 'needs_revision' | 'approved' | 'rejected' | 'voided',
  over: Record<string, unknown> = {},
) => ({
  id: entryId(n),
  batchId: BATCH_ID,
  itemId: item,
  participantId: PARTICIPANT_ID,
  status,
  source: 'self' as const,
  currentRevision: {
    id: `50000000-5555-4555-8555-5555555555${String(n).padStart(2, '0')}`,
    revisionNo: 1,
    itemRevisionId: 'r',
    payload: { summary: `活动 ${String(n)} 号` },
    note: null,
    source: 'self',
    actorId: PARTICIPANT_ID,
    subjectId: PARTICIPANT_ID,
    attachments: [],
    // older claims first, so "latest first" puts the highest number on top
    createdAt: new Date(Date.UTC(2026, 3, 1, 0, n)).toISOString(),
  },
  currentReviewInstanceId: null,
  reviseBy: null,
  createdAt: new Date(Date.UTC(2026, 3, 1, 0, n)).toISOString(),
  supplement: null,
  refusal: null,
  openRound: null,
  recognition: null,
  capabilities: { edit: hidden, submit: hidden, withdraw: hidden, appeal: hidden, abandon: hidden },
  ...over,
})

export const group = (
  id: string,
  parentGroupId: string | null,
  name: string,
  sortOrder: number,
) => ({
  id,
  parentGroupId,
  name,
  cap: id === DEEP_B ? null : '20.00',
  floor: null,
  sortOrder,
  itemCount: 0,
})

/**
 * The browser's own back key, which a router held in memory has no button
 * for. Out of the layout, pressed from the test through the DOM.
 */
function BackKey() {
  const navigate = useNavigate()
  return (
    <button type="button" hidden data-testid="history-back" onClick={() => void navigate(-1)}>
      back
    </button>
  )
}

/**
 * The page the reader came from, one press of the back key behind the
 * workspace: with a way to its structure, and a link straight to question 2.
 */
function Elsewhere() {
  const navigate = useNavigate()
  const entries = `/assessment/batches/${BATCH_ID}/my-entries`
  return (
    <>
      <button type="button" data-testid="to-entries" onClick={() => void navigate(entries)}>
        entries
      </button>
      <button
        type="button"
        data-testid="to-question"
        onClick={() => void navigate(`${entries}?open=${itemId(2)}`)}
      >
        question
      </button>
    </>
  )
}

export const workspace = ({
  route,
  items = [
    ...Array.from({ length: 8 }, (_, i) => question(i + 1, `品德题目 ${String(i + 1)}`, BAND_A)),
    question(9, '学科竞赛获奖', DEEP_B, { maxEntries: null }),
  ],
  entries = [],
  lines = [],
  groups = [
    group(ROOT, null, '综合素质测评', 0),
    group(BAND_A, ROOT, '品德行为表现', 0),
    group(BAND_B, ROOT, '学业发展', 1),
    group(SUB_B, BAND_B, '学科竞赛', 0),
    group(DEEP_B, SUB_B, '竞赛奖项', 0),
  ],
  stubs = {},
  locale = 'zh-CN',
  storage = {},
  around = (screen) => screen,
  inShell = false,
}: {
  route: string
  items?: readonly unknown[]
  entries?: readonly unknown[]
  lines?: readonly unknown[]
  groups?: readonly unknown[]
  /** any read or write the case needs answered its own way */
  stubs?: Record<string, unknown>
  /** the reader's language, where a case is about how long its words run */
  locale?: 'zh-CN' | 'en-US'
  /** what this browser already keeps from an earlier visit */
  storage?: Record<string, string>
  /** what the shell puts around the page, where a case is about the two */
  around?: (screen: ReactNode) => ReactNode
  inShell?: boolean
}) =>
  renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [
              {
                id: 'assessment/batch-my-entries',
                path: ENTRIES_PATH,
                layout: 'admin',
              },
            ],
            collections: {
              'workspace-shell/navigation': [
                {
                  id: 'assessment/batch-my-entries/rail',
                  label: '我的申报',
                  target: {
                    kind: 'page',
                    pageId: 'assessment/batch-my-entries',
                    path: ENTRIES_PATH,
                  },
                  order: 10,
                },
              ],
            },
          }),
      },
      assessment: {
        getBatch: () =>
          Effect.succeed({
            batch: {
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
            },
          }),
        listItems: () => Effect.succeed({ items, capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries,
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        listAwaitingSupplements: () => Effect.succeed({ items: [], nextCursor: null }),
        listScoreGroups: () =>
          Effect.succeed({ groups, version: 1, capabilities: { canManage: false } }),
        getMyResult: () =>
          Effect.succeed({ mode: 'provisional', total: '0.00', groups: [], lines }),
        getEntryHistory: () => Effect.succeed({ revisions: [], events: [], rounds: [] }),
        ...stubs,
      },
    }),
    route,
    locale,
    storage,
    routes: [
      inShell
        ? {
            element: <WorkspaceShell />,
            children: [{ path: ENTRIES_PATH, element: around(<MyEntriesPage />) }],
          }
        : {
            path: ENTRIES_PATH,
            // the shell the page is built for: a window-high frame whose main
            // column scrolls, not a document that grows
            element: (
              <div
                style={{
                  display: 'flex',
                  height: '100dvh',
                  flexDirection: 'column',
                  overflow: 'hidden',
                }}
              >
                <main
                  data-testid="page-scroller"
                  style={{
                    display: 'flex',
                    minHeight: 0,
                    flex: '1 1 0%',
                    flexDirection: 'column',
                    overflowY: 'auto',
                  }}
                >
                  {around(<MyEntriesPage />)}
                </main>
                <BackKey />
              </div>
            ),
          },
      { path: '/elsewhere', element: <Elsewhere /> },
    ] as never,
  })

export const base = `/assessment/batches/${BATCH_ID}/my-entries`
export const openItem = () =>
  document.querySelector('[data-testid="item-pane"]')?.getAttribute('data-item') ?? null
export const rows = () => [...document.querySelectorAll('[data-testid="claim-row"]')]
export const railRow = (n: number) =>
  document.querySelector(`[data-rail-row="${itemId(n)}"]`) as HTMLElement
