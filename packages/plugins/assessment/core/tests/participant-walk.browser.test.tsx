import { Effect, Queue, Stream } from 'effect'
import { useEffect } from 'react'
import { Route, Routes, useNavigate } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import WorkspaceShell from '@qualy/plugin-layout-default/client/WorkspaceShell'
import ParticipantResultsPage from '../src/client/result/ParticipantResultsPage.tsx'
import {
  account,
  batch,
  BATCH_ID,
  ENTRY_ID,
  item,
  ITEM_ID,
  PAGES,
  participant,
  PARTICIPANT_ID,
  type Request,
} from './support/people-pages.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// Going from one person to the next with the list beside the open account.

/**
 * The browser's own back and forward, which a modal question on the page
 * does not hold: the router's history, stepped from outside the screen.
 */
const travel = { go: (_delta: number) => {} }
function Travel() {
  const navigate = useNavigate()
  useEffect(() => {
    travel.go = (delta) => void navigate(delta)
  }, [navigate])
  return null
}

// Opened, a person stands among the people either side of them: the list
// the reader came from, under the facts in the column, with them in its
// middle and the next one a press away. It searches the same list the list
// page does, and the keys over it step along the same rows.
describe('the list beside an open account', () => {
  const personId = (n: number) => `22222222-2222-4222-8222-${String(n).padStart(12, '0')}`
  const NONE_WAITING = { inReview: 0, toSupplement: 0, reconsidering: 0, toRevise: 0, blocked: 0 }
  const PEOPLE = Array.from({ length: 45 }, (_, index) =>
    participant({
      id: personId(index + 1),
      displayName: `参评人${String(index + 1).padStart(2, '0')}`,
      businessNo: `2023${String(100_000 + index + 1)}`,
    }),
  )
  /**
   * The roster as the server pages it, searched and located the way it is.
   * Asked for everybody with something waiting, it leaves out whoever the
   * test has since dealt with.
   */
  const paged =
    (
      asked: Request[],
      dealtWith: ReadonlySet<string> = new Set(),
      people: readonly ReturnType<typeof participant>[] = PEOPLE,
    ) =>
    (request: Request) => {
      asked.push(request)
      const words = request.query?.['q'] ?? ''
      const waiting = request.query?.['attention'] !== undefined
      const standing = request.query?.['status']
      const matched = people.filter(
        (one) =>
          (words === '' || one.displayName.includes(words) || one.businessNo.includes(words)) &&
          (standing === undefined || one.status === standing) &&
          !(waiting && dealtWith.has(one.id)),
      )
      const size = Number(request.query?.['limit'] ?? 20)
      const last = Math.max(1, Math.ceil(matched.length / size))
      let at = Math.min(Math.max(1, Number(request.query?.['page'] ?? 1)), last)
      const around = matched.findIndex((one) => one.id === request.query?.['around'])
      if (around >= 0) at = Math.floor(around / size) + 1
      return Effect.succeed({
        items: matched
          .slice((at - 1) * size, at * size)
          .map((one) => ({ ...one, filings: waiting ? ONE_IN_REVIEW : NONE_WAITING })),
        total: matched.length,
        page: at,
        pageSize: size,
      })
    }
  const ONE_IN_REVIEW = { ...NONE_WAITING, inReview: 1 }
  const rail = [
    {
      id: 'assessment/batch-results/rail',
      label: '参评名单',
      target: {
        kind: 'page',
        pageId: 'assessment/batch-results',
        path: '/assessment/batches/:batchId/results',
      },
      order: 10,
    },
  ]
  const shelled = (
    route: string,
    stubs: Record<string, unknown> = {},
    {
      dealtWith = new Set<string>(),
      people = PEOPLE,
      locale = 'zh-CN',
    }: {
      dealtWith?: ReadonlySet<string>
      people?: readonly ReturnType<typeof participant>[]
      locale?: 'zh-CN' | 'en-US'
    } = {},
  ) => {
    const asked: Request[] = []
    const rendered = renderScreen({
      locale,
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: PAGES,
              collections: {
                'app-shell/navigation-groups': [],
                'app-shell/navigation-primary': [],
                'workspace-shell/navigation': rail,
              },
            }),
        },
        assessment: {
          getBatch: () => Effect.succeed({ batch }),
          listParticipantAccounts: paged(asked, dealtWith, people),
          listParticipantScores: () => Effect.succeed({ scores: [] }),
          // the reader's own desk, which a decided round is read again for
          getMyOverview: () => Effect.never,
          listScopeOptions: () => Effect.succeed({ nodes: [] }),
          listParticipantCandidates: () =>
            Effect.succeed({ items: [], total: 0, page: 1, pageSize: 20 }),
          previewImport: () => Effect.succeed({ candidates: 0 }),
          listParticipantPlacements: () =>
            Effect.succeed({ items: [], nextCursor: null, changedTotal: 0, unavailableTotal: 0 }),
          reviewAlerts: () =>
            Effect.succeed({
              groups: [],
              blocked: { groupPage: 1, groupTotal: 0, pageSize: 20, waiting: 0, units: 0 },
              unreachable: { routes: [], cannotSubmit: 0, cannotAppeal: 0 },
            }),
          getParticipant: (request: Request) =>
            Effect.succeed({
              participant:
                PEOPLE.find((one) => one.id === request.params?.['participantId']) ?? PEOPLE[0],
              claims: true,
            }),
          getParticipantResult: () => Effect.succeed(account),
          listRosterUnits: () => Effect.succeed({ units: [] }),
          listUserTypeOptions: () => Effect.succeed({ userTypes: [] }),
          // the rest of the reader's desk, which a wake-up about the queue reads again
          listReviewQueue: () => Effect.succeed({ items: [] }),
          getReviewDesk: () => Effect.fail(apiError('SERVICE_UNAVAILABLE')),
          listAwaitingSupplements: () => Effect.fail(apiError('SERVICE_UNAVAILABLE')),
          listReviewActs: () => Effect.fail(apiError('SERVICE_UNAVAILABLE')),
          listParticipantEntries: () =>
            Effect.succeed({ participantId: PARTICIPANT_ID, entries: [], nextCursor: null }),
          listItems: () => Effect.succeed({ items: [item], version: 1 }),
          listScoreGroups: () => Effect.succeed({ groups: [], version: 1 }),
          ...stubs,
        },
      }),
      route,
      children: (
        <>
          <Travel />
          <Routes>
            <Route element={<WorkspaceShell />}>
              <Route
                path="/assessment/batches/:batchId/results"
                element={<ParticipantResultsPage />}
              />
            </Route>
          </Routes>
        </>
      ),
    })
    return { asked, rendered }
  }
  /** the round's line, saying only what the test tells it to */
  const line = () => {
    const said = { wake: (_kind: string) => {} }
    const watchBatch = vi.fn(() =>
      Effect.succeed(
        Stream.callback<{ kind: string }>((queue) =>
          Effect.sync(() => {
            said.wake = (kind) => void Queue.offerUnsafe(queue, { kind })
          }),
        ),
      ),
    )
    return { said, watchBatch }
  }
  const at = (n: number, rest = '') =>
    `/assessment/batches/${BATCH_ID}/results?participant=${personId(n)}${rest}`
  const current = () =>
    document.querySelector<HTMLElement>('[data-testid="roster-walk-row"][aria-current="true"]')
  /** how far the open person's row stands from the middle of the list's window */
  const offCentre = () => {
    const scroller = document.querySelector('[data-testid="roster-walk-scroller"]')!
    const box = scroller.getBoundingClientRect()
    const row = current()!.getBoundingClientRect()
    return Math.abs(row.top + row.height / 2 - (box.top + box.height / 2))
  }
  const rowHeight = () => current()!.getBoundingClientRect().height

  it('stands the list under the facts in the column, the open person in its middle', async () => {
    await page.viewport(1280, 800)
    await shelled(at(23, '&list-page=2')).rendered
    const column = page.getByTestId('participant-column')
    const list = column.getByTestId('roster-walk')
    await expect.element(list).toHaveAttribute('data-total', '45')
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(23))
    // under the two halves, in the same column
    const halves = column.getByTestId('participant-tab-score').element().getBoundingClientRect()
    expect(list.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(halves.bottom)
    await expect.poll(offCentre).toBeLessThanOrEqual(rowHeight())
    // named, so a reader moving by landmarks finds it
    await expect.element(column.getByRole('navigation', { name: '参评名单' })).toBeInTheDocument()
  })

  it('keeps room for a handful of rows on a short window, the column scrolling whole', async () => {
    await page.viewport(1280, 640)
    try {
      await shelled(at(23, '&list-page=2')).rendered
      await expect.poll(() => current()?.dataset['participant']).toBe(personId(23))
      const scroller = page.getByTestId('roster-walk-scroller').element()
      const halves = page.getByTestId('participant-tab-score').element().getBoundingClientRect()
      expect(scroller.getBoundingClientRect().top).toBeGreaterThanOrEqual(halves.bottom)
      const list = page.getByTestId('roster-walk').element().getBoundingClientRect()
      expect(list.height).toBeGreaterThanOrEqual(239)
      // what scrolls is the column's own scroll area
      const seat = page
        .getByTestId('participant-column')
        .element()
        .querySelector('[data-slot="scroll-area-viewport"]')!
      expect(seat.scrollHeight).toBeGreaterThan(seat.clientHeight)
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it('keeps the current account intact until the next person has their claims', async () => {
    await page.viewport(1280, 800)
    let release!: () => void
    const delayed = new Promise<void>((resolve) => {
      release = resolve
    })
    const readResult = vi.fn((_request: Request) => Effect.succeed(account))
    try {
      await shelled(at(23, '&list-page=2'), {
        getParticipantResult: readResult,
        listParticipantEntries: (request: Request) =>
          Effect.promise(async () => {
            const id = request.params?.['participantId']
            if (id === personId(24)) await delayed
            return { participantId: id, entries: [], nextCursor: null }
          }),
      }).rendered
      await expect.element(page.getByTestId('entries-workspace')).toBeVisible()
      const work = page.getByTestId('entries-workspace').element()
      const next = page.getByTestId('roster-walk-row').filter({ hasText: '参评人24' })
      await next.click()
      await expect.element(next).toHaveAttribute('aria-busy', 'true')
      expect(current()?.dataset['participant']).toBe(personId(23))
      expect(page.getByTestId('entries-workspace').element()).toBe(work)
      expect(page.getByTestId('participant-column').element().getAttribute('aria-label')).toBe(
        '参评人23',
      )
      expect(addressNow()).toContain(`participant=${personId(23)}`)
      release()
      await expect.poll(() => current()?.dataset['participant']).toBe(personId(24))
      await expect.element(page.getByTestId('entries-workspace')).toBeVisible()
      expect(page.getByTestId('participant-column').element().getAttribute('aria-label')).toBe(
        '参评人24',
      )
      expect(
        readResult.mock.calls.filter(
          ([request]) => request.params?.['participantId'] === personId(24),
        ),
      ).toHaveLength(1)
    } finally {
      release()
    }
  })

  it('lets a newer choice win over a late previous account', async () => {
    await page.viewport(1280, 800)
    let release!: () => void
    let answered = false
    const delayed = new Promise<void>((resolve) => {
      release = resolve
    })
    try {
      await shelled(at(23, '&list-page=2'), {
        getParticipantResult: (request: Request) =>
          Effect.promise(async () => {
            if (request.params?.['participantId'] === personId(24)) {
              await delayed
              answered = true
            }
            return account
          }),
      }).rendered
      await expect.element(page.getByTestId('entries-workspace')).toBeVisible()
      const slow = page.getByTestId('roster-walk-row').filter({ hasText: '参评人24' })
      await slow.click()
      await expect.element(slow).toHaveAttribute('aria-busy', 'true')
      await page.getByTestId('roster-walk-row').filter({ hasText: '参评人25' }).click()
      await expect.poll(() => current()?.dataset['participant']).toBe(personId(25))
      release()
      await expect.poll(() => answered).toBe(true)
      expect(current()?.dataset['participant']).toBe(personId(25))
      expect(addressNow()).toContain(`participant=${personId(25)}`)
    } finally {
      release()
    }
  })

  it('does not revive a cancelled selection when history returns to its original address', async () => {
    await page.viewport(1280, 800)
    let release!: () => void
    let answered = false
    const delayed = new Promise<void>((resolve) => {
      release = resolve
    })
    try {
      await shelled(at(23, '&list-page=2'), {
        getParticipantResult: (request: Request) =>
          Effect.promise(async () => {
            if (request.params?.['participantId'] === personId(25)) {
              await delayed
              answered = true
            }
            return account
          }),
      }).rendered
      await expect.element(page.getByTestId('entries-workspace')).toBeVisible()
      await page.getByTestId('roster-walk-row').filter({ hasText: '参评人24' }).click()
      await expect.poll(() => current()?.dataset['participant']).toBe(personId(24))
      const slow = page.getByTestId('roster-walk-row').filter({ hasText: '参评人25' })
      await slow.click()
      await expect.element(slow).toHaveAttribute('aria-busy', 'true')
      travel.go(-1)
      await expect.poll(() => current()?.dataset['participant']).toBe(personId(23))
      travel.go(1)
      await expect.poll(() => current()?.dataset['participant']).toBe(personId(24))
      release()
      await expect.poll(() => answered).toBe(true)
      expect(current()?.dataset['participant']).toBe(personId(24))
      expect(addressNow()).toContain(`participant=${personId(24)}`)
    } finally {
      release()
    }
  })

  it('follows the next person to the middle, the column and its focus staying put', async () => {
    await page.viewport(1280, 800)
    await shelled(at(18, '&list-page=1')).rendered
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(18))
    const panel = page.getByTestId('participant-panel').element()
    const scroller = page.getByTestId('roster-walk-scroller').element()
    const before = scroller.scrollTop
    const next = page.getByRole('button', { name: '下一位' })
    await next.click()
    await next.click()
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(20))
    await expect.poll(offCentre).toBeLessThanOrEqual(rowHeight())
    expect(scroller.scrollTop).toBeGreaterThan(before)
    // the same column, not one drawn again: the key pressed keeps the focus
    expect(page.getByTestId('participant-panel').element()).toBe(panel)
    expect(document.activeElement).toBe(next.element())
    // and across a page's edge, the list's page moves with them
    await next.click()
    await next.click()
    await expect.poll(() => addressNow()).toContain(`participant=${personId(22)}`)
    expect(addressNow()).toContain('list-page=2')
    await expect.poll(offCentre).toBeLessThanOrEqual(rowHeight())
  })

  it('opens somebody from the list, keeping the half and the question read', async () => {
    await page.viewport(1440, 900)
    await shelled(at(23, `&list-page=2&view=score&open=${ITEM_ID}&entry=${ENTRY_ID}`)).rendered
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(23))
    await page
      .getByTestId('roster-walk')
      .getByRole('button', { name: /参评人25/ })
      .click()
    await expect.poll(() => addressNow()).toContain(`participant=${personId(25)}`)
    const address = addressNow()
    expect(address).toContain('view=score')
    expect(address).toContain(`open=${ITEM_ID}`)
    expect(address).not.toContain('entry=')
    expect(address).toContain('list-page=2')
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(25))
  })

  it('finds the page of somebody the address does not place, and moves the list there', async () => {
    await page.viewport(1280, 800)
    const { asked, rendered } = shelled(at(44))
    await rendered
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(44))
    expect(asked.some((one) => one.query?.['around'] === personId(44))).toBe(true)
    await expect.poll(() => addressNow()).toContain('list-page=3')
    await expect
      .element(page.getByTestId('roster-neighbors'))
      .toHaveAttribute('data-position', '44')
  })

  it('searches the list the list page shows, and says the open person is off it', async () => {
    await page.viewport(1440, 900)
    const { asked, rendered } = shelled(at(23, '&list-page=2'))
    await rendered
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(23))
    const search = page.getByTestId('roster-walk').getByRole('searchbox')
    await search.fill('参评人0')
    // one question for both sides of the page: the list page's own words
    await expect.poll(() => addressNow()).toContain('list-q=')
    expect(addressNow()).not.toContain('list-page=')
    await expect.poll(() => asked.at(-1)?.query?.['q']).toBe('参评人0')
    await expect.element(page.getByTestId('roster-walk-off')).toBeVisible()
    const strip = page.getByTestId('roster-neighbors')
    await expect.element(strip).toHaveAttribute('data-off', 'true')
    await expect.element(strip.getByRole('button', { name: '下一位' })).toBeDisabled()
    await expect.element(strip.getByRole('button', { name: '上一位' })).toBeDisabled()
    // Enter opens the first it finds
    await search.click()
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => addressNow()).toContain(`participant=${personId(1)}`)
    // with the words gone, the open person is found again
    await search.fill('')
    await expect.poll(() => addressNow()).not.toContain('list-q=')
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(1))
    expect(page.getByTestId('roster-walk-off').elements()).toHaveLength(0)
  })

  it('opens the list over the account where the window lends no column', async () => {
    for (const [wide, high] of [
      [834, 1112],
      [390, 844],
    ] as const) {
      await page.viewport(wide, high)
      const { unmount } = await shelled(at(23, '&list-page=2')).rendered
      const opener = page.getByTestId('roster-walk-open')
      await expect.element(opener).toHaveAttribute('aria-haspopup', 'dialog')
      expect(page.getByTestId('participant-panel').elements()).toHaveLength(0)
      await opener.click()
      const sheet = page.getByTestId('roster-walk-sheet')
      await expect.element(sheet).toBeVisible()
      await expect.poll(() => current()?.dataset['participant']).toBe(personId(23))
      await expect.poll(offCentre).toBeLessThanOrEqual(rowHeight())
      await sheet.getByRole('button', { name: /参评人24/ }).click()
      await expect.poll(() => addressNow()).toContain(`participant=${personId(24)}`)
      await expect.element(sheet).not.toBeInTheDocument()
      await unmount()
    }
    await page.viewport(1280, 800)
  })

  it('keeps one line to the round across people, and the list current on it', async () => {
    await page.viewport(1280, 800)
    // the round's line, saying only what the test tells it to
    let wake = (_kind: string) => {}
    const watchBatch = vi.fn(() =>
      Effect.succeed(
        Stream.callback<{ kind: string }>((queue) =>
          Effect.sync(() => {
            wake = (kind) => void Queue.offerUnsafe(queue, { kind })
          }),
        ),
      ),
    )
    const results = vi.fn(() => Effect.succeed(account))
    const { asked, rendered } = shelled(at(23, '&list-page=2&view=score'), {
      watchBatch,
      getParticipantResult: results,
    })
    await rendered
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    await new Promise((settle) => setTimeout(settle, 100))
    const readBefore = results.mock.calls.length
    // the first word on the line finds reads the page has only just made
    wake('sync')
    // and the score half says it is kept current, as the claims half does
    await expect.element(page.getByTestId('result-live')).toHaveAttribute('data-state', 'live')
    await new Promise((settle) => setTimeout(settle, 300))
    expect(results.mock.calls.length).toBe(readBefore)

    // stepping to the next person keeps the same line, and says so throughout
    const dialled = watchBatch.mock.calls.length
    await page.getByRole('button', { name: '下一位' }).click()
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(24))
    await expect.element(page.getByTestId('result-live')).toHaveAttribute('data-state', 'live')
    expect(watchBatch.mock.calls.length).toBe(dialled)

    // what somebody's claims wait on moved: the list is read again
    const reads = asked.length
    wake('entries-changed')
    await expect.poll(() => asked.length, { timeout: 4_000 }).toBeGreaterThan(reads)
  })

  it('reads the list again when a round is decided, on its own', async () => {
    await page.viewport(1280, 800)
    const { said, watchBatch } = line()
    const { asked, rendered } = shelled(at(23, '&list-page=2'), { watchBatch })
    await rendered
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(23))
    await expect.poll(() => watchBatch.mock.calls.length).toBeGreaterThan(0)
    await new Promise((settle) => setTimeout(settle, 300))
    const reads = asked.length
    said.wake('review-instance-changed')
    await expect.poll(() => asked.length, { timeout: 4_000 }).toBeGreaterThan(reads)
    // and the line is still there for the next one
    const again = asked.length
    said.wake('entries-changed')
    await expect.poll(() => asked.length, { timeout: 4_000 }).toBeGreaterThan(again)
  })

  it('asks about taking off only the person it was opened for', async () => {
    await page.viewport(1280, 800)
    const setParticipantStatus = vi.fn((_request: Request) =>
      Effect.succeed({ participant: PEOPLE[0] }),
    )
    await shelled(at(23, '&list-page=2'), { setParticipantStatus }).rendered
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(23))
    await page.getByRole('button', { name: '下一位' }).click()
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(24))
    await page.getByTestId('participant-panel').getByTestId('participant-standing').click()
    const question = page.getByRole('alertdialog')
    await expect.element(question).toBeVisible()
    // back to the one before, which a question on the screen does not stop
    travel.go(-1)
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(23))
    await expect.element(question).not.toBeInTheDocument()
    // and forward again, where nobody has been asked anything yet
    travel.go(1)
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(24))
    await new Promise((settle) => setTimeout(settle, 200))
    expect(page.getByRole('alertdialog').elements()).toHaveLength(0)
    expect(setParticipantStatus).not.toHaveBeenCalled()
  })

  it('folds the facts again for the next person on a phone', async () => {
    await page.viewport(390, 844)
    try {
      await shelled(at(23, '&list-page=2')).rendered
      const fold = page.getByTestId('participant-fold')
      await expect.element(fold).toHaveAttribute('aria-expanded', 'false')
      await fold.click()
      await expect.element(fold).toHaveAttribute('aria-expanded', 'true')
      await page.getByRole('button', { name: '下一位' }).click()
      await expect.poll(() => addressNow()).toContain(`participant=${personId(24)}`)
      await expect.element(fold).toHaveAttribute('aria-expanded', 'false')
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it('goes on from where somebody dealt with stood, on a list of the waiting', async () => {
    await page.viewport(1280, 800)
    const { said, watchBatch } = line()
    const dealtWith = new Set<string>()
    const { rendered } = shelled(at(8, '&list-waiting=any'), { watchBatch }, { dealtWith })
    await rendered
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(8))
    await expect.poll(() => watchBatch.mock.calls.length).toBeGreaterThan(0)
    await new Promise((settle) => setTimeout(settle, 300))
    // their round is decided, and the list of the waiting no longer holds them
    dealtWith.add(personId(8))
    said.wake('review-instance-changed')
    await expect.poll(() => current(), { timeout: 4_000 }).toBeNull()
    const strip = page.getByTestId('roster-neighbors')
    const next = strip.getByRole('button', { name: '下一位' })
    const previous = strip.getByRole('button', { name: '上一位' })
    await expect.element(next).toBeEnabled()
    await expect.element(previous).toBeEnabled()
    await next.click()
    // whoever stood after them
    await expect.poll(() => addressNow()).toContain(`participant=${personId(9)}`)
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(9))
    // and the one before that is the one who stood before them
    await previous.click()
    await expect.poll(() => addressNow()).toContain(`participant=${personId(7)}`)
  })

  it('does not step from somebody the list never held', async () => {
    await page.viewport(1280, 800)
    const dealtWith = new Set([personId(8)])
    await shelled(at(8, '&list-waiting=any'), {}, { dealtWith }).rendered
    const strip = page.getByTestId('roster-neighbors')
    await expect.element(strip).toHaveAttribute('data-off', 'true')
    await expect.element(strip.getByRole('button', { name: '下一位' })).toBeDisabled()
    await expect.element(strip.getByRole('button', { name: '上一位' })).toBeDisabled()
  })

  // The round moving under a list read a page at a time: every row the
  // column shows answers the same reading of the list, so nobody stands in
  // it twice and nobody falls between two pages.
  const many = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      participant({
        id: personId(index + 1),
        displayName: `参评人${String(index + 1).padStart(3, '0')}`,
        businessNo: `2023${String(100_000 + index + 1)}`,
      }),
    )
  const walkRows = () => [
    ...document.querySelectorAll<HTMLElement>('[data-testid="roster-walk-row"]'),
  ]
  const pagesAsked = (asked: readonly Request[]) =>
    [
      ...new Set(
        asked
          .filter((one) => one.query?.['around'] === undefined)
          .map((one) => Number(one.query?.['page'] ?? 1)),
      ),
    ].sort((a, b) => a - b)

  it('shows nobody twice and leaves no gap when the list moves under rows read far down', async () => {
    await page.viewport(1280, 800)
    const { said, watchBatch } = line()
    const dealtWith = new Set<string>()
    const { asked, rendered } = shelled(
      at(3, '&list-waiting=any'),
      { watchBatch },
      { dealtWith, people: many(100) },
    )
    await rendered
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(3))
    await expect.poll(() => watchBatch.mock.calls.length).toBeGreaterThan(0)
    const scroller = page.getByTestId('roster-walk-scroller').element()
    // the reader takes the column in hand, scrolls it down to the fourth
    // page, and stays there
    await expect
      .poll(
        () => {
          scroller.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 400 }))
          scroller.scrollTop = scroller.scrollHeight
          return Math.max(...pagesAsked(asked))
        },
        { timeout: 10_000 },
      )
      .toBeGreaterThanOrEqual(4)
    await new Promise((settle) => setTimeout(settle, 300))
    const errors = vi.spyOn(console, 'error')
    try {
      // three people near the top are dealt with, and leave the list of the waiting
      for (const n of [3, 4, 5]) dealtWith.add(personId(n))
      const before = asked.length
      said.wake('review-instance-changed')
      await expect.poll(() => asked.length, { timeout: 4_000 }).toBeGreaterThan(before)
      await new Promise((settle) => setTimeout(settle, 800))
      const ids = walkRows().map((row) => row.dataset['participant'])
      expect(new Set(ids).size).toBe(ids.length)
      for (const n of [3, 4, 5]) expect(ids).not.toContain(personId(n))
      const positions = walkRows().map((row) => Number(row.dataset['position']))
      positions.forEach((position, index) => expect(position).toBe(positions[0]! + index))
      // what the column was showing is still what it shows
      expect(Math.max(...positions)).toBeGreaterThan(60)
      expect(errors.mock.calls.some((call) => String(call[0]).includes('same key'))).toBe(false)
    } finally {
      errors.mockRestore()
    }
  })

  it('reads again only what is near the open person, and a page let go once it is near again', async () => {
    await page.viewport(1280, 800)
    const { said, watchBatch } = line()
    const { asked, rendered } = shelled(
      at(23, '&list-page=2'),
      { watchBatch },
      { people: many(160) },
    )
    await rendered
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(23))
    await expect.poll(() => watchBatch.mock.calls.length).toBeGreaterThan(0)
    const scroller = page.getByTestId('roster-walk-scroller').element()
    // the reader looks a long way down the list, and comes back to the open person
    await expect
      .poll(
        () => {
          scroller.scrollTop = scroller.scrollHeight
          return Math.max(...pagesAsked(asked))
        },
        { timeout: 10_000 },
      )
      .toBeGreaterThanOrEqual(6)
    scroller.scrollTop = current()!.offsetTop - scroller.clientHeight / 2
    await new Promise((settle) => setTimeout(settle, 300))
    const before = asked.length
    said.wake('entries-changed')
    await expect.poll(() => asked.length, { timeout: 4_000 }).toBeGreaterThan(before)
    await new Promise((settle) => setTimeout(settle, 600))
    expect(pagesAsked(asked.slice(before))).toEqual([1, 2, 3])
    // the pages further down are no longer shown as they were read
    await expect
      .poll(() => Math.max(...walkRows().map((row) => Number(row.dataset['position']))))
      .toBeLessThanOrEqual(60)
    // scrolled to again, the next of them is read afresh
    const mark = asked.length
    await expect
      .poll(
        () => {
          scroller.scrollTop = scroller.scrollHeight
          return pagesAsked(asked.slice(mark)).includes(4)
        },
        { timeout: 6_000 },
      )
      .toBe(true)
    await expect
      .poll(() => Math.max(...walkRows().map((row) => Number(row.dataset['position']))))
      .toBeGreaterThan(60)
  })

  it('opens the first on Enter from an address that cannot name anybody', async () => {
    await page.viewport(1280, 800)
    const { asked, rendered } = shelled(
      `/assessment/batches/${BATCH_ID}/results?participant=not-a-person`,
    )
    await rendered
    await expect.element(page.getByTestId('roster-walk')).toHaveAttribute('data-total', '45')
    // off the list, as somebody the list never held is, and never looked for
    await expect.element(page.getByTestId('roster-neighbors')).toHaveAttribute('data-off', 'true')
    expect(asked.some((one) => one.query?.['around'] !== undefined)).toBe(false)
    await page.getByTestId('roster-walk').getByRole('searchbox').click()
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => addressNow()).toContain(`participant=${personId(1)}`)
  })
})

