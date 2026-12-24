import { Effect } from 'effect'
import { lazy } from 'react'
import { Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import WorkspaceShell from '@qualy/plugin-layout-default/client/WorkspaceShell'
import BatchSettingsPage from '../src/client/BatchSettingsPage.tsx'
import {
  assessmentStubs,
  batch,
  BATCH_ID,
  ENTRY_PHASE_ID,
  listRow,
  PAGES,
  type Request,
  screen,
  workspace,
} from './support/batch-pages.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// A round begun, archived and opened again, and going from one to another.

describe('the batch lifecycle', () => {
  it('offers to delete a draft, and never says the word activate', async () => {
    const deleteBatch = vi.fn((_request: Request) => Effect.succeed({ deleted: true }))
    // the lifecycle lives on the settings page, not above every section
    await screen({ deleteBatch }, `/assessment/batches/${BATCH_ID}/settings`)

    // a draft has run nothing, so removing it loses only the setup
    await expect
      .element(page.getByTestId('batch-standing').first())
      .toHaveAttribute('data-standing', 'draft')
    expect(page.getByRole('button', { name: '激活' }).elements()).toHaveLength(0)
    await page.getByRole('button', { name: '删除批次' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '删除批次' }).click()
    await vi.waitFor(() => expect(deleteBatch).toHaveBeenCalledTimes(1))
    expect(deleteBatch.mock.calls[0]![0]).toMatchObject({ params: { batchId: BATCH_ID } })
  })

  it('saves the batch it is looking at, and sends only what it holds', async () => {
    const updateBatch = vi.fn((_request: Request) => Effect.succeed({ batch: batch() }))
    await screen({ updateBatch }, `/assessment/batches/${BATCH_ID}/settings`)

    // nothing to save until something differs from what was read
    await expect.element(page.getByRole('button', { name: '保存', exact: false })).toBeDisabled()
    await page.getByRole('textbox', { name: '名称' }).fill('2026 春季综测（改）')
    await page.getByRole('textbox', { name: '批次说明' }).fill('先行试点')
    await page.getByRole('button', { name: '保存', exact: false }).click()

    await vi.waitFor(() => expect(updateBatch).toHaveBeenCalledTimes(1))
    expect(updateBatch.mock.calls[0]![0]).toMatchObject({
      params: { batchId: BATCH_ID },
      payload: { name: '2026 春季综测（改）', descriptionMd: '先行试点' },
    })
  })

  it('searches time zones and saves only the selected identifier', async () => {
    const updateBatch = vi.fn((_request: Request) =>
      Effect.succeed({ batch: batch({ timezone: 'Asia/Tokyo' }) }),
    )
    await screen({ updateBatch }, `/assessment/batches/${BATCH_ID}/settings`)

    const zone = page.getByRole('combobox', { name: '批次时区' })
    const save = page.getByRole('button', { name: '保存', exact: false })
    await expect.element(zone).toHaveValue('Asia/Shanghai (UTC+08:00)')
    await expect.element(zone).toHaveAccessibleDescription(/不会改变已安排阶段/)
    await expect.element(save).toBeDisabled()
    await expect.element(zone).toHaveAttribute('aria-expanded', 'false')
    await zone.fill('Asia/Shang')
    await expect.element(zone).toHaveAttribute('aria-expanded', 'true')
    const shanghai = page.getByRole('option', { name: 'Asia/Shanghai 上海（UTC+08:00）' })
    await expect.element(shanghai).toBeVisible()
    const idLine = shanghai.getByText('Asia/Shanghai', { exact: true }).element()
    const detailLine = shanghai.getByText('上海（UTC+08:00）', { exact: true }).element()
    expect(idLine.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      detailLine.getBoundingClientRect().top,
    )

    await zone.fill('UTC+05:45')
    await expect
      .element(
        page.getByRole('option', { name: /^Asia\/Kat(?:hmandu|mandu) 加德满都（UTC\+05:45）$/ }),
      )
      .toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(zone).toHaveValue('Asia/Shanghai (UTC+08:00)')
    await expect.element(zone).toHaveAttribute('aria-expanded', 'false')
    await expect.element(save).toBeDisabled()

    await zone.fill('Asia/Tokyo')
    await expect
      .element(page.getByRole('option', { name: 'Asia/Tokyo 东京（UTC+09:00）' }))
      .toBeVisible()
    await userEvent.keyboard('{Enter}')
    await expect.element(zone).toHaveValue('Asia/Tokyo (UTC+09:00)')
    expect(updateBatch).not.toHaveBeenCalled()
    await save.click()

    await vi.waitFor(() => expect(updateBatch).toHaveBeenCalledTimes(1))
    expect(updateBatch.mock.calls[0]![0]).toMatchObject({
      params: { batchId: BATCH_ID },
      payload: { timezone: 'Asia/Tokyo' },
    })
  })

  it('uses an English search prompt and empty state in English batch settings', async () => {
    await screen({}, `/assessment/batches/${BATCH_ID}/settings`, 'en-US')
    const zone = page.getByRole('combobox', { name: 'Batch time zone' })
    await expect.element(zone).toHaveValue('Asia/Shanghai (UTC+08:00)')
    await expect.element(zone).toHaveAttribute('placeholder', 'Search by time zone or UTC offset')
    await zone.fill('UTC+9')
    await expect
      .element(page.getByRole('option', { name: 'Asia/Tokyo Tokyo (UTC+09:00)' }))
      .toBeVisible()
    await zone.fill('not a time zone')
    await expect.element(page.getByText('No matching time zones')).toBeVisible()
    await userEvent.keyboard('{Enter}{Escape}')
    await expect.element(zone).toHaveValue('Asia/Shanghai (UTC+08:00)')
  })

  // The window is stored [start, end): the day named by `end` is already
  // outside it. The settings page used to hand that day to the picker as the
  // last one, and send back whatever day was picked as the end - so the day
  // an administrator chose to end on was left out of the window.
  it('keeps the last day picked for the material window inside it', async () => {
    const updateBatch = vi.fn((_request: Request) => Effect.succeed({ batch: batch() }))
    await screen({ updateBatch }, `/assessment/batches/${BATCH_ID}/settings`)

    await expect
      .poll(() => document.querySelector('[data-slot="date-range-picker"]') !== null)
      .toBe(true)
    await userEvent.click(document.querySelector('[data-slot="date-range-picker"]')!)
    await expect.poll(() => document.querySelectorAll('table td button').length > 0).toBe(true)
    const dated = (label: string) =>
      Array.from(document.querySelectorAll('table td button')).find(
        (day) => !day.hasAttribute('data-hidden') && day.ariaLabel === label,
      ) as HTMLElement
    await userEvent.click(dated('2026年3月1日'))
    await userEvent.click(dated('2026年3月30日'))
    await page.getByRole('button', { name: '保存', exact: false }).click()

    await vi.waitFor(() => expect(updateBatch).toHaveBeenCalledTimes(1))
    expect(updateBatch.mock.calls[0]![0]).toMatchObject({
      payload: { materialRange: { start: '2026-03-01', end: '2026-03-31' } },
    })
  })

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
    })
    await expect
      .element(page.getByTestId('batch-standing'))
      .toHaveAttribute('data-standing', 'pending')
  })

  it('reopens an archived batch into a stage, and insists on a reason', async () => {
    const setBatchStatus = vi.fn((_request: Request) =>
      Effect.succeed({ batch: batch({ status: 'active' }) }),
    )
    await screen(
      {
        getBatch: () =>
          Effect.succeed({ batch: batch({ status: 'archived', currentPhaseId: ENTRY_PHASE_ID }) }),
        setBatchStatus,
      },
      `/assessment/batches/${BATCH_ID}/settings`,
    )

    await page.getByRole('button', { name: '重新开启' }).click()
    const dialog = page.getByRole('dialog')
    // neither half of it is optional: without both, reopening stays shut
    await expect.element(dialog.getByRole('button', { name: '重新开启' })).toBeDisabled()
    await dialog.getByLabelText('重新开启原因').fill('发现部分材料漏报')
    await dialog.getByLabelText('新增阶段').fill('补充填报期')
    await dialog.getByRole('button', { name: '重新开启' }).click()

    await vi.waitFor(() => expect(setBatchStatus).toHaveBeenCalledTimes(1))
    expect(setBatchStatus.mock.calls[0]![0]).toMatchObject({
      payload: {
        status: 'active',
        reason: '发现部分材料漏报',
        phase: { displayName: '补充填报期' },
        plannedEntryAt: null,
      },
    })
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
    let release: (() => void) | undefined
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
      // the first call is held open, so the waiting state is a state the test
      // can actually stand in rather than a frame it has to catch
      // only the switcher's own call is held: the page around it asks for
      // batches too, and holding whichever came first spent the pause on
      // somebody else's request
      return request.query?.['limit'] === '10' && release === undefined
        ? Effect.flatMap(
            Effect.promise(
              () =>
                new Promise<void>((resolve) => {
                  release = resolve
                }),
            ),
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
    await expect
      .poll(() => menu()?.querySelector('[data-testid="switcher-loading"]') !== null)
      .toBe(true)
    release!()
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

describe('a section inside the workspace shell', () => {
  it('scrolls in its own region and never grows the page behind it', async () => {
    // A narrow screen with a long form: the shell holds the viewport and its
    // main scrolls. If anything reaches past that - and a visually hidden
    // label with no positioned ancestor does, taking the page itself as its
    // containing block - the window grows a second scrollbar over a strip of
    // nothing, which is what a reader sees before anyone can explain it.
    await page.viewport(430, 820)
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
        assessment: assessmentStubs({
          getBatch: () =>
            Effect.succeed({
              batch: batch({
                // the chips are what put a hidden label halfway down the page
                reviewReasons: {
                  reject: ['材料与所填不符', '缺少证明文件', '证明文件不清晰', '重复提交'],
                  escalate: ['需要学院复核', '涉及跨院系认定'],
                },
              }),
            }),
        }),
      }),
      registry: {
        slots: {
          'workspace-shell/context': {
            'assessment/batch-context': lazy(
              () => import('../src/client/batch/BatchContextBar.tsx'),
            ),
          },
        },
      },
      route: `/assessment/batches/${BATCH_ID}/settings`,
      children: (
        <Routes>
          <Route element={<WorkspaceShell />}>
            <Route
              path="/assessment/batches/:batchId/settings"
              element={workspace(<BatchSettingsPage />)}
            />
          </Route>
        </Routes>
      ),
    })
    await expect.element(page.getByRole('main')).toBeInTheDocument()
    // the form is long enough for its own region to scroll
    await expect
      .poll(() => {
        const main = document.querySelector('main')
        return main !== null && main.scrollHeight > main.clientHeight
      })
      .toBe(true)
    const doc = document.documentElement
    expect(doc.scrollHeight).toBe(doc.clientHeight)
    expect(doc.scrollWidth).toBe(doc.clientWidth)
  })
})
