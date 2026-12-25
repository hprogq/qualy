import { Effect, Stream } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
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
  hidden,
  itemId,
  openItem,
  PARTICIPANT_ID,
  question,
  railRow,
  recorded,
  rows,
  SUB_B,
  TAIL,
  workspace,
} from './support/entries-desk.tsx'
import { addressNow } from './support/screen.tsx'

// Finding a question: the structure beside the claims, and its figures.

afterEach(() => page.viewport(1280, 800))

const pressBack = () =>
  (document.querySelector('[data-testid="history-back"]') as HTMLButtonElement).click()
const shape = () =>
  document.querySelector('[data-testid="entries-workspace"]')?.getAttribute('data-screen')

/** a long paper: thirty questions under one section */
const THIRTY = Array.from({ length: 30 }, (_, i) =>
  question(i + 1, `品德题目 ${String(i + 1)}`, BAND_A),
)

/** wholly on screen within the pane that scrolls it, clear of the section head pinned at its top */
const inView = (element: HTMLElement, scroller: Element) => {
  const port = scroller.getBoundingClientRect()
  const at = element.getBoundingClientRect()
  return at.top >= port.top + 44 && at.bottom <= port.bottom
}

describe('finding a question', () => {
  it('keeps the project rail scrollbar in front of pinned section headers', async () => {
    await page.viewport(1440, 800)
    await workspace({ route: base, items: THIRTY })
    await expect.element(page.getByTestId('structure-rail')).toBeVisible()
    const rail = page.getByTestId('structure-rail').element()
    const port = rail.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')!
    const scrollArea = port.closest('[data-slot="scroll-area"]')!
    const header = rail.querySelector(`[data-rail-row="${BAND_A}"]`)!.parentElement!
    port.scrollTop = 160
    await userEvent.hover(scrollArea)
    await expect
      .poll(() => {
        const bar = scrollArea.querySelector('[data-orientation="vertical"]')
        if (bar === null || port.scrollTop === 0) return false
        const edge = bar.getBoundingClientRect()
        const pinned = header.getBoundingClientRect()
        const hit = document.elementFromPoint(edge.left + edge.width / 2, pinned.top + 8)
        return hit !== null && bar.contains(hit)
      })
      .toBe(true)
  })

  it('lands on the question the address names, and marks it in the structure', async () => {
    await page.viewport(1440, 900)
    await workspace({ route: `${base}?open=${TAIL}` })
    await expect.element(page.getByRole('heading', { name: '学科竞赛获奖' })).toBeVisible()
    expect(openItem()).toBe(TAIL)
    expect(document.querySelector(`[data-rail-row="${TAIL}"]`)?.getAttribute('aria-current')).toBe(
      'true',
    )
    // four levels deep, every section above it is a way back up
    const crumbs = page.getByRole('list', { name: '所在位置' })
    await expect.element(crumbs.getByRole('button', { name: /学业发展/ })).toBeVisible()
    await expect.element(crumbs.getByRole('button', { name: /竞赛奖项/ })).toBeVisible()
  })

  it('lands a desk without an address on the first question', async () => {
    await page.viewport(1440, 900)
    await workspace({ route: base })
    await expect.element(page.getByRole('heading', { name: '品德题目 1' })).toBeVisible()
    expect(openItem()).toBe(itemId(1))
  })

  it('stands in three columns at a desk; a tablet brings the requirements up in a sheet', async () => {
    await page.viewport(1440, 900)
    await workspace({ route: `${base}?open=${itemId(2)}` })
    const aside = page.getByRole('complementary', { name: '填报要求' })
    await expect.element(aside).toBeVisible()
    await expect.element(aside.getByTestId('item-requirements')).toBeVisible()
    await expect.element(page.getByTestId('requirements-key')).not.toBeVisible()

    await page.viewport(834, 1112)
    await expect
      .poll(() =>
        document.querySelector('[data-testid="entries-workspace"]')?.getAttribute('data-mode'),
      )
      .toBe('tablet')
    expect(page.getByRole('complementary', { name: '填报要求' }).elements()).toHaveLength(0)
    await page.getByTestId('requirements-key').click()
    const sheet = page.getByRole('dialog')
    await expect.element(sheet.getByTestId('item-requirements')).toBeVisible()
    // the question's own words on how to file travel with it
    await expect.element(sheet.getByText('按学校规定提交材料')).toBeVisible()
    // and the clause it scores by, quoted
    await expect.element(sheet.getByTestId('item-basis')).toMatchTextContent(/第七条/)
  })

  it.each([
    [1440, 340, 300],
    [1920, 380, 360],
  ] as const)(
    'gives a %ipx desk a %ipx structure and %ipx of requirements',
    async (wide, rail, aside) => {
      await page.viewport(wide, 900)
      await workspace({ route: `${base}?open=${itemId(2)}` })
      const requirements = page.getByRole('complementary', { name: '填报要求' })
      await expect.element(requirements).toBeVisible()
      // the column the structure stands in, its rule included
      await expect
        .poll(() =>
          Math.round(
            page.getByTestId('structure-rail').element().parentElement!.getBoundingClientRect()
              .width,
          ),
        )
        .toBe(rail)
      expect(Math.round(requirements.element().getBoundingClientRect().width)).toBe(aside)
    },
  )

  it('walks a phone from the structure into one question and back', async () => {
    await page.viewport(390, 844)
    await workspace({ route: base })
    await expect.poll(shape).toBe('structure')
    await page.getByRole('button', { name: /学科竞赛获奖/ }).click()
    await expect.poll(() => addressNow()).toContain(`open=${TAIL}`)
    await expect.poll(shape).toBe('item')
    await expect.element(page.getByRole('heading', { name: '学科竞赛获奖' })).toBeVisible()

    // the neighbours are one press away, and the structure one press back
    await page.getByRole('button', { name: '上一项' }).click()
    await expect.poll(() => addressNow()).toContain(`open=${itemId(8)}`)
    await page.getByRole('button', { name: /评分结构/ }).click()
    await expect.poll(() => addressNow()).not.toContain('open=')
    await expect.poll(shape).toBe('structure')
  })

  // Going into a question is the one layer the back key undoes: looking at
  // its neighbours, or pressing the way back up, stands in place of where
  // the reader was rather than piling up behind them.
  it('walks a phone back out one layer at a time, however many neighbours were looked at', async () => {
    await page.viewport(390, 844)
    await workspace({ route: base })
    await expect.poll(shape).toBe('structure')
    await page.getByRole('button', { name: /品德题目 3/ }).click()
    await expect.poll(() => addressNow()).toContain(`open=${itemId(3)}`)
    await page.getByRole('button', { name: '下一项' }).click()
    await expect.poll(() => addressNow()).toContain(`open=${itemId(4)}`)
    await page.getByRole('button', { name: '下一项' }).click()
    await expect.poll(() => addressNow()).toContain(`open=${itemId(5)}`)
    pressBack()
    await expect.poll(() => addressNow()).not.toContain('open=')
    await expect.poll(shape).toBe('structure')
  })

  // The way back up from a question the structure opened is the back key's
  // own step: it leaves no second structure behind it, so one more press
  // leaves the page - whatever was looked at or opened on the way.
  it('goes back up to a phone’s structure one press from leaving the page', async () => {
    await page.viewport(390, 844)
    await workspace({ route: '/elsewhere', entries: [claim(1, itemId(3), 'in_review')] })
    await page.getByTestId('to-entries').click()
    await expect.poll(shape).toBe('structure')
    await page.getByRole('button', { name: /品德题目 2/ }).click()
    await expect.poll(() => addressNow()).toContain(`open=${itemId(2)}`)
    await page.getByRole('button', { name: '下一项' }).click()
    await expect.poll(() => addressNow()).toContain(`open=${itemId(3)}`)
    // a claim's drawer opened and shut over the question on the way, once by
    // its own key and once by the back key
    await expect.poll(() => rows().length).toBe(1)
    await userEvent.click(rows()[0]!)
    await expect.poll(() => addressNow()).toContain('detail=')
    await page.getByRole('button', { name: '关闭' }).click()
    await expect.poll(() => addressNow()).not.toContain('detail=')
    await userEvent.click(rows()[0]!)
    await expect.poll(() => addressNow()).toContain('detail=')
    pressBack()
    await expect.poll(() => addressNow()).not.toContain('detail=')

    await page.getByRole('button', { name: /评分结构/ }).click()
    await expect.poll(shape).toBe('structure')
    expect(addressNow()).toBe(base)
    pressBack()
    await expect.poll(() => addressNow()).toBe('/elsewhere')
  })

  // Come in by a link, what lies behind the question is some other page, not
  // its structure: the way up stands in the question's place instead.
  it('goes up to the structure in place from a question a link opened', async () => {
    await page.viewport(390, 844)
    await workspace({ route: '/elsewhere' })
    await page.getByTestId('to-question').click()
    await expect.poll(shape).toBe('item')
    await page.getByRole('button', { name: /评分结构/ }).click()
    await expect.poll(shape).toBe('structure')
    expect(addressNow()).toBe(base)
    pressBack()
    await expect.poll(() => addressNow()).toBe('/elsewhere')
  })

  // A long structure keeps its place: back out of a question, the reader is
  // where they were in it, on the row they pressed; into one, they hear its
  // name.
  it('keeps a phone’s place in the structure, and its focus, across a question', async () => {
    await page.viewport(390, 844)
    await workspace({
      route: base,
      items: Array.from({ length: 30 }, (_, i) =>
        question(i + 1, `品德题目 ${String(i + 1)}`, BAND_A),
      ),
    })
    await expect.poll(shape).toBe('structure')
    const scroller = page.getByTestId('page-scroller').element()
    const row = () => document.querySelector(`[data-rail-row="${itemId(20)}"]`) as HTMLElement
    row().scrollIntoView({ block: 'center' })
    await expect.poll(() => scroller.scrollTop).toBeGreaterThan(200)
    const was = scroller.scrollTop
    await userEvent.click(row())
    await expect.poll(shape).toBe('item')
    await expect.poll(() => document.activeElement?.getAttribute('data-pane-title')).toBe('')
    expect(document.activeElement?.textContent).toBe('品德题目 20')

    await page.getByRole('button', { name: /评分结构/ }).click()
    await expect.poll(shape).toBe('structure')
    await expect.poll(() => Math.abs(scroller.scrollTop - was)).toBeLessThan(4)
    expect(document.activeElement).toBe(row())
  })

  // Focus lands on the row of the question left, which is not the row
  // pressed once the reader has stepped on from it: the structure shows it.
  it('shows the row a phone’s focus lands on, after stepping on from the one pressed', async () => {
    await page.viewport(390, 844)
    await workspace({ route: base, items: THIRTY })
    await expect.poll(shape).toBe('structure')
    const scroller = page.getByTestId('page-scroller').element()
    // the row pressed stands at the foot of the screen
    railRow(20).scrollIntoView({ block: 'end' })
    await expect.poll(() => scroller.scrollTop).toBeGreaterThan(200)
    await userEvent.click(railRow(20))
    await expect.poll(shape).toBe('item')
    await page.getByRole('button', { name: '下一项' }).click()
    await expect.poll(() => addressNow()).toContain(`open=${itemId(21)}`)
    await page.getByRole('button', { name: '下一项' }).click()
    await expect.poll(() => addressNow()).toContain(`open=${itemId(22)}`)

    await page.getByRole('button', { name: /评分结构/ }).click()
    await expect.poll(shape).toBe('structure')
    await expect.poll(() => document.activeElement).toBe(railRow(22))
    expect(inView(railRow(22), scroller)).toBe(true)
  })

  it('shows the row of a question a link opened, back on a phone’s structure', async () => {
    await page.viewport(390, 844)
    await workspace({ route: `${base}?open=${itemId(25)}`, items: THIRTY })
    await expect.poll(shape).toBe('item')
    await page.getByRole('button', { name: /评分结构/ }).click()
    await expect.poll(shape).toBe('structure')
    await expect.poll(() => document.activeElement).toBe(railRow(25))
    expect(inView(railRow(25), page.getByTestId('page-scroller').element())).toBe(true)
  })

  it('keeps the way to file at the foot of a phone, however little the question holds', async () => {
    await page.viewport(390, 844)
    await workspace({ route: `${base}?open=${itemId(7)}` })
    const foot = page.getByTestId('phone-foot')
    await expect.element(foot).toBeVisible()
    // one key, at the bottom edge where the thumb is - not a second one in
    // the empty list above it
    expect(page.getByTestId('file-claim').elements()).toHaveLength(1)
    await expect
      .poll(() => Math.round(window.innerHeight - foot.element().getBoundingClientRect().bottom))
      .toBeLessThan(2)
  })

  it('steps to the neighbouring question from the foot of the pane', async () => {
    await page.viewport(1440, 900)
    await workspace({ route: `${base}?open=${itemId(8)}` })
    const steps = page.getByRole('navigation', { name: '相邻项目' })
    await steps.getByRole('button', { name: /学科竞赛获奖/ }).click()
    await expect.poll(() => addressNow()).toContain(`open=${TAIL}`)
    await expect.poll(openItem).toBe(TAIL)
  })

  it('opens a section on its own, and a question from there', async () => {
    await page.viewport(1440, 900)
    await workspace({ route: base })
    // the section's own row in the structure, not its fold key beside it
    await expect.element(page.getByRole('heading', { name: '品德题目 1' })).toBeVisible()
    await userEvent.click(document.querySelector(`[data-rail-row="${BAND_A}"]`)!)
    await expect
      .poll(() => document.querySelector('[data-testid="group-pane"]')?.getAttribute('data-group'))
      .toBe(BAND_A)
    // a section has no requirements of its own to stand beside it
    expect(page.getByRole('complementary', { name: '填报要求' }).elements()).toHaveLength(0)
    await userEvent.click(document.querySelector(`[data-group-item="${itemId(3)}"]`)!)
    await expect.poll(openItem).toBe(itemId(3))
  })

  it('narrows the structure to what waits on the reader', async () => {
    await page.viewport(1440, 900)
    await workspace({
      route: base,
      entries: [
        claim(1, itemId(2), 'needs_revision'),
        claim(2, itemId(5), 'draft'),
        claim(3, TAIL, 'in_review'),
      ],
    })
    const todo = page.getByTestId('rail-todo')
    await expect.element(todo).toHaveAttribute('data-count', '2')
    await todo.click()
    await expect
      .poll(() =>
        [...document.querySelectorAll('[data-rail-row][data-kind="item"]')].map((row) =>
          row.getAttribute('data-rail-row'),
        ),
      )
      .toEqual([itemId(2), itemId(5)])
  })
})

