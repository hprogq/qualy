import { Effect, Stream } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  batch,
  entry,
  hidden,
  itemRow,
  normal,
  type Paper,
  PARTICIPANT_ID,
  screen,
} from './support/result-pages.tsx'
import { apiError } from './support/screen.tsx'

// Results that move, stop moving or cannot be computed while the page is open.

afterEach(() => page.viewport(414, 896))

describe('an account that has stopped moving', () => {
  const tagOf = (itemId: string) =>
    itemRow(itemId).querySelector('[data-tag]')?.getAttribute('data-tag') ?? null
  const madeOf = (itemId: string) =>
    itemRow(itemId).querySelector('[data-made]')?.getAttribute('data-made') ?? null

  it('promises nothing of an archived batch', async () => {
    await page.viewport(1440, 900)
    const paper = normal()
    // a draft among other claims, so its line is listed under its question
    await screen(
      { ...paper, entries: [...paper.entries, entry('q10-c', 'q10', 'draft')] },
      { getBatch: () => Effect.succeed({ batch: { ...batch, status: 'archived' } }) },
    )
    const moving = page.getByTestId('result-moving')
    await expect.element(moving).toHaveAttribute('data-closed', 'archived')
    // the claims still count where they stopped
    await expect.element(moving).toHaveAttribute('data-pending', '10')
    // but nothing is marked as waiting to be handled or decided
    expect(tagOf('q3')).toBeNull()
    expect(tagOf('q4')).toBeNull()
    // the claims that never reached a decision say where they stopped
    expect(madeOf('q4')).toBe('unsettled')
    expect(madeOf('q3')).toBe('unsettled')
    expect(madeOf('q8')).toBe('claims')
    // and a record the office never made is not one still to come
    expect(madeOf('q1')).toBe('unrecorded')
    // a score that no longer changes is not said to be kept current
    expect(page.getByTestId('result-live').elements()).toHaveLength(0)
    await userEvent.click(itemRow('q3').querySelector('button[aria-expanded]') as HTMLElement)
    expect(itemRow('q3').querySelector('[data-follow="todo"]')).toBeNull()
    // a claim that never reached a decision is listed where it stopped, with
    // no figure it would come to
    const undecided = itemRow('q4').querySelectorAll('[data-testid="ledger-line"]')
    expect(undecided).toHaveLength(2)
    expect(itemRow('q4').querySelector('[data-would]')).toBeNull()
    const stoppedOf = (entryId: string) =>
      document
        .querySelector(`[data-testid="ledger-line"][data-entry="${entryId}"] [data-stopped]`)
        ?.getAttribute('data-stopped') ?? null
    expect(stoppedOf('q4-a')).toBe('undecided')
    expect(stoppedOf('q3-h')).toBe('unrevised')
    expect(stoppedOf('q7-ask')).toBe('unsupplied')
    await userEvent.click(itemRow('q10').querySelector('button[aria-expanded]') as HTMLElement)
    expect(stoppedOf('q10-c')).toBe('unsent')
    // a draft alone on its question says where it stopped on the row itself
    expect(madeOf('q9')).toBe('unsettled')
    // what was decided keeps its own word
    expect(stoppedOf('q3-a')).toBeNull()
  })

  it('says so when the reader was taken off the roster', async () => {
    await page.viewport(1440, 900)
    const paper = normal()
    const hidden = { state: 'hidden' as const, reason: null }
    await screen(paper, {
      listMyEntries: () =>
        Effect.succeed({
          participantId: PARTICIPANT_ID,
          entries: paper.entries,
          nextCursor: null,
          attention: { unreadEntryIds: [] },
          filing: paper.items.map((one) => ({ itemId: one.id, create: hidden, submit: hidden })),
        }),
    })
    await expect
      .element(page.getByTestId('result-moving'))
      .toHaveAttribute('data-closed', 'excluded')
    expect(tagOf('q3')).toBeNull()
    expect(madeOf('q4')).toBe('unsettled')
    expect(madeOf('q1')).toBe('unrecorded')
  })

  it('keeps an open batch open for somebody still on the roster', async () => {
    await page.viewport(1440, 900)
    const paper = normal()
    const open = { state: 'available' as const, reason: null }
    await screen(paper, {
      listMyEntries: () =>
        Effect.succeed({
          participantId: PARTICIPANT_ID,
          entries: paper.entries,
          nextCursor: null,
          attention: { unreadEntryIds: [] },
          filing: paper.items.map((one) => ({ itemId: one.id, create: open, submit: open })),
        }),
    })
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    expect(page.getByTestId('result-moving').element().hasAttribute('data-closed')).toBe(false)
    expect(tagOf('q3')).toBe('todo')
    expect(madeOf('q4')).toBe('waits')
    expect(madeOf('q1')).toBe('recorded')
  })
})

