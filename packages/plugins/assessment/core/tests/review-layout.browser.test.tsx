import { reviewClient } from './support/review-client.tsx'
import ReviewInstancePage from '../src/client/review/ReviewInstancePage.tsx'
import ReviewInboxPage from '../src/client/review/ReviewInboxPage.tsx'
import QueueBadge from '../src/client/review/QueueBadge.tsx'
import { UNNAMED } from '../src/client/roster/unit-path.ts'
import WorkspaceShell from '@qualy/plugin-layout-default/client/WorkspaceShell'
import { Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { Effect, Stream } from 'effect'
import {
  ScreenFillScope,
  ScreenFootScope,
  useScreenFillClaimed,
  useScreenFootClaimed,
} from '@qualy/web-runtime'
import { addressNow, apiError, emptyManifest, renderScreen } from './support/screen.tsx'
import { ReviewFiles } from '../src/attachment/contexts.ts'
const attachmentContentUrl = (id: string) =>
  ReviewFiles.at({ instanceId: INSTANCE_ID }).contentUrl(id, 'test-reader')
import * as m from '#messages'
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

const BATCH_ID = '11111111-1111-4111-8111-111111111111'
const ITEM_ID = '22222222-2222-4222-8222-222222222222'
const ENTRY_ID = '33333333-3333-4333-8333-333333333333'
const PARTICIPANT_ID = '44444444-4444-4444-8444-444444444444'
const INSTANCE_ID = '55555555-5555-4555-8555-555555555555'

/** what the runner gives every other suite, so this one hands it back */
const DEFAULT_VIEWPORT = { width: 414, height: 896 }

const PAGES = [
  { id: 'assessment/batch-reviews', path: '/assessment/batches/:batchId/reviews' },
  { id: 'assessment/review-instance', path: '/assessment/batches/:batchId/reviews/:instanceId' },
].map((entry) => ({ ...entry, layout: 'admin' }))

const batch = () => ({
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

const review = {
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

const inboxRow = (over: Record<string, unknown> = {}) => ({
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

const queue = (inbox?: Record<string, unknown>, search = '') =>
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

const open = (
  stubs: Record<string, unknown> = {},
  locale: 'zh-CN' | 'en-US' = 'zh-CN',
  storage: Record<string, string> = {},
) =>
  renderScreen({
    locale,
    storage,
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
        // named because a wake-up stales the rail's count with the queue;
        // nothing on these screens reads it
        getMyOverview: () => Effect.fail(apiError('SERVICE_UNAVAILABLE')),
        listReviewInbox: () =>
          Effect.succeed({
            items: [
              inboxRow(),
              inboxRow({
                instanceId: '99999999-9999-4999-8999-999999999999',
                participantName: '李明',
              }),
            ],
            nextCursor: null,
            handledToday: 0,
          }),
        getReviewInstance: () => Effect.succeed({ review }),
        getEntryHistory: () => Effect.succeed({ revisions: [], events: [], rounds: [] }),
        ...stubs,
      },
    }),
    routes: [
      {
        path: '/assessment/batches/:batchId/reviews/:instanceId',
        // the height the shell gives it, so the parts scroll inside the
        // workbench the way they do in the app rather than growing the page
        // inline for the same reason as the paper fixture: test layout must
        // not borrow opaque classes from the application stylesheet
        element: (
          <div
            style={{
              display: 'flex',
              height: '100dvh',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            <ReviewInstancePage />
          </div>
        ),
      },
    ] as never,
    route: `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
  })

/** a pointer with no hover and no precision, whatever the runner's is */
const asThumb = () => {
  const real = window.matchMedia.bind(window)
  window.matchMedia = ((query: string) =>
    query.includes('pointer: fine')
      ? { matches: false, media: query, addEventListener() {}, removeEventListener() {} }
      : real(query)) as typeof window.matchMedia
  return () => {
    window.matchMedia = real
  }
}

const parts = () =>
  [...document.querySelectorAll('[data-workbench-part]')]
    .filter((node) => node instanceof HTMLElement && node.offsetParent !== null)
    .map((node) => (node as HTMLElement).dataset['workbenchPart'])

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

describe('one workbench, three widths', () => {
  it.each([390, 1280])(
    'keeps the filing layout unchanged while downloading at %i px',
    async (width) => {
      await page.viewport(width, 844)
      const ids = ['77777777-7777-4777-8777-777777777777', '88888888-8888-4888-8888-888888888888']
      await open({
        getReviewInstance: () =>
          Effect.succeed({
            review: {
              ...review,
              files: ids.map((id, index) => ({
                id,
                filename: `scan-${String(index)}.pdf`,
                declaredMime: 'application/pdf',
                size: '204800',
                status: 'bound' as const,
              })),
              revision: { ...review.revision, payload: { scan: ids } },
              form: {
                itemType: 'evidence',
                formConfig: {
                  fields: [{ key: 'scan', type: 'attachment', label: '考核表扫描件' }],
                },
              },
            },
          }),
      })
      const download = page.getByRole('button', { name: m.review_downloadAll() })
      await expect.element(page.getByRole('link', { name: 'scan-1.pdf' })).toBeVisible()
      const field = download.element().closest('dt')!
      const geometry = () =>
        [field, field.firstElementChild!, download.element(), field.nextElementSibling!].map(
          (element) => {
            const { x, y, width, height } = element.getBoundingClientRect()
            return { x, y, width, height }
          },
        )
      const before = geometry()
      for (let attempt = 0; attempt < 2; attempt += 1) {
        await download.click()
        const frames = [...field.querySelectorAll('iframe')]
        expect(frames).toHaveLength(ids.length)
        expect(frames.map((frame) => frame.getAttribute('src'))).toEqual(
          ids.map(attachmentContentUrl),
        )
        // The real stylesheet resets iframe to display:block, overriding the
        // browser's default [hidden] rule unless the download owns its display.
        for (const frame of frames) {
          expect(frame.getClientRects()).toHaveLength(0)
        }
        expect(geometry()).toEqual(before)
      }
    },
  )

  it('keeps long mobile panes inside the room above the decisions', async () => {
    await page.viewport(390, 667)
    await open({
      getReviewInstance: () =>
        Effect.succeed({
          review: {
            ...review,
            revision: {
              ...review.revision,
              payload: { ...review.revision.payload, note: 'Long filing content. '.repeat(2000) },
            },
            events: Array.from({ length: 80 }, (_, index) => ({
              ...review.events[0]!,
              id: `event-${String(index)}`,
            })),
          },
        }),
    })
    const bar = page.getByTestId('decision-bar')
    await expect.element(bar).toBeVisible()
    for (const part of ['filing', 'flow']) {
      await page
        .getByTestId('workbench-anchor')
        .nth(part === 'flow' ? 0 : 1)
        .click()
      const viewport = document.querySelector<HTMLElement>(
        `[data-workbench-part="${part}"] [data-slot="scroll-area-viewport"]`,
      )!
      expect(viewport.clientHeight).toBeGreaterThan(50)
      expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight)
      expect(bar.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
        window.innerHeight + 1,
      )
      expect(viewport.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        bar.element().getBoundingClientRect().top + 1,
      )
      viewport.scrollTop = viewport.scrollHeight
      await expect.poll(() => viewport.scrollTop).toBeGreaterThan(0)
      expect(bar.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
        window.innerHeight + 1,
      )
    }
  })

  it('pages the parts on a phone and opens on the filing', async () => {
    await page.viewport(390, 844)
    await open()
    await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()

    // all three faces exist side by side - the pager shows one whole face
    // at a time, and nothing was traded away to get there
    expect(parts()).toEqual(['flow', 'filing', 'about'])

    // the judged material is the visual centre: the pager opens on the
    // filing, not on the first page in reading order
    const anchors = page.getByTestId('workbench-anchor')
    expect(anchors.elements()).toHaveLength(3)
    await expect.element(anchors.nth(1)).toHaveAttribute('data-reading', 'yes')

    // the strip moves the pager rather than replacing anything: pressing a
    // face marks it, and every face is still there afterwards
    await page.getByTestId('workbench-anchor').nth(2).click()
    await vi.waitFor(async () => {
      await expect
        .element(page.getByTestId('workbench-anchor').nth(2))
        .toHaveAttribute('data-reading', 'yes')
    })
    await expect.element(anchors.nth(1)).toHaveAttribute('data-reading', 'no')
    expect(parts()).toEqual(['flow', 'filing', 'about'])
  })

  it('keeps three columns and trades the queue rail away on a laptop', async () => {
    await page.viewport(1280, 800)
    await open()
    await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()
    // the columns get the width first: all three stand, and the queue
    // becomes the key at the left of the header instead of a rail
    expect(parts()).toEqual(['flow', 'filing', 'about'])
    // the clause heads what the filing is read against
    await expect.element(page.getByTestId('section-basis')).toMatchTextContent(/第十二条/)
    await expect.element(page.getByTestId('queue-key')).toBeVisible()
    expect(document.querySelector('[data-testid="queue-sheet"]')).toBeNull()
  })

  // The queue never stands beside the bench: who else is waiting is looked
  // up when the reviewer wants to jump, so it comes out from the side when
  // asked for, at every width, and the three columns keep the room.
  it('brings the queue out from the side when asked, on a desk as on a laptop', async () => {
    await page.viewport(1680, 950)
    await open()
    await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()
    expect(parts()).toEqual(['flow', 'filing', 'about'])
    expect(document.querySelector('[data-testid="queue-sheet"]')).toBeNull()
    await page.getByTestId('queue-key').click()
    await expect.element(page.getByTestId('queue-sheet')).toBeVisible()
    await expect.element(page.getByTestId('queue-sheet').getByText('李明')).toBeVisible()
  })

  it('lets the outer columns be dragged, between bounds it advertises', async () => {
    await page.viewport(1680, 950)
    await open()
    await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()
    const flowWidth = () =>
      document.querySelector<HTMLElement>('[data-workbench-part="flow"]')?.getBoundingClientRect()
        .width ?? 0
    const handle = page.getByTestId('bench-handle-flow')
    const seat = handle.element() as HTMLElement
    // the three parts side by side in one row, the handles standing on their
    // edges: a part left to find its own cell once landed on a second row
    const boxes = [...document.querySelectorAll<HTMLElement>('[data-workbench-part]')].map((part) =>
      part.getBoundingClientRect(),
    )
    expect(boxes).toHaveLength(3)
    expect(new Set(boxes.map((box) => Math.round(box.top))).size).toBe(1)
    expect(Math.abs(seat.getBoundingClientRect().left + 4 - boxes[1]!.left)).toBeLessThanOrEqual(1)
    // the boundary says what it will take, the way any separator does: a
    // column dragged to a sliver is one the next filing cannot be read in
    expect(seat.getAttribute('role')).toBe('separator')
    expect(seat.getAttribute('aria-valuemin')).toBe('272')
    expect(seat.getAttribute('aria-valuemax')).toBe('640')

    const { userEvent } = await import('vitest/browser')
    const before = flowWidth()
    seat.focus()
    await userEvent.keyboard('{ArrowRight}')
    await expect.poll(flowWidth).toBeGreaterThan(before)
    const grown = flowWidth()
    await userEvent.keyboard('{ArrowLeft}')
    await expect.poll(flowWidth).toBeLessThan(grown)
    // and never outside what it advertised
    const now = Number(seat.getAttribute('aria-valuenow'))
    expect(now).toBeGreaterThanOrEqual(272)
    expect(now).toBeLessThanOrEqual(640)
    window.localStorage.removeItem('qualy:review-bench-columns')
  })

  it('opens the queue from the keyboard and walks it with the arrows', async () => {
    await page.viewport(1680, 950)
    await open()
    await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()
    const { userEvent } = await import('vitest/browser')
    await userEvent.keyboard('q')
    await expect.element(page.getByTestId('queue-sheet')).toBeVisible()
    const stoodOn = () =>
      document
        .querySelector('[data-testid="queue-row"][data-at="true"]')
        ?.getAttribute('data-queue-index')
    const before = stoodOn()
    await userEvent.keyboard('{ArrowDown}')
    await expect.poll(stoodOn).not.toBe(before)
    await userEvent.keyboard('q')
    await expect.poll(() => document.querySelector('[data-testid="queue-sheet"]')).toBeNull()
  })

  // A phase that keeps judging shut empties the queue however much is
  // waiting, and nothing arrives until it opens: the empty queue says so
  // rather than promising new work.
  it('says judging is closed rather than that nothing has arrived', async () => {
    await queue({ items: [], nextCursor: null, handledToday: 0, judging: false })
    await expect
      .element(page.getByTestId('review-inbox-empty'))
      .toHaveAttribute('data-empty', 'closed')
  })

  it('says nothing has arrived while judging is open', async () => {
    await page.viewport(1440, 900)
    await queue({ items: [], nextCursor: null, handledToday: 0, judging: true })
    await expect
      .element(page.getByTestId('review-inbox-empty'))
      .toHaveAttribute('data-empty', 'nothing')
    await expect.element(page.getByTestId('review-start')).not.toBeInTheDocument()
    const stats = page.getByTestId('review-stats').element()
    const inset = stats.closest('[data-slot="page-container"]')!
    const right =
      inset.getBoundingClientRect().right - parseFloat(getComputedStyle(inset).paddingRight)
    expect(stats.getBoundingClientRect().right).toBeCloseTo(right, 0)
  })

  // The workbench is a screenful at every width and scrolls its parts
  // inside itself, so it says so to the shell: a shell that keeps room for
  // a page scrollbar beside it only draws an empty strip down its right.
  it('claims the whole screen from the shell around it', async () => {
    await page.viewport(1440, 900)
    function Claimed() {
      return <span data-testid="fill-claimed" data-claimed={String(useScreenFillClaimed())} />
    }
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
          listReviewInbox: () =>
            Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
          getReviewInstance: () => Effect.succeed({ review }),
          getEntryHistory: () => Effect.succeed({ revisions: [], events: [], rounds: [] }),
        },
      }),
      routes: [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: (
            <ScreenFillScope>
              <Claimed />
              <div style={{ display: 'flex', height: '90dvh', flexDirection: 'column' }}>
                <ReviewInstancePage />
              </div>
            </ScreenFillScope>
          ),
        },
      ] as never,
      route: `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
    })
    await expect.element(page.getByTestId('fill-claimed')).toHaveAttribute('data-claimed', 'true')
  })

  it('claims the mobile foot before the review response can paint', async () => {
    await page.viewport(390, 844)
    let answer!: (value: { review: typeof review }) => void
    const pending = new Promise<{ review: typeof review }>((resolve) => {
      answer = resolve
    })
    function Claimed() {
      return <span data-testid="foot-claimed" data-claimed={String(useScreenFootClaimed())} />
    }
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
          listReviewInbox: () =>
            Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
          getReviewInstance: () => Effect.promise(() => pending),
          getEntryHistory: () => Effect.succeed({ revisions: [], events: [], rounds: [] }),
        },
      }),
      routes: [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: (
            <ScreenFootScope>
              <Claimed />
              <div style={{ display: 'flex', height: '100dvh', flexDirection: 'column' }}>
                <ReviewInstancePage />
              </div>
            </ScreenFootScope>
          ),
        },
      ] as never,
      route: `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
    })
    await expect.element(page.getByTestId('foot-claimed')).toHaveAttribute('data-claimed', 'true')
    answer({ review })
    await expect.element(page.getByTestId('decision-bar')).toBeVisible()
    await expect.element(page.getByTestId('foot-claimed')).toHaveAttribute('data-claimed', 'true')
  })

  // The run is said once, on the run's own terms. A strip above used to
  // count the sitting and the bar below it what was left, and "4/12" over
  // "1/9" on one screen read as two runs.
  it('says the run’s place once, counting what the sitting already dealt with', async () => {
    await page.viewport(1440, 900)
    await open()
    await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()
    const place = page.getByTestId('run-position')
    expect(place.elements()).toHaveLength(1)
    await expect.element(place).toHaveAttribute('data-at', '1')
    await expect.element(place).toHaveAttribute('data-total', '2')
    // one way out of the run, not three
    expect(document.querySelectorAll('[data-testid="queue-back"]')).toHaveLength(1)

    await page.getByRole('button', { name: /^通过/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^通过/ }).click()
    // the next one is the second of the same two, with the first behind it
    await expect.element(place).toHaveAttribute('data-at', '2')
    await expect.element(place).toHaveAttribute('data-done', '1')
    await expect.element(place).toHaveAttribute('data-total', '2')
    expect(page.getByTestId('run-position').elements()).toHaveLength(1)
    // the place is the queue key's own figure, not a second count beside it
    expect(place.element().closest('[data-testid="queue-key"]')).not.toBeNull()
  })

  // The narrow key retains its accessible name and the current position.
  for (const width of [390, 834]) {
    it(`keeps one place and a named key at ${String(width)}`, async () => {
      await page.viewport(width, 844)
      await open()
      await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()
      const key = page.getByTestId('queue-key')
      await expect.element(key).toBeVisible()
      // the place in figures on the key, and in words in its name
      const place = key.getByTestId('run-position')
      await expect.element(place).toBeVisible()
      expect(place.element().textContent).toContain('1')
      expect(key.element().getAttribute('aria-label')).toContain('1')
      await key.click()
      await expect.element(page.getByTestId('queue-sheet')).toBeVisible()
    })
  }

  // One list, one name for it in each language: the key to it, the sheet
  // it opens and the way back to it all say the same word, and the key's
  // word is whole on a phone and a tablet.
  for (const locale of ['zh-CN', 'en-US'] as const) {
    for (const width of [390, 834]) {
      it(`names the queue one way throughout at ${String(width)} in ${locale}`, async () => {
        await page.viewport(width, 844)
        await open({}, locale)
        const key = page.getByTestId('queue-key')
        await expect.element(key).toBeVisible()
        const seat = key.element() as HTMLElement
        // the key's own word is its name, ahead of the place it adds
        const word = (seat.getAttribute('aria-label') ?? '').split(' ')[0]!.trim().toLowerCase()
        expect(word).not.toBe('')
        expect(seat.scrollWidth).toBeLessThanOrEqual(seat.clientWidth + 1)
        const back = page.getByTestId('queue-back').element().getAttribute('aria-label') ?? ''
        expect(back.toLowerCase()).toContain(word)
        await key.click()
        const sheet = page.getByTestId('queue-sheet')
        await expect.element(sheet).toBeVisible()
        const title = sheet.getByRole('heading').first().element().textContent ?? ''
        expect(title.toLowerCase()).toContain(word)
      })
    }
  }

  it('keeps the queue inside the width it is given', async () => {
    await page.viewport(390, 844)
    // a phone opens on the list of questions; the filings are a step in
    await queue(undefined, `?item=${ITEM_ID}`)
    await expect.element(page.getByText('周予安').first()).toBeVisible()
    // A table of fixed tracks is 11rem of name before anything else on a
    // 390px screen, and the rest of the row runs off the end of it. The
    // card around the list clips rather than scrolls, so the page looks
    // whole while the time and the standing have left it - the row itself
    // is the only thing that can say so.
    const row = page
      .getByRole('button', { name: /周予安/ })
      .first()
      .element()
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1)
  })
})

/** the same round standing on the ladder, contested and carrying opinions */
const onLadder = () => ({
  ...review,
  chain: {
    route: 'escalation' as const,
    stageId: 'd2',
    normal: review.chain.normal,
    escalation: [
      {
        id: 'g1',
        index: 0,
        label: '年级合议',
        nodeName: '软件2023级2班',
        roleNames: ['年级负责人'],
        reviewers: ['王老师', '李老师'],
        skipped: null,
        opinions: [
          {
            who: '王老师',
            decision: 'approve' as const,
            reason: null,
            comment: '材料充分，可以认定',
            at: '2026-03-04T00:00:00.000Z',
          },
          {
            who: '李老师',
            decision: 'reject' as const,
            reason: null,
            comment: '日期超出认定范围',
            at: '2026-03-04T01:00:00.000Z',
          },
        ],
      },
      {
        id: 'd2',
        index: 1,
        label: '辅导员终审',
        nodeName: '软件2023级2班',
        roleNames: ['辅导员'],
        reviewers: ['陈老师'],
        skipped: null,
        opinions: null,
      },
    ],
  },
  events: [
    ...review.events,
    {
      kind: 'appealed',
      actorId: PARTICIPANT_ID,
      actorName: '周予安',
      reason: null,
      comment: '原审核认定证书超期，但赛事实际举办日期在范围内',
      suggestedPayload: null,
      at: '2026-03-03T10:00:00.000Z',
    },
  ],
  actions: {
    approve: { state: 'available' as const, reason: null },
    reject: { state: 'available' as const, reason: null },
    escalate: { state: 'blocked' as const, reason: 'route-end' },
    supplement: { state: 'available' as const, reason: null },
    // a normal-route round: a rejection here goes back to whoever filed
    rejectionReturns: true,
    approvalConcludes: true,
  },
})

/** the same round returning with history behind it: a prior verdict and older rounds */
const withHistory = () => ({
  ...review,
  context: {
    ...review.context,
    previous: {
      roundNo: 4,
      kind: 'rerouted',
      reason: null,
      comment: null,
      actorName: null,
      at: '2026-08-20T15:49:37.000Z',
    },
    earlier: [
      {
        roundNo: 3,
        kind: 'cancelled-by-submitter',
        reason: null,
        actorName: null,
        at: '2026-08-20T12:47:52.000Z',
      },
      {
        roundNo: 1,
        kind: 'rejected',
        reason: '相关时间不在有效范围内',
        actorName: '示例辅导员',
        at: '2026-08-20T10:13:27.000Z',
      },
    ],
  },
})

// The outline the bench stands in before its round arrives has the round's
// columns: in their order, at their proportions, and at the widths the
// reviewer dragged them to. At proportions of its own every rule moved
// across the screen the moment the round replaced it.
describe('the outline before the round', () => {
  for (const dragged of [false, true]) {
    it(`draws each column where the round’s will stand${dragged ? ', dragged widths included' : ''}`, async () => {
      await page.viewport(1440, 900)
      const storage: Record<string, string> = dragged
        ? { 'qualy:review-bench-columns': JSON.stringify({ flow: 420, about: 300 }) }
        : {}
      let arrive!: () => void
      const arrived = new Promise<void>((resolve) => {
        arrive = resolve
      })
      const boxes = (cells: readonly Element[]) =>
        cells.map((cell) => {
          const box = cell.getBoundingClientRect()
          return [Math.round(box.left), Math.round(box.width)]
        })
      try {
        await open(
          { getReviewInstance: () => Effect.promise(() => arrived).pipe(Effect.as({ review })) },
          'zh-CN',
          storage,
        )
        const outline = page.getByTestId('bench-skeleton-columns')
        await expect.element(outline).toBeVisible()
        // the queue beside it has arrived and the outline has settled
        await new Promise((resolve) => setTimeout(resolve, 400))
        const drawn = boxes([...outline.element().children])
        arrive()
        await expect.element(page.getByTestId('bench-skeleton')).not.toBeInTheDocument()
        await new Promise((resolve) => setTimeout(resolve, 400))
        const parts = ['flow', 'filing', 'about'].map((part) =>
          document.querySelector(`[data-workbench-part="${part}"]`)!,
        )
        const landed = boxes(parts)
        expect(drawn.length).toBe(3)
        drawn.forEach(([left, width], index) => {
          expect(Math.abs(left! - landed[index]![0]!)).toBeLessThanOrEqual(1)
          expect(Math.abs(width! - landed[index]![1]!)).toBeLessThanOrEqual(1)
        })
        // and the widths really were the dragged ones, not the bench's own
        if (dragged) expect(Math.abs(landed[0]![1]! - 420)).toBeLessThanOrEqual(1)
      } finally {
        arrive()
      }
    })
  }
})

describe('the history under the flow pane', () => {
  it('keeps the grounds readable and the clock inside the card, however narrow the column', async () => {
    // three columns at exactly the beside breakpoint: the flow column at
    // its narrowest real width, where the second-bearing clock used to run
    // out of the card and squeeze the grounds to nothing
    await page.viewport(1024, 900)
    await open({ getReviewInstance: () => Effect.succeed({ review: withHistory() }) })
    await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()

    const rows = page.getByTestId('earlier-row').elements()
    expect(rows.length).toBe(2)
    for (const row of rows) {
      // nothing leaves the row's own box
      expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1)
    }
    // the grounds keep readable width rather than being truncated away
    const grounds = page.getByText('相关时间不在有效范围内').first().element() as HTMLElement
    expect(grounds.getBoundingClientRect().width).toBeGreaterThan(60)
    // and the card itself holds everything, clock included
    const part = grounds.closest('[data-testid="section-earlier"]') as HTMLElement
    expect(part.scrollWidth).toBeLessThanOrEqual(part.clientWidth + 1)
  })

  // A part's name and what it holds start where the column's own name does:
  // the folding chevron stands at the far end of the heading row, not in a
  // gutter in front of the name that set every part in by its width.
  it('starts every part at the column’s own edge, its chevron at the far end', async () => {
    await page.viewport(1440, 900)
    await open({ getReviewInstance: () => Effect.succeed({ review: withHistory() }) })
    await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()
    const flow = document.querySelector('[data-workbench-part="flow"]')!
    const edge = flow.querySelector('[data-testid="column-head"] h2')!.getBoundingClientRect().left
    const parts = [...flow.querySelectorAll('section')]
    expect(parts.length).toBeGreaterThan(1)
    for (const part of parts) {
      const heading = part.querySelector('h3')!
      const name = heading.querySelector('span')!.getBoundingClientRect()
      expect(Math.abs(name.left - edge)).toBeLessThanOrEqual(1)
      const chevron = heading.querySelector('svg')!.getBoundingClientRect()
      expect(chevron.left).toBeGreaterThan(name.right)
      const key = heading.querySelector('button')!
      expect(
        key.getBoundingClientRect().right - parseFloat(getComputedStyle(key).paddingRight),
      ).toBeCloseTo(chevron.right, 0)
      const body = heading.parentElement!.nextElementSibling?.firstElementChild
      if (body instanceof HTMLElement) {
        const start =
          body.getBoundingClientRect().left + parseFloat(getComputedStyle(body).paddingLeft)
        expect(Math.abs(start - edge)).toBeLessThanOrEqual(1)
      }
    }
  })

  // The last part's hairline closes a column with room under it. A column
  // that runs past its height ends flush with the decision bar, where that
  // hairline only doubled the bar's own line and floated loose over it
  // whenever the scroll bounced at the end.
  it('draws the last part’s hairline only while the column has room under it', async () => {
    await page.viewport(1440, 400)
    await open({ getReviewInstance: () => Effect.succeed({ review: withHistory() }) })
    await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()
    const flow = document.querySelector('[data-workbench-part="flow"]')!
    const last = () => [...flow.querySelectorAll('section')].at(-1)!
    const ruled = () => getComputedStyle(last()).borderBottomColor !== 'rgba(0, 0, 0, 0)'
    await expect.poll(() => flow.querySelector('[data-overflows]') !== null).toBe(true)
    expect(ruled()).toBe(false)
    // every part but the last keeps its line
    for (const part of [...flow.querySelectorAll('section')].slice(0, -1)) {
      expect(getComputedStyle(part).borderBottomColor).not.toBe('rgba(0, 0, 0, 0)')
    }
    // folded down to their headings, the parts leave room, and the line returns
    for (const key of [...flow.querySelectorAll<HTMLButtonElement>('section h3 button')]) {
      if (key.getAttribute('aria-expanded') === 'true') key.click()
    }
    await expect.poll(() => flow.querySelector('[data-overflows]') === null).toBe(true)
    expect(ruled()).toBe(true)
  })

  // A round a route change opened carries no event of its own: nobody
  // submitted anything into it. Its record used to be a lone dash, which
  // read as nothing having happened to a claim on its fifth round.
  it('opens a re-routed round with the change that began it', async () => {
    await page.viewport(1440, 900)
    await open({
      getReviewInstance: () => Effect.succeed({ review: { ...withHistory(), events: [] } }),
    })
    await expect.element(page.getByTestId('round-timeline')).toBeVisible()
    const lines = page.getByTestId('round-timeline').getByRole('listitem').elements()
    expect(lines).toHaveLength(1)
    expect(lines[0]!.getAttribute('data-kind')).toBe('transition')
    expect(page.getByTestId('round-empty').elements()).toHaveLength(0)
  })

  it('says in words that a round has no record yet', async () => {
    await page.viewport(1440, 900)
    await open({ getReviewInstance: () => Effect.succeed({ review: { ...review, events: [] } }) })
    await expect.element(page.getByTestId('round-empty')).toBeVisible()
    // a sentence, not a mark standing in for one
    expect(page.getByTestId('round-empty').element().textContent?.trim().length).toBeGreaterThan(1)
    expect(page.getByTestId('round-timeline').elements()).toHaveLength(0)
  })
})

// The claim above, read by the shell the product actually draws around the
// workbench: with the rail open at a desk width, the page scroller keeps no
// strip for a scrollbar the workbench never needs.
describe('the workbench inside the workspace shell', () => {
  it('stands inside the shell\u2019s main and gives up the scrollbar strip beside it', async () => {
    await page.viewport(1440, 900)
    await renderScreen({
      client: reviewClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: PAGES,
              collections: {
                'app-shell/navigation-groups': [],
                'app-shell/navigation-primary': [],
                'workspace-shell/navigation': [
                  {
                    id: 'assessment/batch-reviews/rail',
                    label: '审核工作',
                    target: {
                      kind: 'page',
                      pageId: 'assessment/batch-reviews',
                      path: '/assessment/batches/:batchId/reviews',
                    },
                    order: 10,
                  },
                ],
              },
            }),
        },
        assessment: {
          getBatch: () => Effect.succeed({ batch: batch() }),
          listReviewInbox: () =>
            Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
          getReviewInstance: () => Effect.succeed({ review }),
          getEntryHistory: () => Effect.succeed({ revisions: [], events: [], rounds: [] }),
        },
      }),
      route: `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      children: (
        <Routes>
          <Route element={<WorkspaceShell />}>
            <Route
              path="/assessment/batches/:batchId/reviews/:instanceId"
              element={<ReviewInstancePage />}
            />
          </Route>
        </Routes>
      ),
    })
    await expect.element(page.getByTestId('workspace-rail')).toBeVisible()
    await expect.element(page.getByTestId('queue-key')).toBeVisible()
    // one place called the page's content: the shell's, with the filing a
    // named part of it rather than a second main inside the first
    expect(page.getByRole('main').elements()).toHaveLength(1)
    await expect.element(page.getByRole('region', { name: '申报内容' })).toBeInTheDocument()
    const main = page.getByRole('main').element()
    await expect.poll(() => getComputedStyle(main).scrollbarGutter).toBe('auto')
    await page.viewport(1024, 900)
    await expect.element(page.getByTestId('workspace-rail')).toBeVisible()
    const frame = page.getByTestId('person-frame').element()
    expect(frame.getBoundingClientRect().width).toBeLessThan(1024)
    const named = page.getByRole('heading', { level: 2, name: review.participantName }).element()
    expect(named.scrollWidth).toBeLessThanOrEqual(named.clientWidth)
    await expect.element(page.getByTestId('queue-key')).toBeVisible()
    await expect.element(page.getByTestId('keys-open')).toHaveAccessibleName('键盘快捷键')
    await page.viewport(390, 844)
    await expect.poll(() => window.innerHeight).toBe(844)
    await expect.poll(() => getComputedStyle(main).overflowY).toBe('hidden')
    const shell = page.getByTestId('shell-context').element().parentElement!
    expect(Math.abs(shell.getBoundingClientRect().bottom - window.innerHeight)).toBeLessThan(2)
    await expect
      .poll(() =>
        Math.abs(
          page.getByTestId('decision-bar').element().getBoundingClientRect().bottom -
            window.innerHeight,
        ),
      )
      .toBeLessThan(10)
    const filingViewport = document.querySelector<HTMLElement>(
      '[data-workbench-part="filing"] [data-slot="scroll-area-viewport"]',
    )!
    expect(['auto', 'scroll']).toContain(getComputedStyle(filingViewport).overflowY)
  })

  // Beside the rail a laptop's bench is narrower than the window says; the
  // three columns give way together rather than the terms being pushed off
  // its right edge - whether they share the room by their own measure or
  // were dragged wide on a bigger screen.
  for (const [width, height, dragged] of [
    [1024, 768, false],
    [1024, 768, true],
    [1280, 800, true],
  ] as const) {
    it(`keeps the three columns inside the bench at ${String(width)}, rail open${dragged ? ', dragged wide' : ''}`, async () => {
      await page.viewport(width, height)
      await renderScreen({
        storage: dragged
          ? { 'qualy:review-bench-columns': JSON.stringify({ flow: 640, about: 480 }) }
          : {},
        client: reviewClient({
          app: {
            getManifest: () =>
              Effect.succeed({
                ...emptyManifest(),
                pages: PAGES,
                collections: {
                  'app-shell/navigation-groups': [],
                  'app-shell/navigation-primary': [],
                  'workspace-shell/navigation': [
                    {
                      id: 'assessment/batch-reviews/rail',
                      label: '审核工作',
                      target: {
                        kind: 'page',
                        pageId: 'assessment/batch-reviews',
                        path: '/assessment/batches/:batchId/reviews',
                      },
                      order: 10,
                    },
                  ],
                },
              }),
          },
          assessment: {
            getBatch: () => Effect.succeed({ batch: batch() }),
            listReviewInbox: () =>
              Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
            getReviewInstance: () => Effect.succeed({ review }),
            getEntryHistory: () => Effect.succeed({ revisions: [], events: [], rounds: [] }),
          },
        }),
        route: `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
        children: (
          <Routes>
            <Route element={<WorkspaceShell />}>
              <Route
                path="/assessment/batches/:batchId/reviews/:instanceId"
                element={<ReviewInstancePage />}
              />
            </Route>
          </Routes>
        ),
      })
      await expect.element(page.getByTestId('workspace-rail')).toBeVisible()
      await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()
      expect(parts()).toEqual(['flow', 'filing', 'about'])
      const edge = page.getByRole('main').element().getBoundingClientRect().right
      await expect
        .poll(() =>
          Math.max(
            ...[...document.querySelectorAll<HTMLElement>('[data-workbench-part]')].map(
              (part) => part.getBoundingClientRect().right,
            ),
          ),
        )
        .toBeLessThanOrEqual(edge + 1)
      // and each column keeps a readable width while it gives way
      for (const part of document.querySelectorAll<HTMLElement>('[data-workbench-part]')) {
        expect(part.getBoundingClientRect().width).toBeGreaterThanOrEqual(200)
      }
    })
  }
})

// Opened cold from an address - a bookmark, a link in a message, a round
// somebody else settled since - the round may not be there at all. Said in
// the room the workbench would have taken, with the way back to the queue,
// and never with a retry that cannot bring a different answer.
describe('a round the address names that is not there', () => {
  it('says so where the workbench would stand, and leads back to the queue', async () => {
    await page.viewport(1440, 900)
    await open({
      getReviewInstance: () => Effect.fail(apiError('ASSESSMENT_REVIEW_NOT_FOUND')),
    })
    const failure = page.getByTestId('review-failure')
    await expect.element(failure).toHaveAttribute('data-state', 'missing')
    // a pane's state inside the page, not the page's own heading
    await expect.element(failure.getByRole('heading', { level: 2 })).toBeVisible()
    expect(failure.getByRole('heading', { level: 1 }).elements()).toHaveLength(0)
    // nothing another try could change
    expect(failure.getByRole('button', { name: /重试/ }).elements()).toHaveLength(0)
    expect(page.getByTestId('queue-key').elements()).toHaveLength(0)
    const back = failure.getByRole('link', { name: '返回待审核列表' })
    await expect.element(back).toBeVisible()
    await back.click()
    // to the queue as this tab last left it
    await expect.poll(() => addressNow()).not.toContain(INSTANCE_ID)
    expect(addressNow()).toMatch(new RegExp(`^/assessment/batches/${BATCH_ID}/reviews(\\?|$)`))
  })

  it('does not ask about an address that cannot name a round', async () => {
    await page.viewport(1440, 900)
    const asked = vi.fn(() => Effect.succeed({ review }))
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
          listReviewInbox: () =>
            Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
          getReviewInstance: asked,
        },
      }),
      routes: [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ] as never,
      route: `/assessment/batches/${BATCH_ID}/reviews/not-a-round`,
    })
    await expect
      .element(page.getByTestId('review-failure'))
      .toHaveAttribute('data-state', 'missing')
    expect(asked).not.toHaveBeenCalled()
  })

  it('offers another try where the connection failed', async () => {
    await page.viewport(1440, 900)
    let reachable = false
    await open({
      getReviewInstance: () =>
        reachable
          ? Effect.succeed({ review })
          : Effect.fail({ _tag: 'HttpClientError', reason: { _tag: 'TransportError' } }),
    })
    await expect
      .element(page.getByTestId('review-failure'))
      .toHaveAttribute('data-state', 'offline')
    reachable = true
    await page.getByTestId('review-failure').getByRole('button', { name: /重试/ }).click()
    await expect.element(page.getByTestId('queue-key')).toBeVisible()
    expect(page.getByTestId('review-failure').elements()).toHaveLength(0)
  })
})

describe('the round moving on mid-thought', () => {
  it('keeps the workbench up, says what happened, and offers the way on', async () => {
    await page.viewport(1440, 900)
    // reads succeed until the round is settled elsewhere; from then on the
    // server refuses them the way it refuses a round that stopped being
    // this reviewer's. Flag-driven, not call-counted: StrictMode makes the
    // number of initial fetches nobody's business.
    let settledElsewhere = false
    const detail = vi.fn(() =>
      settledElsewhere
        ? Effect.fail(apiError('ASSESSMENT_REVIEW_NOT_FOUND'))
        : Effect.succeed({ review }),
    )
    // one wake-up naming this round - held until the workbench has drawn,
    // the way a real decision elsewhere lands mid-read, not mid-load
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const wake = () =>
      Effect.succeed(
        Stream.concat(
          Stream.fromEffect(
            Effect.promise(() => gate).pipe(
              Effect.as({ kind: 'review-instance-changed' as const }),
            ),
          ),
          Stream.never,
        ),
      )
    await open({ getReviewInstance: detail, watchBatch: wake })

    await expect.element(page.getByText('周予安').first()).toBeVisible()
    settledElsewhere = true
    release()

    // the wake-up arrives, the refetch is refused, and the screen says so
    // where the reader stands - the workbench is not replaced by an error
    await expect.element(page.getByTestId('review-gone')).toBeVisible()
    await expect.element(page.getByText('周予安').first()).toBeVisible()

    // acting on a round that no longer exists is shut; leaving is offered
    expect(page.getByRole('button', { name: '通过', exact: true }).elements()).toHaveLength(0)
    const banner = page.getByTestId('review-gone')
    await expect.element(banner.getByRole('button', { name: '继续审核下一条' })).toBeVisible()
  })
})

// The rail's badge reads the desk's own count, not the queue, so every
// wake-up the workbench hears about the queue has to reach that count too;
// otherwise the badge sits on a stale number until its own half-minute poll.
describe('the rail badge beside the workbench', () => {
  it.each(['sync', 'phase-changed', 'review-instance-changed', 'review-inbox-changed'] as const)(
    'counts again when the queue is woken by %s',
    async (kind) => {
      await page.viewport(1440, 900)
      let waiting = 3
      const desk = () =>
        Effect.succeed({
          participant: null,
          reviewer: {
            pendingCount: waiting,
            answeredAskCount: 0,
            queueGroups: [{ name: '学业', count: waiting }],
            answeredAsks: [],
          },
        })
      let release = () => {}
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      const wake = () =>
        Effect.succeed(
          Stream.concat(
            Stream.fromEffect(Effect.promise(() => gate).pipe(Effect.as({ kind }))),
            Stream.never,
          ),
        )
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
            listReviewInbox: () =>
              Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
            getReviewInstance: () => Effect.succeed({ review }),
            getEntryHistory: () => Effect.succeed({ revisions: [], events: [], rounds: [] }),
            getMyOverview: desk,
            watchBatch: wake,
          },
        }),
        routes: [
          {
            path: '/assessment/batches/:batchId/reviews/:instanceId',
            // the rail the shell draws beside the page, holding the badge
            element: (
              <>
                <QueueBadge context={{ navigationId: 'assessment/batch-reviews/rail' }} />
                <div style={{ display: 'flex', height: '90dvh', flexDirection: 'column' }}>
                  <ReviewInstancePage />
                </div>
              </>
            ),
          },
        ] as never,
        route: `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      })
      await expect.element(page.getByTestId('queue-badge')).toHaveAttribute('data-count', '3')

      // somebody else takes one off the queue, and the wake-up says so
      waiting = 2
      release()
      await expect.element(page.getByTestId('queue-badge')).toHaveAttribute('data-count', '2')
    },
  )
})

