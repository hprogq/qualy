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
  collections: Readonly<Record<string, readonly unknown[]>> = {},
) =>
  renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: PAGES,
            collections,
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
        <Route path="/assessment/batches" element={<p>every round</p>} />
        <Route path="/library" element={<p>library</p>} />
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

describe('the way out of it', () => {
  const TIMES = { getTimeline: () => Effect.succeed({ timeline: running(39 * HOUR) }) }
  const app = (id: string, label: string, path: string, icon: string) => ({
    group: { id: `app/${id}`, label, icon },
    page: {
      id: `nav/${id}`,
      label,
      group: `app/${id}`,
      target: { kind: 'page', pageId: `${id}/first`, path },
    },
  })
  const APPS = [
    app('assessment', '测评', '/assessment/batches', 'list-checks'),
    app('library', '资源库', '/library', 'library'),
    app('organization', '组织与权限', '/organization/users', 'users'),
  ]
  const COLLECTIONS = {
    'app-shell/navigation-groups': APPS.map(({ group }) => group),
    'app-shell/navigation-primary': APPS.map(({ page: first }) => first),
  }
  const out = () => page.getByRole('link', { name: '返回全部测评' })
  // drawn for a rail and for a folded one, and only what is on screen has a role
  const over = () => page.getByRole('link', { name: '测评批次', exact: true })

  it('stands over the name in a rail and in a folded one, by the name of the page it leads to', async () => {
    let answer!: (value: { timeline: ReturnType<typeof running> }) => void
    const timeline = new Promise<{ timeline: ReturnType<typeof running> }>((done) => {
      answer = done
    })
    await page.viewport(1440, 844)
    await inShell({ getTimeline: () => Effect.promise(() => timeline) })
    // from before anything of the round has come, and in the same place after
    await expect.element(page.getByTestId('round-head')).toHaveAttribute('data-loading', 'true')
    await expect.element(over()).toHaveTextContent('测评批次')
    await expect.element(over()).toHaveAttribute('href', '/assessment/batches')
    const before = over().element().getBoundingClientRect()
    answer({ timeline: running(39 * HOUR) })
    const name = page.getByTestId('round-name')
    await expect.element(name).toBeVisible()
    expect(over().element().getBoundingClientRect()).toEqual(before)
    expect(before.bottom).toBeLessThanOrEqual(name.element().getBoundingClientRect().top)
    // its arrow begins where the words under it do
    const arrow = over().element().querySelector('svg')!.getBoundingClientRect()
    const words = name.element().querySelector('[title]')!.getBoundingClientRect()
    expect(Math.abs(arrow.left - words.left)).toBeLessThan(2)

    await page.viewport(1024, 844)
    await expect.element(over()).toHaveTextContent('测评批次')
    const folded = over().element().getBoundingClientRect()
    expect([folded.width, folded.height]).toEqual([72, 52])
    await over().click()
    await expect.element(page.getByText('every round')).toBeVisible()
  })

  it('leads to every round from the edge of a phone, from before anything of this one has come', async () => {
    await page.viewport(390, 844)
    await inShell({ getTimeline: () => Effect.never })
    await expect.element(page.getByTestId('round-head')).toHaveAttribute('data-loading', 'true')
    await expect.element(out()).toHaveAttribute('href', '/assessment/batches')
    // a thumb finds it at the edge of the window
    const { left, width, height } = out().element().getBoundingClientRect()
    expect(left).toBeLessThan(16)
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(36)
    await out().click()
    await expect.element(page.getByText('every round')).toBeVisible()
  })

  it('offers no other application beside a page, where they stand over it', async () => {
    await inShell(TIMES, undefined, undefined, COLLECTIONS)
    await expect.element(page.getByTestId('round-name')).toBeVisible()
    expect(out().elements()).toHaveLength(0)
    await page.getByTestId('round-name').click()
    const rounds = page.getByRole('dialog', { name: '切换批次' })
    await expect.element(rounds.getByRole('link', { name: '全部测评' })).toBeVisible()
    expect(rounds.getByRole('navigation', { name: '其他应用' }).elements()).toHaveLength(0)
  })

  it('goes over to another application from the name as well', async () => {
    await page.viewport(390, 844)
    await inShell(TIMES, undefined, undefined, COLLECTIONS)
    await page.getByRole('button', { name: /^切换批次/ }).click()
    const others = page.getByRole('dialog').getByRole('navigation', { name: '其他应用' })
    // the rounds are behind 「全部测评」 already
    await expect
      .poll(() =>
        others
          .getByRole('link')
          .elements()
          .map((one) => one.textContent),
      )
      .toEqual(['资源库', '组织与权限'])
    await others.getByRole('link', { name: '资源库' }).click()
    await expect.element(page.getByText('library')).toBeVisible()
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
  })

  it('offers no other application where the reader has none', async () => {
    await page.viewport(390, 844)
    await inShell(TIMES, undefined, undefined, {
      'app-shell/navigation-groups': [APPS[0]!.group],
      'app-shell/navigation-primary': [APPS[0]!.page],
    })
    await page.getByRole('button', { name: /^切换批次/ }).click()
    await expect.element(page.getByRole('link', { name: '全部测评' })).toBeVisible()
    expect(page.getByRole('navigation', { name: '其他应用' }).elements()).toHaveLength(0)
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