describe('the head of the structure', () => {
  /**
   * A line that opens a moment after the screen dials it, and says when it
   * has carried its first word. The moment matters: a first word sent at
   * once, while the dial a remount abandoned is still winding down, is
   * overwritten by that old dial saying the line is down.
   */
  const keptLive = () => {
    let heard = false
    return {
      heard: () => heard,
      watchBatch: () =>
        Effect.succeed(
          Stream.concat(
            Stream.fromEffect(
              Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 50))).pipe(
                Effect.map(() => {
                  heard = true
                  return { kind: 'sync' as const }
                }),
              ),
            ),
            Stream.never,
          ),
        ),
    }
  }
  const live = () => page.getByTestId('entries-live')
  /** long enough after the line spoke for a mark to have been drawn */
  const settled = () => new Promise((resolve) => setTimeout(resolve, 300))

  // The account follows the round while the line is open, and the head says
  // so beside the way to ask again - never "provisional" in its place.
  it('says the account is kept live once the line opens, and connecting before', async () => {
    await page.viewport(1440, 900)
    let open = () => {}
    const opened = new Promise<void>((resolve) => {
      open = resolve
    })
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      stubs: {
        watchBatch: () =>
          Effect.succeed(
            Stream.concat(
              Stream.fromEffect(
                Effect.promise(() => opened).pipe(Effect.as({ kind: 'sync' as const })),
              ),
              Stream.never,
            ),
          ),
      },
    })
    await expect.element(page.getByRole('heading', { name: '品德题目 1' })).toBeVisible()
    // in its place from the first frame, saying only that the line is on its way
    await expect.element(live()).toHaveAttribute('data-state', 'connecting')
    open()
    await expect.element(live()).toHaveAttribute('data-state', 'live')
  })

  // The same rule as the score page's mark, which is the stream's own: a
  // line that drops before it proved steady is lost the moment it drops,
  // not after a grace of the page's own.
  it('says it is reconnecting as soon as a line drops before it proved steady', async () => {
    await page.viewport(1440, 900)
    // The first connection to speak says hello and drops; the ones after it
    // stay silent. It speaks a moment after it is dialled, so the dial a
    // remount abandons at once never does.
    let dropped = 0
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      stubs: {
        watchBatch: () =>
          Effect.succeed(
            dropped > 0
              ? Stream.never
              : Stream.fromEffect(
                  Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 50))).pipe(
                    Effect.map(() => {
                      dropped = Date.now()
                      return { kind: 'sync' as const }
                    }),
                  ),
                ),
          ),
      },
    })
    await expect.element(page.getByRole('heading', { name: '品德题目 1' })).toBeVisible()
    await expect.poll(() => dropped, { timeout: 3_000 }).toBeGreaterThan(0)
    await expect
      .poll(() => live().element().getAttribute('data-state'), { timeout: 2_500 })
      .toBe('reconnecting')
    // well inside the five seconds a grace of the page's own would have waited
    expect(Date.now() - dropped).toBeLessThan(4_000)
  })

  // An account that no longer moves is not said to be kept current.
  it('says nothing about keeping current once the round is archived', async () => {
    await page.viewport(1440, 900)
    const line = keptLive()
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      stubs: {
        watchBatch: line.watchBatch,
        getBatch: () =>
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
          }),
      },
    })
    await expect.element(page.getByRole('heading', { name: '品德题目 1' })).toBeVisible()
    await expect.poll(line.heard).toBe(true)
    await settled()
    expect(live().elements()).toHaveLength(0)
  })

  it('says nothing about keeping current once the owner is off the roster', async () => {
    await page.viewport(1440, 900)
    const line = keptLive()
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      stubs: {
        watchBatch: line.watchBatch,
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [claim(1, itemId(1), 'approved')],
            filing: [itemId(1), itemId(2)].map((id) => ({
              itemId: id,
              create: hidden,
              submit: hidden,
            })),
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
    })
    await expect.poll(() => rows().length).toBe(1)
    await expect.poll(line.heard).toBe(true)
    await settled()
    expect(live().elements()).toHaveLength(0)
  })

  // The head's "in review" and the list's filter of the same name hold the
  // same claims: one the owner appealed is out with the reviewers again, and
  // one a reviewer asked more of is still in review while it waits on them.
  it('counts an appealed claim as in review, as its filter does', async () => {
    await page.viewport(1440, 900)
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      entries: [
        claim(1, itemId(1), 'in_review'),
        claim(2, itemId(1), 'rejected', {
          openRound: { origin: 'appeal' },
        }),
        claim(3, itemId(1), 'approved'),
        claim(4, itemId(1), 'in_review', {
          supplement: {
            requestId: 'r1',
            instanceId: 'i1',
            requestNo: 1,
            instructions: '请补充盖章页',
            requirements: [],
            requestedByName: null,
            requestedAt: '2026-04-02T00:00:00.000Z',
            dueAt: null,
          },
        }),
      ],
    })
    await expect
      .poll(() => document.querySelector('[data-stat="in_review"]')?.getAttribute('data-count'))
      .toBe('3')
    expect(document.querySelector('[data-chip="in_review"]')?.getAttribute('data-count')).toBe('3')
    // and it is the owner's to-do as well
    expect(document.querySelector('[data-chip="todo"]')?.getAttribute('data-count')).toBe('1')
  })

  // Full marks are what the limited sections add up to; a deduction section
  // with no limit neither adds to them nor takes them away.
  it('totals full marks over the limited sections, past one that sets none', async () => {
    await page.viewport(1440, 900)
    await workspace({
      route: base,
      items: [question(1, '学业成绩', BAND_A), question(2, '违纪扣分', BAND_B)],
      groups: [group(BAND_A, null, '学业发展', 0), group(BAND_B, null, '纪律扣分', 1)],
      stubs: {
        // the limits the account applied, which is where the head reads them
        getMyResult: () =>
          Effect.succeed({
            mode: 'provisional',
            total: '4.00',
            groups: [
              { groupId: BAND_A, cap: '10.00', final: '6.00' },
              { groupId: BAND_B, cap: null, final: '-2.00' },
            ].map((one) => ({
              ...one,
              parentGroupId: null,
              depth: 0,
              name: one.groupId,
              itemsTotal: one.final,
              childrenTotal: '0.00',
              raw: one.final,
              floor: null,
            })),
            lines: [],
          }),
      },
    })
    await expect.element(page.getByTestId('entries-total')).toHaveAttribute('data-cap', '10')
  })

  // News landing on the claim being read is read at once: the mark does not
  // wait for the reader to shut the claim and open it again.
  it('reads news that arrives on the claim already open', async () => {
    await page.viewport(1440, 900)
    let unread: readonly string[] = []
    const looked = vi.fn((_: { params: { entryId: string } }) =>
      Effect.succeed({ ok: true as const }),
    )
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const filed = [claim(1, itemId(2), 'approved')]
    await workspace({
      route: `${base}?open=${itemId(2)}&detail=${entryId(1)}`,
      entries: filed,
      stubs: {
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: filed,
            nextCursor: null,
            attention: { unreadEntryIds: unread },
          }),
        markMyEntryRead: looked,
        watchBatch: () =>
          Effect.succeed(
            Stream.concat(
              Stream.fromEffect(
                Effect.promise(() => gate).pipe(Effect.as({ kind: 'entries-changed' as const })),
              ),
              Stream.never,
            ),
          ),
      },
    })
    // the claim's drawer is up over its question
    await expect.element(page.getByRole('dialog')).toBeVisible()
    expect(looked).not.toHaveBeenCalled()
    unread = [entryId(1)]
    release()
    await vi.waitFor(() => expect(looked).toHaveBeenCalledOnce())
    expect(looked.mock.calls[0]![0].params.entryId).toBe(entryId(1))
    await expect.poll(() => page.getByTestId('unread-mark').elements().length).toBe(0)
    expect(railRow(2).getAttribute('data-unread')).toBe('false')
  })
})

