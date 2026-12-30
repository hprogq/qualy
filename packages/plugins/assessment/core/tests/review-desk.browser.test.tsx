import { Effect, Queue, Stream } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import QueueBadge from '../src/client/review/QueueBadge.tsx'
import {
  ago,
  BATCH_ID,
  batchOf,
  DAY,
  DEFAULT_VIEWPORT,
  HOUR,
  ITEM_ID,
  openScene,
  OTHER_ITEM_ID,
  PAGES,
  queueOf,
  roundId,
  type Scene,
  timelineOf,
  waitingOf,
} from './support/bench.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The page of a reviewer's work: what waits for them, what they wait for, and
// what they have done. What the table itself does with its columns is in
// claims-table.browser.test.tsx; judging a claim is on a page of its own.

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

const rows = () => page.getByTestId('claims-table').getByRole('row')
const contents = () => page.getByRole('region', { name: '审核工作目录' })
const begin = () => page.getByTestId('begin-run')
const find = () => page.getByRole('searchbox')

const open = async (at: string, scene: Scene = {}, width = 1440, height = 900) => {
  await page.viewport(width, height)
  const rendered = await openScene({ ...scene, at: `/reviews${at}` })
  await expect.element(page.getByText('审核工作').first()).toBeVisible()
  return rendered
}

/** two questions, and claims that are here for more than one reason */
const mixed = [
  waitingOf(1),
  waitingOf(2, { sort: 'raised', roundNo: 2 }),
  waitingOf(3, { itemId: OTHER_ITEM_ID, itemTitle: '创新实践', sort: 'appeal' }),
  waitingOf(4, { sort: 'again', roundNo: 2 }),
]

describe('what waits for the reader', () => {
  it('is one table in the order it came, with why each is here', async () => {
    await open('', { rows: mixed })
    await expect.poll(() => rows().elements().length).toBe(5)
    await expect.element(rows().nth(1)).toMatchTextContent('周予安')
    await expect.element(rows().nth(2)).toMatchTextContent('复核')
    await expect.element(rows().nth(3)).toMatchTextContent('申诉')
    await expect.element(rows().nth(1)).toMatchTextContent('2 天')
    // until when judging goes on, beside the name of the page
    await expect.element(page.getByTestId('until')).toBeVisible()
    expect(document.documentElement.scrollWidth).toBe(1440)
    expect(document.documentElement.scrollHeight).toBe(900)
  })

  it('opens a claim into the run of what is listed', async () => {
    await open('?q=数学&sort=-waited', { rows: mixed })
    await page.getByRole('link', { name: /李明/ }).click()
    await expect.poll(addressNow).toContain(roundId(2))
    expect(new URL(addressNow(), 'http://here').searchParams.get('run')).toBe(
      'q=%E6%95%B0%E5%AD%A6&sort=-waited',
    )
  })

  it('begins with the first that is listed, once it is known which that is', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    await open('', {
      rows: mixed,
      stubs: {
        listReviewQueue: ({ query }: { query: Record<string, unknown> }) =>
          Effect.promise(async () => {
            if (query['search'] !== undefined) await gate
            return queueOf(mixed, query)
          }),
      },
    })
    await expect.element(begin()).toHaveAttribute('href', expect.stringContaining(roundId(1)))
    await find().fill('王晓')
    // what is on screen is still the choice before: there is nothing to begin with
    await expect.element(begin()).toBeDisabled()
    release()
    await expect.element(begin()).toHaveAttribute('href', expect.stringContaining(roundId(3)))
    await expect.element(begin()).toMatchTextContent('1')
  })

  it('is narrowed to one question from the contents, and to a kind of round by its key', async () => {
    const asked: Record<string, unknown>[] = []
    await open('', {
      rows: mixed,
      stubs: {
        listReviewQueue: ({ query }: { query: Record<string, unknown> }) => {
          asked.push(query)
          return Effect.succeed(queueOf(mixed, query))
        },
      },
    })
    await page.getByRole('button', { name: /^创新实践/ }).click()
    await expect.poll(addressNow).toContain(`item=${OTHER_ITEM_ID}`)
    await expect.element(page.getByRole('heading', { level: 2, name: '创新实践' })).toBeVisible()
    await expect.poll(() => asked.at(-1)).toMatchObject({ itemId: OTHER_ITEM_ID })
    await page.getByRole('button', { name: /^待审核/ }).click()
    await expect.poll(addressNow).not.toContain('item=')
    const kinds = page.getByRole('group', { name: '按审核轮次筛选' })
    await kinds.getByRole('button', { name: /^申诉/ }).click()
    await expect.poll(() => asked.at(-1)?.['filter']).toBe(JSON.stringify({ round: ['appeal'] }))
    // and back at the same key
    await kinds.getByRole('button', { name: /^申诉/ }).click()
    await expect.poll(() => asked.at(-1)?.['filter']).toBeUndefined()
  })

  it('waits for a word to be composed before it looks for it', async () => {
    const searches: unknown[] = []
    await open('', {
      rows: mixed,
      stubs: {
        listReviewQueue: ({ query }: { query: Record<string, unknown> }) => {
          if (query['search'] !== undefined) searches.push(query['search'])
          return Effect.succeed(queueOf(mixed, query))
        },
      },
    })
    await expect.element(find()).toBeVisible()
    const input = find().element() as HTMLInputElement
    const enter = (value: string, isComposing: boolean) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new InputEvent('input', { bubbles: true, data: value, isComposing }))
    }
    input.focus()
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    enter('shu xue', true)
    // picking the characters takes longer than a pause in typing does
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(searches).toEqual([])
    enter('数学', true)
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '数学' }))
    await expect.poll(() => searches).toEqual(['数学'])
  })

  it('says how many are left of how many, and takes the choice away again', async () => {
    await open('?q=王晓', { rows: mixed })
    await expect.poll(() => rows().elements().length).toBe(2)
    await expect.element(page.getByTestId('narrowed')).toMatchTextContent('1')
    await open('?q=没有此人', { rows: mixed })
    await expect.element(page.getByText('没有符合条件的申报')).toBeVisible()
  })

  it('is read a page at a time, and the whole of it begun from any page', async () => {
    const many = Array.from({ length: 60 }, (_, index) => waitingOf(index + 1))
    await open('?page=2', { rows: many })
    await expect.poll(() => rows().elements().length).toBe(11)
    await expect.element(rows().nth(1)).toMatchTextContent('参评人51')
    await expect.element(begin()).toHaveAttribute('href', expect.stringContaining(roundId(1)))
  })
})

