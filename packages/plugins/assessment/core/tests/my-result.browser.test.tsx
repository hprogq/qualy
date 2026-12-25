import { Effect } from 'effect'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import MyResultPage from '../src/client/result/MyResultPage.tsx'
import { ResultLedger } from '../src/client/result/ResultLedger.tsx'
import {
  type Availability,
  bandOf,
  batch,
  BATCH_ID,
  counted,
  entry,
  group,
  hidden,
  item,
  itemRow,
  normal,
  onPaper,
  PAGES,
  type Paper,
  PARTICIPANT_ID,
  type Refusal,
  screen,
  scroller,
  sectionOf,
} from './support/result-pages.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The page of one’s own results at every width, and while it loads.

afterEach(() => page.viewport(414, 896))

describe('the score page at a desk', () => {
  it('draws one account with an outline that follows the reading and jumps', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toHaveTextContent('49.50')
    await expect
      .element(page.getByTestId('result-ledger'))
      .toHaveAttribute('data-layout', 'outline')
    const outline = page.getByTestId('outline-group')
    await expect.poll(() => outline.elements().length).toBe(5)
    expect(page.getByTestId('result-strip').elements()).toHaveLength(0)
    // the round's full marks - the deductions add nothing to them - divide
    // into the groups that came to something
    await expect.element(page.getByTestId('result-out-of')).toHaveAttribute('data-full', '100.00')
    await expect.element(page.getByTestId('result-shares')).toHaveAttribute('data-count', '3')

    await page
      .getByRole('button', { name: /学业与科研/ })
      .first()
      .click()
    // the group comes to the top of the reading, and the outline says which
    await expect
      .poll(() =>
        Math.abs(
          sectionOf('g2').getBoundingClientRect().top - scroller().getBoundingClientRect().top,
        ),
      )
      .toBeLessThan(2)
    await expect
      .element(page.getByTestId('outline-group').nth(1))
      .toHaveAttribute('aria-current', 'true')
    // and the reader's place moved with it, not only their eyes
    expect(document.activeElement).toBe(bandOf('g2'))

    // A jump still moves focus to the requested group when it cannot reach
    // the reading line, but it does not change which group is at the top.
    await page
      .getByRole('button', { name: /综合表现/ })
      .first()
      .click()
    await expect.poll(() => document.activeElement).toBe(bandOf('g4'))
    const box = scroller()
    await expect.poll(() => box.scrollHeight - box.clientHeight - box.scrollTop).toBeLessThan(2)
    await expect.element(outline.nth(3)).not.toHaveAttribute('aria-current')
  })

  it('holds each top group’s band to the top while its rows pass under it', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    const section = sectionOf('g2')
    scroller().scrollTop +=
      section.getBoundingClientRect().top - scroller().getBoundingClientRect().top + 120
    await expect
      .poll(() =>
        Math.abs(bandOf('g2').getBoundingClientRect().top - scroller().getBoundingClientRect().top),
      )
      .toBeLessThan(2)
    // the outline follows the reading, not only a press
    await expect
      .element(page.getByTestId('outline-group').nth(1))
      .toHaveAttribute('aria-current', 'true')
  })

  it('writes every limit that bit as its own line, with the difference', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    const limits = page.getByTestId('group-adjustment').elements()
    expect(
      limits.map((one) => [one.getAttribute('data-rule'), one.getAttribute('data-delta')]),
    ).toEqual([
      ['cap', '-66.00'],
      ['cap', '-4.00'],
    ])
    await expect.element(page.getByTestId('result-moving')).toHaveAttribute('data-trimmed', '70.00')
  })

  it('marks how far each group has got under its figure, not across the row', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.poll(() => page.getByTestId('outline-group').elements().length).toBe(5)
    let meters = 0
    for (const entry of page.getByTestId('outline-group').elements()) {
      const meter = entry.querySelector(':scope > [aria-hidden]')
      // a group with no limit has nothing to fill
      if (meter === null) continue
      meters += 1
      const mark = meter.getBoundingClientRect()
      const row = entry.getBoundingClientRect()
      // a full group's mark drawn across the row reads as a rule between rows
      expect(mark.width).toBeLessThan(row.width / 3)
      expect(row.right - mark.right).toBeLessThan(16)
    }
    expect(meters).toBe(4)
  })

  it('says in the head what is still moving', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    const moving = page.getByTestId('result-moving')
    // four and two under review on research, three and one asked on volunteering
    await expect.element(moving).toHaveAttribute('data-pending', '10')
    await expect.element(moving).toHaveAttribute('data-drafts', '1')
  })
})

