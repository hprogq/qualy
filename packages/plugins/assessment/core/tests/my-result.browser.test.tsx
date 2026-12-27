import { Effect, Stream } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { ScoreMove } from '../src/client/score/moves.ts'
import { clearsTheBar, scrollerIn } from './support/bar.tsx'
import {
  ago,
  batch,
  claim,
  CLAIMS,
  CONTEST,
  CULTURE,
  GROUPS,
  id,
  item,
  ITEMS,
  type MovesDto,
  PARTICIPANT_ID,
  type ResultDto,
  score,
  show,
  until,
  SERVICE,
} from './support/own-round.tsx'
import { addressNow, apiError } from './support/screen.tsx'

// Somebody's own result: a statement whose lines add up and open to the
// claims they came from, and beside it how the total came about.

beforeEach(() => page.viewport(1440, 900))
afterEach(() => page.viewport(414, 896))

const SINGER = claim(8, CULTURE, '主题摄影比赛', 'approved')
const RUNNER = claim(9, CULTURE, '校运动会', 'approved')
const ENTRIES = [...Object.values(CLAIMS), SINGER, RUNNER]

type Group = ResultDto['groups'][number]
const [STUDY, ARTS, ACTIVITIES] = GROUPS

const held = (of: (typeof GROUPS)[number], over: Partial<Group>): Group => ({
  groupId: of.id,
  parentGroupId: of.parentGroupId,
  depth: of.parentGroupId === null ? 0 : 1,
  name: of.name,
  itemsTotal: '0.00',
  childrenTotal: '0.00',
  raw: '0.00',
  final: '0.00',
  cap: '10.00',
  floor: null,
  ...over,
})

const line = (
  of: { id: string; itemId: string },
  value: string,
  kind: 'entry' | 'excluded-evidence' = 'entry',
) => ({
  lineId: `entry:${of.id}`,
  kind,
  label: '',
  value,
  itemId: of.itemId,
  provenance: { entryId: of.id },
})

/** 1.50 of studies, and 1.40 of activities whose group holds 1.00 */
const ACCOUNT: ResultDto = {
  mode: 'provisional',
  total: '2.50',
  groups: [
    held(STUDY!, { raw: '1.50', final: '1.50' }),
    held(ACTIVITIES!, { cap: '1.00', raw: '1.40', final: '1.00' }),
    held(ARTS!, { raw: '1.00', final: '1.00' }),
  ],
  lines: [
    line(CLAIMS.settled, '1.50'),
    line(SINGER, '0.80'),
    line(RUNNER, '0.60'),
    line(CLAIMS.refused, '0.00', 'excluded-evidence'),
    line(CLAIMS.gone, '0.00', 'excluded-evidence'),
  ],
}

const move = (
  position: number,
  of: (typeof ENTRIES)[number] | null,
  at: string,
  by: string,
  total: string,
  over: Partial<ScoreMove> = {},
): ScoreMove => ({
  position: String(position),
  at,
  kind: 'approved',
  claims:
    of === null
      ? []
      : [
          {
            entryId: of.id,
            itemTitle: ITEMS.find((one) => one.id === of.itemId)!.title,
            name: [
              {
                label: null,
                value: (of.currentRevision!.payload as { title: string }).title,
              },
            ],
          },
        ],
  named: [],
  count: 1,
  by,
  total,
  held: null,
  ...over,
})

const MOVES: MovesDto = {
  items: [
    move(30, RUNNER, ago(0, 3), '0.20', '2.50', { held: 'limit' }),
    move(20, SINGER, ago(1), '0.80', '2.30'),
    move(10, CLAIMS.settled, ago(2), '1.50', '1.50'),
  ],
  nextCursor: null,
  points: [
    { position: '0', at: ago(4), total: '0.00' },
    { position: '10', at: ago(2), total: '1.50' },
    { position: '20', at: ago(1), total: '2.30' },
    { position: '30', at: ago(0, 3), total: '2.50' },
  ],
}