describe('the escalation environment', () => {
  it('wears the caution band, names the steps, and hands the judge every earlier opinion', async () => {
    await page.viewport(1440, 900)
    await open({ getReviewInstance: () => Effect.succeed({ review: onLadder() }) })
    await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()

    // the mode is worn, not explained: a band over the workbench, and the
    // route attribute the shell styles by
    await expect.element(page.getByTestId('escalation-light')).toBeVisible()
    await expect.element(page.getByTestId('escalation-card')).toBeVisible()
    expect(document.querySelector('[data-review-route="escalation"]')).not.toBeNull()

    // the appellant's grounds are business evidence, and they are on screen
    // (twice, in fact: the banner leads with them and the trail records them)
    await expect
      .element(page.getByText('原审核认定证书超期，但赛事实际举办日期在范围内').first())
      .toBeVisible()

    // the administrator's names for the steps carry the route
    await expect.element(page.getByText('年级合议')).toBeVisible()
    await expect.element(page.getByText('辅导员终审')).toBeVisible()

    // the concluded sitting's opinions, each with its direction on record
    const opinions = page.getByTestId('stage-opinions')
    await expect.element(opinions).toBeVisible()
    const directions = [...opinions.element().querySelectorAll('[data-opinion]')].map((node) =>
      node.getAttribute('data-opinion'),
    )
    expect(directions).toEqual(['approve', 'reject'])
    await expect.element(page.getByText('日期超出认定范围')).toBeVisible()

    // on the ladder's last rung the four acts stand, escalating explained away
    await expect.element(page.getByTestId('act-escalate')).toHaveAttribute('data-offer', 'blocked')
    await expect.element(page.getByTestId('act-reject')).toHaveAttribute('data-offer', 'available')
  })
})

