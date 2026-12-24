import { Effect, Stream } from 'effect'
import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { ScreenFillScope, useScreenFillClaimed } from '@qualy/web-runtime'
import zhCN from '../messages/zh-CN.json' with { type: 'json' }
import { WorkspaceSkeleton } from '../src/client/entry/workspace/WorkspaceSkeleton.tsx'
import {
  base,
  claim,
  entryId,
  itemId,
  PARTICIPANT_ID,
  rows,
  TAIL,
  workspace,
} from './support/entries-desk.tsx'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The page around them: while it loads, when it cannot be read, and how long filing lasts.

afterEach(() => page.viewport(1280, 800))

/** what a shell reads of the screen inside it: whether it fills the room */
function FillProbe() {
  return <span hidden data-testid="fill-probe" data-claimed={useScreenFillClaimed()} />
}

describe('a reading that failed', () => {
  const state = () => document.querySelector('[data-slot="resource-state"]')
  const retry = () =>
    [...document.querySelectorAll('[data-slot="resource-state-actions"] button')].length

  // The page is a workbench on its own ground: a failure stands there with
  // its own heading, says what kind of failure it is, and offers another
  // try only where another try can bring another answer.
  it('says what kept the page from loading, and asks again only where that can help', async () => {
    for (const [code, kind, retries] of [
      ['SERVICE_UNAVAILABLE', 'unavailable', 1],
      ['ACCESS_DENIED', 'denied', 0],
    ] as const) {
      await page.viewport(1440, 900)
      const { unmount } = await workspace({
        route: base,
        stubs: { listItems: () => Effect.fail(apiError(code)) },
      })
      await expect.poll(() => state()?.getAttribute('data-state')).toBe(kind)
      expect({ code, retries: retry() }).toEqual({ code, retries })
      expect(state()!.querySelector('h2')).not.toBeNull()
      expect(document.querySelector('[data-testid="entries-workspace"]')).toBeNull()
      await unmount()
    }
  })

  // A claim's account that cannot be read in its drawer says so inside the
  // drawer, under the drawer's own title; one that is not there is not
  // asked for again.
  it('says in the drawer a claim’s account that is not there, with nothing to try again', async () => {
    await page.viewport(1440, 900)
    await workspace({
      route: `${base}?open=${itemId(1)}&detail=${entryId(1)}`,
      entries: [claim(1, itemId(1), 'approved')],
      stubs: { getEntryHistory: () => Effect.fail(apiError('ASSESSMENT_ENTRY_NOT_FOUND')) },
    })
    const drawer = page.getByRole('dialog')
    await expect.element(drawer).toBeVisible()
    await drawer.getByRole('button', { name: new RegExp(zhCN['entrySheet_trail']) }).click()
    const failed = () => drawer.element().querySelector('[data-slot="resource-state"]')
    await expect.poll(() => failed()?.getAttribute('data-state')).toBe('missing')
    expect(failed()!.querySelector('h3')).not.toBeNull()
    expect(failed()!.querySelectorAll('[data-slot="resource-state-actions"] button')).toHaveLength(
      0,
    )
  })
})

describe('the room the page asks of the shell', () => {
  // From a tablet up the workspace scrolls each column in its own place and
  // the window never, so the page tells the shell it fills the room - the
  // shell keeps no gutter then for a scroll bar that never comes. A phone's
  // is a page that scrolls, and asks nothing.
  it.each([
    [1440, 900, 'true'],
    [834, 1112, 'true'],
    [390, 844, 'false'],
  ] as const)('fills the room at %ipx: %s', async (width, height, claimed) => {
    await page.viewport(width, height)
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      around: (screen) => (
        <ScreenFillScope>
          {screen}
          <FillProbe />
        </ScreenFillScope>
      ),
    })
    await expect.element(page.getByTestId('entries-workspace')).toBeInTheDocument()
    await expect.element(page.getByTestId('fill-probe')).toHaveAttribute('data-claimed', claimed)
  })
})

