import { ParticipantRosterSkeleton } from '../src/client/result/ParticipantRosterSkeleton.tsx'
import ParticipantResultsPage from '../src/client/result/ParticipantResultsPage.tsx'
import { lazy } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { commands, page, userEvent } from 'vitest/browser'
import { Effect, Queue, Stream } from 'effect'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import { atRest } from './support/motion.tsx'

// The roster as the results page walks it: by page number, narrowed and
// ordered by the server, each row saying what that person's claims wait on
// and what they currently have, and the unit tree and the roster's own doors
// drawn from this round's endpoints - so a reader who may run or re-determine
// the round but not browse the directory is not handed a blank column and a
// dialog that can see nobody.

const OrgNodePickerView = lazy(() => import('@qualy/plugin-auth/client/iam/OrgNodePickerView'))
const PeoplePickerView = lazy(() => import('@qualy/plugin-auth/client/iam/PeoplePickerView'))

const BATCH_ID = '11111111-1111-4111-8111-111111111111'
const COLLEGE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'
const CLASS_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02'
const TYPE = '99999999-9999-4999-8999-999999999999'

const id = (n: number) => `22222222-2222-4222-8222-${String(n).padStart(12, '0')}`

const NONE = { inReview: 0, toSupplement: 0, reconsidering: 0, toRevise: 0, blocked: 0 }