describe('the four acts, always on the bar', () => {
  it('shows a blocked act standing, and a press answers with the reason', async () => {
    const restore = asThumb()
    try {
      await page.viewport(390, 844)
      await open()
      await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()

      // all four acts stand whatever this round offers; the blocked one is
      // dimmed, not gone
      for (const act of ['escalate', 'supplement', 'reject', 'approve']) {
        await expect.element(page.getByTestId(`act-${act}`)).toBeVisible()
      }
      await expect
        .element(page.getByTestId('act-escalate'))
        .toHaveAttribute('data-offer', 'blocked')

      // Under a thumb there is no hover, so the press itself asks why -
      // and the act must not open anything. A DOM click, because the
      // runner's actionability check refuses aria-disabled targets; a real
      // thumb is under no such rule, which is exactly why the key answers.
      ;(page.getByTestId('act-escalate').element() as HTMLElement).click()
      expect(document.querySelector('[data-slot="sheet-content"]')).toBeNull()
      // the press answered: something was said, and the key names the fact
      // it was said about. The sentence itself is the localization suite's.
      await expect
        .element(page.getByTestId('act-escalate'))
        .toHaveAttribute('data-blocked-reason', 'no-route')
      await expect.poll(() => document.querySelectorAll('[data-sonner-toast]').length).toBe(1)
    } finally {
      restore()
    }
  })

  it('keeps the routing pair compact and the verdict pair full-width on a phone', async () => {
    await page.viewport(390, 844)
    await open()
    await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()
    const of = (id: string) => page.getByTestId(id).element().getBoundingClientRect()
    const escalate = of('act-escalate')
    const supplement = of('act-supplement')
    const reject = of('act-reject')
    const approve = of('act-approve')
    // a 2x2 matrix: both rows edge to edge, no stray blank beside anybody
    expect(escalate.top).toBe(supplement.top)
    expect(reject.top).toBe(approve.top)
    expect(reject.top).toBeGreaterThan(escalate.bottom - 1)
    expect(Math.abs(reject.width - approve.width)).toBeLessThan(2)
    expect(Math.abs(escalate.width - reject.width)).toBeLessThan(2)
    // and a register between the rows: the verdicts stand taller
    expect(reject.height).toBeGreaterThan(escalate.height)
  })

  // Half a phone's width is what each routing key has, in either language:
  // a name that runs past it is a key whose act nobody can read.
  for (const locale of ['zh-CN', 'en-US'] as const) {
    it(`says each act whole on a phone (${locale})`, async () => {
      await page.viewport(390, 844)
      await open({}, locale)
      await expect.element(page.getByTestId('act-supplement')).toBeVisible()
      for (const act of ['act-escalate', 'act-supplement', 'act-reject', 'act-approve']) {
        const key = page.getByTestId(act).element() as HTMLElement
        // the key and whatever inside it holds the words
        for (const part of [key, ...key.querySelectorAll<HTMLElement>('*')]) {
          expect(part.scrollWidth, act).toBeLessThanOrEqual(part.clientWidth + 1)
        }
      }
    })
  }
})

