import { Effect } from 'effect'
import { lazy } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'
import { commands, page } from 'vitest/browser'
import WorkspaceShell from '@qualy/plugin-layout-default/client/WorkspaceShell'
import { UiProvider } from '@qualy/ui/provider'
import { DocumentNow } from '@qualy/web-runtime'
import { BatchProgress } from '../src/client/batch/BatchProgress.tsx'
import {
  assessmentStubs,
  batch,
  BATCH_ID,
  BatchContextBar,
  HOUR,
  PAGES,
  running,
  screen,
} from './support/batch-pages.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// How long a stage has left, wherever it is said.

/** Rows below the clipping line do not paint. The last fitting row wins. */
function paintedClock(clock: Element): HTMLElement {
  const top = clock.getBoundingClientRect().top
  return [...clock.querySelectorAll<HTMLElement>('[data-slot="context-clock-row"]')].findLast(
    (row) => Math.abs(row.getBoundingClientRect().top - top) < 1,
  )!
}

describe('the countdown', () => {
  it('paints the same complete clock at wide and narrow widths before and after hydration', async () => {
    await commands.emulateMedia({ reducedMotion: 'no-preference' })
    const html = document.documentElement
    const locale = html.getAttribute('data-locale')
    html.setAttribute('data-locale', 'zh-CN')
    const host = document.createElement('div')
    host.style.fontSize = '14px'
    document.body.append(host)
    const errors: unknown[] = []
    let root: ReturnType<typeof hydrateRoot> | undefined
    try {
      const now = Date.now()
      const content = (
        <UiProvider scheme="light">
          <DocumentNow at={now}>
            <BatchProgress context="bar" timeline={running(27 * HOUR + 30 * 60_000)} />
          </DocumentNow>
        </UiProvider>
      )
      host.innerHTML = renderToString(content)
      const clock = host.querySelector<HTMLElement>('[data-testid="stage-clock"]')!
      const sample = (width: number) => {
        host.style.width = `${width}px`
        const row = paintedClock(clock)
        const text = row.querySelector<HTMLElement>('[data-slot="context-clock-text"]')!
        const bounds = text.getBoundingClientRect()
        const lane = clock.getBoundingClientRect()
        expect(bounds.left).toBeGreaterThanOrEqual(lane.left - 1)
        expect(bounds.right).toBeLessThanOrEqual(lane.right + 1)
        // A row can fit geometrically yet leak positioned badges over the
        // winning row. Check which row is actually on top at those points.
        const stageNames = clock.querySelectorAll('[data-slot="context-stage"]')
        for (const stageName of stageNames) {
          const at = stageName.getBoundingClientRect()
          const x = at.left + at.width / 2
          const y = at.top + at.height / 2
          if (x < lane.left || x >= lane.right || y < lane.top || y >= lane.bottom) continue
          expect(document.elementFromPoint(x, y)?.closest('[data-slot="context-clock-row"]')).toBe(
            row,
          )
        }
        expect(clock.getAnimations({ subtree: true })).toHaveLength(0)
        return [
          row.dataset['form'],
          row.querySelector('[data-slot="context-stage"]') !== null,
          row.querySelector('[data-slot="current-stage-label"]') !== null,
          row.querySelector('svg') !== null,
          text.textContent,
        ]
      }
      const widths = [58, 82, 160, 215, 320]
      const before = widths.map(sample)
      expect(before).toEqual([
        ['single', false, false, false, '剩余 1 天'],
        ['single', false, false, true, '剩余 1 天'],
        ['single', true, false, false, '剩余 1 天'],
        ['full', true, false, false, '剩余 1 天 3 小时'],
        ['full', true, true, true, '剩余 1 天 3 小时'],
      ])
      root = hydrateRoot(host, content, { onRecoverableError: (error) => errors.push(error) })
      await new Promise<void>((paint) =>
        requestAnimationFrame(() => requestAnimationFrame(() => paint())),
      )
      expect(widths.map(sample)).toEqual(before)
      expect(host.querySelector('[data-testid="stage-clock"]')).toBe(clock)
      expect(errors).toEqual([])
    } finally {
      root?.unmount()
      host.remove()
      if (locale === null) html.removeAttribute('data-locale')
      else html.setAttribute('data-locale', locale)
      await commands.emulateMedia({ reducedMotion: 'reduce' })
    }
  })

  it.each([
    ['zh-CN', '2025–2026 学年本科生综合素质测评及年度奖学金评定批次', '复审审核期'],
    [
      'en-US',
      '2025–2026 Annual Undergraduate Assessment and Scholarships',
      'Departmental Re-review and Independent Verification',
    ],
  ] as const)(
    'keeps the countdown and only shows a stage that fits in %s',
    async (locale, name, phase) => {
      const [current, next] = running(39 * HOUR)
      const timeline = [{ ...current!, displayName: phase }, next!]
      await page.viewport(1920, 900)
      await screen(
        {
          getBatch: () => Effect.succeed({ batch: batch({ name, status: 'active' }) }),
          getTimeline: () => Effect.succeed({ timeline }),
        },
        `/assessment/batches/${BATCH_ID}/phases`,
        locale,
      )
      const context = page.getByTestId('batch-context-bar')
      const clock = context.getByTestId('stage-clock')
      const title = context.getByText(name, { exact: true })
      try {
        await expect.element(clock).toBeVisible()
        for (const width of [1920, 1440, 1280, 1024, 900, 834, 800, 768, 767, 500, 390, 320]) {
          await page.viewport(width, 900)
          await expect.element(clock).toBeVisible()
          await expect.element(title).toHaveAttribute('title', name)
          // The viewport command can return before the new frame's resize
          // observers have run. Inspect the geometry once that frame paints.
          await new Promise<void>((paint) =>
            requestAnimationFrame(() => requestAnimationFrame(() => paint())),
          )
          const root = context.element()
          const ticker = clock.element()
          const lane = ticker.getBoundingClientRect()
          const row = paintedClock(ticker)
          const time = row.getBoundingClientRect()
          const phaseGroup = row.querySelector('[data-slot="context-stage"]')
          const titleBounds = title.element().getBoundingClientRect()
          expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1)
          expect(titleBounds.width).toBeGreaterThan(60)
          expect(time.right).toBeLessThanOrEqual(lane.right + 1)
          expect(time.width, `${width}px`).toBeGreaterThan(50)
          const words = row.querySelector<HTMLElement>('[data-slot="context-clock-text"]')!
          const wordBox = words.getBoundingClientRect()
          expect(wordBox.left).toBeGreaterThanOrEqual(time.left - 1)
          expect(wordBox.right).toBeLessThanOrEqual(time.right + 1)
          expect(
            Math.abs(
              words.getBoundingClientRect().top +
                words.offsetHeight / 2 -
                (lane.top + lane.height / 2),
            ),
          ).toBeLessThan(2)
          expect(words.scrollWidth).toBeLessThanOrEqual(words.clientWidth + 1)
          if (width === 1920) {
            expect(phaseGroup?.getBoundingClientRect().top).toBeGreaterThanOrEqual(lane.top)
            expect(phaseGroup?.querySelector('[data-slot="badge"]')).not.toBeNull()
            expect(phaseGroup?.querySelector('[data-slot="current-stage-label"]')).not.toBeNull()
          }
          if (width === 320) {
            if (locale === 'en-US') expect(phaseGroup).toBeNull()
            else expect(phaseGroup?.getBoundingClientRect().top).toBeGreaterThanOrEqual(lane.top)
            expect(
              phaseGroup?.querySelector('[data-slot="current-stage-label"]') ?? null,
            ).toBeNull()
          }
          if (width >= 768) expect(titleBounds.right).toBeLessThan(time.left)
          else {
            // the corner the shell lays its two keys over stays clear
            const named = title.element().closest('button')!.getBoundingClientRect()
            expect(named.right, `${width}px`).toBeLessThanOrEqual(width - 16 - 72)
          }
        }
      } finally {
        await page.viewport(1280, 800)
      }
    },
  )

  it('reserves the mobile flow height before the context module loads', async () => {
    await page.viewport(390, 844)
    let load!: (value: { default: typeof BatchContextBar }) => void
    const modulePending = new Promise<{ default: typeof BatchContextBar }>((resolve) => {
      load = resolve
    })
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: PAGES,
              slots: { 'workspace-shell/context': [{ id: 'assessment/batch-context', order: 0 }] },
            }),
        },
        assessment: assessmentStubs({
          getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
          getTimeline: () => Effect.succeed({ timeline: running(39 * 60_000) }),
        }),
      }),
      registry: {
        slots: {
          'workspace-shell/context': {
            'assessment/batch-context': lazy(() => modulePending),
          },
        },
      },
      route: `/assessment/batches/${BATCH_ID}/phases`,
      children: (
        <Routes>
          <Route element={<WorkspaceShell />}>
            <Route path="/assessment/batches/:batchId/phases" element={<div />} />
          </Route>
        </Routes>
      ),
    })
    const bones = page.getByTestId('head-bones')
    await expect.element(bones).toBeVisible()
    expect(bones.element().lastElementChild!.getBoundingClientRect().height).toBe(47)
    const shell = page.getByTestId('shell-context')
    const before = shell.element().getBoundingClientRect().height
    load({ default: BatchContextBar })
    await expect.element(page.getByTestId('stage-clock')).toBeVisible()
    expect(shell.element().getBoundingClientRect().height).toBe(before)
  })

  it('keeps the mobile context bar height while the batch and flow arrive', async () => {
    await page.viewport(390, 844)
    let answerBatch!: (value: { batch: ReturnType<typeof batch> }) => void
    let answerTimeline!: (value: { timeline: ReturnType<typeof running> }) => void
    const batchPending = new Promise<{ batch: ReturnType<typeof batch> }>((resolve) => {
      answerBatch = resolve
    })
    const timelinePending = new Promise<{ timeline: ReturnType<typeof running> }>((resolve) => {
      answerTimeline = resolve
    })
    await screen(
      {
        getBatch: () => Effect.promise(() => batchPending),
        getTimeline: () => Effect.promise(() => timelinePending),
      },
      `/assessment/batches/${BATCH_ID}/phases`,
    )
    const bar = page.getByTestId('batch-context-bar')
    await expect.element(bar).toHaveAttribute('data-loading', 'true')
    const before = bar.element().getBoundingClientRect().height
    const strip = bar.element().lastElementChild!
    expect(strip.getBoundingClientRect().height).toBe(47)
    answerBatch({ batch: batch({ status: 'active' }) })
    await expect.element(bar.getByText(batch().name)).toBeVisible()
    expect(strip.getBoundingClientRect().height).toBe(47)
    answerTimeline({ timeline: running(39 * 60_000 + 13_000) })
    await expect.element(page.getByTestId('stage-clock')).toBeVisible()
    await expect.poll(() => bar.element().hasAttribute('data-loading')).toBe(false)
    expect(Math.abs(bar.element().getBoundingClientRect().height - before)).toBeLessThan(1)
  })

  it('says two units, and drops the smaller one when it is empty', async () => {
    // two units is what a bar with room says; the phone case is below
    await page.viewport(1280, 800)
    await screen(
      {
        getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
        getTimeline: () => Effect.succeed({ timeline: running(27 * HOUR + 30 * 60_000) }),
      },
      `/assessment/batches/${BATCH_ID}/phases`,
    )
    // a day and change reads as days and hours, never down to the minute:
    // the units are the decision, the sentence around them is copy
    const clock = page.getByTestId('stage-clock')
    await expect.element(clock).toHaveAttribute('data-unit', 'days')
    await expect.element(clock).toHaveAttribute('data-count', '1')
    await expect.element(clock).toHaveAttribute('data-rest', '3')
  })

  it('says the larger unit alone when nothing is left under it', async () => {
    await page.viewport(1280, 800)
    await screen(
      {
        getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
        // a shade over three hours: exactly three would be two and
        // fifty-nine by the time the component reads the clock
        getTimeline: () => Effect.succeed({ timeline: running(3 * HOUR + 30_000) }),
      },
      `/assessment/batches/${BATCH_ID}/phases`,
    )
    const clock = page.getByTestId('stage-clock')
    await expect.element(clock).toHaveAttribute('data-unit', 'hours')
    await expect.element(clock).toHaveAttribute('data-count', '3')
    // nothing under it, so the smaller unit is not said at all
    await expect.element(clock).toHaveAttribute('data-rest', '0')
  })

  it('uses the plain stage without a label in the mobile flow strip', async () => {
    await page.viewport(390, 844)
    await screen(
      {
        getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
        getTimeline: () => Effect.succeed({ timeline: running(39 * 60_000) }),
      },
      `/assessment/batches/${BATCH_ID}/phases`,
    )
    const clock = page.getByTestId('stage-clock')
    await expect.element(clock).toHaveAttribute('data-unit', 'minutes')
    const phase = paintedClock(clock.element()).querySelector('[data-slot="context-stage"]')
    expect(phase?.textContent).toBe('正式填报')
    expect(phase?.querySelector('[data-slot="badge"]')).toBeNull()
    expect(phase?.querySelector('[data-slot="current-stage-label"]')).toBeNull()
    await page.viewport(1280, 800)
  })
})
