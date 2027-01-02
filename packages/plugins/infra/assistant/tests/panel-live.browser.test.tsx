import { useState } from 'react'
import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type {
  AssistantCardContext,
  AssistantMaterial,
  AssistantMaterialContext,
} from '@qualy/ui-contract'
import { apiError, fakeLiveServer, type FakeLiveSocket } from '@qualy/testkit/browser'
import { updateAssistant, useAssistant } from '@qualy/web-runtime'
import Panel, { OpenAssistant } from '../src/client/Panel.tsx'
import { DEFAULT_DOCK } from '../src/client/dock.ts'
import type { Current } from '../src/view.ts'
import {
  ID,
  TURN,
  ask,
  at,
  booking,
  change,
  putAway,
  resume,
  said,
  show,
  step,
  talk,
  turn,
  wrote,
  type Talk,
} from './support/panel.tsx'

// The panel as a thing on the screen: where it stands, what its key says while
// it is away, and what is seen of a turn on the way to its end.

const button = (name: string) => page.getByRole('button', { name, exact: true })
const input = page.getByTestId('assistant-input')
const send = page.getByTestId('assistant-send')
const panel = page.getByTestId('assistant-panel')
const key = page.getByTestId('assistant-key')
const box = (one: { element: () => Element }) => one.element().getBoundingClientRect()
/** the key and the panel, over a page that is as tall as the window */
const both = (
  <div style={{ display: 'flex', height: '100dvh' }}>
    <main data-testid="page" style={{ flex: 1, minWidth: 0 }}>
      <OpenAssistant />
    </main>
    <Panel />
  </div>
)
const opens = async (of: Talk = talk(), more: Parameters<typeof show>[1] = {}) => {
  await show(of, { children: both, ...more })
  await expect.element(key).toBeVisible()
}

afterEach(async () => {
  putAway()
  document.cookie = 'qualy-assistant=; Path=/; Max-Age=0'
  await page.viewport(1280, 800)
})