describe('an account that cannot be computed', () => {
  it('says why an account over the ceiling will not compute, and offers no recalculation', async () => {
    const result = vi.fn(() =>
      Effect.fail(
        apiError('ASSESSMENT_SCORING_ACCOUNT_TOO_LARGE', { evaluations: 612, limit: 500 }),
      ),
    )
    await screen(normal(), { getMyResult: result })
    const panel = page.getByTestId('result-unavailable')
    await expect.element(panel).toHaveAttribute('data-reason', 'too-large')
    expect(document.querySelector('[data-testid="result-total"]')).toBeNull()
    // asking again changes nothing, so the only way on is the filing page
    expect(panel.getByRole('button').elements()).toHaveLength(1)
    await panel.getByRole('button').click()
    await expect.element(page.getByTestId('entries-page')).toBeInTheDocument()
  })
})

describe('a round that moves while the page is open', () => {
  const wakeOnce = (
    kind: 'result-changed' | 'entries-changed' | 'item-changed' = 'result-changed',
  ) => {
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
    return { wake, release: () => release() }
  }

  const filings = (entries: Paper['entries']) =>
    Effect.succeed({
      participantId: PARTICIPANT_ID,
      entries,
      nextCursor: null,
      attention: { unreadEntryIds: [] },
    })

  it('reads the account again when the round says it moved', async () => {
    const paper = normal()
    let total = '49.50'
    const { wake, release } = wakeOnce()
    await screen(paper, {
      getMyResult: () => Effect.succeed({ ...paper.result, total }),
      watchBatch: wake,
    })
    await expect.element(page.getByTestId('result-total')).toHaveAttribute('data-total', '49.50')
    total = '55.50'
    release()
    await expect.element(page.getByTestId('result-total')).toHaveAttribute('data-total', '55.50')
    await expect.element(page.getByTestId('result-total')).toHaveTextContent('55.50')
  })

  it('says the account is live once the line opens, and connecting before', async () => {
    const paper = normal()
    let open = () => {}
    const opened = new Promise<void>((resolve) => {
      open = resolve
    })
    await screen(paper, {
      watchBatch: () =>
        Effect.succeed(
          Stream.concat(
            Stream.fromEffect(
              Effect.promise(() => opened).pipe(Effect.as({ kind: 'sync' as const })),
            ),
            Stream.never,
          ),
        ),
    })
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    // in its place from the first frame, saying only that the line is on its way
    await expect
      .element(page.getByTestId('result-live'))
      .toHaveAttribute('data-state', 'connecting')
    open()
    await expect.element(page.getByTestId('result-live')).toHaveAttribute('data-state', 'live')
  })

  it('says it is reconnecting when the line cannot be held open', async () => {
    const paper = normal()
    // The first connection to speak says hello and drops at once; the ones
    // after it stay silent. It speaks a moment after it is dialled, so the
    // dial a remount abandons at once never does: what that one carried
    // was never the page's line.
    let spoke = false
    const watchBatch = () =>
      Effect.succeed(
        spoke
          ? Stream.never
          : Stream.fromEffect(
              Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 50))).pipe(
                Effect.map(() => {
                  spoke = true
                  return { kind: 'sync' as const }
                }),
              ),
            ),
      )
    await screen(paper, { watchBatch })
    await expect.poll(() => spoke).toBe(true)
    const live = page.getByTestId('result-live')
    await expect
      .poll(() => live.element().getAttribute('data-state'), { timeout: 8_000 })
      .toBe('reconnecting')
  })

  it('keeps saying live across the planned end of a connection that served a while', async () => {
    // how long a connection lived is read off the clock, so the test moves
    // the clock rather than wait out a quarter of a minute
    let skew = 0
    const realNow = Date.now.bind(Date)
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + skew)
    try {
      // every connection says hello and stays open until the server ends it
      const ends: (() => void)[] = []
      const watchBatch = () => {
        let end = () => {}
        const ended = new Promise<void>((resolve) => {
          end = resolve
        })
        ends.push(end)
        return Effect.succeed(
          Stream.concat(
            Stream.make({ kind: 'sync' as const }),
            Stream.fromEffectDrain(Effect.promise(() => ended)),
          ),
        )
      }
      await screen(normal(), { watchBatch })
      const live = page.getByTestId('result-live')
      await expect.element(live).toHaveAttribute('data-state', 'live')
      // every state the mark is in from here on, and whether it is there at all
      const states: string[] = []
      const watch = new MutationObserver(() =>
        states.push(
          document.querySelector('[data-testid="result-live"]')?.getAttribute('data-state') ??
            'none',
        ),
      )
      watch.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['data-state'],
      })
      // the server ends the connection after it has served a while, and the
      // planned re-dial three seconds on is answered at once
      const dialled = ends.length
      skew = 16_000
      ends.at(-1)?.()
      await expect.poll(() => ends.length, { timeout: 6_000 }).toBe(dialled + 1)
      await new Promise((resolve) => setTimeout(resolve, 300))
      watch.disconnect()
      expect(states.filter((state) => state !== 'live')).toEqual([])
      expect(live.element().getAttribute('data-state')).toBe('live')
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('says nothing of keeping current while a read beside the account is behind', async () => {
    const paper = normal()
    let down = false
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    await screen(paper, {
      listMyEntries: () =>
        down ? Effect.fail(apiError('ASSESSMENT_SCORING_UNAVAILABLE')) : filings(paper.entries),
      watchBatch: () =>
        Effect.succeed(
          Stream.concat(
            Stream.make({ kind: 'sync' as const }),
            Stream.concat(
              Stream.fromEffect(
                Effect.promise(() => gate).pipe(Effect.as({ kind: 'entries-changed' as const })),
              ),
              Stream.never,
            ),
          ),
        ),
    })
    await expect.element(page.getByTestId('result-live')).toHaveAttribute('data-state', 'live')
    down = true
    release()
    await expect.element(page.getByTestId('result-stale')).toHaveAttribute('data-reason', 'entries')
    // the line is still open, but the page no longer claims to be current
    expect(page.getByTestId('result-live').elements()).toHaveLength(0)
    down = false
    await page.getByTestId('result-stale').getByRole('button').click()
    await expect.element(page.getByTestId('result-live')).toHaveAttribute('data-state', 'live')
  })

  it('says nothing about keeping current on an account that has stopped moving', async () => {
    const paper = normal()
    await screen(paper, {
      getBatch: () => Effect.succeed({ batch: { ...batch, status: 'archived' } }),
      watchBatch: () =>
        Effect.succeed(Stream.concat(Stream.make({ kind: 'sync' as const }), Stream.never)),
    })
    await expect
      .element(page.getByTestId('result-moving'))
      .toHaveAttribute('data-closed', 'archived')
    expect(page.getByTestId('result-live').elements()).toHaveLength(0)
  })

  // the filing page draws no mark for its owner off the roster either
  it('says nothing about keeping current once the owner is off the roster', async () => {
    const paper = normal()
    await screen(paper, {
      listMyEntries: () =>
        Effect.succeed({
          participantId: PARTICIPANT_ID,
          entries: paper.entries,
          filing: paper.items.map((one) => ({ itemId: one.id, create: hidden, submit: hidden })),
          nextCursor: null,
          attention: { unreadEntryIds: [] },
        }),
      watchBatch: () =>
        Effect.succeed(Stream.concat(Stream.make({ kind: 'sync' as const }), Stream.never)),
    })
    await expect
      .element(page.getByTestId('result-moving'))
      .toHaveAttribute('data-closed', 'excluded')
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(page.getByTestId('result-live').elements()).toHaveLength(0)
  })

  it('keeps what it read when a later read fails, and says it may be behind', async () => {
    const paper = normal()
    let down = false
    const { wake, release } = wakeOnce()
    await screen(paper, {
      getMyResult: () =>
        down
          ? Effect.fail(apiError('ASSESSMENT_SCORING_UNAVAILABLE'))
          : Effect.succeed(paper.result),
      watchBatch: wake,
    })
    await expect.element(page.getByTestId('result-total')).toHaveTextContent('49.50')
    down = true
    release()
    await expect.element(page.getByTestId('result-stale')).toBeVisible()
    await expect.element(page.getByTestId('result-total')).toHaveTextContent('49.50')
    down = false
    await page.getByTestId('result-stale').getByRole('button').click()
    await expect.element(page.getByTestId('result-stale')).not.toBeInTheDocument()
  })

  it('keeps the account when a later read of the claims fails', async () => {
    const paper = normal()
    let down = false
    const { wake, release } = wakeOnce('entries-changed')
    await screen(paper, {
      listMyEntries: () =>
        down ? Effect.fail(apiError('ASSESSMENT_SCORING_UNAVAILABLE')) : filings(paper.entries),
      watchBatch: wake,
    })
    await expect.element(page.getByTestId('result-total')).toHaveTextContent('49.50')
    down = true
    release()
    const stale = page.getByTestId('result-stale')
    await expect.element(stale).toHaveAttribute('data-reason', 'entries')
    // the account and every row of it are still there
    await expect.element(page.getByTestId('result-total')).toHaveTextContent('49.50')
    expect(itemRow('q8').getAttribute('data-value')).toBe('12.00')
    down = false
    await stale.getByRole('button').click()
    await expect.element(stale).not.toBeInTheDocument()
  })

  it('keeps the account when a later read of the questions fails', async () => {
    const paper = normal()
    let down = false
    const { wake, release } = wakeOnce('item-changed')
    await screen(paper, {
      listItems: () =>
        down
          ? Effect.fail(apiError('ASSESSMENT_SCORING_UNAVAILABLE'))
          : Effect.succeed({ items: paper.items, capabilities: { canManage: false } }),
      watchBatch: wake,
    })
    await expect.element(page.getByTestId('result-total')).toHaveTextContent('49.50')
    down = true
    release()
    // the questions are what may be behind, not the claims
    await expect.element(page.getByTestId('result-stale')).toHaveAttribute('data-reason', 'items')
    expect(itemRow('q8').getAttribute('data-value')).toBe('12.00')
  })

  it('says both reads beside the account may be behind when both fail', async () => {
    const paper = normal()
    let down = false
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const told = (kind: 'item-changed' | 'entries-changed') =>
      Stream.fromEffect(Effect.promise(() => gate).pipe(Effect.as({ kind })))
    const failing = Effect.fail(apiError('ASSESSMENT_SCORING_UNAVAILABLE'))
    await screen(paper, {
      listItems: () =>
        down ? failing : Effect.succeed({ items: paper.items, capabilities: { canManage: false } }),
      listMyEntries: () => (down ? failing : filings(paper.entries)),
      watchBatch: () =>
        Effect.succeed(
          Stream.concat(told('item-changed'), Stream.concat(told('entries-changed'), Stream.never)),
        ),
    })
    await expect.element(page.getByTestId('result-total')).toHaveTextContent('49.50')
    down = true
    release()
    const stale = page.getByTestId('result-stale')
    await expect.element(stale).toHaveAttribute('data-reason', 'reads')
    down = false
    await stale.getByRole('button').click()
    await expect.element(stale).not.toBeInTheDocument()
  })

  it('still offers to read the claims again beside an account past the ceiling', async () => {
    const paper = normal()
    let grown = false
    let down = false
    let scored = 0
    const { wake, release } = wakeOnce('result-changed')
    await screen(paper, {
      getMyResult: () => {
        scored += 1
        return grown
          ? Effect.fail(
              apiError('ASSESSMENT_SCORING_ACCOUNT_TOO_LARGE', { evaluations: 612, limit: 500 }),
            )
          : Effect.succeed(paper.result)
      },
      listMyEntries: () =>
        down ? Effect.fail(apiError('ASSESSMENT_SCORING_UNAVAILABLE')) : filings(paper.entries),
      watchBatch: wake,
    })
    await expect.element(page.getByTestId('result-total')).toHaveTextContent('49.50')
    grown = true
    down = true
    release()
    const stale = page.getByTestId('result-stale')
    await expect.element(stale).toHaveAttribute('data-reason', 'too-large')
    await expect.element(stale).toHaveAttribute('data-behind', 'entries')
    // one way on: the claims, read again; the account would meet the same ceiling
    expect(stale.getByRole('button').elements()).toHaveLength(1)
    const before = scored
    down = false
    await stale.getByRole('button').click()
    await expect.poll(() => stale.element().hasAttribute('data-behind')).toBe(false)
    await expect.element(stale).toHaveAttribute('data-reason', 'too-large')
    expect(stale.getByRole('button').elements()).toHaveLength(0)
    expect(scored).toBe(before)
  })

  it('says why an account that grew past the ceiling cannot be read again, and offers no recalculation', async () => {
    const paper = normal()
    let grown = false
    const { wake, release } = wakeOnce()
    await screen(paper, {
      getMyResult: () =>
        grown
          ? Effect.fail(
              apiError('ASSESSMENT_SCORING_ACCOUNT_TOO_LARGE', { evaluations: 612, limit: 500 }),
            )
          : Effect.succeed(paper.result),
      watchBatch: wake,
    })
    await expect.element(page.getByTestId('result-total')).toHaveTextContent('49.50')
    grown = true
    release()
    const stale = page.getByTestId('result-stale')
    await expect.element(stale).toHaveAttribute('data-reason', 'too-large')
    await expect.element(page.getByTestId('result-total')).toHaveTextContent('49.50')
    // asking again would meet the same ceiling
    expect(stale.getByRole('button').elements()).toHaveLength(0)
  })

  it('reads the claims and the paper again with the account when there is no stream', async () => {
    // only the polling clock is faked; everything else keeps real time
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      const paper = normal()
      let entries = paper.entries
      await screen(paper, { listMyEntries: () => filings(entries) })
      const moving = page.getByTestId('result-moving')
      await expect.element(moving).toHaveAttribute('data-pending', '10')
      // the two research claims are decided while nobody is pushing news
      entries = entries.map((one) => (one.itemId === 'q4' ? entry(one.id, 'q4', 'approved') : one))
      vi.advanceTimersByTime(30_000)
      await expect.element(moving).toHaveAttribute('data-pending', '8')
    } finally {
      vi.useRealTimers()
    }
  })
})
