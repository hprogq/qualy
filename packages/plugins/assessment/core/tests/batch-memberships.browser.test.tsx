import MyBatchesPage from '../src/client/person/MyBatchesPage.tsx'
import { describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { Effect } from 'effect'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The rounds a person is in, listed outside any one of them.
//
// Each round shows its own clock, with a local reading for the Shanghai device
// when the offsets differ.
const KATHMANDU = 'Asia/Kathmandu'
// 17:15 UTC on 4 September 2025: 23:00 in Kathmandu, 01:15 the next day on
// the device; a year past, so the day is written with its year, the longest
// a moment on this list gets
const JOINED = '2025-09-04T17:15:00.000Z'

const membership = (id: string, timezone: string, includedAt: string) => ({
  batch: {
    id,
    name: `综测 ${id}`,
    status: 'active' as const,
    materialRange: { start: '2025-03-01', end: '2025-09-01' },
    timezone,
    currentPhaseId: null,
    currentPhaseName: null,
    manageable: false,
  },
  membership: {
    status: 'active' as const,
    includedAt,
    excludedAt: null,
    anchorNodeName: '软件学院',
  },
})

const open = async (
  items: ReturnType<typeof membership>[],
  locale: 'zh-CN' | 'en-US' = 'zh-CN',
) => {
  await page.viewport(1280, 800)
  return renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      assessment: {
        listMyBatches: () => Effect.succeed({ items, total: items.length, page: 1, pageSize: 50 }),
      },
    }),
    children: <MyBatchesPage />,
    locale,
  })
}

describe('the rounds a person is in', () => {
  it.each([0, 1, 3])('shows a compact total, not a range, for %i rounds', async (total) => {
    await open(
      Array.from({ length: total }, (_, at) => membership(String(at), 'Asia/Shanghai', JOINED)),
    )
    const pager = page.getByTestId('person-batches-pager')
    await expect.element(pager).toHaveTextContent(`共 ${total} 条`)
    expect(pager.element().textContent).not.toContain('第')
    const footer = pager.element().parentElement!
    expect(footer.getBoundingClientRect().height).toBeLessThanOrEqual(34)
    if (total > 0)
      expect(footer.getBoundingClientRect().height).toBeLessThan(
        page.getByTestId('person-batch').first().element().getBoundingClientRect().height,
      )
  })

  it('replaces memberships when jumping pages and keeps focus and controls on a narrow screen', async () => {
    await page.viewport(320, 800)
    const reads: number[] = []
    try {
      await renderScreen({
        client: fakeClient({
          app: { getManifest: () => Effect.succeed(emptyManifest()) },
          assessment: {
            listMyBatches: ({ query }: { query: { page: string } }) => {
              const current = Number(query.page)
              reads.push(current)
              return Effect.succeed({
                items: [membership(`page-${current}`, 'Asia/Shanghai', JOINED)],
                total: 120,
                page: current,
                pageSize: 50,
              })
            },
          },
        }),
        children: <MyBatchesPage />,
      })
      const pager = page.getByTestId('person-batches-pager')
      await expect.element(pager).toHaveAttribute('data-page', '1')
      await pager.getByRole('button', { name: '3', exact: true }).click()
      await expect.element(pager).toHaveAttribute('data-page', '3')
      expect([...new Set(reads)]).toEqual([1, 3])
      expect(page.getByTestId('person-batch').elements()).toHaveLength(1)
      expect(page.getByTestId('person-batch').element().getAttribute('data-batch-id')).toBe(
        'page-3',
      )
      expect(addressNow()).toContain('batchesPage=3')
      expect(document.activeElement).toBe(page.getByTestId('person-batches').element())
      const rect = pager.element().getBoundingClientRect()
      expect(rect.left).toBeGreaterThanOrEqual(0)
      expect(rect.right).toBeLessThanOrEqual(321)
      expect(pager.element().scrollWidth).toBeLessThanOrEqual(pager.element().clientWidth + 1)
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it('offers the local join time without changing the batch time in the row', async () => {
    await open([membership('far', KATHMANDU, JOINED)])

    await expect.element(page.getByTestId('round-moment')).toBeVisible()
    const moment = page.getByTestId('round-moment').element()
    expect(moment.textContent).toContain('23:00')
    // Use real keyboard navigation; Mantine only opens on visible focus.
    const trigger = moment.querySelector<HTMLElement>('[data-local-time]')!
    expect(trigger.tabIndex).toBe(0)
    await userEvent.tab()
    trigger.focus()
    expect(trigger).toBe(document.activeElement)
    await expect
      .element(page.getByRole('tooltip'))
      .toHaveTextContent('本地时间：2025年9月5日 01:15')
  })

  it.each(['zh-CN', 'en-US'] as const)(
    'keeps the whole moment in its column, in %s',
    async (locale) => {
      await open([membership('far', KATHMANDU, JOINED)], locale)

      await expect.element(page.getByTestId('round-moment')).toBeVisible()
      // The time should still fit with the hint enabled.
      const cell = page.getByTestId('round-moment').element().parentElement!
      expect(cell.scrollWidth).toBeLessThanOrEqual(cell.clientWidth)
    },
  )

  it("leaves a round's moment bare where the device keeps its clock", async () => {
    await open([membership('near', 'Asia/Shanghai', JOINED)])

    await expect.element(page.getByTestId('round-moment')).toBeVisible()
    const moment = page.getByTestId('round-moment').element()
    expect(moment.querySelector('[data-local-time]')).toBeNull()
    expect(moment.textContent).toContain('01:15')
  })
})

// A person's lists that could not be read say so by what went wrong: on the
// page's own ground, in a frame of their own, with another try only where
// another try could answer differently. A failed page can be retried directly.
describe('a person’s list that could not be read', () => {
  const state = () => document.querySelector<HTMLElement>('[data-slot="resource-state"]')

  it('says the rounds could not be read, framed on the page, and asks again', async () => {
    await page.viewport(1280, 800)
    const reads = { fail: true }
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(emptyManifest()) },
        assessment: {
          listMyBatches: () =>
            reads.fail
              ? Effect.fail(apiError('SOMETHING_ELSE'))
              : Effect.succeed({
                  items: [membership('near', 'Asia/Shanghai', JOINED)],
                  total: 1,
                  page: 1,
                  pageSize: 50,
                }),
        },
      }),
      children: <MyBatchesPage />,
    })
    await expect.poll(() => state()?.dataset['state']).toBe('failed')
    // a frame of its own on the bare page, under the page's own heading
    expect(getComputedStyle(state()!).boxShadow).not.toBe('none')
    expect(state()!.querySelector('h2')).not.toBeNull()
    reads.fail = false
    await page.getByRole('button', { name: '重试' }).click()
    await expect.element(page.getByTestId('person-batch')).toBeVisible()
  })
})
