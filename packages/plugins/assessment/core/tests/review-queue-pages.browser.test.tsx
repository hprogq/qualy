import { Effect, Stream } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import QueueBadge from '../src/client/review/QueueBadge.tsx'
import ReviewInboxPage from '../src/client/review/ReviewInboxPage.tsx'
import ReviewInstancePage from '../src/client/review/ReviewInstancePage.tsx'
import { reviewClient } from './support/review-client.tsx'
import {
  batch,
  BATCH_ID,
  DEFAULT_VIEWPORT,
  inboxRow,
  ITEM_ID,
  PAGES,
  queue,
  review,
} from './support/review-pages.tsx'
import { addressNow, apiError, emptyManifest, renderScreen } from './support/screen.tsx'

// A queue longer than one page, and what wakes it.

// One decision announces its round, the queue, the claim and the account in
// one burst. Every reviewer with the round open used to read the whole queue
// once per kind of that burst; now once for all of it.
describe('the wake-ups of one decision', () => {
  it('reads the queue once for the whole burst', async () => {
    let reads = 0
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const burst = [
      'review-instance-changed',
      'review-inbox-changed',
      'entries-changed',
      'result-changed',
    ] as const
    await renderScreen({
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
          getMyOverview: () => Effect.succeed({}),
          listReviewInbox: () => {
            reads += 1
            return Effect.succeed({
              items: [inboxRow()],
              nextCursor: null,
              handledToday: 0,
              judging: true,
            })
          },
          listAwaitingSupplements: () => Effect.succeed({ items: [], nextCursor: null }),
          watchBatch: () =>
            Effect.succeed(
              Stream.concat(
                Stream.fromEffect(Effect.promise(() => gate)).pipe(
                  Stream.flatMap(() => Stream.fromIterable(burst.map((kind) => ({ kind })))),
                ),
                Stream.never,
              ),
            ),
        },
      }),
      routes: [
        { path: '/assessment/batches/:batchId/reviews', element: <ReviewInboxPage /> },
      ] as never,
      route: `/assessment/batches/${BATCH_ID}/reviews`,
    })
    await expect.element(page.getByText('周予安').first()).toBeVisible()
    await vi.waitFor(() => expect(reads).toBeGreaterThan(0))
    const before = reads
    release()
    await vi.waitFor(() => expect(reads).toBe(before + 1))
    // and nothing more follows once the burst has settled
    await new Promise((resolve) => setTimeout(resolve, 800))
    expect(reads).toBe(before + 1)
  })
})

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

