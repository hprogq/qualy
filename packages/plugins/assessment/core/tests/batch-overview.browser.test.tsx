import { Effect } from 'effect'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { useWorkspaceCapabilities, WorkspaceCapabilityScope } from '@qualy/web-runtime'
import {
  assessmentStubs,
  at,
  batch,
  BATCH_ID,
  BatchContextBar,
  type BatchDto,
  ENTRY_PHASE_ID,
  HOUR,
  PAGES,
  running,
  screen,
} from './support/batch-pages.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The overview of a round: its stages, its note, and what it offers the rail.

/** some instance of the text the user can actually see: a phrase may render
    in both panes of a responsive layout, with CSS hiding one per viewport.
    The phrase is a fragment of the line it sits in, so the match is stated
    as a partial one - text locators are whole-string by default now. */
async function expectVisibleText(text: string) {
  await vi.waitFor(() => {
    const shown = page
      .getByText(text, { exact: false })
      .elements()
      .some((el) => (el as HTMLElement).checkVisibility())
    expect(shown).toBe(true)
  })
}

describe('the batch overview', () => {
  it('keeps the whole flow on the page, beside the desk', async () => {
    await page.viewport(1280, 800)
    await screen(
      {
        getBatch: () =>
          Effect.succeed({ batch: batch({ status: 'active', currentPhaseId: ENTRY_PHASE_ID }) }),
        getTimeline: () => Effect.succeed({ timeline: running(30 * HOUR) }),
      },
      `/assessment/batches/${BATCH_ID}`,
    )

    // the stage plan stands on the page itself now: the current stage and
    // its neighbours are readable without opening anything
    await expectVisibleText('正式填报')
    await expectVisibleText('审核')
    // read-only: nothing here offers to arrange the plan
    expect(page.getByTestId('phase-schedule').elements()).toHaveLength(0)
  })

  it('folds the stages the round has left behind, and opens them on a click', async () => {
    await page.viewport(1280, 800)
    const past = (name: string, hoursAgo: number) => ({
      phaseId: name,
      displayName: name,
      description: '',
      entryNote: '',
      status: 'ended' as const,
      entry: { kind: 'entered' as const, at: at(-hoursAgo * HOUR) },
    })
    await screen(
      {
        getBatch: () =>
          Effect.succeed({ batch: batch({ status: 'active', currentPhaseId: ENTRY_PHASE_ID }) }),
        getTimeline: () =>
          Effect.succeed({
            timeline: [
              past('预填报期', 96),
              past('资格核对', 72),
              past('材料补交', 48),
              past('初审', 24),
              ...running(30 * HOUR),
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}`,
    )

    // the rail opens on where the round is, not on where it started; the
    // strip beside it is the phone's copy and keeps every stage
    // exactly three stages are folded away, and none once it is opened
    await expect.element(page.getByTestId('flow-fold')).toHaveAttribute('data-count', '3')
    await page.getByTestId('flow-fold').click()
    expect(page.getByTestId('flow-fold').elements()).toHaveLength(0)
    await expect.element(page.getByRole('button', { name: /预填报期/ }).first()).toBeVisible()
  })

  it('says which items a stage alone opens, and that it admits only some people', async () => {
    await page.viewport(1280, 800)
    await screen(
      {
        getBatch: () =>
          Effect.succeed({ batch: batch({ status: 'active', currentPhaseId: ENTRY_PHASE_ID }) }),
        getTimeline: () =>
          Effect.succeed({
            timeline: [
              ...running(30 * HOUR),
              {
                phaseId: 'supplement',
                displayName: '补充提交',
                description: '',
                entryNote: '',
                status: 'future' as const,
                entry: { kind: 'pending' as const, at: null },
                scope: {
                  items: [{ id: 'language', title: '语言技能证书' }],
                  participantsLimited: true,
                },
              },
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}`,
    )

    await vi.waitFor(() =>
      expect(page.getByTestId('stage-scope').elements().length).toBeGreaterThan(0),
    )
    // only the stage that is limited says so; the rail and the phone strip
    // draw the same stages, so every mark there is must be this one
    const marks = page.getByTestId('stage-scope').elements()
    expect(marks.map((node) => node.getAttribute('data-items'))).toEqual(marks.map(() => '1'))
    expect(marks.map((node) => node.getAttribute('data-people'))).toEqual(
      marks.map(() => 'limited'),
    )
    // the item by its name, which is the fixture's own
    await expectVisibleText('语言技能证书')
  })

  it('says what a stage with no time is waiting for', async () => {
    await page.viewport(1280, 800)
    await screen(
      {
        getBatch: () =>
          Effect.succeed({ batch: batch({ status: 'active', currentPhaseId: ENTRY_PHASE_ID }) }),
        getTimeline: () =>
          Effect.succeed({
            timeline: [
              ...running(30 * HOUR),
              {
                phaseId: 'appeal',
                displayName: '申诉期',
                description: '',
                entryNote: '待学院审批名单后确定',
                status: 'future' as const,
                entry: { kind: 'pending' as const, at: null },
              },
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}`,
    )

    // the stage carries no time yet, which is the fact; the note under it
    // says why, and that note is the fixture's own words
    await vi.waitFor(() =>
      expect(page.getByTestId('stage-when').elements().length).toBeGreaterThan(0),
    )
    // the rail and the phone strip draw the same stages, so what is asserted
    // is that one of them carries no time and the others do - not how many
    // elements that comes to
    const whens = page
      .getByTestId('stage-when')
      .elements()
      .map((one) => one.getAttribute('data-when'))
    expect(whens).toContain('unscheduled')
    expect(whens).toContain('scheduled')
    await expectVisibleText('待学院审批名单后确定')
  })
})

describe('the batch note on the overview', () => {
  const noted = (descriptionMd: string | null) =>
    screen(
      {
        getBatch: () =>
          Effect.succeed({
            batch: batch({ status: 'active', currentPhaseId: ENTRY_PHASE_ID, descriptionMd }),
          }),
        getTimeline: () => Effect.succeed({ timeline: running(30 * HOUR) }),
      },
      `/assessment/batches/${BATCH_ID}`,
    )

  // What the managers wrote stands under what needs doing, in the small
  // markup a notice is written in - and nothing it was not meant to be.
  it('shows the note under the desk, in its markup and never as html', async () => {
    await page.viewport(1280, 800)
    await noted(
      [
        '请于**十月前**完成填报，详见[学校通知](https://example.edu/notice.pdf)',
        '',
        '- 身份证',
        '- 成绩单',
        '',
        '[点我](javascript:alert(1)) <b>不是标记</b> ![海报](https://example.edu/p.png)',
      ].join('\n'),
    )
    const note = page.getByTestId('batch-note')
    await expect.element(note.getByTestId('note-markdown')).toBeVisible()
    const body = note.element()
    expect(body.querySelector('strong')?.textContent).toBe('十月前')
    const links = [...body.querySelectorAll('a')]
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'https://example.edu/notice.pdf',
    ])
    expect(links[0]!.getAttribute('rel')).toBe('noopener noreferrer')
    expect([...body.querySelectorAll('li')].map((item) => item.textContent)).toEqual([
      '身份证',
      '成绩单',
    ])
    expect(body.querySelector('b, img, script')).toBeNull()
    expect(body.textContent).toContain('[点我](javascript:alert(1))')
    // background to the desk, so it comes after what needs doing
    const desk = page.getByRole('heading', { name: '待办' }).element()
    expect(desk.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('offers nothing to open when the note is short', async () => {
    await page.viewport(1280, 800)
    await noted('本批次为推免专项\n请于十月前完成填报')
    const note = page.getByTestId('batch-note')
    await expect.element(note.getByTestId('note-markdown')).toBeVisible()
    await expect.element(note).toHaveAttribute('data-long', 'false')
    expect(note.element().querySelector('button')).toBeNull()
  })

  it('folds a long note to about four lines, and reads it whole in a dialog', async () => {
    await page.viewport(1280, 800)
    await noted(Array.from({ length: 10 }, (_, n) => `第 ${String(n + 1)} 条说明`).join('\n'))
    const note = page.getByTestId('batch-note')
    await expect.element(note.getByTestId('note-markdown')).toBeVisible()
    await expect.element(note).toHaveAttribute('data-long', 'true')
    const shown = note.element().querySelector('[data-testid="note-markdown"]')!.parentElement!
    const line = parseFloat(getComputedStyle(shown).lineHeight)
    expect(Math.round(shown.getBoundingClientRect().height / line)).toBe(4)
    await note.getByRole('button', { name: '查看全部' }).click()
    const whole = page.getByTestId('batch-note-dialog')
    await expect.element(whole).toBeVisible()
    await expect.poll(() => whole.element().textContent).toContain('第 10 条说明')
  })

  it('says nothing where the managers wrote nothing', async () => {
    await page.viewport(1280, 800)
    await noted('   ')
    await expectVisibleText('正式填报')
    expect(page.getByTestId('batch-note').elements()).toHaveLength(0)
  })
})

describe('what the open round offers the rail', () => {
  function Published() {
    const capabilities = useWorkspaceCapabilities()
    return (
      <output
        data-testid="published"
        data-values={
          capabilities.status === 'ready' ? [...capabilities.values].sort().join(' ') : 'loading'
        }
      />
    )
  }
  const open = (capabilities: BatchDto['capabilities']) =>
    renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
        assessment: assessmentStubs({
          getBatch: () => Effect.succeed({ batch: batch({ manageable: false, capabilities }) }),
        }),
      }),
      routes: [
        {
          path: '/assessment/batches/:batchId',
          element: (
            <WorkspaceCapabilityScope>
              <BatchContextBar />
              <Published />
            </WorkspaceCapabilityScope>
          ),
        },
      ],
      route: `/assessment/batches/${BATCH_ID}`,
    })
  const none = {
    personal: false,
    review: false,
    record: false,
    manage: false,
    redetermine: false,
    readAll: false,
  }

  // re-determining reads the accounts it covers (ruling of 2026-09-25 #33),
  // so the results section is offered without the roster's own doors
  it('offers the results to whoever re-determines here, and no administration with them', async () => {
    await open({ ...none, redetermine: true, readAll: false })
    await expect
      .element(page.getByTestId('published'))
      .toHaveAttribute('data-values', 'assessment/results')
  })

  // recording reads the accounts it covers too (assessment-design §30 #12)
  it('offers the results to whoever records here, beside the record page', async () => {
    await open({ ...none, record: true })
    await expect
      .element(page.getByTestId('published'))
      .toHaveAttribute('data-values', 'assessment/record assessment/results')
  })

  it('offers nothing of the results to a reviewer', async () => {
    await open({ ...none, review: true })
    await expect
      .element(page.getByTestId('published'))
      .toHaveAttribute('data-values', 'assessment/review')
  })
})
