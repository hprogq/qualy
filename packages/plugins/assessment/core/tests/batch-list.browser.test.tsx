import { Effect, Queue, Stream } from 'effect'
import { Link } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { commands, page, userEvent } from 'vitest/browser'
import type { assessmentApi } from '@qualy/plugin-assessment/client/api'
import type { ApiResult } from '@qualy/web-runtime/api'
import BatchListPage from '../src/client/BatchListPage.tsx'
import {
  assessmentStubs,
  batch,
  BATCH_ID,
  ENTRY_PHASE_ID,
  listRow,
  NEW_YORK,
  NODE_ID,
  PAGES,
  type Request,
  REVIEW_PHASE_ID,
  screen,
  SUMMER,
  USER_ID,
} from './support/batch-pages.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The list of rounds: finding one, the cards of the running ones, and making another.

describe('numbered batch activity', () => {
  it.each([1280, 390])('aligns the pending feed with its rows at %ipx', async (width) => {
    type ActivityPage = ApiResult<typeof assessmentApi, 'assessment', 'listMyActivity'>
    const row = (id: string, at: string, withIdentity: boolean): ActivityPage['items'][number] => ({
      id,
      at,
      perspective: 'participant',
      kind: 'review-approved',
      entryId: 'entry',
      itemId: 'item',
      itemTitle: '竞赛与科研',
      subjectName: null,
      instanceId: null,
      actorName: '审核员',
      reason: null,
      comment: null,
      summary: withIdentity
        ? [
            { label: '组别', value: '校级' },
            { label: '等级', value: '二等奖' },
          ]
        : [],
    })
    const activity: ActivityPage = {
      total: 3,
      page: 1,
      pageSize: 50,
      version: '3:initial',
      items: [
        row('one', '2026-03-03T10:00:00.000Z', true),
        row('two', '2026-03-03T09:00:00.000Z', false),
        row('three', '2026-03-02T09:00:00.000Z', true),
      ],
    }
    let finish!: (answer: ActivityPage) => void
    const pending = new Promise<ActivityPage>((resolve) => {
      finish = resolve
    })

    const shape = (card: Element) => {
      const day = card.firstElementChild!
      const header = day.firstElementChild!
      const first = day.children[1]!
      const words = first.children[1]!
      const clock =
        width >= 1024 ? first.firstElementChild! : words.firstElementChild!.lastElementChild!
      const bounds = card.getBoundingClientRect()
      return {
        column: words.getBoundingClientRect().left - bounds.left,
        clock: clock.getBoundingClientRect().right - bounds.left,
        header: header.getBoundingClientRect().height,
        row: first.getBoundingClientRect().height,
        foot: card.lastElementChild!.getBoundingClientRect().height,
        height: bounds.height,
      }
    }

    await page.viewport(width, 800)
    try {
      await screen(
        {
          getMyOverview: () =>
            Effect.succeed({
              participant: { unreadEntryIds: [], actions: [] },
              reviewer: { pendingCount: 0, answeredAskCount: 0, queueGroups: [], answeredAsks: [] },
            }),
          listMyActivity: () => Effect.promise(() => pending),
        },
        `/assessment/batches/${BATCH_ID}`,
      )

      const skeleton = page.getByTestId('activity-bones')
      const region = page.getByRole('region', { name: '最近动态' })
      await expect.element(region).toHaveAttribute('aria-busy', 'true')
      await expect.element(skeleton).toBeVisible()
      expect(skeleton.element().querySelector('button')).toBeNull()
      const before = shape(skeleton.element())

      finish(activity)
      const feed = page.getByTestId('overview-activity')
      await expect.element(feed).toBeVisible()
      await expect.element(region).toHaveAttribute('aria-busy', 'false')
      await expect.element(skeleton).not.toBeInTheDocument()
      const after = shape(feed.element())
      expect(before.column).toBeCloseTo(after.column, 0)
      // The narrow clock's placeholder can be wider than the real digits,
      // but their right edges and the row/footer positions should agree.
      expect(before.clock).toBeCloseTo(after.clock, 0)
      expect(Math.abs(before.header - after.header)).toBeLessThanOrEqual(2)
      expect(Math.abs(before.row - after.row)).toBeLessThanOrEqual(3)
      expect(Math.abs(before.foot - after.foot)).toBeLessThanOrEqual(2)
      expect(Math.abs(before.height - after.height)).toBeLessThanOrEqual(6)
    } finally {
      finish(activity)
      await page.viewport(1280, 800)
    }
  })

  it('offers an explicit refresh only when the activity actually changes', async () => {
    let wake = (_kind: string) => {}
    let version = 'first'
    let refuseRefresh = false
    let holdRefresh = false
    let releaseRefresh: (() => void) | undefined
    const reads: Request[] = []
    const watchBatch = () =>
      Effect.succeed(
        Stream.callback<{ kind: string }>((queue) =>
          Effect.sync(() => {
            wake = (kind) => void Queue.offerUnsafe(queue, { kind })
          }),
        ),
      )
    await screen(
      {
        watchBatch,
        getMyOverview: () =>
          Effect.succeed({
            participant: { unreadEntryIds: [], actions: [] },
            reviewer: { pendingCount: 0, answeredAskCount: 0, queueGroups: [], answeredAsks: [] },
          }),
        listMyActivity: (request: Request) => {
          reads.push(request)
          if (refuseRefresh && request.query?.['limit'] !== '1')
            return Effect.fail(apiError('SERVICE_UNAVAILABLE'))
          const number = Number(request.query?.['page'] ?? 1)
          const response = {
            version,
            total: 101,
            page: number,
            pageSize: 50,
            items: [
              {
                id: `event-${number}-${version}`,
                perspective: 'participant',
                kind: 'review-approved',
                entryId: 'entry',
                itemId: 'item',
                itemTitle: `Activity ${number} ${version}`,
                subjectName: null,
                instanceId: null,
                actorName: null,
                reason: null,
                comment: null,
                summary: [],
                at: '2026-03-02T09:00:00.000Z',
              },
            ],
          }
          if (holdRefresh && request.query?.['limit'] !== '1') {
            return Effect.promise(
              () =>
                new Promise<typeof response>((resolve) => {
                  releaseRefresh = () => resolve(response)
                }),
            )
          }
          return Effect.succeed(response)
        },
      },
      `/assessment/batches/${BATCH_ID}`,
    )
    await expect
      .poll(() => page.getByTestId('overview-activity').element().textContent)
      .toContain('Activity 1 first')
    const initial = reads.length
    wake('sync')
    await expect.poll(() => reads.length, { timeout: 4_000 }).toBeGreaterThan(initial)
    expect(page.getByTestId('activity-updates').elements()).toHaveLength(0)
    version = 'second'
    wake('entries-changed')
    await expect.element(page.getByTestId('activity-updates')).toBeVisible()
    expect(page.getByTestId('overview-activity').element().textContent).toContain(
      'Activity 1 first',
    )
    await page.getByTestId('activity-pager').getByRole('button', { name: '3', exact: true }).click()
    await expect.element(page.getByTestId('activity-pager')).toHaveAttribute('data-page', '3')
    await expect.element(page.getByTestId('activity-updates')).toBeVisible()
    refuseRefresh = true
    await page.getByTestId('activity-updates').click()
    await expect.element(page.getByTestId('activity-updates')).toBeVisible()
    await expect.element(page.getByTestId('activity-updates')).toBeEnabled()
    refuseRefresh = false
    await page.getByTestId('activity-updates').click()
    await expect.element(page.getByTestId('activity-updates')).not.toBeInTheDocument()
    await expect.element(page.getByTestId('activity-pager')).toHaveAttribute('data-page', '3')
    expect(addressNow()).toContain('activityPage=3')
    await page.getByRole('tab', { name: '审核', exact: true }).click()
    await expect.element(page.getByTestId('activity-pager')).toHaveAttribute('data-page', '1')
    version = 'third'
    wake('sync')
    await expect.element(page.getByTestId('activity-updates')).toBeVisible()
    holdRefresh = true
    await page.getByTestId('activity-updates').click()
    await expect.poll(() => releaseRefresh !== undefined).toBe(true)
    version = 'fourth'
    const beforeWake = reads.length
    wake('entries-changed')
    await expect.poll(() => reads.length).toBeGreaterThan(beforeWake)
    holdRefresh = false
    releaseRefresh?.()
    await expect.element(page.getByTestId('activity-updates')).toBeVisible()
    await expect.element(page.getByTestId('activity-updates')).toBeEnabled()
    await page.getByTestId('activity-updates').click()
    await expect.element(page.getByTestId('activity-updates')).not.toBeInTheDocument()
    expect(addressNow()).toContain('activityLane=reviewer')
  })

  it('jumps without accumulating rows and resets the page with its perspective', async () => {
    await page.viewport(320, 800)
    try {
      const seen: Request[] = []
      await screen(
        {
          getMyOverview: () =>
            Effect.succeed({
              participant: { unreadEntryIds: [], actions: [] },
              reviewer: { pendingCount: 0, answeredAskCount: 0, queueGroups: [], answeredAsks: [] },
            }),
          listMyActivity: (request: Request) => {
            seen.push(request)
            const number = Number(request.query?.['page'] ?? 1)
            return Effect.succeed({
              total: 101,
              page: number,
              pageSize: 50,
              items: [
                {
                  id: `event-${number}`,
                  perspective: request.query?.['perspective'] ?? 'participant',
                  kind: 'review-approved',
                  entryId: 'entry',
                  itemId: 'item',
                  itemTitle: `Activity ${number}`,
                  subjectName: null,
                  instanceId: null,
                  actorName: null,
                  reason: null,
                  comment: null,
                  summary: [],
                  at: '2026-03-02T09:00:00.000Z',
                },
              ],
            })
          },
        },
        `/assessment/batches/${BATCH_ID}`,
      )
      const pager = page.getByTestId('activity-pager')
      await expect.element(pager).toHaveAttribute('data-page', '1')
      await pager.getByRole('button', { name: '3', exact: true }).click()
      await expect.element(pager).toHaveAttribute('data-page', '3')
      expect(page.getByTestId('overview-activity').element().textContent).toContain('Activity 3')
      expect(page.getByTestId('overview-activity').element().textContent).not.toContain(
        'Activity 1',
      )
      expect(addressNow()).toContain('activityPage=3')
      expect(document.activeElement?.contains(pager.element())).toBe(true)
      const bounds = pager.element().getBoundingClientRect()
      expect(bounds.right).toBeLessThanOrEqual(321)
      expect(bounds.left).toBeGreaterThanOrEqual(0)
      await page.getByRole('tab', { name: '审核', exact: true }).click()
      await vi.waitFor(() =>
        expect(seen.at(-1)?.query).toMatchObject({ page: '1', perspective: 'reviewer' }),
      )
      expect(
        seen.some(
          (request) =>
            request.query?.['perspective'] === 'reviewer' && request.query?.['page'] !== '1',
        ),
      ).toBe(false)
    } finally {
      await page.viewport(1280, 800)
    }
  })
})