describe('the score page on a phone', () => {
  it('keeps the group bands below the borderless navigation in the initial HTML', async () => {
    await page.viewport(390, 844)
    const paper = normal()
    const host = document.createElement('div')
    const root = document.documentElement
    const locale = root.getAttribute('data-locale')
    document.body.append(host)
    try {
      root.setAttribute('data-locale', 'zh-CN')
      host.innerHTML = renderToString(
        <ResultLedger
          result={paper.result}
          items={paper.items}
          entries={paper.entries}
          reader="owner"
          stickyTop={24}
        />,
      )
      const strip = page.getByTestId('result-strip').element()
      const css = getComputedStyle(strip)
      expect(css.display).toBe('flex')
      expect(css.borderBlockStartWidth).toBe('0px')
      expect(css.borderBlockEndWidth).toBe('0px')
      expect(parseFloat(getComputedStyle(bandOf('g1')).top)).toBe(
        parseFloat(css.top) + strip.getBoundingClientRect().height,
      )
    } finally {
      host.remove()
      if (locale === null) root.removeAttribute('data-locale')
      else root.setAttribute('data-locale', locale)
    }
  })

  it('folds the outline into chips pinned over the bands, and fits the screen', async () => {
    await page.viewport(390, 844)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    await expect.element(page.getByTestId('result-ledger')).toHaveAttribute('data-layout', 'strip')
    expect(page.getByTestId('result-outline').elements()).toHaveLength(0)
    // nothing runs off the side
    const seat = page.getByTestId('result-ledger').element() as HTMLElement
    expect(seat.scrollWidth).toBeLessThanOrEqual(seat.clientWidth + 1)
    expect(scroller().scrollWidth).toBeLessThanOrEqual(scroller().clientWidth + 1)

    const chipOf = (groupId: string) =>
      page
        .getByTestId('strip-group')
        .elements()
        .find((one) => one.getAttribute('data-group') === groupId) as HTMLElement
    await userEvent.click(chipOf('g2'))
    await expect.poll(() => chipOf('g2').getAttribute('aria-current')).toBe('true')
    // the chips hold to the top, and the band stands just under them
    const strip = page.getByTestId('result-strip').element()
    await expect
      .poll(() =>
        Math.abs(strip.getBoundingClientRect().top - scroller().getBoundingClientRect().top),
      )
      .toBeLessThan(2)
    await expect
      .poll(() =>
        Math.abs(bandOf('g2').getBoundingClientRect().top - strip.getBoundingClientRect().bottom),
      )
      .toBeLessThan(2)
    await userEvent.click(chipOf('g3'))
    await expect.poll(() => chipOf('g3').getAttribute('aria-current')).toBe('true')
  })

  it('keeps the group at the reading line highlighted at the end of the ledger', async () => {
    await page.viewport(834, 1112)
    await screen(normal())
    const strip = page.getByTestId('result-strip')
    await expect.element(strip).toBeVisible()
    const box = scroller()
    const row = strip.element()
    const readingOffset = row.getBoundingClientRect().height
    // Size the scrollport so the end is reached while the second group is
    // still at the reading line and the last group is farther down.
    const inSecond =
      sectionOf('g2').getBoundingClientRect().top -
      box.getBoundingClientRect().top +
      box.scrollTop -
      readingOffset +
      16
    box.style.height = `${box.scrollHeight - Math.round(inSecond)}px`
    box.scrollTop = box.scrollHeight
    await expect
      .poll(() => row.querySelector('[aria-current="true"]')?.getAttribute('data-group'))
      .toBe('g2')
    expect(box.scrollTop + box.clientHeight).toBe(box.scrollHeight)
    expect(sectionOf('g3').getBoundingClientRect().top).toBeGreaterThan(
      row.getBoundingClientRect().bottom,
    )
    box.scrollTop -= 3
    await expect
      .poll(() => row.querySelector('[aria-current="true"]')?.getAttribute('data-group'))
      .toBe('g2')
  })

  it('keeps the mark a row opens with on the line of its last words', async () => {
    for (const width of [390, 360]) {
      await page.viewport(width, 844)
      const { unmount } = await screen(normal())
      await expect.element(page.getByTestId('result-total')).toBeVisible()
      for (const made of document.querySelectorAll<HTMLElement>('[data-made]')) {
        const mark = [...made.parentElement!.querySelectorAll('svg')].find(
          (one) => one.getBoundingClientRect().width > 0,
        )
        if (mark === undefined) continue
        const box = mark.getBoundingClientRect()
        const middle = (box.top + box.bottom) / 2
        // the words themselves, not the space that joins the mark to them
        const words: DOMRect[] = []
        const walk = document.createTreeWalker(made, NodeFilter.SHOW_TEXT)
        for (let node = walk.nextNode(); node !== null; node = walk.nextNode()) {
          if ((node.textContent ?? '').trim() === '') continue
          const range = document.createRange()
          range.selectNodeContents(node)
          words.push(...range.getClientRects())
        }
        const item = made.closest<HTMLElement>('[data-item]')?.dataset['item']
        expect(
          words.some((line) => line.top <= middle && middle <= line.bottom),
          `${String(width)} ${String(item)}`,
        ).toBe(true)
      }
      await unmount()
    }
  })

  it('keeps long names and long claims inside the screen', async () => {
    await page.viewport(390, 844)
    const longGroup = '学生在校期间参加国家级与省级学科竞赛及大学生创新创业训练计划项目获奖情况认定'
    const longTitle =
      '参加全国大学生数学建模竞赛、电子设计竞赛、挑战杯课外学术科技作品竞赛等国家级学科竞赛并获得一等奖及以上奖项'
    const unbroken = 'https://example.edu.cn/competitions/2026/national/award-certificates/0001'
    const claims = ['a', 'b', 'c'].map((key) =>
      entry(`long-${key}`, 'long-q', 'approved', { name: `${longTitle}${key}`, level: unbroken }),
    )
    await screen(
      onPaper<Paper>({
        result: {
          mode: 'provisional',
          total: '18.00',
          groups: [
            group('long-g', longGroup, { final: '18.00', cap: '20.00' }),
            group('other-g', `${longGroup}（续）`, { final: '0.00', cap: '10.00' }),
          ],
          lines: claims.map((one) => counted(one.id, 'long-q', '6.00')),
        },
        items: [
          item('long-q', 'long-g', longTitle, { each: '6' }),
          item('long-r', 'other-g', `${longTitle}（团体）`, { each: '4' }),
          item('long-s', 'other-g', unbroken, { each: '1' }),
        ],
        entries: [...claims, entry('long-r-a', 'long-r', 'needs_revision')],
      }),
    )
    await expect.element(page.getByTestId('result-total')).toHaveTextContent('18.00')
    await userEvent.click(itemRow('long-q').querySelector('button[aria-expanded]') as HTMLElement)
    const fold = itemRow('long-q').querySelector('[data-testid="ledger-lines"]') as HTMLElement
    await expect.poll(() => fold.getAttribute('data-open')).toBe('true')
    const seat = page.getByTestId('result-ledger').element() as HTMLElement
    expect(seat.scrollWidth).toBeLessThanOrEqual(seat.clientWidth + 1)
    expect(scroller().scrollWidth).toBeLessThanOrEqual(scroller().clientWidth + 1)
    for (const row of document.querySelectorAll<HTMLElement>('[data-testid="ledger-item"]')) {
      expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1)
    }
    // a chip with a long name still leaves room for the others
    const strip = page.getByTestId('result-strip').element() as HTMLElement
    for (const chip of page.getByTestId('strip-group').elements()) {
      expect(chip.getBoundingClientRect().width).toBeLessThan(strip.clientWidth * 0.8)
    }
  })
})

