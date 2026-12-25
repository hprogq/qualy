import { Effect, Stream } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { commands, page, userEvent } from 'vitest/browser'
import zhCN from '../messages/zh-CN.json' with { type: 'json' }
import {
  BAND_A,
  BAND_B,
  base,
  BATCH_ID,
  claim,
  DEEP_B,
  entryId,
  group,
  itemId,
  openItem,
  PARTICIPANT_ID,
  question,
  railRow,
  recorded,
  ROOT,
  rows,
  SUB_B,
  TAIL,
  workspace,
} from './support/entries-desk.tsx'
import { addressNow } from './support/screen.tsx'

// One question’s claims, and what an address names of them.

afterEach(() => page.viewport(1280, 800))
const GPA = itemId(10)
const FITNESS = itemId(11)
const PENALTY = itemId(12)

describe('reading one question’s claims', () => {
  // forty-five claims under one question: some refused, some in review
  const lot = Array.from({ length: 45 }, (_, i) =>
    claim(i + 1, TAIL, i < 5 ? 'rejected' : i < 15 ? 'in_review' : 'approved'),
  )

  it('lists a long question a page at a time', async () => {
    await page.viewport(1440, 900)
    await workspace({ route: `${base}?open=${TAIL}`, entries: lot })
    await expect.poll(() => rows().length).toBe(20)
    // latest first: the newest claim heads the list
    expect(rows()[0]!.getAttribute('data-entry')).toBe(entryId(45))
    await page.getByRole('button', { name: /再显示/ }).click()
    await expect.poll(() => rows().length).toBe(40)
    await page.getByRole('button', { name: /再显示/ }).click()
    await expect.poll(() => rows().length).toBe(45)
    expect(page.getByTestId('entries-more').elements()).toHaveLength(0)
    // and the other way round, oldest first: chosen from the list, which
    // names the order in force, and in force only once chosen
    const sort = page.getByRole('combobox', { name: '排序方式' })
    await expect.element(sort).toHaveAttribute('data-order', 'newest')
    // at a desk too it is a quiet key rather than a field: no box, no chevron
    expect(getComputedStyle(sort.element()).borderTopColor).toBe('rgba(0, 0, 0, 0)')
    expect(sort.element().parentElement!.querySelector('[data-position="right"]')).toBeNull()
    await sort.click()
    await expect.element(page.getByRole('option', { name: '最近更新在前' })).toBeVisible()
    // the list opens from the key's end, over the claims rather than across
    // into the requirements beside them
    const listEnd = () =>
      page.getByRole('listbox').element().closest('[data-slot="select-content"]')!
    await expect
      .poll(() =>
        Math.abs(
          listEnd().getBoundingClientRect().right - sort.element().getBoundingClientRect().right,
        ),
      )
      .toBeLessThanOrEqual(1)
    // opening the list changes nothing by itself
    expect(rows()[0]!.getAttribute('data-entry')).toBe(entryId(45))
    await page.getByRole('option', { name: '最早在前' }).click()
    await expect.element(sort).toHaveAttribute('data-order', 'oldest')
    await expect.poll(() => rows()[0]!.getAttribute('data-entry')).toBe(entryId(1))
  })

  // Narrower, the order is a quiet key beside the search: a word for the
  // eye and the full order for a screen reader, with a list that opens
  // inside the window and marks the order in force.
  it('says the order in force on a phone, and opens its list where it can be read', async () => {
    await page.viewport(390, 844)
    await workspace({ route: `${base}?open=${TAIL}`, entries: lot.slice(0, 3) })
    const sort = page.getByRole('combobox', { name: '排序方式' })
    await expect.element(sort).toHaveAttribute('data-order', 'newest')
    const said = () =>
      sort.element().querySelector('[data-slot="select-value"]')?.textContent?.trim() ?? ''
    expect(said()).not.toBe('')

    await sort.click()
    const chosen = page.getByRole('option', { selected: true })
    await expect.element(chosen).toBeVisible()
    // the key says what the list marks
    expect(said()).toBe(chosen.element().textContent?.trim())
    const inside = (box: DOMRect) => box.left >= 0 && box.right <= window.innerWidth
    expect(inside(page.getByRole('listbox').element().getBoundingClientRect())).toBe(true)
    expect(inside(chosen.element().querySelector('svg')!.getBoundingClientRect())).toBe(true)

    const other = page.getByRole('option', { selected: false })
    const next = other.element().textContent?.trim()
    await other.click()
    await expect.element(sort).toHaveAttribute('data-order', 'oldest')
    expect(said()).toBe(next)
    await expect.poll(() => rows()[0]!.getAttribute('data-entry')).toBe(entryId(1))
  })

  // At a desk the filters stand in one row beside the search and the order.
  // Where that row cannot hold them - a tablet's pane, in a language whose
  // words run long - the search gives up its room first, and then the
  // filters wrap as a narrower pane's do: none is ever cut off at the edge.
  it('keeps every filter whole where the row is tight', async () => {
    await page.viewport(1024, 768)
    await workspace({ route: `${base}?open=${TAIL}`, entries: lot, locale: 'en-US' })
    await expect.poll(() => rows().length).toBe(20)
    const whole = () => {
      const filters = document.querySelector('[data-chip="all"]')!.parentElement!
      const edge = filters.getBoundingClientRect()
      return (
        filters.scrollWidth <= filters.clientWidth + 1 &&
        [...filters.querySelectorAll('[data-chip]')].every(
          (chip) => chip.getBoundingClientRect().right <= edge.right + 1,
        )
      )
    }
    await expect.poll(whole).toBe(true)
    // where they fit whole in one row, they keep it
    await page.viewport(1440, 900)
    await expect.element(page.getByTestId('entries-toolbar')).toHaveAttribute('data-shape', 'row')
    expect(whole()).toBe(true)
  })

  // The filters, the search and the order are one row of keys: one height,
  // one middle line.
  it('stands the search, the order and the filters at one height', async () => {
    for (const width of [1440, 1920]) {
      await page.viewport(width, 900)
      const { unmount } = await workspace({ route: `${base}?open=${TAIL}`, entries: lot })
      await expect.element(page.getByTestId('entries-toolbar')).toHaveAttribute('data-shape', 'row')
      const box = (element: Element) => element.getBoundingClientRect()
      const search = box(page.getByTestId('entries-search').element())
      const sort = box(page.getByTestId('entries-sort').element())
      const filters = box(document.querySelector('[data-chip="all"]')!.parentElement!)
      for (const other of [sort, filters]) {
        expect({ width, height: Math.round(search.height) }).toEqual({
          width,
          height: Math.round(other.height),
        })
        expect({ width, top: Math.round(search.top) }).toEqual({
          width,
          top: Math.round(other.top),
        })
      }
      await unmount()
    }
  })

  it('filters the claims by where they stand, and finds one by what it says', async () => {
    await page.viewport(1440, 900)
    await workspace({ route: `${base}?open=${TAIL}`, entries: lot })
    const refused = () => document.querySelector('[data-chip="rejected"]')
    await expect.poll(() => refused()?.getAttribute('data-count')).toBe('5')
    await userEvent.click(refused()!)
    await expect.poll(() => rows().length).toBe(5)
    expect(new Set(rows().map((row) => row.getAttribute('data-standing')))).toEqual(
      new Set(['rejected']),
    )

    await userEvent.click(document.querySelector('[data-chip="all"]')!)
    await page.getByRole('searchbox', { name: '搜索' }).fill('活动 27 号')
    await expect
      .poll(() => rows().map((row) => row.getAttribute('data-entry')))
      .toEqual([entryId(27)])
    await page.getByRole('searchbox', { name: '搜索' }).fill('没有这样的申报')
    await expect.element(page.getByTestId('entries-no-match')).toBeVisible()
    await page.getByRole('button', { name: '清除筛选' }).click()
    await expect.poll(() => rows().length).toBe(20)
  })

  // With motion allowed, a filter closes the claims up over the room the
  // leaving ones had. What follows the list moves in the same beat, so no
  // claim on its way up ever slides over the way to file another.
  it('moves the way to file with the claims closing up above it', async () => {
    await commands.emulateMedia({ reducedMotion: 'no-preference' })
    try {
      // the page has told its listeners before the screen that reads the
      // preference mounts: the change is announced a frame after it holds
      await expect.poll(() => matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(false)
      for (let frame = 0; frame < 3; frame += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve))
      }
      await page.viewport(1440, 900)
      const filed = [1, 2, 3, 4, 5].map((n) =>
        claim(n, TAIL, n === 1 || n === 4 ? 'approved' : 'in_review'),
      )
      await workspace({ route: `${base}?open=${TAIL}`, entries: filed })
      await expect.poll(() => rows().length).toBe(5)
      const staying = new Set([entryId(1), entryId(4)])
      // the last way to file on the pane: the one under the list
      const foot = () => [...document.querySelectorAll('[data-testid="file-claim"]')].at(-1)!
      const lowest = () =>
        Math.max(
          ...rows()
            .filter((row) => staying.has(row.getAttribute('data-entry')!))
            .map((row) => row.getBoundingClientRect().bottom),
        )
      const before = lowest()

      ;(document.querySelector('[data-chip="approved"]') as HTMLElement).click()
      const overlaps: number[] = []
      const seen: number[] = []
      for (const until = performance.now() + 450; performance.now() < until;) {
        await new Promise((resolve) => requestAnimationFrame(resolve))
        const bottom = lowest()
        seen.push(bottom)
        const top = foot().getBoundingClientRect().top
        if (bottom > top + 1) overlaps.push(bottom - top)
      }
      // the claims did travel - some frame drew them short of where they
      // settled, however few frames a busy machine drew - and never over
      // what follows them
      expect(seen[0]).toBeLessThanOrEqual(before)
      const settled = seen.at(-1)!
      expect(seen.some((bottom) => Math.abs(bottom - settled) > 4)).toBe(true)
      expect(overlaps).toEqual([])
      await expect.poll(() => rows().length).toBe(2)
    } finally {
      await commands.emulateMedia({ reducedMotion: 'reduce' })
    }
  })

  // The way to file under the claims, and the rest of a long list, stand in
  // from the pane's edge as far as the claims do: by the pane's own width,
  // which at a laptop's three columns is narrower than the window says.
  it('lines up the rows after the claims with the claims, by the pane’s own width', async () => {
    for (const width of [1280, 1440, 834]) {
      await page.viewport(width, 900)
      const filed = Array.from({ length: 22 }, (_, n) => claim(n + 1, TAIL, 'in_review'))
      const { unmount } = await workspace({ route: `${base}?open=${TAIL}`, entries: filed })
      await expect.poll(() => rows().length).toBe(20)
      const inset = (element: Element) => getComputedStyle(element).paddingLeft
      const claims = inset(rows()[0]!)
      const foot = [...document.querySelectorAll('[data-testid="file-claim"]')].at(-1)!
      const more = document.querySelector('[data-testid="entries-more"]')!
      expect({ width, foot: inset(foot), more: inset(more) }).toEqual({
        width,
        foot: claims,
        more: claims,
      })
      await unmount()
    }
  })

  it('carries what a reviewer said on the row, and what the claim counts for', async () => {
    await page.viewport(1440, 900)
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      entries: [
        claim(1, itemId(1), 'needs_revision', {
          refusal: {
            kind: 'returned',
            reason: null,
            comment: '证书扫描件不清晰',
            suggestedPayload: null,
            actorName: null,
            at: '2026-04-02T00:00:00.000Z',
          },
        }),
        claim(2, itemId(1), 'in_review', {
          supplement: {
            requestId: 'q1',
            instanceId: 'i1',
            requestNo: 1,
            instructions: '请补充时长截图',
            requirements: [],
            requestedByName: null,
            requestedAt: '2026-04-03T00:00:00.000Z',
            dueAt: null,
          },
        }),
        claim(3, itemId(1), 'approved'),
      ],
      lines: [
        {
          lineId: `entry:${entryId(3)}`,
          kind: 'entry',
          label: '品德题目 1',
          value: '1.0000',
          itemId: itemId(1),
          provenance: { entryId: entryId(3) },
        },
      ],
    })
    await expect.poll(() => rows().length).toBe(3)
    const row = (n: number) => document.querySelector(`[data-entry="${entryId(n)}"]`)!
    expect(row(1).querySelector('[data-note="return"]')?.textContent).toContain('证书扫描件不清晰')
    expect(row(2).querySelector('[data-note="ask"]')?.textContent).toContain('请补充时长截图')
    expect(row(3).querySelector('[data-amount]')?.getAttribute('data-amount')).toBe('1.00')
    // a claim still out with its reviewers would count its question's worth
    expect(row(2).querySelector('[data-amount]')?.getAttribute('data-amount')).toBe('1.00')
  })

  it('says a figure once where it is also the amount it came to', async () => {
    await page.viewport(1440, 900)
    const record = (n: number, item: string, payload: Record<string, unknown>) =>
      claim(n, item, 'approved', {
        source: 'record',
        currentRevision: { ...claim(n, item, 'approved').currentRevision, payload },
      })
    const line = (n: number, item: string, value: string) => ({
      lineId: `entry:${entryId(n)}`,
      kind: 'entry',
      label: '',
      value,
      itemId: item,
      provenance: { entryId: entryId(n) },
    })
    await workspace({
      route: `${base}?open=${GPA}`,
      items: [
        question(1, '品德题目 1', BAND_A),
        recorded(10, '学业基础分', [{ key: 'gpa', type: 'decimal', label: '课程加权平均分' }]),
        recorded(11, '体测加分', [{ key: 'bonus', type: 'decimal', label: '体质测试加分' }]),
        recorded(12, '违纪扣分', [
          { key: 'kind', type: 'text', label: '处分类型' },
          { key: 'points', type: 'decimal', label: '扣分' },
        ]),
      ],
      entries: [
        record(1, GPA, { gpa: '95.02' }),
        record(2, FITNESS, { bonus: '2.00' }),
        record(3, PENALTY, { kind: '校级通报批评', points: '-2' }),
      ],
      lines: [line(1, GPA, '9.5000'), line(2, FITNESS, '2.0000'), line(3, PENALTY, '-2.0000')],
    })
    const only = () => rows()[0]!
    const lead = () => only().querySelector('[data-part="lead"]')?.textContent ?? ''
    // a figure that differs from what it came to keeps its name beside it,
    // set apart and quieter, so the two read as a name and its value
    await expect.poll(() => only().getAttribute('data-entry')).toBe(entryId(1))
    expect(lead()).toContain('课程加权平均分')
    expect(lead()).toContain('95.02')
    const name = only().querySelector('[data-part="lead"] [data-part-label]')!
    expect(name.textContent).toBe('课程加权平均分')
    expect(getComputedStyle(name).color).not.toBe(
      getComputedStyle(only().querySelector('[data-part="lead"]')!).color,
    )
    // the name and its figure stand as the language's catalog words them
    const figured = zhCN['entries_figure']
      .replace('{label}', '课程加权平均分')
      .replace('{value}', '95.02')
    expect(lead()).toBe(figured)
    expect(only().querySelector('[data-amount]')?.getAttribute('data-amount')).toBe('9.50')

    // the drawer is headed by the same line, its field name set apart the same way
    await userEvent.click(only())
    const title = page.getByRole('dialog').getByRole('heading', { level: 2 }).first()
    await expect.element(title).toBeVisible()
    expect(title.element().textContent).toBe(figured)
    const titled = title.element().querySelector('[data-part-label]')!
    expect(titled.textContent).toBe('课程加权平均分')
    expect(getComputedStyle(titled).color).not.toBe(getComputedStyle(title.element()).color)
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull()

    // one that equals it is said once, in the amount; the field alone names the row
    await userEvent.click(document.querySelector(`[data-rail-row="${FITNESS}"]`)!)
    await expect.poll(() => only().getAttribute('data-entry')).toBe(entryId(2))
    expect(lead()).toBe('体质测试加分')
    expect(only().textContent.split('2.00')).toHaveLength(2)
    expect(only().querySelector('[data-amount]')?.getAttribute('data-amount')).toBe('2.00')

    // a deduction keeps its words and says its figure once, as a deduction
    await userEvent.click(document.querySelector(`[data-rail-row="${PENALTY}"]`)!)
    await expect.poll(() => only().getAttribute('data-entry')).toBe(entryId(3))
    expect(only().textContent).toContain('校级通报批评')
    expect(only().querySelector('[data-amount]')?.getAttribute('data-amount')).toBe('−2.00')
  })

  it('keeps a withdrawn question on the structure, and what was filed under it readable', async () => {
    await page.viewport(1440, 900)
    await workspace({
      route: `${base}?open=${itemId(4)}`,
      items: [
        question(1, '品德题目 1', BAND_A),
        question(4, '学生干部任职（旧）', BAND_A, {
          status: 'voided',
          voidReason: '已并入优秀学生干部',
        }),
      ],
      entries: [claim(1, itemId(4), 'approved')],
    })
    await expect
      .poll(() =>
        document.querySelector(`[data-rail-row="${itemId(4)}"]`)?.getAttribute('data-tag'),
      )
      .toBe('voided')
    await expect.element(page.getByTestId('item-badge')).toBeVisible()
    await expect.poll(() => rows().length).toBe(1)
    // no longer counted, and nothing new to file
    expect(rows()[0]!.querySelector('[data-amount]')?.getAttribute('data-amount')).toBe('')
    expect(page.getByTestId('file-claim').elements()).toHaveLength(0)
    await expect.element(page.getByText('已并入优秀学生干部')).toBeVisible()
  })
})

