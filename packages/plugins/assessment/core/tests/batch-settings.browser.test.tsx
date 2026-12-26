import { Effect } from 'effect'
import { lazy } from 'react'
import { Link, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import WorkspaceShell from '@qualy/plugin-layout-default/client/WorkspaceShell'
import { leave_save } from '@qualy/web-i18n/messages'
import BatchSettingsPage from '../src/client/BatchSettingsPage.tsx'
import { clearsTheBar } from './support/bar.tsx'
import {
  assessmentStubs,
  batch,
  type BatchDto,
  BATCH_ID,
  ENTRY_PHASE_ID,
  PAGES,
  reason,
  type Request,
  settings,
  type Stubs,
} from './support/batch-pages.tsx'
import { addressNow, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The settings of a round as whoever runs it meets them: what it is called
// and covers is saved together and only what was changed is sent, the reasons
// a reviewer picks from change one at a time, a round is ended only once
// nothing is left open in it, and every change can be read again.

const ROUTE = `/assessment/batches/${BATCH_ID}/settings`

const at = (section: string) => `${ROUTE}?section=${section}`

const screen = (over: Stubs = {}, route = ROUTE, locale: 'zh-CN' | 'en-US' = 'zh-CN') =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
      assessment: assessmentStubs(over),
    }),
    routes: [
      { path: '/assessment/batches', element: <p data-testid="batch-list">batches</p> },
      {
        path: '/assessment/batches/:batchId/settings',
        // a way off the page, as the rail or any link in the product would be
        element: (
          <div style={{ display: 'flex', height: '100vh', flexDirection: 'column' }}>
            <Link to="/elsewhere">elsewhere</Link>
            <BatchSettingsPage />
          </div>
        ),
      },
      { path: '/elsewhere', element: <p data-testid="elsewhere">elsewhere page</p> },
    ],
    route,
    locale,
  })

const running = (over: Partial<BatchDto> = {}) => ({
  getBatch: () =>
    Effect.succeed({ batch: batch({ status: 'active', currentPhaseId: ENTRY_PHASE_ID, ...over }) }),
})

const saveKey = () => page.getByRole('button', { name: '保存', exact: true })
const note = () => page.getByRole('textbox', { name: '批次说明' })
const chosen = () => document.querySelector('[data-slot="folio-line"][data-chosen]')

/** whether the browser would ask before the tab went, as the page answers it */
const held = () => {
  const leaving = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(leaving)
  return leaving.defaultPrevented
}

beforeEach(() => page.viewport(1280, 800))

