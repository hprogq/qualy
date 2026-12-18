import { reviewClient } from './support/review-client.tsx'
import MyEntriesPage from '../src/client/entry/MyEntriesPage.tsx'
import BatchOverviewPage from '../src/client/BatchOverviewPage.tsx'
import ReviewInboxPage from '../src/client/review/ReviewInboxPage.tsx'
import ReviewInstancePage from '../src/client/review/ReviewInstancePage.tsx'
import MyResultPage from '../src/client/result/MyResultPage.tsx'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { Effect } from 'effect'
import type { ApiResult, ClientOf } from '@qualy/web-runtime/api'
import type { assessmentApi } from '@qualy/plugin-assessment/client/api'
import { addressNow, apiError, emptyManifest, renderScreen } from './support/screen.tsx'
import zhCN from '../messages/zh-CN.json' with { type: 'json' }

// The entry workflow as a person drives it: filing a claim on a question,
// following what a reviewer did to it, judging one from the queue, and
// reading one's own standing. Every case runs the real screens over a
// stubbed wire and asserts by role and label, the way a person would look.

type BatchDto = ApiResult<typeof assessmentApi, 'assessment', 'getBatch'>['batch']
type ItemDto = ApiResult<typeof assessmentApi, 'assessment', 'listItems'>['items'][number]
type EntryDto = ApiResult<typeof assessmentApi, 'assessment', 'listMyEntries'>['entries'][number]

type Clients = ClientOf<typeof assessmentApi>
type Stubs = Partial<Record<keyof Clients['assessment'], (...args: never[]) => unknown>>

const BATCH_ID = '11111111-1111-4111-8111-111111111111'
const ITEM_ID = '22222222-2222-4222-8222-222222222222'
const ENTRY_ID = '33333333-3333-4333-8333-333333333333'
const PARTICIPANT_ID = '44444444-4444-4444-8444-444444444444'
const INSTANCE_ID = '55555555-5555-4555-8555-555555555555'
const REVISION_ID = '66666666-6666-4666-8666-666666666666'
const GROUP_ID = '77777777-7777-4777-8777-777777777777'
const REQUEST_ID = '88888888-8888-4888-8888-888888888888'
const ITEM2_ID = '99999999-8888-4888-8888-888888888888'
const ITEM3_ID = '99999999-7777-4777-8777-777777777777'

// whatever a case did to the window, the next one starts on the phone
afterEach(() => page.viewport(414, 896))

/**
 * The instance of a hook the user can actually see. A testid may render in
 * several seats (a desktop header row, a mobile empty state) with CSS
 * choosing one per viewport; clicking "the first in the DOM" clicks a
 * hidden one on a phone.
 */
async function clickVisible(testId: string) {
  await expect.element(page.getByTestId(testId).first()).toBeInTheDocument()
  await vi.waitFor(() => {
    const el = page
      .getByTestId(testId)
      .elements()
      .find((candidate) => (candidate as HTMLElement).checkVisibility())
    expect(el).toBeDefined()
  })
  const el = page
    .getByTestId(testId)
    .elements()
    .find((candidate) => (candidate as HTMLElement).checkVisibility())!
  await userEvent.click(el)
}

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

