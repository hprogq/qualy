import { useState } from 'react'
import { Effect } from 'effect'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { registerUploadDriver } from '@qualy/plugin-storage/client'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { openAssistant, updateAssistant } from '@qualy/web-runtime'
import { useAsk } from '../src/client/ask.ts'
import Panel, { OpenAssistant } from '../src/client/Panel.tsx'
import type { Entry } from '../src/view.ts'
import {
  at,
  ID,
  booking,
  putAway,
  resume,
  rooms,
  said,
  show,
  step,
  talk,
  turn,
  wrote,
} from './support/panel.tsx'

// The panel over a server that answers as scripted: how a conversation begins
// and goes on, and what stands of it when the page around it changes.

const button = (name: string) => page.getByRole('button', { name, exact: true })
const input = page.getByTestId('assistant-input')
const send = page.getByTestId('assistant-send')
const asks = (...questions: readonly [string, string, readonly string[]][]) => ({
  kind: 'questions' as const,
  questions: questions.map(([callId, question, options]) => ({ callId, question, options })),
})

/** the panel drawn again, as a move to a page in another shell does it */
function Shells({ children }: { children: React.ReactNode }) {
  const [shell, move] = useState(0)
  return (
    <div key={shell}>
      <button type="button" onClick={() => move((n) => n + 1)}>
        换个布局
      </button>
      {children}
    </div>
  )
}

afterEach(async () => {
  putAway()
  await page.viewport(1280, 800)
})

describe('a reply that is being written', () => {
  it('is read along where it will stand, and is there once when it is whole', async () => {
    const of = talk({
      entries: [said('有哪些会议室？')],
      turn: turn('running', { writing: '有**两间**空着' }),
    })
    await show(of)
    await resume(of)
    const writing = page.getByTestId('assistant-writing')
    await expect.element(writing).toMatchTextContent('有两间空着')
    // it is its own sign that the assistant is at work
    await expect.element(page.getByTestId('assistant-current')).not.toBeInTheDocument()
    // what it goes on to do is said under what it wrote before
    of.go({
      turn: turn('running', {
        writing: '有**两间**空着',
        current: at('正在准备预订', { written: false }),
      }),
    })
    await expect.element(page.getByTestId('assistant-current')).toMatchTextContent('正在准备预订')
    await expect.element(writing).toBeInTheDocument()
    of.go({ turn: turn('running', { writing: '有**两间**空着，都可以坐十个人' }) })
    await expect.element(writing).toMatchTextContent('有两间空着，都可以坐十个人')
    of.go({
      entries: [said('有哪些会议室？'), wrote('有**两间**空着，都可以坐十个人。')],
      turn: turn('completed'),
    })
    await expect.element(writing).not.toBeInTheDocument()
    expect(page.getByText('有两间空着，都可以坐十个人。').elements()).toHaveLength(1)
  })
})

describe('a reply that names what it rests on', () => {
  it('shows it where it is named, and leaves every other name a word', async () => {
    const of = talk({
      entries: [
        said('能改到周五吗？'),
        wrote(
          '按照**二楼小会议室的预订**，可以。`二楼小会议室的预订`是名称，大厅的预订没有查到。',
          [
            {
              name: '二楼小会议室的预订',
              text: '周四，**3** 人参加',
              object: { ...booking('二楼小会议室'), id: 'b-1' },
            },
          ],
        ),
      ],
      turn: turn('completed'),
    })
    await show(of)
    await resume(of)
    const cite = page.getByRole('button', { name: '二楼小会议室的预订' })
    // in code a name is a part of the code
    expect(cite.elements()).toHaveLength(1)
    await cite.click()
    const source = page.getByRole('dialog', { name: '二楼小会议室的预订' })
    await expect.element(source.getByText('周四，3 人参加')).toBeVisible()
    await expect.element(source.getByTestId('assistant-object')).toMatchTextContent('二楼小会议室')
    // the conversation may be read again meanwhile, and what is open stays so
    of.go({ turn: turn('completed') })
    await new Promise((done) => setTimeout(done, 400))
    await expect.element(source).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(source).not.toBeInTheDocument()
    await expect.element(cite).toHaveFocus()
  })
})