type Given = NonNullable<Parameters<typeof show>[1]>
const open = (given: Given = {}, route = score) =>
  show(route, {
    entries: ENTRIES,
    ...given,
    stubs: {
      getMyResult: () => Effect.succeed(ACCOUNT),
      listMyScoreMoves: () => Effect.succeed(MOVES),
      ...given.stubs,
    },
  })

const all = (testId: string, within: ParentNode = document) => [
  ...within.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`),
]
const itemRow = (of: { id: string }) =>
  all('statement-item').find((one) => one.dataset['item'] === of.id)!
const claimRow = (of: { id: string }) =>
  all('statement-claim').find((one) => one.dataset['claim'] === of.id)!
const moveRow = (of: { id: string }) =>
  all('score-move').find((one) => one.dataset['claim'] === of.id)!
/** the words of an element, with what separates its parts taken as one space */
const said = (element: Element) => element.textContent.replace(/\s+/g, ' ').trim()
const total = page.getByTestId('score-total')

describe('the statement of a result', () => {
  it('comes to its total line by line, with what a limit took as a line of its own', async () => {
    await open()
    await expect.element(total).toHaveTextContent('2.50')
    const rows = [
      ...document.querySelectorAll<HTMLElement>(
        '[data-testid="statement"] section > [data-testid^="statement-"]',
      ),
    ].filter((row) => row.dataset['testid'] !== 'statement-claim')
    expect(rows.map((row) => [row.dataset['testid']?.slice(10), said(row)])).toEqual([
      ['group', '学业表现1.50/ 10.00'],
      ['item', '学科竞赛待修改 1，审核中 11.50'],
      ['group', '文体表现1.00/ 10.00'],
      ['group', '文体活动1.00/ 1.00'],
      ['item', '校园文化活动2 条，待补充材料 11.40'],
      ['item', '志愿服务草稿 10.00'],
      ['cut', '超出分组上限−0.40'],
    ])
    await expect.element(page.getByTestId('score-head')).toMatchTextContent('2.50/ 20.00')
    // what may still be added is said beside the total, and what was never handed in apart
    await expect
      .element(page.getByTestId('score-note'))
      .toHaveTextContent('3 条申报尚未审结，1 条草稿尚未提交，通过后计入成绩')
    // a part of the bar for each top group, by the most each can hold
    expect(all('score-band')[0]!.children).toHaveLength(2)
  })

  it('stands open to its claims, those that count first, and folds by hand or from the keyboard', async () => {
    await open()
    await until(() => expect(itemRow(CULTURE)).toBeDefined())
    expect(all('statement-claim')).toHaveLength(9)
    expect(itemRow(CULTURE).getAttribute('aria-expanded')).toBe('true')
    // the others folded away, by hand and from the keyboard
    await userEvent.click(itemRow(SERVICE))
    itemRow(CONTEST).focus()
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => itemRow(CONTEST).getAttribute('aria-expanded')).toBe('false')
    expect(all('statement-claim').map(said)).toEqual([
      '主题摄影比赛 时长 8 0.80'.replace(' 0.80', '0.80'),
      '校运动会 时长 9 0.60'.replace(' 0.60', '0.60'),
      '校园歌手大赛 时长 1待补充材料',
      '心理情景剧 时长 5未通过',
      // handed in and then given up: the account still speaks of it
      '迎新晚会 时长 7已放弃',
    ])
    // and all of them at once, there and back
    const turn = page.getByTestId('statement-turn')
    await expect.element(turn).toHaveTextContent('全部展开')
    await turn.click()
    await expect.poll(() => all('statement-claim').length).toBe(9)
    await expect.element(turn).toHaveTextContent('全部收起')
    await turn.click()
    await expect.poll(() => all('statement-claim').length).toBe(0)
  })

  it('reads a claim in its drawer over the page, goes on to the next, and comes back to its line', async () => {
    const looked = vi.fn(() => Effect.succeed({ ok: true as const }))
    await open({ stubs: { markMyEntryRead: looked } })
    await until(() => expect(itemRow(CONTEST)).toBeDefined())
    // the statement on its own is no result read
    expect(looked).not.toHaveBeenCalled()
    claimRow(CLAIMS.settled).focus()
    await userEvent.keyboard('{Enter}')
    const drawer = page.getByRole('dialog')
    await until(() => expect.element(drawer).toBeVisible())
    await expect.element(drawer.getByRole('heading', { name: /英语竞赛/ })).toBeVisible()
    expect(addressNow()).toContain(`detail=${CLAIMS.settled.id}`)
    await until(() =>
      expect(looked).toHaveBeenCalledWith(
        expect.objectContaining({
          params: expect.objectContaining({ entryId: CLAIMS.settled.id }),
        }),
      ),
    )
    // through the claims of the statement, folded questions included
    await expect.element(drawer.getByText('1 / 9')).toBeVisible()
    await drawer.getByRole('button', { name: '下一条' }).click()
    await expect.element(drawer.getByRole('heading', { name: /数学建模竞赛/ })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => addressNow().includes('detail=')).toBe(false)
    await expect
      .poll(() => (document.activeElement as HTMLElement).dataset['claim'])
      .toBe(CLAIMS.settled.id)
  })

  it('folds the groups themselves where there are more than can be read at once', async () => {
    const groups = Array.from({ length: 12 }, (_, n) => ({
      ...GROUPS[0]!,
      id: id('90', 20 + n),
      name: `分组${String(n + 1)}`,
      cap: null,
    }))
    const items = groups.map((group, n) => ({
      ...item(20 + n, `项目${String(n + 1)}`, 1),
      scoreGroupId: group.id,
    }))
    const entries = items.map((one, n) => claim(20 + n, one, `申报${String(n + 1)}`, 'approved'))
    await open({
      items,
      entries,
      stubs: {
        getMyResult: () =>
          Effect.succeed({
            mode: 'provisional' as const,
            total: '12.00',
            groups: groups.map((group) =>
              held(group as never, { cap: null, raw: '1.00', final: '1.00' }),
            ),
            lines: entries.map((one) => line(one, '1.00')),
          }),
      },
    })
    await expect.element(total).toHaveTextContent('12.00')
    // no full marks to speak of, and so no bar that divides them
    await expect.element(page.getByText('不设上限')).toBeVisible()
    expect(all('score-band')).toHaveLength(0)
    expect(all('statement-group')).toHaveLength(12)
    expect(all('statement-item')).toHaveLength(12)
    await page.getByTestId('statement-turn').click()
    await expect.poll(() => all('statement-item').length).toBe(0)
    await page.getByRole('button', { name: '分组3', exact: true }).click()
    await expect.poll(() => all('statement-item').map(said)).toEqual(['项目31.00'])
  })

  it('asks nobody to act on a round that is over, and says why it no longer moves', async () => {
    await open({ round: batch({ status: 'archived' }) })
    await expect
      .element(page.getByTestId('score-note'))
      .toHaveTextContent('批次已归档，成绩不再变动')
    expect(all('score-as-of')).toHaveLength(0)
    // what was still open says what never happened
    expect(said(itemRow(CONTEST))).toBe('学科竞赛未重新提交 1，未审结 11.50')
    await expect.poll(() => said(claimRow(CLAIMS.review))).toMatch(/未审结$/)
    expect(claimRow(CLAIMS.returned).querySelector('[data-tone="due"]')).toBeNull()
  })

  it('says so to somebody no longer on the roster', async () => {
    const hidden = () => ({ state: 'hidden' as const, reason: null })
    await open({ gate: hidden })
    await expect
      .element(page.getByTestId('score-note'))
      .toHaveTextContent('你已不在本批次参评名单中，成绩不再变动')
  })

  it('leads to the claims where the round asks nothing yet', async () => {
    await open({
      items: [],
      entries: [],
      stubs: {
        getMyResult: () =>
          Effect.succeed({ mode: 'provisional' as const, total: '0.00', groups: [], lines: [] }),
        listMyScoreMoves: () => Effect.succeed({ items: [], nextCursor: null, points: [] }),
      },
    })
    const empty = page.getByTestId('score-empty')
    await expect.element(empty).toBeVisible()
    await expect.element(page.getByTestId('score-moves-none')).toBeVisible()
    await empty.getByRole('button').click()
    await expect.poll(addressNow).toContain('/my-entries')
  })
})

describe('how the total came about', () => {
  it('lists every change by the day, the latest first, with why it added less than it is worth', async () => {
    await open()
    await until(() => expect(all('score-move')).toHaveLength(3))
    expect(document.querySelectorAll('[data-testid="score-moves"] [data-day]')).not.toHaveLength(0)
    expect(all('score-move').map((one) => said(one).replace(/\d\d:\d\d/, '@'))).toEqual([
      '校运动会+0.20@审核通过，部分超出分组上限2.50',
      '主题摄影比赛+0.80@审核通过2.30',
      '英语竞赛+1.50@审核通过1.50',
    ])
    await expect.element(page.getByRole('img', { name: '总分由 1.50 变为 2.50' })).toBeVisible()
    await userEvent.click(moveRow(SINGER))
    const drawer = page.getByRole('dialog')
    await until(() => expect.element(drawer).toBeVisible())
    await expect.element(drawer.getByRole('heading', { name: /主题摄影比赛/ })).toBeVisible()
  })

  it('shows a claim, its change and its place on the line as one, whichever is pointed at', async () => {
    await open()
    await until(() => expect(all('score-move')).toHaveLength(3))
    await expect.poll(() => claimRow(SINGER)).toBeDefined()
    const lit = () =>
      [...document.querySelectorAll<HTMLElement>('[data-lit]')].map((one) => [
        one.dataset['testid'],
        one.dataset['claim'],
      ])
    const marks = () => document.querySelectorAll('[data-testid="score-line"] [data-near]').length
    const both = [
      ['statement-claim', SINGER.id],
      ['score-move', SINGER.id],
    ]
    await userEvent.hover(claimRow(SINGER))
    await expect.poll(lit).toEqual(both)
    expect(marks()).toBe(1)
    // the total it came to is written where it stands on the line
    await expect.element(page.getByTestId('score-line').getByText('2.30')).toBeVisible()
    await userEvent.hover(moveRow(SINGER))
    await expect.poll(lit).toEqual(both)
    await userEvent.hover(total.element())
    await expect.poll(lit).toEqual([])
    // a third of the way along is the second of three changes
    const box = document.querySelector('[data-testid="score-line"]')!.getBoundingClientRect()
    document.querySelector('[data-testid="score-line"]')!.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        clientX: box.left + box.width * 0.5,
        clientY: box.top + 40,
      }),
    )
    await expect.poll(lit).toEqual(both)
  })

  it('tells what was done to the paper as well, which there is no claim behind', async () => {
    await open({
      stubs: {
        listMyScoreMoves: ({ query }: { query: { cursor?: string } }) =>
          Effect.succeed(
            query.cursor === undefined
              ? {
                  ...MOVES,
                  nextCursor: 'next',
                  items: [
                    move(40, null, ago(0, 1), '-0.40', '2.50', {
                      kind: 'group-limited',
                      named: [{ id: 'g', name: '文体活动' }],
                    }),
                  ],
                }
              : {
                  items: [move(10, CLAIMS.settled, ago(2), '1.50', '1.50')],
                  nextCursor: null,
                  points: null,
                },
          ),
      },
    })
    await until(() => expect(all('score-move')).toHaveLength(1))
    const [first] = all('score-move')
    expect(said(first!)).toMatch(/^文体活动−0\.40.*分组上限调整2\.50$/)
    expect(first!.tagName).toBe('DIV')
    // and what is older is asked for
    await page.getByRole('button', { name: '更早的变动' }).click()
    await expect.poll(() => all('score-move').length).toBe(2)
    expect(page.getByRole('button', { name: '更早的变动' }).elements()).toHaveLength(0)
  })

  it('leaves the statement standing where only the changes could not be read', async () => {
    let down = true
    await open({
      stubs: {
        listMyScoreMoves: () =>
          down ? Effect.fail(apiError('ACCESS_DENIED')) : Effect.succeed(MOVES),
      },
    })
    await expect.element(total).toHaveTextContent('2.50')
    await expect.element(page.getByText('得分变动暂时无法读取')).toBeVisible()
    down = false
    await page.getByRole('button', { name: '重试' }).click()
    await until(() => expect(all('score-move')).toHaveLength(3))
  })
})

describe('a result kept current', () => {
  /** a line that speaks once, when it is told to */
  const wakeOnce = (kind: 'result-changed' | 'entries-changed') => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const watchBatch = () =>
      Effect.succeed(
        Stream.concat(
          Stream.make({ kind: 'sync' as const }),
          Stream.concat(
            Stream.fromEffect(Effect.promise(() => gate).pipe(Effect.as({ kind }))),
            Stream.never,
          ),
        ),
      )
    return { watchBatch, release: () => release() }
  }

  it('reads the total and its changes again when the round says they moved', async () => {
    let later = false
    const { watchBatch, release } = wakeOnce('result-changed')
    await open({
      stubs: {
        watchBatch,
        getMyResult: () => Effect.succeed({ ...ACCOUNT, total: later ? '4.00' : '2.50' }),
        listMyScoreMoves: () =>
          Effect.succeed(
            later
              ? {
                  ...MOVES,
                  items: [move(50, CLAIMS.review, ago(0), '1.50', '4.00'), ...MOVES.items],
                }
              : MOVES,
          ),
      },
    })
    await until(() => expect(all('score-move')).toHaveLength(3))
    later = true
    release()
    await expect.element(total).toHaveTextContent('4.00')
    await expect.poll(() => all('score-move').length).toBe(4)
  })

  it('keeps what it read where a later read fails, and says what may be behind', async () => {
    for (const [broken, kind, reason] of [
      ['getMyResult', 'result-changed', 'stale'],
      ['listMyEntries', 'entries-changed', 'reads'],
    ] as const) {
      let down = false
      const { watchBatch, release } = wakeOnce(kind)
      const failing = vi.fn(() => Effect.fail(apiError('ASSESSMENT_SCORING_UNAVAILABLE')))
      const answers = {
        getMyResult: () => Effect.succeed(ACCOUNT),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: ENTRIES,
            filing: [],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      }
      const { unmount } = await open({
        stubs: {
          watchBatch,
          ...answers,
          [broken]: () => (down ? failing() : answers[broken]()),
        },
      })
      await expect.element(total).toHaveTextContent('2.50')
      expect(all('behind-notice')).toHaveLength(0)
      down = true
      release()
      const notice = page.getByTestId('behind-notice')
      await expect.element(notice).toHaveAttribute('data-reason', reason)
      await expect.element(total).toHaveTextContent('2.50')
      down = false
      await notice.getByRole('button').click()
      await expect.poll(() => all('behind-notice').length).toBe(0)
      expect(failing).toHaveBeenCalled()
      await unmount()
    }
  })

  it('shows no figure where the score cannot be worked out, only why and what can be done', async () => {
    let down = true
    const { unmount } = await open({
      stubs: {
        getMyResult: () =>
          down ? Effect.fail(apiError('ASSESSMENT_SCORING_UNAVAILABLE')) : Effect.succeed(ACCOUNT),
      },
    })
    const panel = page.getByTestId('result-unavailable')
    await expect.element(panel).toHaveAttribute('data-reason', 'unavailable')
    expect(all('score-total')).toHaveLength(0)
    down = false
    await panel.getByRole('button', { name: '重试' }).click()
    await expect.element(total).toHaveTextContent('2.50')
    await unmount()
    // an account past the ceiling stays past it however often it is asked for
    await open({
      stubs: {
        getMyResult: () =>
          Effect.fail(
            apiError('ASSESSMENT_SCORING_ACCOUNT_TOO_LARGE', { evaluations: 612, limit: 500 }),
          ),
      },
    })
    await expect.element(panel).toHaveAttribute('data-reason', 'too-large')
    expect(panel.getByRole('button').elements()).toHaveLength(1)
    await panel.getByRole('button').click()
    await expect.poll(addressNow).toContain('/my-entries')
  })

  it('says what else kept it from loading, and draws its shape until it has', async () => {
    const { unmount } = await open({ stubs: { getMyResult: () => Effect.never } })
    await expect.element(page.getByTestId('score-skeleton')).toBeVisible()
    expect(all('score-total')).toHaveLength(0)
    await unmount()
    await open({ stubs: { getMyResult: () => Effect.fail(apiError('ACCESS_DENIED')) } })
    const state = () => document.querySelector('[data-slot="resource-state"]')
    await expect.poll(() => state()?.getAttribute('data-state')).toBe('denied')
  })
})

describe('the result on a desk', () => {
  it('keeps the total over its lines, and runs each column to its own edge', async () => {
    await page.viewport(1440, 420)
    await open()
    await until(() => expect(all('score-move')).toHaveLength(3))
    const body = page.getByTestId('score-body').element()
    const head = page.getByTestId('score-head').element()
    const at = () => head.getBoundingClientRect().top
    const before = at()
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight)
    body.scrollTop = body.scrollHeight
    await expect.poll(() => body.scrollTop).toBeGreaterThan(0)
    expect(at()).toBe(before)
    await expect.element(total).toBeVisible()
    // the group being read stands at the top of what goes by
    const group = all('statement-group').findLast(
      (one) => getComputedStyle(one).position === 'sticky',
    )!
    expect(group.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      body.getBoundingClientRect().top - 1,
    )
    // each scrolls at an edge: of the sheet, and of the window
    const beside = page.getByRole('region', { name: '得分变动' }).element()
    expect(
      Math.abs(body.getBoundingClientRect().right - beside.getBoundingClientRect().left),
    ).toBeLessThan(2)
    expect(
      Math.abs(document.documentElement.clientWidth - beside.getBoundingClientRect().right),
    ).toBeLessThan(2)
  })
})

describe('the result in a narrower window', () => {
  it('has the statement and the changes as two faces of one sheet, kept in the address', async () => {
    await page.viewport(1100, 800)
    await open()
    await until(() => expect(itemRow(CONTEST)).toBeDefined())
    expect(all('score-moves')).toHaveLength(0)
    await page.getByRole('radio', { name: '得分变动' }).click()
    await until(() => expect(all('score-move')).toHaveLength(3))
    expect(all('statement')).toHaveLength(0)
    expect(addressNow()).toContain('face=moves')
    // the total stays over both
    await expect.element(total).toHaveTextContent('2.50')
    // with room for both, both are there whichever face was left open
    await page.viewport(1440, 900)
    await expect.poll(() => all('statement').length).toBe(1)
    expect(all('score-moves')).toHaveLength(1)
    expect(page.getByRole('radio', { name: '得分变动' }).elements()).toHaveLength(0)
  })

  it('fits a phone from its first line to its last, with keys a thumb can hit', async () => {
    // short enough that either face runs past it
    await page.viewport(390, 560)
    for (const face of ['', '?face=moves']) {
      const { unmount } = await open({}, `${score}${face}`)
      await until(() =>
        expect(all(face === '' ? 'statement-item' : 'score-move').length).toBeGreaterThan(2),
      )
      if (face === '') {
        expect(all('statement-claim')).toHaveLength(9)
      }
      const shell = page.getByTestId('page-shell').element()
      const scroller = scrollerIn(shell)
      expect(scroller.scrollWidth).toBe(scroller.clientWidth)
      const small = [
        ...document.querySelectorAll<HTMLElement>(
          '[data-testid="score-body"] button:not([data-testid="score-band"] *)',
        ),
      ].filter((one) => one.getBoundingClientRect().height < 43.5)
      expect(small.map(said)).toEqual([])
      await clearsTheBar(shell, () =>
        face === ''
          ? document.querySelector<HTMLElement>(
              '[data-testid="statement"] section:last-of-type > :last-child',
            )!
          : all('score-move').at(-1)!,
      )
      await unmount()
    }
  })
})