describe('the figures under the total', () => {
  // They take a good part of a short window. The reader may put them away,
  // this browser remembers, and nothing is lost: what waits on the reader is
  // still counted on the "to do" key.
  it('puts the figures away at the reader’s word, and keeps them away', async () => {
    await page.viewport(1440, 900)
    const filed = [claim(1, itemId(1), 'needs_revision'), claim(2, itemId(2), 'draft')]
    await workspace({ route: `${base}?open=${itemId(1)}`, entries: filed })
    const key = page.getByTestId('stats-toggle')
    await expect.element(key).toHaveAttribute('aria-expanded', 'true')
    await expect.element(page.getByTestId('entries-stats')).toBeVisible()
    await key.click()
    await expect.element(key).toHaveAttribute('aria-expanded', 'false')
    await expect.poll(() => document.querySelector('[data-testid="entries-stats"]')).toBeNull()
    expect(localStorage.getItem('qualy:assessment-entries-stats:owner')).toBe('0')
    await expect.element(page.getByTestId('rail-todo')).toHaveAttribute('data-count', '2')
    await key.click()
    await expect.element(page.getByTestId('entries-stats')).toBeVisible()
  })

  it('opens with the figures put away where this browser last left them so', async () => {
    await page.viewport(1440, 900)
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      entries: [claim(1, itemId(1), 'needs_revision')],
      storage: { 'qualy:assessment-entries-stats:owner': '0' },
    })
    await expect.element(page.getByTestId('stats-toggle')).toHaveAttribute('aria-expanded', 'false')
    expect(document.querySelector('[data-testid="entries-stats"]')).toBeNull()
    await expect.element(page.getByTestId('rail-todo')).toHaveAttribute('data-count', '1')
  })
})

