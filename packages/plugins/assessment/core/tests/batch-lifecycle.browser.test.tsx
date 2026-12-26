import { Effect } from 'effect'
import { describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  at,
  batch,
  BATCH_ID,
  ENTRY_PHASE_ID,
  HOUR,
  listRow,
  type Request,
  running,
  screen,
} from './support/batch-pages.tsx'

// Where a round stands, said on its card and over its pages, and going from
// one to another. What becomes of one is on its settings page
// (batch-settings.browser.test.tsx).

describe('where a batch stands', () => {
  it('says on the card the last day the material window takes', async () => {
    await screen(
      {
        listBatches: () =>
          Effect.succeed({
            items: [listRow({ status: 'active', currentPhaseId: ENTRY_PHASE_ID })],
            nextCursor: null,
            total: 1,
            capabilities: { create: true },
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
    await expect
      .element(page.getByTestId('material-window').first())
      .toHaveAttribute('data-until', '2026-08-31')
  })

  it('says a scheduled batch has not begun, rather than calling it under way', async () => {
    await screen({
      getBatch: () => Effect.succeed({ batch: batch({ status: 'active', currentPhaseId: null }) }),
      // every stage still to come
      getTimeline: () =>
        Effect.succeed({
          timeline: [
            {
              ...running(HOUR)[1]!,
              status: 'future' as const,
              entry: { kind: 'planned' as const, at: at(HOUR) },
            },
          ],
        }),
    })
    await expect.element(page.getByTestId('stage-key')).toMatchTextContent(/^尚未开始/)
  })
})

describe('the batch switcher', () => {
  // The switch loads nothing until it is opened, so the first open is a round
  // trip somebody is waiting through: it has to say it is working. What it
  // then offers is a handful, with a search above it for everything else -
  // a menu that grew with the tenant would be the list page in the wrong
  // place.
  it('says it is loading, offers a bounded few, and narrows them by name', async () => {
    const asked: (Record<string, string> | undefined)[] = []
    let release = () => {}
    const released = new Promise<void>((resolve) => (release = resolve))
    const listBatches = vi.fn((request: Request) => {
      asked.push(request.query)
      const q = request.query?.['q']
      const rows =
        q === undefined
          ? [
              listRow({ id: BATCH_ID, name: '2026 春季综测' }),
              listRow({ id: 'other', name: '2025 秋季综测' }),
            ]
          : [listRow({ id: 'other', name: '2025 秋季综测' })]
      const answer = Effect.succeed({
        items: rows,
        nextCursor: null,
        total: rows.length,
        capabilities: { create: true },
      })
      // the switcher's own calls are held open until let go, so the waiting
      // state is one the test can stand in rather than a frame it has to catch.
      // Only those: the page around it asks for batches too. And all of them:
      // a list that mounts in strict mode asks twice.
      return request.query?.['limit'] === '10'
        ? Effect.flatMap(
            Effect.promise(() => released),
            () => answer,
          )
        : answer
    })
    await screen({ listBatches }, `/assessment/batches/${BATCH_ID}`)
    const switcher = page.getByRole('button', { name: /^切换批次/ })
    await expect.element(switcher).toBeVisible()
    // named by what it does and then by the round it shows, so the words on
    // it are words it can be asked for by
    await expect.element(switcher).toHaveAccessibleName(new RegExp(batch().name))
    await switcher.click()

    // the menu lives in a portal, which the page locators do not walk
    const menu = () => document.querySelector('[data-slot="popover-content"]')
    const rows = () => [...(menu()?.querySelectorAll('li button') ?? [])]

    // held open: it says it is working rather than showing "none"
    await expect.poll(() => menu()?.innerHTML).toContain('switcher-loading')
    release()
    await expect.poll(() => rows().length).toBe(2)

    // the open round is first and ticked, in the same shape as every other
    expect(rows()[0]?.getAttribute('data-testid')).toBe('switcher-current')
    expect(rows()[0]?.textContent).toContain('2026 春季综测')
    expect(rows()[1]?.textContent).toContain('2025 秋季综测')

    // and the menu never asks for more than it means to show
    expect(asked.find((one) => one?.['limit'] === '10')).toBeDefined()

    // React owns this input's value, so the setter it patched is the one that
    // has to be called; assigning the property behind its back is ignored
    const box = menu()!.querySelector('input')!
    box.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, '2025')
    box.dispatchEvent(new Event('input', { bubbles: true }))
    await expect.poll(() => asked.some((one) => one?.['q'] === '2025')).toBe(true)
    await expect.poll(() => rows().length).toBe(1)

    // closed before leaving: an open radix layer marks the rest of the
    // document aria-hidden, and the next case would find no roles at all
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => menu()).toBe(null)
  })
})