describe('where it stands', () => {
  it('stands beside the page where there is room, and over the foot of it where there is not', async () => {
    await page.viewport(1500, 900)
    await opens()
    const whole = box(page.getByTestId('page')).width
    await key.click()
    // the page gives up the room, and neither lies on the other: the edge of
    // the window a page keeps free is the gap between them
    await vi.waitFor(() => expect(box(page.getByTestId('page')).width).toBeLessThan(whole))
    await vi.waitFor(() => {
      expect(box(panel).left - (box(page.getByTestId('page')).right - 16)).toBe(12)
      expect(box(panel).bottom).toBe(900)
      expect(box(panel).width).toBe(DEFAULT_DOCK.width)
    })
    // chosen, it goes over the page, and the next document knows
    await button('悬浮显示').click()
    await vi.waitFor(() => expect(box(page.getByTestId('page')).width).toBe(whole))
    await vi.waitFor(() => expect(box(panel).top).toBeGreaterThan(200))
    await vi.waitFor(() => expect(document.cookie).toContain('qualy-assistant=open.416.half'))
    // led by its head it goes where the hand goes, and never out of the window
    const from = box(panel)
    const head = panel.element().querySelector('header')!
    let now = { x: 0, y: 0 }
    const press = (type: string, x: number, y = now.y) => {
      now = { x, y }
      head.dispatchEvent(
        new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: x, clientY: y }),
      )
    }
    head.setPointerCapture = () => {}
    press('pointerdown', from.left + 200, from.top + 20)
    press('pointermove', from.left + 197)
    expect(box(panel).left).toBe(from.left)
    press('pointermove', from.left - 100, from.top - 80)
    expect(box(panel).left).toBeCloseTo(from.left - 300, 0)
    expect(box(panel).top).toBeCloseTo(from.top - 100, 0)
    // let go of by a hand that has come to a stand, it goes to the nearer corner
    await new Promise((later) => setTimeout(later, 120))
    press('pointermove', from.left - 100)
    press('pointerup', from.left - 100)
    await vi.waitFor(() => expect(box(panel).left).toBeCloseTo(from.left, 0))
    expect(box(panel).top).toBeCloseTo(from.top, 0)
    press('pointerdown', 900, from.top + 20)
    press('pointermove', -4000)
    expect(box(panel).left).toBeCloseTo(8, 0)
    press('pointerup', -4000)
    // past the middle it rests in the other one, and the next document knows
    await vi.waitFor(() => expect(box(panel).left).toBeCloseTo(32, 0))
    await vi.waitFor(() => expect(document.cookie).toContain('qualy-assistant=open.416.half.left'))
    // and nobody has to lead it there
    await button('更多').click()
    await page.getByRole('menuitem', { name: '停靠到右侧' }).click()
    await vi.waitFor(() => expect(box(panel).left).toBeCloseTo(from.left, 0))
    await button('更多').click()
    await expect.element(page.getByRole('menuitem', { name: '停靠到左侧' })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await button('并排显示').click()
    await vi.waitFor(() => expect(box(page.getByTestId('page')).width).toBeLessThan(whole))

    // too narrow for both, it lies over the foot of the page and there is nothing to choose
    await page.viewport(1024, 800)
    await vi.waitFor(() => expect(box(page.getByTestId('page')).width).toBe(1024))
    await expect.element(button('悬浮显示')).not.toBeInTheDocument()
    await expect.element(button('并排显示')).not.toBeInTheDocument()
  })

  it('is as tall before anything was said as after it, and what it warns of stays', async () => {
    await page.viewport(390, 820)
    const of = talk({ entries: [said('有哪些会议室？'), wrote('有两间。')] })
    await opens(of)
    await key.click()
    await vi.waitFor(() => expect(box(panel).top).toBe(50))
    const warns = page.getByText('AI 生成的内容可能有误，请核对重要信息')
    await expect.element(warns).toBeVisible()
    // the plus pressed twice holds the focus, and nobody is writing for that
    const plus = button('添加资料')
    await plus.click()
    await expect.element(page.getByRole('menu')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await vi.waitFor(() => expect(document.activeElement).toBe(plus.element()))
    await expect.element(warns).toBeVisible()
    expect(getComputedStyle(plus.element()).outlineColor).toBe('rgba(0, 0, 0, 0)')
    // gone to, the field stays where it is, and all that stands round it
    const field = page.getByTestId('assistant-input')
    const { top } = box(field)
    await field.click()
    await expect.element(warns).toBeVisible()
    expect(box(field).top).toBe(top)
    await resume(of)
    await expect.element(page.getByText('有两间。')).toBeVisible()
    expect(box(panel).top).toBe(50)
  })

  it('comes up from the foot of a phone, and one pull at its head puts it away', async () => {
    await page.viewport(390, 820)
    const of = talk({
      entries: [said('有哪些会议室？'), wrote('有两间。')],
      turn: turn('completed'),
    })
    await opens(of)
    await key.click()
    await expect.element(page.getByTestId('assistant-start')).toBeVisible()
    await vi.waitFor(() => {
      expect(Math.round(box(panel).bottom)).toBe(820)
      expect(box(panel).height).toBe(820 - 50)
    })
    // the keyboard is not called for, over what is to be read
    await expect.element(input).not.toHaveFocus()
    await button('AI 助手，对话历史').click()
    await vi.waitFor(() => expect(box(panel).height).toBe(820 - 50))
    await button('收起').click()
    await expect.element(panel).not.toBeInTheDocument()
    // and is where it was when it comes up again
    await key.click()
    await expect.element(page.getByTestId('assistant-history')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(panel).not.toBeInTheDocument()
  })
})

describe('its key while it is away', () => {
  it('says how things stand until it is opened, and leaves nothing over the page', async () => {
    const of = talk({ turn: turn('running') })
    await opens(of)
    await resume(of)
    await expect.element(key).not.toHaveAttribute('data-state')
    await key.click()
    await expect.element(key).toHaveAccessibleName('AI 助手，正在处理')
    of.go({ turn: turn('completed'), entries: [change(1), change(2)] })
    await expect.element(key).toHaveAccessibleName('AI 助手，2 项待确认')
    await expect.element(key).toHaveAttribute('data-state', 'waiting')
    // the page is as it was: there is a key, and nothing else
    expect(
      document.elementFromPoint(640, 780)?.closest('[data-testid="page"], body'),
    ).not.toBeNull()
  })

  it('has the answer waiting behind it until that was seen, and says so when there is none', async () => {
    const of = talk({ entries: [said('有哪些会议室？')], turn: turn('running') })
    await opens(of)
    await resume(of)
    await key.click()
    of.go({ entries: [said('有哪些会议室？'), wrote('有两间。')], turn: turn('completed') })
    await expect.element(key).toHaveAccessibleName('AI 助手，已完成')
    await key.click()
    await expect.element(page.getByText('有两间。')).toBeVisible()
    await key.click()
    await expect.element(key).toHaveAccessibleName('AI 助手')
  })

  it.each([
    ['completed', null, 'AI 助手已完成'],
    ['interrupted', 'failed', 'AI 助手未能完成'],
  ] as const)('says in passing what came of it, in a hand: %s', async (status, broken, words) => {
    await page.viewport(390, 820)
    const of = talk({ entries: [said('有哪些会议室？')], turn: turn('running') })
    await opens(of)
    await resume(of)
    await button('收起').click()
    await expect.element(key).toHaveAttribute('data-state', 'running')
    of.go({ entries: [...of.now().entries!, wrote('有两间。')], turn: turn(status, { broken }) })
    await expect.element(page.getByText(words)).toBeVisible()
    // it leads there, and is said once
    await button('查看').click()
    await expect.element(page.getByText('有两间。')).toBeVisible()
    await button('收起').click()
    await new Promise((later) => setTimeout(later, 400))
    await expect.element(page.getByText(words)).not.toBeInTheDocument()
  })
})

describe('what somebody left open', () => {
  const Left = () => <output data-testid="left">{useAssistant().open ? 'open' : 'closed'}</output>
  it.each([
    // nobody knows yet whether there is an assistant: nothing of it is forgotten
    ['stays so over an answer that never came', { _tag: 'SERVICE_UNAVAILABLE' }, 'open'],
    [
      'is closed once the server says there is none',
      { _tag: 'ACCESS_DENIED', reason: 'permission not held' },
      'closed',
    ],
  ])('%s', async (_, failure, left) => {
    await page.viewport(1500, 900)
    document.cookie = 'qualy-assistant=open.416; Path=/'
    const notice = vi.fn(() => Effect.fail(failure as never))
    updateAssistant({ open: true })
    await show(talk(), {
      llmFeatures: { notice },
      children: (
        <>
          <Panel />
          <Left />
        </>
      ),
    })
    await vi.waitFor(() => expect(notice).toHaveBeenCalled())
    await new Promise((later) => setTimeout(later, 200))
    await expect.element(page.getByTestId('left')).toHaveTextContent(left)
    expect(document.cookie).toContain('qualy-assistant=open.416')
  })
})

describe('a turn on its way', () => {
  it('says what it is at in one line that changes where it stands', async () => {
    const of = talk({ entries: [said('有哪些会议室？')], turn: turn('running') })
    await show(of)
    await resume(of)
    const now = page.getByTestId('assistant-current')
    await expect.element(now).toHaveTextContent('正在处理')
    const { top } = box(now)
    of.go({ turn: turn('running', { current: at('正在查找', { by: '周三空闲的会议室' }) }) })
    await expect.element(now).toHaveTextContent('正在查找周三空闲的会议室')
    expect(box(now).top).toBe(top)
    of.go({
      entries: [
        said('有哪些会议室？'),
        step('查找', { by: '周三空闲的会议室', outcome: '找到 2 间' }),
      ],
      turn: turn('running'),
    })
    // it has become a line of what was done, in the same place
    const done = page.getByTestId('assistant-step')
    await expect.element(done).toHaveTextContent('查找周三空闲的会议室找到 2 间')
    expect(Math.abs(box(done).top - top)).toBeLessThan(2)
  })

  it('lists what it drafts as it is written, with nothing to decide yet', async () => {
    const of = talk({ entries: [said('订三间会议室')], turn: turn('running') })
    await show(of)
    await resume(of)
    const writing = (names: readonly string[], written = false) =>
      turn('running', {
        current: at('正在准备预订', { operation: '预订会议室', names: [...names], written }),
      })
    of.go({ turn: writing(['二楼小会议室']) })
    const card = page.getByTestId('assistant-forming')
    await expect.element(card).toHaveTextContent('预订会议室正在写二楼小会议室正在写')
    of.go({ turn: writing(['二楼小会议室', '三楼大会议室']) })
    await expect.element(card).toMatchTextContent('二楼小会议室已写好三楼大会议室正在写')
    await expect.element(card.getByRole('button')).not.toBeInTheDocument()
    of.go({ turn: writing(['二楼小会议室', '三楼大会议室'], true) })
    await expect
      .element(card)
      .toHaveTextContent('预订会议室正在核对二楼小会议室已写好三楼大会议室已写好')
  })

  it('has the plugin of a change draw the text it writes, and draws it plainly without one', async () => {
    const of = talk({ entries: [said('写一份通知')], turn: turn('running') })
    const Notice = ({ context: { part, card } }: { context: AssistantCardContext }) =>
      part === 'forming' ? <mark>{String(card)}</mark> : null
    await show(of, {
      manifest: { slots: { 'assistant/card': [{ id: 'rooms/card', order: 10 }] } },
      registry: { slots: { 'assistant/card': { 'rooms/card': Notice as never } } },
    })
    await resume(of)
    const writing = (text: string, component: 'rooms/card' | null) =>
      turn('running', { current: at('正在写通知', { text, component, written: false }) })
    of.go({ turn: writing('各位同事：', null) })
    const card = page.getByTestId('assistant-forming')
    await expect.element(card.getByText('各位同事：')).toBeVisible()
    of.go({ turn: writing('各位同事：周三', 'rooms/card') })
    await expect.element(card.getByRole('mark')).toHaveTextContent('各位同事：周三')
  })

  it('folds a long run of steps once it is over', async () => {
    const steps = Array.from({ length: 7 }, (_, i) =>
      step(`查看 ${String(i + 1)} 楼`, { object: booking(`${String(i + 1)} 楼`, { id: null }) }),
    )
    const of = talk({ entries: [said('都看看'), ...steps], turn: turn('running') })
    await show(of)
    await resume(of)
    const lines = page.getByTestId('assistant-step')
    await expect.poll(() => lines.elements().length).toBe(7)
    of.go({ entries: [said('都看看'), ...steps, wrote('都空着。')], turn: turn('completed') })
    await expect.element(button('查看 1 楼等 7 项')).toBeVisible()
    expect(lines.elements()).toHaveLength(0)
    await button('查看 1 楼等 7 项').click()
    await expect.poll(() => lines.elements().length).toBe(7)
  })

  it('leaves a run of steps open that says something went wrong', async () => {
    const steps = Array.from({ length: 7 }, (_, i) =>
      step(`查看 ${String(i + 1)} 楼`, i === 5 ? { state: 'failed', outcome: '未能使用' } : {}),
    )
    const of = talk({ entries: [said('都看看'), ...steps], turn: turn('completed') })
    await show(of)
    await resume(of)
    await expect
      .element(page.getByTestId('assistant-step').nth(5))
      .toHaveTextContent('查看 6 楼未能使用')
    expect(page.getByTestId('assistant-step').elements()).toHaveLength(7)
  })

  it('stands what was sent at the head, and goes along with the answer once it reaches the foot', async () => {
    const lines = Array.from({ length: 30 }, (_, i) => wrote(`第 ${String(i + 1)} 段说明`))
    const before = [said('先说说规定'), ...lines]
    const of = talk({ entries: before, turn: turn('completed') })
    const sendMessage = vi.fn(() =>
      Effect.sync(() => {
        of.go({
          entries: [...before, said('再说说例外')],
          turn: turn('running', { writing: '例' }),
        })
        return { id: ID }
      }),
    )
    await show(of, { assistant: { sendMessage } })
    await resume(of)
    await input.fill('再说说例外')
    await userEvent.keyboard('{Enter}')
    const thread = page.getByTestId('assistant-thread')
    const words = page.getByText('再说说例外', { exact: true })
    await vi.waitFor(() => expect(box(words).top - box(thread).top).toBeLessThan(60), {
      timeout: 3000,
    })
    const from = thread.element().scrollTop
    /** how much of what is written stands under the foot */
    const under = () =>
      thread.element().querySelector('[data-said]')!.parentElement!.getBoundingClientRect().bottom -
      box(thread).bottom
    const long = '例外有很多。'.repeat(160)
    of.go({ turn: turn('running', { writing: long }) })
    await vi.waitFor(() => expect(thread.element().scrollTop).toBeGreaterThan(from + 200), {
      timeout: 5000,
    })
    expect(under()).toBeLessThan(40)
    await expect.element(page.getByTestId('assistant-latest')).not.toBeInTheDocument()
    of.go({ entries: [...before, said('再说说例外'), wrote(long)], turn: turn('completed') })
    // the same words, whole: they are not written a second time
    await expect.element(page.getByTestId('assistant-writing')).not.toBeInTheDocument()
    await vi.waitFor(() => expect(under()).toBeLessThan(40))
  })
})

describe('what goes with a message', () => {
  it('is sent with the page it was written on, unless the reader leaves that out', async () => {
    const of = talk()
    let arrive = () => {}
    const sendMessage = vi.fn((_: { payload: Record<string, unknown> }) =>
      Effect.promise(
        () =>
          new Promise<{ id: string }>((done) => {
            arrive = () => done({ id: ID })
          }),
      ),
    )
    await show(of, {
      assistant: { sendMessage },
      route: '/bookings/b-1',
      path: '/bookings/:bookingId',
      manifest: {
        pages: [
          {
            id: 'rooms/booking',
            path: '/bookings/:bookingId',
            layout: 'app-shell/v1',
            ...{ object: { type: 'booking', param: 'bookingId' } },
          },
        ],
      },
    })
    await resume(of)
    const about = page.getByTestId('assistant-about')
    await expect.element(about).toHaveTextContent('周三例会')
    await input.fill('改到周四')
    await send.click()
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledOnce())
    expect(sendMessage.mock.calls[0]![0].payload).toMatchObject({
      text: '改到周四',
      page: { id: 'rooms/booking', params: { bookingId: 'b-1' } },
    })
    // what was open is said over their words
    await expect
      .element(page.getByTestId('assistant-thread'))
      .toMatchTextContent('周三例会改到周四')
    of.go({ entries: [said('改到周四')], turn: turn('completed') })
    arrive()
    await about.getByRole('button').click()
    await expect.element(about).not.toBeInTheDocument()
    await input.fill('另外')
    await expect.element(send).toBeEnabled()
    await send.click()
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(2))
    expect(sendMessage.mock.calls[1]![0].payload).not.toHaveProperty('page')
  })

  it('is what the suggestion asks for in full, though its name is short', async () => {
    const sendMessage = vi.fn((_: { payload: Record<string, unknown> }) =>
      Effect.succeed({ id: ID }),
    )
    await show(talk(), {
      here: { asks: [ask('核对时间', { says: '请核对这次预订的时间，看有没有冲突。' })] },
      assistant: { sendMessage },
    })
    updateAssistant({ open: true })
    await page.getByTestId('assistant-starter').click()
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledOnce())
    expect(sendMessage.mock.calls[0]![0].payload).toMatchObject({
      text: '请核对这次预订的时间，看有没有冲突。',
    })
  })
})