describe('nothing waits', () => {
  const bare = (judging: boolean, timeline: Record<string, unknown> = {}): Scene => ({
    rows: [],
    stubs: {
      getReviewDesk: () =>
        Effect.succeed({ judging, waiting: 0, asked: 0, judgedToday: 0, items: [] }),
      getTimeline: () => Effect.succeed(timelineOf(timeline)),
    },
  })

  it('because nothing has come', async () => {
    await open('', bare(true))
    const none = page.getByTestId('desk-empty')
    await expect.element(none).toHaveAttribute('data-empty', 'clear')
    expect(begin().elements()).toHaveLength(0)
  })

  it('because judging is shut, which is another thing, and says when it opens', async () => {
    await open('', bare(false, { reviewing: false }))
    await expect.element(page.getByTestId('desk-empty')).toHaveAttribute('data-empty', 'shut')
  })
})

describe('what the reader waits for', () => {
  const asks = [
    { n: 1, dueAt: new Date(Date.now() + 5 * HOUR).toISOString() },
    { n: 2, dueAt: new Date(Date.now() + 3 * DAY).toISOString() },
  ].map(({ n, dueAt }) => ({
    requestId: `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`,
    instanceId: roundId(n),
    entryId: `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`,
    itemId: ITEM_ID,
    itemTitle: '学科竞赛',
    participantName: waitingOf(n).participantName,
    businessNo: null,
    unitName: '软件2023级2班',
    name: [{ label: null, value: '全国大学生数学竞赛' }],
    instructions: '证书照片反光，无法辨识',
    wants: [{ label: '获奖证书', kind: 'file' as const }],
    requestedAt: ago(DAY),
    dueAt,
  }))
  const scene = (cancelled = vi.fn(() => Effect.succeed({}))): Scene => ({
    stubs: {
      listAwaitingSupplements: () =>
        Effect.succeed({ items: asks, total: asks.length, page: 1, pageSize: 50 }),
      cancelSupplement: cancelled,
    },
  })

  it('says what was asked for and how long there is left, and can be taken back', async () => {
    const cancelled = vi.fn((_asked: { params: { requestId: string } }) => Effect.succeed({}))
    await open('?view=asked', scene(cancelled as never))
    const row = page.getByTestId('asked-row').first()
    await expect.element(row).toMatchTextContent('周予安')
    await expect.element(row).toMatchTextContent('证书照片反光，无法辨识')
    await expect.element(row).toMatchTextContent('4 小时')
    await row.getByRole('button', { name: '撤回' }).click()
    const sure = page.getByRole('alertdialog')
    await expect.element(sure).toMatchTextContent('周予安')
    await sure.getByRole('button', { name: '撤回请求' }).click()
    await expect.poll(() => cancelled.mock.calls.length).toBe(1)
    expect(cancelled.mock.calls[0]![0].params.requestId).toBe(asks[0]!.requestId)
  })
})