describe('a question arriving', () => {
  // The pane steps in from a little way below when the reader goes to the
  // next question. That reach past the room it arrives in must never become
  // room to scroll into: it flashed a scroll bar up for every step down.
  it('never lets the pane’s arrival make its column scroll', async () => {
    await commands.emulateMedia({ reducedMotion: 'no-preference' })
    try {
      await expect.poll(() => matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(false)
      for (let frame = 0; frame < 3; frame += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve))
      }
      await page.viewport(1440, 900)
      await workspace({
        route: `${base}?open=${itemId(1)}`,
        entries: [claim(1, itemId(1), 'approved'), claim(2, itemId(2), 'approved')],
      })
      await expect.poll(() => rows().length).toBe(1)
      // the middle column's own scroller, the nearest one above the pane
      let column = document.querySelector('[data-testid="item-pane"]')!.parentElement!
      while (getComputedStyle(column).overflowY !== 'auto') column = column.parentElement!
      let most = 0
      let watching = true
      const watch = () => {
        most = Math.max(most, column.scrollHeight - column.clientHeight)
        if (watching) requestAnimationFrame(watch)
      }
      requestAnimationFrame(watch)
      await page.getByRole('button', { name: /下一项/ }).click()
      await expect.poll(() => openItem()).toBe(itemId(2))
      await new Promise((resolve) => setTimeout(resolve, 400))
      watching = false
      expect(most).toBeLessThanOrEqual(0)
    } finally {
      await commands.emulateMedia({ reducedMotion: 'reduce' })
    }
  })
})