describe('what a question’s row says at a glance', () => {
  // The dot says where a question stands and only that; news the owner has
  // not read is a count of its own, read one claim at a time by opening the
  // claim - so opening a question takes nothing away, and reading a claim
  // leaves the standing exactly where it was.
  it('counts news apart from the dot, and opening a claim reads that claim alone', async () => {
    await page.viewport(1440, 900)
    const looked = vi.fn((_: { params: { entryId: string } }) =>
      Effect.succeed({ ok: true as const }),
    )
    const filed = [
      claim(1, itemId(3), 'needs_revision'),
      claim(2, itemId(3), 'approved'),
      claim(3, itemId(4), 'approved'),
    ]
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      entries: filed,
      stubs: {
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: filed,
            nextCursor: null,
            attention: { unreadEntryIds: [entryId(1), entryId(2), entryId(3)] },
          }),
        markMyEntryRead: looked,
      },
    })
    await expect.element(page.getByRole('heading', { name: '品德题目 1' })).toBeVisible()
    const dot = (n: number) => railRow(n).querySelector('[data-dot]')?.getAttribute('data-dot')
    const news = (n: number) =>
      railRow(n).querySelector('[data-testid="unread-mark"]')?.getAttribute('data-count') ?? null
    // unread, each still wears its own standing: amber for the one sent
    // back, green for the one that counts - never one colour for both
    await expect.poll(() => news(3)).toBe('2')
    expect(dot(3)).toBe('waits')
    expect(news(4)).toBe('1')
    expect(dot(4)).toBe('approved')

    // opening the question is not reading its claims
    await userEvent.click(railRow(3))
    await expect.element(page.getByRole('heading', { name: '品德题目 3' })).toBeVisible()
    expect(looked).not.toHaveBeenCalled()
    const claimRow = (n: number) =>
      document.querySelector(`[data-testid="claim-row"][data-entry="${entryId(n)}"]`)!
    expect(claimRow(1).getAttribute('data-unread')).toBe('true')
    expect(claimRow(2).getAttribute('data-unread')).toBe('true')
    // the news is in the list in view: no filter needs to point at it
    expect(document.querySelector('[data-chip="todo"]')?.hasAttribute('data-unread')).toBe(false)

    await userEvent.click(claimRow(1))
    await vi.waitFor(() => expect(looked).toHaveBeenCalledOnce())
    expect(looked.mock.calls[0]![0].params.entryId).toBe(entryId(1))
    await expect.poll(() => news(3)).toBe('1')
    expect(claimRow(1).hasAttribute('data-unread')).toBe(false)
    expect(claimRow(2).getAttribute('data-unread')).toBe('true')
    expect(dot(3)).toBe('waits')
    // the question not opened keeps its news
    expect(news(4)).toBe('1')
  })

  // A claim that went with its question, or a record the office took back,
  // is not among the question's live claims - but its news is read the same
  // way, so the filter it sits under is offered and says it holds news.
  it('opens a claim that went with its question, and reads it there', async () => {
    await page.viewport(1440, 900)
    const looked = vi.fn((_: { params: { entryId: string } }) =>
      Effect.succeed({ ok: true as const }),
    )
    const gone = question(2, '社团活动', BAND_A, { status: 'voided', voidReason: '已并入' })
    const filed = [claim(1, itemId(2), 'voided'), claim(2, itemId(1), 'voided')]
    await workspace({
      route: `${base}?open=${itemId(2)}`,
      items: [question(1, '品德题目 1', BAND_A), gone],
      entries: filed,
      stubs: {
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: filed,
            nextCursor: null,
            attention: { unreadEntryIds: [entryId(1)] },
          }),
        markMyEntryRead: looked,
      },
    })
    await expect.element(page.getByRole('heading', { name: '社团活动' })).toBeVisible()
    await expect
      .poll(() =>
        railRow(2).querySelector('[data-testid="unread-mark"]')?.getAttribute('data-count'),
      )
      .toBe('1')
    // nothing live under it: the list opens on the claim that went with it,
    // news and all, with no filter to find first and no empty tray saying
    // there is nothing
    await expect.poll(() => rows().length).toBe(1)
    const chip = () => document.querySelector('[data-chip="voided"]')!
    expect(chip().getAttribute('data-count')).toBe('1')
    expect(chip().getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelector('[data-chip="all"]')).toBeNull()
    expect(document.querySelector('[data-testid="entries-tray"]')).toBeNull()
    const row = document.querySelector(`[data-testid="claim-row"][data-entry="${entryId(1)}"]`)!
    expect(row.getAttribute('data-unread')).toBe('true')
    // went with its question: voided, not given up by its owner - and with
    // no time given for it, since the claim holds none of its ending
    expect(row.querySelector('[data-testid="entry-standing"]')?.getAttribute('data-ended')).toBe(
      'with-item',
    )
    expect(row.querySelector('[data-when]')).toBeNull()
    // how it ended is said once, by its standing: what it counts for says
    // something else
    const ended = row.querySelector('[data-testid="entry-standing"]')!.textContent
    expect(row.querySelector('[data-amount]')!.textContent).not.toContain(ended)
    await userEvent.click(row)
    await vi.waitFor(() => expect(looked).toHaveBeenCalledOnce())
    expect(looked.mock.calls[0]![0].params.entryId).toBe(entryId(1))
    await expect.poll(() => railRow(2).querySelector('[data-testid="unread-mark"]')).toBeNull()
    // nor does the drawer's head
    await expect.element(page.getByRole('dialog')).toBeVisible()
    expect(document.querySelector('[data-head-fact="standing"]')).not.toBeNull()
    expect(document.querySelector('[data-head-fact="when"]')).toBeNull()

    // the one its owner gave up under a live question sits under its own filter
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull()
    await userEvent.click(railRow(1))
    await expect
      .poll(() => document.querySelector('[data-chip="abandoned"]')?.getAttribute('data-count'))
      .toBe('1')
    expect(document.querySelector('[data-chip="voided"]')).toBeNull()
  })

  // The news that chose where the list opens is read in the drawer the list
  // opened it from; reading it does not move the list under that drawer.
  it('keeps the list where it opened once the news that chose it is read', async () => {
    await page.viewport(1440, 900)
    const gone = question(2, '社团活动', BAND_A, { status: 'voided', voidReason: '已并入' })
    const filed = [
      claim(1, itemId(2), 'voided'),
      claim(2, itemId(2), 'voided', { source: 'record' }),
    ]
    await workspace({
      route: `${base}?open=${itemId(2)}`,
      items: [question(1, '品德题目 1', BAND_A), gone],
      entries: filed,
      stubs: {
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: filed,
            nextCursor: null,
            attention: { unreadEntryIds: [entryId(2)] },
          }),
        markMyEntryRead: () => Effect.succeed({ ok: true as const }),
      },
    })
    const pressed = () =>
      document.querySelector('[data-chip][aria-pressed="true"]')?.getAttribute('data-chip')
    await expect.poll(pressed).toBe('revoked')
    await userEvent.click(rows()[0]!)
    await expect.element(page.getByRole('dialog')).toBeVisible()
    await expect.poll(() => rows()[0]?.hasAttribute('data-unread')).toBe(false)
    expect(pressed()).toBe('revoked')
  })

  // A question the office records, left with nothing but a record it took
  // back, still says after that record what the empty question would have:
  // the next record is the office's to make, and lands here.
  it('says a recorded question still waits on the office after a record taken back', async () => {
    await page.viewport(1440, 900)
    const fields = [{ key: 'gpa', type: 'decimal', label: '学分绩' }]
    const filed = [
      claim(1, itemId(10), 'voided', { source: 'record' }),
      claim(2, itemId(11), 'voided', { source: 'record' }),
      claim(3, itemId(11), 'approved', { source: 'record' }),
    ]
    await workspace({
      route: `${base}?open=${itemId(10)}`,
      items: [recorded(10, '课程学习成绩', fields), recorded(11, '体育测试成绩', fields)],
      entries: filed,
    })
    await expect.poll(() => rows().length).toBe(1)
    const pending = document.querySelector('[data-testid="entries-record-pending"]')
    expect(pending).not.toBeNull()
    expect(rows()[0]!.compareDocumentPosition(pending!) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
    // with a record in force there is nothing to wait on
    await userEvent.click(railRow(11))
    await expect.poll(openItem).toBe(itemId(11))
    await expect.poll(() => rows().length).toBe(1)
    expect(document.querySelector('[data-testid="entries-record-pending"]')).toBeNull()
  })

  // Where the list opened holds only while nothing live stands under the
  // question: the reader's own new draft, filed from under a claim they gave
  // up, is in the list they come back to, not behind a filter.
  it('goes back to every live claim once one starts under a question that had none', async () => {
    await page.viewport(1440, 900)
    const filed: unknown[] = [claim(1, itemId(1), 'voided')]
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      items: [question(1, '品德题目 1', BAND_A)],
      entries: filed,
      stubs: {
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [...filed],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
    })
    const pressed = () =>
      document.querySelector('[data-chip][aria-pressed="true"]')?.getAttribute('data-chip')
    await expect.poll(pressed).toBe('abandoned')
    const listed = () => rows().map((row) => row.getAttribute('data-entry'))

    // read again with nothing new: the list stays where it opened
    const refresh = page.getByRole('button', { name: zhCN['entry_refresh'] })
    await refresh.click()
    await expect.poll(() => refresh.element().hasAttribute('disabled')).toBe(false)
    expect(pressed()).toBe('abandoned')

    // a draft starts under it: every live claim, the new one among them
    filed.push(claim(2, itemId(1), 'draft'))
    await refresh.click()
    await expect.poll(pressed).toBe('all')
    await expect.poll(listed).toEqual([entryId(2)])
    // the one given up is still a filter away
    expect(document.querySelector('[data-chip="abandoned"]')?.getAttribute('data-count')).toBe('1')
  })

  // A filter the reader chose holds while the claims under the question are
  // the ones they chose it among; one that starts after it and would be kept
  // out of sight by it takes the list back to every live claim.
  it('never keeps a claim that starts after a filter was chosen behind that filter', async () => {
    await page.viewport(1440, 900)
    const filed: unknown[] = [claim(1, itemId(1), 'in_review'), claim(2, itemId(1), 'voided')]
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      items: [question(1, '品德题目 1', BAND_A)],
      entries: filed,
      stubs: {
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [...filed],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
    })
    const pressed = () =>
      document.querySelector('[data-chip][aria-pressed="true"]')?.getAttribute('data-chip')
    await expect.poll(pressed).toBe('all')
    await userEvent.click(document.querySelector('[data-chip="abandoned"]')!)
    await expect.poll(pressed).toBe('abandoned')

    const refresh = page.getByRole('button', { name: zhCN['entry_refresh'] })
    await refresh.click()
    await expect.poll(() => refresh.element().hasAttribute('disabled')).toBe(false)
    expect(pressed()).toBe('abandoned')

    filed.push(claim(3, itemId(1), 'draft'))
    await refresh.click()
    await expect.poll(pressed).toBe('all')
    await expect
      .poll(() => rows().map((row) => row.getAttribute('data-entry')))
      .toEqual([entryId(3), entryId(1)])
  })

  // News is never out of sight: a narrower view of the structure, or a
  // filter over the claims, that leaves some out says so on the key that
  // brings them back - to the eye with a dot, to a screen reader in words.
  it('says where news lies outside the view in force, to the eye and aloud', async () => {
    await page.viewport(1440, 900)
    const filed = [
      claim(1, itemId(1), 'approved'),
      claim(2, itemId(2), 'needs_revision'),
      claim(3, itemId(3), 'in_review'),
      claim(4, itemId(3), 'voided'),
    ]
    await workspace({
      route: `${base}?open=${itemId(3)}`,
      items: [
        question(1, '品德题目 1', BAND_A),
        question(2, '品德题目 2', BAND_A),
        question(3, '品德题目 3', BAND_A),
      ],
      entries: filed,
      stubs: {
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: filed,
            nextCursor: null,
            attention: { unreadEntryIds: [entryId(1), entryId(4)] },
          }),
      },
    })
    const holds = zhCN['entry_holdsUnread']
    // the claim given up is behind its filter while the live ones show
    const abandoned = page.getByRole('button', { name: new RegExp(`已放弃.*${holds}`) })
    await expect.element(abandoned).toHaveAttribute('data-unread', 'true')

    // only what waits on the reader: the question with news is left out, and
    // the key back to all of them says so
    const all = () => document.querySelector('[data-testid="rail-all"]')!
    expect(all().hasAttribute('data-unread')).toBe(false)
    await userEvent.click(document.querySelector('[data-testid="rail-todo"]')!)
    await expect.poll(() => railRow(1)).toBeNull()
    expect(all().getAttribute('data-unread')).toBe('true')
    await expect.element(page.getByTestId('rail-all')).toHaveAccessibleName(new RegExp(holds))
  })

  // The dot on a claim with news stands level with its name and clear of the
  // row's edge and of the name, at a desk and on a phone alike.
  it('sets a claim’s news dot level with its name, clear of the edge', async () => {
    for (const width of [390, 834, 1440]) {
      await page.viewport(width, 900)
      const filed = [claim(1, itemId(1), 'in_review'), claim(2, itemId(1), 'approved')]
      const { unmount } = await workspace({
        route: `${base}?open=${itemId(1)}`,
        entries: filed,
        stubs: {
          listMyEntries: () =>
            Effect.succeed({
              participantId: PARTICIPANT_ID,
              entries: filed,
              nextCursor: null,
              attention: { unreadEntryIds: [entryId(1)] },
            }),
        },
      })
      await expect.poll(() => rows().length).toBe(2)
      const row = rows().find((one) => one.getAttribute('data-entry') === entryId(1))!
      const at = row.getBoundingClientRect()
      const dot = row.querySelector('[data-testid="unread-dot"]')!.getBoundingClientRect()
      const lead = row.querySelector('[data-part="lead"]')!.getBoundingClientRect()
      expect({ width, edge: dot.left - at.left >= 10 }).toEqual({ width, edge: true })
      expect({ width, gap: lead.left - dot.right >= 6 }).toEqual({ width, gap: true })
      const middle = (box: DOMRect) => box.top + box.height / 2
      expect({ width, level: Math.abs(middle(dot) - middle(lead)) <= 1.5 }).toEqual({
        width,
        level: true,
      })
      await unmount()
    }
  })

  // The count's small white figure reads on its red in either scheme: the
  // dark scheme lifts its red to be read as text, and a count mixed from it
  // came out too light for the figure on it.
  it('keeps the news count’s figure legible on its red, in the dark as on paper', async () => {
    /** a painted colour as sRGB channels, whatever notation it computes to */
    const channels = (css: string) => {
      const context = document.createElement('canvas').getContext('2d')!
      context.fillStyle = css
      context.fillRect(0, 0, 1, 1)
      return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)]
    }
    const luminance = (rgb: readonly number[]) => {
      const [r, g, b] = rgb.map((value) => {
        const unit = value / 255
        return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    const contrast = (a: readonly number[], b: readonly number[]) => {
      const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
      return (light! + 0.05) / (dark! + 0.05)
    }
    const root = document.documentElement
    try {
      for (const scheme of ['light', 'dark'] as const) {
        root.classList.toggle('dark', scheme === 'dark')
        root.setAttribute('data-mode', scheme)
        const filed = [claim(1, itemId(1), 'in_review')]
        const { unmount } = await workspace({
          route: `${base}?open=${itemId(2)}`,
          entries: filed,
          stubs: {
            listMyEntries: () =>
              Effect.succeed({
                participantId: PARTICIPANT_ID,
                entries: filed,
                nextCursor: null,
                attention: { unreadEntryIds: [entryId(1)] },
              }),
          },
        })
        await expect
          .poll(() => railRow(1).querySelector('[data-testid="unread-mark"]'))
          .not.toBeNull()
        const mark = getComputedStyle(railRow(1).querySelector('[data-testid="unread-mark"]')!)
        const ratio = contrast(channels(mark.backgroundColor), channels(mark.color))
        expect({ scheme, legible: ratio >= 4.5 }).toEqual({ scheme, legible: true })
        await unmount()
      }
    } finally {
      root.classList.remove('dark')
      root.setAttribute('data-mode', 'light')
    }
  })

  // Among ended claims the one holding news is where the list opens, and a
  // question still taking claims keeps its way in under them.
  it('opens on the ended claims holding news, and keeps the way to file under them', async () => {
    await page.viewport(1440, 900)
    const filed = [
      claim(1, itemId(1), 'voided'),
      claim(2, itemId(1), 'voided', { source: 'record' }),
    ]
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      items: [question(1, '品德题目 1', BAND_A)],
      entries: filed,
      stubs: {
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: filed,
            nextCursor: null,
            attention: { unreadEntryIds: [entryId(2)] },
          }),
      },
    })
    await expect
      .poll(() => rows().map((row) => row.getAttribute('data-entry')))
      .toEqual([entryId(2)])
    expect(document.querySelector('[data-chip="revoked"]')?.getAttribute('aria-pressed')).toBe(
      'true',
    )
    // the other ended claim is one filter away, and says nothing it has not
    expect(document.querySelector('[data-chip="abandoned"]')?.hasAttribute('data-unread')).toBe(
      false,
    )
    expect(document.querySelector('[data-testid="entries-tray"]')).toBeNull()
    // the way in stands after the claims, where the next one would start
    const keys = [...document.querySelectorAll('[data-testid="file-claim"]')]
    expect(
      keys.some(
        (key) => rows()[0]!.compareDocumentPosition(key) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true)
  })

  // The right edge of the structure says one thing one way: a word only
  // where the reader has something to do, every figure to two places in one
  // column, and a section's figure with its limit and no unit - the unit is
  // said once, at the head.
  it('draws a word only where the reader has work, and every figure one way', async () => {
    await page.viewport(1440, 900)
    const line = (n: number, item: string, value: string) => ({
      lineId: `entry:${entryId(n)}`,
      kind: 'entry',
      label: '',
      value,
      itemId: item,
      provenance: { entryId: entryId(n) },
    })
    const filed = [
      claim(1, itemId(1), 'approved'),
      claim(2, itemId(2), 'draft'),
      claim(3, itemId(2), 'approved'),
      claim(4, itemId(3), 'in_review'),
      claim(5, itemId(4), 'needs_revision'),
      claim(6, itemId(5), 'rejected'),
    ]
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      items: [
        question(1, '品德题目 1', BAND_A),
        question(2, '品德题目 2', BAND_A),
        question(3, '品德题目 3', BAND_A),
        question(4, '品德题目 4', BAND_A),
        question(5, '纪律题目 5', DEEP_B),
      ],
      groups: [group(BAND_A, null, '品德行为表现', 0), group(DEEP_B, null, '纪律扣分', 1)],
      entries: filed,
      stubs: {
        getMyResult: () =>
          Effect.succeed({
            mode: 'provisional',
            total: '5.80',
            groups: [
              { groupId: BAND_A, cap: '20.00', final: '5.8' },
              { groupId: DEEP_B, cap: null, final: '0' },
            ].map((one) => ({
              ...one,
              parentGroupId: null,
              depth: 0,
              name: one.groupId,
              itemsTotal: one.final,
              childrenTotal: '0.00',
              raw: one.final,
              floor: null,
            })),
            lines: [line(1, itemId(1), '4.8'), line(3, itemId(2), '1')],
          }),
      },
    })
    await expect
      .poll(() => railRow(1).querySelector('[data-amount]')?.getAttribute('data-amount'))
      .toBe('4.80')
    // words drawn only on the draft and the one sent back
    const worded = [...document.querySelectorAll('[data-rail-row] [data-word]')].map((word) =>
      word.closest('[data-rail-row]')?.getAttribute('data-tag'),
    )
    expect(worded).toEqual(['draft', 'needs_revision'])
    // ...and every row still says where it stands to a screen reader
    const said = {
      1: zhCN['entry_statusApproved'],
      3: zhCN['entry_statusInReview'],
      5: zhCN['entry_statusRejected'],
    } as const
    for (const [n, word] of Object.entries(said)) {
      expect(railRow(Number(n)).querySelector('[data-word]')).toBeNull()
      expect(railRow(Number(n)).textContent).toContain(word)
    }
    // figures to two places, ending at one edge down the right; a question
    // with none keeps no empty column for one
    expect(railRow(2).querySelector('[data-amount]')?.getAttribute('data-amount')).toBe('1.00')
    for (const n of [3, 4, 5]) expect(railRow(n).querySelector('[data-amount]')).toBeNull()
    const cells = [1, 2].map((n) =>
      railRow(n).querySelector('[data-amount]')!.getBoundingClientRect(),
    )
    expect(Math.round(cells[1]!.right)).toBe(Math.round(cells[0]!.right))
    // a section's figure: two places, with its limit where it has one
    const figure = (id: string) =>
      document
        .querySelector(`[data-rail-row="${id}"]`)!
        .querySelector('[data-testid="section-figure"]')!
    expect(figure(BAND_A).getAttribute('data-got')).toBe('5.80')
    expect(figure(BAND_A).querySelector('[data-testid="section-meter"]')).not.toBeNull()
    expect(figure(DEEP_B).getAttribute('data-got')).toBe('0.00')
    expect(figure(DEEP_B).querySelector('[data-testid="section-meter"]')).toBeNull()
  })

  // On a tablet's narrow structure a long English word, a count and a figure
  // all ask for room beside a question's name; the name is what the row is,
  // so it keeps its first characters and the word gives way after it.
  it('keeps a question’s name in sight beside a long word on a tablet', async () => {
    await page.viewport(834, 900)
    const filed = [claim(1, itemId(1), 'needs_revision'), claim(2, itemId(1), 'approved')]
    await workspace({
      route: `${base}?open=${itemId(2)}`,
      locale: 'en-US',
      // two sections deep, where the row is narrowest
      items: [question(1, '学生干部任职情况', SUB_B), question(2, '品德题目 2', BAND_A)],
      groups: [
        group(BAND_A, null, '品德行为表现', 0),
        group(BAND_B, null, '学业发展', 1),
        group(SUB_B, BAND_B, '学科竞赛', 0),
      ],
      entries: filed,
      stubs: {
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: filed,
            nextCursor: null,
            attention: { unreadEntryIds: [entryId(1)] },
          }),
        getMyResult: () =>
          Effect.succeed({
            mode: 'provisional',
            total: '2.00',
            groups: [],
            lines: [
              {
                lineId: `entry:${entryId(2)}`,
                kind: 'entry',
                label: '',
                value: '2',
                itemId: itemId(1),
                provenance: { entryId: entryId(2) },
              },
            ],
          }),
      },
    })
    await expect
      .poll(() => railRow(1).querySelector('[data-amount]')?.getAttribute('data-amount'))
      .toBe('2.00')
    expect(railRow(1).querySelector('[data-word]')).not.toBeNull()
    expect(railRow(1).querySelector('[data-testid="unread-mark"]')).not.toBeNull()
    const name = railRow(1).querySelector('[data-rail-name]') as HTMLElement
    const size = Number.parseFloat(getComputedStyle(name).fontSize)
    // five characters of it at least, each as wide as the type is high
    expect(name.clientWidth).toBeGreaterThanOrEqual(5 * size - 1)
    // a question with neither word nor figure keeps no empty room for them
    const plain = railRow(2).querySelector('[data-rail-name]') as HTMLElement
    expect(plain.clientWidth).toBe(plain.scrollWidth)
  })

  // A long name gives up its room to a short word, never the other way: the
  // word a reader acts on stays whole.
  it('keeps a short word whole beside a long name', async () => {
    await page.viewport(834, 900)
    const filed = [claim(1, itemId(1), 'needs_revision')]
    await workspace({
      route: `${base}?open=${itemId(2)}`,
      items: [
        question(1, '学生干部任职情况及社会工作履职考核（含校级、院级、班级三级组织）', BAND_A),
        question(2, '品德题目 2', BAND_A),
      ],
      groups: [group(BAND_A, null, '品德行为表现', 0)],
      entries: filed,
      stubs: {
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: filed,
            nextCursor: null,
            attention: { unreadEntryIds: [entryId(1)] },
          }),
      },
    })
    await expect.poll(() => railRow(1).querySelector('[data-word]')).not.toBeNull()
    const word = railRow(1).querySelector('[data-word]') as HTMLElement
    // the word's own text against the box it is given, to the fraction of a
    // pixel: a box a hair too small already draws an ellipsis
    const text = document.createRange()
    text.selectNodeContents(word)
    expect(text.getBoundingClientRect().width).toBeLessThanOrEqual(
      word.getBoundingClientRect().width + 0.01,
    )
    const name = railRow(1).querySelector('[data-rail-name]') as HTMLElement
    expect(name.scrollWidth).toBeGreaterThan(name.clientWidth)
  })

  // A long word (English, mostly) is cut only where the name beside it is
  // already down to its floor: beside a short name it stands whole, and
  // where it must be cut nothing on the row runs into anything else.
  it('cuts a long word only where the name beside it can give no more', async () => {
    for (const width of [834, 1024]) {
      await page.viewport(width, 900)
      const filed = [
        claim(1, itemId(1), 'needs_revision'),
        claim(2, itemId(2), 'needs_revision'),
        claim(3, itemId(2), 'approved'),
      ]
      const { unmount } = await workspace({
        route: `${base}?open=${itemId(3)}`,
        locale: 'en-US',
        // two sections deep, where the row is narrowest
        items: [
          question(1, '文体活动', SUB_B),
          question(2, '学生干部任职情况及社会工作履职考核', SUB_B),
          question(3, '品德题目 3', BAND_A),
        ],
        groups: [
          group(BAND_A, null, '品德行为表现', 0),
          group(BAND_B, null, '学业发展', 1),
          group(SUB_B, BAND_B, '学科竞赛', 0),
        ],
        entries: filed,
        stubs: {
          listMyEntries: () =>
            Effect.succeed({
              participantId: PARTICIPANT_ID,
              entries: filed,
              nextCursor: null,
              attention: { unreadEntryIds: [entryId(2), entryId(3)] },
            }),
          getMyResult: () =>
            Effect.succeed({
              mode: 'provisional',
              total: '12.50',
              groups: [],
              lines: [
                {
                  lineId: `entry:${entryId(3)}`,
                  kind: 'entry',
                  label: '',
                  value: '12.5',
                  itemId: itemId(2),
                  provenance: { entryId: entryId(3) },
                },
              ],
            }),
        },
      })
      await expect
        .poll(() => railRow(2).querySelector('[data-amount]')?.getAttribute('data-amount'))
        .toBe('12.50')
      /** the word's own text against the box it is given, to the fraction of a pixel */
      const whole = (row: HTMLElement) => {
        const word = row.querySelector('[data-word]') as HTMLElement
        const text = document.createRange()
        text.selectNodeContents(word)
        return text.getBoundingClientRect().width <= word.getBoundingClientRect().width + 0.01
      }
      // a short name leaves the word all the room it needs
      expect({ width, whole: whole(railRow(1)) }).toEqual({ width, whole: true })
      // a long one gives way first, down to its floor, and nothing overlaps
      const row = railRow(2)
      const name = row.querySelector('[data-rail-name]') as HTMLElement
      const size = Number.parseFloat(getComputedStyle(name).fontSize)
      const word = (row.querySelector('[data-word]') as HTMLElement).getBoundingClientRect()
      const amount = (row.querySelector('[data-amount]') as HTMLElement).getBoundingClientRect()
      const count = row.querySelector('[data-testid="unread-mark"]')!.getBoundingClientRect()
      expect({
        width,
        floor: name.clientWidth >= 5 * size - 1,
        order: name.getBoundingClientRect().right <= count.left,
        clear: count.right <= word.left && word.right <= amount.left,
        inside: row.scrollWidth <= row.clientWidth,
      }).toEqual({ width, floor: true, order: true, clear: true, inside: true })
      await unmount()
    }
  })

  // A section's fill is a small pie beside its figure, not a line along the foot
  // of its row: a full line there is indistinguishable from the rule under it.
  it('draws a section’s fill beside its figure, full in its own colour', async () => {
    await page.viewport(1440, 900)
    await workspace({
      route: `${base}?open=${itemId(1)}`,
      items: [question(1, '学业成绩', BAND_A), question(2, '志愿服务', BAND_B)],
      groups: [group(BAND_A, null, '学业发展', 0), group(BAND_B, null, '思想品德', 1)],
      stubs: {
        getMyResult: () =>
          Effect.succeed({
            mode: 'provisional',
            total: '25.00',
            groups: [
              { groupId: BAND_A, cap: '20.00', final: '20.00' },
              { groupId: BAND_B, cap: '20.00', final: '5.00' },
            ].map((one) => ({
              ...one,
              parentGroupId: null,
              depth: 0,
              name: one.groupId,
              itemsTotal: one.final,
              childrenTotal: '0.00',
              raw: one.final,
              floor: null,
            })),
            lines: [],
          }),
      },
    })
    const meter = (id: string) =>
      document.querySelector(`[data-rail-row="${id}"] [data-testid="section-meter"]`)
    await expect.poll(() => meter(BAND_A)?.getAttribute('data-full')).toBe('true')
    expect(meter(BAND_A)?.getAttribute('data-share')).toBe('100')
    expect(meter(BAND_B)?.getAttribute('data-full')).toBe('false')
    expect(meter(BAND_B)?.getAttribute('data-share')).toBe('25')
    // nothing is drawn along the foot of the section's row
    const row = document.querySelector(`[data-rail-row="${BAND_A}"]`)!.closest('li')!
    const foot = row.getBoundingClientRect().bottom
    const lines = [...row.querySelectorAll('span')].filter((span) => {
      const box = span.getBoundingClientRect()
      return box.width > 60 && box.height <= 3 && Math.abs(box.bottom - foot) < 3
    })
    expect(lines).toHaveLength(0)
  })

  // The same pie wherever a section's figure stands: the sections a
  // question's requirements list, and a section's own page. A line across
  // either reads as a rule, full or not.
  it('draws a section’s fill as the same pie in the requirements and on its own page', async () => {
    await page.viewport(1440, 900)
    const finals: Record<string, string> = {
      [BAND_A]: '20.00',
      [BAND_B]: '20.00',
      [SUB_B]: '12.00',
    }
    await workspace({
      route: `${base}?open=${TAIL}`,
      stubs: {
        getMyResult: () =>
          Effect.succeed({
            mode: 'provisional',
            total: '40.00',
            groups: Object.entries(finals).map(([groupId, final]) => ({
              groupId,
              cap: '20.00',
              final,
              parentGroupId: null,
              depth: 0,
              name: groupId,
              itemsTotal: final,
              childrenTotal: '0.00',
              raw: final,
              floor: null,
            })),
            lines: [],
          }),
      },
    })
    /** anything drawn as a line: wide and a few pixels tall */
    const rules = (within: Element) =>
      [...within.querySelectorAll('span')].filter((span) => {
        const box = span.getBoundingClientRect()
        return box.width > 60 && box.height > 0 && box.height <= 4
      })
    const aside = page.getByRole('complementary', { name: '填报要求' })
    const meter = (id: string) =>
      aside.element().querySelector(`[data-section="${id}"] [data-testid="section-meter"]`)
    await expect.poll(() => meter(BAND_B)?.getAttribute('data-full')).toBe('true')
    expect(meter(SUB_B)?.getAttribute('data-full')).toBe('false')
    expect(meter(SUB_B)?.getAttribute('data-share')).toBe('60')
    // a section with no limit has nothing to fill
    expect(meter(DEEP_B)).toBeNull()
    const sections = aside.element().querySelector(`[data-section="${BAND_B}"]`)!.parentElement!
    expect(rules(sections)).toHaveLength(0)

    await userEvent.click(document.querySelector(`[data-rail-row="${BAND_A}"]`)!)
    const pane = page.getByTestId('group-pane')
    await expect.element(pane).toHaveAttribute('data-group', BAND_A)
    const head = pane.element().querySelector('[data-pane-title]')!.closest('div')!.parentElement!
    expect(head.querySelector('[data-testid="section-meter"]')?.getAttribute('data-full')).toBe(
      'true',
    )
    expect(rules(pane.element())).toHaveLength(0)
  })
})