describe('the score page between a phone and a desk', () => {
  it('uses the chips on a tablet, with the bands under them', async () => {
    await page.viewport(834, 1112)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    await expect.element(page.getByTestId('result-ledger')).toHaveAttribute('data-layout', 'strip')
    expect(page.getByTestId('result-outline').elements()).toHaveLength(0)
    const strip = page.getByTestId('result-strip').element()
    const chip = page
      .getByTestId('strip-group')
      .elements()
      .find((one) => one.getAttribute('data-group') === 'g2') as HTMLElement
    await userEvent.click(chip)
    await expect
      .poll(() =>
        Math.abs(bandOf('g2').getBoundingClientRect().top - strip.getBoundingClientRect().bottom),
      )
      .toBeLessThan(2)
    expect(scroller().scrollWidth).toBeLessThanOrEqual(scroller().clientWidth + 1)
  })

  it('holds the statement to its width in the middle of a very wide screen', async () => {
    await page.viewport(1920, 1080)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    await expect
      .element(page.getByTestId('result-ledger'))
      .toHaveAttribute('data-layout', 'outline')
    const seat = page.getByTestId('result-ledger').element().getBoundingClientRect()
    const body = page.getByTestId('result-outline').element().parentElement!.getBoundingClientRect()
    // the outline and the statement together, centred, never stretched
    expect(body.width).toBeLessThanOrEqual(232 + 24 + 820 + 1)
    expect(Math.abs(body.left - seat.left - (seat.right - body.right))).toBeLessThan(2)
    const card = sectionOf('g1').parentElement!.getBoundingClientRect()
    expect(card.width).toBeLessThanOrEqual(820 + 1)
  })
})