describe('what a round is called and covers', () => {
  it('sends what was changed and nothing else, and says until then what is not saved', async () => {
    const updateBatch = vi.fn((_request: Request) => Effect.succeed({ batch: batch() }))
    await screen({ updateBatch })

    await expect
      .element(page.getByRole('textbox', { name: '批次名称' }))
      .toHaveValue('2026 春季综测')
    // nothing to save until something differs from what was read
    expect(saveKey().elements()).toHaveLength(0)

    await page.getByRole('textbox', { name: '批次名称' }).fill('2026 春季综测（改）')
    const bar = () => document.querySelector('[data-slot="folio-foot"]')
    await expect.poll(() => bar()?.textContent).toContain('1 项更改未保存')
    await expect.element(page.getByRole('img', { name: '有未保存的更改' })).toBeVisible()
    await saveKey().click()
    await vi.waitFor(() => expect(updateBatch).toHaveBeenCalledTimes(1))
    expect(updateBatch.mock.calls[0]![0]).toEqual({
      params: { batchId: BATCH_ID },
      payload: { name: '2026 春季综测（改）' },
    })
  })

  it('puts back what was saved when the changes are dropped, and asks for a name', async () => {
    await screen({
      getBatch: () => Effect.succeed({ batch: batch({ descriptionMd: '先行试点' }) }),
    })
    const name = page.getByRole('textbox', { name: '批次名称' })
    await name.fill('')
    await expect.element(page.getByText('请填写批次名称')).toBeVisible()
    await expect.element(saveKey()).toBeDisabled()

    await note().click()
    await userEvent.keyboard('{End}，仅限软件学院')
    await expect.element(note()).toHaveTextContent('先行试点，仅限软件学院')
    await page.getByRole('button', { name: '放弃更改' }).click()
    await expect.element(name).toHaveValue('2026 春季综测')
    await expect.element(note()).toHaveTextContent('先行试点')
    expect(saveKey().elements()).toHaveLength(0)
  })

  it('searches time zones and saves only the selected identifier', async () => {
    const updateBatch = vi.fn((_request: Request) =>
      Effect.succeed({ batch: batch({ timezone: 'Asia/Tokyo' }) }),
    )
    await screen({ updateBatch })

    const zone = page.getByRole('combobox', { name: '批次时区' })
    await expect.element(zone).toHaveValue('Asia/Shanghai (UTC+08:00)')
    await expect.element(zone).toHaveAccessibleDescription(/已设定的阶段时间不变/)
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
    expect(saveKey().elements()).toHaveLength(0)

    await zone.fill('Asia/Tokyo')
    await expect
      .element(page.getByRole('option', { name: 'Asia/Tokyo 东京（UTC+09:00）' }))
      .toBeVisible()
    await userEvent.keyboard('{Enter}')
    await expect.element(zone).toHaveValue('Asia/Tokyo (UTC+09:00)')
    expect(updateBatch).not.toHaveBeenCalled()
    await saveKey().click()

    await vi.waitFor(() => expect(updateBatch).toHaveBeenCalledTimes(1))
    expect(updateBatch.mock.calls[0]![0]).toMatchObject({ payload: { timezone: 'Asia/Tokyo' } })
  })

  it('uses an English search prompt and empty state in English batch settings', async () => {
    await screen({}, ROUTE, 'en-US')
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
    await screen({ updateBatch })

    await expect
      .poll(() => document.querySelector('[data-slot="date-range-picker"]') !== null)
      .toBe(true)
    // the first of March to the last of August, both of them counted
    await expect.element(page.getByText(/^184 天/)).toBeVisible()
    await userEvent.click(document.querySelector('[data-slot="date-range-picker"]')!)
    await expect.poll(() => document.querySelectorAll('table td button').length > 0).toBe(true)
    const dated = (label: string) =>
      Array.from(document.querySelectorAll('table td button')).find(
        (day) => !day.hasAttribute('data-hidden') && day.ariaLabel === label,
      ) as HTMLElement
    await userEvent.click(dated('2026年3月1日'))
    // half a window has no end to send
    await expect.element(saveKey()).toBeDisabled()
    await userEvent.click(dated('2026年3月30日'))
    await saveKey().click()

    await vi.waitFor(() => expect(updateBatch).toHaveBeenCalledTimes(1))
    expect(updateBatch.mock.calls[0]![0]).toMatchObject({
      payload: { materialRange: { start: '2026-03-01', end: '2026-03-31' } },
    })
  })

  it('says how many claims stand in the way of a new window, and keeps it on the page', async () => {
    const updateBatch = vi.fn(() =>
      Effect.fail({
        _tag: 'ASSESSMENT_MATERIAL_RANGE_INVALID' as const,
        entries: [
          { entryId: 'e1', itemId: 'i1' },
          { entryId: 'e2', itemId: 'i1' },
        ],
        items: [],
      }),
    )
    await screen({ updateBatch, ...running() })
    await page.getByRole('textbox', { name: '批次名称' }).fill('2026 春季综测（改）')
    await saveKey().click()
    await expect.element(page.getByText(/^2 条已有申报的日期不在新的范围内/)).toBeVisible()
    expect(page.getByRole('alert').elements()).toHaveLength(1)
    await expect
      .element(page.getByRole('textbox', { name: '批次名称' }))
      .toHaveValue('2026 春季综测（改）')
  })

  it('is read and not changed once the round is over', async () => {
    await screen({
      getBatch: () =>
        Effect.succeed({ batch: batch({ status: 'archived', descriptionMd: '**已结束**' }) }),
    })
    await expect.element(page.getByRole('textbox', { name: '批次名称' })).toBeDisabled()
    await expect.element(note()).toHaveAttribute('contenteditable', 'false')
    expect(page.getByRole('toolbar').elements()).toHaveLength(0)
  })
})