describe('going up to a section and back', () => {
  /** whatever scrolls the opened question at a desk */
  const paneScroller = () => {
    let at: HTMLElement | null = document.querySelector('[data-testid="item-pane"]')
    while (at !== null && !/^(auto|scroll)$/.test(getComputedStyle(at).overflowY)) {
      at = at.parentElement
    }
    return at
  }

  // Up to a section from inside a question is somewhere the back key
  // returns from: to the same question, scrolled where it was left.
  it('brings the back key back to the question, where it was read', async () => {
    await page.viewport(1440, 700)
    const lot = Array.from({ length: 12 }, (_, i) => claim(i + 1, TAIL, 'in_review'))
    await workspace({ route: `${base}?open=${TAIL}`, entries: lot })
    await expect.poll(() => rows().length).toBe(12)
    paneScroller()!.scrollTop = 240
    await expect.poll(() => paneScroller()!.scrollTop).toBeGreaterThan(200)
    const was = paneScroller()!.scrollTop

    const aside = page.getByRole('complementary', { name: '填报要求' })
    await userEvent.click(aside.element().querySelector(`[data-section="${SUB_B}"]`)!)
    await expect
      .poll(() => document.querySelector('[data-testid="group-pane"]')?.getAttribute('data-group'))
      .toBe(SUB_B)

    pressBack()
    await expect.poll(openItem).toBe(TAIL)
    await expect.poll(() => Math.abs(paneScroller()!.scrollTop - was)).toBeLessThan(4)
  })

  it('does the same from the question’s own crumbs', async () => {
    await page.viewport(1440, 900)
    await workspace({ route: `${base}?open=${TAIL}` })
    const crumbs = page.getByRole('list', { name: '所在位置' })
    await crumbs.getByRole('button', { name: /学业发展/ }).click()
    await expect
      .poll(() => document.querySelector('[data-testid="group-pane"]')?.getAttribute('data-group'))
      .toBe(BAND_B)
    pressBack()
    await expect.poll(openItem).toBe(TAIL)
  })

  // Picking another question from the structure at a desk stays in place:
  // ten questions looked at are not ten presses of the back key.
  it('keeps picks from the structure out of the history', async () => {
    await page.viewport(1440, 900)
    await workspace({ route: '/elsewhere' })
    await page.getByTestId('to-question').click()
    await expect.poll(openItem).toBe(itemId(2))
    await userEvent.click(railRow(3))
    await expect.poll(openItem).toBe(itemId(3))
    pressBack()
    await expect.poll(() => addressNow()).toBe('/elsewhere')
  })
})