describe('a conversation that is gone', () => {
  it('gives way to a new one, with what was typed still there', async () => {
    const of = talk({ entries: [said('你好'), wrote('您好。')] })
    let there = true
    const getConversation = vi.fn(() =>
      there
        ? Effect.succeed(of.now())
        : Effect.fail(apiError('ASSISTANT_REFUSED', { reason: 'missing' })),
    )
    await show(of, { assistant: { getConversation } })
    there = false
    await resume(of)
    await expect.element(page.getByTestId('assistant-start')).toBeVisible()
    await expect.element(page.getByText('对话未能加载')).not.toBeInTheDocument()
  })
})

describe('a line that breaks while something is sent', () => {
  const lost = { _tag: 'HttpClientError', reason: { _tag: 'TransportError' } }
  const write = async (words: string) => {
    await input.fill(words)
    await send.click()
  }

  it('gives the words back, and takes the same ones for the same press', async () => {
    const of = talk({ entries: [said('你好'), wrote('您好。')] })
    const keys: string[] = []
    let answers = false
    const sendMessage = vi.fn(({ payload }: { payload: { text: string; key: string } }) => {
      keys.push(payload.key)
      if (!answers) return Effect.fail(lost)
      return Effect.sync(() => {
        of.go({
          entries: [...of.now().entries!, said(payload.text), wrote('有两间。')],
        })
        return { id: ID }
      })
    })
    await show(of, { assistant: { sendMessage } })
    await resume(of)
    await write('有哪些会议室？')
    await expect.poll(() => keys.length).toBe(1)
    // nothing goes on, and what was written is there to be sent once more
    await expect.element(input).toHaveValue('有哪些会议室？')
    await expect.element(send).toBeEnabled()
    await expect.element(page.getByText('正在处理')).not.toBeInTheDocument()

    answers = true
    await send.click()
    await expect.element(page.getByText('有两间。')).toBeVisible()
    expect(keys[1]).toBe(keys[0])
    await expect.element(input).toHaveValue('')
    // and other words are another press
    await write('坐得下十个人吗？')
    await expect.poll(() => keys.length).toBe(3)
    expect(keys[2]).not.toBe(keys[0])
  })

  it('says so where the conversation has moved on in another window', async () => {
    const of = talk({ entries: [said('你好'), wrote('您好。')] })
    const sendMessage = vi.fn(() =>
      Effect.suspend(() => {
        of.go({ entries: [...of.now().entries!, said('有哪些会议室？'), wrote('有两间。')] })
        return Effect.fail(apiError('ASSISTANT_REFUSED', { reason: 'conflict' }))
      }),
    )
    await show(of, { assistant: { sendMessage } })
    await resume(of)
    await write('坐得下十个人吗？')
    await expect.element(page.getByText('对话已在其他窗口中更新，请查看后重新发送')).toBeVisible()
    // what was said there is here by now, and what was to be sent is still in the input
    await expect.element(page.getByText('有两间。')).toBeVisible()
    await expect.element(input).toHaveValue('坐得下十个人吗？')
    await expect.element(send).toBeEnabled()
  })

  it('is over with it where only the answer was lost', async () => {
    const of = talk({ entries: [said('你好'), wrote('您好。')] })
    let arrived = false
    const sendMessage = vi.fn(({ payload }: { payload: { text: string } }) => {
      // the server has it already: the same press adds nothing
      if (arrived) return Effect.succeed({ id: ID })
      arrived = true
      return Effect.suspend(() => {
        of.go({
          entries: [...of.now().entries!, said(payload.text), wrote('有两间。')],
        })
        return Effect.fail(lost)
      })
    })
    await show(of, { assistant: { sendMessage } })
    await resume(of)
    await write('有哪些会议室？')
    await expect.element(page.getByText('有两间。')).toBeVisible()
    await expect.element(input).toHaveValue('有哪些会议室？')
    await send.click()
    await expect.poll(() => sendMessage.mock.calls.length).toBe(2)
    await expect.element(page.getByText('正在处理')).not.toBeInTheDocument()
    await expect.element(input).toBeEnabled()
    await input.fill('坐得下十个人吗？')
    await expect.element(send).toBeEnabled()
  })
})