describe('the note, written as it will be read', () => {
  const stored = async (over: Partial<BatchDto> = {}) => {
    const updateBatch = vi.fn((_request: Request) => Effect.succeed({ batch: batch() }))
    await screen({ updateBatch, getBatch: () => Effect.succeed({ batch: batch(over) }) })
    await expect.element(note()).toBeVisible()
    return async () => {
      await saveKey().click()
      await vi.waitFor(() => expect(updateBatch).toHaveBeenCalledTimes(1))
      return updateBatch.mock.calls[0]![0].payload!['descriptionMd']
    }
  }

  it('keeps paragraphs, both kinds of list, bold and links in the note’s own markup', async () => {
    const save = await stored()
    await note().click()
    await userEvent.keyboard('请于')
    await page.getByRole('button', { name: '加粗' }).click()
    await userEvent.keyboard('十月前')
    await page.getByRole('button', { name: '加粗' }).click()
    await userEvent.keyboard('提交')
    await userEvent.keyboard('{Enter}')
    await page.getByRole('button', { name: '项目符号' }).click()
    await userEvent.keyboard('身份证{Enter}成绩单')
    expect(note().element().querySelectorAll('ul > li')).toHaveLength(2)
    expect(await save()).toBe('请于**十月前**提交\n\n- 身份证\n- 成绩单')
  })

  it('begins a list where somebody types a number and a space', async () => {
    const save = await stored()
    await note().click()
    await userEvent.keyboard('1. 填报{Enter}提交')
    await expect.poll(() => note().element().querySelectorAll('ol > li').length).toBe(2)
    expect(await save()).toBe('1. 填报\n2. 提交')
  })

  it('makes a link of the words chosen, and refuses an address that leads nowhere', async () => {
    const save = await stored({ descriptionMd: '学校通知' })
    await note().click()
    document.getSelection()!.selectAllChildren(note().element())
    await page.getByRole('button', { name: '链接' }).click()
    const asked = page.getByRole('dialog', { name: '链接' })
    await asked.getByRole('textbox', { name: '链接地址' }).fill('javascript:alert(1)')
    await asked.getByRole('button', { name: '确定' }).click()
    await expect.element(asked.getByText('请输入网址或邮箱地址')).toBeVisible()
    await asked.getByRole('textbox', { name: '链接地址' }).fill('example.edu/notice')
    await asked.getByRole('button', { name: '确定' }).click()
    await expect
      .poll(() => note().element().querySelector('a')?.getAttribute('href'))
      .toBe('https://example.edu/notice')
    expect(await save()).toBe('[学校通知](https://example.edu/notice)')
  })

  it('takes what a note is made of from something pasted, and leaves the rest', async () => {
    const save = await stored()
    await note().click()
    const pasted = new DataTransfer()
    pasted.setData(
      'text/html',
      `<style>p{color:red}</style><h2>要求</h2>
       <p style="font-size:40px">请阅读<a href="https://example.edu/a">通知</a><a href="javascript:x">链接</a></p>
       <ul><li>身份证<ul><li>复印件</li></ul></li></ul><script>alert(1)</script>`,
    )
    note()
      .element()
      .dispatchEvent(new ClipboardEvent('paste', { clipboardData: pasted, bubbles: true }))
    await expect.poll(() => note().element().querySelectorAll('li').length).toBe(2)
    expect(note().element().querySelector('script, style, h2')).toBeNull()
    expect(await save()).toBe(
      '**要求**\n\n请阅读[通知](https://example.edu/a)链接\n\n- 身份证\n- 复印件',
    )
  })
})

