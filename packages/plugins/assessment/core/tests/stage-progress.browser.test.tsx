import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import BatchContextBar from '../src/client/batch/BatchContextBar.tsx'
import { BatchFlow } from '../src/client/batch/BatchFlow.tsx'
import { BatchLocalTime, BatchZone } from '../src/client/batch/BatchZone.tsx'
import { batch, BATCH_ID, ENTRY_PHASE_ID, screen } from './support/batch-pages.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// How far a round has got, as anybody in it reads that, and its times beside
// the reader's own.

describe('the stage progress', () => {
  const HOUR = 3600_000
  const at = (ms: number) => new Date(Date.now() + ms).toISOString()
  const names = ['学业成绩', '学科竞赛获奖', '志愿服务', '语言技能证书', '社会实践', '文体活动']
  const flow = (
    count: number,
    people: { limited: boolean; you?: boolean | null } = { limited: false },
  ) => [
    {
      phaseId: 'entry',
      displayName: '正式填报',
      description: '',
      entryNote: '',
      status: 'current' as const,
      entry: { kind: 'entered' as const, at: at(-HOUR) },
      operations: ['assessment.entry.submit'] as const,
    },
    {
      phaseId: 'supplement',
      displayName: '补充提交',
      description: '',
      entryNote: '待复审结束后确定',
      status: 'future' as const,
      entry: { kind: 'pending' as const, at: null },
      operations: [],
      scope: {
        items: names.slice(0, count).map((title, index) => ({ id: `i${index}`, title })),
        participantsLimited: people.limited,
        includesReader: people.you ?? null,
      },
    },
  ]
  const mount = (count: number, people?: { limited: boolean; you?: boolean | null }) =>
    renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      children: (
        <BatchZone zone="Asia/Shanghai">
          <BatchFlow timeline={flow(count, people)} />
        </BatchZone>
      ),
    })

  it('names a few of the items a stage opens, and the rest on request', async () => {
    await mount(6)
    const items = page.getByTestId('stage-scope-items')
    await expect.element(items).toHaveAttribute('data-count', '6')
    await expect.element(items).toHaveAttribute('data-named', '3')
    const toggle = items.getByRole('button')
    await expect.element(toggle).toHaveAttribute('aria-expanded', 'false')

    await toggle.click()
    await expect.element(items).toHaveAttribute('data-named', '6')
    await expect.element(toggle).toHaveAttribute('aria-expanded', 'true')
    // the names are the fixture's own
    expect(items.element().textContent).toContain(names.at(-1)!)
  })

  it('opens a stage’s own read-only action list, including stages with no available action', async () => {
    await mount(3)
    const triggers = page.getByTestId('stage-operations')
    const date = page.getByTestId('stage-when').nth(0).element()
    const box = date.getBoundingClientRect()
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    expect(hit?.closest('button')).toBe(triggers.nth(0).element())
    ;(hit as HTMLElement).click()
    const panel = page.getByRole('dialog')
    await expect.element(panel).toBeVisible()
    const close = panel.getByRole('button', { name: '关闭' })
    const heading = panel.getByRole('heading')
    const center = (node: Element) => {
      const rect = node.getBoundingClientRect()
      return rect.y + rect.height / 2
    }
    expect(Math.abs(center(close.element()) - center(heading.element()))).toBeLessThan(1)
    expect(panel.element().querySelectorAll('li[data-operation]')).toHaveLength(1)
    expect(panel.element().querySelector('li')?.dataset['operation']).toBe(
      'assessment.entry.submit',
    )
    await userEvent.keyboard('{Escape}')
    await expect.element(panel).not.toBeInTheDocument()
    await triggers.nth(1).click()
    await expect.element(panel).toBeVisible()
    expect(panel.element().querySelectorAll('li[data-operation]')).toHaveLength(0)
    await expect.element(panel.getByText('待复审结束后确定', { exact: true })).toBeVisible()
    await close.click()
    await expect.element(panel).not.toBeInTheDocument()
  })

  it('opens the timeline of the round from its header', async () => {
    await page.viewport(1280, 800)
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: [
                { id: 'assessment/batches', path: '/assessment/batches', layout: 'admin' },
                {
                  id: 'assessment/batch-phases',
                  path: '/assessment/batches/:batchId/phases',
                  layout: 'admin',
                },
              ],
            }),
        },
        assessment: {
          getBatch: () => Effect.succeed({ batch: batch() }),
          getTimeline: () => Effect.succeed({ timeline: flow(0) }),
          listBatches: () => Effect.succeed({ items: [], total: 0 }),
        },
      }),
      routes: [
        { path: '/assessment/batches', element: <p>batches</p> },
        {
          path: '/assessment/batches/:batchId/phases',
          element: <BatchContextBar />,
        },
      ],
      route: `/assessment/batches/${BATCH_ID}/phases`,
    })
    const header = page.getByTestId('stage-key')
    await expect.element(header).toBeVisible()
    await header.click()
    const timeline = page.getByRole('dialog', { name: '阶段进度' })
    await expect.element(timeline).toBeVisible()
    await expect.element(timeline.getByTestId('stage-operations').first()).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(timeline).not.toBeInTheDocument()
  })

  it('names every item when there are only a few', async () => {
    await mount(3)
    const items = page.getByTestId('stage-scope-items')
    await expect.element(items).toHaveAttribute('data-named', '3')
    expect(items.getByRole('button').elements()).toHaveLength(0)
  })

  it('tells a participant whether a stage kept to some people admits them', async () => {
    await mount(1, { limited: true, you: true })
    await expect.element(page.getByTestId('stage-scope')).toHaveAttribute('data-reader', 'in')
  })

  it('tells a participant a stage kept to some people leaves them out', async () => {
    await mount(1, { limited: true, you: false })
    await expect.element(page.getByTestId('stage-scope')).toHaveAttribute('data-reader', 'out')
  })

  it('says only that people are limited to a reader on no roster', async () => {
    await mount(1, { limited: true, you: null })
    const scope = page.getByTestId('stage-scope')
    await expect.element(scope).toHaveAttribute('data-people', 'limited')
    expect(scope.element().hasAttribute('data-reader')).toBe(false)
  })
})