describe('a conversation that takes a moment to come', () => {
  it('has a place held for it, and none once it is there', async () => {
    const of = talk({ entries: [said('有哪些会议室？'), wrote('有两间。')] })
    let come = () => undefined as void
    const here = new Promise<void>((resolve) => {
      come = resolve
    })
    await show(of, {
      assistant: {
        getConversation: (asked: Parameters<typeof of.read>[0]) =>
          Effect.andThen(
            Effect.promise(() => here),
            of.read(asked),
          ),
      },
    })
    await resume(of)
    const coming = page.getByTestId('assistant-coming')
    await expect.element(coming).toBeVisible()
    // the list it was chosen from has its name already
    const { title } = of.now().conversation
    await expect.element(panel.getByRole('heading', { name: title, exact: true })).toBeVisible()
    come()
    await expect.element(page.getByText('有两间。')).toBeVisible()
    await expect.element(coming).not.toBeInTheDocument()
  })
})

describe('links in a reply that is being written', () => {
  it('look like links from the start where they will be, and nowhere else', async () => {
    const text = '请打开[我的预订](page:rooms/list)，或见[会议室管理](page:rooms/admin)。'
    const asked = said('在哪里看？')
    const of = talk({ entries: [asked], turn: turn('running', { writing: text }) })
    await show(of, {
      manifest: {
        pages: [{ id: 'rooms/list', path: '/bookings', layout: 'app-shell/v1' }],
      },
    })
    await resume(of)
    const line = (words: string) => {
      const said = page.getByText(words, { exact: false }).elements().at(-1)!
      return getComputedStyle(said).textDecorationLine
    }
    const writing = page.getByTestId('assistant-writing')
    await expect.element(writing).toMatchTextContent('会议室管理。')
    expect([line('我的预订'), line('会议室管理')]).toEqual(['underline', 'none'])
    of.go({
      entries: [
        asked,
        wrote(
          text,
          [],
          [{ address: 'page:rooms/list', page: 'rooms/list', params: {}, object: null }],
        ),
      ],
      turn: turn('completed'),
    })
    await expect.element(page.getByTestId('assistant-link')).toHaveAttribute('href', '/bookings')
    expect([line('我的预订'), line('会议室管理')]).toEqual(['underline', 'none'])
  })
})