describe('leaving with changes', () => {
  it('asks first, and saves them on the way out', async () => {
    const updateBatch = vi.fn((_request: Request) => Effect.succeed({ batch: batch() }))
    await screen({ updateBatch })

    await page.getByRole('textbox', { name: '批次名称' }).fill('2026 春季综测（修订）')
    expect(held()).toBe(true)
    // going from one part to another is not leaving
    await page.getByRole('button', { name: '批次状态' }).click()
    expect(page.getByRole('alertdialog').elements()).toHaveLength(0)
    await page.getByRole('link', { name: 'elsewhere' }).click()
    await expect.element(page.getByRole('alertdialog')).toBeVisible()
    expect(addressNow()).toBe(at('state'))

    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: leave_save({}, { locale: 'zh-CN' }) })
      .click()
    await vi.waitFor(() => expect(updateBatch).toHaveBeenCalledTimes(1))
    expect(updateBatch.mock.calls[0]![0].payload).toEqual({ name: '2026 春季综测（修订）' })
    await expect.element(page.getByTestId('elsewhere')).toBeVisible()
  })

  it('lets the reader go without them', async () => {
    const updateBatch = vi.fn((_request: Request) => Effect.succeed({ batch: batch() }))
    await screen({ updateBatch })

    await page.getByRole('textbox', { name: '批次名称' }).fill('2026 春季综测（修订）')
    await page.getByRole('link', { name: 'elsewhere' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '放弃修改' }).click()
    await expect.element(page.getByTestId('elsewhere')).toBeVisible()
    expect(updateBatch).not.toHaveBeenCalled()
  })

  it('goes to the list without asking once the batch it was changing is deleted', async () => {
    const deleteBatch = vi.fn((_request: Request) => Effect.succeed({ deleted: true }))
    await screen({ deleteBatch })

    await page.getByRole('textbox', { name: '批次名称' }).fill('2026 春季综测（修订）')
    await page.getByRole('button', { name: '批次状态' }).click()
    await page.getByRole('button', { name: '删除批次' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '删除批次' }).click()
    await vi.waitFor(() => expect(deleteBatch).toHaveBeenCalledTimes(1))
    expect(deleteBatch.mock.calls[0]![0]).toMatchObject({ params: { batchId: BATCH_ID } })
    await expect.element(page.getByTestId('batch-list')).toBeVisible()
    expect(page.getByRole('alertdialog').elements()).toHaveLength(0)
  })
})

describe('how long somebody is given to answer', () => {
  const deadlines = {
    terms: { min: 1, max: 7, preset: 3 },
    until: '2026-08-10T01:00:00.000Z',
    over: false,
  }
  const days = (name: string) => page.getByRole('spinbutton', { name })
  const line = (id: string) => document.querySelector(`[data-line="${id}"]`)!
  const offered = () =>
    [...document.querySelectorAll('[data-offered]')].map((one) => one.getAttribute('data-offered'))

  it('is counted in the contents, keeps its three numbers in order, and is saved with the rest', async () => {
    const updateBatch = vi.fn((_request: Request) =>
      Effect.succeed({ batch: batch({ status: 'active' }) }),
    )
    await screen({ ...running({ response: deadlines }), updateBatch }, at('terms'))
    await expect.element(page.getByText('1 至 7 天', { exact: true })).toBeVisible()
    expect((line('terms') as HTMLElement).innerText).toContain('1 至 7 天')
    expect(offered()).toEqual(['1', '2', '3', '4', '5', '6', '7'])
    await expect.element(page.getByText(/^不晚于审核阶段的结束时间（.+）$/)).toBeVisible()

    // the shortest past the usual one takes that along, and stops at the longest
    await days('最短期限').fill('5')
    await expect.element(days('默认期限')).toHaveValue('5')
    expect(offered()).toEqual(['5', '6', '7'])
    // more than stand side by side are said as a span
    await days('最长期限').fill('14')
    await expect
      .element(page.getByText('5 至 14 天中的任意天数，默认 5 天', { exact: true }))
      .toBeVisible()
    // the mark is on this part alone
    expect(line('terms').querySelector('[role="img"]')).not.toBeNull()
    expect(line('basics').querySelector('[role="img"]')).toBeNull()

    await saveKey().click()
    await vi.waitFor(() => expect(updateBatch).toHaveBeenCalledTimes(1))
    expect(updateBatch.mock.calls[0]![0].payload).toEqual({
      responseTerms: { min: 5, max: 14, preset: 5 },
    })
  })

  it('is switched off whole, and on again to what the round had', async () => {
    const updateBatch = vi.fn((_request: Request) => Effect.succeed({ batch: batch() }))
    await screen({ ...running({ response: deadlines }), updateBatch }, at('terms'))
    const onOff = page.getByRole('switch', { name: '启用处理期限' })
    await onOff.click()
    await expect
      .element(page.getByText('未启用时，要求补充材料或退回修改没有截止时间。'))
      .toBeVisible()
    expect(page.getByRole('spinbutton').elements()).toHaveLength(0)
    expect(offered()).toEqual([])
    await onOff.click()
    await expect.element(days('最长期限')).toHaveValue('7')
    // back where it was: there is nothing to save
    expect(saveKey().elements()).toHaveLength(0)
    await onOff.click()
    await saveKey().click()
    await vi.waitFor(() => expect(updateBatch).toHaveBeenCalledTimes(1))
    expect(updateBatch.mock.calls[0]![0].payload).toEqual({ responseTerms: null })
  })

  it('starts on what a fresh round has where there was nothing', async () => {
    await screen(running(), at('terms'))
    await expect.element(page.getByText('未启用', { exact: true })).toBeVisible()
    await page.getByRole('switch', { name: '启用处理期限' }).click()
    await expect.element(days('默认期限')).toHaveValue('3')
  })

  it('is only read once the round is over', async () => {
    await screen(
      {
        getBatch: () =>
          Effect.succeed({ batch: batch({ status: 'archived', response: deadlines }) }),
      },
      at('terms'),
    )
    await expect.element(page.getByRole('switch', { name: '启用处理期限' })).toBeDisabled()
    await expect.element(days('最短期限')).toBeDisabled()
  })
})