// The list beside an account as a reader works it: the open person told
// apart from a row under the pointer, keys that say plainly there is nowhere
// to step, Enter that answers the words it was pressed on, keys along the
// rows, and a list that can say it failed or found nobody.
describe('working the list beside an open account', () => {
  const personId = (n: number) => `22222222-2222-4222-8222-${String(n).padStart(12, '0')}`
  const NONE_WAITING = { inReview: 0, toSupplement: 0, reconsidering: 0, toRevise: 0, blocked: 0 }
  const peopleOf = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      participant({
        id: personId(index + 1),
        displayName: `参评人${String(index + 1).padStart(2, '0')}`,
        businessNo: `2023${String(100_000 + index + 1)}`,
      }),
    )
  const PEOPLE = peopleOf(45)
  const paged =
    (asked: Request[], people: readonly ReturnType<typeof participant>[] = PEOPLE) =>
    (request: Request) => {
      asked.push(request)
      const words = request.query?.['q'] ?? ''
      const standing = request.query?.['status']
      const matched = people.filter(
        (one) =>
          (words === '' || one.displayName.includes(words) || one.businessNo.includes(words)) &&
          (standing === undefined || one.status === standing) &&
          !(request.query?.['attention'] !== undefined && one.id === personId(8)),
      )
      const size = Number(request.query?.['limit'] ?? 20)
      const last = Math.max(1, Math.ceil(matched.length / size))
      let at = Math.min(Math.max(1, Number(request.query?.['page'] ?? 1)), last)
      const around = matched.findIndex((one) => one.id === request.query?.['around'])
      if (around >= 0) at = Math.floor(around / size) + 1
      return Effect.succeed({
        items: matched
          .slice((at - 1) * size, at * size)
          .map((one) => ({ ...one, filings: NONE_WAITING })),
        total: matched.length,
        page: at,
        pageSize: size,
      })
    }
  const rail = [
    {
      id: 'assessment/batch-results/rail',
      label: '参评名单',
      target: {
        kind: 'page',
        pageId: 'assessment/batch-results',
        path: '/assessment/batches/:batchId/results',
      },
      order: 10,
    },
  ]
  const shelled = (
    route: string,
    stubs: Record<string, unknown> = {},
    {
      people = PEOPLE,
      locale = 'zh-CN',
    }: { people?: readonly ReturnType<typeof participant>[]; locale?: 'zh-CN' | 'en-US' } = {},
  ) => {
    const asked: Request[] = []
    const rendered = renderScreen({
      locale,
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: PAGES,
              collections: {
                'app-shell/navigation-groups': [],
                'app-shell/navigation-primary': [],
                'workspace-shell/navigation': rail,
              },
            }),
        },
        assessment: {
          getBatch: () => Effect.succeed({ batch }),
          listParticipantAccounts: paged(asked, people),
          listParticipantScores: () => Effect.succeed({ scores: [] }),
          getMyOverview: () => Effect.never,
          getParticipant: (request: Request) =>
            Effect.succeed({
              participant:
                people.find((one) => one.id === request.params?.['participantId']) ?? people[0],
            }),
          getParticipantResult: () => Effect.succeed(account),
          listRosterUnits: () => Effect.succeed({ units: [] }),
          listUserTypeOptions: () => Effect.succeed({ userTypes: [] }),
          // the rest of the reader's desk, which a wake-up about the queue reads again
          listReviewQueue: () => Effect.succeed({ items: [] }),
          getReviewDesk: () => Effect.fail(apiError('SERVICE_UNAVAILABLE')),
          listAwaitingSupplements: () => Effect.fail(apiError('SERVICE_UNAVAILABLE')),
          listReviewActs: () => Effect.fail(apiError('SERVICE_UNAVAILABLE')),
          listParticipantEntries: () =>
            Effect.succeed({ participantId: PARTICIPANT_ID, entries: [], nextCursor: null }),
          listItems: () => Effect.succeed({ items: [item], version: 1 }),
          listScoreGroups: () => Effect.succeed({ groups: [], version: 1 }),
          ...stubs,
        },
      }),
      route,
      children: (
        <Routes>
          <Route element={<WorkspaceShell />}>
            <Route
              path="/assessment/batches/:batchId/results"
              element={<ParticipantResultsPage />}
            />
          </Route>
        </Routes>
      ),
    })
    return { asked, rendered }
  }
  const at = (n: number, rest = '') =>
    `/assessment/batches/${BATCH_ID}/results?participant=${personId(n)}${rest}`
  const current = () =>
    document.querySelector<HTMLElement>('[data-testid="roster-walk-row"][aria-current="true"]')
  const rowOf = (n: number) =>
    document.querySelector<HTMLElement>(
      `[data-testid="roster-walk-row"][data-participant="${personId(n)}"]`,
    )!
  const walkList = () => page.getByTestId('roster-walk')

  it('keeps the list in the column when the person is not there', async () => {
    await page.viewport(1280, 800)
    const missing = () => Effect.fail(apiError('ASSESSMENT_PARTICIPANT_NOT_FOUND'))
    await shelled(`/assessment/batches/${BATCH_ID}/results?participant=${personId(99)}`, {
      getParticipant: missing,
      listParticipantEntries: missing,
      getParticipantResult: missing,
    }).rendered
    const panel = page.getByTestId('participant-panel')
    await expect.element(panel).toHaveAttribute('data-absent', 'missing')
    // no name to stand there, nor the halves of an account nobody has
    expect(panel.getByRole('heading', { level: 1 }).elements()).toHaveLength(0)
    expect(panel.getByTestId('participant-tab-entries').elements()).toHaveLength(0)
    // the way back and the list itself stay, so the next person is a press away
    await expect.element(panel.getByRole('button', { name: '返回参评名单' })).toBeVisible()
    await expect.element(panel.getByTestId('roster-walk')).toHaveAttribute('data-total', '45')
    // with no name to pin over it, rather than a blank line saying so again
    await expect.element(page.getByTestId('roster-neighbors')).toHaveAttribute('data-off', 'true')
    expect(panel.getByTestId('roster-walk-off').elements()).toHaveLength(0)
    // and the state stands once, in the room the work would have had
    const main = page.getByRole('main')
    await expect.element(main.getByTestId('participant-absent')).toBeVisible()
    expect(document.querySelectorAll('[data-slot="resource-state"]')).toHaveLength(1)
    await panel.getByRole('button', { name: /参评人02/ }).click()
    await expect.poll(() => addressNow()).toContain(`participant=${personId(2)}`)
  })

  it('tells the open person apart from a row under the pointer', async () => {
    await page.viewport(1280, 800)
    await shelled(at(23, '&list-page=2')).rendered
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(23))
    // a bar at the open row's edge, on no other
    expect(getComputedStyle(current()!, '::before').width).toBe('2px')
    expect(getComputedStyle(rowOf(24), '::before').content).toBe('none')
    // and the ground a hovered row takes is lighter than the open row's
    await userEvent.hover(rowOf(24))
    await expect
      .poll(() => getComputedStyle(rowOf(24)).backgroundColor)
      .not.toBe('rgba(0, 0, 0, 0)')
    expect(getComputedStyle(rowOf(24)).backgroundColor).not.toBe(
      getComputedStyle(current()!).backgroundColor,
    )
    // the open row does not change under the pointer
    const resting = getComputedStyle(current()!).backgroundColor
    await userEvent.hover(current()!)
    await new Promise((settle) => setTimeout(settle, 200))
    expect(getComputedStyle(current()!).backgroundColor).toBe(resting)
  })

  it('leaves a key with nowhere to step on a clear ground, only faded', async () => {
    await page.viewport(1280, 800)
    await shelled(at(8, '&list-waiting=any')).rendered
    const strip = page.getByTestId('roster-neighbors')
    await expect.element(strip).toHaveAttribute('data-off', 'true')
    for (const name of ['上一位', '下一位']) {
      const key = strip.getByRole('button', { name })
      await expect.element(key).toBeDisabled()
      expect(getComputedStyle(key.element()).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    }
  })

  it('names the way to the list by the place, and says only the list before it knows one', async () => {
    await page.viewport(834, 1112)
    try {
      await shelled(at(23, '&list-page=2'), {
        listParticipantAccounts: () => Effect.never,
      }).rendered
      const opener = page.getByTestId('roster-walk-open')
      await expect.element(opener).toBeVisible()
      // a name, not a name trailing off into a comma
      const name = opener.element().getAttribute('aria-label') ?? ''
      expect(name).not.toBe('')
      expect(name).not.toMatch(/[,，、]\s*$/)
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it('keeps the count up while new words are answered', async () => {
    await page.viewport(1280, 800)
    const pages = paged([])
    await shelled(at(23, '&list-page=2'), {
      listParticipantAccounts: (request: Request) =>
        request.query?.['q'] === undefined ? pages(request) : Effect.never,
    }).rendered
    await expect.element(walkList()).toHaveAttribute('data-total', '45')
    const count = () => walkList().element().querySelector('[data-slot="count"]')
    expect(count()?.textContent).toBe('45')
    await walkList().getByRole('searchbox').fill('参评人0')
    await expect.poll(() => addressNow()).toContain('list-q=')
    await expect
      .element(walkList().getByTestId('roster-walk-scroller'))
      .toHaveAttribute('aria-busy', 'true')
    expect(count()?.textContent).toBe('45')
  })

  it('says what to type in a search that fits the column, in English too', async () => {
    await page.viewport(1280, 800)
    await shelled(at(23, '&list-page=2'), {}, { locale: 'en-US' }).rendered
    await expect.element(walkList().getByRole('searchbox')).toBeVisible()
    const field = walkList().getByRole('searchbox').element() as HTMLInputElement
    await expect.poll(() => field.placeholder).not.toBe('')
    const style = getComputedStyle(field)
    const ruler = document.createElement('canvas').getContext('2d')!
    ruler.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const room = field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    expect(ruler.measureText(field.placeholder).width).toBeLessThanOrEqual(room)
  })

  it('opens the first on Enter only for the words it was pressed on', async () => {
    await page.viewport(1440, 900)
    const pages = paged([])
    await shelled(at(23, '&list-page=2'), {
      // where the open person stands cannot be asked for these words
      listParticipantAccounts: (request: Request) =>
        request.query?.['around'] !== undefined && request.query?.['q'] === '参评人1'
          ? Effect.fail(apiError('BAD'))
          : pages(request),
    }).rendered
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(23))
    const search = walkList().getByRole('searchbox')
    await search.fill('参评人1')
    await search.click()
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => addressNow()).toContain('list-q=')
    await new Promise((settle) => setTimeout(settle, 500))
    // nobody could say whether they were found: nobody is opened
    expect(addressNow()).toContain(`participant=${personId(23)}`)
    // other words, answered later, open nobody without a press of their own
    await search.fill('参评人0')
    await expect.element(page.getByTestId('roster-walk-off')).toBeVisible()
    await new Promise((settle) => setTimeout(settle, 500))
    expect(addressNow()).toContain(`participant=${personId(23)}`)
    await search.click()
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => addressNow()).toContain(`participant=${personId(1)}`)
  })

  it('opens the first on Enter however far the rows read are from it', async () => {
    await page.viewport(1440, 900)
    // Somebody the list of the waiting does not hold, with a page far down it
    // open, and the page before it slow to come: the rows read stay where
    // they started.
    const people = peopleOf(100)
    const pages = paged([], people)
    await shelled(
      at(8, '&list-waiting=any&list-page=4'),
      {
        listParticipantAccounts: (request: Request) =>
          request.query?.['page'] === '3' && request.query?.['around'] === undefined
            ? Effect.never
            : pages(request),
      },
      { people },
    ).rendered
    await expect.element(page.getByTestId('roster-walk-off')).toBeVisible()
    await expect
      .poll(() => document.querySelectorAll('[data-testid="roster-walk-row"]').length)
      .toBeGreaterThan(0)
    await new Promise((settle) => setTimeout(settle, 300))
    // the rows read do not start at the first
    const top = document.querySelector('[data-testid="roster-walk-row"]')!
    expect(Number(top.getAttribute('data-position'))).toBeGreaterThan(1)
    await walkList().getByRole('searchbox').click()
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => addressNow()).toContain(`participant=${personId(1)}`)
  })

  it('says the list could not be read, and reads it again on a press', async () => {
    await page.viewport(1280, 800)
    const pages = paged([])
    const answer = { fail: true }
    await shelled(at(23, '&list-page=2'), {
      listParticipantAccounts: (request: Request) =>
        answer.fail ? Effect.fail(apiError('BAD')) : pages(request),
    }).rendered
    await expect.element(walkList()).toHaveAttribute('data-state', 'failed')
    answer.fail = false
    await walkList().getByRole('button', { name: '重试' }).click()
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(23))
    await expect.element(walkList()).toHaveAttribute('data-state', 'ready')
  })

  it('offers to clear what narrows a list that finds nobody', async () => {
    await page.viewport(1280, 800)
    await shelled(at(23, '&list-page=2&list-status=excluded')).rendered
    await expect.element(walkList()).toHaveAttribute('data-state', 'empty')
    await expect.element(page.getByTestId('roster-walk-filtered')).toBeVisible()
    await page.getByTestId('roster-walk-empty').getByRole('button', { name: '清除筛选' }).click()
    await expect.poll(() => addressNow()).not.toContain('list-status=')
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(23))
    // words that find nobody, and the way back from them
    await walkList().getByRole('searchbox').fill('无此人')
    await expect.element(walkList()).toHaveAttribute('data-state', 'empty')
    await page.getByTestId('roster-walk-empty').getByRole('button', { name: '清除搜索' }).click()
    await expect.poll(() => addressNow()).not.toContain('list-q=')
    await expect.element(walkList().getByRole('searchbox')).toHaveValue('')
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(23))
  })

  it('moves along the rows by keys, with one stop on the tab order', async () => {
    await page.viewport(1280, 800)
    await shelled(at(23, '&list-page=2')).rendered
    await expect.poll(() => current()?.dataset['participant']).toBe(personId(23))
    const stops = () =>
      [...document.querySelectorAll<HTMLElement>('[data-testid="roster-walk-row"]')]
        .filter((row) => row.tabIndex === 0)
        .map((row) => row.dataset['participant'])
    const focused = () => (document.activeElement as HTMLElement | null)?.dataset['participant']
    // the list is one stop, at the open person
    expect(stops()).toEqual([personId(23)])
    const search = walkList().getByRole('searchbox')
    await search.click()
    await userEvent.keyboard('{ArrowDown}')
    expect(focused()).toBe(personId(23))
    await userEvent.keyboard('{ArrowDown}')
    expect(focused()).toBe(personId(24))
    // the stop goes where the focus went
    expect(stops()).toEqual([personId(24)])
    await userEvent.keyboard('{Home}')
    const top = [...document.querySelectorAll<HTMLElement>('[data-testid="roster-walk-row"]')][0]!
    expect(document.activeElement).toBe(top)
    // up from the first row is back in the search
    await userEvent.keyboard('{ArrowUp}')
    expect(document.activeElement).toBe(search.element())
    // Escape takes the words away before anything else
    await search.fill('参评人2')
    await expect.poll(() => addressNow()).toContain('list-q=')
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => addressNow()).not.toContain('list-q=')
    await expect.element(search).toHaveValue('')
  })
})
