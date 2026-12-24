import { Effect, Stream } from 'effect'
import { describe, expect, it, vi } from 'vitest'
import { commands, page, userEvent } from 'vitest/browser'
import {
  batch,
  BATCH_ID,
  CLASS_A,
  COLLEGE,
  id,
  idsOf,
  NONE,
  open,
  pageOf,
  person,
  type Request,
  rows,
  TYPE,
} from './support/roster-pages.tsx'
import { addressNow, apiError } from './support/screen.tsx'

// The list of results: its rows, their totals, and narrowing it.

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