describe('the pager knows what must not be missed', () => {
  it('keeps the escalation with the filing, dots the flow face, and guards the verdict', async () => {
    await page.viewport(390, 844)
    await open({ getReviewInstance: () => Effect.succeed({ review: onLadder() }) })
    await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()

    // The notice belongs to the filing face on a phone: it scrolls with the
    // submitted material instead of taking fixed height above every face.
    const notice = page.getByTestId('escalation-card')
    await expect.element(notice).toBeVisible()
    expect(
      notice.element().closest('[data-workbench-part]')?.getAttribute('data-workbench-part'),
    ).toBe('filing')
    // the filing face opens with its two-line situation strip
    await expect.element(page.getByTestId('filing-summary')).toBeVisible()
    // and the flow face wears a fact dot: something there shaped this round
    await expect
      .element(page.getByTestId('workbench-anchor').nth(0))
      .toHaveAttribute('data-attention', 'yes')

    // the verdict asks its one quiet question when the face is still unread
    await page.getByTestId('act-approve').click()
    await expect.element(page.getByTestId('decision-caution')).toBeVisible()

    // its first link walks to the flow face; the dot has done its work
    const caution = () => page.getByTestId('decision-caution')
    await caution().getByRole('button', { name: '查看' }).first().click()
    await vi.waitFor(async () => {
      await expect
        .element(page.getByTestId('workbench-anchor').nth(0))
        .toHaveAttribute('data-reading', 'yes')
    })
    await expect
      .element(page.getByTestId('workbench-anchor').nth(0))
      .toHaveAttribute('data-attention', 'no')

    // the terms face still owes a look: the question comes back one line
    // shorter, and its link settles the last of it
    await page.getByTestId('act-approve').click()
    await expect.element(caution()).toBeVisible()
    await caution().getByRole('button', { name: '查看' }).first().click()
    await vi.waitFor(async () => {
      await expect
        .element(page.getByTestId('workbench-anchor').nth(2))
        .toHaveAttribute('data-reading', 'yes')
    })

    // asked and answered everywhere: the next verdict opens clean
    await page.getByTestId('act-approve').click()
    await expect.element(page.getByTestId('act-approve')).toBeVisible()
    expect(page.getByTestId('decision-caution').elements()).toHaveLength(0)
  })
})