describe('an address naming a claim', () => {
  // A link to a claim that is not among the reader's - gone, mistyped, or
  // never theirs - opens no form: it used to open an empty one for a new
  // claim in its place. It says the claim is not there, and closing that
  // takes the claim's name out of the address.
  const missing = () =>
    document.querySelector('[data-testid="claim-missing"] [data-slot="resource-state"]')

  it('opens no form for a claim that is not there, and says so', async () => {
    await page.viewport(1440, 900)
    await workspace({
      route: `${base}?open=${itemId(1)}&entry=${entryId(9)}`,
      entries: [claim(1, itemId(1), 'approved')],
    })
    await expect.poll(() => rows().length).toBe(1)
    await expect.poll(() => missing()?.getAttribute('data-state')).toBe('missing')
    expect(document.querySelector('[role="dialog"] form, [role="dialog"] input')).toBeNull()
    await page.getByTestId('claim-missing').getByRole('button').click()
    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull()
    expect(addressNow()).not.toContain('entry=')
    expect(addressNow()).toContain(`open=${itemId(1)}`)
  })

  it('says a claim the address opens in the drawer is not there, and clears it', async () => {
    for (const width of [1440, 390]) {
      await page.viewport(width, 900)
      const { unmount } = await workspace({
        route: `${base}?open=${itemId(1)}&detail=${entryId(9)}`,
        entries: [claim(1, itemId(1), 'approved')],
      })
      await expect.poll(() => missing()?.getAttribute('data-state')).toBe('missing')
      await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
      await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull()
      expect({ width, address: addressNow().includes('detail=') }).toEqual({
        width,
        address: false,
      })
      await unmount()
    }
  })

  // One the reader has, opened from the address, is simply opened.
  it('opens a claim the address names in its drawer', async () => {
    await page.viewport(1440, 900)
    await workspace({
      route: `${base}?open=${itemId(1)}&detail=${entryId(1)}`,
      entries: [claim(1, itemId(1), 'approved')],
    })
    await expect.element(page.getByRole('dialog')).toBeVisible()
    expect(missing()).toBeNull()
  })

  it('keeps the end of a long drawer breadcrumb on one line', async () => {
    await page.viewport(390, 844)
    await workspace({
      route: `${base}?open=${TAIL}&detail=${entryId(1)}`,
      entries: [claim(1, TAIL, 'approved')],
      groups: [
        group(ROOT, null, '综合素质测评', 0),
        group(BAND_B, ROOT, '大学生学业发展与综合能力评价', 0),
        group(SUB_B, BAND_B, '竞赛申报与核验', 0),
        group(DEEP_B, SUB_B, '学院认定', 0),
      ],
    })
    const path = page.getByRole('dialog').getByTestId('unit-path')
    await expect.element(path).toHaveAttribute('data-clipped', 'true')
    const line = path.element().getBoundingClientRect()
    const visible = [...path.element().querySelectorAll('[data-path-step]')].filter(
      (step) => step.getBoundingClientRect().top < line.bottom,
    )
    expect(visible.length).toBeGreaterThan(1)
    expect(visible.length).toBeLessThan(path.element().querySelectorAll('[data-path-step]').length)
    expect(new Set(visible.map((step) => step.getBoundingClientRect().top)).size).toBe(1)
    expect(visible.at(-1)?.querySelector('[aria-current="page"]')?.textContent).toBe('学科竞赛获奖')
    expect(path.element().textContent?.startsWith('…')).toBe(true)
  })

  // A claim of the reader's is theirs to open whatever question the address
  // names beside it, or none: its form opens, and the question behind it
  // becomes the one it was filed under.
  it('opens the form for a claim of the reader’s under whatever question it was filed', async () => {
    for (const route of [
      `${base}?entry=${entryId(1)}`,
      `${base}?open=${itemId(2)}&entry=${entryId(1)}`,
    ]) {
      await page.viewport(1440, 900)
      const { unmount } = await workspace({
        route,
        entries: [claim(1, itemId(1), 'draft'), claim(2, itemId(2), 'approved')],
      })
      await expect
        .poll(() => document.querySelector('[role="dialog"] form, [role="dialog"] input'))
        .not.toBeNull()
      expect(missing()).toBeNull()
      await expect.poll(openItem).toBe(itemId(1))
      await expect.poll(addressNow).toContain(`open=${itemId(1)}`)
      expect(addressNow()).toContain(`entry=${entryId(1)}`)
      await unmount()
    }
  })

  it('still opens the form for a new claim the address asks for', async () => {
    await page.viewport(1440, 900)
    await workspace({ route: `${base}?open=${itemId(1)}&entry=new` })
    await expect.poll(() => document.querySelector('[role="dialog"]')).not.toBeNull()
  })
})

