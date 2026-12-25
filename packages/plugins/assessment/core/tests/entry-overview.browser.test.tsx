import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import BatchOverviewPage from '../src/client/BatchOverviewPage.tsx'
import MyEntriesPage from '../src/client/entry/MyEntriesPage.tsx'
import {
  BATCH_ID,
  ENTRY_ID,
  INSTANCE_ID,
  item,
  ITEM_ID,
  REQUEST_ID,
  REVISION_ID,
  screen,
} from './support/entry-pages.tsx'
import { addressNow } from './support/screen.tsx'

// The desk on the overview of a round.

// whatever a case did to the window, the next one starts on the phone
afterEach(() => page.viewport(414, 896))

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
                  dueAt: '2026-03-06T10:00:00.000Z',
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
                  dueAt: null,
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