describe('sending, under a thumb', () => {
  it('opens the act as a sheet, and sends only on a full slide', async () => {
    const restore = asThumb()
    try {
      await page.viewport(390, 844)
      const decided = vi.fn(() =>
        Effect.succeed({ review: { ...review, state: 'completed', outcome: 'approved' } }),
      )
      await open({ decideReview: decided })
      await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()

      // a decision is an act with its own panel: the tap opens it and sends
      // nothing
      await page.getByRole('button', { name: /^通过/ }).click()
      await expect.element(page.getByRole('dialog')).toBeVisible()
      expect(page.getByTestId('decision-staged').elements()).toHaveLength(0)

      // a tap on the slider is not a send, and neither is half a carry
      const slider = page.getByTestId('slide-confirm')
      await expect.element(slider).toBeVisible()
      const handle = document.querySelector('[data-slide-handle]')!
      const track = slider.element().getBoundingClientRect()
      handle.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, clientX: track.left + 20 }),
      )
      handle.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId: 1,
          clientX: track.left + track.width * 0.4,
        }),
      )
      handle.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          pointerId: 1,
          clientX: track.left + track.width * 0.4,
        }),
      )
      await new Promise((done) => setTimeout(done, 250))
      expect(page.getByTestId('decision-staged').elements()).toHaveLength(0)

      // carried all the way across, the act goes out
      handle.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerId: 2, clientX: track.left + 20 }),
      )
      handle.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId: 2,
          clientX: track.right + 40,
        }),
      )
      handle.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, pointerId: 2, clientX: track.right + 40 }),
      )
      await vi.waitFor(() => expect(page.getByTestId('decision-staged').elements()).toHaveLength(1))
      await expect
        .element(page.getByTestId('decision-staged'))
        .toHaveAttribute('data-decision', 'approve')
    } finally {
      restore()
    }
  })
})