describe('a queue longer than one page', () => {
  const LATER_ID = '99999999-9999-4999-8999-999999999998'
  // the api serves the queue oldest first, a page at a time; the second page
  // holds a submission the first fifty never mention
  const paged = (seen: (string | undefined)[]) => (input: { query: { page?: string } }) => {
    seen.push(input.query.page)
    return Effect.succeed({
      items: [
        inboxRow(),
        inboxRow({ instanceId: LATER_ID, participantName: '赵六', businessNo: '2023019999' }),
      ],
      handledToday: 0,
    })
  }
  const stubs = (seen: (string | undefined)[]) => ({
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
      listReviewInbox: paged(seen),
      listAwaitingSupplements: () => Effect.succeed({ items: [], nextCursor: null }),
    },
  })

  it('counts, and finds, what only the second page carries', async () => {
    await page.viewport(1280, 800)
    const seen: (string | undefined)[] = []
    await renderScreen({
      client: reviewClient(stubs(seen)),
      routes: [
        { path: '/assessment/batches/:batchId/reviews', element: <ReviewInboxPage /> },
      ] as never,
      route: `/assessment/batches/${BATCH_ID}/reviews?q=2023019999`,
    })

    await expect.element(page.getByTestId('review-stats')).toHaveAttribute('data-pending', '2')
    // the search runs over the whole queue, so the later filer is found
    await expect.element(page.getByText('赵六').first()).toBeVisible()
    expect(seen).toEqual(['1'])
  })

  // The rail stands on every page of the round, so its count is the one the
  // server keeps, not the queue walked a page at a time every half minute.
  it('badges the rail with the queue\u2019s own count, without walking the queue', async () => {
    const seen: (string | undefined)[] = []
    const base = stubs(seen)
    await renderScreen({
      client: reviewClient({
        ...base,
        assessment: {
          ...base.assessment,
          getMyOverview: () =>
            Effect.succeed({
              participant: null,
              reviewer: {
                pendingCount: 2,
                answeredAskCount: 0,
                queueGroups: [{ name: '学业', count: 2 }],
                answeredAsks: [],
              },
            }),
        },
      }),
      routes: [
        {
          path: '/assessment/batches/:batchId/reviews',
          element: <QueueBadge context={{ navigationId: 'assessment/batch-reviews/rail' }} />,
        },
      ] as never,
      route: `/assessment/batches/${BATCH_ID}/reviews`,
    })

    await expect.element(page.getByTestId('queue-badge')).toHaveAttribute('data-count', '2')
    expect(seen).toEqual([])
  })

  // Read for the first time and failed, the queue says why where it would
  // stand, on a card of its own under the page's title; another try is
  // offered where one could bring a different answer, and brings the queue.
  it('says a queue that could not be read where it would stand', async () => {
    await page.viewport(1280, 800)
    let reachable = false
    const seen: (string | undefined)[] = []
    const base = stubs(seen)
    const listed = paged(seen)
    await renderScreen({
      client: reviewClient({
        ...base,
        assessment: {
          ...base.assessment,
          listReviewInbox: (input: { query: { page?: string } }) =>
            reachable ? listed(input) : Effect.fail(apiError('SERVICE_UNAVAILABLE')),
        },
      }),
      routes: [
        { path: '/assessment/batches/:batchId/reviews', element: <ReviewInboxPage /> },
      ] as never,
      route: `/assessment/batches/${BATCH_ID}/reviews`,
    })
    const failure = page
      .getByResourceState()
      .filter({ has: page.getByRole('heading', { level: 2 }) })
    await expect.element(failure).toBeVisible()
    const seat = failure.element()
    expect(seat.getAttribute('data-state')).toBe('unavailable')
    // standing on the page's ground, not a hole in it
    expect(getComputedStyle(seat).boxShadow).not.toBe('none')
    reachable = true
    await failure.getByRole('button', { name: /重试/ }).click()
    await expect.element(page.getByTestId('review-stats')).toHaveAttribute('data-pending', '2')
  })

  it('offers no other try for a queue whose batch has gone', async () => {
    await page.viewport(1280, 800)
    const seen: (string | undefined)[] = []
    const base = stubs(seen)
    await renderScreen({
      client: reviewClient({
        ...base,
        assessment: {
          ...base.assessment,
          listReviewInbox: () => Effect.fail(apiError('ASSESSMENT_BATCH_NOT_FOUND')),
        },
      }),
      routes: [
        { path: '/assessment/batches/:batchId/reviews', element: <ReviewInboxPage /> },
      ] as never,
      route: `/assessment/batches/${BATCH_ID}/reviews`,
    })
    const state = () => document.querySelector('[data-slot="resource-state"]')
    await expect.poll(() => state()?.getAttribute('data-state') ?? null).toBe('missing')
    expect(state()?.querySelectorAll('button')).toHaveLength(0)
  })

  it('keeps the queue it showed when a later read of it fails', async () => {
    await page.viewport(1280, 800)
    let reachable = true
    let refused = 0
    const seen: (string | undefined)[] = []
    const base = stubs(seen)
    const listed = paged(seen)
    await renderScreen({
      client: reviewClient({
        ...base,
        assessment: {
          ...base.assessment,
          listReviewInbox: (input: { query: { page?: string } }) =>
            reachable
              ? listed(input)
              : Effect.sync(() => {
                  refused += 1
                }).pipe(Effect.andThen(Effect.fail(apiError('ASSESSMENT_BATCH_NOT_FOUND')))),
        },
      }),
      routes: [
        { path: '/assessment/batches/:batchId/reviews', element: <ReviewInboxPage /> },
      ] as never,
      route: `/assessment/batches/${BATCH_ID}/reviews`,
    })
    await expect.element(page.getByTestId('review-stats')).toHaveAttribute('data-pending', '2')

    // read again in the background, and this time the read fails
    reachable = false
    window.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(refused).toBeGreaterThan(0))
    await new Promise((settle) => setTimeout(settle, 300))

    // the queue it had stands; the page is not swapped for an error
    await expect.element(page.getByTestId('review-stats')).toHaveAttribute('data-pending', '2')
  })
})