describe('the batch list', () => {
  it('searches by name, filters by status and reads the next page', async () => {
    const seen: Request[] = []
    const listBatches = vi.fn((request: Request) => {
      seen.push(request)
      const at = request.query?.['page']
      if (at === '2') {
        return Effect.succeed({
          items: [listRow({ id: 'second', name: '2025 秋季综测' })],
          page: 2,
          pageSize: 20,
          total: 21,
          capabilities: { create: true },
        })
      }
      return Effect.succeed({
        items: [listRow()],
        page: 1,
        pageSize: 20,
        total: 21,
        capabilities: { create: true },
      })
    })
    await screen({ listBatches }, '/assessment/batches')

    // the first page knows where it sits in the whole
    await expect.element(page.getByRole('link', { name: '2026 春季综测' })).toBeVisible()
    // which page and how many, as the fact rather than as the sentence
    await expect.element(page.getByTestId('batch-pager')).toHaveAttribute('data-page', '1')
    await expect.element(page.getByTestId('batch-pager')).toHaveAttribute('data-pages', '2')

    await page.getByRole('button', { name: '下一页' }).click()
    // the second page replaces the first, requested by its number
    await expect.element(page.getByRole('link', { name: '2025 秋季综测' })).toBeVisible()
    expect(seen.at(-1)?.query).toMatchObject({ page: '2' })
    await expect.element(page.getByTestId('batch-pager')).toHaveAttribute('data-page', '2')

    // and going back restores the first page
    await page.getByRole('button', { name: '上一页' }).click()
    await expect.element(page.getByRole('link', { name: '2026 春季综测' })).toBeVisible()

    // a status choice and a typed name reach the server as query parameters,
    // and the chosen filter is the one that looks chosen
    await page.getByRole('radio', { name: '草稿' }).click()
    await expect.element(page.getByRole('radio', { name: '草稿' })).toBeChecked()
    await vi.waitFor(() => expect(seen.at(-1)?.query).toMatchObject({ status: 'draft' }))
    await page.getByRole('textbox', { name: '搜索批次名称' }).fill('春季')
    await vi.waitFor(() => expect(seen.at(-1)?.query).toMatchObject({ q: '春季' }), {
      timeout: 3000,
    })
  })

  it('keeps the desktop table header and row heights from its loading state', async () => {
    let finish!: () => void
    const waiting = new Promise<void>((resolve) => {
      finish = resolve
    })
    const view = await screen(
      {
        listBatches: () =>
          Effect.promise(async () => {
            await waiting
            return {
              items: [listRow()],
              total: 1,
              page: 1,
              pageSize: 20,
              capabilities: { create: true },
            }
          }),
      },
      '/assessment/batches',
    )
    try {
      const loading = page.getByTestId('batch-list-skeleton')
      await expect.element(loading).toBeVisible()
      const heights = (element: Element) =>
        [...element.querySelectorAll('thead tr, tbody tr:first-child')].map(
          (row) => row.getBoundingClientRect().height,
        )
      const before = heights(loading.element())
      expect(before).toHaveLength(2)
      finish()
      const list = page.getByTestId('batch-list')
      await expect.element(list).toBeVisible()
      const after = heights(list.element())
      expect(after).toHaveLength(2)
      before.forEach((height, at) => expect(Math.abs(height - after[at]!)).toBeLessThan(1))
    } finally {
      finish()
      await view.unmount()
    }
  })

  it('respects a new search and page from navigation within the same route', async () => {
    const seen: Request[] = []
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
        assessment: assessmentStubs({
          listBatches: (request: Request) => {
            seen.push(request)
            return Effect.succeed({
              items: [listRow()],
              total: 80,
              page: Number(request.query?.['page'] ?? 1),
              pageSize: 20,
              capabilities: { create: true },
            })
          },
        }),
      }),
      routes: [
        {
          path: '/assessment/batches',
          element: (
            <>
              <Link to="?q=Autumn&page=2">Change saved search</Link>
              <BatchListPage />
            </>
          ),
        },
      ],
      route: '/assessment/batches?q=Spring&page=3',
    })
    await expect.element(page.getByRole('textbox', { name: '搜索批次名称' })).toHaveValue('Spring')
    await page.getByRole('link', { name: 'Change saved search' }).click()
    await expect.element(page.getByRole('textbox', { name: '搜索批次名称' })).toHaveValue('Autumn')
    await vi.waitFor(() => expect(seen.at(-1)?.query).toMatchObject({ q: 'Autumn', page: '2' }))
    // Wait through the debounce window: the old draft must not overwrite navigation.
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(addressNow()).toContain('q=Autumn&page=2')
  })

  it('jumps straight to the last batch page on a narrow screen and keeps focus on the list', async () => {
    await page.viewport(320, 800)
    try {
      const seen: number[] = []
      await screen(
        {
          listBatches: (request: Request) => {
            const number = Number(request.query?.['page'] ?? 1)
            seen.push(number)
            return Effect.succeed({
              items: [listRow({ name: `Batch ${number}` })],
              total: 141,
              page: number,
              pageSize: 20,
              capabilities: { create: true },
            })
          },
        },
        '/assessment/batches?page=2',
      )
      const pager = page.getByTestId('batch-pager')
      await expect.element(pager).toHaveAttribute('data-page', '2')
      await pager.getByRole('button', { name: '8', exact: true }).click()
      await expect.element(page.getByRole('link', { name: /^Batch 8(?: |$)/ })).toBeVisible()
      expect(new Set(seen)).toEqual(new Set([2, 8]))
      expect(addressNow()).toContain('page=8')
      expect(document.activeElement).toBe(page.getByTestId('batch-list').element())
      const bounds = pager.element().getBoundingClientRect()
      expect(bounds.left).toBeGreaterThanOrEqual(0)
      expect(bounds.right).toBeLessThanOrEqual(321)
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it('resets the page and disables navigation while a new filter is loading', async () => {
    let finishDraft: (() => void) | undefined
    const listBatches = vi.fn((request: Request) => {
      if (request.query?.['status'] === 'draft') {
        return Effect.promise(
          () =>
            new Promise((resolve) => {
              finishDraft = () =>
                resolve({
                  items: [],
                  page: 1,
                  pageSize: 20,
                  total: 0,
                  capabilities: { create: true },
                })
            }),
        )
      }
      return Effect.succeed({
        items: [listRow()],
        page: Number(request.query?.['page'] ?? 1),
        pageSize: 20,
        total: 21,
        capabilities: { create: true },
      })
    })
    await screen({ listBatches }, '/assessment/batches')
    await expect.element(page.getByRole('button', { name: '下一页' })).toBeEnabled()

    await page.getByRole('radio', { name: '草稿' }).click()
    await expect.element(page.getByRole('button', { name: '下一页' })).toBeDisabled()
    expect(
      listBatches.mock.calls.some(
        ([request]) => request.query?.['page'] !== '1' && request.query?.['status'] === 'draft',
      ),
    ).toBe(false)
    finishDraft?.()
  })

  it('reads the server-owned running projection without walking active list pages', async () => {
    const pending = Array.from({ length: 20 }, (_, index) =>
      listRow({
        id: `pending-${String(index)}`,
        name: `Pending ${String(index)}`,
        currentPhaseId: null,
      }),
    )
    const running = listRow({
      id: 'older-running',
      name: '较早的进行中批次',
      status: 'active',
      currentPhaseId: ENTRY_PHASE_ID,
    })
    const listBatches = vi.fn((_request: Request) =>
      Effect.succeed({
        items: pending,
        nextCursor: null,
        total: pending.length,
        capabilities: { create: true },
      }),
    )
    const listMyStanding = vi.fn(() =>
      Effect.succeed({
        items: [],
        running: { items: [running], hasMore: false },
      }),
    )

    await screen({ listBatches, listMyStanding }, '/assessment/batches')
    await expect.element(page.getByRole('heading', { name: '较早的进行中批次' })).toBeVisible()
    expect(listBatches).toHaveBeenCalled()
    expect(listBatches.mock.calls.some(([request]) => request.query?.['status'] === 'active')).toBe(
      false,
    )
    expect(listMyStanding).toHaveBeenCalled()
  })

  it('keeps the running card and its selection through list filters, pages and searches', async () => {
    const running = [
      listRow({
        id: 'first-running',
        name: '进行中甲',
        status: 'active',
        currentPhaseId: ENTRY_PHASE_ID,
      }),
      listRow({
        id: 'second-running',
        name: '进行中乙',
        status: 'active',
        currentPhaseId: ENTRY_PHASE_ID,
      }),
    ]
    const listMyStanding = vi.fn(() =>
      Effect.succeed({ items: [], running: { items: running, hasMore: false } }),
    )
    const listBatches = vi.fn((request: Request) =>
      Effect.succeed({
        items: [listRow({ id: `${request.query?.status ?? 'all'}-${request.query?.page ?? '1'}` })],
        page: Number(request.query?.page ?? 1),
        pageSize: 20,
        total: 21,
        capabilities: { create: true },
      }).pipe(Effect.delay(30)),
    )
    const view = await screen({ listBatches, listMyStanding }, '/assessment/batches')
    try {
      await expect
        .element(page.getByTestId('batch-hero'))
        .toHaveAttribute('data-batch', 'first-running')
      await page.getByRole('button', { name: '下一个批次' }).click()
      await expect
        .element(page.getByTestId('batch-hero'))
        .toHaveAttribute('data-batch', 'second-running')
      const card = page.getByTestId('batch-hero').element()
      const calls = listMyStanding.mock.calls.length
      let replaced = false
      const changes = new MutationObserver(() => {
        if (!card.isConnected || document.querySelector('[data-testid="batch-hero-skeleton"]'))
          replaced = true
      })
      changes.observe(document.body, { childList: true, subtree: true })
      try {
        for (const [label, status] of [
          ['进行中', 'active'],
          ['已结束', 'archived'],
          ['草稿', 'draft'],
          ['全部', 'all'],
        ]) {
          await page.getByRole('radio', { name: label, exact: true }).click()
          await expect
            .poll(() => document.querySelector(`tr[data-batch="${status}-1"]`))
            .not.toBeNull()
          expect(page.getByTestId('batch-hero').element()).toBe(card)
        }
        await page.getByRole('button', { name: '下一页' }).click()
        await expect.poll(() => document.querySelector('tr[data-batch="all-2"]')).not.toBeNull()
        await page.getByRole('textbox', { name: '搜索批次名称' }).fill('秋季')
        await expect.poll(() => listBatches.mock.calls.at(-1)?.[0].query?.q).toBe('秋季')
        expect(page.getByTestId('batch-hero').element()).toBe(card)
        expect(replaced).toBe(false)
        expect(listMyStanding).toHaveBeenCalledTimes(calls)
      } finally {
        changes.disconnect()
      }
    } finally {
      await view.unmount()
    }
  })

  /** the hero's running card, held back until `finish` is called */
  const heldHero = async (duties: number, longName = false) => {
    const row = listRow(
      {
        ...(longName ? { name: '2026 学年度软件学院学生综合素质测评批次' } : {}),
        status: 'active',
        currentPhaseId: ENTRY_PHASE_ID,
        currentPhaseName: '正式填报',
      },
      [
        {
          phaseId: ENTRY_PHASE_ID,
          displayName: '正式填报',
          description: '',
          entryNote: '',
          status: 'current',
          entry: { kind: 'entered', at: '2026-01-01T00:00:00Z' },
        },
        {
          phaseId: REVIEW_PHASE_ID,
          displayName: '审核',
          description: '',
          entryNote: '',
          status: 'future',
          entry: { kind: 'planned', at: '2030-01-01T00:00:00Z' },
        },
      ],
    )
    let finish!: () => void
    const waiting = new Promise<void>((resolve) => {
      finish = resolve
    })
    const view = await screen(
      {
        listMyStanding: () =>
          Effect.promise(async () => {
            await waiting
            return {
              running: { items: [row], hasMore: false },
              items: [
                {
                  batchId: BATCH_ID,
                  reviewsWaiting: duties > 0 ? 2 : null,
                  myEntries:
                    duties > 1
                      ? {
                          toAnswer: 0,
                          toFix: 0,
                          draft: 1,
                          rejected: 0,
                          submitted: 0,
                          approved: 0,
                          filing: 'open',
                          continuable: { draft: true, toFix: true },
                        }
                      : null,
                },
              ],
            }
          }),
      },
      '/assessment/batches',
    )
    return { finish, view }
  }

  // A card is as tall as what it holds: a floor for the tallest shape left
  // a strip of nothing above the way in on every card that was not the
  // tallest, on a phone and on a wide screen alike.
  const packed = (card: Element) => {
    const gap = Number.parseFloat(getComputedStyle(card).rowGap) || 0
    const parts = [...card.children].map((part) => part.getBoundingClientRect())
    return parts.every((part, at) => at === 0 || part.top - parts[at - 1]!.bottom <= gap + 1)
  }

  // The skeleton is drawn in the shape most cards take - one line of name,
  // both lines of work - and to the pixel: there the card takes its place
  // without anything under it moving at all. Every other shape eases.
  const shapes = [
    { duties: 0, longName: false, common: false },
    { duties: 1, longName: false, common: false },
    { duties: 2, longName: false, common: true },
    { duties: 2, longName: true, common: false },
  ]
  for (const width of [390, 800, 900, 1280]) {
    for (const { duties, longName, common } of shapes) {
      it(`settles the hero from its skeleton at ${width}px with ${duties} agenda rows${longName ? ' and a long name' : ''}`, async () => {
        await page.viewport(width, 900)
        const { finish, view } = await heldHero(duties, longName)
        try {
          const skeleton = page.getByTestId('batch-hero-skeleton')
          await expect.element(skeleton).toBeVisible()
          const before = skeleton.element().getBoundingClientRect()
          finish()
          const card = page.getByTestId('batch-hero')
          await expect.element(card).toBeVisible()
          const after = card.element().getBoundingClientRect()
          expect(Math.abs(after.width - before.width)).toBeLessThan(1)
          expect(card.element().scrollHeight).toBeLessThanOrEqual(Math.ceil(after.height))
          // the common shape is the skeleton's own, at every width
          if (common) expect(Math.abs(after.height - before.height)).toBeLessThan(1)
          expect(packed(card.element())).toBe(true)
          // nor inside it: the way in follows the plan, whatever the work beside it
          for (const part of card.element().children) expect(packed(part)).toBe(true)
          // and the region around them comes to what it holds
          const region = page.getByTestId('batch-hero-region').element()
          await expect
            .poll(() =>
              Math.abs(
                region.getBoundingClientRect().height -
                  region.firstElementChild!.getBoundingClientRect().height,
              ),
            )
            .toBeLessThan(1)
        } finally {
          finish()
          await view.unmount()
          await page.viewport(1280, 800)
        }
      })
    }
  }

  // The two heights differ by a line or a row, and the list under the hero
  // slides by the difference instead of being knocked down it.
  for (const [duties, longName] of [
    [0, false],
    [2, true],
  ] as const) {
    it(`eases the hero region to the card's height with ${duties} agenda rows${longName ? ' and a long name' : ''}`, async () => {
      await commands.emulateMedia({ reducedMotion: 'no-preference' })
      await expect
        .poll(() => matchMedia('(prefers-reduced-motion: no-preference)').matches)
        .toBe(true)
      await page.viewport(390, 900)
      const { finish, view } = await heldHero(duties, longName)
      try {
        await expect.element(page.getByTestId('batch-hero-skeleton')).toBeVisible()
        const region = page.getByTestId('batch-hero-region').element() as HTMLElement
        // The region eases from a height its observer has written, a frame
        // after the skeleton is laid out; from `auto` nothing eases. Full
        // local runs had the card land before that frame: an empty inline
        // height, with the transition rule already in place.
        await expect.poll(() => region.style.height).not.toBe('')
        const from = region.getBoundingClientRect().height
        const transitions: string[] = []
        region.addEventListener('transitionrun', (event) => {
          if (event.target === region && event instanceof TransitionEvent)
            transitions.push(event.propertyName)
        })
        // what the region held when the card came, should it still not ease
        const before = `inline height '${region.style.height}', transition '${getComputedStyle(region).transitionProperty}', from ${String(from)}`
        finish()
        await expect
          .poll(() => transitions.includes('height'), {
            message: `no height transition ran; before the card: ${before}`,
          })
          .toBe(true)
        const contentHeight = () => region.firstElementChild!.getBoundingClientRect().height
        expect(Math.abs(contentHeight() - from)).toBeGreaterThan(4)
        await expect
          .poll(() => Math.abs(region.getBoundingClientRect().height - contentHeight()))
          .toBeLessThan(1)
      } finally {
        finish()
        await view.unmount()
        await commands.emulateMedia({ reducedMotion: 'reduce' })
        await page.viewport(1280, 800)
      }
    })
  }

  it('retries the running projection after it fails', async () => {
    let reachable = false
    let failedRequests = 0
    const running = listRow({
      id: 'hidden-running',
      name: '稍后恢复的进行中批次',
      status: 'active',
      currentPhaseId: ENTRY_PHASE_ID,
    })
    const listMyStanding = vi.fn(() => {
      if (!reachable) {
        failedRequests += 1
        return Effect.fail(apiError('SERVICE_UNAVAILABLE'))
      }
      return Effect.succeed({
        items: [],
        running: { items: [running], hasMore: false },
      })
    })

    const view = await screen({ listMyStanding }, '/assessment/batches')
    try {
      await vi.waitFor(() => expect(failedRequests).toBeGreaterThan(0), { timeout: 5_000 })
      const afterBoundedRetry = failedRequests
      await new Promise((resolve) => setTimeout(resolve, 500))
      expect(failedRequests).toBe(afterBoundedRetry)
      const state = () => document.querySelector('[data-slot="resource-state"]')
      expect(state()?.getAttribute('data-state')).toBe('unavailable')

      reachable = true
      await page.getByRole('button', { name: '重试' }).click()
      await expect.element(page.getByRole('heading', { name: running.name })).toBeVisible()
      expect(state()).toBeNull()
    } finally {
      await view.unmount()
    }
  })

  it('says when the running card is bounded and opens the matching list', async () => {
    await screen(
      {
        listMyStanding: () =>
          Effect.succeed({
            items: [],
            running: {
              items: [listRow({ status: 'active', currentPhaseId: ENTRY_PHASE_ID })],
              hasMore: true,
            },
          }),
      },
      '/assessment/batches',
    )

    await expect.element(page.getByTestId('running-overflow')).toBeVisible()
    await page.getByRole('button', { name: '在列表中查看' }).click()
    await expect.element(page.getByRole('radio', { name: '进行中' })).toBeChecked()
  })

  it('offers neither creation nor drafts to somebody who administers nothing', async () => {
    await screen(
      {
        listBatches: () =>
          Effect.succeed({
            items: [listRow({ status: 'active', currentPhaseId: ENTRY_PHASE_ID })],
            nextCursor: null,
            total: 1,
            capabilities: { create: false },
          }),
        listMyStanding: () =>
          Effect.succeed({
            items: [],
            running: {
              items: [listRow({ status: 'active', currentPhaseId: ENTRY_PHASE_ID })],
              hasMore: false,
            },
          }),
      },
      '/assessment/batches',
    )

    // a running round leads the page as its card, and sits in the table too
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    await expect.element(page.getByRole('link', { name: '2026 春季综测' })).toBeVisible()
    // the rounds they take part in are still theirs to read
    expect(page.getByRole('button', { name: '新建批次' }).elements()).toHaveLength(0)
    // and a filter that could only ever answer with an empty page is not offered
    expect(page.getByRole('radio', { name: '草稿' }).elements()).toHaveLength(0)
  })

  // A list that could not be read says what happened, on a card of its own
  // on the page's bare ground, under the page's own heading: another try
  // where one can help, and none for a reading the reader may not make.
  it('says a list it could not read by what went wrong, and reads it again on the word', async () => {
    let reachable = false
    await screen(
      {
        listBatches: () =>
          reachable
            ? Effect.succeed({
                items: [listRow()],
                nextCursor: null,
                total: 1,
                capabilities: { create: true },
              })
            : Effect.fail(apiError('SERVICE_UNAVAILABLE')),
      },
      '/assessment/batches',
    )
    const state = () => document.querySelector('[data-slot="resource-state"]')
    await vi.waitFor(() => expect(state()?.getAttribute('data-state')).toBe('unavailable'), {
      timeout: 8_000,
    })
    expect(state()?.querySelector('h2')).not.toBeNull()
    reachable = true
    await page.getByRole('button', { name: '重试' }).click()
    await expect.element(page.getByRole('link', { name: '2026 春季综测' })).toBeVisible()
    expect(state()).toBeNull()
  })

  it('offers no other try for a list the reader may not read', async () => {
    await screen(
      { listBatches: () => Effect.fail(apiError('ACCESS_DENIED')) },
      '/assessment/batches',
    )
    const state = () => document.querySelector('[data-slot="resource-state"]')
    await vi.waitFor(() => expect(state()?.getAttribute('data-state')).toBe('denied'))
    expect(state()?.querySelectorAll('button')).toHaveLength(0)
  })

  // The lines above the table are drawn from the reader's standing in the
  // round, not from the counts: the counts say WHAT a line says, the
  // standing says WHETHER there is one. Asserted through the rows' own
  // facts rather than through their words, which are copy.
  interface Filings {
    toAnswer: number
    toFix: number
    draft: number
    rejected: number
    submitted: number
    approved: number
    filing: 'open' | 'upcoming' | 'closed' | 'unreachable'
    continuable: { draft: boolean; toFix: boolean }
  }
  const NOTHING: Filings = {
    toAnswer: 0,
    toFix: 0,
    draft: 0,
    rejected: 0,
    submitted: 0,
    approved: 0,
    filing: 'open',
    // whatever was left, the reader could send it now
    continuable: { draft: true, toFix: true },
  }
  const STUCK = { draft: false, toFix: false }
  const standing = (mine: Partial<Filings> | null, reviewsWaiting: number | null) => ({
    listBatches: () =>
      Effect.succeed({
        items: [listRow({ status: 'active', currentPhaseId: ENTRY_PHASE_ID })],
        nextCursor: null,
        total: 1,
        capabilities: { create: true },
      }),
    listMyStanding: () =>
      Effect.succeed({
        items: [
          {
            batchId: BATCH_ID,
            myEntries: mine === null ? null : { ...NOTHING, ...mine },
            reviewsWaiting,
          },
        ],
        running: {
          items: [listRow({ status: 'active', currentPhaseId: ENTRY_PHASE_ID })],
          hasMore: false,
        },
      }),
  })

  const agendaStates = async () =>
    page
      .getByTestId('hero-agenda')
      .elements()
      .map((node) => node.getAttribute('data-agenda-state'))

  it('keeps a line for every standing the reader holds, empty or not', async () => {
    await screen(standing({}, 0), '/assessment/batches')
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    // a judge with an empty queue is still a judge, and somebody on the
    // roster who has filed nothing is still expected to - and the one with
    // something to get on with leads
    expect(await agendaStates()).toEqual(['none', 'clear'])
  })

  it('draws no line for a standing the reader does not hold', async () => {
    await screen(standing(null, null), '/assessment/batches')
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    expect(await agendaStates()).toEqual([])
  })

  it('puts what is waiting on the reader above what is not', async () => {
    // nothing in the queue, work of their own to redo: their own goes first
    await screen(standing({ toFix: 2 }, 0), '/assessment/batches')
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    expect(await agendaStates()).toEqual(['toFix', 'clear'])
  })

  // A draft or a claim sent back is something to get on with only while the
  // reader can edit and send it, which the server says; when nobody can, the
  // line says what was left and no longer asks, so it no longer leads either.
  const asking = async () =>
    page
      .getByTestId('hero-agenda')
      .elements()
      .map((node) => [
        node.getAttribute('data-agenda-state'),
        node.getAttribute('data-agenda-asks'),
      ])

  // Somebody every open question's review cannot reach has nothing they
  // could start: the line says why, the way each question says it on their
  // own page, and does not send them to file (§32.93③).
  it('does not ask somebody to file where no question they could file can reach review', async () => {
    try {
      for (const [width, height] of [
        [390, 844],
        [1280, 800],
      ] as const) {
        await page.viewport(width, height)
        const view = await screen(standing({ filing: 'unreachable' }, null), '/assessment/batches')
        try {
          await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
          const line = page.getByTestId('hero-agenda')
          await expect.element(line).toHaveAttribute('data-agenda-state', 'unreachable')
          await expect.element(line).toHaveAttribute('data-agenda-asks', 'false')
          expect(line.element().querySelector('[data-agenda-note]')).not.toBeNull()
        } finally {
          await view.unmount()
        }
      }
    } finally {
      // the width every other case here is written for
      await page.viewport(1280, 800)
    }
  })

  it('only reports drafts nobody can send now', async () => {
    await screen(
      standing({ draft: 1, filing: 'open', continuable: STUCK }, 0),
      '/assessment/batches',
    )
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    expect(await asking()).toEqual([
      ['clear', 'false'],
      ['draft', 'false'],
    ])
  })

  // a stage for finishing what was started takes no new filings, and still
  // waits on the reader to send their draft
  it('asks for a draft the reader can still send when new filings are over', async () => {
    await screen(
      standing({ draft: 1, filing: 'closed', continuable: { draft: true, toFix: false } }, 0),
      '/assessment/batches',
    )
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    expect(await asking()).toEqual([
      ['draft', 'true'],
      ['clear', 'false'],
    ])
  })

  it('leads on from a line that is asking, and from one that is only open', async () => {
    await screen(standing({ submitted: 3 }, 4), '/assessment/batches')
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    expect(await agendaStates()).toEqual(['waiting', 'submitted'])
    // the queue asks; filings already with the reviewers are the reader's
    // to look over whenever they like, so that line is open too
    await expect.element(page.getByRole('link', { name: '开始审核' })).toBeVisible()
    await expect.element(page.getByRole('link', { name: '查看' })).toBeVisible()
  })

  // A participant whose filings were all settled has not "not started", and
  // one who filed nothing is only told to start while filing is open. Each
  // line says the first thing still in play, what waits on the reader first.
  it.each([
    [{ approved: 4 }, 'approved'],
    [{ approved: 3, rejected: 1 }, 'rejected'],
    [{ rejected: 1, submitted: 2 }, 'rejected'],
    [{ submitted: 2, toAnswer: 1 }, 'toAnswer'],
    [{ toAnswer: 1, toFix: 1 }, 'toAnswer'],
    [{}, 'none'],
    [{ filing: 'upcoming' }, 'upcoming'],
    [{ filing: 'closed' }, 'missed'],
    [{ approved: 2, filing: 'closed' }, 'approved'],
    // a draft nobody can send now gives way to a refusal the reader may
    // still answer; while it can be sent the draft is the work, whether or
    // not new filings are taken
    [{ draft: 1, rejected: 1, filing: 'closed', continuable: STUCK }, 'rejected'],
    [{ toFix: 1, rejected: 1, filing: 'upcoming', continuable: STUCK }, 'rejected'],
    [{ toFix: 1, rejected: 1, continuable: { draft: true, toFix: false } }, 'rejected'],
    [{ draft: 1, rejected: 1 }, 'draft'],
    [
      { draft: 1, rejected: 1, filing: 'closed', continuable: { draft: true, toFix: false } },
      'draft',
    ],
  ] as const)('says what became of the reader’s filings: %o reads as %s', async (mine, state) => {
    await screen(standing(mine, null), '/assessment/batches')
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    expect(await agendaStates()).toEqual([state])
  })

  it('leads on from a line that asks nothing, in a quieter voice', async () => {
    await screen(standing(null, 0), '/assessment/batches')
    await expect.element(page.getByRole('heading', { name: '2026 春季综测' })).toBeVisible()
    expect(await agendaStates()).toEqual(['clear'])
    // every line in the block leads somewhere - a block where some lines
    // that look alike can be pressed and others cannot has no rule anybody
    // can state - and the ones asking nothing say so in a quieter word
    await expect.element(page.getByRole('link', { name: '查看' })).toBeVisible()
  })

  it('tells an empty result apart from an empty list', async () => {
    await screen(
      {
        listBatches: () =>
          Effect.succeed({ items: [], nextCursor: null, total: 0, capabilities: { create: true } }),
      },
      '/assessment/batches',
    )
    // nothing here yet: the emptiness says so and offers nothing of its own -
    // the way to make one is the page's own button, once
    const empty = page.getByTestId('batch-list-empty')
    await expect.element(empty).toHaveAttribute('data-empty', 'none')
    expect(page.getByRole('button', { name: '新建批次' }).elements()).toHaveLength(1)
    expect(empty.element().querySelector('button')).toBeNull()

    await page.getByRole('textbox', { name: '搜索批次名称' }).fill('不存在的名字')
    // now the same emptiness means the search matched nothing
    await expect.element(empty).toHaveAttribute('data-empty', 'search')
    await page.getByRole('textbox', { name: '搜索批次名称' }).fill('')
    await expect.element(empty).toHaveAttribute('data-empty', 'none')
    // and a filter that leaves nothing is a third answer
    await page.getByRole('radio', { name: /已结束/ }).click()
    await expect.element(empty).toHaveAttribute('data-empty', 'filtered')
  })

  it('keeps the search in the list\u2019s own row, beside its filters, whoever reads it', async () => {
    await page.viewport(1280, 800)
    await screen(
      {
        listBatches: () =>
          Effect.succeed({
            items: [],
            nextCursor: null,
            total: 0,
            capabilities: { create: false },
          }),
      },
      '/assessment/batches',
    )
    const search = page.getByRole('textbox', { name: '搜索批次名称' })
    await expect.element(search).toBeVisible()
    const filters = page.getByRole('radiogroup', { name: '状态' })
    const row = (element: Element) => element.getBoundingClientRect()
    const middle = (box: DOMRect) => box.top + box.height / 2
    expect(middle(row(search.element()))).toBeCloseTo(middle(row(filters.element())), 0)
    // and the title row carries nothing but the title for a reader who may not create
    const title = page.getByRole('heading', { name: '测评批次' }).element()
    expect(row(search.element()).top).toBeGreaterThan(row(title).bottom)
  })

  it('on a phone, says an empty list in the page rather than in a box, under the title in size', async () => {
    await page.viewport(390, 844)
    await screen(
      {
        listBatches: () =>
          Effect.succeed({
            items: [],
            nextCursor: null,
            total: 0,
            capabilities: { create: false },
          }),
      },
      '/assessment/batches',
    )
    const empty = page.getByTestId('batch-list-empty')
    await expect.element(empty).toHaveAttribute('data-empty', 'none')
    // no card around nothing
    const sheet = empty.element().parentElement!
    expect(getComputedStyle(sheet).boxShadow).toBe('none')
    expect(getComputedStyle(sheet).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    // the state is quieter than the page it is in
    const size = (element: Element) => Number.parseFloat(getComputedStyle(element).fontSize)
    const title = page.getByRole('heading', { name: '测评批次' }).element()
    const said = empty.element().querySelector('[data-slot="empty-title"]')!
    expect(size(said)).toBeLessThan(size(title))
    // no card above the list, so the list has no name of its own to tell it apart
    await expect.element(page.getByText('全部批次', { exact: true })).not.toBeVisible()
    // the search opens out of its glyph, in the title's row
    await page.getByRole('button', { name: '搜索批次名称' }).click()
    const box = page.getByRole('textbox', { name: '搜索批次名称' })
    await expect.element(box).toBeVisible()
    // and once open, whatever clip opened it lies outside the field, so its
    // border and focus ring are whole
    const reach = () => {
      for (let at: Element | null = box.element(); at !== null; at = at.parentElement) {
        const clip = getComputedStyle(at).clipPath
        if (clip.startsWith('inset(')) return clip
      }
      return 'none'
    }
    await expect.poll(reach).toMatch(/^(none|inset\(-8px)/)
    // closed, it folds back into the glyph and the title returns after it
    await page.getByRole('button', { name: '关闭' }).click()
    await expect.element(page.getByRole('button', { name: '搜索批次名称' })).toBeVisible()
    await expect.element(page.getByRole('heading', { name: '测评批次' })).toBeVisible()
    await vi.waitFor(() =>
      expect(document.querySelectorAll('input[name="batches-search"]')).toHaveLength(0),
    )
    await page.viewport(1280, 800)
  })

  const KATHMANDU = 'Asia/Kathmandu'
  // 23:00 in Kathmandu, 01:15 the next day on the Shanghai device
  const CLOSE = '2030-09-04T17:15:00.000Z'
  const runningIn = (
    timezone: string,
    { start = '2026-01-01T00:00:00.000Z', close = CLOSE }: { start?: string; close?: string } = {},
  ) => {
    const row = listRow({ status: 'active', currentPhaseId: ENTRY_PHASE_ID, timezone }, [
      {
        phaseId: ENTRY_PHASE_ID,
        displayName: '正式填报',
        description: '',
        entryNote: '',
        status: 'current',
        entry: { kind: 'entered', at: start },
      },
      {
        phaseId: REVIEW_PHASE_ID,
        displayName: '审核',
        description: '',
        entryNote: '',
        status: 'future',
        entry: { kind: 'planned', at: close },
      },
    ])
    return {
      listBatches: () =>
        Effect.succeed({
          items: [row],
          nextCursor: null,
          total: 1,
          capabilities: { create: true },
        }),
      listMyStanding: () =>
        Effect.succeed({ items: [], running: { items: [row], hasMore: false } }),
    }
  }

  it("shows the batch clock inline and the reader's clock on hover", async () => {
    await page.viewport(1280, 800)
    await screen(runningIn(KATHMANDU), '/assessment/batches')

    const deadline = page.getByTestId('stage-deadline')
    await expect.element(deadline).toHaveAttribute('data-moment', '09.04 23:00')
    const hint = deadline.element().querySelector('[data-local-time]') as HTMLElement
    expect(hint.textContent).toContain('09.04 23:00')
    expect(hint.textContent).not.toContain('UTC')
    expect(getComputedStyle(hint).textDecorationStyle).toBe('dashed')
    await userEvent.hover(hint)
    await expect
      .element(page.getByRole('tooltip'))
      .toHaveTextContent('本地时间：2030年9月5日 01:15')
    await userEvent.unhover(hint)
    expect(
      page.getByTestId('stage-axis').element().querySelectorAll('[data-local-time]'),
    ).toHaveLength(2)
    const when = page.getByTestId('batch-when')
    expect(when.element().textContent).toContain('2030.09.04')
    expect(when.element().querySelector('[data-local-time]')).not.toBeNull()
  })

  it("leaves a round's times bare where the device keeps its clock", async () => {
    await page.viewport(1280, 800)
    await screen(runningIn('Asia/Shanghai'), '/assessment/batches')

    await expect
      .element(page.getByTestId('stage-deadline'))
      .toHaveAttribute('data-moment', '09.05 01:15')
    await expect.element(page.getByTestId('batch-when')).toBeVisible()
    for (const slot of ['stage-deadline', 'stage-axis', 'batch-when']) {
      expect(page.getByTestId(slot).element().querySelector('[data-local-time]')).toBeNull()
    }
  })

  it('reads the endpoints of a stage axis on the batch clock across daylight saving', async () => {
    await page.viewport(1280, 800)
    // 12:00 in New York in January, at GMT-5; close at 23:59 in July, at GMT-4.
    await screen(
      runningIn(NEW_YORK, { start: '2026-01-10T17:00:00.000Z', close: SUMMER }),
      '/assessment/batches',
    )
    await expect
      .element(page.getByTestId('stage-deadline'))
      .toHaveAttribute('data-moment', '07.19 23:59')
    const axis = page.getByTestId('stage-axis')
    const end = axis.getByText('2030.07.19', { exact: true })
    await expect.element(end).toHaveAttribute('data-local-time', '')
    await end.hover()
    await expect
      .element(page.getByRole('tooltip'))
      .toHaveTextContent('本地时间：2030年7月20日 11:59')
  })

  it('opens a batch from the table and comes back', async () => {
    await screen({}, '/assessment/batches')
    await expect.element(page.getByRole('heading', { name: '测评批次' })).toBeVisible()

    await page.getByRole('link', { name: '2026 春季综测' }).click()
    // the batch says which one it is in the bar above its rail, not in a
    // heading the section would have to repeat
    await expect.element(page.getByText('2026 春季综测')).toBeVisible()

    await page.getByRole('link', { name: '全部测评' }).click()
    await expect.element(page.getByRole('heading', { name: '测评批次' })).toBeVisible()
  })
})

describe('creating a batch', () => {
  // A batch is created with the people it covers, chosen from the units the
  // reader manages. With none, the dialog took a name and dates and then
  // offered an empty tree with one grey line under it; it says so first.
  it('says there is no unit to take participants from before anything is typed', async () => {
    await screen(
      { listScopeOptions: () => Effect.succeed({ nodes: [], orgTypes: [] }) },
      '/assessment/batches',
    )
    await page.getByRole('button', { name: '新建批次' }).click()
    const dialog = page.getByRole('dialog')
    await expect
      .element(dialog.getByTestId('new-batch-stuck'))
      .toHaveAttribute('data-kind', 'no-units')
    expect(dialog.getByRole('textbox', { name: '批次名称' }).elements()).toHaveLength(0)
    expect(dialog.getByRole('button', { name: '下一步' }).elements()).toHaveLength(0)
    await expect.element(dialog.getByRole('button', { name: '关闭' }).first()).toBeVisible()
  })

  it('walks two steps and picks units in place', async () => {
    const createBatch = vi.fn((_request: Request) =>
      Effect.succeed({ batch: { ...batch(), id: 'created' } }),
    )
    await screen({ createBatch }, '/assessment/batches')

    await page.getByRole('button', { name: '新建批次' }).click()
    const dialog = page.getByRole('dialog')

    // the second step is out of reach until the first one is answered
    await expect.element(dialog.getByRole('button', { name: '下一步' })).toBeDisabled()
    await dialog.getByRole('textbox', { name: '批次名称' }).fill('2026 秋季综测')
    // the calendar names a day by its whole date, so the day is matched inside it
    await dialog.getByRole('button', { name: '材料统计时间范围' }).click()
    await page
      .getByRole('button', { name: /月10日/ })
      .first()
      .click()
    await page
      .getByRole('button', { name: /月20日/ })
      .first()
      .click()
    await dialog.getByRole('button', { name: '下一步' }).click()

    // the units are chosen right here, not in a dialog stacked on this one
    await expect
      .element(dialog.getByRole('checkbox', { name: '软件学院', exact: false }))
      .toBeVisible()
    await dialog.getByRole('checkbox', { name: '软件学院', exact: false }).click()
    await dialog.getByRole('checkbox', { name: '学生', exact: false }).click()
    await dialog.getByRole('button', { name: '创建批次' }).click()

    await vi.waitFor(() => expect(createBatch).toHaveBeenCalledTimes(1))
    const sent = createBatch.mock.calls[0]![0].payload!
    expect(sent['name']).toBe('2026 秋季综测')
    // the units and types are the import's parameters, not a scope the batch
    // will carry afterwards
    expect(sent['import']).toEqual({ orgNodeIds: [NODE_ID], userTypeIds: [USER_ID] })
  })
})