describe('the version picker', () => {
  const revision = (no: number, id: string) => ({
    id,
    revisionNo: no,
    payload: {},
    formConfig: {},
    note: null,
    createdAt: `2026-08-21T0${no}:00:00.000Z`,
  })

  // The picker is a list somebody chooses from with the keyboard beside the
  // rest of the workbench: the digits pick and the same chord that confirms a
  // decision confirms this. The judged version is not one of them, so the
  // digits count what can be chosen rather than what is drawn.
  it('picks a version by digit and confirms with the decision chord', async () => {
    const history = {
      revisions: [revision(1, 'rev-1'), revision(2, 'rev-2'), revision(3, 'rev-3')],
      events: [],
      rounds: [],
    }
    // the round judges the newest version, which is the shape the picker is
    // drawn for: everything under it is something to read against
    await open({
      getEntryHistory: () => Effect.succeed(history),
      getReviewInstance: () =>
        Effect.succeed({ review: { ...review, revision: { ...review.revision, revisionNo: 3 } } }),
    })
    await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()

    await userEvent.keyboard('{Shift>}D{/Shift}')
    const rows = () => [...document.querySelectorAll('[data-testid="version-row"]')]
    await expect.poll(() => rows().length).toBe(3)
    // newest first, and the one under judgement stands out of the running
    expect(rows().map((row) => row.getAttribute('data-version'))).toEqual(['3', '2', '1'])
    expect(rows()[0]?.getAttribute('data-standing')).toBe('judged')

    const comparing = () =>
      rows()
        .find((row) => row.getAttribute('data-standing') === 'comparing')
        ?.getAttribute('data-version')
    // the sheet opens on whatever the screen behind it was already reading,
    // which is the version below the judged one - so the first press has to
    // move it somewhere else, or a dead shortcut would pass this
    expect(comparing()).toBe('2')
    // 2 is the second version that can be chosen, not the second drawn
    await userEvent.keyboard('2')
    await expect.poll(comparing).toBe('1')
    await userEvent.keyboard('1')
    await expect.poll(comparing).toBe('2')

    // and the chord that confirms a decision confirms this one
    await userEvent.keyboard('{Meta>}{Enter}{/Meta}')
    await expect.poll(() => rows().length).toBe(0)
  })

  // The versions could not be read: said inside the sheet, under its own
  // title, with another try only where one could bring them.
  it.each([
    ['ASSESSMENT_ENTRY_NOT_FOUND', 'missing', false],
    ['SERVICE_UNAVAILABLE', 'unavailable', true],
  ] as const)('says a %s reading of the versions inside the sheet', async (code, state, retry) => {
    await open({
      getEntryHistory: () => Effect.fail(apiError(code)),
      getReviewInstance: () =>
        Effect.succeed({ review: { ...review, revision: { ...review.revision, revisionNo: 3 } } }),
    })
    await expect.element(page.getByText('中国机器人大赛').first()).toBeVisible()
    await userEvent.keyboard('{Shift>}D{/Shift}')
    const sheet = page.getByRole('dialog')
    const failure = sheet.element().querySelector('[data-slot="resource-state"]')
    await expect.poll(() => failure?.getAttribute('data-state') ?? null).toBe(state)
    // under the sheet's own title
    expect(failure?.querySelector('h3')).not.toBeNull()
    expect(failure?.querySelector('h2')).toBeNull()
    expect(failure?.querySelectorAll('button')).toHaveLength(retry ? 1 : 0)
  })
})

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