describe('the reasons a reviewer picks from', () => {
  const rows = () =>
    page
      .getByRole('row')
      .elements()
      .filter((row) => row.hasAttribute('data-reason'))
      .map((row) => [row.getAttribute('data-reason'), row.getAttribute('data-enabled')])

  it('says what each is, how often it was given, and what may be done to it', async () => {
    await screen(running(), at('reject'))
    await expect.poll(rows).toEqual([
      ['duplicate', 'true'],
      ['other', 'true'],
      ['own-used', 'true'],
      ['own-spare', 'true'],
      ['overdue', 'true'],
    ])
    const cells = (id: string) =>
      [...document.querySelectorAll(`[data-reason="${id}"] > [role="cell"]`)].map(
        (cell) => (cell as HTMLElement).innerText,
      )
    expect(cells('duplicate')).toEqual(['与已有申报重复', '预置', '7 次', '', ''])
    expect(cells('other')).toEqual(['其他原因', '预置', '未使用', '', '始终启用'])
    expect(cells('overdue')).toEqual(['逾期未处理', '系统', '2 次', '', '系统记录'])
    // the open one and the system's own have no switch
    expect(page.getByRole('switch').elements()).toHaveLength(3)
    // and only one of the round's own that nobody has used can be named anew or taken away
    expect(page.getByRole('button', { name: /^删除/ }).elements()).toHaveLength(1)
    await expect.element(page.getByRole('button', { name: '删除非本人参加' })).toBeVisible()
  })

  it('switches one off as it is pressed', async () => {
    const changeReviewReason = vi.fn((request: Request & { params: { reasonId?: string } }) =>
      Effect.succeed({
        reasons: {
          ...settings().reasons,
          reject: settings().reasons.reject.map((one) =>
            one.id === request.params.reasonId ? { ...one, enabled: false } : one,
          ),
        },
      }),
    )
    let read = settings()
    await screen(
      {
        ...running(),
        getBatchSettings: () => Effect.succeed(read),
        changeReviewReason: (request: Request & { params: { reasonId?: string } }) =>
          Effect.tap(changeReviewReason(request), (answer) =>
            Effect.sync(() => {
              read = { ...read, ...answer }
            }),
          ),
      },
      at('reject'),
    )
    await page.getByRole('switch', { name: '启用与已有申报重复' }).click()
    await vi.waitFor(() => expect(changeReviewReason).toHaveBeenCalledTimes(1))
    expect(changeReviewReason.mock.calls[0]![0]).toEqual({
      params: { batchId: BATCH_ID, reasonId: 'duplicate' },
      payload: { enabled: false },
    })
    await expect.poll(() => rows()[0]).toEqual(['duplicate', 'false'])
    // the contents beside it count one fewer
    await expect.poll(() => chosen()?.textContent).toContain('3 项')
  })

  it('adds one beside the key, once its name is not one already there', async () => {
    const addReviewReason = vi.fn((_request: Request) =>
      Effect.succeed({
        reasons: {
          ...settings().reasons,
          escalate: [
            ...settings().reasons.escalate,
            reason('new', '涉及校外单位', { kind: 'custom' }),
          ],
        },
      }),
    )
    await screen({ ...running(), addReviewReason }, at('escalate'))
    await page.getByRole('button', { name: '添加', exact: true }).click()
    const asked = page.getByRole('dialog', { name: '添加复核事由' })
    const name = asked.getByRole('textbox', { name: '名称' })
    await name.fill(' 材料真实性存疑 ')
    await expect.element(asked.getByText('已有相同的名称')).toBeVisible()
    await expect.element(asked.getByRole('button', { name: '保存' })).toBeDisabled()
    await name.fill('涉及校外单位')
    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() => expect(addReviewReason).toHaveBeenCalledTimes(1))
    expect(addReviewReason.mock.calls[0]![0]).toEqual({
      params: { batchId: BATCH_ID },
      payload: { act: 'escalate', label: '涉及校外单位' },
    })
    await expect.element(page.getByRole('row').filter({ hasText: '涉及校外单位' })).toBeVisible()
    expect(page.getByRole('dialog').elements()).toHaveLength(0)
  })

  it('renames and deletes one nobody has used, and asks before it goes', async () => {
    const changeReviewReason = vi.fn((_request: Request) =>
      Effect.succeed({ reasons: settings().reasons }),
    )
    const removeReviewReason = vi.fn((_request: Request) =>
      Effect.fail({ _tag: 'ASSESSMENT_REVIEW_REASON_INVALID' as const, reason: 'in-use' as const }),
    )
    await screen({ ...running(), changeReviewReason, removeReviewReason }, at('reject'))
    await page.getByRole('button', { name: '修改非本人参加' }).click()
    const asked = page.getByRole('dialog', { name: '修改名称' })
    await expect.element(asked.getByRole('textbox', { name: '名称' })).toHaveValue('非本人参加')
    await asked.getByRole('textbox', { name: '名称' }).fill('由他人代为参加')
    await asked.getByRole('button', { name: '保存' }).click()
    await vi.waitFor(() => expect(changeReviewReason).toHaveBeenCalledTimes(1))
    expect(changeReviewReason.mock.calls[0]![0]).toMatchObject({
      params: { reasonId: 'own-spare' },
      payload: { label: '由他人代为参加' },
    })

    await page.getByRole('button', { name: '删除非本人参加' }).click()
    await expect
      .element(page.getByRole('alertdialog').getByText(/「非本人参加」尚未使用/))
      .toBeVisible()
    expect(removeReviewReason).not.toHaveBeenCalled()
    await page.getByRole('alertdialog').getByRole('button', { name: '删除' }).click()
    await vi.waitFor(() => expect(removeReviewReason).toHaveBeenCalledTimes(1))
    // somebody used it in the meantime: said, and the list is read again
    await expect.element(page.getByText(/该原因刚刚被使用/)).toBeVisible()
  })
})