describe('what the reader has done', () => {
  const act = (n: number, over: Record<string, unknown>) => ({
    id: `act-${String(n)}`,
    act: 'pass',
    at: ago(n * HOUR),
    instanceId: roundId(n),
    entryId: `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`,
    itemId: ITEM_ID,
    itemTitle: '学科竞赛',
    participantName: waitingOf(n).participantName,
    businessNo: null,
    unitName: '软件2023级2班',
    name: [{ label: null, value: '全国大学生数学竞赛' }],
    reason: null,
    comment: null,
    adjusted: null,
    worth: null,
    settled: false,
    outcome: null,
    route: 'normal',
    ask: null,
    opens: true,
    ...over,
  })

  it('is told a day at a time, with what became of each, and read on from there', async () => {
    const pages = [
      {
        items: [
          act(1, { worth: '3.00', outcome: 'approved', settled: true }),
          act(2, {
            act: 'refuse',
            outcome: 'rejected',
            settled: true,
            reason: '与已有申报重复',
            comment: '第1学期已申报',
            opens: false,
          }),
        ],
        nextCursor: 'more',
        days: [{ day: '2026-01-01', counts: { pass: 1, refuse: 1, ask: 0, raise: 0 } }],
        itemIds: [ITEM_ID],
      },
      {
        items: [
          act(30, { act: 'raise', reason: '材料真实性存疑' }),
          // others went on from these: how it ended is told, and no figure
          act(31, { outcome: 'approved' }),
          act(32, { act: 'refuse', outcome: 'approved' }),
        ],
        nextCursor: null,
        days: [],
        itemIds: null,
      },
    ]
    const asked: Record<string, unknown>[] = []
    await open('?view=done', {
      stubs: {
        listReviewActs: ({ query }: { query: Record<string, unknown> }) => {
          asked.push(query)
          return Effect.succeed(query['cursor'] === 'more' ? pages[1]! : pages[0]!)
        },
      },
    })
    const done = page.getByTestId('act-row')
    await expect.poll(() => done.elements().length).toBe(2)
    await expect.element(done.first()).toMatchTextContent('3.00')
    await expect.element(done.nth(1)).toMatchTextContent('与已有申报重复')
    // only what may still be read is a way in
    expect(done.nth(0).getByRole('link').elements()).toHaveLength(1)
    expect(done.nth(1).getByRole('link').elements()).toHaveLength(0)
    await page.getByRole('button', { name: '显示更早的记录' }).click()
    await expect.poll(() => done.elements().length).toBe(5)
    await expect.element(done.nth(2)).toMatchTextContent('审核中')
    await expect.element(done.nth(3)).toMatchTextContent('已通过')
    await expect.element(done.nth(4)).toMatchTextContent('已通过')
    await page
      .getByRole('radiogroup', { name: '审核结果' })
      .getByRole('radio', { name: '不通过' })
      .click({ force: true })
    await expect.poll(() => asked.at(-1)).toMatchObject({ act: 'refuse' })
    expect(addressNow()).toContain('act=refuse')
  })
})