describe('words that are heard as they are written', () => {
  const running = () =>
    talk({ entries: [said('有哪些会议室？')], turn: turn('running', { writing: null }) })
  const doing = (label: string): Current => ({
    label,
    object: null,
    by: null,
    operation: null,
    component: null,
    icon: 'box',
    names: [],
    text: null,
    written: false,
  })
  /** the server's half of the connection, for as long as a case holds it */
  const server = () => {
    const line: { socket?: FakeLiveSocket } = {}
    const live = fakeLiveServer((socket) => {
      line.socket = socket
      socket.accept()
      socket.sendRaw(JSON.stringify({ kind: 'sync', revision: 0, writing: null, current: null }))
    })
    const say = (word: object) => line.socket!.sendRaw(JSON.stringify(word))
    return { live, line, say }
  }
  const writing = page.getByTestId('assistant-writing')

  it('stand there as they come, and the conversation is read when something is written down', async () => {
    const of = running()
    const { live, line, say } = server()
    const getConversation = vi.fn(of.read)
    await show(of, { live, assistant: { getConversation } })
    await resume(of)
    await vi.waitFor(() => expect(line.socket?.open).toBe(true))
    expect(line.socket!.url.pathname).toBe(`/api/assistant/conversations/${ID}/words`)
    expect(line.socket!.url.searchParams.get('turn')).toBe(TURN)
    expect(line.socket!.url.searchParams.get('locale')).toBe('zh-CN')
    expect(line.socket!.protocols).toEqual(['qualy.words.1'])

    say({ kind: 'step', current: doing('正在查找会议室') })
    await expect.element(page.getByTestId('assistant-current')).toHaveTextContent('正在查找会议室')
    say({ kind: 'step', current: null })
    say({ kind: 'words', at: 0, text: '有两间空着，' })
    say({ kind: 'words', at: 6, text: '都可以坐十个人。' })
    await expect.element(writing).toHaveTextContent('有两间空着，都可以坐十个人。')
    // it was heard, and nobody asked for the conversation meanwhile
    const reads = getConversation.mock.calls.length
    await new Promise((later) => setTimeout(later, 1_200))
    expect(getConversation).toHaveBeenCalledTimes(reads)

    // written down and over: it stands in the conversation, and is not gone in between
    let gone = false
    const watch = new MutationObserver(() => {
      gone ||= !page
        .getByTestId('assistant-thread')
        .element()
        .textContent.includes('有两间空着，都可以坐十个人。')
    })
    watch.observe(page.getByTestId('assistant-thread').element(), {
      subtree: true,
      childList: true,
      characterData: true,
    })
    of.go({
      entries: [...of.now().entries!, wrote('有两间空着，都可以坐十个人。')],
      turn: turn('completed'),
    })
    say({ kind: 'changed' })
    say({ kind: 'words', at: 0, text: '' })
    line.socket!.close(4001, 'over')
    await expect.element(writing).not.toBeInTheDocument()
    await expect
      .element(page.getByTestId('assistant-thread'))
      .toMatchTextContent('有两间空着，都可以坐十个人。')
    watch.disconnect()
    expect(gone).toBe(false)
    expect(getConversation.mock.calls.length).toBeLessThanOrEqual(reads + 1)
  })

  it('are read again and again where there is no connection, or none any more', async () => {
    const of = running()
    const { live, line, say } = server()
    await show(of, { live })
    await resume(of)
    await vi.waitFor(() => expect(line.socket?.open).toBe(true))
    say({ kind: 'words', at: 0, text: '有两间空着，' })
    await expect.element(writing).toHaveTextContent('有两间空着，')
    // the rest of it comes the other way
    of.go({ turn: turn('running', { writing: '有两间空着，都可以坐十个人。' }) })
    line.socket!.close(1006)
    await expect.element(writing).toHaveTextContent('有两间空着，都可以坐十个人。')
    of.go({ entries: [...of.now().entries!, wrote('都订好了。')], turn: turn('completed') })
    await expect.element(page.getByText('都订好了。')).toBeVisible()
  })
})