describe('where filing is shut', () => {
  const shut = (reason: string) => ({ state: 'blocked' as const, reason })
  const filing = (reason: string) => ({
    listMyEntries: () =>
      Effect.succeed({
        participantId: PARTICIPANT_ID,
        entries: [claim(1, itemId(1), 'approved'), claim(2, itemId(1), 'in_review')],
        filing: [itemId(1), itemId(2)].map((id) => ({
          itemId: id,
          create: shut(reason),
          submit: shut(reason),
        })),
        nextCursor: null,
        attention: { unreadEntryIds: [] },
      }),
  })
  const archived = () =>
    Effect.succeed({
      batch: {
        id: BATCH_ID,
        name: '2026 春季综测',
        descriptionMd: null,
        manageable: false,
        reviewReasons: { reject: [], escalate: [] },
        response: null,
        capabilities: {
          personal: true,
          review: false,
          record: false,
          manage: false,
          redetermine: false,
          readAll: false,
        },
        participantCount: 12,
        materialRange: { start: '2026-03-01', end: '2026-09-01' },
        timezone: 'Asia/Shanghai',
        status: 'archived',
        configRevision: 1,
        currentPhaseId: null,
        currentPhaseName: null,
        createdAt: '2026-02-01T00:00:00.000Z',
      },
    })

  // Where the next claim would start, the reason it cannot, naming the act
  // and the stage that shut it - not a key that says only "unavailable".
  it('says why at the foot of the list, naming the stage', async () => {
    await page.viewport(1440, 900)
    await workspace({ route: `${base}?open=${itemId(1)}`, stubs: filing('phase-closed') })
    const held = page.getByTestId('filing-held')
    await expect.element(held).toHaveAttribute('data-reason', 'phase-closed')
    // the sentence that names the stage, which this round has
    await expect.element(held).toHaveAttribute('data-said', 'held-phase')
    // said there once: no greyed key beside the title saying only "not now"
    expect(page.getByTestId('file-claim').elements()).toHaveLength(0)
  })

  it('says why in an empty question, in place of its key', async () => {
    await page.viewport(1440, 900)
    await workspace({ route: `${base}?open=${itemId(2)}`, stubs: filing('item-out-of-scope') })
    const tray = page.getByTestId('entries-tray')
    await expect.element(tray).toHaveAttribute('data-reason', 'item-out-of-scope')
    await expect.element(tray).toHaveAttribute('data-said', 'held-item-scope')
    expect(tray.element().querySelector('[data-testid="file-claim"]')).toBeNull()
  })

  // A stage that opens only some questions says which, where it holds filing
  // on another: the reader learns where filing is open, not only that it is
  // shut here. A few by name, and how many past them.
  it('names the questions a stage opens where it holds filing on another', async () => {
    await page.viewport(1440, 900)
    const stage = (items: readonly { id: string; title: string }[]) => ({
      getTimeline: () =>
        Effect.succeed({
          timeline: [
            {
              phaseId: 'p1',
              displayName: '集中填报',
              entryNote: '',
              status: 'ended',
              description: '',
              entry: { kind: 'entered', at: '2026-03-01T00:00:00.000Z' },
              scope: { items: null, participantsLimited: false },
            },
            {
              phaseId: 'p2',
              displayName: '补充提交',
              entryNote: '',
              status: 'current',
              description: '',
              entry: { kind: 'entered', at: '2026-04-01T00:00:00.000Z' },
              scope: { items, participantsLimited: false },
            },
          ],
        }),
    })
    const named = (n: number) => ({ id: itemId(n), title: `品德题目 ${String(n)}` })
    const held = page.getByTestId('filing-held')

    const two = await workspace({
      route: `${base}?open=${itemId(1)}`,
      stubs: { ...filing('item-out-of-scope'), ...stage([named(3), named(4)]) },
    })
    await expect.element(held).toHaveAttribute('data-said', 'held-item-scope-only')
    expect(held.element().textContent).toContain('品德题目 3')
    expect(held.element().textContent).toContain('品德题目 4')
    await two.unmount()

    // five of them: three by name, the rest counted
    const five = await workspace({
      route: `${base}?open=${itemId(1)}`,
      stubs: {
        ...filing('item-out-of-scope'),
        ...stage([3, 4, 5, 6, 7].map(named)),
      },
    })
    await expect.element(held).toHaveAttribute('data-said', 'held-item-scope-only')
    expect(held.element().textContent).toContain('品德题目 5')
    expect(held.element().textContent).not.toContain('品德题目 6')
    await five.unmount()

    // none that can be named: said as some
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      stubs: { ...filing('item-out-of-scope'), ...stage([]) },
    })
    await expect.element(held).toHaveAttribute('data-said', 'held-item-scope-some')
  })

  // A route with nowhere to stand for the reader is no stage's doing: the
  // key's place says so from the first look, not after a filled-in form.
  it('says a route with nowhere to stand for the reader, in place of its key', async () => {
    await page.viewport(1440, 900)
    await workspace({ route: `${base}?open=${itemId(2)}`, stubs: filing('review-level-missing') })
    const tray = page.getByTestId('entries-tray')
    await expect.element(tray).toHaveAttribute('data-reason', 'review-level-missing')
    await expect.element(tray).toHaveAttribute('data-said', 'held-route')
    expect(tray.element().querySelector('[data-testid="file-claim"]')).toBeNull()
  })

  // Known from the structure before any question is opened: a question the
  // reader can never hand a claim on under says so quietly where a word
  // would go - and only that reason, which no stage lifts. A question with
  // work on it keeps the word for the work.
  it('marks in the structure a question with nowhere to stand, before it is opened', async () => {
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
    ] as const) {
      await page.viewport(width, height)
      const gate = (id: string, reason: string | null) => ({
        itemId: id,
        create: reason === null ? { state: 'available' as const, reason: null } : shut(reason),
        submit: reason === null ? { state: 'available' as const, reason: null } : shut(reason),
      })
      const { unmount } = await workspace({
        route: base,
        items: [1, 2, 3, 4].map((n) => question(n, `品德题目 ${String(n)}`, BAND_A)),
        stubs: {
          listMyEntries: () =>
            Effect.succeed({
              participantId: PARTICIPANT_ID,
              entries: [claim(1, itemId(4), 'draft')],
              filing: [
                gate(itemId(1), null),
                gate(itemId(2), 'review-level-missing'),
                gate(itemId(3), 'phase-closed'),
                gate(itemId(4), 'review-level-missing'),
              ],
              nextCursor: null,
              attention: { unreadEntryIds: [] },
            }),
        },
      })
      await expect
        .poll(() => railRow(2)?.querySelector('[data-word]')?.getAttribute('data-held'))
        .toBe('review-level-missing')
      const held = (n: number) => railRow(n).querySelector('[data-held]') !== null
      expect({ width, open: held(1), stage: held(3), work: held(4) }).toEqual({
        width,
        open: false,
        stage: false,
        work: false,
      })
      expect(railRow(4).querySelector('[data-word]')).not.toBeNull()
      await unmount()
    }
  })

  it('says an archived round is why, and keeps no dead key at a phone’s foot', async () => {
    await page.viewport(390, 844)
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      stubs: { ...filing('no-active-phase'), getBatch: archived },
    })
    const held = page.getByTestId('filing-held')
    await expect.element(held).toHaveAttribute('data-said', 'held-archived')
    expect(page.getByTestId('phone-foot').elements()).toHaveLength(0)
    expect(page.getByTestId('file-claim').elements()).toHaveLength(0)
  })
})