describe('a time of the round beside the reader’s own', () => {
  // two and a quarter hours behind the clock the tests run on, which no other zone is
  const ZONE = 'Asia/Kathmandu'

  it('keeps each local time endpoint on its own line with balanced padding', async () => {
    await page.viewport(320, 800)
    try {
      await renderScreen({
        client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
        children: (
          <BatchLocalTime
            zone="UTC"
            at="2026-09-09T16:00:00.000Z"
            until={Date.parse('2026-09-30T16:00:00.000Z')}
          >
            9月9日 16:00 – 9月30日 16:00
          </BatchLocalTime>
        ),
      })
      await page.getByText('9月9日 16:00 – 9月30日 16:00').hover()
      const tip = page.getByRole('tooltip')
      await expect
        .element(tip)
        .toHaveTextContent('本地时间：2026年9月10日 00:00 至 2026年10月1日 00:00')
      const box = tip.element()
      const endpoint = (label: string) => {
        const range = document.createRange()
        range.selectNodeContents(tip.getByText(label, { exact: true }).element())
        expect(range.getClientRects().length).toBe(1)
        return range.getBoundingClientRect()
      }
      const start = endpoint('本地时间：2026年9月10日 00:00')
      const end = endpoint('至 2026年10月1日 00:00')
      expect(start.bottom).toBeLessThanOrEqual(end.top)
      expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth + 1)
      const bounds = box.getBoundingClientRect()
      for (const words of [start, end]) {
        const left = words.left - bounds.left
        const right = bounds.right - words.right
        expect(Math.min(left, right)).toBeGreaterThan(0)
        expect(Math.abs(left - right)).toBeLessThan(2)
      }
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it('offers local time for a planned batch start in the context bar', async () => {
    await page.viewport(1280, 800)
    const opens = '2030-09-04T17:15:00.000Z'
    await screen({
      getBatch: () => Effect.succeed({ batch: batch({ status: 'active', timezone: ZONE }) }),
      getTimeline: () =>
        Effect.succeed({
          timeline: [
            {
              phaseId: ENTRY_PHASE_ID,
              displayName: '正式填报',
              description: '',
              entryNote: '',
              status: 'future' as const,
              entry: { kind: 'planned' as const, at: opens },
            },
          ],
        }),
    })

    const clock = page.getByTestId('stage-clock')
    await expect.element(clock).toHaveAttribute('data-span', 'starts')
    const planned = clock.getByText('2030年9月4日 23:00', { exact: true })
    await expect.element(planned).toHaveAttribute('data-local-time', '')
    await planned.hover()
    await expect
      .element(page.getByRole('tooltip'))
      .toHaveTextContent('本地时间：2030年9月5日 01:15')
  })
})