// The queue a page at a time: by question the questions stand in a list
// beside one question's filings, ten to a page, the page in the address; a
// run started from a page still walks the whole question, and the way back
// from the workbench finds the queue where it was left.
describe('the queue, a page at a time', () => {
  const OTHER_ITEM = '66666666-6666-4666-8666-666666666666'
  const rowId = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`
  /** a question with `count` filings, arriving a minute apart from `from` */
  const filings = (count: number, from: number, over: Record<string, unknown> = {}) =>
    Array.from({ length: count }, (_, index) =>
      inboxRow({
        instanceId: rowId(from + index),
        participantName: `参评人${String(from + index)}`,
        businessNo: `20230${String(from + index).padStart(5, '0')}`,
        submittedAt: new Date(Date.UTC(2026, 2, 3, 0, from + index)).toISOString(),
        ...over,
      }),
    )
  // the api serves the queue oldest first: the long question arrived first
  const both = () => [
    ...filings(23, 0),
    ...filings(2, 100, { itemId: OTHER_ITEM, itemTitle: '志愿服务时长' }),
  ]
  const inboxOf = (items: readonly Record<string, unknown>[]) => ({
    items,
    nextCursor: null,
    handledToday: 4,
    judging: true,
  })
  const withBench = (
    items: readonly Record<string, unknown>[],
    search = '',
    overrides: Record<string, unknown> = {},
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
        assessment: {
          getBatch: () => Effect.succeed({ batch: batch() }),
          listReviewInbox: () => Effect.succeed(inboxOf(items)),
          listAwaitingSupplements: () => Effect.succeed({ items: [], nextCursor: null }),
          getReviewInstance: () => Effect.succeed({ review }),
          getEntryHistory: () => Effect.succeed({ revisions: [], events: [], rounds: [] }),
          ...overrides,
        },
      }),
      routes: [
        { path: '/assessment/batches/:batchId/reviews', element: <ReviewInboxPage /> },
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: (
            <div style={{ display: 'flex', height: '100dvh', flexDirection: 'column' }}>
              <ReviewInstancePage />
            </div>
          ),
        },
      ] as never,
      route: `/assessment/batches/${BATCH_ID}/reviews${search}`,
    })
  const index = () => page.getByTestId('queue-index-row')
  const rows = () => page.getByTestId('inbox-row')
  const group = () => page.getByTestId('queue-group')

  afterEach(() => window.sessionStorage.clear())

  it('lists every question in the index and pages one question twenty at a time', async () => {
    await page.viewport(1440, 900)
    await queue(inboxOf(both()), `?item=${ITEM_ID}`)
    // the whole queue and every question with work, oldest first, and how much each holds
    await expect.element(index().nth(1)).toHaveAttribute('data-key', ITEM_ID)
    expect(
      index()
        .elements()
        .map((row) => row.getAttribute('data-count')),
    ).toEqual(['25', '23', '2'])
    await expect.element(group()).toHaveAttribute('data-key', ITEM_ID)
    await expect.element(index().nth(1)).toHaveAttribute('aria-current', 'true')
    expect(rows().elements()).toHaveLength(20)
    const pager = page.getByTestId('review-queue-pager')
    await expect.element(pager).toHaveAttribute('data-pages', '2')

    await pager.getByRole('button', { name: '2' }).click()
    await expect.element(rows().first()).toHaveAttribute('data-instance', rowId(20))
    expect(document.activeElement).toBe(group().element())
    expect(rows().elements()).toHaveLength(3)
    expect(addressNow()).toContain('page=2')

    // another question starts from its own first page, and one page needs no strip
    await index().nth(2).click()
    await expect.element(group()).toHaveAttribute('data-key', OTHER_ITEM)
    expect(rows().elements()).toHaveLength(2)
    expect(addressNow()).not.toContain('page=')
    expect(page.getByTestId('review-queue-pager').elements()).toHaveLength(0)
  })

  // How much is waiting and how much moved today is about the whole queue,
  // so it is said once, in the band, not beside the filters of one view.
  it('says the whole queue’s standing in the band, whichever view is open', async () => {
    await page.viewport(1440, 900)
    await queue(inboxOf(both()), '?view=person')
    const stats = page.getByTestId('batch-band').getByTestId('review-stats')
    await expect.element(stats).toHaveAttribute('data-pending', '25')
    await expect.element(stats).toHaveAttribute('data-today', '4')
  })

  it('pages participant groups independently from their filings', async () => {
    await page.viewport(1440, 900)
    await queue(inboxOf(filings(25, 0)), '?view=person')
    await expect
      .element(page.getByTestId('review-groups-pager'))
      .toHaveAttribute('data-total', '25')
    // the whole queue, then a page of people
    expect(index().elements()).toHaveLength(21)
    await page
      .getByTestId('review-groups-pager')
      .getByRole('button', { name: '2', exact: true })
      .click()
    await expect.poll(() => index().elements().length).toBe(6)
    await expect.element(page.getByTestId('review-groups-pager')).toHaveAttribute('data-page', '2')
    expect(addressNow()).toContain('groupPage=2')
  })

  /** twenty-five people with one filing each, more than a page of the index */
  const crowd = () => filings(25, 0).map((row, at) => ({ ...row, participantId: rowId(500 + at) }))

  // A page of the index is not the queue: whoever stands on another page of
  // it was said not to be there.
  it('finds somebody by their number whichever page of the index they are on', async () => {
    await page.viewport(1440, 900)
    await queue(inboxOf(crowd()), '?view=person')
    const find = page.getByRole('searchbox', { name: '查找姓名或学号' })
    await expect.element(page.getByTestId('review-groups-pager')).toBeVisible()
    await find.fill('2023000024')
    await expect.poll(() => index().elements().length).toBe(1)
    await expect.element(index().first()).toMatchTextContent('参评人24')
    // the pages of the whole index are no pages of what was found
    expect(page.getByTestId('review-groups-pager').elements()).toHaveLength(0)

    await index().first().click()
    await expect.element(group()).toHaveAttribute('data-key', rowId(524))
    await expect.element(index().first()).toHaveAttribute('aria-current', 'true')

    // more than one page of matches says how many it leaves out, and none says so
    await find.fill('参评人')
    await expect.element(page.getByTestId('queue-index-found')).toMatchTextContent('5')
    await find.fill('没有这个人')
    await expect.element(page.getByTestId('queue-index-found')).toBeVisible()
    expect(index().elements()).toHaveLength(0)
    await find.fill('')
    await expect.poll(() => index().elements().length).toBeGreaterThan(5)
  })

  it('finds them in the select that stands in for the index as well', async () => {
    await page.viewport(414, 896)
    await queue(inboxOf(crowd()), '?view=person')
    const pick = page.getByTestId('queue-scope').getByRole('combobox', { name: '查找姓名或学号' })
    await pick.click()
    await pick.fill('参评人24')
    await page.getByRole('option', { name: /参评人24/ }).click()
    await expect.element(group()).toHaveAttribute('data-key', rowId(524))
    await expect.element(pick).toHaveValue('参评人24')
  })

  // Every row of the queue is waiting; a word saying so on each of them was
  // a column of noise. Only a round that is not simply waiting is marked.
  it('marks only the rounds that are more than waiting', async () => {
    await page.viewport(1440, 900)
    await queue(
      inboxOf([
        ...filings(1, 0),
        ...filings(1, 1, { route: 'escalation' }),
        ...filings(1, 2, { roundNo: 2 }),
      ]),
    )
    await expect.element(rows().first()).toBeVisible()
    const marks = rows()
      .elements()
      .map((row) => row.querySelector('[data-testid="inbox-row-mark"]')?.getAttribute('data-mark'))
    expect(marks).toEqual([undefined, 'escalated', 'round'])
  })

  it('shows the workbench scope after opening a search-filtered group', async () => {
    await page.viewport(1440, 900)
    await withBench(filings(3, 0), `?q=${encodeURIComponent('参评人1')}`)
    await expect.element(group()).toHaveAttribute('data-count', '1')
    await page.getByTestId('queue-run').click()
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-total', '1')
    expect(addressNow()).toContain(`run=item%3A${ITEM_ID}`)
  })

  it('keeps status, unit and search in the group run without carrying pagination', async () => {
    await page.viewport(1440, 900)
    const unit = '77777777-7777-4777-8777-777777777777'
    const other = '88888888-8888-4888-8888-888888888888'
    const items = [
      ...filings(2, 0, { unitId: unit, supplemented: true }),
      ...filings(1, 2, { unitId: other, supplemented: true }),
      ...filings(1, 3, { unitId: unit, supplemented: false }),
    ]
    const reads: Array<Record<string, unknown>> = []
    await withBench(
      items,
      `?unit=${unit}&mark=supplemented&q=${encodeURIComponent('参评人')}&page=2`,
      {
        listReviewInbox: (input: { query: Record<string, unknown> }) => {
          reads.push(input.query)
          return Effect.succeed(inboxOf(items))
        },
      },
    )
    await expect.element(group()).toHaveAttribute('data-count', '2')
    await page.getByTestId('queue-run').click()
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-total', '2')
    await expect
      .poll(() => reads.find((read) => read.focus !== undefined))
      .toMatchObject({
        itemId: ITEM_ID,
        unitId: unit,
        mark: 'supplemented',
        search: '参评人',
      })
    expect(reads.find((read) => read.focus !== undefined)).not.toHaveProperty('page')
    await userEvent.keyboard('j')
    await expect.poll(addressNow).toContain(rowId(1))
    await userEvent.keyboard('k')
    await expect.poll(addressNow).toContain(rowId(0))
  })

  it('starts at the first filtered filing from the global start button', async () => {
    await page.viewport(1440, 900)
    await withBench(filings(3, 0), `?q=${encodeURIComponent('参评人1')}`)
    await page.getByTestId('review-start').click()
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-total', '1')
    expect(addressNow()).toContain(rowId(1))
  })

  it('retains the filters when opening a participant group', async () => {
    await page.viewport(1440, 900)
    const unit = '77777777-7777-4777-8777-777777777777'
    const person = '99999999-9999-4999-8999-999999999999'
    const items = [
      ...filings(1, 0, { participantId: person, unitId: unit, supplemented: true }),
      ...filings(1, 1, {
        participantId: person,
        unitId: unit,
        supplemented: true,
        itemId: OTHER_ITEM,
      }),
      ...filings(1, 2, { participantId: person, unitId: unit, supplemented: false }),
    ]
    const reads: Array<Record<string, unknown>> = []
    await withBench(
      items,
      `?view=person&unit=${unit}&mark=supplemented&q=${encodeURIComponent('参评人')}`,
      {
        listReviewInbox: (input: { query: Record<string, unknown> }) => {
          reads.push(input.query)
          return Effect.succeed(inboxOf(items))
        },
      },
    )
    await expect.element(group()).toHaveAttribute('data-count', '2')
    await page.getByTestId('queue-run').click()
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-total', '2')
    await expect
      .poll(() => reads.find((read) => read.focus !== undefined))
      .toMatchObject({
        person,
        unitId: unit,
        mark: 'supplemented',
        search: '参评人',
      })
  })

  it('walks the whole question from a page of it, and comes back to that page', async () => {
    await page.viewport(1440, 900)
    await withBench(both(), `?item=${ITEM_ID}&page=2`)
    await expect.element(page.getByTestId('review-queue-pager')).toHaveAttribute('data-page', '2')

    // a row on the second page opens the run over the whole question
    await rows().first().click()
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-total', '23')
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-at', '21')
    // one count on the bar, and it is the queue key's
    expect(page.getByTestId('run-position').elements()).toHaveLength(1)
    await page.getByTestId('queue-key').click()
    await expect.element(page.getByTestId('queue-sheet')).toBeVisible()
    // the rail opens on the page the filing stands on
    expect(page.getByTestId('queue-row').elements()).toHaveLength(3)
    await expect.element(page.getByTestId('review-rail-pager')).toHaveAttribute('data-total', '23')
    await page
      .getByTestId('review-rail-pager')
      .getByRole('button', { name: '1', exact: true })
      .click()
    await expect.poll(() => page.getByTestId('queue-row').elements().length).toBe(20)
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => document.querySelector('[data-testid="queue-sheet"]')).toBeNull()

    // and the way back finds the queue on the page it was left on
    await page.getByTestId('queue-back').click()
    await expect.element(page.getByTestId('review-queue-pager')).toHaveAttribute('data-page', '2')
    await expect.element(group()).toHaveAttribute('data-key', ITEM_ID)
  })

  it.each([390, 500, 1440])(
    'keeps the tabs in place when the review action arrives at %ipx',
    async (width) => {
      await page.viewport(width, 844)
      const answer = inboxOf(both())
      let resolve!: (value: typeof answer) => void
      const delayed = new Promise<typeof answer>((done) => {
        resolve = done
      })
      await withBench(both(), '', {
        listReviewInbox: () => Effect.promise(() => delayed),
        listAwaitingSupplements: () =>
          Effect.succeed({ items: [], total: 3, page: 1, pageSize: 10, answered: 0 }),
      })
      const start = page.getByTestId('review-start')
      await expect.element(start).not.toBeInTheDocument()
      const header = page.getByTestId('batch-band')
      const tabs = header.getByRole('tablist')
      await expect.element(tabs).toBeVisible()
      await document.fonts.ready
      const before = tabs.element().getBoundingClientRect().top
      resolve(answer)
      await expect.element(start).toBeVisible()
      expect(tabs.element().getBoundingClientRect().top).toBeCloseTo(before, 0)
      const title = header.getByRole('heading').element()
      const stats = page.getByTestId('review-stats').element()
      const centerY = (node: Element) => {
        const box = node.getBoundingClientRect()
        return box.top + box.height / 2
      }
      expect(Math.abs(centerY(title) - centerY(start.element()))).toBeLessThan(1)
      if (width < 768) {
        const bounds = stats.getBoundingClientRect()
        expect(bounds.top).toBeGreaterThan(title.getBoundingClientRect().bottom)
        expect(bounds.left).toBeCloseTo(title.getBoundingClientRect().left, 0)
        expect(bounds.right).toBeLessThan(header.element().getBoundingClientRect().right)
      } else {
        expect(Math.abs(centerY(title) - centerY(stats))).toBeLessThan(1)
      }
    },
  )

  // The band's key is for somebody who only wants to get through what is
  // waiting: the whole queue, from its oldest filing.
  it('starts the whole queue from its oldest filing from the band', async () => {
    await page.viewport(1440, 900)
    await withBench(both(), `?item=${OTHER_ITEM}`)
    await page.getByTestId('review-start').click()
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-total', '25')
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-at', '1')
  })

  it('walks to the next and previous filing across a server page boundary', async () => {
    await page.viewport(1440, 900)
    await withBench(both(), `?item=${ITEM_ID}`)
    await expect.element(rows().last()).toHaveAttribute('data-instance', rowId(19))
    await rows().last().click()
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-at', '20')
    await userEvent.keyboard('j')
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-at', '21')
    expect(addressNow()).toContain(rowId(20))
    await userEvent.keyboard('k')
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-at', '20')
    expect(addressNow()).toContain(rowId(19))
  })

  it('starts a question at its first filing even when the last page holds only one', async () => {
    await page.viewport(1440, 900)
    await withBench(filings(21, 0), `?item=${ITEM_ID}&page=2`)
    await expect.element(rows().first()).toHaveAttribute('data-instance', rowId(20))
    await expect.element(page.getByTestId('queue-run')).toBeVisible()
    await page.getByTestId('queue-run').click()
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-at', '1')
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-total', '21')
  })

  it('keeps the previous rail page while loading and offers retry when the next page fails', async () => {
    await page.viewport(1440, 900)
    let release: () => void = () => undefined
    const delayed = new Promise<void>((resolve) => {
      release = resolve
    })
    let failing = true
    await withBench(both(), '', {
      listReviewInbox: ({ query }: { query: { view?: string; page?: string; focus?: string } }) =>
        query.view === undefined && query.focus === undefined && query.page === '2' && failing
          ? Effect.promise(() => delayed).pipe(
              Effect.andThen(Effect.fail(apiError('SERVICE_UNAVAILABLE'))),
            )
          : Effect.succeed(inboxOf(both())),
    })
    await rows().first().click()
    await page.getByTestId('queue-key').click()
    await expect.poll(() => page.getByTestId('queue-row').elements().length).toBe(20)
    await page
      .getByTestId('review-rail-pager')
      .getByRole('button', { name: '2', exact: true })
      .click()
    expect(page.getByTestId('queue-row').elements()).toHaveLength(20)
    expect(document.activeElement?.closest('[data-testid="queue-sheet"]')).not.toBeNull()
    release()
    const retry = page.getByTestId('queue-sheet').getByRole('button', { name: /重试/ })
    await expect.element(retry).toBeVisible()
    failing = false
    await retry.click()
    await expect.poll(() => page.getByTestId('queue-row').elements().length).toBe(3)
  })

  // On a phone the queue opens in brief, and a question is a step in.
  it('steps into a question on a phone', async () => {
    await page.viewport(390, 844)
    await queue(inboxOf(both()))
    await expect.element(rows().first()).toBeVisible()
    expect(rows().elements()).toHaveLength(5)
    await expect.element(page.getByTestId('queue-scope')).toBeVisible()

    await page.getByTestId('queue-group-more').click()
    await expect.element(group()).toHaveAttribute('data-key', ITEM_ID)
    expect(rows().elements()).toHaveLength(20)
    expect(addressNow()).toContain(`item=${ITEM_ID}`)
  })

  it('shows a brief for the day, then pages through the whole day', async () => {
    await page.viewport(1440, 900)
    await queue(inboxOf(both()), '?view=time')
    await expect.element(rows().first()).toHaveAttribute('data-instance', rowId(0))
    expect(rows().elements()).toHaveLength(3)
    await page.getByTestId('queue-group-more').click()
    await expect.element(group()).toHaveAttribute('data-key', '2026-03-03')
    await expect.element(page.getByTestId('review-queue-pager')).toHaveAttribute('data-total', '25')
    expect(rows().elements()).toHaveLength(20)
  })
})
