import { Effect } from 'effect'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import MyBatchesPage from '../src/client/person/MyBatchesPage.tsx'
import MyRoundsAside from '../src/client/person/MyRoundsAside.tsx'
import MyRoundsFigure from '../src/client/person/MyRoundsFigure.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The rounds the reader takes part in, under their own account: a line to each
// that leads into it, how many there are beside the page that lists them, and
// the latest beside who they are.

const uuid = (n: number) => `99999999-9999-4999-8999-${String(n).padStart(12, '0')}`
const round = (
  n: number,
  over: { status?: 'active' | 'excluded'; phase?: string | null } = {},
) => ({
  batch: {
    id: uuid(n),
    name: `第 ${String(n)} 次综测`,
    status: 'active' as const,
    materialRange: { start: '2025-03-01', end: '2025-09-01' },
    // three quarters of an hour from anywhere else
    timezone: 'Asia/Kathmandu',
    currentPhaseId: uuid(500),
    currentPhaseName: over.phase === undefined ? '材料审核' : over.phase,
    manageable: false,
  },
  membership: {
    status: over.status ?? ('active' as const),
    // the evening of the fourth where the round is held, the fifth where it is read
    includedAt: '2025-09-04T17:15:00.000Z',
    excludedAt: null,
    anchorNodeName: '软件学院',
  },
})
const pageOf = <Item,>(items: readonly Item[], total = items.length, at = 1) => ({
  items,
  total,
  page: at,
  pageSize: 20,
})
const show = (listMyBatches: unknown, children: React.ReactNode = <MyBatchesPage />) =>
  renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [
              { id: 'assessment/batch', path: '/assessment/batches/:batchId', layout: 'blank' },
              { id: 'assessment/account-batches', path: '/account/batches', layout: 'blank' },
            ],
          }),
      },
      assessment: { listMyBatches },
    }),
    children,
  })
const cells = () =>
  [...document.querySelectorAll('tbody tr')].map((line) =>
    [...line.querySelectorAll('td')].map((cell) => cell.textContent).join('|'),
  )

beforeEach(() => page.viewport(1280, 800))

describe('the reader’s rounds', () => {
  it('are lines that lead into each, on the calendar of the round', async () => {
    await show(() =>
      Effect.succeed(pageOf([round(1), round(2, { status: 'excluded', phase: null })])),
    )
    await expect
      .poll(cells)
      .toEqual([
        '第 1 次综测进行中|材料审核|软件学院|参评中|2025年9月4日',
        '第 2 次综测进行中||软件学院|已移出名单|2025年9月4日',
      ])
    await page.getByText('第 1 次综测').click()
    await expect.poll(addressNow).toBe(`/assessment/batches/${uuid(1)}`)
  })

  it('keep the page that is open in the address', async () => {
    const read = vi.fn(({ query }: { query: { page: string } }) =>
      Effect.succeed(pageOf([round(Number(query.page))], 60, Number(query.page))),
    )
    await show(read)
    await page.getByRole('button', { name: '3', exact: true }).click()
    await expect.poll(() => cells()[0]).toContain('第 3 次综测')
    expect(addressNow()).toContain('page=3')
    expect(read).toHaveBeenLastCalledWith({ query: { page: '3', limit: '20' } })
  })

  it('say what is there to come where there are none, and what went wrong where they were not read', async () => {
    let away = true
    await show(() =>
      Effect.suspend(() =>
        away ? Effect.fail(apiError('SOMETHING_ELSE')) : Effect.succeed(pageOf([])),
      ),
    )
    const again = page.getByRole('button', { name: '重试' })
    await expect.element(again).toBeVisible()
    away = false
    await again.click()
    await expect.element(page.getByText('加入批次后将在此显示')).toBeVisible()
  })

  it('are a list in the hand, with the phase each is in', async () => {
    await page.viewport(390, 844)
    await show(() => Effect.succeed(pageOf([round(1)])))
    const line = page.getByRole('button', { name: /第 1 次综测/ })
    await expect.element(line).toMatchTextContent('材料审核')
    await line.click()
    await expect.poll(addressNow).toBe(`/assessment/batches/${uuid(1)}`)
  })
})

describe('beside the reader’s account', () => {
  it('counts them at the end of their own section, and of no other', async () => {
    await show(
      () => Effect.succeed(pageOf([round(1)], 7)),
      <>
        <i data-testid="own">
          <MyRoundsFigure context={{ navigationId: 'assessment/account-batches' }} />
        </i>
        <i data-testid="other">
          <MyRoundsFigure context={{ navigationId: 'auth/account/profile' }} />
        </i>
      </>,
    )
    await expect.element(page.getByTestId('own')).toHaveTextContent('7')
    expect(page.getByTestId('other').element().textContent).toBe('')
  })

  it('names the latest of them, and leads to all', async () => {
    await show(() => Effect.succeed(pageOf([round(1)], 7)), <MyRoundsAside />)
    await expect
      .element(page.getByRole('link', { name: '第 1 次综测' }))
      .toHaveAttribute('href', `/assessment/batches/${uuid(1)}`)
    await expect
      .element(page.getByRole('link', { name: '查看全部' }))
      .toHaveAttribute('href', '/account/batches')
  })
})