describe('what of the product goes along', () => {
  /** a window of a plugin's: two rules, and a key that takes what is chosen */
  const Rules = ({
    context: { open, held, act, onTake, onClose },
  }: {
    context: AssistantMaterialContext
  }) => {
    const [chosen, choose] = useState<readonly AssistantMaterial[]>(held)
    return (
      open && (
        <div role="dialog" aria-label="会议室公约">
          {['安静', '钥匙'].map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => choose([...chosen, { id: name, name }])}
            >
              {name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              onTake(chosen)
              onClose()
            }}
          >
            {act ?? '添加'}
          </button>
        </div>
      )
    )
  }
  const drawn = {
    manifest: { slots: { 'assistant/material': [{ id: 'rooms/rules', order: 10 }] } },
    registry: { slots: { 'assistant/material': { 'rooms/rules': Rules as never } } },
  }
  const chooser = page.getByRole('dialog', { name: '会议室公约' })
  const inside = (name: string) => chooser.getByRole('button', { name, exact: true })

  it('is chosen in the window of its plugin, and taken out again like a file', async () => {
    const sendMessage = vi.fn((_: { payload: Record<string, unknown> }) =>
      Effect.succeed({ id: ID }),
    )
    await show(talk(), { ...drawn, assistant: { sendMessage } })
    updateAssistant({ open: true })
    const choose = async () => {
      await button('添加资料').click()
      await page.getByRole('menuitem', { name: '会议室公约' }).click()
    }
    await choose()
    await inside('安静').click()
    await inside('钥匙').click()
    await inside('添加').click()
    await expect.element(chooser).not.toBeInTheDocument()
    const chips = page.getByTestId('assistant-chip')
    await expect.element(chips.nth(1)).toHaveTextContent('钥匙')
    await chips.nth(0).getByRole('button', { name: '移除安静' }).click()
    // opened again, it begins with what goes along by then
    await choose()
    await inside('添加').click()
    await expect.poll(() => chips.elements().length).toBe(1)
    // it can be sent without a word
    await send.click()
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledOnce())
    expect(sendMessage.mock.calls[0]![0].payload).toMatchObject({
      text: '',
      materials: [{ from: 'rooms/rules', id: '钥匙' }],
    })
    await expect.element(chips).not.toBeInTheDocument()
  })

  it('is what a suggestion begins with, whose key sends it', async () => {
    const sendMessage = vi.fn((_: { payload: Record<string, unknown> }) =>
      Effect.succeed({ id: ID }),
    )
    const begins = ask('按公约检查', {
      says: '请按所附公约检查本周的预订。',
      material: { from: 'rooms/rules', act: '开始检查' },
    })
    await show(talk(), { ...drawn, here: { asks: [begins] }, assistant: { sendMessage } })
    updateAssistant({ open: true })
    await page.getByTestId('assistant-starter').click()
    expect(sendMessage).not.toHaveBeenCalled()
    await inside('安静').click()
    await inside('开始检查').click()
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledOnce())
    expect(sendMessage.mock.calls[0]![0].payload).toMatchObject({
      text: '请按所附公约检查本周的预订。',
      materials: [{ from: 'rooms/rules', id: '安静' }],
    })
  })

  it('is not offered to a reader who does not have its window', async () => {
    const begins = ask('按公约检查', { material: { from: 'rooms/rules', act: '开始检查' } })
    await show(talk(), { here: { asks: [begins, ask('看看我这周的预订')] } })
    updateAssistant({ open: true })
    await expect
      .element(page.getByTestId('assistant-starter'))
      .toHaveTextContent('看看我这周的预订')
    await button('添加资料').click()
    await expect.element(page.getByRole('menuitem', { name: '文件' })).toBeVisible()
    await expect.element(page.getByRole('menuitem', { name: '会议室公约' })).not.toBeInTheDocument()
  })

  it('leads to where it stands once it was sent, and a file is saved again', async () => {
    const of = talk({
      entries: [
        {
          ...said('按公约检查', ['名单.txt']),
          files: [
            { name: '名单.txt', icon: null, object: null, kept: null },
            {
              name: '安静',
              icon: 'scroll-text',
              object: booking('公约', { id: 'b-1' }),
              kept: null,
            },
          ],
        },
      ],
      turn: turn('completed'),
    })
    await show(of, {
      manifest: {
        pages: [
          {
            id: 'rooms/booking',
            path: '/bookings/:bookingId',
            layout: 'app-shell/v1',
            ...{ object: { type: 'booking', param: 'bookingId' } },
          },
        ],
      },
    })
    await resume(of)
    await expect
      .element(page.getByRole('link', { name: '安静' }))
      .toHaveAttribute('href', '/bookings/b-1')
    await expect.element(page.getByRole('button', { name: /名单\.txt/ })).toBeVisible()
  })
})