describe('keeping current', () => {
  it('reads once for all the wake-ups of one decision', async () => {
    let reads = 0
    const line = Effect.runSync(Queue.unbounded<{ kind: string }>())
    await open('', {
      rows: mixed,
      stubs: {
        watchBatch: () => Effect.succeed(Stream.fromQueue(line)),
        listReviewQueue: ({ query }: { query: Record<string, unknown> }) => {
          reads += 1
          return Effect.succeed(queueOf(mixed, query))
        },
      },
    })
    await expect.poll(() => rows().elements().length).toBe(5)
    const before = reads
    for (const kind of [
      'review-instance-changed',
      'review-inbox-changed',
      'entries-changed',
      'result-changed',
    ])
      Effect.runSync(Queue.offer(line, { kind }))
    await expect.poll(() => reads).toBe(before + 1)
    await new Promise((resolve) => setTimeout(resolve, 800))
    expect(reads).toBe(before + 1)
  })

  it('says so where the work could not be read, and offers another try', async () => {
    let reachable = false
    await page.viewport(1440, 900)
    await openScene({
      at: '/reviews',
      rows: mixed,
      stubs: {
        getReviewDesk: () =>
          reachable
            ? Effect.succeed({ judging: true, waiting: 4, asked: 0, judgedToday: 0, items: [] })
            : Effect.fail(apiError('BAD_REQUEST')),
      },
    })
    const failure = page.getByResourceState().first()
    await expect.element(failure).toBeVisible()
    reachable = true
    await failure.getByRole('button', { name: '重试' }).click()
    await expect.poll(() => rows().elements().length).toBe(5)
  })

  // The rail stands beside every page of the round, the bench too, and counts
  // by the overview's read: whatever a page hears about the queue has to
  // reach that count.
  it.each(['sync', 'phase-changed', 'review-instance-changed', 'review-inbox-changed'] as const)(
    'has the rail count again when %s says so',
    async (kind) => {
      let waiting = 3
      const line = Effect.runSync(Queue.unbounded<{ kind: string }>())
      await page.viewport(1440, 900)
      const { default: ReviewInboxPage } = await import('../src/client/review/ReviewInboxPage.tsx')
      const empty = { items: [], total: 0, page: 1, pageSize: 50 }
      await renderScreen({
        client: fakeClient({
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
            getBatch: () => Effect.succeed({ batch: batchOf() }),
            getTimeline: () => Effect.succeed(timelineOf()),
            listItems: () => Effect.succeed({ items: [] }),
            listScoreGroups: () => Effect.succeed({ groups: [] }),
            getReviewDesk: () =>
              Effect.succeed({ judging: true, waiting, asked: 0, judgedToday: 0, items: [] }),
            listReviewQueue: () => Effect.succeed(queueOf([])),
            listAwaitingSupplements: () => Effect.succeed(empty),
            listReviewActs: () =>
              Effect.succeed({ ...empty, nextCursor: null, days: [], itemIds: [] }),
            getMyOverview: () =>
              Effect.succeed({ participant: null, reviewer: { pendingCount: waiting } }),
            watchBatch: () => Effect.succeed(Stream.fromQueue(line)),
          },
        }),
        routes: [
          {
            path: '/assessment/batches/:batchId/reviews',
            element: (
              <>
                <QueueBadge context={{ navigationId: 'assessment/batch-reviews/rail' }} />
                <ReviewInboxPage />
              </>
            ),
          },
        ] as never,
        route: `/assessment/batches/${BATCH_ID}/reviews`,
      })
      const badge = page.getByTestId('queue-badge')
      await expect.element(badge).toHaveAttribute('data-count', '3')
      waiting = 2
      Effect.runSync(Queue.offer(line, { kind }))
      await expect.element(badge).toHaveAttribute('data-count', '2')
    },
  )
})

describe('the same work in the hand', () => {
  it('takes turns with its three lists, each a line a thumb can hit', async () => {
    await open('', { rows: mixed }, 390, 844)
    await expect.element(page.getByRole('link', { name: /周予安/ })).toBeVisible()
    for (const link of page.getByRole('link').elements())
      expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(40)
    expect(document.documentElement.scrollWidth).toBe(390)
    await page
      .getByRole('radiogroup', { name: '审核工作' })
      .getByRole('radio', { name: /^审核记录/ })
      .click({ force: true })
    await expect.poll(addressNow).toContain('view=done')
  })

  it('offers the questions along the top', async () => {
    await open('', { rows: mixed }, 390, 844)
    await page
      .getByRole('group', { name: '项目' })
      .getByRole('button', { name: /创新实践/ })
      .click()
    await expect.poll(addressNow).toContain(`item=${OTHER_ITEM_ID}`)
  })
})

it('has its contents beside it, with what waits on each question', async () => {
  await open('', { rows: mixed })
  await expect.element(contents().getByRole('button', { name: /^学科竞赛/ })).toBeVisible()
  const lines = [...document.querySelectorAll<HTMLElement>('[data-line]')].map((line) => [
    line.dataset['line'],
    line.textContent,
  ])
  expect(lines).toEqual([
    ['waiting', '待审核4'],
    ['asked', '待补材料'],
    ['done', '审核记录'],
    // a question stands under its groups, with what waits on it
    [OTHER_ITEM_ID, '创新实践1'],
    [ITEM_ID, '学科竞赛3'],
  ])
})
