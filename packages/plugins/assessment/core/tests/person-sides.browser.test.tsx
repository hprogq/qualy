import { Effect } from 'effect'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import type { PersonContext } from '@qualy/ui-contract'
import ClaimsSide from '../src/client/person/ClaimsSide.tsx'
import RoundsAside from '../src/client/person/RoundsAside.tsx'
import RoundsSide from '../src/client/person/RoundsSide.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// What the rounds keep about one person, among the sides of them: the rounds
// they take part in and what they filed, of those the reader may look into.

const USER = '88888888-8888-4888-8888-888888888888'
const uuid = (n: number) => `99999999-9999-4999-8999-${String(n).padStart(12, '0')}`
/** a day of it is said without its year */
const thisYear = String(new Date().getFullYear())

const round = (n: number, over: { status?: 'active' | 'excluded'; unit?: string | null } = {}) => ({
  batch: {
    id: uuid(n),
    name: `第 ${String(n)} 次综测`,
    status: 'archived' as const,
    materialRange: { start: '2025-03-01', end: '2025-09-01' },
    timezone: 'Asia/Shanghai',
    currentPhaseId: null,
    currentPhaseName: null,
    manageable: false,
  },
  membership: {
    status: over.status ?? ('active' as const),
    includedAt: `${thisYear}-03-04T01:00:00.000Z`,
    excludedAt: null,
    anchorNodeName: over.unit === undefined ? '软件学院' : over.unit,
  },
})
const claim = (n: number) => ({
  id: uuid(n),
  batchId: uuid(100),
  batchName: '春季综测',
  itemId: uuid(200),
  itemTitle: `第 ${String(n)} 项`,
  status: 'approved' as const,
  source: 'self' as const,
  createdAt: `${thisYear}-03-01T00:00:00.000Z`,
  updatedAt: `${thisYear}-03-01T00:00:00.000Z`,
})
const pageOf = <Item,>(items: readonly Item[], total = items.length, at = 1) => ({
  items,
  total,
  page: at,
  pageSize: 20,
})

const context = (over: Partial<PersonContext> = {}): PersonContext => ({
  userId: USER,
  name: '张三',
  onSection: () => {},
  onChanged: () => {},
  ...over,
})
const show = (children: React.ReactNode, assessment: Record<string, unknown>) =>
  renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [
              { id: 'assessment/batch', path: '/assessment/batches/:batchId', layout: 'blank' },
              {
                id: 'assessment/batch-claims',
                path: '/assessment/batches/:batchId/claims',
                layout: 'blank',
              },
            ],
          }),
      },
      assessment,
    }),
    children,
  })
const cells = () =>
  [...document.querySelectorAll('tbody tr')].map((line) =>
    [...line.querySelectorAll('td')].map((cell) => cell.textContent).join('|'),
  )

beforeEach(() => page.viewport(1280, 800))

describe('the rounds somebody takes part in', () => {
  it('are lines that lead to the round', async () => {
    await show(<RoundsSide context={context()} />, {
      listUserBatches: () =>
        Effect.succeed(pageOf([round(1), round(2, { status: 'excluded', unit: null })])),
    })
    await expect
      .poll(cells)
      .toEqual([
        '第 1 次综测已结束|软件学院|参评中|3月4日',
        '第 2 次综测已结束|所在单位已不存在|已移出名单|3月4日',
      ])
    await page.getByText('第 1 次综测').click()
    await expect.poll(addressNow).toBe(`/assessment/batches/${uuid(1)}`)
  })

  it('are told beside who they are, the latest of them, and lead to all', async () => {
    const onSection = vi.fn()
    const listUserBatches = vi.fn(() => Effect.succeed(pageOf([round(1)], 9)))
    await show(<RoundsAside context={context({ onSection })} />, { listUserBatches })
    await expect
      .element(page.getByRole('link', { name: '第 1 次综测' }))
      .toHaveAttribute('href', `/assessment/batches/${uuid(1)}`)
    expect(listUserBatches).toHaveBeenCalledWith({
      params: { userId: USER },
      query: { page: '1', limit: '3' },
    })
    await page.getByRole('button', { name: '查看全部' }).click()
    expect(onSection).toHaveBeenCalledWith('assessment/rounds')
  })
})

describe('what somebody filed', () => {
  it('leads to each claim in its own round', async () => {
    await show(<ClaimsSide context={context()} />, {
      listUserEntries: () => Effect.succeed(pageOf([claim(1)])),
    })
    await expect.poll(cells).toEqual(['第 1 项春季综测|已通过|本人申报|3月1日 08:00'])
    await page.getByText('第 1 项').click()
    await expect.poll(addressNow).toBe(`/assessment/batches/${uuid(100)}/claims?claim=${uuid(1)}`)
  })

  it('says that another page could not be read, and reads that page again', async () => {
    let away = true
    await show(<ClaimsSide context={context()} />, {
      listUserEntries: ({ query }: { query: { page: string } }) =>
        Effect.suspend(() =>
          query.page === '1' || !away
            ? Effect.succeed(pageOf([claim(Number(query.page))], 40, Number(query.page)))
            : Effect.fail(apiError('SOMETHING_ELSE')),
        ),
    })
    await expect.poll(cells).toHaveLength(1)
    await page.getByRole('button', { name: '2', exact: true }).click()
    const again = page.getByRole('button', { name: '重试' })
    await expect.element(again).toBeVisible()
    away = false
    await again.click()
    await expect.poll(() => cells()[0]).toContain('第 2 项')
  })

  it('offers no other try where the reader may not read it', async () => {
    await show(<ClaimsSide context={context()} />, {
      listUserEntries: () => Effect.fail(apiError('ACCESS_DENIED')),
    })
    await expect
      .poll(() =>
        document.querySelector('[data-slot="resource-state"]')?.getAttribute('data-state'),
      )
      .toBe('denied')
    expect(page.getByRole('button', { name: '重试' }).elements()).toHaveLength(0)
  })
})
