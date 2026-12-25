import { Effect } from 'effect'
import { lazy } from 'react'
import { page } from 'vitest/browser'
import ParticipantResultsPage from '../../src/client/result/ParticipantResultsPage.tsx'
import { emptyManifest, fakeClient, renderScreen } from './screen.tsx'

// The roster as the results page walks it: by page number, narrowed and
// ordered by the server, each row saying what that person's claims wait on
// and what they currently have, and the unit tree and the roster's own doors
// drawn from this round's endpoints - so a reader who may run or re-determine
// the round but not browse the directory is not handed a blank column and a
// dialog that can see nobody.

const OrgNodePickerView = lazy(() => import('@qualy/plugin-auth/client/iam/OrgNodePickerView'))
const PeoplePickerView = lazy(() => import('@qualy/plugin-auth/client/iam/PeoplePickerView'))

export const BATCH_ID = '11111111-1111-4111-8111-111111111111'
export const COLLEGE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'
export const CLASS_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02'
export const TYPE = '99999999-9999-4999-8999-999999999999'

export const id = (n: number) => `22222222-2222-4222-8222-${String(n).padStart(12, '0')}`

export const NONE = { inReview: 0, toSupplement: 0, reconsidering: 0, toRevise: 0, blocked: 0 }

export const person = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(n),
  userId: `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`,
  displayName: `参评人${n}`,
  businessNo: `2023${String(n).padStart(4, '0')}`,
  userTypeId: TYPE,
  anchorNodeId: CLASS_A,
  anchorPath: 'root.a.a1',
  anchorLineage: [
    { nodeId: CLASS_A, nodeTypeId: 'class' },
    { nodeId: COLLEGE, nodeTypeId: 'college' },
  ],
  status: 'active' as const,
  includedAt: '2026-02-02T00:00:00.000Z',
  excludedAt: null,
  placement: 'current' as const,
  filings: NONE,
  ...over,
})

export const batch = (over: Record<string, unknown> = {}) => ({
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
  participantCount: 45,
  materialRange: { start: '2026-03-01', end: '2026-09-01' },
  timezone: 'Asia/Shanghai',
  status: 'active',
  configRevision: 0,
  currentPhaseId: null,
  currentPhaseName: null,
  createdAt: '2026-02-01T00:00:00.000Z',
  ...over,
})

export interface Request {
  params?: Record<string, string>
  payload?: Record<string, unknown>
  query?: Record<string, unknown>
}

/** forty-five people, twenty to a page, as the server pages them */
export const EVERYONE = Array.from({ length: 45 }, (_, index) => person(index + 1))

export const pageOf = (request: Request, people = EVERYONE) => {
  const size = Number(request.query?.['limit'] ?? 20)
  const last = Math.max(1, Math.ceil(people.length / size))
  const at = Math.min(Number(request.query?.['page'] ?? 1), last)
  return Effect.succeed({
    items: people.slice((at - 1) * size, at * size),
    total: people.length,
    page: at,
    pageSize: size,
  })
}

export const idsOf = (request: Request) =>
  [request.query?.['participantIds'] ?? []].flat() as string[]

const PAGES = [
  { id: 'assessment/batch-results', path: '/assessment/batches/:batchId/results', layout: 'admin' },
]

export const open = (
  stubs: Record<string, unknown> = {},
  route = `/assessment/batches/${BATCH_ID}/results`,
  /** the width the shell leaves the page, where a test stands in for the shell */
  width?: number,
  locale: 'zh-CN' | 'en-US' = 'zh-CN',
  /** what this browser already keeps */
  layoutPreferences: {
    'assessment-roster-tree-width'?: number
    'assessment-roster-tree-folded'?: boolean
  } = {},
  scrolling: false | number = false,
) =>
  renderScreen({
    locale,
    layoutPreferences,
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: PAGES,
            // the drawings belong to iam and arrive through the surfaces it
            // contributes to, as in the application: the ones a screen fills
            // with its own population, which ask for no permission
            slots: {
              'iam/org-node-picker-view': [{ id: 'auth/org-node-picker-view', order: 0 }],
              'iam/people-picker-view': [{ id: 'auth/people-picker-view', order: 0 }],
            },
          }),
      },
      assessment: {
        getBatch: () => Effect.succeed({ batch: batch() }),
        listParticipantAccounts: (request: Request) => pageOf(request),
        listParticipantScores: (request: Request) =>
          Effect.succeed({
            scores: idsOf(request).map((participantId) => ({
              participantId,
              state: 'scored' as const,
              total: '80.00',
              reason: null,
            })),
          }),
        listRosterUnits: () =>
          Effect.succeed({
            units: [
              { id: COLLEGE, name: '软件学院', parentId: null },
              { id: CLASS_A, name: '软件 2301 班', parentId: COLLEGE },
            ],
          }),
        listParticipantPlacements: () =>
          Effect.succeed({ items: [], nextCursor: null, changedTotal: 0, unavailableTotal: 0 }),
        reviewAlerts: () =>
          Effect.succeed({
            groups: [],
            blocked: { groupPage: 1, groupTotal: 0, pageSize: 20, waiting: 0, units: 0 },
            unreachable: { routes: [], cannotSubmit: 0, cannotAppeal: 0 },
          }),
        listScopeOptions: () =>
          Effect.succeed({
            nodes: [
              { id: COLLEGE, name: '软件学院', parentId: null, depth: 0, orgTypeId: 'college' },
              { id: CLASS_A, name: '软件 2301 班', parentId: COLLEGE, depth: 1, orgTypeId: 'c' },
            ],
          }),
        listUserTypeOptions: () =>
          Effect.succeed({ userTypes: [{ id: TYPE, code: 'student', name: '学生' }] }),
        listParticipantCandidates: () =>
          Effect.succeed({ items: [], total: 0, page: 1, pageSize: 20 }),
        previewImport: () => Effect.succeed({ candidates: 0 }),
        getParticipant: (request: Request) =>
          Effect.succeed({
            participant: EVERYONE.find((one) => one.id === request.params?.['participantId']),
            claims: true,
          }),
        getParticipantResult: () =>
          Effect.succeed({ mode: 'provisional', total: '80.00', groups: [], lines: [] }),
        listParticipantEntries: () =>
          Effect.succeed({ participantId: id(1), entries: [], nextCursor: null }),
        listItems: () => Effect.succeed({ items: [], version: 1 }),
        listScoreGroups: () => Effect.succeed({ groups: [], version: 1 }),
        // an open account starts on its claims, which mark what waits on this reader
        listReviewInbox: () =>
          Effect.succeed({ items: [], nextCursor: null, handledToday: 0, judging: false }),
        ...stubs,
      },
    }),
    routes: [
      {
        path: '/assessment/batches/:batchId/results',
        element: (
          <div
            style={
              scrolling !== false
                ? { width, height: '100vh', display: 'flex', flexDirection: 'column' }
                : { width }
            }
          >
            {scrolling !== false && (
              <div aria-hidden style={{ height: scrolling, flexShrink: 0 }} />
            )}
            <div
              data-testid="roster-page-scroll"
              style={scrolling !== false ? { minHeight: 0, flex: 1, overflowY: 'auto' } : undefined}
            >
              <ParticipantResultsPage />
            </div>
          </div>
        ),
      },
    ],
    route,
    registry: {
      slots: {
        'iam/org-node-picker-view': { 'auth/org-node-picker-view': OrgNodePickerView },
        'iam/people-picker-view': { 'auth/people-picker-view': PeoplePickerView },
      },
    },
  })

export const rows = () => page.getByTestId('participant-row')