describe('the score page while it loads', () => {
  it('draws the shape of the ledger until the account arrives', async () => {
    await page.viewport(1440, 900)
    await screen(normal(), { getMyResult: () => Effect.never })
    // the batch has arrived and the account has not: the ledger's own shape
    // stands in for it, not only the batch's loading
    const skeleton = page.getByTestId('result-skeleton')
    await expect.element(skeleton).toBeVisible()
    expect(skeleton.element().closest('[role="status"]')).not.toBeNull()
    expect(page.getByTestId('result-total').elements()).toHaveLength(0)
  })
})

describe('a claim read in its drawer on the score page', () => {
  const available: Availability = { state: 'available', reason: null }
  const can = (acts: readonly ('edit' | 'submit' | 'withdraw' | 'appeal' | 'abandon')[]) => ({
    edit: acts.includes('edit') ? available : hidden,
    submit: acts.includes('submit') ? available : hidden,
    withdraw: acts.includes('withdraw') ? available : hidden,
    appeal: acts.includes('appeal') ? available : hidden,
    abandon: acts.includes('abandon') ? available : hidden,
  })
  const refusal = (kind: 'rejected' | 'returned', comment: string): Refusal => ({
    kind,
    reason: null,
    comment,
    suggestedPayload: null,
    actorName: null,
    at: '2026-03-06T06:00:00.000Z',
  })
  // one question: a claim under review, one sent back, and one refused
  const paper = (): Paper =>
    onPaper<Paper>({
      result: {
        mode: 'provisional',
        total: '0.00',
        groups: [group('g', '学术与科研', { final: '0.00', cap: '20.00' })],
        lines: [
          {
            lineId: 'entry:no',
            kind: 'excluded-evidence' as const,
            label: '学术竞赛获奖',
            value: '0.00',
            itemId: 'q',
            provenance: { entryId: 'no' },
          },
        ],
      },
      items: [item('q', 'g', '学术竞赛获奖', { each: '6' })],
      entries: [
        entry('sent', 'q', 'in_review', { name: '数学建模', capabilities: can(['withdraw']) }),
        entry('back', 'q', 'needs_revision', {
          name: '电子设计',
          refusal: refusal('returned', '证书扫描件模糊'),
          capabilities: can(['edit', 'abandon']),
        }),
        entry('no', 'q', 'rejected', {
          name: '挑战杯',
          refusal: refusal('rejected', '项目未结题'),
          capabilities: can(['appeal']),
        }),
      ],
    })

  const openClaim = async (entryId: string) => {
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    const row = itemRow('q')
    const toggle = row.querySelector('button[aria-expanded]') as HTMLElement
    if (toggle.getAttribute('aria-expanded') !== 'true') await userEvent.click(toggle)
    await userEvent.click(
      row.querySelector(`[data-testid="ledger-line"][data-entry="${entryId}"]`) as HTMLElement,
    )
    const drawer = page.getByRole('dialog')
    await expect.element(drawer).toBeVisible()
    return drawer
  }

  it('says why a claim came back on its own row', async () => {
    await page.viewport(1440, 900)
    await screen(paper())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    await userEvent.click(itemRow('q').querySelector('button[aria-expanded]') as HTMLElement)
    const line = (entryId: string) =>
      itemRow('q').querySelector<HTMLElement>(
        `[data-testid="ledger-line"][data-entry="${entryId}"]`,
      )!
    expect(line('back').getAttribute('data-note')).toBe('return')
    expect(line('back').textContent).toContain('证书扫描件模糊')
    expect(line('no').getAttribute('data-note')).toBe('refusal')
    expect(line('sent').getAttribute('data-note')).toBeNull()
    // the order the reader acts in: what waits on them, then what is under review
    expect(
      [...itemRow('q').querySelectorAll('[data-testid="ledger-line"]')].map((one) =>
        one.getAttribute('data-entry'),
      ),
    ).toEqual(['back', 'sent', 'no'])
  })

  it('takes a claim back from its drawer without leaving the page', async () => {
    await page.viewport(1440, 900)
    const setEntryStatus = vi.fn(() => Effect.succeed({ entry: entry('sent', 'q', 'draft') }))
    await screen(paper(), { setEntryStatus })
    const drawer = await openClaim('sent')
    await drawer.getByRole('button', { name: '撤回提交' }).click()
    // asked first, as on the filing page
    await expect.element(page.getByRole('alertdialog')).toBeVisible()
    expect(setEntryStatus).not.toHaveBeenCalled()
    await page.getByTestId('confirm-accept').click()
    await vi.waitFor(() => expect(setEntryStatus).toHaveBeenCalledOnce())
    expect(setEntryStatus).toHaveBeenCalledWith(
      expect.objectContaining({ params: { entryId: 'sent' }, payload: { status: 'draft' } }),
    )
    expect(page.getByTestId('entries-page').elements()).toHaveLength(0)
    expect(addressNow()).toContain('/my-result')
  })

  it('appeals from its drawer without leaving the page', async () => {
    await page.viewport(1440, 900)
    const appealEntry = vi.fn(() => Effect.succeed({ entry: entry('no', 'q', 'rejected') }))
    await screen(paper(), { appealEntry })
    const drawer = await openClaim('no')
    await drawer.getByRole('button', { name: '申诉' }).click()
    const reason = page.getByRole('textbox')
    await expect.element(reason).toBeVisible()
    await reason.fill('项目已于三月结题')
    await page.getByRole('button', { name: '申诉' }).last().click()
    await vi.waitFor(() => expect(appealEntry).toHaveBeenCalledOnce())
    expect(appealEntry).toHaveBeenCalledWith(expect.objectContaining({ params: { entryId: 'no' } }))
    expect(page.getByTestId('entries-page').elements()).toHaveLength(0)
  })

  it('goes to My entries only to rewrite a claim, and the button says so', async () => {
    await page.viewport(1440, 900)
    await screen(paper())
    const drawer = await openClaim('back')
    // named for where it goes; the filing page's own word would not say
    await drawer.getByRole('button', { name: '去我的申报修改' }).click()
    await expect.element(page.getByTestId('entries-page')).toBeInTheDocument()
    expect(addressNow()).toContain('open=q')
    expect(addressNow()).toContain('entry=back')
  })

  // Read by the claim (ruling of 2026-09-26): a drawer reads the claim in
  // it, and a neighbour under the same question keeps its own news.
  it('counts a claim read in its drawer as that claim read, and no other', async () => {
    await page.viewport(1440, 900)
    const looked = vi.fn((_: { params: { batchId: string; entryId: string } }) =>
      Effect.succeed({ ok: true as const }),
    )
    const round = paper()
    await screen(round, {
      markMyEntryRead: looked,
      listMyEntries: () =>
        Effect.succeed({
          participantId: PARTICIPANT_ID,
          entries: round.entries,
          nextCursor: null,
          attention: { unreadEntryIds: ['back'] },
        }),
    })
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    // the account on its own is not the claim read
    expect(looked).not.toHaveBeenCalled()
    // a claim without news under the same question reads nothing
    await openClaim('sent')
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(looked).not.toHaveBeenCalled()
    await userEvent.keyboard('{Escape}')
    await openClaim('back')
    await vi.waitFor(() => expect(looked).toHaveBeenCalledOnce())
    expect(looked).toHaveBeenCalledWith(
      expect.objectContaining({ params: { batchId: BATCH_ID, entryId: 'back' } }),
    )
    // read once, it is not news the next time either
    await userEvent.keyboard('{Escape}')
    await openClaim('back')
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(looked).toHaveBeenCalledOnce()
  })

  it('keeps the claim open across a reload of the address', async () => {
    await page.viewport(390, 844)
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
        assessment: {
          getBatch: () => Effect.succeed({ batch }),
          getMyResult: () => Effect.succeed(paper().result),
          listMyCourses: () => Effect.succeed({ courses: [] }),
          getMyOverview: () => Effect.succeed({ participant: null, reviewer: null }),
          listMyActivity: () => Effect.succeed({ items: [], nextCursor: null }),
          getEntryHistory: () => Effect.succeed({ revisions: [], events: [], rounds: [] }),
          listItems: () =>
            Effect.succeed({ items: paper().items, capabilities: { canManage: false } }),
          listMyEntries: () =>
            Effect.succeed({
              participantId: PARTICIPANT_ID,
              entries: paper().entries,
              nextCursor: null,
              attention: { unreadEntryIds: [] },
            }),
        },
      }),
      routes: [{ path: '/assessment/batches/:batchId/my-result', element: <MyResultPage /> }],
      route: `/assessment/batches/${BATCH_ID}/my-result?detail=back`,
    })
    const drawer = page.getByRole('dialog')
    await expect.element(drawer).toBeVisible()
    await expect.element(drawer.getByText('证书扫描件模糊').first()).toBeVisible()
  })

  // A link to a claim that is not among the reader's opens its drawer all
  // the same, to say so and to take the name out of the address - never
  // nothing at all, with the stale name left standing.
  it('says a claim the address names is not there, and clears it', async () => {
    for (const width of [1440, 390]) {
      await page.viewport(width, 900)
      const { unmount } = await renderScreen({
        client: fakeClient({
          app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
          assessment: {
            getBatch: () => Effect.succeed({ batch }),
            getMyResult: () => Effect.succeed(paper().result),
            listMyCourses: () => Effect.succeed({ courses: [] }),
            getMyOverview: () => Effect.succeed({ participant: null, reviewer: null }),
            listMyActivity: () => Effect.succeed({ items: [], nextCursor: null }),
            getEntryHistory: () => Effect.succeed({ revisions: [], events: [], rounds: [] }),
            listItems: () =>
              Effect.succeed({ items: paper().items, capabilities: { canManage: false } }),
            listMyEntries: () =>
              Effect.succeed({
                participantId: PARTICIPANT_ID,
                entries: paper().entries,
                nextCursor: null,
                attention: { unreadEntryIds: [] },
              }),
          },
        }),
        routes: [{ path: '/assessment/batches/:batchId/my-result', element: <MyResultPage /> }],
        route: `/assessment/batches/${BATCH_ID}/my-result?detail=gone`,
      })
      const missing = () =>
        document.querySelector('[data-testid="claim-missing"] [data-slot="resource-state"]')
      await expect.poll(() => missing()?.getAttribute('data-state')).toBe('missing')
      await page.getByTestId('claim-missing').getByRole('button').click()
      await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull()
      expect({ width, address: addressNow().includes('detail=') }).toEqual({
        width,
        address: false,
      })
      // the account is still there under it
      expect(page.getByTestId('result-total').elements()).toHaveLength(1)
      await unmount()
    }
  })
})

describe('a score page that could not be read', () => {
  // The account on its own ground: a failure says what kind it is under a
  // heading of its own, and offers another try only where that can help.
  it('says what kept the account from loading, and asks again only where that can help', async () => {
    for (const [code, kind, retries] of [
      ['SERVICE_UNAVAILABLE', 'unavailable', 1],
      ['ACCESS_DENIED', 'denied', 0],
    ] as const) {
      await page.viewport(1440, 900)
      const { unmount } = await screen(normal(), {
        getMyResult: () => Effect.fail(apiError(code)),
      })
      const state = () => document.querySelector('[data-slot="resource-state"]')
      await expect.poll(() => state()?.getAttribute('data-state')).toBe(kind)
      expect({
        code,
        heading: state()!.querySelector('h2') !== null,
        retries: state()!.querySelectorAll('[data-slot="resource-state-actions"] button').length,
      }).toEqual({ code, heading: true, retries })
      await unmount()
    }
  })
})