const person = (n: number, over: Record<string, unknown> = {}) => ({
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

const batch = (over: Record<string, unknown> = {}) => ({
  id: BATCH_ID,
  name: '2026 春季综测',
  descriptionMd: null,
  manageable: true,
  reviewReasons: { reject: [], escalate: [] },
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

interface Request {
  params?: Record<string, string>
  payload?: Record<string, unknown>
  query?: Record<string, unknown>
}

/** forty-five people, twenty to a page, as the server pages them */
const EVERYONE = Array.from({ length: 45 }, (_, index) => person(index + 1))

const pageOf = (request: Request, people = EVERYONE) => {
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

const idsOf = (request: Request) => [request.query?.['participantIds'] ?? []].flat() as string[]

const PAGES = [
  { id: 'assessment/batch-results', path: '/assessment/batches/:batchId/results', layout: 'admin' },
]

const open = (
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

const rows = () => page.getByTestId('participant-row')

describe('the roster on the results page', () => {
  it('keeps the painted roster still when totals arrive with motion enabled', async () => {
    await commands.emulateMedia({ reducedMotion: 'no-preference' })
    let finish!: () => void
    const ready = new Promise<void>((resolve) => {
      finish = resolve
    })
    try {
      await open({
        listParticipantScores: (request: Request) =>
          Effect.promise(() => ready).pipe(
            Effect.as({
              scores: idsOf(request).map((participantId) => ({
                participantId,
                state: 'scored',
                total: '92.00',
                reason: null,
              })),
            }),
          ),
      })
      await expect.element(rows().first()).toBeVisible()
      // The batch's own entry fade may still be playing when the first row
      // shows; it is the arrival of the batch, not of the totals. Let it
      // finish so what follows can only be what the totals do.
      // (A pending total's shimmer loops forever and is left alone.)
      await Promise.all(
        document
          .getAnimations()
          .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
          .map((animation) => animation.finished),
      )
      const row = rows().first().element()
      const card = page.getByTestId('roster').element()
      const before = card.getBoundingClientRect()
      finish()
      await expect
        .element(page.getByTestId('participant-score').first())
        .toHaveAttribute('data-score-state', 'scored')
      const until = performance.now() + 300
      while (performance.now() < until) {
        await new Promise(requestAnimationFrame)
        expect(rows().first().element()).toBe(row)
        expect(card.getBoundingClientRect().x).toBeCloseTo(before.x, 1)
        for (let node: Element | null = card; node; node = node.parentElement) {
          expect(Number(getComputedStyle(node).opacity)).toBe(1)
        }
      }
    } finally {
      finish()
      await commands.emulateMedia({ reducedMotion: 'reduce' })
    }
  })
  it('walks the roster by page number and keeps the page in the address', async () => {
    const asked = vi.fn((request: Request) => pageOf(request))
    await open({ listParticipantAccounts: asked })

    await expect.element(rows().first()).toHaveAttribute('data-participant', id(1))
    expect(rows().elements()).toHaveLength(20)
    const pager = page.getByTestId('roster-pager')
    await expect.element(pager).toHaveAttribute('data-total', '45')
    await expect.element(pager).toHaveAttribute('data-pages', '3')

    await pager.getByRole('button', { name: '3' }).click()
    await expect.element(rows().first()).toHaveAttribute('data-participant', id(41))
    expect(rows().elements()).toHaveLength(5)
    expect(addressNow()).toContain('list-page=3')
    expect(asked.mock.calls.at(-1)![0].query?.['page']).toBe('3')
  })

  it('shows the rows first, then each total, and asks about one person the page did not reach', async () => {
    let release: (() => void) | undefined
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const single = vi.fn((request: Request) =>
      Effect.succeed({
        scores: idsOf(request).map((participantId) => ({
          participantId,
          state: 'scored' as const,
          total: '66.50',
          reason: null,
        })),
      }),
    )
    await open({
      listParticipantScores: (request: Request) => {
        const ids = idsOf(request)
        if (ids.length === 1) return single(request)
        return Effect.promise(() => held).pipe(
          Effect.as({
            scores: ids.map((participantId, index) =>
              index === 0
                ? { participantId, state: 'scored' as const, total: '92.00', reason: null }
                : index === 1
                  ? {
                      participantId,
                      state: 'unavailable' as const,
                      total: null,
                      reason: 'account-too-large' as const,
                    }
                  : { participantId, state: 'deferred' as const, total: null, reason: null },
            ),
          }),
        )
      },
    })

    // the rows are up while their totals are still being worked out
    await expect.element(rows().first()).toBeVisible()
    const firstRow = rows().first().element()
    const score = (n: number) => page.getByTestId('participant-score').nth(n - 1)
    await expect.element(score(1)).toHaveAttribute('data-score-state', 'pending')
    release!()
    await expect.element(score(1)).toHaveAttribute('data-score-state', 'scored')
    await expect.element(score(1)).toHaveAttribute('data-score', '92.00')
    expect(rows().first().element()).toBe(firstRow)
    await expect.element(score(2)).toHaveAttribute('data-score-state', 'unavailable')
    await expect.element(score(2)).toHaveAttribute('data-score-reason', 'account-too-large')
    await expect.element(score(3)).toHaveAttribute('data-score-state', 'deferred')

    await page.getByRole('button', { name: '计算参评人3的当前总分' }).click()
    await expect.element(score(3)).toHaveAttribute('data-score', '66.50')
    expect(idsOf(single.mock.calls[0]![0])).toEqual([id(3)])
    // pressing a total's button is not opening the person
    expect(addressNow()).not.toContain('participant=')
  })

  it('offers to ask again where asking again may answer, and nowhere else', async () => {
    const single = vi.fn((request: Request) =>
      Effect.succeed({
        scores: idsOf(request).map((participantId) => ({
          participantId,
          state: 'scored' as const,
          total: '71.00',
          reason: null,
        })),
      }),
    )
    const why = ['scoring-unavailable', 'timed-out', 'account-too-large'] as const
    await open({
      listParticipantScores: (request: Request) => {
        const ids = idsOf(request)
        if (ids.length === 1) return single(request)
        return Effect.succeed({
          scores: ids.map((participantId, index) => ({
            participantId,
            state: 'unavailable' as const,
            total: null,
            reason: why[index % 3]!,
          })),
        })
      },
    })
    const score = (n: number) => page.getByTestId('participant-score').nth(n - 1)
    await expect.element(score(1)).toHaveAttribute('data-score-reason', 'scoring-unavailable')
    await expect.element(score(2)).toHaveAttribute('data-score-reason', 'timed-out')
    await expect.element(score(3)).toHaveAttribute('data-score-reason', 'account-too-large')
    // past the ceiling, asking again would say the same
    expect(score(3).getByTestId('participant-score-again').elements()).toHaveLength(0)

    await score(2).getByRole('button', { name: '重新计算参评人2的当前总分' }).click()
    await expect.element(score(2)).toHaveAttribute('data-score', '71.00')
    expect(idsOf(single.mock.calls[0]![0])).toEqual([id(2)])
    expect(addressNow()).not.toContain('participant=')
  })

  // The way to ask again is what the total's cell is for when the scoring
  // service is down, so it has to be inside the cell in either language,
  // on a laptop beside the unit tree and on a tablet under it - and the
  // page says once, above the rows, why none of them has a total.
  it.each([
    [1280, 'zh-CN'],
    [1280, 'en-US'],
    [834, 'zh-CN'],
    [834, 'en-US'],
  ] as const)(
    'keeps the way to ask again inside the total at %i wide in %s',
    async (width, locale) => {
      await page.viewport(width, 800)
      try {
        const single = vi.fn((request: Request) =>
          Effect.succeed({
            scores: idsOf(request).map((participantId) => ({
              participantId,
              state: 'scored' as const,
              total: '71.00',
              reason: null,
            })),
          }),
        )
        await open(
          {
            listParticipantScores: (request: Request) => {
              const ids = idsOf(request)
              if (ids.length === 1) return single(request)
              // the service down: the first row says so, the rest are deferred
              return Effect.succeed({
                scores: ids.map((participantId, index) =>
                  index === 0
                    ? {
                        participantId,
                        state: 'unavailable' as const,
                        total: null,
                        reason: 'scoring-unavailable' as const,
                      }
                    : { participantId, state: 'deferred' as const, total: null, reason: null },
                ),
              })
            },
          },
          undefined,
          // what the shell leaves the page: the rail and the margins on a
          // laptop, the margins alone on a tablet, where the rail folds away
          width === 1280 ? 1280 - 224 - 48 : 834 - 48,
          locale,
        )
        const score = page.getByTestId('participant-score').first()
        await expect.element(score).toHaveAttribute('data-score-reason', 'scoring-unavailable')
        const cell = score.element().parentElement!.getBoundingClientRect()
        const again = score.getByTestId('participant-score-again')
        const button = again.element().getBoundingClientRect()
        expect(button.width).toBeGreaterThan(0)
        expect(button.left).toBeGreaterThanOrEqual(cell.left - 0.5)
        expect(button.right).toBeLessThanOrEqual(cell.right + 0.5)
        expect(button.top).toBeGreaterThanOrEqual(cell.top - 0.5)
        expect(button.bottom).toBeLessThanOrEqual(cell.bottom + 0.5)
        await expect
          .element(page.getByTestId('roster-scores-failed'))
          .toHaveAttribute('data-cause', 'scoring-unavailable')

        await again.click()
        await expect.element(score).toHaveAttribute('data-score', '71.00')
        expect(idsOf(single.mock.calls[0]![0])).toEqual([id(1)])
      } finally {
        await page.viewport(1280, 800)
      }
    },
  )

  it('asks for the whole page again when the scoring service was down', async () => {
    let down = true
    const asked = vi.fn((request: Request) =>
      Effect.succeed({
        scores: idsOf(request).map((participantId, index) =>
          !down
            ? { participantId, state: 'scored' as const, total: '80.00', reason: null }
            : index === 0
              ? {
                  participantId,
                  state: 'unavailable' as const,
                  total: null,
                  reason: 'scoring-unavailable' as const,
                }
              : { participantId, state: 'deferred' as const, total: null, reason: null },
        ),
      }),
    )
    await open({ listParticipantScores: asked })
    const notice = page.getByTestId('roster-scores-failed')
    await expect.element(notice).toHaveAttribute('data-cause', 'scoring-unavailable')
    down = false
    await notice.getByRole('button', { name: '重试' }).click()
    await expect.element(notice).not.toBeInTheDocument()
    // every row of the page, not one at a time
    await expect
      .element(page.getByTestId('participant-score').nth(19))
      .toHaveAttribute('data-score', '80.00')
    expect(idsOf(asked.mock.calls.at(-1)![0])).toHaveLength(20)
  })

  it('says why the page has no totals, and asks for them again', async () => {
    let down = true
    const asked = vi.fn((request: Request) =>
      down
        ? Effect.fail(apiError('ASSESSMENT_SCORING_UNAVAILABLE'))
        : Effect.succeed({
            scores: idsOf(request).map((participantId) => ({
              participantId,
              state: 'scored' as const,
              total: '80.00',
              reason: null,
            })),
          }),
    )
    await open({ listParticipantScores: asked })
    const notice = page.getByTestId('roster-scores-failed')
    await expect.element(notice).toHaveAttribute('data-cause', 'request')
    const retry = notice.getByRole('button', { name: '重试' })
    const bounds = notice.element().getBoundingClientRect()
    const button = retry.element().getBoundingClientRect()
    expect(
      Math.abs(button.top + button.height / 2 - (bounds.top + bounds.height / 2)),
    ).toBeLessThan(1)
    // every row can still ask about its own person
    await expect
      .element(page.getByTestId('participant-score').first())
      .toHaveAttribute('data-score-state', 'deferred')
    down = false
    await retry.click()
    await expect.element(notice).not.toBeInTheDocument()
    await expect
      .element(page.getByTestId('participant-score').first())
      .toHaveAttribute('data-score', '80.00')
  })

  // A total asked for alone stands where the page's own answer defers that
  // person: the page knows nothing newer about them. After a change that may
  // have moved totals, that one person is asked about alone again, rather
  // than dropped back to a button the reader has to press once more.
  const liveChange = () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const watchBatch = () =>
      Effect.succeed(
        Stream.concat(
          Stream.fromEffect(
            Effect.promise(() => gate).pipe(Effect.as({ kind: 'entries-changed' as const })),
          ),
          Stream.never,
        ),
      )
    return { watchBatch, release: () => release() }
  }
  /** every state the first row's total has been drawn in, as it happens */
  const statesOf = (score: Element) => {
    const cell = score.parentElement!
    const seen: string[] = []
    const watch = new MutationObserver(() => {
      const now = cell
        .querySelector('[data-testid="participant-score"]')
        ?.getAttribute('data-score-state')
      if (now !== null && now !== undefined && seen.at(-1) !== now) seen.push(now)
    })
    watch.observe(cell, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-score-state'],
    })
    return { seen, stop: () => watch.disconnect() }
  }

  it('keeps a total asked for alone where the page defers the person, and asks again after a change', async () => {
    const change = liveChange()
    const pages = vi.fn((request: Request) =>
      Effect.succeed({
        scores: idsOf(request).map((participantId, index) =>
          index === 0
            ? { participantId, state: 'deferred' as const, total: null, reason: null }
            : { participantId, state: 'scored' as const, total: '80.00', reason: null },
        ),
      }),
    )
    const totals = ['66.00', '67.50']
    const single = vi.fn((request: Request) =>
      Effect.succeed({
        scores: idsOf(request).map((participantId) => ({
          participantId,
          state: 'scored' as const,
          total: totals[Math.min(single.mock.calls.length - 1, totals.length - 1)]!,
          reason: null,
        })),
      }),
    )
    await open({
      watchBatch: change.watchBatch,
      listParticipantScores: (request: Request) =>
        idsOf(request).length === 1 ? single(request) : pages(request),
    })
    const first = page.getByTestId('participant-score').first()
    await page.getByRole('button', { name: '计算参评人1的当前总分' }).click()
    await expect.element(first).toHaveAttribute('data-score', '66.00')
    const paged = pages.mock.calls.length
    const states = statesOf(first.element())

    change.release()
    await expect.poll(() => pages.mock.calls.length, { timeout: 5_000 }).toBeGreaterThan(paged)
    // the page deferred this person again, so they are asked about alone
    // once more, and their total stays up the whole time
    await expect.element(first).toHaveAttribute('data-score', '67.50')
    expect(single).toHaveBeenCalledTimes(2)
    states.stop()
    expect(states.seen).not.toContain('deferred')
    expect(states.seen).not.toContain('pending')
  })

  it('lets the page’s newer total stand over one asked for alone', async () => {
    const change = liveChange()
    let reached = false
    const pages = vi.fn((request: Request) =>
      Effect.succeed({
        scores: idsOf(request).map((participantId, index) =>
          index === 0 && !reached
            ? { participantId, state: 'deferred' as const, total: null, reason: null }
            : { participantId, state: 'scored' as const, total: '70.00', reason: null },
        ),
      }),
    )
    const single = vi.fn((request: Request) =>
      Effect.succeed({
        scores: idsOf(request).map((participantId) => ({
          participantId,
          state: 'scored' as const,
          total: '66.00',
          reason: null,
        })),
      }),
    )
    await open({
      watchBatch: change.watchBatch,
      listParticipantScores: (request: Request) =>
        idsOf(request).length === 1 ? single(request) : pages(request),
    })
    const first = page.getByTestId('participant-score').first()
    await page.getByRole('button', { name: '计算参评人1的当前总分' }).click()
    await expect.element(first).toHaveAttribute('data-score', '66.00')

    reached = true
    change.release()
    // the page reached this person this time: its answer is the newer one,
    // and nobody is asked about alone
    await expect.element(first).toHaveAttribute('data-score', '70.00')
    expect(single).toHaveBeenCalledTimes(1)
  })

  // Every connection opens with a sync, which means "read everything again".
  // The first one finds rows and totals the page has only just asked for,
  // and reads neither again; a later one follows a reconnect, and whatever
  // moved while the stream was down moved the totals as well as the rows.
  it('reads the page again after a reconnect, but not when the page first connects', async () => {
    let reconnect = () => {}
    const second = new Promise<void>((resolve) => {
      reconnect = resolve
    })
    const watchBatch = () =>
      Effect.succeed(
        Stream.concat(
          Stream.make({ kind: 'sync' as const }),
          Stream.concat(
            Stream.fromEffect(
              Effect.promise(() => second).pipe(Effect.as({ kind: 'sync' as const })),
            ),
            Stream.never,
          ),
        ),
      )
    const rows = vi.fn((request: Request) => pageOf(request))
    const pages = vi.fn((request: Request) =>
      Effect.succeed({
        scores: idsOf(request).map((participantId) => ({
          participantId,
          state: 'scored' as const,
          total: '80.00',
          reason: null,
        })),
      }),
    )
    await open({ watchBatch, listParticipantAccounts: rows, listParticipantScores: pages })
    await expect
      .element(page.getByTestId('participant-score').first())
      .toHaveAttribute('data-score', '80.00')
    // the first sync, well past the time its burst would have settled in:
    // nothing the page has just read is read again
    const readRows = rows.mock.calls.length
    await new Promise((settle) => setTimeout(settle, 2_300))
    expect(rows.mock.calls.length).toBe(readRows)
    expect(pages).toHaveBeenCalledTimes(1)

    // a line that opens again later finds both behind
    reconnect()
    await expect.poll(() => pages.mock.calls.length, { timeout: 5_000 }).toBe(2)
    expect(rows.mock.calls.length).toBeGreaterThan(readRows)
  })

  it('searches as the list beside an open account does, once the words are still', async () => {
    const rows = vi.fn((request: Request) => pageOf(request))
    await open({ listParticipantAccounts: rows })
    await expect.element(page.getByTestId('participant-row').first()).toBeVisible()
    const box = page.getByRole('searchbox', { name: '按姓名或学工号搜索' })
    await userEvent.type(box, '参评人4')
    // one question for the words, not one per keystroke
    await expect.poll(() => addressNow()).toContain('list-q=')
    await expect
      .poll(() => rows.mock.calls.filter((call) => call[0].query?.['q'] !== undefined).length)
      .toBe(1)
    expect(rows.mock.calls.at(-1)![0].query?.['q']).toBe('参评人4')
  })

  it('says what each person’s claims are waiting on', async () => {
    await open({
      listParticipantAccounts: (request: Request) =>
        pageOf(request, [
          person(1, {
            filings: { inReview: 2, toSupplement: 1, reconsidering: 0, toRevise: 0, blocked: 1 },
          }),
          person(2),
        ]),
    })
    const filings = page.getByTestId('participant-filings')
    await expect.element(filings.first()).toHaveAttribute('data-in-review', '2')
    await expect.element(filings.first()).toHaveAttribute('data-to-supplement', '1')
    await expect.element(filings.first()).toHaveAttribute('data-blocked', '1')
    await expect.element(filings.nth(1)).toHaveAttribute('data-in-review', '0')
    // and where they stand, by the round's own record of it
    await expect
      .element(page.getByTestId('participant-unit').first())
      .toHaveAttribute('data-path', '软件 2301 班')
  })

  it('narrows and orders the list through the server, and starts again at page one', async () => {
    const asked = vi.fn((request: Request) => pageOf(request))
    await open(
      { listParticipantAccounts: asked },
      `/assessment/batches/${BATCH_ID}/results?list-page=2`,
    )
    await expect.element(rows().first()).toHaveAttribute('data-participant', id(21))

    await userEvent.fill(page.getByRole('searchbox', { name: '按姓名或学工号搜索' }), '参评人4')
    await expect.poll(() => asked.mock.calls.at(-1)![0].query?.['q']).toBe('参评人4')
    expect(asked.mock.calls.at(-1)![0].query?.['page']).toBe('1')

    await page.getByRole('combobox', { name: '待处理事项' }).click()
    await page.getByRole('option', { name: '待补充材料' }).click()
    await expect.poll(() => asked.mock.calls.at(-1)![0].query?.['attention']).toBe('toSupplement')
    // or anybody with something waiting at all, whatever it is
    await page.getByRole('combobox', { name: '待处理事项' }).click()
    await page.getByRole('option', { name: '有待处理' }).click()
    await expect.poll(() => asked.mock.calls.at(-1)![0].query?.['attention']).toBe('any')
    expect(addressNow()).toContain('list-waiting=any')

    await page.getByRole('combobox', { name: '排序方式' }).click()
    await page.getByRole('option', { name: '按姓名' }).click()
    await expect.poll(() => asked.mock.calls.at(-1)![0].query?.['sort']).toBe('name')
    expect(addressNow()).toContain('list-sort=name')
  })

  it('draws the unit tree from the round’s own units, and narrows the list to one', async () => {
    const asked = vi.fn((request: Request) => pageOf(request))
    await page.viewport(1280, 800)
    await open({ listParticipantAccounts: asked })

    const unit = page.getByRole('button', { name: '软件学院', exact: true })
    await expect.element(unit).toBeVisible()
    await unit.click()
    await expect.poll(() => asked.mock.calls.at(-1)![0].query?.['orgNodeIds']).toEqual([COLLEGE])
    expect(asked.mock.calls.at(-1)![0].query?.['orgScope']).toBe('subtree')
    expect(addressNow()).toContain(`list-unit=${COLLEGE}`)
  })

  it('reads the unit tree through this page’s door, over the standing the list shows', async () => {
    const asked = vi.fn((_request: Request) =>
      Effect.succeed({
        // the class is not one this reader may name
        units: [{ id: COLLEGE, name: '软件学院', parentId: null }],
        userTypes: [],
      }),
    )
    await open({ listRosterUnits: asked })
    await expect.element(rows().first()).toBeVisible()
    expect(asked.mock.calls.at(-1)![0].query).toEqual({ reading: 'accounts', status: 'all' })
    // a unit that cannot be named keeps its place on the path
    await expect
      .element(page.getByTestId('participant-unit').first())
      .toHaveAttribute('data-unknown', '1')

    await page.getByRole('combobox', { name: '参评状态' }).click()
    await page.getByRole('option', { name: '已移出' }).click()
    await expect
      .poll(() => asked.mock.calls.at(-1)![0].query)
      .toEqual({ reading: 'accounts', status: 'excluded' })
  })

  // The tree is read over the standing the list shows, so a unit chosen
  // under one standing can fall out of it under another. The list still
  // answers the question asked - that unit, that standing - so the page says
  // which unit it is narrowed to and offers to drop it, since the tree no
  // longer can.
  const OTHER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa09'
  const unitsByStanding = (request: Request) =>
    Effect.succeed({
      units:
        request.query?.['status'] === 'excluded'
          ? [{ id: OTHER, name: '数学学院', parentId: null }]
          : [
              { id: COLLEGE, name: '软件学院', parentId: null },
              { id: CLASS_A, name: '软件 2301 班', parentId: COLLEGE },
            ],
      userTypes: [],
    })

  it('keeps a unit the tree no longer holds as the narrowing, and offers to drop it', async () => {
    await page.viewport(1280, 800)
    const asked = vi.fn((request: Request) => pageOf(request))
    await open({ listParticipantAccounts: asked, listRosterUnits: unitsByStanding })
    await page.getByRole('button', { name: '软件学院', exact: true }).click()
    await expect.poll(() => asked.mock.calls.at(-1)![0].query?.['orgNodeIds']).toEqual([COLLEGE])
    expect(page.getByTestId('roster-unit-off-tree').elements()).toHaveLength(0)

    await page.getByRole('combobox', { name: '参评状态' }).click()
    await page.getByRole('option', { name: '已移出' }).click()
    const line = page.getByTestId('roster-unit-off-tree')
    await expect.element(line).toHaveAttribute('data-unit', COLLEGE)
    // said by the name it had, and still what the list is narrowed by
    await expect.element(line).toMatchTextContent('软件学院')
    expect(asked.mock.calls.at(-1)![0].query?.['orgNodeIds']).toEqual([COLLEGE])
    expect(asked.mock.calls.at(-1)![0].query?.['status']).toBe('excluded')

    await line.getByRole('button', { name: '清除单位筛选' }).click()
    await expect.element(line).not.toBeInTheDocument()
    expect(addressNow()).not.toContain('list-unit=')
    await expect.poll(() => asked.mock.calls.at(-1)![0].query?.['orgNodeIds']).toBeUndefined()
  })

  it('names the unit on the folded switch even once the tree no longer holds it', async () => {
    await page.viewport(1180, 820)
    try {
      await open(
        { listRosterUnits: unitsByStanding },
        `/assessment/batches/${BATCH_ID}/results?list-unit=${COLLEGE}`,
        1180 - 224 - 17,
      )
      const line = page.getByTestId('roster-unit-switch')
      await expect.element(line).toMatchTextContent('软件学院')
      await page.getByRole('combobox', { name: '参评状态' }).click()
      await page.getByRole('option', { name: '已移出' }).click()
      await expect.element(line).toHaveAttribute('data-off-tree', 'true')
      await expect.element(line).toHaveAttribute('data-unit', COLLEGE)
      await expect.element(line).toMatchTextContent('软件学院')
      await expect
        .element(page.getByTestId('roster-unit-off-tree'))
        .toHaveAttribute('data-unit', COLLEGE)
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it('keeps a name readable beside the unit tree at a laptop’s width', async () => {
    await page.viewport(1280, 800)
    const busy = {
      inReview: 12,
      toSupplement: 3,
      reconsidering: 2,
      toRevise: 1,
      blocked: 1,
    }
    // what the rail (224) and the page's margins (48) leave of a 1280 window
    await open(
      {
        listParticipantAccounts: (request: Request) =>
          pageOf(request, [person(1, { displayName: '欧阳明月', filings: busy }), person(2)]),
      },
      undefined,
      1280 - 224 - 48,
    )
    // the tree stands beside the list at this width
    await expect.element(page.getByRole('button', { name: '软件学院', exact: true })).toBeVisible()
    const who = page.getByTestId('participant-who').first()
    await expect.element(who).toBeVisible()
    // the name keeps room to be read, whatever the counts beside it take
    expect(who.element().getBoundingClientRect().width).toBeGreaterThanOrEqual(144)
    for (const row of rows().elements()) {
      expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1)
    }
  })

  // What each person waits on has to be readable where it stands: in the
  // longer English words, and with the unit tree dragged as wide as a wider
  // window allowed and remembered here.
  it.each([
    ['en-US', null],
    ['en-US', '480'],
    ['zh-CN', '480'],
  ] as const)(
    'keeps every count inside its column at a laptop’s width in %s (tree stored at %s)',
    async (locale, stored) => {
      await page.viewport(1280, 800)
      try {
        const busy = {
          inReview: 12,
          toSupplement: 13,
          reconsidering: 12,
          toRevise: 11,
          blocked: 10,
        }
        await open(
          {
            listParticipantAccounts: (request: Request) =>
              pageOf(request, [person(1, { filings: busy }), person(2)]),
          },
          undefined,
          // the column the rail leaves, less a scrollbar's gutter where the
          // system draws one; the page keeps its own margins inside it
          1280 - 224 - 17,
          locale,
          stored === null ? {} : { 'assessment-roster-tree-width': Number(stored) },
        )
        // the tree stands beside the list at this width
        await expect
          .element(page.getByRole('button', { name: '软件学院', exact: true }))
          .toBeVisible()
        const filings = page.getByTestId('participant-filings').first()
        await expect.element(filings).toHaveAttribute('data-reconsidering', '12')
        const cell = filings.element().parentElement!.getBoundingClientRect()
        const counts = Array.from(filings.element().querySelectorAll('[data-filings-word]'))
        expect(counts).toHaveLength(5)
        for (const count of counts) {
          const box = count.getBoundingClientRect()
          expect(box.left).toBeGreaterThanOrEqual(cell.left - 0.5)
          expect(box.right).toBeLessThanOrEqual(cell.right + 0.5)
          expect(count.scrollWidth).toBeLessThanOrEqual(count.clientWidth + 1)
        }
        // and the name keeps its room beside them
        expect(
          page.getByTestId('participant-who').first().element().getBoundingClientRect().width,
        ).toBeGreaterThanOrEqual(144)
      } finally {
        await page.viewport(1280, 800)
      }
    },
  )

  it('folds the unit tree above the list once the table would not fit beside it', async () => {
    await page.viewport(1180, 820)
    try {
      await open({}, undefined, 1180 - 224 - 48)
      await expect.element(page.getByTestId('roster-unit-switch')).toBeVisible()
      // the tree stands nowhere beside the list, and neither does its handle
      await expect.element(page.getByTestId('split-side')).not.toBeVisible()
      await expect.element(page.getByTestId('split-handle')).not.toBeVisible()
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it('stacks a row on a phone as a name over its facts, with nothing on a line of its own', async () => {
    await page.viewport(390, 844)
    try {
      await open({
        listParticipantAccounts: (request: Request) =>
          pageOf(request, [
            person(1, {
              status: 'excluded',
              excludedAt: '2026-03-02T00:00:00.000Z',
              filings: { ...NONE, inReview: 1 },
            }),
            person(2),
          ]),
      })
      const first = rows().first()
      await expect.element(first).toHaveAttribute('data-participant-status', 'excluded')
      // taken off the roster is said beside the name, on its line
      const name = first.getByTestId('participant-name').element().getBoundingClientRect()
      const mark = first.getByTestId('participant-excluded').element().getBoundingClientRect()
      expect(Math.abs(mark.top + mark.height / 2 - (name.top + name.height / 2))).toBeLessThan(4)
      // and nothing of the row falls to a line under its facts: a part on a
      // line of its own would end a whole line lower, not a pixel or two
      const row = first.element()
      const facts = first.getByTestId('participant-filings').element().getBoundingClientRect()
      const lead = first.getByTestId('participant-who').element().getBoundingClientRect()
      const floor = Math.max(facts.bottom, lead.bottom)
      for (const part of Array.from(row.children)) {
        expect(part.getBoundingClientRect().bottom).toBeLessThanOrEqual(floor + 4)
      }
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it('folds the unit tree behind one line on a phone, and says which unit is chosen', async () => {
    const asked = vi.fn((request: Request) => pageOf(request))
    await page.viewport(390, 844)
    try {
      await open({ listParticipantAccounts: asked })
      const line = page.getByTestId('roster-unit-switch')
      await expect.element(line).toBeVisible()
      await line.click()
      const sheet = page.getByTestId('roster-unit-sheet')
      await sheet.getByRole('button', { name: '软件学院', exact: true }).click()
      await expect.poll(() => asked.mock.calls.at(-1)![0].query?.['orgNodeIds']).toEqual([COLLEGE])
      await page.getByRole('button', { name: '关闭' }).click()
      await expect
        .element(page.getByTestId('roster-unit-switch'))
        .toHaveAttribute('data-unit', COLLEGE)
      // a row on a phone still carries its total
      await expect
        .element(page.getByTestId('participant-score').first())
        .toHaveAttribute('data-score-state', 'scored')
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it('offers none of the roster’s doors to a reader who only re-determines', async () => {
    await open({
      getBatch: () =>
        Effect.succeed({
          batch: batch({
            manageable: false,
            capabilities: {
              personal: false,
              review: false,
              record: false,
              manage: false,
              redetermine: true,
              readAll: false,
            },
          }),
        }),
    })
    await expect.element(rows().first()).toBeVisible()
    expect(page.getByRole('button', { name: '从组织导入' }).elements()).toHaveLength(0)
    expect(page.getByRole('button', { name: '添加人员' }).elements()).toHaveLength(0)
    expect(page.getByTestId('participant-actions').elements()).toHaveLength(0)
  })

  it('imports from the units the reader manages, read from this domain', async () => {
    const preview = vi.fn((request: Request) =>
      Effect.succeed({ candidates: [request.query?.['orgNodeIds'] ?? []].flat().length * 7 }),
    )
    await open({ previewImport: preview })
    await page.getByRole('button', { name: '从组织导入' }).click()

    const units = page.getByTestId('import-units')
    await units.getByRole('checkbox', { name: '软件学院' }).click()
    await page.getByRole('checkbox', { name: '学生' }).click()
    const count = page.getByTestId('import-candidates')
    await expect.element(count).toHaveAttribute('data-count', '7')
    const asked = preview.mock.calls.at(-1)![0].query!
    expect([asked['orgNodeIds']].flat()).toEqual([COLLEGE])
    expect([asked['userTypeIds']].flat()).toEqual([TYPE])
  })

  it('finds a unit to import from by searching or by its kind', async () => {
    await open({
      listScopeOptions: () =>
        Effect.succeed({
          nodes: [
            { id: COLLEGE, name: '软件学院', parentId: null, depth: 0, orgTypeId: 'college' },
            { id: CLASS_A, name: '软件 2301 班', parentId: COLLEGE, depth: 1, orgTypeId: 'c' },
          ],
          orgTypes: [
            { id: 'c', name: '班级' },
            { id: 'college', name: '学院' },
          ],
        }),
    })
    await page.getByRole('button', { name: '从组织导入' }).click()
    const units = page.getByTestId('import-units')
    await expect.element(units.getByRole('checkbox', { name: /软件学院/ })).toBeVisible()

    // by kind: the classes alone, as a list
    await units.getByRole('combobox', { name: '组织类型' }).click()
    await page.getByRole('option', { name: '班级' }).click()
    await expect.element(units.getByRole('checkbox', { name: /软件 2301 班/ })).toBeVisible()
    expect(units.getByRole('checkbox', { name: /软件学院/ }).elements()).toHaveLength(0)

    // by name, over every kind again
    await units.getByRole('combobox', { name: '组织类型' }).click()
    await page.getByRole('option', { name: '全部类型' }).click()
    await userEvent.fill(units.getByPlaceholder('搜索组织名称'), '学院')
    await expect.element(units.getByRole('checkbox', { name: /软件学院/ })).toBeVisible()
    expect(units.getByRole('checkbox', { name: /2301/ }).elements()).toHaveLength(0)
    // and what is ticked in the list is what the import asks for
    await units.getByRole('checkbox', { name: /软件学院/ }).click()
    await expect.element(units.getByTestId('chosen-units')).toBeVisible()
  })

  it('adds people from the round’s own candidates, and not somebody already on it', async () => {
    const added = vi.fn((_request: Request) => Effect.succeed({ added: 1, skipped: 0 }))
    await open({
      listParticipantCandidates: () =>
        Effect.succeed({
          items: [
            {
              userId: 'u-on',
              displayName: '已在名单',
              businessNo: '1',
              userTypeName: '学生',
              roster: 'active',
            },
            {
              userId: 'u-new',
              displayName: '新同学',
              businessNo: '2',
              userTypeName: '学生',
              roster: null,
            },
          ],
          total: 2,
          page: 1,
          pageSize: 20,
        }),
      addParticipants: added,
    })
    await page.getByRole('button', { name: '添加人员' }).click()
    await expect.element(page.getByRole('checkbox', { name: '已在名单' })).toBeDisabled()
    await page.getByRole('checkbox', { name: '新同学' }).click()
    await page.getByRole('button', { name: '添加 1 人' }).click()
    await expect.poll(() => added.mock.calls.length).toBe(1)
    expect(added.mock.calls[0]![0].payload).toEqual({ userIds: ['u-new'] })
  })

  // The list that could not be read says so by what went wrong: a list the
  // reader may not read offers no other try, one that failed does.
  it('says the roster could not be read by what went wrong', async () => {
    await open({ listParticipantAccounts: () => Effect.fail(apiError('ACCESS_DENIED')) })
    const state = () => document.querySelector<HTMLElement>('[data-slot="resource-state"]')
    await expect.poll(() => state()?.dataset['state']).toBe('denied')
    expect(page.getByRole('button', { name: '重试' }).elements()).toHaveLength(0)
  })

  it('asks for the roster again when it did not come', async () => {
    const reads = { fail: true }
    await open({
      listParticipantAccounts: (request: Request) =>
        reads.fail ? Effect.fail(apiError('SOMETHING_ELSE')) : pageOf(request),
    })
    const state = () => document.querySelector<HTMLElement>('[data-slot="resource-state"]')
    await expect.poll(() => state()?.dataset['state']).toBe('failed')
    reads.fail = false
    await page.getByRole('button', { name: '重试' }).click()
    await expect.element(rows().first()).toBeVisible()
  })

  it('walks from one person to the next across a page, and back lands on their page', async () => {
    await open({}, `/assessment/batches/${BATCH_ID}/results?participant=${id(20)}`)
    const strip = page.getByTestId('roster-neighbors')
    await expect.element(strip).toHaveAttribute('data-position', '20')
    await expect.element(strip).toHaveAttribute('data-total', '45')

    await strip.getByRole('button', { name: '下一位' }).click()
    await expect.poll(() => addressNow()).toContain(`participant=${id(21)}`)
    expect(addressNow()).toContain('list-page=2')
    await expect
      .element(page.getByTestId('roster-neighbors'))
      .toHaveAttribute('data-position', '21')

    await page.getByTestId('roster-neighbors').getByRole('button', { name: '上一位' }).click()
    await expect.poll(() => addressNow()).toContain(`participant=${id(20)}`)
    expect(addressNow()).not.toContain('list-page=2')
  })
})

// The roster is a page people work down, so the room it has goes to the
// people: the waiting column is as wide as what it says, a unit is named
// from its own end, and the tree beside the list folds away on request.
describe('the room the roster gives its rows', () => {
  it('keeps the notice in the main footer for empty and single-result filters', async () => {
    await page.viewport(1440, 900)
    try {
      await open(
        {
          listParticipantAccounts: (request: Request) =>
            pageOf(
              request,
              request.query?.['q'] === 'none'
                ? []
                : request.query?.['q'] === 'one'
                  ? [person(1)]
                  : EVERYONE,
            ),
          listParticipantPlacements: () =>
            Effect.succeed({ items: [], nextCursor: null, changedTotal: 1, unavailableTotal: 0 }),
        },
        undefined,
        1216,
        'zh-CN',
        {},
        112,
      )
      await expect.element(rows().first()).toBeVisible()
      const checkDock = () => {
        const notice = page.getByTestId('placement-notice').element().getBoundingClientRect()
        const main = page
          .getByTestId('roster-heading')
          .element()
          .parentElement!.getBoundingClientRect()
        expect(Math.abs(notice.left + notice.width / 2 - main.left - main.width / 2)).toBeLessThan(
          1,
        )
        expect(notice.top).toBeGreaterThan(700)
        expect(notice.bottom).toBeLessThan(900)
        expect(
          page
            .getByTestId('roster')
            .element()
            .contains(page.getByTestId('placement-notice').element()),
        ).toBe(false)
      }
      checkDock()
      const search = page.getByRole('searchbox', { name: '按姓名或学工号搜索' })
      await search.fill('none')
      await expect.element(page.getByText('没有符合条件的参评人员')).toBeVisible()
      expect(
        page.getByTestId('roster').element().querySelector('[data-slot="empty-icon"] svg'),
      ).not.toBeNull()
      checkDock()
      await search.fill('one')
      await expect.poll(() => rows().elements().length).toBe(1)
      const pager = page.getByTestId('roster-pager').element()
      expect(pager.getBoundingClientRect().height).toBeLessThanOrEqual(32)
      expect(
        pager.closest('[data-slot="card-foot"]')?.getBoundingClientRect().height ?? 44,
      ).toBeLessThanOrEqual(48)
      checkDock()
    } finally {
      await page.viewport(1280, 800)
    }
  })
  const SCHOOL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10'
  const GRADE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa11'
  const MAJOR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa12'
  const DEEP = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa13'
  const deepUnits = () =>
    Effect.succeed({
      units: [
        { id: SCHOOL, name: '示例大学', parentId: null },
        { id: COLLEGE, name: '计算机与软件学院', parentId: SCHOOL },
        { id: GRADE, name: '2023级', parentId: COLLEGE },
        { id: MAJOR, name: '计算机科学与技术', parentId: GRADE },
        { id: DEEP, name: '计算机科学与技术2023级1班', parentId: MAJOR },
      ],
      userTypes: [],
    })
  const deep = (n: number, over: Record<string, unknown> = {}) =>
    person(n, {
      anchorLineage: [DEEP, MAJOR, GRADE, COLLEGE, SCHOOL].map((nodeId) => ({
        nodeId,
        nodeTypeId: 'unit',
      })),
      ...over,
    })
  /** the waiting cell's own width, which is its column's */
  const waitingWidth = () =>
    page.getByTestId('participant-filings').first().element().parentElement!.getBoundingClientRect()
      .width
  it('says nothing waits with a dash a reader can hear in a compact column', async () => {
    await open({
      listRosterUnits: deepUnits,
      listParticipantAccounts: (request: Request) => pageOf(request, [deep(1), deep(2)]),
    })
    const quiet = page.getByTestId('participant-filings').first()
    await expect.element(quiet).toHaveAttribute('data-waiting', 'none')
    // the dash is drawn for the eye; a reader hears words in its place
    const dash = quiet.element().querySelector('[aria-hidden="true"]')!
    expect(dash).not.toBeNull()
    expect((quiet.element().textContent ?? '').replace(dash.textContent ?? '', '').trim()).not.toBe(
      '',
    )
    // At a narrow table width the same track is used whether or not a row is busy.
    expect(quiet.element().getBoundingClientRect().width).toBeGreaterThan(64)
  })

  it('keeps five waiting columns when turning from a quiet page to a busy one', async () => {
    await page.viewport(1920, 1000)
    try {
      await open(
        {
          listParticipantAccounts: (request: Request) =>
            pageOf(request, [
              ...EVERYONE.slice(0, 20),
              person(21, { filings: { ...NONE, inReview: 2 } }),
            ]),
        },
        undefined,
        1920 - 224,
      )
      const cells = () =>
        Array.from(
          page.getByTestId('participant-filings').first().element().querySelectorAll('[data-kind]'),
        )
      const positions = () =>
        cells().map(
          (cell) => cell.getBoundingClientRect().left + cell.getBoundingClientRect().width / 2,
        )
      await expect.element(rows().first()).toHaveAttribute('data-participant', id(1))
      expect(cells().map((cell) => cell.textContent)).toEqual(['—', '—', '—', '—', '—'])
      const before = positions()
      expect(new Set(before).size).toBe(5)
      await page.getByTestId('roster-pager').getByRole('button', { name: '2' }).click()
      await expect.element(rows().first()).toHaveAttribute('data-participant', id(21))
      expect(cells().map((cell) => cell.textContent)).toEqual(['2', '—', '—', '—', '—'])
      expect(positions()).toEqual(before)
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it.each([0, 112])('keeps the unit card inside a scrollport starting at %i px', async (offset) => {
    await page.viewport(1440, 900)
    try {
      await open({ listRosterUnits: deepUnits }, undefined, 1440 - 224, 'zh-CN', {}, offset)
      const card = page.getByTestId('roster-unit-tree')
      await expect.element(card).toBeVisible()
      const bottom = () => card.element().getBoundingClientRect().bottom
      await expect.poll(bottom).toBeCloseTo(884, 0)
      await expect.element(rows().first()).toBeVisible()
      const scroller = page.getByTestId('roster-page-scroll').element()
      scroller.scrollTop = 200
      await expect.poll(() => scroller.scrollTop).toBeGreaterThan(100)
      await expect
        .poll(() => card.element().getBoundingClientRect().top)
        .toBeCloseTo(offset + 12, 0)
      await expect.poll(bottom).toBeCloseTo(884, 0)
      const treeScroll = page.getByTestId('roster-unit-scroll').element()
      expect(treeScroll.getBoundingClientRect().bottom).toBeLessThanOrEqual(bottom() + 0.5)
      // The last branch remains reachable after the page has moved.
      await card.getByRole('button', { name: '计算机科学与技术2023级1班', exact: true }).click()
      await expect.poll(() => addressNow()).toContain(`list-unit=${DEEP}`)
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it.each([false, true])(
    'reserves the page footer after the tree and roster with organization warning %s',
    async (warning) => {
      await page.viewport(1440, 900)
      try {
        await open(
          {
            listRosterUnits: deepUnits,
            listParticipantPlacements: () =>
              Effect.succeed({
                items: [],
                nextCursor: null,
                changedTotal: warning ? 2 : 0,
                unavailableTotal: 0,
              }),
          },
          undefined,
          1440 - 224,
          'zh-CN',
          {},
          112,
        )
        await expect.element(rows().last()).toBeVisible()
        const card = page.getByTestId('roster').element()
        const tree = page.getByTestId('roster-unit-tree').element()
        const scroller = page.getByTestId('roster-page-scroll').element()
        if (warning) await expect.element(page.getByTestId('placement-notice')).toBeVisible()
        const end = () => {
          scroller.scrollTop = scroller.scrollHeight
          return scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop
        }
        await expect.poll(end).toBeLessThanOrEqual(1)
        // scrollTop rounds to physical pixels while row heights may end
        // on a half pixel, so compare the two visible edges to that precision.
        await expect
          .poll(() =>
            Math.abs(
              card.getBoundingClientRect().bottom -
                (warning
                  ? document
                      .querySelector('[data-slot="page-notice-space"]')!
                      .getBoundingClientRect().top - 12
                  : 884),
            ),
          )
          .toBeLessThanOrEqual(0.5)
        await expect
          .poll(() =>
            Math.abs(
              tree.getBoundingClientRect().bottom -
                (warning
                  ? document
                      .querySelector('[data-slot="page-notice-space"]')!
                      .getBoundingClientRect().top - 12
                  : 884),
            ),
          )
          .toBeLessThanOrEqual(0.5)
        const last = rows().last().element().getBoundingClientRect()
        const pager = page.getByTestId('roster-pager').element().getBoundingClientRect()
        expect(last.bottom).toBeLessThanOrEqual(pager.top)
        expect(pager.top - last.bottom).toBeLessThanOrEqual(24)
        expect(pager.bottom).toBeLessThanOrEqual(884)
        const placement = page.getByTestId('placement-notice')
        const checkNotice = () => {
          const notice = placement.element().getBoundingClientRect()
          const bounds = page
            .getByTestId('roster-heading')
            .element()
            .parentElement!.getBoundingClientRect()
          const space = document
            .querySelector('[data-slot="page-notice-space"]')!
            .getBoundingClientRect()
          expect(notice.left).toBeGreaterThanOrEqual(bounds.left)
          expect(notice.right).toBeLessThanOrEqual(bounds.right)
          expect(
            Math.abs(notice.left + notice.width / 2 - bounds.left - bounds.width / 2),
          ).toBeLessThan(1)
          expect(notice.top).toBeGreaterThanOrEqual(space.top)
          expect(notice.bottom).toBeLessThanOrEqual(space.bottom)
          expect(notice.top).toBeGreaterThan(
            page.getByTestId('roster-pager').element().getBoundingClientRect().bottom,
          )
        }
        if (warning) checkNotice()
        else {
          expect(document.querySelector('[data-slot="page-notice-space"]')).toBeNull()
          expect(card.getBoundingClientRect().bottom - pager.bottom).toBeLessThanOrEqual(16)
        }
        // The bottom row's menu and every page remain usable at the very end.
        await rows().last().getByTestId('participant-actions').click()
        await expect.element(page.getByTestId('participant-standing')).toBeVisible()
        await userEvent.keyboard('{Escape}')
        if (warning) {
          scroller.scrollTop = 0
          await page.getByTestId('roster-tree-toggle').click()
          await expect.element(page.getByTestId('roster-unit-tree')).not.toBeVisible()
          await expect.poll(end).toBeLessThanOrEqual(1)
          await expect
            .poll(() => {
              const notice = placement.element().getBoundingClientRect()
              const bounds = card.getBoundingClientRect()
              return Math.abs(notice.left + notice.width / 2 - bounds.left - bounds.width / 2)
            })
            .toBeLessThan(1)
          checkNotice()
        }
        await page.getByTestId('roster-pager').getByRole('button', { name: '3' }).click()
        await expect.element(rows().last()).toHaveAttribute('data-participant', id(45))
      } finally {
        await page.viewport(1280, 800)
      }
    },
  )

  it('offers the same scope, search and folding controls as the organization tree', async () => {
    const asked = vi.fn((request: Request) => pageOf(request))
    await open({ listRosterUnits: deepUnits, listParticipantAccounts: asked })
    const tree = page.getByTestId('roster-unit-tree')
    const chosen = tree.getByRole('button', { name: '计算机科学与技术2023级1班', exact: true })
    await expect.element(chosen).toBeVisible()
    await tree.getByRole('button', { name: '组织树选项' }).click()
    await page.getByTestId('roster-scope-self').click()
    await chosen.click()
    await expect.poll(() => asked.mock.calls.at(-1)![0].query?.['orgScope']).toBe('self')
    await tree.getByRole('button', { name: '组织树选项' }).click()
    await page.getByRole('menuitem', { name: '收起全部' }).click()
    await expect.element(chosen).not.toBeInTheDocument()
    await tree.getByRole('searchbox').fill('2023级1班')
    await expect.element(chosen).toBeVisible()
    await chosen.click()
    await expect.poll(() => addressNow()).not.toContain('list-unit=')
  })

  it('animates organization tree branches in both directions', async () => {
    await commands.emulateMedia({ reducedMotion: 'no-preference' })
    try {
      await open({ listRosterUnits: deepUnits })
      const tree = page.getByTestId('roster-unit-tree')
      const toggle = tree.getByRole('button', { name: '展开或收起 示例大学', exact: true })
      await expect.element(toggle).toBeVisible()
      const region = toggle
        .element()
        .closest('[data-slot="collapsible"]')!
        .querySelector<HTMLElement>('[data-slot="collapsible-content"]')!
      const fullHeight = region.getBoundingClientRect().height
      expect(fullHeight).toBeGreaterThan(100)
      for (const closing of [true, false]) {
        await toggle.click()
        const heightMotion = () =>
          region
            .getAnimations()
            .find((animation) =>
              (animation.effect as KeyframeEffect)
                .getKeyframes()
                .some((frame) => 'height' in frame),
            )
        await expect.poll(heightMotion).toBeDefined()
        const motion = heightMotion()!
        motion.pause()
        motion.currentTime = Number((motion.effect as KeyframeEffect).getTiming().duration) / 2
        const halfway = region.getBoundingClientRect().height
        expect(halfway).toBeGreaterThan(0)
        expect(halfway).toBeLessThan(fullHeight)
        expect(region.querySelector<HTMLElement>('[inert]') !== null).toBe(closing)
        motion.finish()
        await expect
          .poll(() => region.getBoundingClientRect().height)
          .toBeCloseTo(closing ? 0 : fullHeight, 2)
      }
    } finally {
      await commands.emulateMedia({ reducedMotion: 'reduce' })
    }
  })

  // The words for a missing number run past the number's column in English;
  // under the column's head a dash says it, and the words stay a hover and
  // a reader away rather than cut off at the column's edge.
  it('says a missing number with a dash that is never cut, the words a hover away', async () => {
    await page.viewport(1440, 900)
    await open(
      {
        listParticipantAccounts: (request: Request) =>
          pageOf(request, [person(1), person(2, { businessNo: null })]),
      },
      undefined,
      undefined,
      'en-US',
    )
    await expect.poll(() => rows().elements().length).toBe(2)
    const none = page.getByTestId('participant-no-number')
    await expect.element(none).toBeVisible()
    expect(none.elements()).toHaveLength(1)
    const cell = none.element().parentElement!
    // nothing of it runs past the column
    expect(cell.scrollWidth).toBeLessThanOrEqual(cell.clientWidth)
    // the eye gets a dash, a pointer and a reader the same words
    const dash = none.element().querySelector('[aria-hidden="true"]')!
    const heard = (none.element().textContent ?? '').replace(dash.textContent ?? '', '').trim()
    expect(heard).not.toBe('')
    expect(cell.getAttribute('title')).toBe(heard)
  })

  // too narrow for a column per kind, the kinds share one column as words
  it('widens the waiting column to at least the page’s longest answer', async () => {
    await open(
      {
        listParticipantAccounts: (request: Request) =>
          pageOf(request, [
            person(1, { filings: { ...NONE, inReview: 2, toSupplement: 1 } }),
            person(2),
          ]),
      },
      undefined,
      1000,
    )
    const busy = page.getByTestId('participant-filings').first()
    await expect.element(busy).toHaveAttribute('data-waiting', 'some')
    const counts = Array.from(busy.element().querySelectorAll('[data-filings-word]')).map((one) =>
      one.getBoundingClientRect(),
    )
    // the counts stand on one line, inside their cell
    expect(new Set(counts.map((one) => Math.round(one.top))).size).toBe(1)
    const cell = busy.element().parentElement!.getBoundingClientRect()
    expect(counts.at(-1)!.right).toBeLessThanOrEqual(cell.right + 0.5)
    expect(waitingWidth()).toBeGreaterThan(60)
  })

  // With the room for them, each kind of waiting stands in a column of its
  // own, its count under its head and nothing waiting a quiet dash.
  it.each([1440, 1920, 2560])(
    'distributes five waiting columns across the available room at %i',
    async (width) => {
      await page.viewport(width, 1000)
      try {
        await open(
          {
            listRosterUnits: deepUnits,
            listParticipantAccounts: (request: Request) =>
              pageOf(request, [
                deep(1),
                deep(2, { filings: { ...NONE, reconsidering: 1, inReview: 3, toRevise: 1 } }),
              ]),
          },
          undefined,
          width - 224,
        )
        const busy = page.getByTestId('participant-filings').nth(1)
        await expect.element(busy).toHaveAttribute('data-waiting', 'some')
        const kinds = Array.from(busy.element().querySelectorAll<HTMLElement>('[data-kind]'))
        expect(kinds.map((one) => [one.dataset['kind'], one.textContent])).toEqual([
          ['inReview', '3'],
          ['toSupplement', '—'],
          ['toRevise', '1'],
          ['reconsidering', '1'],
          ['blocked', '—'],
        ])
        const head = page.getByTestId('roster').element().firstElementChild!
        for (const [kind, words] of [
          ['inReview', '审核中'],
          ['toSupplement', '待补充'],
          ['toRevise', '待修改'],
          ['reconsidering', '申诉复查'],
          ['blocked', '无人可审'],
        ] as const) {
          const title = Array.from(head.querySelectorAll('span')).find(
            (one) => one.textContent === words,
          )!
          const above = title.getBoundingClientRect()
          const count = kinds.find((one) => one.dataset['kind'] === kind)!.getBoundingClientRect()
          expect(
            Math.abs(above.left + above.width / 2 - (count.left + count.width / 2)),
          ).toBeLessThan(1)
        }
        // a reader hears the counts as words
        expect(busy.element().textContent).toContain('审核中 3')
        const row = rows().nth(1).element()
        // The responsive facts wrapper is display:contents across a row.
        // Measure the cells it exposes to the grid, not that boxless wrapper.
        const who = rows()
          .nth(1)
          .getByTestId('participant-who')
          .element()
          .parentElement!.getBoundingClientRect()
        const waiting = busy.element().parentElement!.getBoundingClientRect()
        const total = rows()
          .nth(1)
          .getByTestId('participant-score')
          .element()
          .parentElement!.parentElement!.getBoundingClientRect()
        expect(who.width).toBeLessThanOrEqual(480)
        expect(waiting.left - who.right).toBeCloseTo(16, 1)
        expect(total.left - waiting.right).toBeCloseTo(16, 1)
        const tracks = getComputedStyle(busy.element())
          .gridTemplateColumns.split(' ')
          .map(Number.parseFloat)
        expect(tracks).toHaveLength(5)
        expect(Math.max(...tracks) - Math.min(...tracks)).toBeLessThan(1)
        expect(tracks.reduce((sum, track) => sum + track, 0)).toBeCloseTo(waiting.width, 1)
        expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth)
      } finally {
        await page.viewport(1280, 800)
      }
    },
  )

  // Beside the rail on a laptop or a tablet held sideways, the unit, the
  // search and the three choices share one row: the choices give a little
  // rather than the last of them dropping to a line of its own.
  it.each([1024, 1100])('keeps the toolbar on one row beside the rail at %i', async (width) => {
    await page.viewport(width, 800)
    try {
      // the column the rail and a scrollbar's gutter leave the page
      await open({}, undefined, width - 224 - 15)
      const controls = [
        page.getByTestId('roster-unit-switch'),
        page.getByRole('searchbox'),
        page.getByTestId('roster-status'),
        page.getByTestId('roster-waiting'),
        page.getByTestId('roster-sort'),
      ]
      for (const control of controls) await expect.element(control).toBeVisible()
      const tops = controls.map((one) => Math.round(one.element().getBoundingClientRect().top))
      expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(2)
      // and the unit it names is said whole
      const name = page.getByTestId('roster-unit-switch').element().querySelector('span')!
      expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth)
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it('names a row’s unit from its own end, folding the parents that do not fit', async () => {
    await open(
      {
        listRosterUnits: deepUnits,
        listParticipantAccounts: (request: Request) => pageOf(request, [deep(1)]),
      },
      undefined,
      1280 - 224 - 17,
    )
    const unit = page.getByTestId('participant-unit').first()
    const whole = '计算机与软件学院 / 2023级 / 计算机科学与技术 / 计算机科学与技术2023级1班'
    await expect.element(unit).toHaveAttribute('data-path', whole)
    // one hint for the whole of it, on the line itself, and none around it
    const path = unit.getByTestId('unit-path')
    await expect.element(path).toHaveAttribute('title', whole)
    expect(unit.element().hasAttribute('title')).toBe(false)
    await expect.element(path).toHaveAttribute('data-clipped', 'true')
    // the class is on the line; the college, first on the path, is what gave way
    const line = path.element().getBoundingClientRect()
    const onLine = (index: number) => {
      const step = path.element().querySelector(`[data-path-step="${index}"]`)!
      const box = step.getBoundingClientRect()
      return box.top < line.bottom - 1 && box.bottom > line.top + 1
    }
    expect(onLine(3)).toBe(true)
    expect(onLine(0)).toBe(false)
  })

  it('folds the unit tree away on request, and remembers that it did', async () => {
    await open()
    const tree = page.getByRole('button', { name: '软件学院', exact: true })
    await expect.element(tree).toBeVisible()
    await expect.element(page.getByTestId('split-handle')).toHaveAttribute('aria-valuenow', '312')
    const roster = page.getByTestId('roster').element()
    const beside = page.getByTestId('roster').element().getBoundingClientRect().width
    await page.getByRole('button', { name: '收起组织树' }).click()
    await expect.element(page.getByTestId('roster-unit-tree')).not.toBeVisible()
    expect(page.getByTestId('roster').element()).toBe(roster)
    expect(document.activeElement).toBe(page.getByTestId('roster-tree-toggle').element())
    // the list takes the room the tree gave up
    await expect
      .poll(() => page.getByTestId('roster').element().getBoundingClientRect().width)
      .toBeGreaterThan(beside + 150)
    const fold = page.getByTestId('roster-tree-toggle')
    await expect.element(fold).toHaveAttribute('data-open', 'false')
    await expect.element(fold).toHaveAttribute('aria-expanded', 'false')
    expect(
      JSON.parse(localStorage.getItem('qualy.ui') ?? '{}').values['assessment-roster-tree-folded'],
    ).toBe(true)
  })

  it('comes back to a folded tree folded, with the unit said in its place', async () => {
    await open(
      {},
      `/assessment/batches/${BATCH_ID}/results?list-unit=${COLLEGE}`,
      undefined,
      'zh-CN',
      { 'assessment-roster-tree-folded': true },
    )
    await expect
      .element(page.getByTestId('roster-tree-toggle'))
      .toHaveAttribute('data-unit', COLLEGE)
    expect(page.getByRole('button', { name: '软件学院', exact: true }).elements()).toHaveLength(0)
    await page.getByTestId('roster-tree-toggle').click()
    await expect.element(page.getByRole('button', { name: '软件学院', exact: true })).toBeVisible()
  })

  it('keeps each total against the row’s end, beside its menu', async () => {
    await open()
    const score = page.getByTestId('participant-score').first()
    await expect.element(score).toHaveAttribute('data-score', '80.00')
    // the total's seat, then the cell it stands in
    const cell = score.element().parentElement!.parentElement!
    expect(
      cell.getBoundingClientRect().right - score.element().getBoundingClientRect().right,
    ).toBeCloseTo(12, 1)
    const menu = rows().first().getByTestId('participant-actions').element().getBoundingClientRect()
    expect(menu.left - score.element().getBoundingClientRect().right).toBeGreaterThanOrEqual(28)
  })

  it('draws no count and no pages over a roster with nobody on it', async () => {
    await open({ listParticipantAccounts: (request: Request) => pageOf(request, []) })
    await expect.element(page.getByTestId('roster')).toBeVisible()
    expect(page.getByTestId('roster-total').elements()).toHaveLength(0)
    expect(page.getByTestId('roster-pager').elements()).toHaveLength(0)
  })

  it('leaves a phone row with nothing waiting without an empty fact', async () => {
    await page.viewport(390, 844)
    try {
      await open({
        listParticipantAccounts: (request: Request) =>
          pageOf(request, [person(1, { filings: { ...NONE, inReview: 1 } }), person(2)]),
      })
      await expect.element(rows().nth(1)).toBeVisible()
      expect(rows().nth(1).getByTestId('participant-filings').elements()).toHaveLength(0)
      await expect
        .element(rows().first().getByTestId('participant-filings'))
        .toHaveAttribute('data-waiting', 'some')
    } finally {
      await page.viewport(1280, 800)
    }
  })
})

// Some question's review steps can find somebody on the roster nowhere - they
// sit under no unit a step asks for - so they cannot file it. Nothing about
// the roster or the questions is refused for it (§32.93). Global warnings
// belong to project configuration; admission outcomes still say what the
// write just did and open the questions and people behind it on request.
describe('people the review steps find nowhere', () => {
  const QUESTION = '55555555-5555-4555-8555-555555555555'
  const alerts = (cannotSubmit: number) => () =>
    Effect.succeed({
      groups: [],
      blocked: { groupPage: 1, groupTotal: 0, pageSize: 20, waiting: 0, units: 0 },
      unreachable: {
        routes:
          cannotSubmit === 0
            ? []
            : [
                {
                  itemId: QUESTION,
                  itemTitle: '班级荣誉',
                  route: 'normal' as const,
                  participants: cannotSubmit,
                  levelNames: ['班级'],
                },
                {
                  itemId: '66666666-6666-4666-8666-666666666666',
                  itemTitle: '申诉走复核',
                  route: 'escalation' as const,
                  participants: 1,
                  levelNames: ['学院'],
                },
              ],
        cannotSubmit,
        cannotAppeal: cannotSubmit === 0 ? 0 : 1,
      },
    })
  const unreachable = vi.fn((request: Request) => {
    const at = Number(request.query?.['page'] ?? 1)
    return Effect.succeed({
      items: Array.from({ length: at === 1 ? 10 : 2 }, (_, index) => ({
        participantId: id((at - 1) * 10 + index + 1),
        userId: `u-${index}`,
        displayName: `参评人${(at - 1) * 10 + index + 1}`,
        businessNo: `2023${String(index).padStart(4, '0')}`,
        unitPath: ['示例大学', '软件学院'],
      })),
      total: 12,
      page: at,
      pageSize: 10,
    })
  })
  const admission = {
    listParticipantCandidates: () =>
      Effect.succeed({
        items: [
          {
            userId: 'u-new',
            displayName: '新同学',
            businessNo: '20230099',
            userTypeName: '学生',
            roster: null,
          },
        ],
        total: 1,
        page: 1,
        pageSize: 20,
      }),
    addParticipants: () =>
      Effect.succeed({ added: 1, skipped: 0, cannotSubmit: 1, systemAccounts: 0 }),
  }
  const reviewAdmission = async () => {
    await page.getByRole('button', { name: '添加人员' }).click()
    await page.getByRole('checkbox', { name: '新同学' }).click()
    await page.getByRole('button', { name: '添加 1 人' }).click()
    await page.getByTestId('admission-outcome').getByRole('button', { name: '查看' }).click()
  }

  it('reads the questions and people only when an admission outcome opens them', async () => {
    const asked = vi.fn(alerts(12))
    await open({ ...admission, reviewAlerts: asked, listUnreachableParticipants: unreachable })
    await expect.element(rows().first()).toBeVisible()
    expect(asked).not.toHaveBeenCalled()
    await reviewAdmission()
    const dialog = page.getByTestId('unreachable-dialog')
    await expect.element(dialog).toBeVisible()
    // the questions people cannot file; an appeal's route is another matter
    const questions = dialog.getByTestId('unreachable-question')
    await expect.element(questions).toHaveAttribute('data-item', QUESTION)
    expect(questions.elements()).toHaveLength(1)
    // whom, a page at a time, beside the question that is open
    await expect.element(questions).toHaveAttribute('data-chosen', 'true')
    const people = dialog.getByTestId('unreachable-people')
    await expect.element(people).toHaveAttribute('data-total', '12')
    expect(unreachable.mock.calls.at(-1)![0].query).toMatchObject({
      itemId: QUESTION,
      route: 'normal',
      page: '1',
    })
    await dialog.getByTestId('unreachable-pager').getByRole('button', { name: '2' }).click()
    await expect.poll(() => unreachable.mock.calls.at(-1)![0].query?.['page']).toBe('2')
    // a person opens on a press, and the dialog goes with the list
    await dialog.getByRole('button', { name: /参评人11/ }).click()
    await expect.poll(() => addressNow()).toContain(`participant=${id(11)}`)
    await expect.element(dialog).not.toBeInTheDocument()
  })

  it.each([0, 12])(
    'does not read or repeat a global warning for %i unfileable people',
    async (count) => {
      const asked = vi.fn(alerts(count))
      await open({ reviewAlerts: asked })
      await expect.element(rows().first()).toBeVisible()
      expect(asked).not.toHaveBeenCalled()
      expect(page.getByTestId('unreachable-notice').elements()).toHaveLength(0)
      expect(document.querySelector('[data-slot="page-notice-space"]')).toBeNull()
    },
  )

  it('keeps roster warnings in the shared bottom stack without redundant tooltips', async () => {
    const moved = () =>
      Effect.succeed({ items: [], nextCursor: null, changedTotal: 2, unavailableTotal: 0 })
    for (const [wide, high] of [
      [1280, 800],
      [390, 844],
    ] as const) {
      await page.viewport(wide, high)
      const { unmount } = await open({
        reviewAlerts: alerts(12),
        listParticipantPlacements: moved,
      })
      const box = page.getByTestId('page-notices')
      await expect.element(box.getByTestId('placement-notice')).toBeVisible()
      const placed = box.getByTestId('placement-notice').element().getBoundingClientRect()
      expect(page.getByTestId('unreachable-notice').elements()).toHaveLength(0)
      expect(placed.bottom).toBeLessThan(high)
      expect(placed.left).toBeGreaterThanOrEqual(0)
      expect(placed.right).toBeLessThanOrEqual(wide)
      expect(getComputedStyle(box.element().parentElement!).position).toBe('sticky')
      const heading = page.getByTestId('roster-heading')
      expect(heading.element().contains(box.element())).toBe(false)
      expect(box.element().querySelector('[title]')).toBeNull()
      const notice = box.getByTestId('placement-notice')
      expect(notice.element().tagName).toBe('BUTTON')
      expect(notice.element().getAttribute('aria-label')).not.toBe('')
      expect(placed.width).toBeGreaterThanOrEqual(32)
      await notice.click()
      await expect.element(page.getByTestId('placement-dialog')).toBeVisible()
      await unmount()
    }
    await page.viewport(1280, 800)
  })

  it.each([
    [1440, 'zh-CN'],
    [1440, 'en-US'],
    [390, 'zh-CN'],
    [390, 'en-US'],
  ] as const)(
    'does not shift the roster when notices arrive at %i px in %s',
    async (width, locale) => {
      await page.viewport(width, 900)
      try {
        let release = () => {}
        const held = new Promise<void>((resolve) => {
          release = resolve
        })
        await open(
          {
            listParticipantPlacements: () =>
              Effect.promise(() => held).pipe(
                Effect.as({
                  items: [],
                  nextCursor: null,
                  changedTotal: 12,
                  unavailableTotal: 0,
                }),
              ),
          },
          undefined,
          width === 1440 ? 1440 - 224 : undefined,
          locale,
        )
        await expect.element(rows().first()).toBeVisible()
        // measured where the roster comes to rest, not mid entrance
        const roster = page.getByTestId('roster').element()
        await expect.poll(() => atRest(roster)).toBe(true)
        const top = roster.getBoundingClientRect().top
        const height = page.getByTestId('roster-heading').element().getBoundingClientRect().height
        release()
        await expect.element(page.getByTestId('placement-notice')).toBeVisible()
        expect(page.getByTestId('roster').element().getBoundingClientRect().top).toBe(top)
        expect(page.getByTestId('roster-heading').element().getBoundingClientRect().height).toBe(
          height,
        )
        const heading = page.getByTestId('roster-heading').element()
        expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth + 1)
      } finally {
        await page.viewport(1280, 800)
      }
    },
  )

  // Only an open admission detail observes the global reading. Live events
  // keep it fresh but must never start a background request on the roster.
  it('refreshes open admission details after a question change and a reconnect', async () => {
    const said = { wake: (_kind: string) => {} }
    const watchBatch = () =>
      Effect.succeed(
        Stream.callback<{ kind: string }>((queue) =>
          Effect.sync(() => {
            said.wake = (kind) => void Queue.offerUnsafe(queue, { kind })
          }),
        ),
      )
    const held = { count: 12 }
    const asked = vi.fn(() => alerts(held.count)())
    await open({
      ...admission,
      watchBatch,
      reviewAlerts: asked,
      listUnreachableParticipants: unreachable,
    })
    await expect.element(rows().first()).toBeVisible()
    said.wake('item-changed')
    said.wake('sync')
    await new Promise((settle) => setTimeout(settle, 500))
    expect(asked).not.toHaveBeenCalled()
    await reviewAdmission()
    const question = page.getByTestId('unreachable-question').first()
    await expect.element(question).toHaveAttribute('data-count', '12')
    held.count = 3
    said.wake('item-changed')
    await expect.element(question).toHaveAttribute('data-count', '3')
    // a line that opens again finds a count read a while before
    held.count = 5
    await new Promise((settle) => setTimeout(settle, 2_300))
    said.wake('sync')
    await expect.element(question).toHaveAttribute('data-count', '5')
  })

  it('asks nothing of a reader who only re-determines', async () => {
    const asked = vi.fn(alerts(3))
    await open({
      reviewAlerts: asked,
      getBatch: () =>
        Effect.succeed({
          batch: batch({
            manageable: false,
            capabilities: {
              personal: false,
              review: false,
              record: false,
              manage: false,
              redetermine: true,
              readAll: false,
            },
          }),
        }),
    })
    await expect.element(rows().first()).toBeVisible()
    expect(asked).not.toHaveBeenCalled()
    expect(page.getByTestId('unreachable-notice').elements()).toHaveLength(0)
  })

  it('does not read or show roster warnings for an archived batch', async () => {
    const asked = vi.fn(alerts(3))
    const placements = vi.fn(() =>
      Effect.succeed({ items: [], nextCursor: null, changedTotal: 2, unavailableTotal: 0 }),
    )
    await open({
      reviewAlerts: asked,
      listParticipantPlacements: placements,
      getBatch: () => Effect.succeed({ batch: batch({ status: 'archived' }) }),
    })
    await expect.element(rows().first()).toBeVisible()
    expect(asked).not.toHaveBeenCalled()
    expect(placements).not.toHaveBeenCalled()
    expect(page.getByTestId('page-notices').elements()).toHaveLength(0)
  })

  it('keeps the add dialog open to say what the people added leave the roster with', async () => {
    await open({
      reviewAlerts: alerts(1),
      listUnreachableParticipants: unreachable,
      listParticipantCandidates: () =>
        Effect.succeed({
          items: [
            {
              userId: 'u-system',
              displayName: '系统管理员',
              businessNo: null,
              userTypeName: '系统账户',
              roster: null,
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
        }),
      addParticipants: () =>
        Effect.succeed({ added: 1, skipped: 0, cannotSubmit: 1, systemAccounts: 1 }),
    })
    await page.getByRole('button', { name: '添加人员' }).click()
    await page.getByRole('checkbox', { name: '系统管理员' }).click()
    await page.getByRole('button', { name: '添加 1 人' }).click()
    const outcome = page.getByTestId('admission-outcome')
    await expect.element(outcome).toHaveAttribute('data-added', '1')
    await expect.element(outcome).toHaveAttribute('data-cannot-submit', '1')
    await expect.element(outcome).toHaveAttribute('data-system-accounts', '1')
    // the way on is the questions and the people concerned
    await outcome.getByRole('button', { name: '查看' }).click()
    await expect.element(page.getByTestId('unreachable-dialog')).toBeVisible()
    expect(page.getByTestId('admission-outcome').elements()).toHaveLength(0)
  })

  it('warns before an import what it would leave the roster with, and says it after', async () => {
    const imported = vi.fn(() => Effect.succeed({ added: 7, cannotSubmit: 2, systemAccounts: 0 }))
    await open({
      previewImport: () => Effect.succeed({ candidates: 7, cannotSubmit: 2, systemAccounts: 1 }),
      importParticipants: imported,
    })
    await page.getByRole('button', { name: '从组织导入' }).click()
    await page.getByTestId('import-units').getByRole('checkbox', { name: '软件学院' }).click()
    await page.getByRole('checkbox', { name: '学生' }).click()
    const warnings = page.getByTestId('import-warnings')
    await expect.element(warnings).toHaveAttribute('data-cannot-submit', '2')
    await expect.element(warnings).toHaveAttribute('data-system-accounts', '1')
    // said, and the import goes ahead all the same
    await page.getByRole('button', { name: '导入' }).click()
    await expect.poll(() => imported.mock.calls.length).toBe(1)
    const outcome = page.getByTestId('admission-outcome')
    await expect.element(outcome).toHaveAttribute('data-cannot-submit', '2')
    await page.getByRole('button', { name: '完成' }).click()
    await expect.element(outcome).not.toBeInTheDocument()
  })

  // On a short phone the choices scroll; what the import would leave the
  // roster with stays at the foot beside the button that does it, where it
  // is read before anybody presses it.
  it('keeps the warnings beside the import button however the choices scroll', async () => {
    await page.viewport(375, 640)
    try {
      await open({
        previewImport: () => Effect.succeed({ candidates: 7, cannotSubmit: 2, systemAccounts: 1 }),
      })
      await page.getByRole('button', { name: '从组织导入' }).click()
      await page.getByTestId('import-units').getByRole('checkbox', { name: '软件学院' }).click()
      await page.getByRole('checkbox', { name: '学生' }).click()
      const warnings = page.getByTestId('import-warnings')
      await expect.element(warnings).toHaveAttribute('data-cannot-submit', '2')
      const foot = warnings.element().closest('[data-slot="dialog-footer"]')
      expect(foot).not.toBeNull()
      expect(foot!.contains(page.getByRole('button', { name: '导入' }).element())).toBe(true)
      expect(warnings.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
        window.innerHeight,
      )
    } finally {
      await page.viewport(1280, 800)
    }
  })
})

// Compare the streamed outline with the populated screen, not a second
// handwritten copy of its CSS. The shell supplies a size container before
// hydration; no fallback is allowed to measure the window to find its foot.
describe('roster first-paint geometry', () => {
  it.each([
    [1440, 900, 224, {}],
    [1440, 900, 224, { 'assessment-roster-tree-width': 264 }],
    [1440, 900, 52, { 'assessment-roster-tree-folded': true }],
    [1180, 820, 224, {}],
    [390, 844, 0, {}],
    [375, 640, 0, {}],
  ] as const)(
    'keeps the real roster measure at %i × %i (rail %i, preferences %j)',
    async (width, height, rail, preferences) => {
      await page.viewport(width, height)
      try {
        const loaded = await open(
          {
            listParticipantAccounts: (request: Request) =>
              pageOf(
                request,
                EVERYONE.map((one) => ({
                  ...one,
                  filings: { ...NONE, inReview: 2 },
                })),
              ),
          },
          undefined,
          width - rail,
          'zh-CN',
          preferences,
          112,
        )
        await expect.element(rows().first()).toBeVisible()
        await expect
          .element(page.getByTestId('participant-score').first())
          .toHaveAttribute('data-score-state', 'scored')
        const realRow = rows().first().element().getBoundingClientRect()
        const realCard = page.getByTestId('roster').element().getBoundingClientRect()
        const realHeading = page.getByTestId('roster-heading').element().getBoundingClientRect()
        const realTree =
          width >= 1280 && !('assessment-roster-tree-folded' in preferences)
            ? page.getByTestId('roster-unit-tree').element().getBoundingClientRect()
            : null
        await loaded.unmount()
        await renderScreen({
          layoutPreferences: preferences,
          client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
          children: (
            <div
              style={{
                width: width - rail,
                height: '100dvh',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <div style={{ height: 112, flexShrink: 0 }} />
              <div
                data-testid="skeleton-scroll"
                style={{ flex: 1, minHeight: 0, containerType: 'size', overflowY: 'auto' }}
              >
                <ParticipantRosterSkeleton />
              </div>
            </div>
          ),
        })
        await expect.element(page.getByTestId('roster-pending')).toBeVisible()
        const pending = page.getByTestId('roster-pending').element()
        const card = page.getByTestId('roster-skeleton').element().getBoundingClientRect()
        const first = page
          .getByTestId('roster-skeleton-row')
          .first()
          .element()
          .getBoundingClientRect()
        const heading = pending.querySelector('header')!.getBoundingClientRect()
        expect(Math.abs(heading.height - realHeading.height)).toBeLessThanOrEqual(1)
        expect(Math.abs(card.left - realCard.left)).toBeLessThanOrEqual(1)
        expect(Math.abs(card.width - realCard.width)).toBeLessThanOrEqual(1)
        expect(Math.abs(card.top - realCard.top)).toBeLessThanOrEqual(1)
        expect(Math.abs(first.height - realRow.height)).toBeLessThanOrEqual(2)
        expect(Math.abs(first.top - realRow.top)).toBeLessThanOrEqual(1)
        const scroll = page.getByTestId('skeleton-scroll').element()
        expect(
          Math.abs(card.bottom - (scroll.getBoundingClientRect().bottom - 16)),
        ).toBeLessThanOrEqual(1)
        expect(scroll.scrollHeight - scroll.clientHeight).toBeLessThanOrEqual(1)
        expect(scroll.scrollWidth - scroll.clientWidth).toBeLessThanOrEqual(1)
        if (realTree) {
          const tree = page.getByTestId('roster-skeleton-tree').element().getBoundingClientRect()
          expect(Math.abs(tree.left - realTree.left)).toBeLessThanOrEqual(1)
          expect(Math.abs(tree.width - realTree.width)).toBeLessThanOrEqual(1)
          expect(Math.abs(tree.bottom - card.bottom)).toBeLessThanOrEqual(1)
        } else await expect.element(page.getByTestId('roster-skeleton-tree')).not.toBeVisible()
        expect(pending.querySelector('button, input, select, a[href]')).toBeNull()
        // The same mounted fallback grows with the available room, without
        // adding rows, changing data or waiting for a measured layout pass.
        const rowCount = pending.querySelectorAll('[data-testid="roster-skeleton-row"]').length
        await page.viewport(width, height + 160)
        const taller = page.getByTestId('roster-skeleton').element().getBoundingClientRect()
        expect(Math.abs(taller.bottom - card.bottom - 160)).toBeLessThanOrEqual(1)
        expect(pending.querySelectorAll('[data-testid="roster-skeleton-row"]').length).toBe(
          rowCount,
        )
      } finally {
        await page.viewport(1280, 800)
      }
    },
  )
})