describe('a conversation that stopped short', () => {
  it('is asked once more from where it stands, without saying it again', async () => {
    const of = talk({
      entries: [said('有哪些会议室？')],
      turn: turn('interrupted', { broken: 'failed' }),
    })
    const retryTurn = vi.fn(() =>
      Effect.sync(() => {
        of.go({ entries: [said('有哪些会议室？'), wrote('有两间。')], turn: turn('completed') })
        return { id: ID }
      }),
    )
    await show(of, { assistant: { retryTurn } })
    await resume(of)
    await button('重试').click()
    await expect.element(page.getByText('有两间。')).toBeVisible()
    expect(retryTurn).toHaveBeenCalledWith({
      params: { id: ID },
      payload: { revision: 1, key: expect.any(String) },
    })
    await expect.element(page.getByTestId('assistant-broken')).not.toBeInTheDocument()
    expect(page.getByText('有哪些会议室？', { exact: true }).elements()).toHaveLength(1)
  })

  it('goes on in a new one when it takes in no more, with what it came to still to be read', async () => {
    const of = talk({
      entries: [said('都查一遍'), wrote('查到两间，其余的没有查完。')],
      turn: turn('completed', { broken: 'full' }),
    })
    const createConversation = vi.fn(() => Effect.succeed({ id: ID }))
    await show(of, { assistant: { createConversation } })
    await resume(of)
    await expect.element(page.getByText('查到两间，其余的没有查完。')).toBeVisible()
    await expect
      .element(page.getByTestId('assistant-full'))
      .toMatchTextContent('本次对话已达长度上限')
    await button('在新对话中继续').click()
    await vi.waitFor(() =>
      expect(createConversation).toHaveBeenCalledWith({ payload: { carryFrom: ID } }),
    )
  })
})