describe('the workspace while it loads', () => {
  const bones = () => document.querySelector('[data-testid="workspace-skeleton"]')
  const widths = () =>
    [...bones()!.children].map((part) => [
      part.getAttribute('data-bone'),
      Math.round(part.getBoundingClientRect().width),
    ])

  // It stands in the columns the workspace is about to fill, at the widths
  // it will fill them, so nothing moves when the reads come back.
  it.each([
    [1440, 900, 'desk', 340, 300],
    [1920, 1080, 'desk', 380, 360],
    [834, 1112, 'tablet', 300, null],
  ] as const)(
    'stands in the workspace’s own columns at %ipx',
    async (width, height, mode, structure, requirements) => {
      await page.viewport(width, height)
      await workspace({
        route: `${base}?open=${itemId(1)}`,
        stubs: { listItems: () => Effect.never },
      })
      await expect.poll(() => bones()?.getAttribute('data-mode')).toBe(mode)
      const parts = widths()
      expect(parts[0]).toEqual(['structure', structure])
      expect(parts[1]![0]).toBe('question')
      expect(parts[2] ?? null).toEqual(
        requirements === null ? null : ['requirements', requirements],
      )
      // as many figures under the total as the owner keeps out
      expect(bones()!.querySelector('[data-bone="stats"]')?.children.length).toBe(3)
    },
  )

  // The toolbar a question's pane takes is decided by the pane's width, and
  // a laptop's three columns leave the middle one narrow: the outline draws
  // the shape the pane is about to take, not the shape the window suggests.
  it.each([
    [1280, 800],
    [1440, 900],
    [834, 1112],
  ] as const)('outlines the toolbar the pane will take at %ipx', async (width, height) => {
    await page.viewport(width, height)
    const loading = await workspace({
      route: `${base}?open=${TAIL}`,
      stubs: { listItems: () => Effect.never },
    })
    await expect.poll(() => bones()).not.toBeNull()
    const outlined = bones()!.querySelector('[data-bone="toolbar"]')!.getAttribute('data-shape')
    await loading.unmount()
    await workspace({ route: `${base}?open=${TAIL}`, entries: [claim(1, TAIL, 'in_review')] })
    await expect.poll(() => rows().length).toBe(1)
    expect({ width, shape: outlined }).toEqual({
      width,
      shape: document.querySelector('[data-testid="entries-toolbar"]')!.getAttribute('data-shape'),
    })
  })

  it('stands in a phone’s structure, or the question the address opens', async () => {
    await page.viewport(390, 844)
    await workspace({ route: base, stubs: { listItems: () => Effect.never } })
    await expect.poll(() => bones()?.getAttribute('data-mode')).toBe('phone')
    expect(widths().map(([part]) => part)).toEqual(['structure'])
  })

  it('stands in the question a phone’s address opens', async () => {
    await page.viewport(390, 844)
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      stubs: { listItems: () => Effect.never },
    })
    await expect.poll(() => bones()?.getAttribute('data-mode')).toBe('phone')
    expect(widths().map(([part]) => part)).toEqual(['question'])
  })

  // The figures a reader has put away do not come back while the page loads,
  // and a staff reader's head holds six.
  it('draws the figures the reader keeps out, and none they put away', async () => {
    await page.viewport(1440, 900)
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(emptyManifest()) },
        assessment: {},
      }),
      storage: { 'qualy:assessment-entries-stats:owner': '0' },
      routes: [
        {
          path: '/',
          element: (
            <div style={{ display: 'flex', height: '100dvh', flexDirection: 'column' }}>
              <div data-testid="owner" style={{ display: 'flex', flex: '1 1 0%', minHeight: 0 }}>
                <WorkspaceSkeleton viewer="owner" open={false} />
              </div>
              <div data-testid="staff" style={{ display: 'flex', flex: '1 1 0%', minHeight: 0 }}>
                <WorkspaceSkeleton viewer="staff" open={false} />
              </div>
            </div>
          ),
        },
      ] as never,
    })
    await expect.element(page.getByTestId('staff')).toBeInTheDocument()
    const stats = (who: string) =>
      document.querySelector(`[data-testid="${who}"] [data-bone="stats"]`)
    expect(stats('owner')).toBeNull()
    expect(stats('staff')?.children.length).toBe(6)
  })
})