describe('what becomes of the round', () => {
  const ending = (over: Partial<ReturnType<typeof settings>['ending']>) =>
    settings({
      scheduledAt: '2026-02-20T08:00:00.000Z',
      startsAt: '2026-03-01T00:00:00.000Z',
      stages: 4,
      ending: {
        lastStage: { name: '结果公示', at: '2026-08-20T00:00:00.000Z', entered: true },
        unsettled: 0,
        ...over,
      },
    })

  it('says what is still in the way of ending it, and does not offer to', async () => {
    await screen(
      {
        ...running(),
        getBatchSettings: () =>
          Effect.succeed(
            ending({
              unsettled: 602,
              lastStage: { name: '结果公示', at: null, entered: false },
            }),
          ),
      },
      at('state'),
    )
    await expect.element(page.getByRole('button', { name: '结束批次' })).toBeDisabled()
    await expect.element(page.getByText('602 条未审结')).toBeVisible()
    await expect.element(page.getByText('「结果公示」未设定开始时间')).toBeVisible()
    expect(document.querySelectorAll('[data-condition="unmet"]')).toHaveLength(2)
  })

  it('ends once its last stage has begun and every claim is decided, and asks first', async () => {
    const setBatchStatus = vi.fn((_request: Request) =>
      Effect.succeed({ batch: batch({ status: 'archived' }) }),
    )
    await screen(
      { ...running(), setBatchStatus, getBatchSettings: () => Effect.succeed(ending({})) },
      at('state'),
    )
    await page.getByRole('button', { name: '结束批次' }).click()
    expect(setBatchStatus).not.toHaveBeenCalled()
    await page.getByRole('alertdialog').getByRole('button', { name: '结束批次' }).click()
    await vi.waitFor(() => expect(setBatchStatus).toHaveBeenCalledTimes(1))
    expect(setBatchStatus.mock.calls[0]![0]).toMatchObject({ payload: { status: 'archived' } })
  })

  it('offers to delete a draft and nothing else, and never says the word activate', async () => {
    await screen({}, at('state'))
    await expect.element(page.getByRole('button', { name: '删除批次' })).toBeVisible()
    expect(page.getByRole('button', { name: /激活|结束批次|重新开启/ }).elements()).toHaveLength(0)
    expect(
      document.querySelector('[data-step][aria-current="step"]')?.getAttribute('data-step'),
    ).toBe('draft')
  })

  it('reopens an archived batch into a stage, and insists on a reason', async () => {
    const setBatchStatus = vi.fn((_request: Request) =>
      Effect.succeed({ batch: batch({ status: 'active' }) }),
    )
    await screen(
      {
        ...running({ status: 'archived' }),
        getBatchSettings: () =>
          Effect.succeed({ ...ending({}), endedAt: '2026-08-31T08:00:00.000Z' }),
        setBatchStatus,
      },
      at('state'),
    )

    await page.getByRole('button', { name: '重新开启' }).click()
    const dialog = page.getByRole('dialog')
    // neither half of it is optional: without both, reopening stays shut
    await expect.element(dialog.getByRole('button', { name: '重新开启' })).toBeDisabled()
    await dialog.getByLabelText('重新开启原因').fill('发现部分材料漏报')
    await expect.element(dialog.getByRole('button', { name: '重新开启' })).toBeDisabled()
    await dialog.getByLabelText('新阶段名称').fill('补充填报期')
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

describe('what was changed', () => {
  it('says who did what, what it was and what it is, and goes on when asked', async () => {
    const listBatchChanges = vi.fn((request: Request) =>
      Effect.succeed(
        request.query?.['cursor'] === undefined
          ? {
              items: [
                {
                  id: '9',
                  at: '2026-03-04T02:20:00.000Z',
                  actorName: '李老师',
                  act: 'edited' as const,
                  reason: null,
                  edits: [
                    {
                      of: 'reason' as const,
                      act: 'reject' as const,
                      did: 'added' as const,
                      label: '非本人参加',
                      was: null,
                    },
                  ],
                },
                {
                  id: '8',
                  at: '2026-02-28T07:30:00.000Z',
                  actorName: '李老师',
                  act: 'edited' as const,
                  reason: null,
                  edits: [
                    {
                      of: 'range' as const,
                      from: { start: '2025-09-01', end: '2026-02-01' },
                      to: { start: '2025-09-01', end: '2026-03-01' },
                    },
                  ],
                },
              ],
              nextCursor: 'on',
            }
          : {
              items: [
                {
                  id: '1',
                  at: '2026-02-27T01:38:00.000Z',
                  actorName: null,
                  act: 'created' as const,
                  reason: null,
                  edits: [],
                },
              ],
              nextCursor: null,
            },
      ),
    )
    await screen({ ...running(), listBatchChanges }, at('changes'))
    const lines = () =>
      page
        .getByTestId('settings-change')
        .elements()
        .map((row) => row.textContent)
    await expect.poll(() => lines().length).toBe(2)
    expect(lines()[0]).toContain('添加不通过原因')
    expect(lines()[0]).toContain('「非本人参加」')
    // a window's last day is the day before the end it is stored with
    expect(lines()[1]).toContain('2025年9月1日 至 2026年1月31日')
    expect(lines()[1]).toContain('2025年9月1日 至 2026年2月28日')

    await page.getByRole('button', { name: '显示更多' }).click()
    await expect.poll(() => lines().length).toBe(3)
    expect(lines()[2]).toContain('创建批次')
    expect(page.getByRole('button', { name: '显示更多' }).elements()).toHaveLength(0)
  })
})

describe('the settings in the hand', () => {
  it('lists the parts as the page, and opens each from below', async () => {
    await page.viewport(390, 844)
    await screen(running())
    const lines = () =>
      [...document.querySelectorAll('[data-slot="folio-line"]')].map((line) =>
        line.getAttribute('data-line'),
      )
    await expect.poll(lines).toEqual(['basics', 'terms', 'reject', 'escalate', 'state', 'changes'])
    expect(page.getByRole('dialog').elements()).toHaveLength(0)

    await page.getByRole('button', { name: /^不通过原因/ }).click()
    const sheet = page.getByRole('dialog', { name: '不通过原因' })
    await expect.element(sheet).toBeVisible()
    expect(addressNow()).toBe(at('reject'))
    await expect.element(sheet.getByRole('button', { name: '添加不通过原因' })).toBeVisible()
    // it leaves a strip of the page behind it, and goes back to it
    expect(sheet.element().getBoundingClientRect().top).toBeGreaterThan(40)
    await sheet.getByRole('button', { name: '关闭' }).click()
    await expect.poll(() => page.getByRole('dialog').elements().length).toBe(0)
    expect(addressNow()).toBe(ROUTE)
    expect(lines()).toHaveLength(6)
  })

  it('keeps what is not saved while its sheet is shut, and saves it from there', async () => {
    await page.viewport(390, 844)
    const updateBatch = vi.fn((_request: Request) => Effect.succeed({ batch: batch() }))
    await screen({ ...running(), updateBatch }, at('basics'))
    const sheet = page.getByRole('dialog', { name: '基本信息' })
    await sheet.getByRole('textbox', { name: '批次名称' }).fill('2026 春季综测（修订）')
    await sheet.getByRole('button', { name: '关闭' }).click()
    await expect.poll(() => page.getByRole('dialog').elements().length).toBe(0)
    await expect.element(page.getByRole('img', { name: '有未保存的更改' })).toBeVisible()
    await saveKey().click()
    await vi.waitFor(() => expect(updateBatch).toHaveBeenCalledTimes(1))
    expect(updateBatch.mock.calls[0]![0].payload).toEqual({ name: '2026 春季综测（修订）' })
  })
})

describe('the settings inside the workspace shell', () => {
  const shell = async (route = at('reject')) => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
        assessment: assessmentStubs({
          ...running(),
          getBatchSettings: () =>
            Effect.succeed(
              settings({
                reasons: {
                  reject: Array.from({ length: 30 }, (_, n) =>
                    reason(`own-${n}`, `原因 ${n + 1}`, { kind: 'custom' }),
                  ),
                  escalate: [],
                },
              }),
            ),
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
      route,
      children: (
        <Routes>
          <Route element={<WorkspaceShell />}>
            <Route path="/assessment/batches/:batchId/settings" element={<BatchSettingsPage />} />
          </Route>
        </Routes>
      ),
    })
    if (route !== ROUTE)
      await expect.poll(() => document.querySelectorAll('[data-reason]').length).toBe(30)
  }

  it('lets its last part scroll clear of the bar at the foot of a short phone', async () => {
    await page.viewport(390, 420)
    await shell(ROUTE)
    const last = () => document.querySelector('[data-slot="folio-line"][data-line="changes"]')!
    await expect.poll(last).not.toBeNull()
    await clearsTheBar(document.querySelector('main')!, last)
  })

  it('scrolls the open part in its own place and never grows the page behind it', async () => {
    await shell()
    const body = document.querySelector<HTMLElement>('[data-slot="folio-body"]')!
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight)
    const main = document.querySelector('main')!
    expect(main.scrollHeight).toBe(main.clientHeight)
    const doc = document.documentElement
    expect(doc.scrollHeight).toBe(doc.clientHeight)
    expect(doc.scrollWidth).toBe(doc.clientWidth)
    // the chosen line lies over the sheet's own edge, so the two are one
    const line = chosen()!
      .closest('[data-line]')!
      .querySelector('[data-line-mark]')!
      .getBoundingClientRect()
    const sheet = document.querySelector('[data-slot="folio-sheet"]')!.getBoundingClientRect()
    expect(line.right).toBeGreaterThan(sheet.left)
    expect(line.right - sheet.left).toBeLessThan(2)
  })

  it('folds the contents behind the open part where there is no room for both', async () => {
    await page.viewport(860, 800)
    await shell()
    expect(document.querySelector<HTMLElement>('[data-slot="folio-contents"]')!.offsetWidth).toBe(0)
    await page.getByRole('button', { name: '切换设置' }).click()
    await page.getByRole('button', { name: /^批次状态/ }).click()
    // chosen, it goes away again and leaves what was asked for
    await expect
      .poll(() => document.querySelector<HTMLElement>('[data-slot="folio-contents"]')!.offsetWidth)
      .toBe(0)
    await expect.element(page.getByRole('heading', { name: '批次状态' })).toBeVisible()
    await page.getByRole('button', { name: '切换设置' }).click()
    await userEvent.keyboard('{Escape}')
    await expect
      .poll(() => document.querySelector<HTMLElement>('[data-slot="folio-contents"]')!.offsetWidth)
      .toBe(0)
  })
})
