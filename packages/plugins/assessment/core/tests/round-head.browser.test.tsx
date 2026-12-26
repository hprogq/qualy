import { Effect } from 'effect'
import { lazy } from 'react'
import { Route, Routes } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import WorkspaceShell from '@qualy/plugin-layout-default/client/WorkspaceShell'
import { closeTimes } from '../src/client/times/open.ts'
import {
  assessmentStubs,
  at,
  batch,
  BATCH_ID,
  HOUR,
  PAGES,
  RoundHead,
  running,
  screen,
} from './support/batch-pages.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The head of a round: which one is open and where it is, across a rail, over
// a folded one and across a phone.

type Stubs = Parameters<typeof assessmentStubs>[0]

const ACTIVE = { getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }) }
const inShell = (
  over: Stubs,
  head = lazy(async () => ({ default: RoundHead })),
  route = 'phases',
) =>
  renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: PAGES,
            slots: { 'workspace-shell/context': [{ id: 'assessment/batch-context', order: 0 }] },
          }),
      },
      assessment: assessmentStubs({ ...ACTIVE, ...over }),
    }),
    registry: { slots: { 'workspace-shell/context': { 'assessment/batch-context': head } } },
    route: `/assessment/batches/${BATCH_ID}/${route}`,
    children: (
      <Routes>
        <Route element={<WorkspaceShell />}>
          <Route path="/assessment/batches/:batchId" element={<p>front</p>} />
          <Route path="/assessment/batches/:batchId/phases" element={<p>phases</p>} />
        </Route>
      </Routes>
    ),
  })

afterEach(async () => {
  closeTimes()
  await page.viewport(1280, 800)
})

describe('what is left of the stage', () => {
  const left = page.getByTestId('stage-left')
  it.each([
    [27 * HOUR + 30 * 60_000, '剩余 1 天 3 小时', 'open'],
    // nothing under the larger unit is not said
    [72 * HOUR + 30_000, '剩余 3 天', 'open'],
    [3 * HOUR + 30_000, '剩余 3 小时', 'soon'],
    [39 * 60_000 + 20_000, '剩余 39 分钟', 'soon'],
  ])('is said in its two largest units, %i', async (ms, said, loud) => {
    await screen({ ...ACTIVE, getTimeline: () => Effect.succeed({ timeline: running(ms) }) })
    await expect.element(left).toHaveTextContent(said)
    await expect.element(left).toHaveAttribute('data-loud', loud)
  })

  it('goes by the second in its last ten minutes', async () => {
    await screen({
      ...ACTIVE,
      getTimeline: () => Effect.succeed({ timeline: running(9 * 60_000) }),
    })
    await expect.element(left).toHaveAttribute('data-loud', 'last')
    await expect.element(left).toMatchTextContent(/剩余 08:5\d/)
    const first = left.element().textContent
    await expect.poll(() => left.element().textContent, { timeout: 3000 }).not.toBe(first)
  })

  it('is how long it has gone on where nobody has set an end', async () => {
    const [current] = running(HOUR)
    await screen({ ...ACTIVE, getTimeline: () => Effect.succeed({ timeline: [current!] }) })
    await expect.element(left).toHaveTextContent('已进行 1 小时')
  })
})

