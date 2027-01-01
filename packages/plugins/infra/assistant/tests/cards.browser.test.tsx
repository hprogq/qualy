import { useState, type ComponentType } from 'react'
import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { addressNow, apiError, type FakeManifest } from '@qualy/testkit/browser'
import { Button } from '@qualy/ui/button'
import type { AssistantCardContext } from '@qualy/ui-contract'
import {
  leaveReview,
  PageLink,
  reportReview,
  type AssistantReported,
  updateAssistant,
  useAssistant,
  useLeaveGuard,
  useReviewPlace,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import Panel from '../src/client/Panel.tsx'
import type { ChangeEntry, LineEntry } from '../src/view.ts'
import {
  ID,
  booking,
  change,
  line,
  putAway,
  resume,
  said,
  show,
  talk,
  turn,
  wrote,
  type Talk,
} from './support/panel.tsx'

// The cards a reader decides on: what is on one, when it may be allowed and
// for how long, how it is found again, and how a change is looked at on the
// page of what it is about.

const cards = page.getByTestId('assistant-card')
const key = (name: string, card = cards.first()) => card.getByRole('button', { name, exact: true })
const done = { turn: turn('completed') }

/** answers a decision the way the server does, and moves the conversation on */
const decided = (of: Talk, become: (choice: string) => Partial<ChangeEntry>) =>
  vi.fn(
    ({
      params: { change: number },
      payload: { decision },
    }: {
      params: { change: string }
      payload: { decision: string }
    }) =>
      Effect.sync(() => {
        const next = become(decision)
        of.settle(Number(number), next)
        return { status: next.status }
      }),
  )

const PAGES: Partial<FakeManifest> = {
  pages: [
    { id: 'rooms/list', path: '/bookings', title: '我的预订' },
    {
      id: 'rooms/booking',
      path: '/bookings/:bookingId',
      title: '预订详情',
      object: { type: 'booking', param: 'bookingId' },
    },
  ].map((one) => ({ ...one, layout: 'app-shell/v1' })),
}
/** what the plugin draws on the cards of its operation */
const drawnBy = (Component: ComponentType<{ context: AssistantCardContext }>) => ({
  manifest: { ...PAGES, slots: { 'assistant/card': [{ id: 'rooms/card', order: 10 }] } },
  registry: { slots: { 'assistant/card': { 'rooms/card': Component as never } } },
})
const drawn = { component: 'rooms/card', card: { when: '周三 10:00' }, facts: [] } as const
const Rooms = ({ context: { part, card } }: { context: AssistantCardContext }) =>
  part === 'contents' ? <p>{(card as { when: string }).when}</p> : <Button>看会议室</Button>

/** three things on one card, each drawn by the same component */
const thing = (name: string, when: string, seats: number) => ({
  object: booking(name, { id: null, version: null }),
  card: { when, seats },
  facts: [],
})
const [small, large, corner] = [
  thing('二楼小会议室', '周一', 8),
  thing('三楼大会议室', '周二', 40),
  thing('走廊会议角', '周三', 4),
]
const several: Partial<ChangeEntry> = {
  operation: '预订会议室',
  component: 'rooms/card',
  choices: [],
  lines: [line(small), line(large), line(corner)],
}
const lines = page.getByTestId('assistant-line')
const Several = ({ context: { part, card } }: { context: AssistantCardContext }) => {
  const { when, seats } = card as { when: string; seats: number }
  if (part === 'summary')
    return (
      <span>
        {when}，{seats} 座
      </span>
    )
  return part === 'contents' ? <p>需要提前一天</p> : null
}

afterEach(async () => {
  putAway()
  await page.viewport(1280, 800)
})

describe('a change the assistant asks for', () => {
  it('says what it comes to and how to take it back, and happens on one press, once', async () => {
    const of = talk({ ...done, entries: [said('把例会挪到上午'), change(1)] })
    const decideChange = decided(of, () => ({ status: 'done', by: 'card', choices: [] }))
    // what lists the same things outside the panel
    const list = vi.fn(() => Promise.resolve('listed'))
    const Listing = () => {
      useQuery({ queryKey: ['rooms', 'list'], queryFn: list })
      return null
    }
    await show(of, {
      manifest: PAGES,
      assistant: { decideChange },
      children: (
        <>
          <Listing />
          <Panel />
        </>
      ),
    })
    await resume(of)
    const card = cards.first()
    await expect.element(card).toHaveAccessibleName('修改预订 周三例会')
    await expect
      .element(card.getByRole('link', { name: '周三例会' }))
      .toHaveAttribute('href', '/bookings/b-1')
    await expect.element(card).toHaveAttribute('data-status', 'pending')
    for (const words of [
      '第 3 版',
      '时间周三 10:00',
      '地点大会议室',
      '改到上午十点，仍在大会议室',
      '可以在预订页恢复到修改前',
    ])
      await expect.element(card).toMatchTextContent(words)
    // a card does not keep the reader from writing
    await page.getByTestId('assistant-input').fill('先等等')
    await expect.element(page.getByTestId('assistant-send')).toBeEnabled()
    await page.getByTestId('assistant-input').fill('')

    const before = list.mock.calls.length
    await key('允许').click()
    await expect.element(card).toMatchTextContent('已完成')
    expect(decideChange).toHaveBeenCalledExactlyOnceWith({
      params: { id: ID, change: '1' },
      payload: { decision: 'once' },
    })
    // it has the focus, whose keys are gone
    await expect.element(card).toHaveFocus()
    await expect.element(key('允许')).not.toBeInTheDocument()
    // the page beside it shows the change without a reload
    await vi.waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(before))
    // over, it keeps to one line until somebody looks
    await expect.element(card).not.toMatchTextContent('仍在大会议室')
    await key('展开').click()
    await expect.element(card).toMatchTextContent('改到上午十点，仍在大会议室')
    await key('收起').click()
    await expect.element(card).not.toMatchTextContent('仍在大会议室')
  })

  it('says what cannot be undone or reaches others, and offers no more than this once for it', async () => {
    const of = talk({
      ...done,
      entries: [
        change(1, {
          undo: null,
          affects: '受邀的人会收到通知',
          choices: [],
          operation: '取消预订',
        }),
      ],
    })
    const decideChange = decided(of, () => ({ status: 'declined' }))
    await show(of, { assistant: { decideChange } })
    await resume(of)
    await expect.element(cards.first()).toMatchTextContent('执行后不能撤销')
    await expect.element(cards.first()).toMatchTextContent('受邀的人会收到通知')
    await expect.element(key('允许')).toBeEnabled()
    await expect.element(key('更多允许方式')).not.toBeInTheDocument()
    await key('不允许').click()
    await expect.element(cards.first()).toMatchTextContent('未允许')
    expect(decideChange).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { decision: 'decline' } }),
    )
  })

  it('may be allowed for the rest of the conversation, says so wherever it counts, and is taken back', async () => {
    const of = talk({ ...done, entries: [change(1)] })
    const decideChange = decided(of, () => {
      const allowed = change(1, { status: 'done', by: 'card', grant: 'object', choices: [] })
      of.go({
        entries: [
          allowed,
          change(2, { status: 'done', by: 'grant', under: 1, choices: [], note: '再晚半小时' }),
        ],
        overview: {
          ...of.now().overview!,
          goal: '例会推迟半小时',
          results: [
            { operation: '修改预订', objects: [booking()], note: allowed.note },
            { operation: '修改预订', objects: [booking()], note: '再晚半小时' },
          ],
          grants: [{ change: 1, operation: '修改预订', object: '周三例会' }],
        },
      })
      return allowed
    })
    const revokeGrant = vi.fn(() =>
      Effect.sync(() => {
        of.settle(1, { grant: null })
        of.settle(2, { under: null })
        of.go({ overview: { ...of.now().overview!, grants: [] } })
        return { change: 1 }
      }),
    )
    await show(of, { assistant: { decideChange, revokeGrant } })
    await resume(of)
    await key('更多允许方式').click()
    const ways = page.getByRole('menuitem')
    await expect.element(ways.nth(2)).toBeVisible()
    expect(ways.elements().map((one) => one.textContent)).toEqual([
      '允许一次',
      '本次对话中始终允许修改预订，仅限“周三例会”',
      '本次对话中始终允许修改预订',
    ])
    await ways.nth(1).click()
    expect(decideChange).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { decision: 'object' } }),
    )
    // on the card it was allowed on, and on what went on under it
    await expect
      .element(cards.nth(0))
      .toMatchTextContent('本次对话中始终允许修改预订，仅限“周三例会”')
    await expect.element(cards.nth(1)).toMatchTextContent('按本次对话的授权执行')
    // and at a glance
    await page.getByRole('button', { name: '更多', exact: true }).click()
    await page.getByRole('menuitem', { name: '任务概览' }).click()
    const work = page.getByTestId('assistant-work')
    await expect.element(work).toMatchTextContent('目标例会推迟半小时')
    // both of them, by what was done to what
    await expect.element(work).toMatchTextContent('成果周三例会修改预订周三例会修改预订')
    const grants = page.getByTestId('assistant-grants')
    await expect.element(grants).toMatchTextContent('修改预订，仅限“周三例会”')
    await expect.element(grants.getByRole('button', { name: '收回' })).toBeVisible()
    await page.getByRole('button', { name: '返回', exact: true }).click()

    // taken back from the change it let through, it is gone from both
    await key('收回', cards.nth(1)).click()
    expect(revokeGrant).toHaveBeenCalledExactlyOnceWith({ params: { id: ID, change: '1' } })
    await expect.element(key('收回', cards.nth(1))).not.toBeInTheDocument()
    await expect.element(cards.nth(0)).not.toMatchTextContent('始终允许')
    await expect.element(cards.nth(1)).toMatchTextContent('按本次对话的授权执行')
  })

  it('waits while its page holds changes nobody saved', async () => {
    const of = talk({
      ...done,
      entries: [change(1), change(2, { object: booking('周五', { id: 'b-2' }) })],
    })
    const Booking = () => {
      const [unsaved, edit] = useState(true)
      useLeaveGuard({ when: unsaved })
      return (
        <button type="button" onClick={() => edit(false)}>
          保存
        </button>
      )
    }
    await show(of, {
      manifest: PAGES,
      route: '/bookings/b-1',
      path: '/bookings/:bookingId',
      children: (
        <>
          <Booking />
          <Panel />
        </>
      ),
    })
    await resume(of)
    const why = '页面上的“周三例会”有未保存的修改，请先保存或放弃。'
    await expect.element(cards.first().getByRole('status')).toHaveTextContent(why)
    await expect.element(key('允许')).toBeDisabled()
    await expect.element(key('更多允许方式')).toBeDisabled()
    // saying no needs nothing of the page, and another thing is not held by it
    await expect.element(key('不允许')).toBeEnabled()
    await expect.element(key('允许', cards.nth(1))).toBeEnabled()
    await page.getByRole('button', { name: '保存' }).click()
    await expect.element(key('允许')).toBeEnabled()
    await expect.element(cards.first().getByRole('status')).not.toBeInTheDocument()
  })

  it('has its plugin draw what the change comes to and what can be done with it', async () => {
    const of = talk({
      ...done,
      entries: [change(1, drawn), change(2, { ...drawn, status: 'done', choices: [] })],
    })
    await show(of, drawnBy(Rooms))
    await resume(of)
    // everything it says stands together, and every key after it
    const orderOf = async (card: typeof cards, words: readonly string[]) => {
      await expect.element(card).toMatchTextContent(words.at(-1)!)
      const text = card.element().textContent
      const places = words.map((one) => text.indexOf(one))
      expect(places).not.toContain(-1)
      expect(places).toEqual(places.toSorted((a, b) => a - b))
    }
    await orderOf(cards.first(), ['周三 10:00', '改到上午', '恢复到修改前', '看会议室', '不允许'])
    // folded away, what can be done with it stays
    await expect.element(key('看会议室', cards.nth(1))).toBeVisible()
    await expect.element(cards.nth(1)).not.toMatchTextContent('周三 10:00')
    await key('展开', cards.nth(1)).click()
    await orderOf(cards.nth(1), ['周三 10:00', '改到上午', '恢复到修改前', '看会议室'])
  })

  it('waits until its contents can be seen, and is the way it was when nothing could be done', async () => {
    const of = talk({ ...done, entries: [change(1, drawn)] })
    let broken = true
    const Broken = ({ context }: { context: AssistantCardContext }) => {
      if (broken) throw new Error('the component did not come up')
      return <Rooms context={context} />
    }
    const decideChange = vi.fn(() =>
      Effect.fail(apiError('ASSISTANT_REFUSED', { reason: 'later' })),
    )
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    await show(of, { ...drawnBy(Broken), assistant: { decideChange } })
    await resume(of)
    await expect.element(cards.first()).toMatchTextContent('内容未能显示，显示后才能允许。')
    // said once, though its keys did not come up either
    expect(key('重新加载').elements()).toHaveLength(1)
    await expect.element(key('允许')).toBeDisabled()
    await expect.element(key('不允许')).toBeEnabled()
    broken = false
    await key('重新加载').click()
    await expect.element(cards.first()).toMatchTextContent('周三 10:00')
    await expect.element(key('允许')).toBeEnabled()
    quiet.mockRestore()

    await key('允许').click()
    await expect.element(page.getByText('暂时无法处理，请稍后重试')).toBeVisible()
    await expect.element(cards.first()).toHaveAttribute('data-status', 'pending')
    await expect.element(key('允许')).toBeEnabled()
  })

  it('lists several things, any of which may be left out', async () => {
    const of = talk({ ...done, entries: [change(1, several)] })
    const decideChange = decided(of, () => ({
      status: 'done',
      by: 'card',
      choices: [],
      lines: [
        line({ ...small, object: { ...small.object, id: 'b-7' }, outcome: '第 1 版' }),
        line({ ...large, state: 'left' }),
        line({ ...corner, object: { ...corner.object, id: 'b-8' } }),
      ],
    }))
    await show(of, { ...drawnBy(Several), assistant: { decideChange } })
    await resume(of)
    const card = cards.first()
    await expect.element(card).toHaveAccessibleName('预订会议室，共 3 个')
    // what is to be known of each is in sight, and the rest of it a press away
    await expect.element(lines.nth(0)).toMatchTextContent('二楼小会议室周一，8 座')
    await expect.element(lines.nth(1)).toMatchTextContent('三楼大会议室周二，40 座')
    await expect.element(card).not.toMatchTextContent('需要提前一天')
    await key('展开“三楼大会议室”').click()
    await expect.element(lines.nth(1)).toMatchTextContent('需要提前一天')
    await expect.element(lines.nth(0)).not.toMatchTextContent('需要提前一天')
    // said once for all of them
    expect(card.element().textContent.split('仍在大会议室')).toHaveLength(2)
    await expect.element(key('允许 3 个')).toBeEnabled()

    const boxes = card.getByRole('checkbox')
    await card.getByRole('checkbox', { name: '三楼大会议室' }).click()
    await expect.element(card).toMatchTextContent('已选 2 个，共 3 个')
    // what was taken out is kept while the panel is drawn anew
    await page.getByRole('button', { name: '收起', exact: true }).click()
    updateAssistant({ open: true })
    await expect.element(key('允许 2 个')).toBeEnabled()
    await boxes.nth(0).click()
    await boxes.nth(2).click()
    await expect.element(card.getByRole('status')).toHaveTextContent('请至少选择一项')
    await expect.element(key('允许')).toBeDisabled()
    await boxes.nth(0).click()
    await boxes.nth(2).click()
    await key('允许 2 个').click()
    expect(decideChange).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { decision: 'once', leaveOut: [2] } }),
    )

    // afterwards each leads to what was made of it, with nothing to unfold first
    await expect.element(card).toMatchTextContent('共 3 个')
    await expect.element(card).toMatchTextContent('已完成 2 个')
    await expect
      .element(card.getByRole('link', { name: '二楼小会议室' }))
      .toHaveAttribute('href', '/bookings/b-7')
    await expect.element(lines.nth(0)).toMatchTextContent('第 1 版')
    await expect.element(lines.nth(1)).toMatchTextContent('三楼大会议室未选')
    await expect.element(card.getByRole('link', { name: '三楼大会议室' })).not.toBeInTheDocument()
    await expect.element(card.getByRole('checkbox')).not.toBeInTheDocument()
    await expect.element(card).not.toMatchTextContent('仍在大会议室')
    await key('展开').click()
    await expect.element(card).toMatchTextContent('仍在大会议室')
    await expect.element(lines.nth(0)).toMatchTextContent('周一，8 座')
  })

  it('turns down all of several at once, and shows which one was in the way', async () => {
    const of = talk({ ...done, entries: [change(1, several), change(2, several)] })
    const decideChange = decided(of, (choice) =>
      choice === 'decline'
        ? { status: 'declined' }
        : {
            status: 'failed',
            by: 'card',
            lines: [
              line(small),
              line({ ...large, state: 'failed', outcome: '这个时间已被占用' }),
              line(corner),
            ],
          },
    )
    await show(of, { ...drawnBy(Several), assistant: { decideChange } })
    await resume(of)
    await key('不允许').click()
    expect(decideChange).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { decision: 'decline' } }),
    )
    await expect.element(cards.nth(0)).toMatchTextContent('未允许')
    await expect.element(cards.nth(0).getByTestId('assistant-line')).not.toBeInTheDocument()
    await key('允许 3 个', cards.nth(1)).click()
    await expect.element(cards.nth(1)).toMatchTextContent('未完成')
    // nothing else on it was in the way, so nothing else is shown
    const shown = cards.nth(1).getByTestId('assistant-line')
    await expect.element(shown).toMatchTextContent('三楼大会议室这个时间已被占用')
    expect(shown.elements()).toHaveLength(1)
  })

  it('names what there is to each of several where nothing is drawn of them', async () => {
    const facts = [{ label: '时间', value: '周一' }]
    const plain = [line({ ...small, card: null, facts }), line({ ...large, card: null, facts: [] })]
    const of = talk({
      ...done,
      entries: [change(1, { ...several, component: null, lines: [plain[0]!, plain[1]!] })],
    })
    await show(of)
    await resume(of)
    await expect.element(lines.nth(0)).toMatchTextContent('二楼小会议室时间周一')
    await expect.element(lines.nth(1)).toMatchTextContent('三楼大会议室')
    await expect.element(key('允许 2 个')).toBeEnabled()
  })

  it('is found again when it is out of sight', async () => {
    const of = talk({
      ...done,
      entries: [
        change(1),
        change(2, { status: 'expired', choices: [] }),
        change(3, { object: booking('周五', { id: 'b-2' }) }),
        said('先说说规定'),
        ...Array.from({ length: 30 }, (_, i) => wrote(`第 ${String(i + 1)} 段说明`)),
      ],
    })
    await show(of)
    await resume(of)
    const lead = page.getByTestId('assistant-to-decide')
    await expect.element(lead).toHaveTextContent('2 项待确认')
    await lead.click()
    await expect.element(cards.nth(0)).toHaveFocus()
    const thread = page.getByTestId('assistant-thread').element()
    const inView = (one: Element) => {
      const box = one.getBoundingClientRect()
      const frame = thread.getBoundingClientRect()
      return box.bottom <= frame.bottom && box.top >= frame.top
    }
    await vi.waitFor(() => expect(inView(cards.nth(0).element())).toBe(true), { timeout: 3000 })
    // what is on the screen needs no way to it
    await vi.waitFor(() => expect(lead.query()?.textContent ?? '').not.toContain('2'))
    // only one way at a time leads out of sight, and what waits comes first
    await expect.element(page.getByTestId('assistant-latest')).not.toBeInTheDocument()
    thread.scrollTop = thread.scrollHeight
    await expect.element(lead).toHaveTextContent('2 项待确认')
  })

  // ---- on the page of what it is about --------------------------------------

  /** a page that takes a change up when it is handed one, and says how it went */
  const Reviewing = () => {
    const { review } = useAssistant()
    const [say, sayIt] = useState<AssistantReported>('applied')
    return (
      <>
        <p data-testid="review">{review ? JSON.stringify(review.detail) : '没有在核对'}</p>
        {(['applied', 'declined'] as const).map((one) => (
          <button key={one} type="button" onClick={() => sayIt(one)}>
            {one}
          </button>
        ))}
        <button type="button" onClick={() => review && reportReview(review, say)}>
          核对完了
        </button>
        <button type="button" onClick={() => review && leaveReview(review)}>
          先不核对
        </button>
        <PageLink page="rooms/list" unavailable={null}>
          离开
        </PageLink>
      </>
    )
  }
  const Key = ({ context }: { context: AssistantCardContext }) => {
    const { part, review, reviewing, status } = context
    if (part === 'contents') return <p>周四</p>
    return (
      status === 'pending' && review && !reviewing && <Button onClick={review}>在页面中核对</Button>
    )
  }
  /** two pages, each with a panel of its own, as pages in two shells have */
  const onPages = (assistant: Record<string, unknown>, route = '/bookings') => ({
    ...drawnBy(Key),
    assistant,
    route,
    routes: [
      {
        path: '/bookings',
        element: (
          <div key="list">
            <p>我的预订列表</p>
            <Panel />
          </div>
        ),
      },
      {
        path: '/bookings/:bookingId',
        element: (
          <div key="booking">
            <Reviewing />
            <Panel />
          </div>
        ),
      },
    ],
  })
  const getChange = () => Effect.succeed({ detail: 'the detail' })

  it.each(['applied', 'declined'] as const)(
    'is looked at on its page, which only says that it was %s',
    async (status) => {
      const of = talk({ ...done, entries: [change(1, { ...drawn, detail: true })] })
      const getChange = vi.fn(() => Effect.succeed({ detail: { from: '周三', to: '周四' } }))
      const checkChange = vi.fn(() =>
        Effect.sync(() => {
          of.settle(1, { status: 'done', by: 'page', choices: [] })
          return { status: 'done' }
        }),
      )
      const decideChange = decided(of, () => ({ status: 'declined', choices: [] }))
      await show(of, onPages({ getChange, checkChange, decideChange }))
      await resume(of)
      // from another page, which is another panel by the time it is there
      await key('在页面中核对').click()
      await vi.waitFor(() => expect(addressNow()).toBe('/bookings/b-1'))
      await expect
        .element(page.getByTestId('review'))
        .toHaveTextContent('{"from":"周三","to":"周四"}')
      expect(getChange).toHaveBeenCalledExactlyOnceWith({
        params: { id: ID, change: '1' },
        query: { line: '1' },
      })
      // decided there, and in one place at a time
      await expect.element(cards.first()).toMatchTextContent('已放入页面，保存后生效')
      await expect.element(key('允许')).not.toBeInTheDocument()
      await page.getByRole('button', { name: status }).click()
      await page.getByRole('button', { name: '核对完了' }).click()
      await expect
        .element(cards.first())
        .toMatchTextContent(status === 'applied' ? '已完成' : '未允许')
      await expect.element(page.getByTestId('review')).toHaveTextContent('没有在核对')
      // what a page says is looked into; only the business knows whether it was done
      expect(checkChange).toHaveBeenCalledTimes(status === 'applied' ? 1 : 0)
      expect(decideChange).toHaveBeenCalledTimes(status === 'applied' ? 0 : 1)
    },
  )

  it('is put up by itself on a page that has a place for it, once, and its card goes on asking', async () => {
    const of = talk({ ...done, entries: [change(1, { ...drawn, detail: true })] })
    const getChange = vi.fn(() => Effect.succeed({ detail: 'the detail' }))
    const decideChange = decided(of, () => ({ status: 'declined', choices: [] }))
    const Waiting = () => {
      const { review } = useAssistant()
      useReviewPlace({ type: 'booking', id: 'b-1' })
      return (
        <>
          <p data-testid="waits">
            {review ? `${String(review.detail)} ${String(review.asked)}` : ''}
          </p>
          <button type="button" onClick={() => review && reportReview(review, 'declined')}>
            不用了
          </button>
        </>
      )
    }
    const pages = onPages({ getChange, decideChange }, '/bookings/b-1')
    await show(of, {
      ...pages,
      routes: [
        pages.routes[0]!,
        {
          path: '/bookings/:bookingId',
          element: (
            <div key="booking">
              <Waiting />
              <Panel />
            </div>
          ),
        },
      ],
    })
    await resume(of)
    const waits = page.getByTestId('waits')
    await expect.element(waits).toHaveTextContent('the detail false')
    await expect.element(key('允许')).toBeEnabled()
    // pressed for, it is the same one, and is turned to
    await key('在页面中核对').click()
    await expect.element(waits).toHaveTextContent('the detail true')
    await expect.element(cards.first()).toMatchTextContent('已放入页面，保存后生效')
    expect(getChange).toHaveBeenCalledOnce()
    await page.getByRole('button', { name: '不用了' }).click()
    await expect.element(cards.first()).toMatchTextContent('未允许')
    expect(decideChange).toHaveBeenCalledOnce()
    await expect.element(waits).toHaveTextContent('')
  })

  it('is no longer looked at once its page is left, or another conversation is opened', async () => {
    const of = talk({ ...done, entries: [change(1, { ...drawn, detail: true })] })
    await show(of, onPages({ getChange }))
    await resume(of)
    await key('在页面中核对').click()
    await expect.element(page.getByTestId('review')).toHaveTextContent('"the detail"')
    await page.getByRole('link', { name: '离开' }).click()
    await expect.element(page.getByText('我的预订列表')).toBeVisible()
    // the card has its keys again, and the page nothing to come back to
    await expect.element(key('允许')).toBeEnabled()
    await cards.first().getByRole('link', { name: '周三例会' }).click()
    await expect.element(page.getByTestId('review')).toHaveTextContent('没有在核对')

    await key('在页面中核对').click()
    await expect.element(page.getByTestId('review')).toHaveTextContent('"the detail"')
    await page.getByRole('button', { name: '新对话' }).click()
    await expect.element(page.getByTestId('review')).toHaveTextContent('没有在核对')
  })

  it('is decided on its card where its page did not take it up, or nobody knows it any more', async () => {
    const of = talk({ ...done, entries: [change(1, { ...drawn, detail: true })] })
    const checkChange = vi.fn()
    let detail: string | null = 'the detail'
    await show(
      of,
      onPages({ getChange: () => Effect.succeed({ detail }), checkChange }, '/bookings/b-1'),
    )
    await resume(of)
    await key('在页面中核对').click()
    await expect.element(page.getByTestId('review')).toHaveTextContent('"the detail"')
    await page.getByRole('button', { name: '先不核对' }).click()
    await expect.element(page.getByTestId('review')).toHaveTextContent('没有在核对')
    await expect.element(key('允许')).toBeEnabled()
    await expect.element(cards.first()).toHaveAttribute('data-status', 'pending')

    // as it was stored when its plugin was another version
    detail = null
    await key('在页面中核对').click()
    await expect.element(page.getByText('暂时无法处理，请稍后重试')).toBeVisible()
    await expect.element(page.getByTestId('review')).toHaveTextContent('没有在核对')
    await expect.element(key('允许')).toBeEnabled()
    expect(checkChange).not.toHaveBeenCalled()
  })

  describe('of several things that are not there yet', () => {
    const wordsOf = {
      allow: ['预订 1 间', '预订 2 间', '预订 3 间'],
      decline: '不预订',
      done: '已预订',
      left: '未预订',
    }
    const proposedCard: Partial<ChangeEntry> = {
      operation: '预订会议室',
      component: 'rooms/card',
      choices: [],
      apart: true,
      words: wordsOf,
      lines: [
        line({ ...small, detail: true }),
        line({ ...large, detail: true }),
        line({ ...corner, detail: true }),
      ],
    }
    /** the page of a booking, whether it is there or only proposed */
    const Booking = () => {
      const { review, settling = false } = useAssistant()
      return (
        <>
          <p data-testid="review">
            {review
              ? `${review.object.name} ${String(review.line)}/${String(review.of)}`
              : '没有在核对'}
          </p>
          {review && (
            <>
              <button
                type="button"
                disabled={settling}
                onClick={() => reportReview(review, 'accepted')}
              >
                就这样订
              </button>
              <button type="button" onClick={() => reportReview(review, 'declined')}>
                这间不订
              </button>
              <button
                type="button"
                onClick={() => reportReview(review, 'applied', { made: 'b-9' })}
              >
                改好了
              </button>
            </>
          )}
        </>
      )
    }
    const shown = (assistant: Record<string, unknown>) => {
      const of = talk({ ...done, entries: [change(1, proposedCard)] })
      const pages = onPages(
        { getChange: vi.fn(() => Effect.succeed({ detail: 'the detail' })), ...assistant },
        '/bookings',
      )
      return {
        of,
        pages: {
          ...pages,
          manifest: {
            ...pages.manifest,
            pages: pages.manifest.pages!.map((one) =>
              'object' in one
                ? { ...one, object: { ...(one.object as object), proposed: true } }
                : one,
            ),
          },
          registry: { slots: { 'assistant/card': { 'rooms/card': Several as never } } },
          routes: [
            pages.routes[0]!,
            {
              path: '/bookings/:bookingId',
              element: (
                <div key="booking">
                  <Booking />
                  <Panel />
                </div>
              ),
            },
          ],
        },
      }
    }
    /** what becomes of the lines once these were decided, as the server has it */
    const became = (states: readonly LineEntry['state'][]): Partial<ChangeEntry> => {
      const [first, ...others] = [small, large, corner].map((one, at) =>
        line({
          ...one,
          detail: true,
          state: states[at]!,
          ...(states[at] === 'done'
            ? { object: { ...one.object, id: `b-${String(at + 7)}` } }
            : {}),
        }),
      )
      return { lines: [first!, ...others] }
    }
    const review = page.getByTestId('review')
    const rowOf = (at: number) => lines.nth(at - 1).getByRole('button')

    it('opens each on the page it would have, and goes on to the next once it was decided', async () => {
      const decideChange = vi.fn(
        ({ payload: { decision, only } }: { payload: { decision: string; only?: number } }) =>
          Effect.sync(() => {
            of.settle(
              1,
              decision === 'once' && only === 2
                ? became(['waiting', 'done', 'waiting'])
                : { status: 'done', ...became(['left', 'done', 'done']) },
            )
            return { status: 'pending' }
          }),
      )
      const { of, pages } = shown({ decideChange })
      await show(of, pages)
      await resume(of)
      await expect.element(key('预订 3 间')).toBeEnabled()
      await rowOf(2).click()
      await vi.waitFor(() => expect(addressNow()).toBe('/bookings/~1.2'))
      await expect.element(review).toHaveTextContent('三楼大会议室 2/3')
      await expect.element(lines.nth(1)).toMatchTextContent('正在查看')
      // it can still be decided on its card, with the others
      await expect.element(key('预订 3 间')).toBeEnabled()

      await page.getByRole('button', { name: '就这样订' }).click()
      await vi.waitFor(() => expect(addressNow()).toBe('/bookings/~1.3'))
      expect(decideChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ payload: { decision: 'once', only: 2 } }),
      )
      await expect.element(review).toHaveTextContent('走廊会议角 3/3')
      await expect.element(page.getByText('“三楼大会议室”已预订')).toBeVisible()
      await expect.element(lines.nth(1)).toMatchTextContent('已预订')
      await expect.element(key('预订 2 间')).toBeEnabled()
      await expect
        .element(lines.nth(1).getByRole('link', { name: '三楼大会议室' }))
        .toHaveAttribute('href', '/bookings/b-8')
    })

    it('stays with one that could not be done, and says why', async () => {
      const decideChange = vi.fn(() =>
        Effect.succeed({ status: 'pending', why: '这个时间已被占用' }),
      )
      const { of, pages } = shown({ decideChange })
      await show(of, pages)
      await resume(of)
      await rowOf(1).click()
      await expect.element(review).toHaveTextContent('二楼小会议室 1/3')
      await page.getByRole('button', { name: '就这样订' }).click()
      await expect.element(page.getByText('这个时间已被占用')).toBeVisible()
      await expect.element(page.getByRole('button', { name: '就这样订' })).toBeEnabled()
      expect(addressNow()).toBe('/bookings/~1.1')
    })

    it('can be decided again where the line broke before anything came back', async () => {
      const decideChange = vi.fn(() =>
        Effect.fail({ _tag: 'HttpClientError', reason: { _tag: 'TransportError' } }),
      )
      const { of, pages } = shown({ decideChange })
      await show(of, pages)
      await resume(of)
      await rowOf(1).click()
      await expect.element(review).toHaveTextContent('二楼小会议室 1/3')
      const take = page.getByRole('button', { name: '就这样订' })
      await take.click()
      await expect.poll(() => decideChange.mock.calls.length).toBe(1)
      await expect.element(take).toBeEnabled()
      await take.click()
      await expect.poll(() => decideChange.mock.calls.length).toBe(2)
      expect(addressNow()).toBe('/bookings/~1.1')
    })

    it('shows it as it was drafted anew, where its reader asked for that', async () => {
      const { of, pages } = shown({})
      // it is being drafted anew while they look at it
      of.go({ turn: turn('running') })
      await show(of, pages)
      await resume(of)
      await rowOf(2).click()
      await expect.element(review).toHaveTextContent('三楼大会议室 2/3')
      // another card takes the place of the one it was on, with that room first
      const [first, second] = became(['waiting', 'waiting', 'waiting']).lines!
      of.go({
        entries: [
          change(1, { ...proposedCard, status: 'replaced' }),
          change(2, { ...proposedCard, lines: [second!, first] }),
        ],
        turn: turn('completed'),
      })
      // the conversation is read again within a second, which is all a wait is given unasked
      await vi.waitFor(() => expect(addressNow()).toBe('/bookings/~2.1'), { timeout: 5_000 })
      await expect.element(review).toHaveTextContent('三楼大会议室 1/2')
      await expect.element(page.getByTestId('assistant-panel')).toBeVisible()
    })

    it('asks what was made of one on its page, and is over with the last of them', async () => {
      const madeChange = vi.fn(() =>
        Effect.sync(() => {
          of.settle(1, { status: 'done', ...became(['done', 'left', 'left']) })
          return { status: 'done' }
        }),
      )
      const { of, pages } = shown({ madeChange })
      of.settle(1, became(['waiting', 'left', 'left']))
      await show(of, pages)
      await resume(of)
      // what was decided before is neither ticked nor counted any more
      await expect.element(key('预订 1 间')).toBeEnabled()
      await rowOf(1).click()
      await page.getByRole('button', { name: '改好了' }).click()
      expect(madeChange).toHaveBeenCalledWith({
        params: { id: ID, change: '1' },
        payload: { line: 1, id: 'b-9' },
      })
      await expect.element(review).toHaveTextContent('没有在核对')
      await expect.element(cards.first()).toMatchTextContent('已预订 1 个')
    })
  })

  it('goes back to its card when what its page said could not be looked into', async () => {
    const of = talk({ ...done, entries: [change(1, { ...drawn, detail: true })] })
    const checkChange = () => Effect.fail(apiError('ASSISTANT_REFUSED', { reason: 'later' }))
    await show(of, onPages({ getChange, checkChange }, '/bookings/b-1'))
    await resume(of)
    await key('在页面中核对').click()
    await expect.element(page.getByTestId('review')).toHaveTextContent('"the detail"')
    await page.getByRole('button', { name: '核对完了' }).click()
    await expect.element(page.getByText('暂时无法处理，请稍后重试')).toBeVisible()
    await expect.element(key('允许')).toBeEnabled()
    await expect.element(cards.first()).toHaveAttribute('data-status', 'pending')
  })

  it('fits a phone, whatever the name of the thing', async () => {
    const name = '市场部与产品部每周三上午在三楼东侧大会议室的例会'
    const of = talk({
      ...done,
      entries: [
        change(1, { object: booking(name) }),
        change(2, { object: booking(name, { id: 'b-2' }), status: 'done', grant: 'object' }),
      ],
    })
    await page.viewport(390, 820)
    await show(of)
    await resume(of)
    await key('更多允许方式').click()
    const menu = page.getByRole('menu')
    await expect.element(menu).toMatchTextContent(name)
    const within = (one: Element) => {
      const { left, right } = one.getBoundingClientRect()
      return left >= 0 && right <= innerWidth && one.scrollWidth <= one.clientWidth
    }
    await vi.waitFor(() => expect(within(menu.element())).toBe(true))
    await userEvent.keyboard('{Escape}')
    for (const one of cards.elements()) expect(within(one)).toBe(true)
    // the words give way, never the key beside them
    expect(within(key('收回', cards.nth(1)).element())).toBe(true)
  })

  it('gives yes and no the same room in a hand, and hangs the ways to say yes from its foot', async () => {
    const of = talk({ ...done, entries: [change(1, { object: booking('市场部例会'.repeat(9)) })] })
    await page.viewport(390, 820)
    await show(of)
    await resume(of)
    const box = (one: { element: () => Element }) => one.element().getBoundingClientRect()
    await expect.element(key('允许')).toBeVisible()
    const [no, yes, more] = [key('不允许'), key('允许'), key('更多允许方式')].map(box)
    expect(more!.right - yes!.left).toBeCloseTo(no!.width, 0)
    await key('更多允许方式').click()
    const menu = page.getByRole('menu')
    await vi.waitFor(() => {
      expect(box(menu).left).toBeGreaterThanOrEqual(box(cards.first()).left)
      expect(box(menu).right).toBeLessThanOrEqual(box(cards.first()).right)
    })
  })

  it('makes way for its page on a phone', async () => {
    const of = talk({ ...done, entries: [change(1, { ...drawn, detail: true })] })
    await page.viewport(390, 820)
    await show(of, onPages({ getChange }))
    await resume(of)
    await key('在页面中核对').click()
    await expect.element(page.getByTestId('review')).toHaveTextContent('"the detail"')
    // put away, and nothing of it is left over the page
    await expect.element(page.getByTestId('assistant-panel')).not.toBeInTheDocument()
  })
})