// The reviewer judges somebody placed somewhere, and the header says where
// from the unit's own end; the whole chain, from the school down, is a press
// away - beside the pointer on a desk, from the foot on a phone.
describe('where the person being judged stands', () => {
  const chain = () => [...document.querySelectorAll('[data-testid="unit-chain"] li')]

  it('names the unit in the header and opens the whole chain on a press', async () => {
    await page.viewport(1440, 900)
    await open()
    const unit = page.getByTestId('review-unit')
    await expect.element(unit).toBeVisible()
    // the line leaves off the root the whole round shares
    await expect
      .element(unit.getByTestId('unit-path'))
      .toHaveAttribute('data-steps', String(review.unitPath.length - 1))
    await unit.getByTestId('unit-chain-open').click()
    await expect.element(page.getByTestId('unit-chain')).toBeVisible()
    expect(chain().map((level) => level.textContent)).toEqual(review.unitPath)
    expect(chain().at(-1)!.getAttribute('aria-current')).toBe('true')
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByTestId('unit-chain')).not.toBeInTheDocument()
  })

  // On a phone the identity uses two balanced lines: name and number first,
  // then the unit and item together, clear of the two-line controls at right.
  for (const width of [360, 390]) {
    for (const name of ['示例学生', '阿卜杜热合曼·买买提江·艾力']) {
      it(`balances identity, queue and item at ${String(width)} (${name})`, async () => {
        await page.viewport(width, 844)
        await open({
          getReviewInstance: () => Effect.succeed({ review: { ...review, participantName: name } }),
        })
        const unit = page.getByTestId('review-unit')
        await expect.element(unit).toBeVisible()
        const path = unit.getByTestId('unit-path').element()
        const last = path.querySelector(`[data-path-step="${String(review.unitPath.length - 2)}"]`)!
        const box = last.getBoundingClientRect()
        const line = path.getBoundingClientRect()
        // on the line that shows, and all of it
        expect(box.width).toBeGreaterThan(0)
        expect(box.top).toBeLessThan(line.bottom - 1)
        // the second line: under the name, shared with the item
        const heading = page.getByRole('heading', { level: 2, name }).element()
        const firstLine = heading.parentElement!.getBoundingClientRect()
        if (name === '示例学生') {
          expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth)
        }
        expect(box.top).toBeGreaterThanOrEqual(heading.getBoundingClientRect().bottom - 1)
        expect(line.top - firstLine.bottom).toBeLessThanOrEqual(2)
        const itemElement = page.getByTestId('review-item').element()
        const item = itemElement.getBoundingClientRect()
        expect(Math.abs(item.top - line.top)).toBeLessThan(3)
        expect(line.right).toBeLessThanOrEqual(item.left - 4)
        expect(line.width).toBeGreaterThan(item.width)
        expect(itemElement.querySelector('svg')).not.toBeNull()
        const itemContext = page.getByTestId('review-item-context').element()
        if (item.width > 201) expect(getComputedStyle(itemContext).display).toBe('inline')
        if (item.width < 199) expect(getComputedStyle(itemContext).display).toBe('none')
        // Nothing of the identity runs under the queue state at right.
        const key = page.getByTestId('queue-key').element().getBoundingClientRect()
        const number = heading.nextElementSibling!
        expect(number.textContent).toBe(review.businessNo)
        for (const part of [heading, number, last]) {
          expect(part.getBoundingClientRect().right).toBeLessThanOrEqual(key.left)
        }
        // The place is the queue key's own figure.
        const place = page.getByTestId('run-position').element()
        expect(place.closest('[data-testid="queue-key"]')).toBe(
          page.getByTestId('queue-key').element(),
        )
        const bar = page
          .getByTestId('review-item')
          .element()
          .closest('header')!
          .getBoundingClientRect()
        expect(Math.abs(item.right - (bar.right - 8))).toBeLessThan(2)
        expect(getComputedStyle(itemElement).textAlign).toBe('right')
      })
    }
  }

  it.each([360, 420, 560, 700])(
    'gives name and the final unit priority in a %ipx workbench beside a rail',
    async (width) => {
      await page.viewport(1440, 900)
      await open()
      await expect.element(page.getByTestId('person-frame')).toBeVisible()
      const frame = page.getByTestId('person-frame').element() as HTMLElement
      frame.style.width = `${String(width)}px`
      const queue = page.getByTestId('queue-key')
      await expect.element(queue).toBeVisible()
      await expect.element(queue).toHaveAccessibleName(/待审核/)
      const keys = page.getByTestId('keys-open')
      await expect.element(keys).toBeVisible()
      await expect.element(keys).toHaveAccessibleName('键盘快捷键')
      // the words give way to the marks; the place stays, in figures
      await expect.element(page.getByTestId('queue-key-label')).not.toBeVisible()
      await expect.element(page.getByTestId('keys-label')).not.toBeVisible()
      await expect.element(page.getByTestId('run-position')).toBeVisible()
      const person = page.getByRole('heading', { level: 2, name: review.participantName }).element()
      const last = page.getByTestId('review-unit').element().querySelector('[data-path-step="1"]')!
      await vi.waitFor(() => {
        expect(person.scrollWidth).toBeLessThanOrEqual(person.clientWidth)
        expect(last.getBoundingClientRect().width).toBeGreaterThan(80)
        const label = last.lastElementChild as HTMLElement
        expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth)
      })
      const bounds = frame.getBoundingClientRect()
      for (const node of [person, last, queue.element(), keys.element()]) {
        const box = node.getBoundingClientRect()
        expect(box.left).toBeGreaterThanOrEqual(bounds.left - 1)
        expect(box.right).toBeLessThanOrEqual(bounds.right + 1)
      }
      await keys.click()
      await expect.element(page.getByText('键盘快捷键').last()).toBeVisible()
      await userEvent.keyboard('{Escape}')
      await queue.click()
      await expect.element(page.getByTestId('queue-sheet')).toBeVisible()
    },
  )

  it('restores the control labels when the workbench has room', async () => {
    await page.viewport(1440, 900)
    await open()
    await expect.element(page.getByTestId('person-frame')).toBeVisible()
    const frame = page.getByTestId('person-frame').element() as HTMLElement
    frame.style.width = '900px'
    await expect.element(page.getByTestId('queue-key-label')).toBeVisible()
    await expect.element(page.getByTestId('keys-label')).toBeVisible()
    // the place is the queue key's own figure, beside its word
    await expect.element(page.getByTestId('queue-key').getByTestId('run-position')).toBeVisible()
  })

  // A claim whose only answer is a file has no summary; opened from the
  // strip it still shows its form, the file in its own field.
  it('opens another claim whole, files included, when it is read', async () => {
    await page.viewport(1600, 900)
    const SIBLING_ID = '66666666-6666-4666-8666-666666666666'
    const FILE_ID = '77777777-7777-4777-8777-777777777777'
    const asked: string[] = []
    await open({
      getReviewInstance: () =>
        Effect.succeed({
          review: {
            ...review,
            context: {
              ...review.context,
              siblings: [
                { entryId: ENTRY_ID, values: [], status: 'in_review', current: true },
                { entryId: SIBLING_ID, values: [], status: 'approved', current: false },
              ],
            },
          },
        }),
      getReviewSibling: ({ params }: { params: { entryId: string } }) => {
        asked.push(params.entryId)
        return Effect.succeed({
          sibling: {
            files: [
              {
                id: FILE_ID,
                filename: '考核表.pdf',
                declaredMime: 'application/pdf',
                size: '204800',
                status: 'bound' as const,
              },
            ],
            entryId: SIBLING_ID,
            status: 'approved',
            submittedAt: '2026-03-02T00:00:00.000Z',
            revision: { revisionNo: 1, payload: { scan: [FILE_ID] }, note: null },
            form: {
              itemType: 'evidence',
              formConfig: { fields: [{ key: 'scan', type: 'attachment', label: '考核表扫描件' }] },
            },
          },
        })
      },
    })
    // nothing is fetched for a claim nobody opened
    await expect.element(page.getByText(review.itemTitle).first()).toBeVisible()
    expect(asked).toEqual([])
    await userEvent.keyboard('{Alt>}2{/Alt}')
    const sheet = page.getByRole('dialog')
    await expect.element(sheet.getByText('考核表扫描件')).toBeVisible()
    await expect.element(sheet.getByText('考核表.pdf').first()).toBeVisible()
    // only the claim that was opened
    expect(new Set(asked)).toEqual(new Set([SIBLING_ID]))
  })

  // The panel stands at one height from the moment it opens and the filing
  // scrolls inside it. Sized to its content, it opened at the outline's
  // height and grew when the filing arrived, every first time a claim was
  // opened and never again once it was cached.
  it('opens another claim at the height it keeps, however long the filing', async () => {
    await page.viewport(1440, 900)
    const SIBLING_ID = '66666666-6666-4666-8666-666666666666'
    let arrive!: () => void
    const arrived = new Promise<void>((resolve) => {
      arrive = resolve
    })
    const fields = Array.from({ length: 24 }, (_, index) => ({
      key: `f${String(index)}`,
      type: 'text',
      label: `字段 ${String(index + 1)}`,
    }))
    await open({
      getReviewInstance: () =>
        Effect.succeed({
          review: {
            ...review,
            context: {
              ...review.context,
              siblings: [
                { entryId: ENTRY_ID, values: [], status: 'in_review', current: true },
                { entryId: SIBLING_ID, values: [], status: 'approved', current: false },
              ],
            },
          },
        }),
      getReviewSibling: () =>
        Effect.promise(() => arrived).pipe(
          Effect.as({
            sibling: {
              files: [],
              entryId: SIBLING_ID,
              status: 'approved',
              submittedAt: '2026-03-02T00:00:00.000Z',
              revision: {
                revisionNo: 1,
                payload: Object.fromEntries(fields.map((field) => [field.key, '内容'])),
                note: null,
              },
              form: { itemType: 'evidence', formConfig: { fields } },
            },
          }),
        ),
    })
    await expect.element(page.getByText(review.itemTitle).first()).toBeVisible()
    await userEvent.keyboard('{Alt>}2{/Alt}')
    const sheet = page.getByRole('dialog')
    await expect.element(sheet).toBeVisible()
    // the entrance settles before the panel is measured
    await new Promise((resolve) => setTimeout(resolve, 400))
    const waiting = sheet.element().getBoundingClientRect().height
    arrive()
    await expect.element(sheet.getByText('字段 24')).toBeInTheDocument()
    expect(sheet.element().getBoundingClientRect().height).toBeCloseTo(waiting, 0)
    // the filing runs past the panel and scrolls inside it
    const body = sheet.element().querySelector<HTMLElement>('[data-slot="dialog-body"]')!
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight)
    // behind the product's hairline thumb, with no track of its own
    expect(getComputedStyle(body).scrollbarWidth).toBe('thin')
    expect(getComputedStyle(body).scrollbarColor).toMatch(/ transparent$|rgba\(0, 0, 0, 0\)$/)
  })

  // On a desk the item wraps under the name and reads from the line's start,
  // rather than being pushed to the far end with a gap before it.
  it('starts the item under the name on a wide screen', async () => {
    await page.viewport(1600, 900)
    await open()
    const named = page.getByRole('heading', { level: 2, name: review.participantName })
    await expect.element(named).toBeVisible()
    await expect.element(page.getByTestId('review-item')).toBeVisible()
    const heading = named.element()
    const itemElement = page.getByTestId('review-item').element()
    const item = itemElement.getBoundingClientRect()
    const glyph = itemElement.querySelector('svg')!.getBoundingClientRect()
    expect(item.top).toBeGreaterThanOrEqual(heading.getBoundingClientRect().bottom - 1)
    expect(Math.abs(glyph.left - heading.getBoundingClientRect().left)).toBeLessThan(2)
  })

  // A unit deleted from the organization since the round froze the lineage
  // comes back unnamed. It is said to be gone, once for a run of them, and
  // never with the mark the line puts in front of the levels it left off.
  it('says a unit that has gone as gone, never as a level left off', async () => {
    await page.viewport(1440, 900)
    await open({
      getReviewInstance: () =>
        Effect.succeed({
          review: { ...review, unitName: null, unitPath: ['示例大学', null, null] },
        }),
    })
    const unit = page.getByTestId('review-unit')
    await expect.element(unit).toHaveAttribute('data-gone', '2')
    const path = unit.getByTestId('unit-path')
    // one level, the one that went, and nothing folded in front of it
    await expect.element(path).toHaveAttribute('data-steps', '1')
    await expect.element(path).toHaveAttribute('data-clipped', 'false')
    const said = [...path.element().querySelectorAll('[data-path-step]')].map((step) =>
      step.textContent?.replace('/', '').trim(),
    )
    expect(said).not.toContain(UNNAMED)
    expect(said.every((one) => one !== '')).toBe(true)
    // the whole chain keeps the root and says the rest is gone
    await unit.getByTestId('unit-chain-open').click()
    await expect.element(page.getByTestId('unit-chain')).toBeVisible()
    expect(chain().map((level) => level.textContent)).toEqual(['示例大学', said[0]])
    await userEvent.keyboard('{Escape}')
  })

  it('keeps the unit in reach on a phone, and raises the chain from the foot', async () => {
    await page.viewport(390, 844)
    await open()
    const unit = page.getByTestId('review-unit')
    await expect.element(unit).toBeVisible()
    await unit.getByTestId('unit-chain-open').click()
    const sheet = page.getByTestId('unit-chain')
    await expect.element(sheet).toHaveAttribute('data-side', 'bottom')
    expect(chain().map((level) => level.textContent)).toEqual(review.unitPath)
  })
})