describe('its shapes', () => {
  const TIMES = { getTimeline: () => Effect.succeed({ timeline: running(39 * HOUR) }) }
  const LONG = '2025–2026 学年本科生综合素质测评及年度奖学金评定批次'

  it('stands across the rail of a desk, over a folded one on a tablet, and across a phone', async () => {
    await inShell({
      ...TIMES,
      getBatch: () => Effect.succeed({ batch: batch({ status: 'active', name: LONG }) }),
    })
    const head = page.getByTestId('round-head')
    await expect.element(head.getByTestId('stage-key')).toBeVisible()
    for (const width of [1920, 1440, 1280, 1279, 1024, 834, 768, 767, 390, 320]) {
      await page.viewport(width, 844)
      await new Promise<void>((painted) =>
        requestAnimationFrame(() => requestAnimationFrame(() => painted())),
      )
      const seen = [...head.element().children].filter(
        (one) => one.getBoundingClientRect().height > 0,
      )
      // one of the three, and nothing of it out of its room
      expect(seen, `${String(width)}px`).toHaveLength(1)
      const room = seen[0]!.getBoundingClientRect()
      expect(room.left).toBeGreaterThanOrEqual(0)
      expect(seen[0]!.scrollWidth).toBeLessThanOrEqual(seen[0]!.clientWidth + 1)
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
      expect(room.width).toBeLessThanOrEqual(width >= 1280 ? 236 : width >= 768 ? 88 : width)
    }
  })

  it('keeps the head of a phone as tall as it will be, before any of it has come', async () => {
    await page.viewport(390, 844)
    let load!: (value: { default: typeof RoundHead }) => void
    let answer!: (value: { timeline: ReturnType<typeof running> }) => void
    const timeline = new Promise<{ timeline: ReturnType<typeof running> }>((done) => {
      answer = done
    })
    await inShell(
      { getTimeline: () => Effect.promise(() => timeline) },
      lazy(() => new Promise((done) => (load = done))),
    )
    await expect.element(page.getByTestId('head-bones')).toBeVisible()
    const tall = () => page.getByTestId('workspace-rail').element().getBoundingClientRect().height
    const before = tall()
    load({ default: RoundHead })
    await expect.element(page.getByTestId('round-head')).toHaveAttribute('data-loading', 'true')
    expect(tall()).toBe(before)
    answer({ timeline: running(39 * 60_000) })
    await expect.element(page.getByRole('button', { name: '时间安排' })).toBeVisible()
    expect(tall()).toBe(before)
  })

  it('leaves the stage to the front page of a phone, which says it itself', async () => {
    await page.viewport(390, 844)
    await inShell(TIMES, undefined, '')
    await expect.element(page.getByText(batch().name).last()).toBeVisible()
    expect(document.querySelector('[data-quiet]')).not.toBeNull()
  })
})

describe('what is done with it', () => {
  it('opens the timetable from the strip, in the way its reader last chose', async () => {
    await inShell({ getTimeline: () => Effect.succeed({ timeline: running(39 * HOUR) }) })
    await page.getByTestId('stage-key').click()
    const times = page.getByRole('dialog', { name: '时间安排' })
    await expect.element(times.getByTestId('times-table')).toBeVisible()
    await times.getByRole('button', { name: '按操作' }).click()
    await userEvent.keyboard('{Escape}')
    await expect.element(times).not.toBeInTheDocument()
    await page.getByTestId('stage-key').click()
    await expect
      .element(times.getByRole('button', { name: '按操作' }))
      .toHaveAttribute('aria-pressed', 'true')
    await times.getByRole('button', { name: '按阶段' }).click()
  })

  it('opens another round from the name, each with what is left of its stage', async () => {
    const other = { ...batch({ name: '推免综合评价', status: 'active' }), id: PAGES[0]!.id }
    await inShell({
      getTimeline: () => Effect.succeed({ timeline: running(39 * HOUR) }),
      listBatches: () =>
        Effect.succeed({
          items: [other, batch({ status: 'active' })].map((row) => ({
            ...row,
            timeline: running(50 * HOUR),
          })),
          total: 2,
        }),
    })
    await page.getByTestId('round-name').click()
    const rounds = page.getByRole('dialog', { name: '切换批次' })
    // the open one first, whatever order they come in
    await expect.element(rounds.getByRole('listitem').first()).toMatchTextContent(batch().name)
    await expect
      .element(rounds.getByRole('listitem').nth(1))
      .toMatchTextContent('推免综合评价正式填报剩余 2 天 1 小时')
  })

  it('tells the stage that begins while somebody has the round open', async () => {
    const begun = Date.now()
    const [current, next] = running(1500)
    const later = [
      { ...current!, status: 'ended' as const },
      { ...next!, status: 'current' as const, entry: { kind: 'entered' as const, at: at(0) } },
    ]
    await inShell({
      getTimeline: () =>
        Effect.sync(() => ({
          timeline: Date.now() - begun < 1500 ? [current!, next!] : later,
        })),
    })
    await expect.element(page.getByTestId('stage-key')).toMatchTextContent(/^正式填报/)
    await expect
      .element(page.getByText(`已进入「${next!.displayName}」阶段`), { timeout: 8000 })
      .toBeVisible()
    await expect
      .element(page.getByTestId('stage-key'))
      .toMatchTextContent(new RegExp(`^${next!.displayName}`))
  })
})