const batch = (): BatchDto => ({
  id: BATCH_ID,
  name: '2026 春季综测',
  descriptionMd: null,
  manageable: false,
  reviewReasons: { reject: [], escalate: [] },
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

const item = (over: Partial<ItemDto> = {}): ItemDto => ({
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

const entry = (over: Partial<EntryDto> = {}): EntryDto => ({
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

const screen = (stubs: Stubs, route: string, elements: { path: string; element: unknown }[]) =>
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

describe('the overview desk', () => {
  it('lists what needs a hand, and its key lands on the claim', async () => {
    await page.viewport(1280, 800)
    await screen(
      {
        getTimeline: () => Effect.succeed({ timeline: [] }),
        // the key lands on the my-entries page, which reads the paper
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        getMyOverview: () =>
          Effect.succeed({
            participant: {
              unreadEntryIds: [ENTRY_ID],
              actions: [
                {
                  kind: 'supplement' as const,
                  entryId: ENTRY_ID,
                  itemId: ITEM_ID,
                  itemTitle: '退役复学',
                  at: '2026-03-03T10:00:00.000Z',
                  who: '示例辅导员',
                  summary: '请补充现场照片',
                },
              ],
            },
            reviewer: {
              pendingCount: 3,
              answeredAskCount: 1,
              queueGroups: [{ name: '文体活动', count: 3 }],
              answeredAsks: [{ who: '王小明', itemTitle: '志愿服务' }],
            },
          }),
        listMyActivity: () =>
          Effect.succeed({
            items: [
              {
                id: REQUEST_ID,
                perspective: 'participant' as const,
                kind: 'supplement-requested' as const,
                entryId: ENTRY_ID,
                itemId: ITEM_ID,
                itemTitle: '退役复学',
                subjectName: null,
                instanceId: null,
                actorName: '示例辅导员',
                reason: null,
                comment: '请补充现场照片',
                summary: [
                  { label: '事项说明', value: '2024 年入伍，2026 年退役复学' },
                  { label: '退役时间', value: '2026-06-30' },
                ],
                at: '2026-03-03T10:00:00.000Z',
              },
              {
                id: ENTRY_ID,
                perspective: 'reviewer' as const,
                kind: 'review-approved' as const,
                entryId: ENTRY_ID,
                itemId: ITEM_ID,
                itemTitle: '志愿服务',
                subjectName: '王小明',
                instanceId: INSTANCE_ID,
                actorName: null,
                reason: null,
                comment: null,
                summary: [],
                at: '2026-03-02T09:00:00.000Z',
              },
            ],
            total: 2,
            page: 1,
            pageSize: 50,
          }),
      },
      `/assessment/batches/${BATCH_ID}`,
      [
        { path: '/assessment/batches/:batchId', element: <BatchOverviewPage /> },
        { path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> },
      ],
    )

    // the ask stands as a card with the asker's words, and the reviewer
    // standing adds its own rows to the same desk
    const actions = page.getByTestId('overview-actions')
    await expect.element(actions).toBeVisible()
    expect(actions.element().querySelector('[data-action="supplement"]')).not.toBeNull()
    expect(
      actions.element().querySelector('[data-action="review-pending"]')?.getAttribute('data-count'),
    ).toBe('3')
    expect(
      actions
        .element()
        .querySelector('[data-action="review-answered"]')
        ?.getAttribute('data-count'),
    ).toBe('1')
    await expect.element(page.getByText('请补充现场照片').first()).toBeVisible()
    // one merged feed, each row wearing which standing it spoke to
    await expect.element(page.getByTestId('overview-activity')).toBeVisible()
    const feed = page.getByTestId('overview-activity').element()
    expect(feed.querySelector('[data-perspective="participant"]')).not.toBeNull()
    expect(feed.querySelector('[data-perspective="reviewer"]')?.getAttribute('data-kind')).toBe(
      'review-approved',
    )
    // the unread claim's newest row wears the dot
    expect(feed.querySelector('[data-unread]')?.getAttribute('data-kind')).toBe(
      'supplement-requested',
    )
    // the row says which claim it is, in the shared identity line
    await expect.element(page.getByText(/2024 年入伍/).first()).toBeVisible()

    // its key walks straight onto the claim: question open, drawer up
    await page.getByRole('button', { name: '去补充' }).click()
    await vi.waitFor(() => {
      expect(addressNow()).toContain(`open=${ITEM_ID}`)
      expect(addressNow()).toContain(`detail=${ENTRY_ID}`)
    })
    await page.viewport(414, 896)
  })

  // Marked by the claim: two claims under one question are two lines of news,
  // and only the one with news its owner has not read wears the dot.
  it('marks the newest line of each claim with news, not of each question', async () => {
    await page.viewport(1280, 800)
    const OTHER_ID = '33333333-3333-4333-8333-333333333334'
    const line = (id: string, entryId: string, at: string) => ({
      id,
      perspective: 'participant' as const,
      kind: 'review-approved' as const,
      entryId,
      itemId: ITEM_ID,
      itemTitle: '退役复学',
      subjectName: null,
      instanceId: null,
      actorName: '示例辅导员',
      reason: null,
      comment: null,
      summary: [],
      at,
    })
    await screen(
      {
        getTimeline: () => Effect.succeed({ timeline: [] }),
        getMyOverview: () =>
          Effect.succeed({
            participant: { unreadEntryIds: [OTHER_ID], actions: [] },
            reviewer: null,
          }),
        listMyActivity: () =>
          Effect.succeed({
            items: [
              line(REQUEST_ID, ENTRY_ID, '2026-03-04T10:00:00.000Z'),
              line(INSTANCE_ID, OTHER_ID, '2026-03-03T10:00:00.000Z'),
              line(REVISION_ID, OTHER_ID, '2026-03-02T10:00:00.000Z'),
            ],
            total: 3,
            page: 1,
            pageSize: 50,
          }),
      },
      `/assessment/batches/${BATCH_ID}`,
      [{ path: '/assessment/batches/:batchId', element: <BatchOverviewPage /> }],
    )
    await expect.element(page.getByTestId('overview-activity')).toBeVisible()
    const feed = page.getByTestId('overview-activity').element()
    const lines = [...feed.querySelectorAll('[data-perspective]')]
    const marked = [...feed.querySelectorAll('[data-unread]')]
    // the newest line of the claim with news, and nothing of its neighbour
    expect(marked).toHaveLength(1)
    expect(lines.indexOf(marked[0]!)).toBe(1)
    expect(marked[0]!.querySelector('[data-testid="unread-dot"]')).not.toBeNull()
    await expect.element(page.getByTestId('overview-unread')).toHaveAttribute('data-count', '1')
  })

  // One standing reads the same as two: its rows under the strip that
  // names it, as a reviewer's and a participant's desk both do.
  it('heads a participant’s own rows with their strip, alone as they are', async () => {
    await page.viewport(1280, 800)
    await screen(
      {
        getTimeline: () => Effect.succeed({ timeline: [] }),
        getMyOverview: () =>
          Effect.succeed({
            participant: {
              unreadEntryIds: [],
              actions: [
                {
                  kind: 'revision' as const,
                  entryId: ENTRY_ID,
                  itemId: ITEM_ID,
                  itemTitle: '退役复学',
                  at: '2026-03-03T10:00:00.000Z',
                  who: null,
                  summary: '2024 年入伍',
                },
              ],
            },
            reviewer: null,
          }),
        listMyActivity: () => Effect.succeed({ items: [], total: 0, page: 1, pageSize: 50 }),
      },
      `/assessment/batches/${BATCH_ID}`,
      [{ path: '/assessment/batches/:batchId', element: <BatchOverviewPage /> }],
    )
    const actions = page.getByTestId('overview-actions')
    await expect.element(actions).toBeVisible()
    const lanes = actions.element().querySelectorAll('[data-testid="overview-lane"]')
    expect([...lanes].map((lane) => lane.getAttribute('data-lane'))).toEqual(['participant'])
    expect(lanes[0]!.getAttribute('data-count')).toBe('1')
  })
})

describe('filing a claim', () => {
  it('keeps unsaved material until closing is explicitly confirmed', async () => {
    await screen(
      { listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }) },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    await clickVisible('file-claim')
    const input = page.getByLabelText('事项说明', { exact: false })
    await input.fill('Unsent material')
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('alertdialog')).toBeVisible()
    await page.getByRole('alertdialog').getByRole('button', { name: '取消', exact: true }).click()
    await expect.element(input).toHaveValue('Unsent material')
    await userEvent.keyboard('{Escape}')
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: '放弃并关闭', exact: true })
      .click()
    await expect.element(page.getByLabelText('事项说明', { exact: false })).not.toBeInTheDocument()
  })
  it('creates a draft through the composed form, then submits it', async () => {
    const created = vi.fn((_request: { payload: Record<string, unknown> }) =>
      Effect.succeed({ entry: entry() }),
    )
    const submitted = vi.fn(() =>
      Effect.succeed({
        entry: entry({
          status: 'in_review',
          capabilities: {
            edit: { state: 'hidden' as const, reason: null },
            submit: { state: 'hidden' as const, reason: null },
            withdraw: { state: 'available' as const, reason: null },
            appeal: { state: 'hidden' as const, reason: null },
            abandon: { state: 'hidden' as const, reason: null },
          },
        }),
      }),
    )
    let filed = false
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: filed ? [entry()] : [],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        createEntry: (request: { payload: Record<string, unknown> }) => {
          filed = true
          return created(request)
        },
        setEntryStatus: submitted,
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    await clickVisible('file-claim')
    await page.getByLabelText('事项说明', { exact: false }).fill('2024 年入伍，2026 年退役复学')
    // keeping it is one press and handing it on is another, so a claim can be
    // written down before anybody is asked to look at it
    await page.getByRole('button', { name: '存为草稿', exact: false }).click()
    await vi.waitFor(() => expect(created).toHaveBeenCalledOnce())
    expect(created.mock.calls[0]![0].payload).toMatchObject({
      itemId: ITEM_ID,
      participantId: PARTICIPANT_ID,
      payload: { summary: '2024 年入伍，2026 年退役复学' },
    })

    // Let the filing dialog finish leaving before the next modal opens. Two
    // modal layers trading places is the radix pointer-events leak the ui
    // package now guards against; this test is about the workflow, and on a
    // slow runner the overlap turned it into a 15s retry loop instead.
    await vi.waitFor(() =>
      expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull(),
    )

    // handing it on happens where the whole claim is on screen: the drawer,
    // opened from the claim's own row on the paper. The press is scoped to
    // the drawer: an unscoped 提交 also matches the row's own status chip,
    // which sits under the drawer's overlay - on a slow runner the click
    // aimed there and retried against the overlay until it timed out.
    await page.getByRole('button', { name: /2024 年入伍/ }).click()
    const drawer = page.getByRole('dialog')
    await expect.element(drawer).toBeVisible()
    await drawer.getByRole('button', { name: '提交审核' }).click()

    // handing it on is asked for out loud: the press opens the question and
    // sends nothing, so a mis-aimed click costs a second press and not a
    // round of review
    await expect.element(page.getByRole('alertdialog')).toBeVisible()
    expect(submitted).not.toHaveBeenCalled()
    await page.getByTestId('confirm-accept').click()
    await vi.waitFor(() => expect(submitted).toHaveBeenCalledOnce())
  })

  // Handing a kept claim on is where a question that nobody reviews checks
  // its date against the round, and no form is open there to list the
  // problem beside its field. The toast names the field and what is wrong
  // with it, rather than reporting a save that nobody made.
  //
  // The two range refusals are different news: a date outside the round's
  // material window, and a value past the field's own bounds - a number
  // whose limits changed after the draft was kept, say. Each gets its own
  // sentence, and neither the other's.
  const WINDOW = 'entry_issueOutOfMaterialRange'
  const BOUNDS = 'entry_issueOutOfRange'
  it.each([
    ['out-of-material-range', WINDOW, BOUNDS],
    ['out-of-range', BOUNDS, WINDOW],
  ] as const)(
    'names the field a hand-on was refused over (%s), where no form is open',
    async (reason, sentence, other) => {
      const submitted = vi.fn(() =>
        Effect.fail(
          Object.assign(new Error('ASSESSMENT_ENTRY_PAYLOAD_INVALID'), {
            _tag: 'ASSESSMENT_ENTRY_PAYLOAD_INVALID',
            issues: [{ field: 'summary', reason }],
          }),
        ),
      )
      await screen(
        {
          listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
          listMyEntries: () =>
            Effect.succeed({
              participantId: PARTICIPANT_ID,
              entries: [entry()],
              nextCursor: null,
              attention: { unreadEntryIds: [] },
            }),
          setEntryStatus: submitted,
        },
        `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
        [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
      )

      await page.getByRole('button', { name: /2024 年入伍/ }).click()
      const drawer = page.getByRole('dialog')
      await drawer.getByRole('button', { name: '提交审核' }).click()
      await page.getByTestId('confirm-accept').click()
      await vi.waitFor(() => expect(submitted).toHaveBeenCalledOnce())

      // the field by its own name and the problem by its catalog entry; the
      // general "could not be saved" sentence is not what happened
      await expect
        .poll(() => document.querySelector('[data-sonner-toast]')?.textContent ?? '')
        .toContain('事项说明')
      const said = document.querySelector('[data-sonner-toast]')?.textContent ?? ''
      expect(said).toContain(zhCN[sentence])
      expect(said).not.toContain(zhCN[other])
      expect(said).not.toContain(zhCN['error_entryPayloadInvalid'])
    },
  )

  // The evidence driver folds the round's material window into a date
  // field's own bounds and reports a date outside it as `out-of-range`, the
  // code a number past its limits also raises. Which sentence it is depends
  // on the field: a date the window binds is outside the material period.
  it.each([
    [true, WINDOW, BOUNDS],
    [false, BOUNDS, WINDOW],
  ] as const)(
    'reads a date refused as out of range by whether the window binds it (window: %s)',
    async (bound, sentence, other) => {
      const dated = item({
        currentRevision: {
          ...item().currentRevision!,
          formConfig: {
            fields: [
              { key: 'summary', type: 'text', label: '事项说明', required: true },
              {
                key: 'served-on',
                type: 'date',
                label: '服务日期',
                ...(bound ? { inMaterialRange: true } : {}),
              },
            ],
          },
        },
      })
      const submitted = vi.fn(() =>
        Effect.fail(
          Object.assign(new Error('ASSESSMENT_ENTRY_PAYLOAD_INVALID'), {
            _tag: 'ASSESSMENT_ENTRY_PAYLOAD_INVALID',
            issues: [{ field: 'served-on', reason: 'out-of-range' }],
          }),
        ),
      )
      await screen(
        {
          listItems: () => Effect.succeed({ items: [dated], capabilities: { canManage: false } }),
          listMyEntries: () =>
            Effect.succeed({
              participantId: PARTICIPANT_ID,
              entries: [entry()],
              nextCursor: null,
              attention: { unreadEntryIds: [] },
            }),
          setEntryStatus: submitted,
        },
        `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
        [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
      )

      await page.getByRole('button', { name: /2024 年入伍/ }).click()
      const drawer = page.getByRole('dialog')
      await drawer.getByRole('button', { name: '提交审核' }).click()
      await page.getByTestId('confirm-accept').click()
      await vi.waitFor(() => expect(submitted).toHaveBeenCalledOnce())

      await expect
        .poll(() => document.querySelector('[data-sonner-toast]')?.textContent ?? '')
        .toContain('服务日期')
      const said = document.querySelector('[data-sonner-toast]')?.textContent ?? ''
      expect(said).toContain(zhCN[sentence])
      expect(said).not.toContain(zhCN[other])
    },
  )

  it('offers keeping the claim from inside the question that hands it on', async () => {
    const created = vi.fn(() => Effect.succeed({ entry: entry() }))
    const submitted = vi.fn(() => Effect.succeed({ entry: entry({ status: 'in_review' }) }))
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        createEntry: created,
        setEntryStatus: submitted,
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    await clickVisible('file-claim')
    await page.getByLabelText('事项说明', { exact: false }).fill('2024 年入伍，2026 年退役复学')

    // The press writes the claim down and hands it on, so the question it
    // opens carries three answers, not two: the writing happens either way,
    // and only the handing on is in doubt. Nothing has been written yet at
    // the moment the question appears.
    await page.getByRole('button', { name: '保存并提交审核', exact: false }).click()
    await expect.element(page.getByRole('alertdialog')).toBeVisible()
    expect(created).not.toHaveBeenCalled()
    await expect.element(page.getByTestId('confirm-dismiss')).toBeVisible()
    await expect.element(page.getByTestId('confirm-other')).toBeVisible()

    // the lesser answer keeps the claim and asks nobody to look at it
    await page.getByTestId('confirm-other').click()
    await vi.waitFor(() => expect(created).toHaveBeenCalledOnce())
    expect(submitted).not.toHaveBeenCalled()
  })

  it('writes the claim down and hands it on in the one press', async () => {
    const created = vi.fn(() => Effect.succeed({ entry: entry() }))
    const submitted = vi.fn(() => Effect.succeed({ entry: entry({ status: 'in_review' }) }))
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        createEntry: created,
        setEntryStatus: submitted,
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    await clickVisible('file-claim')
    await page.getByLabelText('事项说明', { exact: false }).fill('2024 年入伍，2026 年退役复学')
    await page.getByRole('button', { name: '保存并提交审核', exact: false }).click()
    await page.getByTestId('confirm-accept').click()

    await vi.waitFor(() => expect(created).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(submitted).toHaveBeenCalledOnce())
  })

  it('writes the claim once when the handing on is what failed', async () => {
    const created = vi.fn(() => Effect.succeed({ entry: entry() }))
    const revised = vi.fn(() => Effect.succeed({ entry: entry() }))
    const submitted = vi.fn(() =>
      Effect.fail(
        Object.assign(new Error('ASSESSMENT_ENTRY_ACTION_REFUSED'), {
          _tag: 'ASSESSMENT_ENTRY_ACTION_REFUSED',
          action: 'submit',
          reason: 'phase-closed',
        }),
      ),
    )
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        createEntry: created,
        reviseEntry: revised,
        setEntryStatus: submitted,
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    await clickVisible('file-claim')
    await page.getByLabelText('事项说明', { exact: false }).fill('2024 年入伍，2026 年退役复学')
    const press = async () => {
      await page.getByRole('button', { name: '保存并提交审核', exact: false }).click()
      await page.getByTestId('confirm-accept').click()
    }
    await press()
    await vi.waitFor(() => expect(created).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(submitted).toHaveBeenCalledOnce())
    // what was refused is said by its act and its stage, beside the draft kept
    await expect.element(page.getByTestId('feedback')).toMatchTextContent(batch().currentPhaseName!)

    // pressing again writes to the claim that already exists: a second
    // create would be a second claim, or a refusal for using up the places
    // that the first one is quietly holding
    await press()
    await vi.waitFor(() => expect(revised).toHaveBeenCalledOnce())
    expect(created).toHaveBeenCalledOnce()
  })

  it('does not create the draft again when submission recovers an expired session', async () => {
    const { installSessionRecovery } =
      await import('../../../../web/runtime/src/session/session-recovery.ts')
    const created = vi.fn(() => Effect.succeed({ entry: entry() }))
    let attempts = 0
    const submitted = vi.fn(() =>
      Effect.suspend(() => {
        attempts += 1
        return attempts === 1
          ? Effect.fail(apiError('SESSION_EXPIRED'))
          : Effect.succeed({ entry: entry({ status: 'in_review' }) })
      }),
    )
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        createEntry: created,
        setEntryStatus: submitted,
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    const wait = vi.fn(async () => true)
    const uninstall = installSessionRecovery({
      wait,
      frozen: () => false,
      lost: () => false,
      changed: () => {},
    })
    try {
      await clickVisible('file-claim')
      await page.getByLabelText('事项说明', { exact: false }).fill('2024 年入伍，2026 年退役复学')
      await page.getByRole('button', { name: '保存并提交审核', exact: false }).click()
      await page.getByTestId('confirm-accept').click()
      await vi.waitFor(() => expect(attempts).toBe(2))
      expect(created).toHaveBeenCalledOnce()
      expect(submitted).toHaveBeenCalledOnce()
      expect(wait).toHaveBeenCalledOnce()
    } finally {
      uninstall()
    }
  })

  it('keeps the saved draft visible when submitting fails at the platform boundary', async () => {
    const created = vi.fn(() => Effect.succeed({ entry: entry() }))
    const revised = vi.fn(() => Effect.succeed({ entry: entry() }))
    const submitted = vi.fn(() => Effect.fail(apiError('SERVICE_UNAVAILABLE')))
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        createEntry: created,
        reviseEntry: revised,
        setEntryStatus: submitted,
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    await clickVisible('file-claim')
    await page.getByLabelText('事项说明', { exact: false }).fill('2024 年入伍，2026 年退役复学')
    const press = async () => {
      await page.getByRole('button', { name: '保存并提交审核', exact: false }).click()
      await page.getByTestId('confirm-accept').click()
    }
    await press()
    await expect
      .element(page.getByTestId('feedback'))
      .toMatchTextContent(zhCN.entry_savedNotSubmitted)
    expect(created).toHaveBeenCalledOnce()
    await press()
    await vi.waitFor(() => expect(revised).toHaveBeenCalledOnce())
    expect(created).toHaveBeenCalledOnce()
    expect(submitted).toHaveBeenCalledTimes(2)
  })

  it('turns an oversized file away at the picker instead of at the save', async () => {
    const prepared = vi.fn(() => Effect.succeed({}))
    // the same question, with a file field the administrator capped
    const withFiles = item({
      currentRevision: {
        ...item().currentRevision!,
        formConfig: {
          fields: [
            { id: 'summary', key: 'summary', type: 'text', label: '事项说明', required: true },
            {
              id: 'proof',
              key: 'proof',
              type: 'attachment',
              label: '证明材料',
              maxCount: 2,
              maxFileBytes: 1024,
              accept: ['application/pdf'],
            },
          ],
        },
      },
    })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [withFiles], capabilities: { canManage: false } }),
        prepareAttachmentUpload: prepared,
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    await clickVisible('file-claim')

    // two kilobytes into a field that keeps one: the round has already said
    // no, so nothing is asked of the server and nothing joins the answer
    const inside = '[data-slot="dialog-content"] '
    await expect.poll(() => document.querySelectorAll(`${inside}input[type="file"]`).length).toBe(1)
    const tooBig = new File(['x'.repeat(2048)], 'certificate.pdf', { type: 'application/pdf' })
    await userEvent.upload(
      document.querySelector<HTMLInputElement>(`${inside}input[type="file"]`)!,
      tooBig,
    )

    await expect
      .poll(() =>
        [...document.querySelectorAll(`${inside}[data-turned-away]`)].map((one) =>
          one.getAttribute('data-turned-away'),
        ),
      )
      .toEqual(['too-large'])
    expect(prepared).not.toHaveBeenCalled()
  })

  it('holds both ways out while a file is still on its way up', async () => {
    let release: (() => void) | undefined
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const created = vi.fn(() => Effect.succeed({ entry: entry() }))
    // an optional file field: nothing on the server would notice it missing
    const withFiles = item({
      currentRevision: {
        ...item().currentRevision!,
        formConfig: {
          fields: [
            { id: 'summary', key: 'summary', type: 'text', label: '事项说明', required: true },
            {
              id: 'proof',
              key: 'proof',
              type: 'attachment',
              label: '证明材料',
              maxCount: 2,
              accept: ['application/pdf'],
            },
          ],
        },
      },
    })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [withFiles], capabilities: { canManage: false } }),
        // the ticket is held until the test lets go; then the round says no,
        // which is enough to end the upload without a storage driver
        prepareAttachmentUpload: () =>
          Effect.flatMap(
            Effect.promise(() => held),
            () => Effect.fail(apiError('ASSESSMENT_ENTRY_ACTION_REFUSED', { reason: 'other' })),
          ),
        createEntry: created,
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    await clickVisible('file-claim')
    await page.getByLabelText('事项说明', { exact: false }).fill('2024 年入伍，2026 年退役复学')
    const inside = '[data-slot="dialog-content"] '
    await expect.poll(() => document.querySelectorAll(`${inside}input[type="file"]`).length).toBe(1)
    await userEvent.upload(
      document.querySelector<HTMLInputElement>(`${inside}input[type="file"]`)!,
      new File(['%PDF'], 'certificate.pdf', { type: 'application/pdf' }),
    )

    const keep = page.getByRole('button', { name: '存为草稿', exact: false })
    const handOn = page.getByTestId('save-and-submit')
    await expect.element(keep).toBeDisabled()
    await expect.element(handOn).toBeDisabled()

    release!()
    await expect.element(keep).toBeEnabled()
    await expect.element(handOn).toBeEnabled()
    expect(created).not.toHaveBeenCalled()
  })

  it('holds the answer to a request while its file is still on its way up', async () => {
    let release: (() => void) | undefined
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const answered = vi.fn(() => Effect.succeed({}))
    const hidden = { state: 'hidden' as const, reason: null }
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [
              entry({
                status: 'in_review',
                currentReviewInstanceId: INSTANCE_ID,
                supplement: {
                  requestId: REQUEST_ID,
                  instanceId: INSTANCE_ID,
                  requestNo: 1,
                  instructions: '请补充盖章页',
                  requirements: [
                    { key: 'f1', label: '盖章页', kind: 'file' as const, required: false },
                  ],
                  requestedByName: '王敏',
                  requestedAt: '2026-03-05T00:00:00.000Z',
                },
                capabilities: {
                  edit: hidden,
                  submit: hidden,
                  withdraw: hidden,
                  appeal: hidden,
                  abandon: hidden,
                },
              }),
            ],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        prepareAttachmentUpload: () =>
          Effect.flatMap(
            Effect.promise(() => held),
            () => Effect.fail(apiError('ASSESSMENT_ENTRY_ACTION_REFUSED', { reason: 'other' })),
          ),
        answerSupplement: answered,
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}&detail=${ENTRY_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await page.getByRole('button', { name: '补充材料' }).click()
    const inside = '[data-slot="dialog-content"] '
    await expect.poll(() => document.querySelectorAll(`${inside}input[type="file"]`).length).toBe(1)
    await userEvent.upload(
      document.querySelector<HTMLInputElement>(`${inside}input[type="file"]`)!,
      new File(['%PDF'], 'stamp.pdf', { type: 'application/pdf' }),
    )

    const send = page.getByRole('dialog').getByRole('button', { name: '提交审核' })
    await expect.element(send).toBeDisabled()
    release!()
    await expect.element(send).toBeEnabled()
    expect(answered).not.toHaveBeenCalled()
  })

  it('says the question moved without taking away what was written', async () => {
    const moved = '99999999-9999-4999-8999-999999999999'
    // the administrator's change is discovered by the save being refused;
    // every read after that brings the question as it now stands
    let changed = false
    const conflict = () => {
      changed = true
      return Effect.fail(
        Object.assign(new Error('ASSESSMENT_ITEM_REVISION_CONFLICT'), {
          _tag: 'ASSESSMENT_ITEM_REVISION_CONFLICT',
          itemId: ITEM_ID,
          currentRevisionId: moved,
        }),
      )
    }
    const asked = item({
      currentRevision: {
        ...item().currentRevision!,
        id: moved,
        revisionNo: 2,
        formConfig: {
          fields: [
            { id: 'summary', key: 'summary', type: 'text', label: '事项说明', required: true },
            { id: 'level', key: 'level', type: 'text', label: '获奖级别' },
          ],
        },
      },
    })
    await screen(
      {
        listItems: () =>
          Effect.succeed({ items: [changed ? asked : item()], capabilities: { canManage: false } }),
        createEntry: conflict,
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    await clickVisible('file-claim')
    const said = '2024 年入伍，2026 年退役复学'
    await page.getByLabelText('事项说明', { exact: false }).fill(said)
    await page.getByRole('button', { name: '存为草稿', exact: false }).click()

    // the refusal lands where the work is: the dialog stays, the answer
    // stays in the field, both ways out are shut until it has been read -
    // and the form itself does not move while somebody is answering it
    await expect.element(page.getByTestId('rules-changed')).toBeVisible()
    await expect.element(page.getByLabelText('事项说明', { exact: false })).toHaveValue(said)
    await expect
      .element(page.getByRole('button', { name: '存为草稿', exact: false }))
      .toBeDisabled()
    await expect
      .element(page.getByRole('button', { name: '保存并提交审核', exact: false }))
      .toBeDisabled()
    expect(page.getByLabelText('获奖级别').elements()).toHaveLength(0)

    // the new question arrives when it is asked for, carrying the answers it
    // still asks for in the same way
    await page.getByRole('button', { name: '查看最新要求' }).click()
    await expect.element(page.getByLabelText('获奖级别')).toBeVisible()
    await expect.element(page.getByLabelText('事项说明', { exact: false })).toHaveValue(said)
    await expect.element(page.getByRole('button', { name: '存为草稿', exact: false })).toBeEnabled()
    expect(page.getByTestId('rules-changed').elements()).toHaveLength(0)
  })

  it('drops the number mid-edit when the question moves under it', async () => {
    // the payload reset alone is not enough: the evidence form keeps its
    // own numeric drafts, and a stale one would keep rendering a number the
    // payload no longer carries - shown as filled, filed as nothing
    const moved = '99999999-9999-4999-8999-999999999998'
    let changed = false
    const conflict = () => {
      changed = true
      return Effect.fail(
        Object.assign(new Error('ASSESSMENT_ITEM_REVISION_CONFLICT'), {
          _tag: 'ASSESSMENT_ITEM_REVISION_CONFLICT',
          itemId: ITEM_ID,
          currentRevisionId: moved,
        }),
      )
    }
    const before = item({
      currentRevision: {
        ...item().currentRevision!,
        formConfig: {
          fields: [
            { id: 'summary', key: 'summary', type: 'text', label: '事项说明', required: true },
            { id: 'placing', key: 'placing', type: 'integer', label: '获奖名次', min: 1, max: 100 },
          ],
        },
      },
    })
    // the same key asks for a different kind now: the carried payload drops
    // the value, and the sheet must not keep showing the old keystrokes
    const asked = item({
      currentRevision: {
        ...before.currentRevision!,
        id: moved,
        revisionNo: 2,
        formConfig: {
          fields: [
            { id: 'summary', key: 'summary', type: 'text', label: '事项说明', required: true },
            {
              id: 'placing',
              key: 'placing',
              type: 'decimal',
              label: '获奖名次',
              maxScale: 2,
            },
          ],
        },
      },
    })
    await screen(
      {
        listItems: () =>
          Effect.succeed({ items: [changed ? asked : before], capabilities: { canManage: false } }),
        createEntry: conflict,
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    await clickVisible('file-claim')
    await page.getByLabelText('事项说明', { exact: false }).fill('2024 年入伍，2026 年退役复学')
    await page.getByLabelText('获奖名次', { exact: false }).fill('5')
    await page.getByRole('button', { name: '存为草稿', exact: false }).click()
    await expect.element(page.getByTestId('rules-changed')).toBeVisible()

    await page.getByRole('button', { name: '查看最新要求' }).click()
    // the text survives the move; the number the new field cannot carry
    // does not linger on screen as if it were filed
    await expect
      .element(page.getByLabelText('事项说明', { exact: false }))
      .toHaveValue('2024 年入伍，2026 年退役复学')
    await expect.element(page.getByLabelText('获奖名次', { exact: false })).toHaveValue('')
  })

  it('asks the server again on the refresh key', async () => {
    // the refresh key is a desk affordance; the phone flow refreshes live
    await page.viewport(1280, 800)
    const listed = vi.fn(() =>
      Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
    )
    await screen({ listItems: listed }, `/assessment/batches/${BATCH_ID}/my-entries`, [
      { path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> },
    ])
    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()

    // however many reads mounting took, the press adds one more of each
    const before = listed.mock.calls.length
    await page.getByRole('button', { name: '刷新' }).click()
    await vi.waitFor(() => expect(listed.mock.calls.length).toBeGreaterThan(before))
  })

  // Read by the claim (ruling of 2026-09-26): the question counts its claims
  // with news, the claim wears its own mark, and only opening that claim
  // reads it - opening the question it sits under reads nothing.
  it('wears the marks until its owner opens the claim itself', async () => {
    // wide, so the structure stands beside the question
    await page.viewport(1280, 800)
    const looked = vi.fn((_: { params: { entryId: string } }) =>
      Effect.succeed({ ok: true as const }),
    )
    const second = item({ id: ITEM2_ID, title: '献血加分', sortOrder: 1, maxEntries: 3 })
    const third = item({ id: ITEM3_ID, title: '志愿服务', sortOrder: 2 })
    const OTHER_ID = '33333333-3333-4333-8333-333333333334'
    const told = entry({
      itemId: ITEM2_ID,
      status: 'approved',
      currentRevision: { ...entry().currentRevision!, payload: { summary: '无偿献血 400 毫升' } },
    })
    const quiet = entry({
      id: OTHER_ID,
      itemId: ITEM2_ID,
      status: 'in_review',
      currentRevision: { ...entry().currentRevision!, payload: { summary: '成分献血一次' } },
    })
    await screen(
      {
        listItems: () =>
          Effect.succeed({ items: [item(), second, third], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [told, quiet],
            nextCursor: null,
            attention: { unreadEntryIds: [ENTRY_ID] },
          }),
        markMyEntryRead: looked,
      },
      `/assessment/batches/${BATCH_ID}/my-entries`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    // the question with news counts its claims holding it, apart from the
    // dot that says where the question stands
    const railRow = () => document.querySelector(`[data-rail-row="${ITEM2_ID}"]`)!
    const count = () => railRow().querySelector('[data-testid="unread-mark"]')
    await expect.poll(() => count()?.getAttribute('data-count')).toBe('1')
    const standing = railRow().querySelector('[data-dot]')?.getAttribute('data-dot')

    // opening the question reads nothing: the claim with news says which it is
    await userEvent.click(railRow())
    await expect.element(page.getByRole('heading', { name: '献血加分' })).toBeVisible()
    const claimRow = (id: string) =>
      document.querySelector(`[data-testid="claim-row"][data-entry="${id}"]`)
    await expect.poll(() => claimRow(ENTRY_ID)?.getAttribute('data-unread')).toBe('true')
    expect(claimRow(OTHER_ID)?.hasAttribute('data-unread')).toBe(false)
    expect(looked).not.toHaveBeenCalled()
    expect(count()?.getAttribute('data-count')).toBe('1')

    // opening the claim reads it, once, and that claim alone. Pressed by
    // what it says, not by the name its row reads out: that name follows the
    // row's shape, which the pane settles by its own width, and a press
    // aimed at the name of one shape waits forever for a row in the other
    await page.getByTestId('claim-row').filter({ hasText: '无偿献血 400 毫升' }).click()
    await vi.waitFor(() => expect(looked).toHaveBeenCalledOnce())
    expect(looked.mock.calls[0]![0].params.entryId).toBe(ENTRY_ID)
    await expect.poll(() => count()).toBeNull()
    expect(claimRow(ENTRY_ID)?.hasAttribute('data-unread')).toBe(false)
    // the question still stands where it stood
    expect(railRow().querySelector('[data-dot]')?.getAttribute('data-dot')).toBe(standing)
    await page.viewport(414, 896)
  })

  // A long field name in the account is read whole: beside its value where
  // there is room, wrapping past a limit rather than cut off with "…", and
  // over its value on a phone.
  const LONG = '前三学年平均学分绩（含辅修与第二专业课程）'
  const accountWithLongName = async () => {
    const form = {
      fields: [
        { key: 'gpa', type: 'text', label: LONG, required: true },
        { key: 'rank', type: 'text', label: '排名', required: true },
      ],
    }
    const long = item({ currentRevision: { ...item().currentRevision!, formConfig: form } })
    const filed = entry({
      status: 'approved',
      currentRevision: { ...entry().currentRevision!, payload: { gpa: '98.2', rank: '6' } },
    })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [long], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [filed],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            entry: filed,
            events: [],
            revisions: [
              {
                id: REVISION_ID,
                revisionNo: 1,
                itemRevisionId: REVISION_ID,
                payload: { gpa: '98.2', rank: '6' },
                note: null,
                source: 'self',
                actorId: PARTICIPANT_ID,
                subjectId: PARTICIPANT_ID,
                attachments: [],
                createdAt: '2026-03-02T00:00:00.000Z',
                formConfig: form,
              },
            ],
            rounds: [],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}&detail=${ENTRY_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    await page.getByRole('button', { name: /审核记录/ }).click()
    await vi.waitFor(() =>
      expect(
        page
          .getByText(LONG)
          .elements()
          .some((one) => one.tagName === 'DT'),
      ).toBe(true),
    )
    const term = page
      .getByText(LONG)
      .elements()
      .find((one) => one.tagName === 'DT')!
    return { term, value: term.nextElementSibling! }
  }

  it('reads a long field name in the account whole, beside its value at a desk', async () => {
    await page.viewport(1440, 900)
    const { term, value } = await accountWithLongName()
    // nothing clipped: the whole name is drawn, over more than one line
    expect(term.scrollWidth).toBeLessThanOrEqual(term.clientWidth)
    expect(getComputedStyle(term).textOverflow).not.toBe('ellipsis')
    const line = parseFloat(getComputedStyle(term).lineHeight)
    expect(term.getBoundingClientRect().height).toBeGreaterThan(line * 1.5)
    // and its value stands beside it
    expect(value.getBoundingClientRect().left).toBeGreaterThan(term.getBoundingClientRect().right)
  })

  it('stands a long field name in the account over its value on a phone', async () => {
    await page.viewport(390, 844)
    const { term, value } = await accountWithLongName()
    expect(term.scrollWidth).toBeLessThanOrEqual(term.clientWidth)
    expect(value.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      term.getBoundingClientRect().bottom - 1,
    )
  })

  it('shows the whole account, with the reviewer’s advice read-only', async () => {
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [
              entry({
                status: 'rejected',
                capabilities: {
                  edit: { state: 'available' as const, reason: null },
                  submit: { state: 'available' as const, reason: null },
                  withdraw: { state: 'hidden' as const, reason: null },
                  appeal: { state: 'hidden' as const, reason: null },
                  abandon: { state: 'hidden' as const, reason: null },
                },
              }),
            ],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            entry: entry({ status: 'rejected' }),
            events: [],
            revisions: [
              {
                id: REVISION_ID,
                revisionNo: 1,
                itemRevisionId: REVISION_ID,
                payload: { summary: '入伍经历' },
                note: null,
                source: 'self',
                actorId: PARTICIPANT_ID,
                subjectId: PARTICIPANT_ID,
                attachments: [],
                createdAt: '2026-03-02T00:00:00.000Z',
              },
            ],
            rounds: [
              {
                id: INSTANCE_ID,
                roundNo: 1,
                state: 'completed',
                outcome: 'rejected',
                revisionId: REVISION_ID,
                origin: 'initial',
                supersedesInstanceId: null,
                appealedInstanceId: null,
                submittedAt: '2026-03-03T00:00:00.000Z',
                completedAt: '2026-03-04T00:00:00.000Z',
                events: [
                  {
                    kind: 'submitted',
                    actorId: PARTICIPANT_ID,
                    comment: null,
                    suggestedPayload: null,
                    at: '2026-03-03T00:00:00.000Z',
                  },
                  {
                    kind: 'rejected',
                    actorId: null,
                    comment: '证明日期与填报不符，请核对。',
                    suggestedPayload: { summary: '建议补充退役日期' },
                    at: '2026-03-04T00:00:00.000Z',
                  },
                ],
                supplements: [],
              },
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await page.getByRole('button', { name: /2024 年入伍/ }).click()
    await page.getByRole('button', { name: /审核记录/ }).click()
    // the reviewer's own words, which the fixture supplied
    await expect.element(page.getByText('证明日期与填报不符，请核对。')).toBeVisible()
    // the account holds the version and the decision, whatever each of them
    // is phrased as - and the advice is part of the decision's own node, not
    // a second thing that happened
    const nodes = page.getByTestId('trail-node').elements()
    const kinds = nodes.map((node) => node.getAttribute('data-kind'))
    expect(kinds).toContain('version')
    expect(kinds).toContain('act')
    const advice = page.getByTestId('trail-suggestion').elements()[0]
    expect(advice).toBeDefined()
    expect(advice!.closest('[data-testid="trail-node"]')?.getAttribute('data-kind')).toBe('act')
    // Advice is read, never applied - the frozen decision, guarded on the
    // structure rather than on a word. What the decision forbids is a
    // control that puts the advice into the claim, so what is asserted is
    // that the block carrying the advice offers nothing to press at all.
    expect(advice!.querySelectorAll('button, [role="button"], input')).toHaveLength(0)
    // and it is the advice: the reviewer's words are inside that node
    expect(advice!.textContent).toContain('建议补充退役日期')
  })

  // What one act determined is read under that act. A determination used to
  // stand as a line of its own beside the approval that made it, which read
  // as two things happening, and an administrator's correction and the
  // approval it replaced were then four lines for two acts.
  it('tells each determination under the act that made it, and one act once', async () => {
    const level = (value: string, over: Record<string, unknown>) => ({
      source: 'review',
      entryRevisionId: REVISION_ID,
      fields: [
        {
          id: 'rec-level',
          schema: {
            type: 'string',
            enum: ['school', 'province'],
            title: '认定级别',
            'x-qualy-enumLabels': { school: '校级', province: '省级' },
          },
        },
      ],
      values: { 'rec-level': value },
      actorName: '王老师',
      byPanel: false,
      reviewInstanceId: null,
      reviewEventId: null,
      ...over,
    })
    const standing = entry({ status: 'approved', currentReviewInstanceId: INSTANCE_ID })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [standing],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            reviewersShown: true,
            entry: standing,
            revisions: [
              {
                id: REVISION_ID,
                revisionNo: 1,
                itemRevisionId: REVISION_ID,
                payload: { summary: '入伍经历' },
                note: null,
                source: 'self',
                actorId: PARTICIPANT_ID,
                subjectId: PARTICIPANT_ID,
                attachments: [],
                createdAt: '2026-03-02T00:00:00.000Z',
              },
            ],
            rounds: [
              {
                id: INSTANCE_ID,
                roundNo: 1,
                state: 'completed',
                outcome: 'approved',
                revisionId: REVISION_ID,
                origin: 'initial',
                supersedesInstanceId: null,
                appealedInstanceId: null,
                submittedAt: '2026-03-03T00:00:00.000Z',
                completedAt: '2026-03-04T00:00:00.000Z',
                events: [
                  {
                    id: 'event-submit',
                    kind: 'submitted',
                    actorId: PARTICIPANT_ID,
                    actorName: null,
                    byRound: false,
                    reason: null,
                    comment: null,
                    suggestedPayload: null,
                    at: '2026-03-03T00:00:00.000Z',
                  },
                  {
                    id: 'event-approve',
                    kind: 'approved',
                    actorId: 'teacher',
                    actorName: '王老师',
                    byRound: false,
                    reason: null,
                    comment: null,
                    suggestedPayload: null,
                    at: '2026-03-04T00:00:00.000Z',
                  },
                ],
                supplements: [],
              },
            ],
            // the administrator's correction, on the claim's own log
            events: [
              {
                kind: 'recognition-corrected',
                actorId: 'admin',
                actorName: '赵主任',
                reason: '级别认定有误',
                at: '2026-03-06T00:00:00.000Z',
              },
            ],
            recognitions: [
              level('school', {
                id: 'recognition-first',
                createdAt: '2026-03-04T00:00:00.000Z',
                reviewInstanceId: INSTANCE_ID,
                reviewEventId: 'event-approve',
              }),
              level('province', {
                id: 'recognition-corrected',
                source: 'redetermination',
                actorName: '赵主任',
                createdAt: '2026-03-06T00:00:00.000Z',
              }),
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    await page.getByTestId('claim-row').first().click()
    await page.getByRole('button', { name: /审核记录/ }).click()
    await expect.element(page.getByTestId('history-recognition').first()).toBeVisible()
    const determined = page.getByTestId('history-recognition').elements()
    const nodeOf = (id: string) =>
      determined
        .find((one) => one.getAttribute('data-recognition-id') === id)
        ?.closest('[data-testid="trail-node"]')
    // both are part of an act's own node, and neither has a node to itself
    expect(determined).toHaveLength(2)
    expect(nodeOf('recognition-first')?.getAttribute('data-kind')).toBe('act')
    expect(nodeOf('recognition-corrected')?.getAttribute('data-kind')).toBe('act')
    expect(nodeOf('recognition-first')).not.toBe(nodeOf('recognition-corrected'))
    // what the round's approval determined, then what the correction made it
    expect(nodeOf('recognition-first')?.textContent).toContain('王老师')
    expect(nodeOf('recognition-first')?.textContent).toContain('校级')
    expect(nodeOf('recognition-corrected')?.textContent).toContain('赵主任')
    expect(nodeOf('recognition-corrected')?.textContent).toContain('省级')
    const kinds = page
      .getByTestId('trail-node')
      .elements()
      .map((node) => node.getAttribute('data-kind'))
    expect(kinds).not.toContain('recognition')
    // the submission, the approval and the correction: three acts, three lines
    expect(kinds.filter((kind) => kind === 'act')).toHaveLength(3)
  })

  // Withdrawing writes the act twice: once as the round's closing event and
  // once on the claim's own log for the activity feed. The account is read
  // by a person, and one act is one line.
  it('tells a withdrawal once though the round and the claim both logged it', async () => {
    const withdrawn = entry({ status: 'draft', currentReviewInstanceId: INSTANCE_ID })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [withdrawn],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            reviewersShown: true,
            entry: withdrawn,
            revisions: [],
            rounds: [
              {
                id: INSTANCE_ID,
                roundNo: 1,
                state: 'completed',
                outcome: 'cancelled',
                revisionId: REVISION_ID,
                origin: 'initial',
                supersedesInstanceId: null,
                appealedInstanceId: null,
                submittedAt: '2026-03-03T00:00:00.000Z',
                completedAt: '2026-03-04T00:00:00.000Z',
                events: [
                  {
                    id: 'event-submit',
                    kind: 'submitted',
                    actorId: PARTICIPANT_ID,
                    actorName: null,
                    byRound: false,
                    reason: null,
                    comment: null,
                    suggestedPayload: null,
                    at: '2026-03-03T00:00:00.000Z',
                  },
                  {
                    id: 'event-cancel',
                    kind: 'cancelled-by-submitter',
                    actorId: PARTICIPANT_ID,
                    actorName: null,
                    byRound: false,
                    reason: null,
                    comment: null,
                    suggestedPayload: null,
                    at: '2026-03-04T00:00:00.000Z',
                  },
                ],
                supplements: [],
              },
            ],
            events: [
              {
                kind: 'withdrawn-by-submitter',
                actorId: PARTICIPANT_ID,
                actorName: null,
                reason: null,
                at: '2026-03-04T00:00:00.000Z',
              },
            ],
            recognitions: [],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    await page.getByTestId('claim-row').first().click()
    await page.getByRole('button', { name: /审核记录/ }).click()
    await expect.element(page.getByTestId('trail-round')).toBeVisible()
    const nodes = page.getByTestId('trail-node').elements()
    // the submission and the withdrawal, both inside the round they belong to
    expect(nodes).toHaveLength(2)
    expect(nodes.every((node) => node.closest('[data-testid="trail-round"]') !== null)).toBe(true)
  })

  // The head of the drawer says where the claim stands as one statement, and
  // why it is waiting is part of that statement rather than a notice beside it.
  it('says where a returned claim stands, with why inside the same card', async () => {
    const returned = entry({
      status: 'needs_revision',
      currentReviewInstanceId: INSTANCE_ID,
      refusal: {
        kind: 'returned',
        reason: '申报信息不完整',
        comment: '请补充退役日期。',
        suggestedPayload: null,
        actorName: '王老师',
        at: '2026-03-04T00:00:00.000Z',
      },
    })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [returned],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            reviewersShown: true,
            entry: returned,
            revisions: [],
            events: [],
            rounds: [],
            recognitions: [],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    await page.getByTestId('claim-row').first().click()
    const status = page.getByTestId('entry-status')
    await expect.element(status).toHaveAttribute('data-status', 'returned')
    // and says what that means for the score in a sentence, not just a word
    await expect.element(status.getByTestId('entry-status-detail')).toBeVisible()
    await expect.element(status.getByTestId('entry-refusal')).toMatchTextContent('请补充退役日期。')
    // nothing stands determined, and no round is open to say whose hands it is in
    await expect.element(status).toHaveAttribute('data-state', 'none')
    expect(status.getByTestId('entry-recognized').elements()).toHaveLength(0)
    expect(status.getByTestId('review-tracking').elements()).toHaveLength(0)
  })

  it('reads a claim back against the form it was filed under', async () => {
    const MOVED = '77777777-7777-4777-8777-777777777777'
    // the question was edited after this was filed: the field it asked for
    // is gone, and a different one took its place
    const moved = item({
      currentRevision: {
        id: MOVED,
        revisionNo: 2,
        entryChannels: ['participant'] as const,
        formConfig: {
          fields: [{ key: 'unit', type: 'text', label: '所在部队', required: true }],
        },
        scoringConfig: {},
        reviewPolicy: {},
        displayConfig: null,
        reason: null,
        createdAt: '2026-04-01T00:00:00.000Z',
      },
    })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [moved], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [entry()],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            entry: entry(),
            events: [],
            rounds: [],
            revisions: [
              {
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
                formConfig: {
                  fields: [{ key: 'summary', type: 'text', label: '事项说明', required: true }],
                },
              },
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    // by the row rather than by its words: the summary line is drawn from
    // the question as it stands today, and this question no longer asks for
    // the field the summary used to name
    await page.getByTestId('claim-row').first().click()
    const sheet = page.getByRole('dialog')
    await expect.element(sheet).toBeVisible()
    // what was actually written, under the words it was asked for
    await vi.waitFor(() => {
      const words = (sheet.element() as HTMLElement).textContent ?? ''
      if (!words.includes('事项说明')) throw new Error('not read back yet')
    })
    const words = (sheet.element() as HTMLElement).textContent ?? ''
    expect(words).toContain('2024 年入伍')
    // and nothing from the form nobody was ever asked
    expect(words).not.toContain('所在部队')
  })

  // A judge whose name the phase withholds is still a judge: the trail keeps
  // every step it walked, and says a reviewer took each one (§32.85). Reading
  // a nameless approval as a sitting's unanimous verdict invented a procedure
  // that never ran.
  it('keeps every step of a trail whose reviewers are not named', async () => {
    const round = (kind: string, at: string, byRound: boolean) => ({
      kind,
      actorId: null,
      actorName: null,
      byRound,
      reason: null,
      comment: null,
      suggestedPayload: null,
      at,
    })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [entry({ status: 'approved' })],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            reviewersShown: false,
            entry: entry({ status: 'approved' }),
            events: [],
            revisions: [],
            rounds: [
              {
                id: 'r1',
                roundNo: 1,
                state: 'completed',
                outcome: 'approved',
                revisionId: REVISION_ID,
                origin: 'initial',
                supersedesInstanceId: null,
                appealedInstanceId: null,
                appealedRecognitionId: null,
                submittedAt: '2026-03-02T00:00:00.000Z',
                completedAt: '2026-03-04T00:00:00.000Z',
                supplements: [],
                events: [
                  round('approved', '2026-03-02T01:00:00.000Z', false),
                  round('approved', '2026-03-03T01:00:00.000Z', false),
                  round('approved', '2026-03-04T01:00:00.000Z', false),
                ],
              },
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    await page.getByTestId('claim-row').first().click()
    const sheet = page.getByRole('dialog')
    await expect.element(sheet).toBeVisible()
    await page.getByRole('button', { name: /审核记录/ }).click()
    await vi.waitFor(() => {
      const words = (sheet.element() as HTMLElement).textContent ?? ''
      if (!words.includes('审核人员')) throw new Error('the trail has not landed yet')
    })
    const words = (sheet.element() as HTMLElement).textContent ?? ''
    // all three steps are there, and none of them is called a sitting
    expect(words.split('审核人员').length - 1).toBeGreaterThanOrEqual(3)
    expect(words).not.toContain('一致同意')
    expect(words).not.toContain('复核环节')
  })

  // An appeal leaves the claim standing where it stood (§32.21), so its
  // status still reads `approved` all the way through one. What must not
  // happen is the card saying the argument is over while it is being had -
  // and offering to start it again. Both came from reading the standing off
  // the status alone; the open round is a separate fact and says so.
  it('says a claim is under appeal while it is, and refuses a second one', async () => {
    const appealed = entry({
      status: 'approved',
      currentReviewInstanceId: 'ri-2',
      openRound: { origin: 'appeal' },
      capabilities: {
        edit: { state: 'hidden' as const, reason: null },
        submit: { state: 'hidden' as const, reason: null },
        withdraw: { state: 'hidden' as const, reason: null },
        appeal: { state: 'blocked' as const, reason: 'review-already-open' },
        abandon: { state: 'hidden' as const, reason: null },
      },
    })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [appealed],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            reviewersShown: false,
            entry: appealed,
            events: [],
            revisions: [],
            rounds: [],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    // the standing itself, not the word for it
    await vi.waitFor(() => {
      const chip = document.querySelector('[data-testid="entry-standing"]')
      if (chip === null) throw new Error('the row has not landed yet')
      expect(chip.getAttribute('data-entry-standing')).toBe('contested')
      expect(chip.getAttribute('data-open-round')).toBe('appeal')
    })
    await page.getByTestId('claim-row').first().click()
    await expect.element(page.getByRole('dialog')).toBeVisible()
    // a press that would answer "still under review" is not a press
    // the press is still drawn, with its reason, and cannot be taken: a
    // vanished button reads as a broken page. Counted, so a change that
    // removes it altogether does not pass this by having nothing to check.
    const again = page.getByRole('button', { name: '申诉', exact: true }).elements()
    expect(again).toHaveLength(1)
    expect(again[0]).toBeDisabled()
  })

  // What the claim was finally recognised as, which is what the score is
  // worked out from. Whose determination it was is the phase's to open
  // (§32.85), and the server sends no name when it is shut.
  it('reads back what the claim was recognised as, without naming who unless it may', async () => {
    const withStanding = (actorName: string | null) =>
      entry({
        status: 'approved',
        recognition: {
          id: 'rec-1',
          source: 'review' as const,
          entryRevisionId: REVISION_ID,
          fields: [
            {
              id: 'rec-level',
              schema: {
                type: 'string',
                enum: ['school', 'province'],
                title: '认定级别',
                'x-qualy-enumLabels': { school: '校级', province: '省级' },
              },
            },
            { id: 'rec-hours', schema: { type: 'number', title: '认定时长' } },
          ],
          values: { 'rec-level': 'province', 'rec-hours': 12 },
          createdAt: '2026-04-02T02:30:00.000Z',
          actorName,
          byPanel: false,
        },
      })
    const show = (actorName: string | null) =>
      screen(
        {
          listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
          listMyEntries: () =>
            Effect.succeed({
              participantId: PARTICIPANT_ID,
              entries: [withStanding(actorName)],
              nextCursor: null,
              attention: { unreadEntryIds: [] },
            }),
          getEntryHistory: () =>
            Effect.succeed({
              entry: withStanding(actorName),
              events: [],
              rounds: [],
              revisions: [],
            }),
        },
        `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
        [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
      )

    await show(null)
    await page.getByTestId('claim-row').first().click()
    await expect.element(page.getByTestId('entry-recognized')).toBeVisible()
    const said = () =>
      (document.querySelector('[data-testid="entry-recognized"]') as HTMLElement).textContent ?? ''
    // the values in the words of the version that judged them, not the ids
    expect(said()).toContain('认定级别')
    expect(said()).toContain('省级')
    expect(said()).toContain('12')
    expect(said()).not.toContain('rec-level')
    expect(said()).not.toContain('李老师')
  })

  it('shows the question\u2019s routes by step name, and never who holds them', async () => {
    await screen(
      {
        listItems: () =>
          Effect.succeed({
            items: [
              item({
                currentRevision: {
                  ...item().currentRevision!,
                  reviewPolicy: {
                    normal: {
                      stages: [
                        { id: 'n1', label: '班委初审', selector: {}, quorum: { type: 'any' } },
                        { id: 'n2', label: '专业复审', selector: {}, quorum: { type: 'any' } },
                      ],
                    },
                    escalation: {
                      stages: [
                        { id: 'd1', label: '年级合议', selector: {}, quorum: { type: 'all' } },
                        { id: 'd2', selector: {}, quorum: { type: 'any' } },
                      ],
                    },
                  },
                },
              }),
            ],
            capabilities: { canManage: false },
          }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    // on a phone the question's requirements come up in a sheet
    await page.getByTestId('requirements-key').click()
    const block = page.getByTestId('question-chain')
    await expect.element(block).toBeVisible()
    // step names the administrator gave, in route order; the unnamed step
    // falls back to its number - and nothing names a level or a role
    const steps = (route: string) =>
      [...block.element().querySelectorAll(`[data-route="${route}"] li`)].map((one) =>
        one.textContent?.trim(),
      )
    expect(steps('normal')).toEqual(['班委初审', '专业复审'])
    expect(steps('escalation')).toEqual(['年级合议', zhCN['entry_flowStep'].replace('{n}', '2')])
  })

  it('tells each round as its own section, its end and beginning said out loud', async () => {
    const ROUND_4 = '88888888-8888-4888-8888-888888888884'
    const ROUND_5 = '88888888-8888-4888-8888-888888888885'
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [
              entry({
                status: 'in_review',
                capabilities: {
                  edit: { state: 'hidden' as const, reason: null },
                  submit: { state: 'hidden' as const, reason: null },
                  withdraw: { state: 'available' as const, reason: null },
                  appeal: { state: 'hidden' as const, reason: null },
                  abandon: { state: 'hidden' as const, reason: null },
                },
              }),
            ],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            entry: entry({ status: 'in_review' }),
            events: [],
            revisions: [
              {
                id: REVISION_ID,
                revisionNo: 1,
                itemRevisionId: REVISION_ID,
                payload: { summary: '入伍经历' },
                note: null,
                source: 'self',
                actorId: PARTICIPANT_ID,
                subjectId: PARTICIPANT_ID,
                attachments: [],
                createdAt: '2026-08-20T14:06:00.000Z',
              },
            ],
            rounds: [
              {
                id: ROUND_4,
                roundNo: 1,
                state: 'completed',
                outcome: 'superseded',
                revisionId: REVISION_ID,
                origin: 'initial',
                supersedesInstanceId: null,
                appealedInstanceId: null,
                submittedAt: '2026-08-20T14:06:18.000Z',
                completedAt: '2026-08-20T15:49:37.000Z',
                events: [
                  {
                    kind: 'submitted',
                    actorId: PARTICIPANT_ID,
                    actorName: null,
                    reason: null,
                    comment: null,
                    suggestedPayload: null,
                    at: '2026-08-20T14:06:18.000Z',
                  },
                  {
                    kind: 'rerouted',
                    actorId: null,
                    actorName: null,
                    reason: null,
                    comment: '改流程',
                    suggestedPayload: null,
                    at: '2026-08-20T15:49:37.000Z',
                  },
                ],
                supplements: [],
              },
              {
                id: ROUND_5,
                roundNo: 2,
                state: 'active',
                outcome: null,
                revisionId: REVISION_ID,
                origin: 'reroute',
                supersedesInstanceId: ROUND_4,
                appealedInstanceId: null,
                // the same instant the old round ended: the very tie that
                // used to draw round 4 above round 5
                submittedAt: '2026-08-20T15:49:37.000Z',
                completedAt: null,
                events: [],
                supplements: [],
              },
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await page.getByRole('button', { name: /2024 年入伍/ }).click()
    await page.getByRole('button', { name: /审核记录/ }).click()
    await expect.element(page.getByTestId('trail-round').first()).toBeVisible()

    // rounds are sections, newest first - and the same-instant tie between
    // the round a re-route ended and the one it opened goes to the newer
    const sections = page.getByTestId('trail-round').elements()
    expect(sections.map((one) => one.getAttribute('data-round-no'))).toEqual(['2', '1'])
    expect(sections.map((one) => one.getAttribute('data-standing'))).toEqual(['ongoing', 'ended'])

    // the new round opens with the handover, marked as this round beginning
    const opener = sections[0]!.querySelector('[data-testid="trail-node"]')
    expect(opener?.getAttribute('data-kind')).toBe('transition')
    expect(opener?.querySelector('[data-testid="round-mark"]')?.getAttribute('data-mark')).toBe(
      'started',
    )

    // the old round's top says it ended; its foot says how it began
    const oldNodes = [...sections[1]!.querySelectorAll('[data-testid="trail-node"]')]
    expect(
      oldNodes[0]?.querySelector('[data-testid="round-mark"]')?.getAttribute('data-mark'),
    ).toBe('ended')
    expect(
      oldNodes[oldNodes.length - 1]
        ?.querySelector('[data-testid="round-mark"]')
        ?.getAttribute('data-mark'),
    ).toBe('started')
  })

  // What an appeal did to the result is the system's word (ruling of
  // 2026-09-25): the round's heading carries it, never the reviewer's.
  it('heads an appeal with what it did to the result', async () => {
    const DECIDED = '88888888-8888-4888-8888-888888888886'
    const APPEAL = '88888888-8888-4888-8888-888888888887'
    const round = (over: Record<string, unknown>) => ({
      state: 'completed',
      revisionId: REVISION_ID,
      supersedesInstanceId: null,
      appealedInstanceId: null,
      appealedRecognitionId: null,
      effect: null,
      submittedAt: '2026-08-20T14:06:18.000Z',
      completedAt: '2026-08-20T15:49:37.000Z',
      events: [],
      supplements: [],
      ...over,
    })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [entry({ status: 'rejected' })],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            entry: entry({ status: 'rejected' }),
            events: [],
            revisions: [
              {
                id: REVISION_ID,
                revisionNo: 1,
                itemRevisionId: REVISION_ID,
                payload: { summary: '入伍经历' },
                note: null,
                source: 'self',
                actorId: PARTICIPANT_ID,
                subjectId: PARTICIPANT_ID,
                attachments: [],
                createdAt: '2026-08-20T14:00:00.000Z',
              },
            ],
            rounds: [
              round({ id: DECIDED, roundNo: 1, outcome: 'approved', origin: 'initial' }),
              round({
                id: APPEAL,
                roundNo: 2,
                outcome: 'rejected',
                origin: 'appeal',
                appealedInstanceId: DECIDED,
                effect: 'revoked',
                submittedAt: '2026-08-21T09:00:00.000Z',
                completedAt: '2026-08-21T10:00:00.000Z',
              }),
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await page.getByRole('button', { name: /2024 年入伍/ }).click()
    await page.getByRole('button', { name: /审核记录/ }).click()
    await expect.element(page.getByTestId('trail-round').first()).toBeVisible()
    const sections = page.getByTestId('trail-round').elements()
    expect(sections[0]?.getAttribute('data-round-no')).toBe('2')
    expect(sections[0]?.querySelector('[data-effect]')?.getAttribute('data-effect')).toBe('revoked')
    // a first look revisited nothing, and says only that it ended
    expect(sections[1]?.querySelector('[data-effect]')).toBeNull()
  })

  it('puts the reviewer’s request on the claim, and both halves of it in the account', async () => {
    const asked = {
      requestId: REQUEST_ID,
      instanceId: INSTANCE_ID,
      requestNo: 1,
      instructions: '献血证只拍到正面，请补充盖章那一面。',
      requirements: [
        { key: 'f1', label: '献血证盖章面', kind: 'file' as const, required: true },
        { key: 'f2', label: '机构全称', kind: 'text' as const, required: true },
      ],
      requestedByName: '王敏',
      requestedAt: '2026-03-05T00:00:00.000Z',
    }
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [
              entry({
                status: 'in_review',
                currentReviewInstanceId: INSTANCE_ID,
                supplement: asked,
                capabilities: {
                  edit: { state: 'hidden' as const, reason: null },
                  submit: { state: 'hidden' as const, reason: null },
                  withdraw: { state: 'hidden' as const, reason: null },
                  appeal: { state: 'hidden' as const, reason: null },
                  abandon: { state: 'hidden' as const, reason: null },
                },
              }),
            ],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            entry: entry({ status: 'in_review' }),
            events: [],
            revisions: [
              {
                id: REVISION_ID,
                revisionNo: 1,
                itemRevisionId: REVISION_ID,
                payload: { summary: '入伍经历' },
                note: null,
                source: 'self',
                actorId: PARTICIPANT_ID,
                subjectId: PARTICIPANT_ID,
                attachments: [],
                createdAt: '2026-03-02T00:00:00.000Z',
              },
            ],
            rounds: [
              {
                id: INSTANCE_ID,
                roundNo: 1,
                state: 'active',
                outcome: null,
                revisionId: REVISION_ID,
                submittedAt: '2026-03-03T00:00:00.000Z',
                completedAt: null,
                events: [],
                supplements: [
                  {
                    id: REQUEST_ID,
                    requestNo: 1,
                    status: 'answered',
                    instructions: asked.instructions,
                    requirements: asked.requirements,
                    requestedBy: PARTICIPANT_ID,
                    requestedByName: '王敏',
                    requestedAt: asked.requestedAt,
                    answeredAt: '2026-03-06T00:00:00.000Z',
                    cancelledAt: null,
                    response: {
                      payload: { f2: '市中心血站城东采血点' },
                      attachments: [],
                      respondedAt: '2026-03-06T00:00:00.000Z',
                    },
                  },
                ],
              },
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    // the status the row wears is the one that is waiting on the reader
    await expect
      .element(page.getByTestId('entry-standing').first())
      .toHaveAttribute('data-entry-standing', 'awaiting_supplement')

    // the ask itself, in the reviewer's own words with every piece named,
    // waits in the drawer behind the claim's own row
    await page.getByRole('button', { name: /2024 年入伍/ }).click()
    await expect.element(page.getByTestId('supplement-ask')).toBeVisible()
    await expect
      .element(page.getByText('献血证只拍到正面，请补充盖章那一面。').first())
      .toBeVisible()
    await expect.element(page.getByText('献血证盖章面').first()).toBeVisible()

    // and the account carries the ask and the answer as two moments
    await page.getByRole('button', { name: /审核记录/ }).click()
    const kinds = async () => {
      await expect.element(page.getByTestId('trail-node').first()).toBeVisible()
      return page
        .getByTestId('trail-node')
        .elements()
        .map((node) => node.getAttribute('data-kind'))
    }
    expect(await kinds()).toEqual(expect.arrayContaining(['ask', 'answer', 'version']))
    // what was actually supplied, in the words the fixture gave it
    await expect.element(page.getByText('市中心血站城东采血点')).toBeVisible()
  })

  it('keeps every layer in the address, and takes it back out on close', async () => {
    // the layered addresses belong to the desk's two-pane layout
    await page.viewport(1280, 800)
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [entry({ status: 'rejected' })],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    // choosing a question is going somewhere: the address says which one,
    // so a reload lands back on it and a link carries it to somebody else
    await page.getByRole('button', { name: /^退役复学/ }).click()
    await vi.waitFor(() => expect(addressNow()).toContain(`open=${ITEM_ID}`))

    // and so are the two layers over it - state in a component survives
    // neither a reload nor the phone's back key
    await page.getByRole('button', { name: /2024 年入伍/ }).click()
    await vi.waitFor(() => expect(addressNow()).toContain(`detail=${ENTRY_ID}`))

    // closing takes the parameter out rather than leaving it empty: a spent
    // parameter left behind would open the layer again on the next reload,
    // and the layer underneath keeps its own
    await page.getByRole('button', { name: /关闭|Close/ }).click()
    // the layer leaves with its exit transition; give the address the same
    // patience the rest of the suite gives animations
    await vi.waitFor(() => expect(addressNow()).not.toContain('detail='), { timeout: 5000 })
    expect(addressNow()).toContain(`open=${ITEM_ID}`)

    await page.getByRole('button', { name: /2024 年入伍/ }).click()
    await page.getByRole('button', { name: '修改' }).click()
    await vi.waitFor(() => expect(addressNow()).toContain(`entry=${ENTRY_ID}`))
    await page
      .getByRole('dialog')
      .last()
      .getByRole('button', { name: '关闭对话框', exact: true })
      .click()
    await vi.waitFor(() => expect(addressNow()).not.toContain('entry='))
    expect(addressNow()).toContain(`open=${ITEM_ID}`)
  })

  // A save made on another device is refused here rather than written over,
  // and the way on is opening the claim again. The dialog stays mounted
  // between openings, so that opening has to start from the version that
  // stands now - not from the one the refused save was drawn on.
  it('reopens a claim saved elsewhere on the version that stands now', async () => {
    await page.viewport(1280, 800)
    const LATER = '66666666-6666-4666-8666-777777777777'
    let current = REVISION_ID
    const seen: (string | undefined)[] = []
    const revised = vi.fn((request: { payload: { expectedEntryRevisionId?: string } }) => {
      seen.push(request.payload.expectedEntryRevisionId)
      if (seen.length === 1) {
        // the other device's save lands before this one
        current = LATER
        return Effect.fail(
          Object.assign(new Error('ASSESSMENT_ENTRY_ACTION_REFUSED'), {
            _tag: 'ASSESSMENT_ENTRY_ACTION_REFUSED',
            action: 'edit',
            reason: 'entry-changed',
          }),
        )
      }
      return Effect.succeed({ entry: entry() })
    })
    const standing = () =>
      entry({ currentRevision: { ...entry().currentRevision!, id: current, revisionNo: 2 } })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [standing()],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        reviseEntry: revised,
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}&entry=${ENTRY_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    const save = () => page.getByRole('button', { name: '存为草稿', exact: false }).click()
    await expect.element(page.getByLabelText('事项说明', { exact: false })).toBeVisible()
    await save()
    await vi.waitFor(() => expect(revised).toHaveBeenCalledOnce())
    await page
      .getByRole('dialog')
      .last()
      .getByRole('button', { name: '关闭对话框', exact: true })
      .click()
    await vi.waitFor(() => expect(addressNow()).not.toContain('entry='))
    await vi.waitFor(() =>
      expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull(),
    )

    await page.getByRole('button', { name: /2024 年入伍/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: '继续填写' }).click()
    await expect.element(page.getByLabelText('事项说明', { exact: false })).toBeVisible()
    await save()
    await vi.waitFor(() => expect(revised).toHaveBeenCalledTimes(2))
    expect(seen).toEqual([REVISION_ID, LATER])
  })

  it('opens the form for the question that was clicked, wherever the address was', async () => {
    // the regression: opening a question AND starting a claim is one click
    // but two address layers, and two separate writes raced on the router's
    // snapshot - the second dropped the first, and with a group in ?open=
    // the dialog never opened at all. At a desk an address naming the
    // paper's root lands on its first question, and filing there writes both.
    await page.viewport(1280, 800)
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${GROUP_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await clickVisible('file-claim')
    // both layers landed in one write: the question and the fresh claim
    await vi.waitFor(() => expect(addressNow()).toContain(`open=${ITEM_ID}`))
    expect(addressNow()).toContain('entry=new')
    // and the form is the clicked question's own
    await expect.element(page.getByLabelText('事项说明', { exact: false })).toBeVisible()
  })

  it('says the places are used up where the way in stood', async () => {
    await screen(
      {
        listItems: () =>
          Effect.succeed({
            items: [
              item({
                maxEntries: 1,
                currentRevision: {
                  ...item().currentRevision!,
                  formConfig: {
                    fields: [
                      { key: 'summary', type: 'text', label: '事项说明', required: true },
                      { key: 'proof', type: 'attachment', label: '证明材料', maxCount: 2 },
                    ],
                  },
                },
              }),
            ],
            capabilities: { canManage: false },
          }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [
              entry({
                status: 'approved',
                files: [
                  {
                    id: '88888888-8888-4888-8888-888888888888',
                    filename: '退役证明.pdf',
                    declaredMime: 'application/pdf',
                    size: '204800',
                    status: 'bound' as const,
                  },
                ],
                currentRevision: {
                  ...entry().currentRevision!,
                  payload: {
                    summary: '2024 年入伍，2026 年退役复学',
                    proof: ['88888888-8888-4888-8888-888888888888'],
                  },
                },
                capabilities: {
                  edit: { state: 'hidden' as const, reason: null },
                  submit: { state: 'hidden' as const, reason: null },
                  withdraw: { state: 'hidden' as const, reason: null },
                  appeal: { state: 'available' as const, reason: null },
                  abandon: { state: 'hidden' as const, reason: null },
                },
              }),
            ],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    // the paper says the places are used, in a badge where the button stood
    // no way in left on this question
    expect(page.getByTestId('file-claim').elements()).toHaveLength(0)
    // the row counts the files; the files themselves are in the drawer
    await expect.element(page.getByTestId('claim-row').first()).toHaveAttribute('data-files', '1')
  })
})

describe('judging a submission', () => {
  const review = {
    id: INSTANCE_ID,
    state: 'active' as const,
    outcome: null,
    roundNo: 1,
    entryId: ENTRY_ID,
    batchId: BATCH_ID,
    itemId: ITEM_ID,
    itemTitle: '退役复学',
    participantName: '张三',
    businessNo: '2023011042',
    unitName: '软件2023级2班',
    unitPath: ['示例大学', '软件学院', '软件2023级2班'],
    submittedAt: '2026-03-03T00:00:00.000Z',
    completedAt: null,
    revision: {
      revisionNo: 1,
      payload: { summary: '入伍经历与退役时间' },
      note: null,
      attachments: [],
    },
    form: {
      itemType: 'evidence',
      formConfig: { fields: [{ key: 'summary', type: 'text', label: '事项说明' }] },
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
      worth: {
        each: '2.00',
        maxEntries: 1,
        groupName: '文体',
        groupCap: '10.00',
        materialRange: { start: '2026-03-01', end: '2026-09-01' },
      },
      siblings: [
        {
          entryId: ENTRY_ID,
          values: [{ label: '事项说明', value: '入伍经历与退役时间' }],
          status: 'in_review',
          current: true,
        },
      ],
      previous: null,
    },
    events: [
      {
        kind: 'submitted',
        actorId: PARTICIPANT_ID,
        actorName: '张三',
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
    capabilities: {
      canDecide: true,
      canCancelSupplement: false,
      canAnswerSupplement: false,
    },
  }

  const inboxRow = (over: Partial<Record<string, unknown>> = {}) => ({
    instanceId: INSTANCE_ID,
    entryId: ENTRY_ID,
    batchId: BATCH_ID,
    batchName: '2026 春季综测',
    itemId: ITEM_ID,
    itemTitle: '退役复学',
    participantName: '张三',
    businessNo: '2023011042',
    unitId: null,
    unitName: '软件2023级2班',
    roundNo: 1,
    route: 'normal' as const,
    values: [{ label: '事项说明', value: '入伍经历与退役时间', files: null }],
    attachmentCount: 0,
    submittedAt: '2026-03-03T00:00:00.000Z',
    ...over,
  })

  // What the reader's step has asked for, back or still out: the same key on
  // every row, named for what there is to do behind it - review what came
  // back, look at an ask still with the person who filed
  it('offers one key per ask, named for what waits behind it', async () => {
    const asked = (over: Record<string, unknown>) => ({
      requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      instanceId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
      entryId: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
      requestNo: 1,
      status: 'open' as const,
      participantName: '张三',
      businessNo: '2023100001',
      itemTitle: '退役复学',
      asks: ['退役证明'],
      requestedAt: '2026-03-03T00:00:00.000Z',
      answeredAt: null,
      ...over,
    })
    await screen(
      {
        // the queue itself is empty; the asks are what this view reads
        listReviewInbox: () => Effect.succeed({ items: [], nextCursor: null, handledToday: 0 }),
        listAwaitingSupplements: () =>
          Effect.succeed({
            items: [
              asked({}),
              asked({
                requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
                instanceId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
                status: 'answered' as const,
                participantName: '李四',
                answeredAt: '2026-03-04T00:00:00.000Z',
              }),
            ],
            nextCursor: null,
          }),
      },
      `/assessment/batches/${BATCH_ID}/reviews?view=asked`,
      [{ path: '/assessment/batches/:batchId/reviews', element: <ReviewInboxPage /> }],
    )
    const keys = page.getByTestId('awaiting-open')
    await expect.poll(() => keys.elements().length).toBe(2)
    const out = keys.elements().find((key) => key.dataset['answered'] === 'false')!
    const back = keys.elements().find((key) => key.dataset['answered'] === 'true')!
    // one key, whichever way the ask stands
    expect(out.className).toBe(back.className)
    // and each found by the name a reader finds it by
    await expect.element(page.getByRole('button', { name: '查看' })).toBeVisible()
    await expect.element(page.getByRole('button', { name: '审核' })).toBeVisible()
    expect(page.getByRole('button', { name: '查看' }).element()).toBe(out)
    expect(page.getByRole('button', { name: '审核' }).element()).toBe(back)
  })

  it('walks from the queue to one submission and approves it', async () => {
    let refreshes = 0
    let releaseRefresh: () => void = () => undefined
    const refreshing = new Promise<void>((resolve) => {
      releaseRefresh = resolve
    })
    const decided = vi.fn(() =>
      Effect.succeed({ review: { ...review, state: 'completed' as const, outcome: 'approved' } }),
    )
    await screen(
      {
        listReviewInbox: () =>
          Effect.promise(async () => {
            if (decided.mock.calls.length > 0) {
              refreshes += 1
              await refreshing
            }
            return {
              items: [
                inboxRow(),
                inboxRow({
                  instanceId: '88888888-8888-4888-8888-888888888888',
                  batchId: '99999999-9999-4999-8999-999999999999',
                  batchName: '别的批次',
                  itemTitle: '不该出现',
                  participantName: '李四',
                }),
              ],
              nextCursor: null,
              handledToday: 0,
            }
          }),
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews`,
      [
        { path: '/assessment/batches/:batchId/reviews', element: <ReviewInboxPage /> },
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    // the queue shows this batch's work and nobody else's, and one filing
    // is laid out whole under its question, with no list to step through
    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    expect(page.getByText('不该出现').elements()).toHaveLength(0)

    // the row itself opens the workbench; the filed answer stands under its
    // own label in the reading pane
    await page.getByRole('button', { name: /张三/ }).click()
    await expect.element(page.getByText('入伍经历与退役时间').first()).toBeVisible()
    // choosing is not submitting: 通过 opens the act's own panel, where the
    // opinion is optional, and only the panel's confirm stages anything -
    // then for five seconds the pill offers the way back
    await page.getByRole('button', { name: /^通过/ }).click()
    expect(decided).not.toHaveBeenCalled()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^通过/ })
      .click()
    await expect
      .element(page.getByTestId('decision-staged'))
      .toHaveAttribute('data-decision', 'approve')
    expect(decided).not.toHaveBeenCalled()
    // the run had one submission, so the closing screen is already up
    await expect.element(page.getByTestId('run-done')).toHaveAttribute('data-handled', '0')
    await expect.element(page.getByTestId('run-done')).toHaveAttribute('data-unconfirmed', '1')
    await expect.element(page.getByRole('heading', { name: '1 条审核结果尚未确认' })).toBeVisible()
    await expect.element(page.getByTestId('review-done-left')).toHaveAttribute('data-count', '0')
    expect(page.getByTestId('review-next-run').elements()).toHaveLength(0)
    expect(decided).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })
    await expect.element(page.getByTestId('run-done')).toHaveAttribute('data-handled', '1')
    await expect.element(page.getByTestId('run-done')).toHaveAttribute('data-unconfirmed', '0')
    await expect
      .element(page.getByRole('heading', { name: '当前分组的 1 条申报已全部审核' }))
      .toBeVisible()
    await expect.poll(() => refreshes).toBeGreaterThan(0)
    try {
      await expect.element(page.getByTestId('run-done')).toBeVisible()
      expect(page.getByTestId('act-approve').elements()).toHaveLength(0)
    } finally {
      releaseRefresh()
    }
    expect((decided.mock.calls[0] as unknown[])[0]).toMatchObject({
      payload: { decision: 'approve' },
    })
  })

  it('keeps the filters when moving from a finished run to the next group', async () => {
    await page.viewport(1440, 900)
    const other = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const unit = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const reads: Array<Record<string, unknown>> = []
    const rows = [
      inboxRow({ unitId: unit, roundNo: 2 }),
      inboxRow({
        instanceId: other,
        itemId: ITEM2_ID,
        itemTitle: '第二项目',
        unitId: unit,
        roundNo: 2,
      }),
      inboxRow({
        instanceId: REQUEST_ID,
        itemId: ITEM3_ID,
        itemTitle: '不匹配',
        unitId: unit,
        roundNo: 1,
      }),
    ]
    await screen(
      {
        listReviewInbox: ({ query }: { query: Record<string, unknown> }) => {
          reads.push(query)
          return Effect.succeed({ items: rows, nextCursor: null, handledToday: 0 })
        },
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: () =>
          Effect.succeed({
            review: { ...review, state: 'completed' as const, outcome: 'approved' },
          }),
      },
      `/assessment/batches/${BATCH_ID}/reviews?unit=${unit}&mark=resubmitted&q=${encodeURIComponent('张三')}`,
      [
        { path: '/assessment/batches/:batchId/reviews', element: <ReviewInboxPage /> },
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )
    await page.getByTestId('queue-run').first().click()
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-total', '1')
    await page.getByRole('button', { name: /^通过/ }).click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^通过/ })
      .click()
    await expect.element(page.getByTestId('run-done')).toBeVisible()
    await expect.element(page.getByTestId('review-done-left')).toHaveAttribute('data-count', '1')
    await page.getByTestId('review-next-run').click()
    await expect.poll(addressNow).toContain(other)
    // The position counts the completed work from this sitting too.
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-total', '2')
    await expect
      .poll(() => reads.find((read) => read.focus === other))
      .toMatchObject({
        itemId: ITEM2_ID,
        unitId: unit,
        mark: 'resubmitted',
        search: '张三',
      })
  })

  it('excludes staged and confirmed decisions from filtered navigation', async () => {
    await page.viewport(1440, 900)
    const other = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const unit = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const reads: Array<Record<string, unknown>> = []
    const decided = vi.fn(() =>
      Effect.succeed({ review: { ...review, state: 'completed' as const, outcome: 'approved' } }),
    )
    const rows = [
      inboxRow({ unitId: unit, roundNo: 2 }),
      inboxRow({ instanceId: other, unitId: unit, roundNo: 2 }),
      inboxRow({ instanceId: REQUEST_ID, unitId: unit, roundNo: 1 }),
    ]
    await screen(
      {
        listReviewInbox: ({ query }: { query: Record<string, unknown> }) => {
          reads.push(query)
          return Effect.succeed({ items: rows, nextCursor: null, handledToday: 0 })
        },
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews?unit=${unit}&mark=resubmitted&q=${encodeURIComponent('张三')}`,
      [
        { path: '/assessment/batches/:batchId/reviews', element: <ReviewInboxPage /> },
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )
    await page.getByTestId('queue-run').first().click()
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-total', '2')
    await page.getByRole('button', { name: /^通过/ }).click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^通过/ })
      .click()
    await expect.poll(addressNow).toContain(other)
    await expect
      .poll(() =>
        reads.find(
          (read) =>
            read.focus === other &&
            Array.isArray(read.exclude) &&
            read.exclude.includes(INSTANCE_ID),
        ),
      )
      .toMatchObject({
        itemId: ITEM_ID,
        unitId: unit,
        mark: 'resubmitted',
        search: '张三',
        exclude: [INSTANCE_ID],
      })
    await userEvent.keyboard('k')
    expect(addressNow()).toContain(other)
    await userEvent.keyboard('j')
    expect(addressNow()).toContain(other)
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })
    await userEvent.keyboard('k')
    expect(addressNow()).toContain(other)
    await userEvent.keyboard('j')
    expect(addressNow()).toContain(other)
  })

  it('sends one decision per press, however it was pressed', async () => {
    const decided = vi.fn(() =>
      Effect.succeed({ review: { ...review, state: 'completed' as const, outcome: 'rejected' } }),
    )
    await screen(
      {
        listReviewInbox: () =>
          Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    // ⌘↵ inside the dialog belongs to the dialog: the page listens for the
    // same chord, and both answering it staged a decision and then told the
    // reviewer to choose one
    await page.getByRole('button', { name: /退回/ }).click()
    // the word this dialog refuses to go without says so before it is asked
    // for, and says it to a reader and not only to the eye
    await expect
      .element(page.getByLabelText('审核意见', { exact: false }))
      .toHaveAttribute('aria-required')
    await page.getByLabelText('审核意见', { exact: false }).fill('证书缺少落款。')
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /确认退回/ })
      .click()
    // and the window sends it exactly once, however many times React runs
    // the state updaters around it
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })
    await new Promise((settle) => setTimeout(settle, 600))
    expect(decided).toHaveBeenCalledOnce()
  })

  it('refuses to send back without a word for the student', async () => {
    const decided = vi.fn(() =>
      Effect.succeed({ review: { ...review, state: 'completed' as const, outcome: 'rejected' } }),
    )
    await screen(
      {
        listReviewInbox: () =>
          Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    await page.getByRole('button', { name: /退回/ }).click()
    const confirm = page.getByRole('dialog').getByRole('button', { name: /确认退回/ })
    await expect.element(confirm).toBeDisabled()
    await page.getByLabelText('审核意见', { exact: false }).fill('证明日期与填报不符，请核对。')
    await expect.element(confirm).toBeEnabled()
    await confirm.click()
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })
    expect((decided.mock.calls[0] as unknown[])[0]).toMatchObject({
      payload: { decision: 'reject', comment: '证明日期与填报不符，请核对。' },
    })
  })

  it('puts a send-back that did not go through back in the queue, words and all', async () => {
    const decided = vi.fn(() =>
      Effect.fail(
        apiError('ASSESSMENT_ENTRY_ACTION_REFUSED', { action: 'decide', reason: 'phase-closed' }),
      ),
    )
    await screen(
      {
        listReviewInbox: () =>
          Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    await page.getByRole('button', { name: /退回/ }).click()
    await page.getByLabelText('审核意见', { exact: false }).fill('证书缺少落款。')
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /确认退回/ })
      .click()
    // staged: the run is over for now, with the one send-back in it
    await expect.element(page.getByTestId('run-done')).toHaveAttribute('data-handled', '0')
    await expect.element(page.getByTestId('run-done')).toHaveAttribute('data-unconfirmed', '1')
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })

    // it did not go through, so it was not handled: the submission is back
    // on the bench, and the send-back reopens with what was written
    await vi.waitFor(() => expect(page.getByTestId('run-done').elements()).toHaveLength(0))
    await page.getByRole('button', { name: /退回/ }).click()
    await expect
      .element(page.getByLabelText('审核意见', { exact: false }))
      .toHaveValue('证书缺少落款。')
  }, 30_000)

  it('reopens a send-back that did not go through with the advice it carried', async () => {
    const decided = vi.fn(() =>
      Effect.fail(
        apiError('ASSESSMENT_ENTRY_ACTION_REFUSED', { action: 'decide', reason: 'phase-closed' }),
      ),
    )
    await screen(
      {
        listReviewInbox: () =>
          Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    await page.getByRole('button', { name: /退回/ }).click()
    await page.getByLabelText('审核意见', { exact: false }).fill('日期写错了。')
    await page.getByRole('checkbox', { name: /附加修改建议/ }).click()
    await page
      .getByRole('dialog')
      .getByRole('textbox', { name: '事项说明' })
      .fill('入伍与退役的准确日期')
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /确认退回/ })
      .click()
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })
    expect((decided.mock.calls[0] as unknown[])[0]).toMatchObject({
      payload: { suggestedPayload: { summary: '入伍与退役的准确日期' } },
    })

    // back on the bench, and the advice comes back with the words
    await vi.waitFor(() => expect(page.getByTestId('run-done').elements()).toHaveLength(0))
    await page.getByRole('button', { name: /退回/ }).click()
    await expect.element(page.getByRole('checkbox', { name: /附加修改建议/ })).toBeChecked()
    await expect
      .element(page.getByRole('dialog').getByRole('textbox', { name: '事项说明' }))
      .toHaveValue('入伍与退役的准确日期')
  }, 30_000)

  // a field key is the administrator's word, and `constructor` is one every
  // object answers to: read plainly, the advice grid found `Object` in an
  // untouched box and fell over trying to trim it
  it('offers advice on a field keyed by a name every object answers to', async () => {
    const decided = vi.fn(() =>
      Effect.succeed({ review: { ...review, state: 'completed' as const, outcome: 'rejected' } }),
    )
    const odd = {
      ...review,
      revision: { ...review.revision, payload: { summary: '入伍经历与退役时间' } },
      form: {
        itemType: 'evidence',
        formConfig: {
          fields: [
            { key: 'summary', type: 'text', label: '事项说明' },
            { key: 'constructor', type: 'text', label: '所在部队' },
          ],
        },
      },
    }
    await screen(
      {
        listReviewInbox: () =>
          Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
        getReviewInstance: () => Effect.succeed({ review: odd }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    await page.getByRole('button', { name: /退回/ }).click()
    await page.getByLabelText('审核意见', { exact: false }).fill('请补充部队名称。')
    await page.getByRole('checkbox', { name: /附加修改建议/ }).click()
    const unit = page.getByRole('dialog').getByRole('textbox', { name: '所在部队' })
    await expect.element(unit).toHaveValue('')
    await unit.fill('某部')
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /确认退回/ })
      .click()
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })
    const sent = (
      decided.mock.calls[0] as unknown as [{ payload: { suggestedPayload: object } }]
    )[0].payload.suggestedPayload as Record<string, unknown>
    expect(Object.hasOwn(sent, 'constructor')).toBe(true)
    expect(sent['constructor']).toBe('某部')
  }, 30_000)

  it('keeps the words of two send-backs that did not go through apart', async () => {
    const OTHER_ID = '99999999-6666-4666-8666-666666666666'
    const decided = vi.fn(() =>
      Effect.fail(
        apiError('ASSESSMENT_ENTRY_ACTION_REFUSED', { action: 'decide', reason: 'phase-closed' }),
      ),
    )
    const other = { ...review, id: OTHER_ID, participantName: '李四', businessNo: '2023011043' }
    await screen(
      {
        listReviewInbox: () =>
          Effect.succeed({
            items: [
              inboxRow(),
              inboxRow({ instanceId: OTHER_ID, participantName: '李四', businessNo: '2023011043' }),
            ],
            nextCursor: null,
            handledToday: 0,
          }),
        getReviewInstance: (request: { params: { instanceId: string } }) =>
          Effect.succeed({ review: request.params.instanceId === OTHER_ID ? other : review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    const sendBack = async (words: string) => {
      await page.getByRole('button', { name: /退回/ }).click()
      await page.getByLabelText('审核意见', { exact: false }).fill(words)
      await page
        .getByRole('dialog')
        .getByRole('button', { name: /确认退回/ })
        .click()
    }
    await sendBack('第一件缺少落款。')
    // staging one moves the bench on to the next
    await vi.waitFor(() => expect(addressNow()).toContain(OTHER_ID))
    await sendBack('第二件日期不符。')
    await vi.waitFor(() => expect(decided).toHaveBeenCalledTimes(2), { timeout: 12_000 })
    await vi.waitFor(() => expect(page.getByTestId('run-done').elements()).toHaveLength(0))

    // both came back, each with its own words: the one the bench stands on,
    // and the other one step along the queue
    const said: Record<string, string> = {
      [INSTANCE_ID]: '第一件缺少落款。',
      [OTHER_ID]: '第二件日期不符。',
    }
    const reopen = async (id: string) => {
      await vi.waitFor(() => expect(addressNow()).toContain(id))
      await page.getByRole('button', { name: /退回/ }).click()
      await expect.element(page.getByLabelText('审核意见', { exact: false })).toHaveValue(said[id])
      await page
        .getByRole('dialog')
        .getByRole('button', { name: /取消/ })
        .click()
      await vi.waitFor(() => expect(page.getByRole('dialog').elements()).toHaveLength(0))
    }
    const second = addressNow().includes(OTHER_ID)
    await reopen(second ? OTHER_ID : INSTANCE_ID)
    await userEvent.keyboard(second ? 'k' : 'j')
    await reopen(second ? INSTANCE_ID : OTHER_ID)
  }, 45_000)

  it('does not count a round somebody else settled first as handled here', async () => {
    const decided = vi.fn(() => Effect.fail(apiError('ASSESSMENT_REVIEW_CONFLICT')))
    await screen(
      {
        listReviewInbox: () =>
          Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    await page.getByRole('button', { name: /退回/ }).click()
    await page.getByLabelText('审核意见', { exact: false }).fill('证书缺少落款。')
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /确认退回/ })
      .click()
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })
    await expect.element(page.getByTestId('run-done')).toHaveAttribute('data-handled', '0')
  }, 30_000)

  it('builds a supplement ask from the keyboard alone', async () => {
    await screen(
      {
        listReviewInbox: () =>
          Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
        getReviewInstance: () => Effect.succeed({ review }),
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    await page.getByTestId('act-supplement').click()
    const panel = page.getByRole('dialog')
    await expect.element(panel).toBeVisible()

    // one requirement row to start with; ⌥T asks for a written answer and
    // hands the cursor to the new row's name
    await vi.waitFor(() => expect(document.querySelectorAll('[data-piece-slot]')).toHaveLength(1))
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyT', altKey: true, bubbles: true }),
    )
    await vi.waitFor(() => expect(document.querySelectorAll('[data-piece-slot]')).toHaveLength(2))
    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute('data-piece-slot')).toBe('2'),
    )

    // ⌥1 walks back to the first row's name without the mouse
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Digit1', altKey: true, bubbles: true }),
    )
    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute('data-piece-slot')).toBe('1'),
    )
  })

  it('picks a reason by its digit, shows it picked, and sends its words', async () => {
    const decided = vi.fn(() =>
      Effect.succeed({ review: { ...review, state: 'completed' as const, outcome: 'rejected' } }),
    )
    await screen(
      {
        getBatch: () =>
          Effect.succeed({
            batch: {
              ...batch(),
              reviewReasons: { reject: ['材料不清晰', '与已有申报重复'], escalate: [] },
            },
          }),
        listReviewInbox: () =>
          Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    await page.getByRole('button', { name: /退回/ }).click()
    const confirm = page.getByRole('dialog').getByRole('button', { name: /确认退回/ })
    await expect
      .element(page.getByRole('dialog').getByText('材料不清晰', { exact: false }))
      .toBeVisible()

    // the focus rests on the dialog, not on the first option: a ring there
    // reads as "this one is chosen" when nothing is
    expect(document.activeElement?.closest('[data-slot="toggle-group"]')).toBeNull()

    // the second reason answers to its digit, and the pick is worn solid
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: '2', code: 'Digit2', bubbles: true }),
    )
    await vi.waitFor(() => {
      const picked = document.querySelector('[data-state="on"]')
      expect(picked?.textContent).toContain('与已有申报重复')
      expect(picked?.querySelector('svg')).not.toBeNull()
    })
    // the pick hands the cursor to the words: digits first, sentence next
    expect(document.activeElement?.tagName).toBe('TEXTAREA')

    // a reason alone does not send: the written word is still required
    await expect.element(confirm).toBeDisabled()
    await page.getByLabelText('审核意见', { exact: false }).fill('与三月的献血申报是同一件事。')
    await confirm.click()
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })
    expect((decided.mock.calls[0] as unknown[])[0]).toMatchObject({
      payload: {
        decision: 'reject',
        reason: '与已有申报重复',
        comment: '与三月的献血申报是同一件事。',
      },
    })
  })
})

describe('reading one’s standing', () => {
  it('shows the total, each group, and why a line does not count', async () => {
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        getMyResult: () =>
          Effect.succeed({
            mode: 'provisional' as const,
            total: '2.00',
            groups: [
              {
                groupId: GROUP_ID,
                parentGroupId: null,
                depth: 0,
                name: '文体',
                itemsTotal: '3.00',
                childrenTotal: '0',
                raw: '3.00',
                final: '2.00',
                cap: '2.00',
                floor: null,
              },
            ],
            lines: [
              {
                lineId: `entry:${ENTRY_ID}`,
                kind: 'entry' as const,
                label: '退役复学',
                value: '3.00',
                itemId: ITEM_ID,
              },
              {
                lineId: `grp:${GROUP_ID}:cap`,
                kind: 'group-adjustment' as const,
                label: '文体',
                value: '-1.00',
              },
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-result`,
      [{ path: '/assessment/batches/:batchId/my-result', element: <MyResultPage /> }],
    )

    // At a desk, where the ledger draws all three of its figures: on a phone
    // the two a group is made OF are not drawn at all, since the figure
    // beside the name already says what the group came to.
    await page.viewport(1280, 800)
    // the ledger speaks with two decimals throughout
    await expect.element(page.getByText('2.00', { exact: true }).first()).toBeVisible()
    await expect.element(page.getByTestId('result-total')).toHaveAttribute('data-total', '2.00')
    await expect.element(page.getByText('3.00', { exact: true }).first()).toBeVisible()
    // the limit is one line, worded from the group's own figures
    await expect.element(page.getByTestId('group-adjustment')).toBeVisible()
    await expect.element(page.getByText('-1.00', { exact: true })).toBeVisible()
  })
})

describe('the phase gate on the paper', () => {
  const shut = { state: 'blocked' as const, reason: 'phase-closed' }
  const openGate = { state: 'available' as const, reason: null }
  const withdrawable = () =>
    entry({
      status: 'in_review',
      capabilities: {
        edit: { state: 'hidden' as const, reason: null },
        submit: { state: 'hidden' as const, reason: null },
        withdraw: { state: 'available' as const, reason: null },
        appeal: { state: 'hidden' as const, reason: null },
        abandon: { state: 'hidden' as const, reason: null },
      },
    })

  it('renders a shut create as its reason, never as a trap', async () => {
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [],
            filing: [{ itemId: ITEM_ID, create: shut, submit: shut }],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    // the empty question says why in place of its key, and no key to start
    // a claim is left anywhere on screen, greyed or not
    await expect
      .element(page.getByTestId('entries-tray'))
      .toHaveAttribute('data-reason', 'phase-closed')
    expect(page.getByTestId('file-claim').elements()).toHaveLength(0)
    await page.viewport(1280, 800)
    await expect
      .element(page.getByTestId('entries-tray'))
      .toHaveAttribute('data-reason', 'phase-closed')
    expect(page.getByTestId('file-claim').elements()).toHaveLength(0)
  })

  it('shuts the handing-on half of the dialog while drafts stay open', async () => {
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [],
            filing: [{ itemId: ITEM_ID, create: openGate, submit: shut }],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    await clickVisible('file-claim')
    const handOn = page.getByTestId('save-and-submit')
    await expect.element(handOn).toBeDisabled()
    await expect.element(handOn).toHaveAttribute('data-gate', 'blocked')
    await expect.element(page.getByRole('button', { name: '保存为草稿' })).toBeEnabled()
    // why, beside the shut key and on a phone too: handing on, held by the
    // stage the round names
    const held = page.getByTestId('entry-held')
    await expect.element(held).toBeVisible()
    await expect.element(held).toHaveAttribute('data-acts', 'submit')
    await expect.element(held).toHaveAttribute('data-reason', 'phase-closed')
    await expect.element(held).toMatchTextContent(batch().currentPhaseName!)
  })

  it('asks the one-way withdraw in the destructive register', async () => {
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [withdrawable()],
            filing: [{ itemId: ITEM_ID, create: shut, submit: shut }],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await page.getByRole('button', { name: /2024 年入伍/ }).click()
    const drawer = page.getByRole('dialog')
    await expect.element(drawer).toBeVisible()
    await drawer.getByRole('button', { name: '撤回提交' }).click()
    await expect.element(page.getByRole('alertdialog')).toBeVisible()
    await expect
      .element(page.getByTestId('confirm-accept'))
      .toHaveAttribute('data-tone', 'destructive')
  })

  // Editing and handing in are two gates. A claim sent back is rewritten and
  // handed in from the form - but with editing shut and handing in open the
  // form is no way in, and the one press the server would take needs a key.
  it.each([
    ['shut', shut, 1],
    ['open', openGate, 0],
  ] as const)(
    'hands a sent-back claim in from the drawer only while editing is %s',
    async (_editing, edit, keys) => {
      const submitted = vi.fn(() => Effect.succeed({ entry: entry({ status: 'in_review' }) }))
      const returned = entry({
        status: 'needs_revision',
        capabilities: {
          edit,
          submit: openGate,
          withdraw: { state: 'hidden' as const, reason: null },
          appeal: { state: 'hidden' as const, reason: null },
          abandon: { state: 'available' as const, reason: null },
        },
      })
      await screen(
        {
          listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
          listMyEntries: () =>
            Effect.succeed({
              participantId: PARTICIPANT_ID,
              entries: [returned],
              filing: [{ itemId: ITEM_ID, create: openGate, submit: openGate }],
              nextCursor: null,
              attention: { unreadEntryIds: [] },
            }),
          setEntryStatus: submitted,
        },
        `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
        [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
      )

      await page.getByRole('button', { name: /2024 年入伍/ }).click()
      const drawer = page.getByRole('dialog')
      await expect.element(drawer.getByRole('button', { name: '修改' })).toBeInTheDocument()
      expect(drawer.getByRole('button', { name: '重新提交' }).elements()).toHaveLength(keys)
      if (keys === 0) return
      await drawer.getByRole('button', { name: '重新提交' }).click()
      await page.getByTestId('confirm-accept').click()
      await vi.waitFor(() => expect(submitted).toHaveBeenCalledOnce())
      expect(
        (submitted.mock.calls[0] as unknown as [{ payload: { status: string } }])[0].payload.status,
      ).toBe('in_review')
    },
  )

  it('keeps the ordinary withdraw in the ordinary register', async () => {
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [withdrawable()],
            filing: [{ itemId: ITEM_ID, create: openGate, submit: openGate }],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await page.getByRole('button', { name: /2024 年入伍/ }).click()
    const drawer = page.getByRole('dialog')
    await expect.element(drawer).toBeVisible()
    await drawer.getByRole('button', { name: '撤回提交' }).click()
    await expect.element(page.getByRole('alertdialog')).toBeVisible()
    await expect.element(page.getByTestId('confirm-accept')).toHaveAttribute('data-tone', 'default')
  })

  // A key the stage has greyed says which act it holds and in which stage:
  // on the key for a pointer, and above the keys where a phone can read it.
  // One stage holding several acts is said once, naming them all.
  const hidden = { state: 'hidden' as const, reason: null }
  const phase = batch().currentPhaseName!

  it('names the acts a stage holds on a claim, and the stage', async () => {
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [
              entry({
                capabilities: {
                  edit: shut,
                  submit: shut,
                  withdraw: hidden,
                  appeal: hidden,
                  abandon: shut,
                },
              }),
            ],
            filing: [{ itemId: ITEM_ID, create: shut, submit: shut }],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}&detail=${ENTRY_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    const drawer = page.getByRole('dialog')
    const held = drawer.getByTestId('entry-held')
    await expect.element(held).toBeVisible()
    expect(drawer.getByTestId('entry-held').elements()).toHaveLength(1)
    await expect.element(held).toHaveAttribute('data-acts', 'edit submit abandon')
    await expect.element(held).toHaveAttribute('data-why', 'phase')
    await expect.element(held).toMatchTextContent(phase)
    // and on the shut key itself, said about that key's own act
    const key = drawer.getByRole('button', { name: '提交审核' })
    await expect.element(key).toBeDisabled()
    await expect.element(key).toHaveAttribute('data-act', 'submit')
    await userEvent.hover(document.querySelector('[data-blocked="submit"]')!)
    await expect.element(page.getByRole('tooltip')).toMatchTextContent(phase)
  })

  it('says which act a stage refused after the press, and the stage', async () => {
    const refused = vi.fn(() =>
      Effect.fail(
        Object.assign(new Error('ASSESSMENT_ENTRY_ACTION_REFUSED'), {
          _tag: 'ASSESSMENT_ENTRY_ACTION_REFUSED',
          action: 'withdraw',
          reason: 'phase-closed',
        }),
      ),
    )
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [withdrawable()],
            filing: [{ itemId: ITEM_ID, create: openGate, submit: openGate }],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        setEntryStatus: refused,
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}&detail=${ENTRY_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await page.getByRole('dialog').getByRole('button', { name: '撤回提交' }).click()
    await page.getByTestId('confirm-accept').click()
    await vi.waitFor(() => expect(refused).toHaveBeenCalledOnce())
    const toast = () => document.querySelector('[data-sonner-toast]')?.textContent ?? ''
    await expect.poll(toast).toContain(phase)
    expect(toast()).not.toContain(zhCN['entry_refusePhaseClosed'])
  })

  // the account opens the same drawer, and a stage holds the same acts there
  it('names what a stage holds in the drawer the account opens', async () => {
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [
              entry({
                status: 'approved',
                capabilities: {
                  edit: hidden,
                  submit: hidden,
                  withdraw: hidden,
                  appeal: shut,
                  abandon: shut,
                },
              }),
            ],
            filing: [{ itemId: ITEM_ID, create: shut, submit: shut }],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-result?detail=${ENTRY_ID}`,
      [{ path: '/assessment/batches/:batchId/my-result', element: <MyResultPage /> }],
    )

    const held = page.getByRole('dialog').getByTestId('entry-held')
    await expect.element(held).toHaveAttribute('data-acts', 'abandon appeal')
    await expect.element(held).toHaveAttribute('data-why', 'phase')
    await expect.element(held).toMatchTextContent(phase)
  })
})

// The facts under a claim's name wrap on a phone. A divider between two of
// them belongs to neither line once they part: none may end a line, and
// none may start one.
describe('the head of a claim’s drawer', () => {
  it('never leaves a divider at the start or the end of a line', async () => {
    await page.viewport(390, 844)
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [entry({ status: 'approved' })],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}&detail=${ENTRY_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await expect.element(page.getByRole('dialog')).toBeVisible()
    await expect.poll(() => document.querySelectorAll('[data-head-fact]').length).toBe(3)
    const facts = [...document.querySelectorAll<HTMLElement>('[data-head-fact]')]
    const clip = facts[0]!.parentElement!.parentElement!.getBoundingClientRect()
    const boxes = facts.map((fact) => fact.getBoundingClientRect())
    // the case proves nothing unless the facts do wrap at this width
    expect(new Set(boxes.map((box) => Math.round(box.top))).size).toBeGreaterThan(1)
    facts.forEach((fact, at) => {
      const rule = fact.firstElementChild!.getBoundingClientRect()
      const leads = !boxes.some(
        (other, index) =>
          index !== at && Math.abs(other.top - boxes[at]!.top) < 2 && other.right <= rule.left,
      )
      // a fact that starts a line keeps its divider outside what is seen
      if (leads) expect(rule.right, fact.dataset['headFact']).toBeLessThanOrEqual(clip.left + 0.5)
      else expect(rule.left, fact.dataset['headFact']).toBeGreaterThanOrEqual(clip.left)
    })
  })
})

// Giving a claim up while something runs on it names what runs (ruling of
// 2026-09-25 #16): an appeal the owner made, or a re-examination staff
// opened, which the owner never asked for and must not be told was theirs.
describe('what giving up a contested claim says', () => {
  it.each([
    ['appeal', 'appeal-and-result'],
    ['reopen', 'reopen-and-result'],
  ] as const)('names a running %s as what ends with it', async (origin, consequence) => {
    const running = entry({
      status: 'approved',
      currentReviewInstanceId: 'ri-2',
      openRound: { origin },
      capabilities: {
        edit: { state: 'hidden' as const, reason: null },
        submit: { state: 'hidden' as const, reason: null },
        withdraw: { state: 'hidden' as const, reason: null },
        appeal: { state: 'hidden' as const, reason: null },
        abandon: { state: 'available' as const, reason: null },
      },
    })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [running],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    await page.getByTestId('claim-row').first().click()
    const drawer = page.getByRole('dialog')
    await expect.element(drawer).toBeVisible()
    await drawer.getByRole('button', { name: '放弃申报' }).click()
    const asked = page.getByRole('alertdialog')
    await expect.element(asked).toBeVisible()
    // which case the question speaks to, by its hook rather than its words
    await expect
      .poll(() =>
        asked.element().querySelector('[data-consequence]')?.getAttribute('data-consequence'),
      )
      .toBe(consequence)
    await expect
      .element(page.getByTestId('confirm-accept'))
      .toHaveAttribute('data-tone', 'destructive')
  })
})

describe('the paper while the score is out of reach', () => {
  const INNER_ID = '77777777-7777-4777-8777-7777777777aa'
  // a paper with a section under its root, so a band carries a ledger
  const groups = () =>
    Effect.succeed({
      groups: [
        {
          id: GROUP_ID,
          parentGroupId: null,
          name: '文体活动',
          cap: '10.00',
          floor: null,
          sortOrder: 0,
          itemCount: 0,
        },
        {
          id: INNER_ID,
          parentGroupId: GROUP_ID,
          name: '竞赛',
          cap: '6.00',
          floor: null,
          sortOrder: 0,
          itemCount: 1,
        },
      ],
      version: 1,
      capabilities: { canManage: false },
    })

  it('keeps filing open and draws no score at all, then asks again', async () => {
    let computable = false
    const standing = vi.fn(() =>
      computable
        ? Effect.succeed({
            mode: 'provisional' as const,
            total: '2.00',
            groups: [],
            lines: [],
          })
        : Effect.fail(apiError('ASSESSMENT_SCORING_UNAVAILABLE')),
    )
    await screen(
      {
        listItems: () =>
          Effect.succeed({
            items: [item({ scoreGroupId: INNER_ID })],
            capabilities: { canManage: false },
          }),
        listScoreGroups: groups,
        getMyResult: standing,
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    // the paper and its way in stand
    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    await expect.element(page.getByTestId('file-claim').first()).toBeInTheDocument()
    await expect
      .element(page.getByTestId('standing-unavailable'))
      .toHaveAttribute('data-standing', 'unavailable')
    // and no ledger claims a figure it never read
    const ledgers = () =>
      [...document.querySelectorAll('[data-scored]')].map((one) => one.getAttribute('data-scored'))
    expect(ledgers().length).toBeGreaterThan(0)
    expect(new Set(ledgers())).toEqual(new Set(['false']))

    computable = true
    await page.getByTestId('standing-unavailable').getByRole('button').click()
    await vi.waitFor(() =>
      expect(page.getByTestId('standing-unavailable').elements()).toHaveLength(0),
    )
    expect(new Set(ledgers())).toEqual(new Set(['true']))
  })

  it('says the score may be behind when a later read of it fails', async () => {
    let computable = true
    const standing = vi.fn(() =>
      computable
        ? Effect.succeed({
            mode: 'provisional' as const,
            total: '2.00',
            groups: [],
            lines: [],
          })
        : Effect.fail(apiError('ASSESSMENT_SCORING_UNAVAILABLE')),
    )
    await screen(
      {
        listItems: () =>
          Effect.succeed({
            items: [item({ scoreGroupId: INNER_ID })],
            capabilities: { canManage: false },
          }),
        listScoreGroups: groups,
        getMyResult: standing,
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    expect(page.getByTestId('standing-unavailable').elements()).toHaveLength(0)

    // read again in the background, and this time it cannot be computed
    computable = false
    const before = standing.mock.calls.length
    window.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(standing.mock.calls.length).toBeGreaterThan(before))

    // what was read stays, and says it may be behind, with the way to ask again
    await expect
      .element(page.getByTestId('standing-unavailable'))
      .toHaveAttribute('data-standing', 'stale')
    computable = true
    await page.getByTestId('standing-unavailable').getByRole('button').click()
    await vi.waitFor(() =>
      expect(page.getByTestId('standing-unavailable').elements()).toHaveLength(0),
    )
  })

  it('keeps an open form when a later read of the score fails', async () => {
    let computable = true
    const standing = vi.fn(() =>
      computable
        ? Effect.succeed({
            mode: 'provisional' as const,
            total: '0.00',
            groups: [],
            lines: [],
          })
        : Effect.fail(apiError('ASSESSMENT_SCORING_UNAVAILABLE')),
    )
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        getMyResult: standing,
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    await clickVisible('file-claim')
    const said = page.getByLabelText('事项说明', { exact: false })
    await said.fill('2024 年入伍，2026 年退役复学')

    // the tab comes back into view: every read is asked again, and this
    // time the score cannot be computed
    computable = false
    const before = standing.mock.calls.length
    window.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(standing.mock.calls.length).toBeGreaterThan(before))
    await new Promise((settle) => setTimeout(settle, 300))

    await expect.element(said).toBeVisible()
    await expect.element(said).toHaveValue('2024 年入伍，2026 年退役复学')
  })
})

describe('a round longer than one page', () => {
  const LATER_ID = '33333333-3333-4333-8333-3333333333aa'
  const asked = {
    requestId: REQUEST_ID,
    instanceId: INSTANCE_ID,
    requestNo: 1,
    instructions: '请补充盖章页',
    requirements: [{ key: 'f1', label: '盖章页', kind: 'file' as const, required: true }],
    requestedByName: '王敏',
    requestedAt: '2026-03-05T00:00:00.000Z',
  }
  const hidden = { state: 'hidden' as const, reason: null }
  // the api serves a person's filings oldest first, a page at a time: the
  // newest claim, the one a reviewer is asking about, is on the second
  const paged = (seen: (string | undefined)[]) => (input: { query: { cursor?: string } }) => {
    seen.push(input.query.cursor)
    return Effect.succeed(
      input.query.cursor === undefined
        ? {
            participantId: PARTICIPANT_ID,
            entries: [entry({ status: 'draft' })],
            nextCursor: 'second-page',
            attention: { unreadEntryIds: [] },
          }
        : {
            participantId: PARTICIPANT_ID,
            entries: [
              entry({
                id: LATER_ID,
                status: 'in_review',
                currentReviewInstanceId: INSTANCE_ID,
                supplement: asked,
                createdAt: '2026-03-04T00:00:00.000Z',
                capabilities: {
                  edit: hidden,
                  submit: hidden,
                  withdraw: hidden,
                  appeal: hidden,
                  abandon: hidden,
                },
              }),
            ],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          },
    )
  }

  it('opens a claim that only the second page carries', async () => {
    const seen: (string | undefined)[] = []
    await screen(
      {
        listItems: () =>
          Effect.succeed({
            items: [item({ maxEntries: null })],
            capabilities: { canManage: false },
          }),
        listMyEntries: paged(seen),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}&detail=${LATER_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    // the drawer the address names is open, on the claim the reviewer asked about
    await expect.element(page.getByTestId('supplement-ask')).toBeVisible()
    expect(seen).toContain('second-page')
  })

  it('counts what is still moving across every page', async () => {
    const seen: (string | undefined)[] = []
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: paged(seen),
      },
      `/assessment/batches/${BATCH_ID}/my-result`,
      [{ path: '/assessment/batches/:batchId/my-result', element: <MyResultPage /> }],
    )

    const moving = page.getByTestId('result-moving')
    await expect.element(moving).toHaveAttribute('data-pending', '1')
    await expect.element(moving).toHaveAttribute('data-drafts', '1')
  })
})

describe('a round longer than a phone', () => {
  afterEach(() => page.viewport(1280, 800))

  it('lets the last question scroll clear of the room the shell keeps for its bar', async () => {
    await page.viewport(390, 664)
    // more questions than a phone's screen, as a real round has
    const items = Array.from({ length: 30 }, (_, at) =>
      item({
        id: `22222222-2222-4222-8222-${String(at).padStart(12, '0')}`,
        title: `事项 ${String(at + 1)}`,
        sortOrder: at,
      }),
    )
    await screen(
      {
        listItems: () => Effect.succeed({ items, capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries`,
      [
        {
          path: '/assessment/batches/:batchId/my-entries',
          // the shell's scroller on a phone: a flex column the height of the
          // room under its head, holding the bar's height clear at its foot
          element: (
            <main
              data-testid="page-scroller"
              style={{
                display: 'flex',
                flexDirection: 'column',
                height: 568,
                overflowY: 'auto',
                paddingBottom: 56,
                boxSizing: 'border-box',
              }}
            >
              <MyEntriesPage />
            </main>
          ),
        },
      ],
    )
    const rail = page.getByTestId('structure-rail')
    await expect.element(rail.getByText('事项 30')).toBeInTheDocument()
    const scroller = page.getByTestId('page-scroller').element()
    scroller.scrollTop = scroller.scrollHeight
    await new Promise((resolve) => requestAnimationFrame(resolve))

    const rows = [...rail.element().querySelectorAll('li')]
    const lastBottom = rows.at(-1)!.getBoundingClientRect().bottom
    const clearOfBar = scroller.getBoundingClientRect().bottom - 56
    expect(lastBottom).toBeLessThanOrEqual(clearOfBar + 1)
  })
})