describe('the conversations there were', () => {
  it('stand by the day they were last in, with what waits, and are searched', async () => {
    const day = 86_400_000
    const one = (title: string, ago: number, more: object = {}) => ({
      id: `0193a9e2-7c4b-7d10-8f3e-${String(ago).padStart(12, '0')}`,
      title,
      titleSource: 'model',
      lastActiveAt: new Date(Date.now() - ago * day).toISOString(),
      revision: 1,
      waits: 0,
      ...more,
    })
    const removeConversation = vi.fn(() => Effect.succeed({ id: ID }))
    await show(talk(), {
      assistant: {
        listConversations: ({ query }: { query: { q?: string } }) =>
          Effect.succeed({
            items: [
              one('订会议室', 0, { waits: 2 }),
              one('改时间', 1),
              one('查空闲时间', 5),
              one('退掉预订', 40),
            ].filter(({ title }) => title.includes(query.q ?? '')),
            nextCursor: null,
          }),
        removeConversation,
      },
    })
    updateAssistant({ open: true })
    await button('AI 助手，对话历史').click()
    const list = page.getByTestId('assistant-history')
    await expect.element(list).toMatchTextContent('今天订会议室2 项待确认')
    await expect.element(list).toMatchTextContent('昨天改时间')
    await expect.element(list).toMatchTextContent('最近 7 天查空闲时间')
    await expect.element(list).toMatchTextContent('更早退掉预订')
    // it hangs from the title, over the conversation that stays where it is
    await expect.element(page.getByRole('textbox', { name: '输入问题或要求' })).toBeInTheDocument()
    const seek = page.getByRole('searchbox', { name: '搜索对话' })
    await seek.fill('预订')
    await expect.element(list).not.toMatchTextContent('改时间')
    await expect.element(list).toMatchTextContent('退掉预订')
    await seek.fill('没有这样的')
    await expect.element(list).toMatchTextContent('没有找到相关对话')
    await seek.fill('')
    await button('删除“改时间”').click()
    await page.getByRole('alertdialog').getByRole('button', { name: '删除对话' }).click()
    await vi.waitFor(() => expect(removeConversation).toHaveBeenCalledOnce())
  })
})