describe('docked assistant', () => {
  it('takes note of the terms, sends a request with all that goes with it, and answers what it is asked', async () => {
    const of = talk()
    const request = '把周三的例会挪到上午，参加的人不变，地点照旧。'
    const object = { type: 'booking', id: 'b-1', name: '周三例会', version: '3' }
    let seen = false
    const start = vi.fn(() =>
      Effect.sync(() => {
        seen = true
        return {}
      }),
    )
    const upload = vi.fn(async () => {})
    // gone however this ends: another try registers a driver of its own
    onTestFinished(registerUploadDriver({ driver: 'test-text', upload }))
    const sendMessage = vi.fn(() =>
      Effect.sync(() => {
        of.go({
          entries: [said(request, ['参会名单.txt'])],
          turn: turn('running', { current: at('正在查看空闲时间') }),
        })
        return { id: ID }
      }),
    )
    const answerQuestions = vi.fn(() =>
      Effect.sync(() => {
        const found = step('查看空闲时间', { outcome: '没有空闲' })
        const refused = step('预订会议室', {
          state: 'failed',
          outcome: '时间冲突',
          object: booking('例会', { id: null, version: null }),
        })
        of.go({
          waiting: null,
          turn: turn('completed'),
          entries: [
            ...of.now().entries!,
            {
              kind: 'answers',
              id: 'answers',
              pairs: [
                { question: '挪到几点？', answer: '十点' },
                { question: '会议室有人怎么办？', answer: '换一间\n要有投影' },
              ],
            },
            found,
            refused,
            { ...refused, id: 'again' },
            wrote('十点没有合适的会议室。'),
          ],
        })
        return { id: ID }
      }),
    )
    await show(of, {
      assistant: {
        prepareText: () =>
          Effect.succeed({ reservationId: ID, grant: { driver: 'test-text', payload: {} } }),
        completeText: () => Effect.succeed({ id: ID }),
        sendMessage,
        answerQuestions,
      },
      llmFeatures: {
        notice: () =>
          Effect.sync(() => ({
            seen,
            tips: [{ title: 'Tip', body: 'See the annex.', link: 'the annex' }],
            digest: 'v',
          })),
        deployment: () =>
          Effect.succeed({
            title: 'Annex',
            body: '| a | b |\n| --- | --- |\n| Provider | Somebody |',
          }),
        start,
      },
      children: (
        <>
          <OpenAssistant />
          <Panel />
        </>
      ),
    })
    await button('AI 助手').click()
    await expect.element(page.getByTestId('assistant-notice')).toBeVisible()
    await button('the annex').click()
    await expect
      .element(page.getByTestId('assistant-deployment').getByText('Somebody'))
      .toBeVisible()
    await page.getByRole('dialog').getByRole('button').click()
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    await button('开始使用').click()
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { code: 'assistant.conversation', digest: 'v' } }),
    )
    // greeted by name, and told what there is to be had here
    await expect.element(page.getByRole('heading', { name: '你好，林知远' })).toBeVisible()
    await expect
      .element(page.getByText('我是 Qualy 助手，可以帮你查看和预订会议室。'))
      .toBeVisible()

    openAssistant(request, [object])
    await expect.element(input).toHaveValue(request)
    const files = new DataTransfer()
    files.items.add(new File(['test material'], '参会名单.txt', { type: 'text/plain' }))
    const chooser = document.querySelector<HTMLInputElement>('input[type="file"]')!
    chooser.files = files.files
    chooser.dispatchEvent(new Event('change', { bubbles: true }))
    await expect.element(page.getByText('参会名单.txt')).toBeVisible()
    await page.viewport(390, 820)
    await send.click()
    await expect.element(page.getByText(request, { exact: true })).toBeVisible()
    await expect
      .element(page.getByTestId('assistant-current'))
      .toHaveTextContent('正在查看空闲时间')
    expect(upload).toHaveBeenCalledOnce()
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        params: { id: ID },
        payload: expect.objectContaining({
          references: [object],
          text: request,
          attachmentIds: [ID],
        }),
      }),
    )

    const bar = page.getByTestId('assistant-bar')
    await button('收起对话').click()
    await expect.element(bar).toHaveAttribute('data-state', 'running')
    of.go({
      turn: turn('waiting'),
      waiting: asks(
        ['q', '挪到几点？', ['十点', '十一点']],
        ['q2', '会议室有人怎么办？', ['换一间', '另选时间']],
      ),
      entries: [...of.now().entries!, wrote('挪之前有两处需要你确认。')],
    })
    await expect.element(bar).toHaveAttribute('data-state', 'waiting')
    await expect.element(bar).toMatchTextContent('等待你回答')
    await bar.click()
    await expect.element(page.getByTestId('assistant-questions')).toBeVisible()
    await expect
      .element(page.getByTestId('assistant-asking'))
      .toHaveTextContent('AI 向你提出了 2 个问题')
    // the questions stand over the input, which stays
    await expect.element(input).toBeVisible()
    await expect.element(button('提交')).toBeDisabled()
    await expect.element(page.getByRole('radio', { name: '十点' })).not.toBeChecked()
    // choosing moves on to the question not yet answered
    await page.getByRole('radio', { name: '十点' }).click()
    await expect.element(page.getByText('2/2')).toBeVisible()

    await page.viewport(1500, 900)
    const handle = page.getByRole('separator', { name: '调整助手宽度' })
    await expect.element(handle).toBeVisible()
    const dock = page.getByTestId('assistant-panel')
    const edge = handle.element()
    for (const [dir, w] of [
      ['ArrowLeft', 640],
      ['ArrowRight', 360],
    ] as const) {
      for (let i = 0; i < 20; i++) {
        edge.dispatchEvent(new KeyboardEvent('keydown', { key: dir, bubbles: true }))
        await Promise.resolve()
      }
      await vi.waitFor(() => expect(dock.element().getBoundingClientRect().width).toBe(w))
    }
    // kept where the server reads it, so the next document is drawn at this width
    await vi.waitFor(() => expect(document.cookie).toContain('qualy-assistant=open.360'))
    await page.viewport(960, 820)
    await vi.waitFor(() => expect(getComputedStyle(dock.element()).position).toBe('fixed'))

    await page.viewport(390, 820)
    await expect.element(button('提交')).toBeDisabled()
    // Other opens a field of its own; the input below stays for a note
    await page.getByRole('radio', { name: '其他' }).click()
    await page.getByRole('textbox', { name: '其他' }).fill('换一间')
    await input.fill('要有投影')
    await button('上一题').click()
    await expect.element(page.getByRole('radio', { name: '十点' })).toBeChecked()
    await button('下一题').click()
    await button('提交').click()
    await expect.element(page.getByText('十点没有合适的会议室。')).toBeVisible()
    expect(answerQuestions).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          answers: [
            { callId: 'q', option: 0 },
            { callId: 'q2', text: '换一间\n要有投影' },
          ],
        }),
      }),
    )

    // what was done shows a line each, the same failure twice as one
    const steps = page.getByTestId('assistant-step')
    await expect.element(steps.nth(0)).toHaveTextContent('查看空闲时间没有空闲')
    await expect.element(steps.nth(1)).toHaveTextContent('预订会议室例会时间冲突2 次')
    await expect.element(steps.nth(1)).toHaveAttribute('data-state', 'failed')
    expect(steps.elements()).toHaveLength(2)
    // each answer stands under the question it answers, not as a message of the reader's
    await expect
      .element(page.getByTestId('assistant-asked'))
      .toHaveTextContent('挪到几点？十点会议室有人怎么办？换一间 要有投影')
    expect(page.getByText(request, { exact: true }).elements()).toHaveLength(1)
    await button('收起对话').click()
    await expect.element(bar).toHaveAttribute('data-state', 'done')

    await bar.click()
    await page.viewport(1500, 900)
    await button('新对话').click()
    await expect.element(page.getByRole('heading', { name: '你好，林知远' })).toBeVisible()
    await button('新对话，对话历史').click()
    await page
      .getByTestId('assistant-history')
      .getByRole('button', { name: /^会议安排/ })
      .click()
    await expect.element(page.getByText('十点没有合适的会议室。')).toBeVisible()
  })

  it('offers something to begin with, the first of every ability first, and says which it was', async () => {
    const of = talk()
    const sendMessage = vi.fn(() =>
      Effect.sync(() => {
        of.go({ entries: [said('帮我查一位同事的电话')], turn: turn('completed') })
        return { id: ID }
      }),
    )
    await show(of, {
      abilities: [
        { ...rooms, starters: [...rooms.starters, '取消一次预订'] },
        {
          ...rooms,
          code: 'demo.people',
          name: '通讯录',
          offers: '查找同事',
          starters: ['查一位同事的电话', '谁在前台值班'],
        },
      ],
      assistant: { sendMessage },
    })
    updateAssistant({ open: true })
    const starters = page.getByTestId('assistant-starter')
    await expect.element(starters.nth(3)).toBeVisible()
    expect(starters.elements().map((one) => one.textContent)).toEqual([
      '帮我订一间会议室',
      '查一位同事的电话',
      '看看我这周的预订',
      '谁在前台值班',
    ])
    const offered = page.getByRole('listitem')
    await expect.element(offered.nth(0)).toHaveTextContent('查看和预订会议室')
    await expect.element(offered.nth(1)).toHaveTextContent('查找同事')
    // it is the reader's to finish, and theirs to send
    await starters.nth(1).click()
    await expect.element(input).toHaveValue('查一位同事的电话')
    await expect.element(input).toHaveFocus()
    expect(sendMessage).not.toHaveBeenCalled()
    await userEvent.keyboard('，姓林')
    await send.click()
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          text: '查一位同事的电话，姓林',
          ability: 'demo.people',
        }),
      }),
    )
    // which belonged to those words, and not to the next message
    await expect.element(page.getByText('帮我查一位同事的电话')).toBeVisible()
    await input.fill('不用了')
    await send.click()
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(2))
    expect(sendMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        payload: expect.not.objectContaining({ ability: 'demo.people' }),
      }),
    )
  })

  it('sets questions aside for a message of the reader’s own, and renames', async () => {
    const of = talk(
      { turn: turn('waiting'), waiting: asks(['q', '迟到的人要等吗？', ['等', '不等']]) },
      '例会',
    )
    const answerQuestions = vi.fn(() => Effect.succeed({ id: ID }))
    const sendMessage = vi.fn(() =>
      Effect.sync(() => {
        of.go({ turn: turn('completed'), waiting: null, entries: [said('先不等')] })
        return { id: ID }
      }),
    )
    const renameConversation = vi.fn((input: { payload: { title: string } }) =>
      Effect.sync(() => {
        of.go({}, { title: input.payload.title })
        return of.now().conversation
      }),
    )
    await show(of, { assistant: { answerQuestions, sendMessage, renameConversation } })
    await resume(of)
    const tray = page.getByTestId('assistant-tray')
    await expect.element(tray.getByRole('radio', { name: '等', exact: true })).toBeVisible()
    await tray.getByRole('button', { name: '跳过，直接发消息' }).click()
    await expect.element(tray).not.toBeInTheDocument()
    await expect.element(button('回答')).toBeVisible()
    await input.fill('先不等')
    await send.click()
    await expect.element(page.getByText('先不等')).toBeVisible()
    expect(answerQuestions).not.toHaveBeenCalled()
    expect(sendMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ payload: expect.objectContaining({ text: '先不等' }) }),
    )

    // renamed where the title stands
    await button('更多').click()
    await page.getByRole('menuitem', { name: '重命名' }).click()
    await page.getByRole('textbox', { name: '重命名' }).fill('周三例会')
    await userEvent.keyboard('{Enter}')
    // the title is the way to the history as well
    await expect.element(button('周三例会，对话历史')).toHaveTextContent('周三例会')
    expect(renameConversation).toHaveBeenCalledWith(
      expect.objectContaining({ params: { id: ID }, payload: { revision: 2, title: '周三例会' } }),
    )
  })

  it('opens a long conversation on its newest line, and leaves a reader who went up where they are', async () => {
    const lines = Array.from({ length: 40 }, (_, i) => wrote(`第 ${String(i + 1)} 段说明`))
    const of = talk({ turn: turn('running'), entries: lines })
    await show(of)
    await resume(of)
    const thread = page.getByTestId('assistant-thread').element()
    const inView = (text: string) => {
      const box = page.getByText(text, { exact: true }).element().getBoundingClientRect()
      const frame = thread.getBoundingClientRect()
      return box.bottom <= frame.bottom + 1 && box.top >= frame.top - 1
    }
    await expect.element(page.getByText('第 40 段说明')).toBeInTheDocument()
    expect(thread.scrollHeight).toBeGreaterThan(thread.clientHeight)
    await vi.waitFor(() => expect(inView('第 40 段说明')).toBe(true))
    const latest = page.getByTestId('assistant-latest')
    await expect.element(latest).not.toBeInTheDocument()
    thread.scrollTop = -thread.scrollHeight
    thread.dispatchEvent(new Event('scroll'))
    await expect.element(latest).toBeVisible()
    await vi.waitFor(() => expect(inView('第 1 段说明')).toBe(true))
    // more comes in at the foot; nobody is taken there
    of.go({ entries: [...lines, wrote('写好了')], turn: turn('completed') })
    await expect.element(page.getByText('写好了')).toBeInTheDocument()
    expect(inView('第 1 段说明')).toBe(true)
    await latest.click()
    await vi.waitFor(() => expect(inView('写好了')).toBe(true))
    await expect.element(latest).not.toBeInTheDocument()
  })

  it('leads to the things and the pages it speaks of, saves a file, and says what lapsed', async () => {
    const of = talk({
      turn: turn('interrupted', { broken: 'changed' }),
      entries: [
        said('看下这份名单', ['名单.txt']),
        step('读取预订', { object: booking() }),
        step('读取预订', { object: booking('没有页面', { type: 'floor' }) }),
        { kind: 'page', id: 'p1', page: 'rooms/list', params: {}, object: null },
        {
          kind: 'page',
          id: 'p2',
          page: 'rooms/booking',
          params: { bookingId: 'b-1' },
          object: booking(),
        },
        // one the reader may not open any more
        { kind: 'page', id: 'p3', page: 'rooms/admin', params: {}, object: null },
      ],
    })
    const getFile = vi.fn(() => Effect.succeed({ name: '名单.txt', text: '第一行\n第二行' }))
    const page_ = (id: string, path: string, title: string, more: object = {}) => ({
      id,
      path,
      title,
      layout: 'app-shell/v1',
      ...more,
    })
    await show(of, {
      manifest: {
        pages: [
          page_('rooms/list', '/bookings', '我的预订'),
          page_('rooms/booking', '/bookings/:bookingId', '预订详情', {
            object: { type: 'booking', param: 'bookingId' },
          }),
        ],
      },
      assistant: { getFile },
    })
    await resume(of)
    const steps = page.getByTestId('assistant-step')
    await expect
      .element(steps.nth(0).getByRole('link', { name: '周三例会' }))
      .toHaveAttribute('href', '/bookings/b-1')
    // a thing with no page of its own is only named
    await expect.element(steps.nth(1)).toMatchTextContent('没有页面')
    await expect.element(steps.nth(1).getByRole('link')).not.toBeInTheDocument()
    const thread = page.getByTestId('assistant-thread')
    await expect
      .element(thread.getByRole('link', { name: '我的预订' }))
      .toHaveAttribute('href', '/bookings')
    await expect
      .element(thread.getByRole('link', { name: '预订详情 周三例会' }))
      .toHaveAttribute('href', '/bookings/b-1')
    expect(thread.getByRole('link').elements()).toHaveLength(3)
    await expect.element(page.getByTestId('assistant-broken')).toBeVisible()

    const made = vi.spyOn(URL, 'createObjectURL')
    const saved: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download)
    })
    await page.getByRole('button', { name: /名单\.txt/ }).click()
    await vi.waitFor(() => expect(saved).toEqual(['名单.txt']))
    expect(getFile).toHaveBeenCalledWith({
      params: { id: ID, message: 'said:看下这份名单', file: '1' },
    })
    expect(await (made.mock.calls[0]![0] as Blob).text()).toBe('第一行\n第二行')
    click.mockRestore()
    made.mockRestore()
  })

  it.each([
    [null, null],
    ['stopped', '已停止回答。'],
    ['unavailable', 'AI 助手暂时无法使用，请稍后重试或联系管理员。'],
    ['failed', '未能完成，请稍后重试。'],
  ] as const)(
    'says no more of how a turn ended than its reader can act on: %s',
    async (broken, words) => {
      const of = talk({
        turn: turn(broken ? 'interrupted' : 'completed', { broken }),
        entries: [said('有哪些会议室？'), wrote('查到两间。')],
      })
      await show(of)
      await resume(of)
      await expect.element(page.getByText('查到两间。')).toBeVisible()
      const line = page.getByTestId('assistant-broken')
      if (words) await expect.element(line).toHaveTextContent(words)
      else expect(line.elements()).toHaveLength(0)
      await expect.element(send).toBeInTheDocument()
    },
  )

  it('keeps what was written when the panel is drawn again under another shell', async () => {
    await show(talk(), {
      children: (
        <Shells>
          <Panel />
        </Shells>
      ),
    })
    updateAssistant({ open: true })
    await input.fill('先写一半')
    await button('换个布局').click()
    await expect.element(input).toHaveValue('先写一半')
  })

  it('goes on saying an answer is on its way under another shell, with the panel put away', async () => {
    const of = talk({ turn: turn('running') })
    await show(of, {
      children: (
        <Shells>
          <OpenAssistant />
          <Panel />
        </Shells>
      ),
    })
    const key = page.getByTestId('assistant-key')
    await resume(of)
    await expect.element(key).toHaveAttribute('data-state', 'running')
    await key.click()
    await expect.element(page.getByTestId('assistant-panel')).not.toBeVisible()
    await button('换个布局').click()
    await expect.element(key).toHaveAttribute('data-state', 'running')
    // a reload would find it as well, until there is nothing to wait for
    expect(document.cookie).toContain(ID)
    of.go({ turn: turn('completed') })
    await expect.element(key).toHaveAttribute('data-state', 'done')
    await vi.waitFor(() => expect(document.cookie).not.toContain(ID))
  })

  it('hands a request chosen from a menu to the reader, with the caret after it', async () => {
    await show(talk(), {
      children: (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button">快捷</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => openAssistant('解释一下')}>解释</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <OpenAssistant />
          <Panel />
        </>
      ),
    })
    const key = page.getByTestId('assistant-key')
    await expect.element(key).toBeVisible()
    const choose = async () => {
      await button('快捷').click()
      await page.getByRole('menuitem', { name: '解释' }).click()
    }
    const ready = async () => {
      await expect.element(input).toHaveValue('解释一下')
      await expect.element(input).toHaveFocus()
      // and keeps it once the menu, or the question, has finished closing
      await new Promise((done) => setTimeout(done, 400))
      await expect.element(input).toHaveFocus()
      expect((input.element() as HTMLTextAreaElement).selectionStart).toBe(4)
    }
    // closed until now
    await choose()
    await ready()
    // the open panel speaks for itself: the key beside it is not lit
    await expect.element(key).toHaveAttribute('aria-pressed', 'true')
    await vi.waitFor(() =>
      expect(getComputedStyle(key.element()).backgroundColor).toBe('rgba(0, 0, 0, 0)'),
    )
    // already open, with nothing in it
    await input.fill('')
    await choose()
    await ready()
    // over something unsent, which is asked about first
    await input.fill('写到一半的话')
    await choose()
    await button('舍弃').click()
    await ready()
  })

  it('asks before an ability is used, keeps the answer where it was given, and takes it back', async () => {
    const { starters: _, objects: __, offers: ___, ...ability } = rooms
    const asked: Entry = { kind: 'permission', id: 'gate', name: rooms.name, decision: null }
    const of = talk({
      turn: turn('permission'),
      waiting: { kind: 'permission', messageId: 'gate', ability },
      entries: [asked],
    })
    let allowed: readonly (typeof ability)[] = []
    const permitAbility = vi.fn(() =>
      Effect.sync(() => {
        allowed = [ability]
        of.go({
          turn: turn('completed'),
          waiting: null,
          entries: [{ ...asked, decision: 'allow' }, step('读取预订', { object: booking() })],
        })
        return { id: ID }
      }),
    )
    const withholdAbility = vi.fn(() =>
      Effect.sync(() => {
        allowed = []
        return { code: rooms.code }
      }),
    )
    await show(of, {
      assistant: {
        listAbilities: () => Effect.sync(() => ({ visible: true, abilities: [rooms], allowed })),
        permitAbility,
        withholdAbility,
      },
      llmFeatures: {
        notice: () =>
          Effect.succeed({
            seen: true,
            tips: [{ title: '输出仅供参考', body: '请核对', link: null }],
            digest: 'v',
          }),
      },
    })
    await resume(of)
    const card = page.getByTestId('assistant-permission')
    await expect
      .element(card.getByRole('heading', { name: '允许助手使用「会议室预订」？' }))
      .toBeVisible()
    await expect.element(card).toMatchTextContent('会议室安排、本人的预订')
    await expect.element(card).toMatchTextContent('预订会议室、取消预订')
    await expect.element(card).toMatchTextContent('服务商甲')
    // the card is the question; no line repeats it, and whoever would rather
    // write something is free to
    await expect.element(page.getByTestId('assistant-step')).not.toBeInTheDocument()
    await input.fill('接着说')
    await expect.element(send).toBeEnabled()
    await input.fill('')
    await card.getByRole('button', { name: '允许', exact: true }).click()
    expect(permitAbility).toHaveBeenCalledWith({
      params: { id: ID },
      payload: { messageId: 'gate', decision: 'allow' },
    })
    await expect.element(card).not.toBeInTheDocument()
    const steps = page.getByTestId('assistant-step')
    await expect.element(steps.nth(0)).toHaveTextContent('你已允许使用「会议室预订」')
    // the mark says how it went; what it was on is named beside it
    await expect.element(steps.nth(1)).toHaveAttribute('data-state', 'done')
    await expect.element(steps.nth(1).getByTestId('assistant-object')).toHaveTextContent('周三例会')

    await button('更多').click()
    await page.getByRole('menuitem', { name: 'AI 使用说明' }).click()
    await expect.element(page.getByText('输出仅供参考')).toBeVisible()
    await page.getByTestId('assistant-allowed').getByRole('button').click()
    expect(withholdAbility).toHaveBeenCalledWith({ params: { code: rooms.code } })
    await expect.element(page.getByTestId('assistant-allowed')).not.toBeInTheDocument()
  })

  it('has a key of a page’s own for an ability, where the reader may use it', async () => {
    const sendMessage = vi.fn(() => Effect.succeed({ id: ID }))
    const { type, id, name } = booking()
    const Ask = ({ ability, children }: { ability: string; children: string }) => {
      const ask = useAsk(ability)
      return (
        ask && (
          <button
            type="button"
            onClick={() => ask('请按下面的要求预订：\n', [{ type, id: id!, name }])}
          >
            {children}
          </button>
        )
      )
    }
    await show(talk(), {
      assistant: { sendMessage },
      children: (
        <>
          <Ask ability="demo.people">查找同事</Ask>
          <Ask ability={rooms.code}>预订会议室</Ask>
          <Panel />
        </>
      ),
    })
    await button('预订会议室').click()
    await expect.element(button('查找同事')).not.toBeInTheDocument()
    await expect.element(input).toHaveValue('请按下面的要求预订：\n')
    await expect.element(input).toHaveFocus()
    // it is the reader's to finish, and the ability goes with their words
    await userEvent.keyboard('周三上午')
    await send.click()
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          text: '请按下面的要求预订：\n周三上午',
          references: [{ type, id, name }],
          ability: rooms.code,
        }),
      }),
    )
  })

  it('is not there at all while no ability is open to the reader', async () => {
    const notice = vi.fn(() => Effect.succeed({ seen: true, tips: [], digest: 'v' }))
    const listAbilities = vi.fn(() =>
      Effect.succeed({ visible: false, abilities: [], allowed: [] }),
    )
    await show(talk(), {
      assistant: { listAbilities },
      llmFeatures: { notice },
      children: (
        <>
          <OpenAssistant />
          <Panel />
        </>
      ),
    })
    await expect.poll(() => listAbilities.mock.calls.length).toBeGreaterThan(0)
    await expect.element(page.getByTestId('assistant-key')).not.toBeInTheDocument()
    // and nothing is asked about it either
    expect(notice).not.toHaveBeenCalled()
  })
})