describe('the page’s own words', () => {
  // The owner's rule for this page: no interpunct anywhere in what it says.
  it('never separates anything with a middle dot', async () => {
    await page.viewport(1440, 900)
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      entries: [
        claim(1, itemId(1), 'needs_revision', {
          refusal: {
            kind: 'returned',
            reason: null,
            comment: '证书扫描件不清晰',
            suggestedPayload: null,
            actorName: null,
            at: '2026-04-02T00:00:00.000Z',
          },
        }),
        claim(2, itemId(1), 'approved'),
        claim(3, itemId(1), 'in_review'),
      ],
    })
    await expect.poll(() => rows().length).toBe(3)
    expect(document.body.textContent).not.toContain('·')
    await userEvent.click(rows()[0]!)
    await expect.element(page.getByRole('dialog')).toBeVisible()
    expect(document.body.textContent).not.toContain('·')
  })
})

describe('an edited diary', () => {
  // A stage moved or reworded, with nothing in effect changed: what shows the
  // timetable, and the alarm set from it, read it again. No screen has to ask.
  it('reads the timetable again when the plan is edited', async () => {
    await page.viewport(1440, 900)
    const timeline = vi.fn(() => Effect.succeed({ timeline: [] }))
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    await workspace({
      route: base,
      stubs: {
        getTimeline: timeline,
        watchBatch: () =>
          Effect.succeed(
            Stream.concat(
              Stream.fromEffect(
                Effect.promise(() => gate).pipe(Effect.as({ kind: 'plan-changed' as const })),
              ),
              Stream.never,
            ),
          ),
      },
    })
    await vi.waitFor(() => expect(timeline).toHaveBeenCalled())
    const before = timeline.mock.calls.length
    release()
    await vi.waitFor(() => expect(timeline.mock.calls.length).toBeGreaterThan(before))
  })
})