it.each([390, 1440])(
  'shows the submission deadline in My Entries at %ipx only for allowed submissions',
  async (width) => {
    await page.viewport(width, 800)
    const scope = { items: null, participantsLimited: false, includesReader: null }
    const stage = (submitting: boolean, at: string) => ({
      phaseId: submitting ? 'filing' : 'review',
      displayName: submitting ? '正式填报' : '审核',
      entryNote: '',
      description: '',
      status: submitting ? 'current' : 'future',
      entry: { kind: submitting ? 'entered' : 'planned', at },
      reviewing: !submitting,
      submitting,
      scope,
    })
    const timeline = [
      stage(true, new Date(Date.now() - 86_400_000).toISOString()),
      stage(false, new Date(Date.now() + 2_220_000).toISOString()),
    ]
    const { unmount } = await workspace({
      route: base,
      inShell: width >= 1024,
      stubs: {
        getTimeline: () => Effect.succeed({ timeline }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
            filing: [
              {
                itemId: itemId(1),
                create: { state: 'available', reason: null },
                submit: { state: 'available', reason: null },
              },
            ],
          }),
      },
    })
    const dock = page.getByTestId('submission-dock')
    await expect.element(dock).toBeVisible()
    await expect.element(dock).toHaveAttribute('data-tone', 'urgent')
    const rect = dock.element().getBoundingClientRect()
    expect(rect.left).toBeGreaterThanOrEqual(0)
    expect(rect.right).toBeLessThanOrEqual(width + 1)
    expect(rect.top).toBeGreaterThanOrEqual(0)
    expect(rect.bottom).toBeLessThanOrEqual(800)
    if (width >= 1024) {
      const workbench = page.getByTestId('entries-workspace').element().getBoundingClientRect()
      expect(workbench.bottom).toBeCloseTo(window.innerHeight, 0)
      expect(rect.bottom).toBeCloseTo(window.innerHeight - 64, 0)
    }
    await unmount()
    await workspace({ route: base, stubs: { getTimeline: () => Effect.succeed({ timeline }) } })
    await expect.element(page.getByTestId('entries-workspace')).toBeVisible()
    await expect.element(dock).toHaveAttribute('data-window', 'shut')
    expect(dock.element().querySelector('[data-slot="deadline-countdown"]')).toBeNull()
  },
)

it('leaves no zero countdown at the deadline and accepts the following phase event', async () => {
  await page.viewport(1440, 900)
  let closed = false
  let closedReads = 0
  let announce = () => {}
  const event = new Promise<void>((resolve) => {
    announce = resolve
  })
  const scope = { items: null, participantsLimited: false, includesReader: null }
  const at = new Date(Date.now() + 4200).toISOString()
  const stage = (submitting: boolean, status: 'ended' | 'current' | 'future', entryAt: string) => ({
    phaseId: submitting ? 'filing' : 'review',
    displayName: submitting ? '正式填报' : '审核',
    entryNote: '',
    description: '',
    status,
    scope,
    submitting,
    reviewing: !submitting,
    entry: { kind: status === 'future' ? 'planned' : 'entered', at: entryAt },
  })
  await workspace({
    route: base,
    stubs: {
      getTimeline: () => {
        if (closed) closedReads++
        return Effect.succeed({
          timeline: [
            stage(true, closed ? 'ended' : 'current', '2026-03-01T00:00:00Z'),
            stage(false, closed ? 'current' : 'future', at),
          ],
        })
      },
      listMyEntries: () => {
        const gate = closed
          ? { state: 'blocked', reason: 'phase-closed' }
          : { state: 'available', reason: null }
        return Effect.succeed({
          participantId: PARTICIPANT_ID,
          entries: [],
          nextCursor: null,
          attention: { unreadEntryIds: [] },
          filing: [{ itemId: itemId(1), create: gate, submit: gate }],
        })
      },
      watchBatch: () =>
        Effect.succeed(
          Stream.concat(
            Stream.fromEffect(
              Effect.promise(() => event).pipe(Effect.as({ kind: 'phase-changed' as const })),
            ),
            Stream.never,
          ),
        ),
    },
  })
  const dock = page.getByTestId('submission-dock')
  await expect.element(dock).toHaveAttribute('data-window', 'closes')
  await expect.element(dock).toHaveAttribute('data-window', 'ended')
  expect(dock.element().querySelector('[data-slot="deadline-countdown"]')).toBeNull()
  closed = true
  announce()
  await expect.element(dock).toHaveAttribute('data-window', 'shut')
  expect(closedReads).toBeGreaterThan(0)
  expect(dock.element().querySelector('[data-slot="deadline-countdown"]')).toBeNull()
})
