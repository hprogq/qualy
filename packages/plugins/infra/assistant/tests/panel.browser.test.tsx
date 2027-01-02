import { useState } from 'react'
import { Effect } from 'effect'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { registerUploadDriver, type UploadOptions } from '@qualy/plugin-storage/client'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { apiError } from '@qualy/testkit/browser'
import { openAssistant, updateAssistant } from '@qualy/web-runtime'
import { useBegin } from '../src/client/ask.ts'
import Panel, { OpenAssistant } from '../src/client/Panel.tsx'
import type { Entry } from '../src/view.ts'
import {
  ID,
  ask,
  at,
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

/** another upload than the one that goes well */
const OTHER = '0193a9e2-7c4b-7d10-8f3e-1a2b3c4d5e70'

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
  const request = '把周三的例会挪到上午，参加的人不变，地点照旧。'
  /** the key and the panel, as every page has them */
  const both = (
    <>
      <OpenAssistant />
      <Panel />
    </>
  )

  it('takes note of the terms, and greets whoever did', async () => {
    let seen = false
    const start = vi.fn(() =>
      Effect.sync(() => {
        seen = true
        return {}
      }),
    )
    await show(talk(), {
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
      children: both,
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
    await expect.element(page.getByRole('heading', { name: /，林知远$/ })).toBeVisible()
    await expect.element(page.getByText('我可以帮您查看和预订会议室。')).toBeVisible()
  })

  it('sends a request with all that goes with it, and says on its key how that goes', async () => {
    const of = talk()
    const object = { type: 'booking', id: 'b-1', name: '周三例会', version: '3' }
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
    await show(of, {
      assistant: {
        prepareFile: () =>
          Effect.succeed({ reservationId: ID, grant: { driver: 'test-text', payload: {} } }),
        completeFile: () => Effect.succeed({ id: ID, pages: null }),
        sendMessage,
      },
      children: both,
    })
    await button('AI 助手').click()
    await expect.element(input).toBeVisible()
    openAssistant(request, [object])
    await expect.element(input).toHaveValue(request)
    const files = new DataTransfer()
    files.items.add(new File(['test material'], '参会名单.txt', { type: 'text/plain' }))
    const chooser = document.querySelector<HTMLInputElement>('input[type="file"]')!
    chooser.files = files.files
    chooser.dispatchEvent(new Event('change', { bubbles: true }))
    await expect.element(page.getByText('参会名单.txt')).toBeVisible()
    // it is up before anything is sent
    await expect.element(send).toBeEnabled()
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

    // put away, how it goes is said on the key, and nothing of it is over the page
    const key = page.getByTestId('assistant-key')
    await button('收起').click()
    await expect.element(page.getByTestId('assistant-panel')).not.toBeInTheDocument()
    await expect.element(key).toHaveAttribute('data-state', 'running')
    of.go({
      turn: turn('waiting'),
      waiting: asks(['q', '挪到几点？', ['十点', '十一点']]),
      entries: [...of.now().entries!, wrote('挪之前有一处需要您确认。')],
    })
    await expect.element(key).toHaveAttribute('data-state', 'waiting')
    await expect.element(key).toHaveAccessibleName('AI 助手，1 项待确认')
    // and once more in passing, for whoever is looking at the page
    await expect.element(page.getByText('AI 助手有问题需要您回答')).toBeVisible()
    await button('查看').click()
    await expect.element(page.getByTestId('assistant-questions')).toBeVisible()
    // the questions stand over the input, which stays
    await expect.element(input).toBeVisible()
  })

  it('brings a file up as it is chosen, holds the message for it, and says why one cannot go along', async () => {
    const of = talk()
    const gates: (() => void)[] = []
    const upload = vi.fn(
      (_grant: unknown, _file: Blob, { onProgress }: UploadOptions) =>
        new Promise<void>((done) => {
          onProgress?.({ loaded: 1, total: 4 })
          gates.push(done)
        }),
    )
    onTestFinished(registerUploadDriver({ driver: 'test-files', upload }))
    const sendMessage = vi.fn((_: unknown) => Effect.succeed({ id: ID }))
    const asked: string[] = []
    await show(of, {
      assistant: {
        prepareFile: ({ payload }: { payload: { filename: string } }) =>
          Effect.sync(() => {
            asked.push(payload.filename)
            return {
              reservationId: payload.filename.startsWith('加密') ? OTHER : ID,
              grant: { driver: 'test-files', payload: {} },
            }
          }),
        completeFile: ({ params }: { params: { id: string } }) =>
          params.id === OTHER
            ? Effect.fail(apiError('ASSISTANT_FILE_REFUSED', { reason: 'locked' }))
            : Effect.succeed({ id: ID, pages: 12 }),
        sendMessage,
      },
    })
    updateAssistant({ open: true })
    await input.fill('请看附件')
    const chosen = new DataTransfer()
    chosen.items.add(new File(['%PDF'], '规章.pdf', { type: 'application/pdf' }))
    chosen.items.add(new File(['%PDF'], '加密.pdf', { type: 'application/pdf' }))
    chosen.items.add(new File([new Uint8Array(21 * 1024 * 1024)], '录像.pdf'))
    const chooser = document.querySelector<HTMLInputElement>('input[type="file"]')!
    chooser.files = chosen.files
    chooser.dispatchEvent(new Event('change', { bubbles: true }))
    // one too large is said at once and never sent
    await expect.element(page.getByText('单个文件不能超过 20 MB')).toBeVisible()
    await expect.poll(() => asked).toEqual(['规章.pdf', '加密.pdf'])
    const chip = (name: string) => page.getByTestId('assistant-chip').filter({ hasText: name })
    await expect.element(chip('规章.pdf')).toMatchTextContent('正在上传')
    await expect.element(send).toBeDisabled()
    await expect.poll(() => gates.length).toBe(2)
    for (const open of gates) open()
    await expect.element(chip('规章.pdf')).toMatchTextContent('12 页')
    await expect.element(page.getByRole('alert')).toMatchTextContent('文件设有密码')
    // a message goes with all that stands beside it, or not yet
    await expect.element(send).toBeDisabled()
    await button('移除加密.pdf').click()
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument()
    await send.click()
    await vi.waitFor(() =>
      expect(sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({ text: '请看附件', attachmentIds: [ID] }),
        }),
      ),
    )
  })

  it('opens a file that was sent, and says of one that is no longer there', async () => {
    const file = (name: string, id: string | null) => ({
      name,
      icon: null,
      object: null,
      kept: { id, size: 2_400_000, pages: 12 },
    })
    const sent = { ...said('请看附件'), files: [file('规章.pdf', ID), file('旧版.pdf', null)] }
    const of = talk({ entries: [sent, wrote('好的。')] })
    await show(of, { manifest: { identity: 'reader' } })
    await resume(of)
    const there = page.getByTestId('assistant-thread').getByRole('link', { name: /规章\.pdf/ })
    await expect.element(there).toMatchTextContent('12 页')
    await expect.element(there).toHaveAttribute('href', expect.stringContaining(ID))
    await expect.element(page.getByText('文件已删除')).toBeVisible()
    await expect
      .element(page.getByTestId('assistant-thread').getByRole('link', { name: /旧版/ }))
      .not.toBeInTheDocument()
  })

  it('answers what it is asked, beside a page and in a hand', async () => {
    const of = talk({
      turn: turn('waiting'),
      waiting: asks(
        ['q', '挪到几点？', ['十点', '十一点']],
        ['q2', '会议室有人怎么办？', ['换一间', '另选时间']],
      ),
      entries: [said(request), wrote('挪之前有两处需要您确认。')],
    })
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
    await show(of, { assistant: { answerQuestions }, children: both })
    await resume(of)
    await expect.element(button('提交')).toBeDisabled()
    await expect.element(page.getByRole('radio', { name: '十点' })).not.toBeChecked()
    // choosing moves on to the question not yet answered
    await page.getByRole('radio', { name: '十点' }).click()
    await expect.element(page.getByText('2 / 2')).toBeVisible()

    await page.viewport(390, 820)
    updateAssistant({ open: true })
    await expect.element(button('提交')).toBeDisabled()
    // Other opens a field of its own; the input below stays for a note
    await page.getByRole('radio', { name: '其他' }).click()
    await page.getByRole('textbox', { name: '请输入您的回答' }).fill('换一间')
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
  })

  it('is as wide as it was made, and goes from one conversation to another', async () => {
    await page.viewport(1500, 900)
    const of = talk({ entries: [said(request), wrote('十点没有合适的会议室。')] })
    await show(of, { children: both })
    await resume(of)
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

    await button('新对话').click()
    await expect.element(page.getByRole('heading', { name: /，林知远$/ })).toBeVisible()
    await button('AI 助手，对话历史').click()
    await page
      .getByTestId('assistant-history')
      .getByRole('button', { name: /^会议安排/ })
      .click()
    await expect.element(page.getByText('十点没有合适的会议室。')).toBeVisible()
  })

  it('says what it can do on the page that is open, and begins with what is pressed there', async () => {
    const of = talk()
    const sendMessage = vi.fn(() =>
      Effect.sync(() => {
        of.go({ entries: [said('改到周五')], turn: turn('completed') })
        return { id: ID }
      }),
    )
    const getHere = vi.fn(() =>
      Effect.succeed({
        reader: '林知远',
        about: { icon: 'calendar-clock', name: '周三例会' },
        offers: '查看和调整周三例会',
        asks: [
          ask('处理已过期的预订', { due: true }),
          ask('调整时间', { ability: 'demo.moving', write: { fill: '改到', wants: null } }),
        ],
      }),
    )
    await show(of, { assistant: { sendMessage, getHere } })
    updateAssistant({ open: true })
    const starters = page.getByTestId('assistant-starter')
    await expect.element(starters.nth(1)).toBeVisible()
    expect(starters.elements().map((one) => one.textContent)).toEqual([
      '处理已过期的预订',
      '调整时间',
    ])
    await expect.element(page.getByText('查看和调整周三例会', { exact: false })).toBeVisible()
    // it is the reader's to finish, and theirs to send
    await starters.nth(1).click()
    await expect.element(input).toHaveValue('改到')
    await expect.element(input).toHaveFocus()
    expect(sendMessage).not.toHaveBeenCalled()
    await userEvent.keyboard('周五')
    await send.click()
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ text: '改到周五', ability: 'demo.moving' }),
      }),
    )
    // which belonged to those words, and not to the next message
    await expect.element(page.getByText('改到周五')).toBeVisible()
    await input.fill('不用了')
    await send.click()
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(2))
    expect(sendMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        payload: expect.not.objectContaining({ ability: 'demo.moving' }),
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
    await page.getByRole('menuitem', { name: '重命名对话' }).click()
    await page.getByRole('textbox', { name: '重命名对话' }).fill('周三例会')
    await userEvent.keyboard('{Enter}')
    // the title is the way to the history as well
    await expect.element(button('周三例会，对话历史')).toHaveTextContent('周三例会')
    expect(renameConversation).toHaveBeenCalledWith(
      expect.objectContaining({ params: { id: ID }, payload: { revision: 2, title: '周三例会' } }),
    )
  })

  it('opens a conversation at its end and goes along with it, until the reader turns back', async () => {
    const lines = (from: number, many: number) =>
      Array.from({ length: many }, (_, i) => wrote(`第 ${String(from + i)} 段说明`))
    const entries = [said('先说说规定'), ...lines(1, 30), said('再说说例外'), ...lines(31, 30)]
    const of = talk({ turn: turn('running'), entries })
    await show(of)
    await resume(of)
    const thread = page.getByTestId('assistant-thread').element()
    const seen = (text: string) => {
      const box = page.getByText(text, { exact: true }).element().getBoundingClientRect()
      const frame = thread.getBoundingClientRect()
      return box.top >= frame.top && box.bottom <= frame.bottom
    }
    const inView = async (text: string) => {
      await expect.element(page.getByText(text, { exact: true })).toBeInTheDocument()
      await vi.waitFor(() => expect(seen(text)).toBe(true), { timeout: 3000 })
    }
    const latest = page.getByTestId('assistant-latest')
    await inView('第 60 段说明')
    await expect.element(latest).not.toBeInTheDocument()
    of.go({ entries: [...entries, ...lines(61, 10)] })
    await inView('第 70 段说明')

    // turned back, by whatever hand: left there, and told that it goes on
    thread.scrollTop -= 300
    await expect.element(latest).toHaveAttribute('data-going', 'true')
    const turned = thread.scrollTop
    of.go({ entries: [...entries, ...lines(61, 20)] })
    await expect.element(page.getByText('第 80 段说明')).toBeInTheDocument()
    expect(thread.scrollTop).toBe(turned)
    // come to the end again by themselves: taken along again
    thread.scrollTop = thread.scrollHeight
    await expect.element(latest).not.toBeInTheDocument()
    of.go({ entries: [...entries, ...lines(61, 30)] })
    await inView('第 90 段说明')

    // the first small step back counts at once
    thread.dispatchEvent(new WheelEvent('wheel', { deltaY: -20, bubbles: true }))
    const step = thread.scrollTop
    of.go({ entries: [...entries, ...lines(61, 40)] })
    await expect.element(page.getByText('第 100 段说明')).toBeInTheDocument()
    expect(thread.scrollTop).toBe(step)
    await latest.click()
    await inView('第 100 段说明')
    of.go({ entries: [...entries, ...lines(61, 50)] })
    await inView('第 110 段说明')

    // nobody is carried away from words they have marked
    document.getSelection()!.selectAllChildren(page.getByText('第 109 段说明').element())
    const marked = thread.scrollTop
    of.go({ entries: [...entries, ...lines(61, 60)], turn: turn('completed') })
    await expect.element(page.getByText('第 120 段说明')).toBeInTheDocument()
    expect(thread.scrollTop).toBe(marked)
    await expect.element(latest).not.toHaveAttribute('data-going')
    document.getSelection()!.removeAllRanges()
  })

  it('offers what is worth doing now under what was done, and sends it when it is pressed', async () => {
    const of = talk({
      entries: [said('把周会改到周五'), wrote('已改到周五。')],
      turn: turn('completed'),
      next: [
        {
          ability: 'rooms.booking',
          icon: 'search-check',
          label: '检查时间冲突',
          says: '请检查改期后有没有时间冲突',
          hint: null,
          write: null,
          material: null,
          due: false,
        },
      ],
    })
    const sendMessage = vi.fn((_: unknown) => Effect.succeed({ id: ID }))
    await show(of, { assistant: { sendMessage } })
    await resume(of)
    await page.getByTestId('assistant-next').getByRole('button', { name: '检查时间冲突' }).click()
    await vi.waitFor(() =>
      expect(sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({
            text: '请检查改期后有没有时间冲突',
            ability: 'rooms.booking',
            // what “today” is to them
            zone: expect.any(String),
          }),
        }),
      ),
    )
  })

  it('shows what a step found where the reply puts it, and nothing of what it does not put', async () => {
    const shows = (number: number, title: string) => ({
      number,
      title,
      note: '截至 10:30',
      blocks: [
        {
          kind: 'parts' as const,
          items: [
            { label: '已预订', count: 12, tone: 'done' as const },
            { label: '空闲', count: 0, tone: 'ahead' as const },
          ],
        },
        { kind: 'figures' as const, items: [{ label: '平均', value: '3.5', note: null }] },
        {
          kind: 'things' as const,
          items: [
            {
              name: '周三例会',
              about: '二楼',
              end: '10 人',
              due: false,
              object: { type: 'booking', id: 'b-1', within: null },
            },
          ],
          total: 20,
        },
        { kind: 'table' as const, columns: ['楼层', '间数'], rows: [['二楼', '4']], total: null },
      ],
      page: { id: 'rooms/list', object: null, within: null, view: null },
    })
    const of = talk({
      entries: [
        said('会议室用得怎么样'),
        step('查看预订', { shows: shows(1, '预订情况') }),
        step('查看楼层', { shows: shows(2, '楼层情况') }),
        wrote('情况如下。\n\n[预订情况](card:1)\n\n二楼最忙。\n\n[没有这张](card:9)'),
      ],
      turn: turn('completed'),
    })
    await show(of, {
      manifest: {
        pages: [
          { id: 'rooms/list', path: '/bookings', title: '我的预订', layout: 'app-shell/v1' },
          {
            id: 'rooms/booking',
            path: '/bookings/:bookingId',
            title: '预订详情',
            layout: 'app-shell/v1',
            object: { type: 'booking', param: 'bookingId' },
          },
        ] as never,
      },
    })
    await resume(of)
    const card = page.getByTestId('assistant-result')
    await expect.element(card).toHaveAccessibleName('预订情况')
    expect(card.elements()).toHaveLength(1)
    // it stands between the two sentences
    const order = [page.getByText('情况如下。'), card, page.getByText('二楼最忙。')].map(
      (one) => one.element().getBoundingClientRect().top,
    )
    expect(order).toEqual([...order].sort((a, b) => a - b))
    await expect.element(card).toMatchTextContent('已预订12')
    await expect.element(card).toMatchTextContent('共 20 项')
    await expect
      .element(card.getByRole('link', { name: '周三例会' }))
      .toHaveAttribute('href', '/bookings/b-1')
    await expect
      .element(card.getByRole('link', { name: '前往“我的预订”' }))
      .toHaveAttribute('href', '/bookings')
    await expect.element(page.getByText('没有这张')).not.toBeInTheDocument()
  })

  it('leads to the things and the pages it speaks of, saves a file, and says what lapsed', async () => {
    const of = talk({
      turn: turn('interrupted', { broken: 'changed' }),
      entries: [
        said('看下这份名单', ['名单.txt']),
        step('读取预订', { object: booking() }),
        step('读取预订', { object: booking('没有页面', { type: 'floor' }) }),
        wrote(
          [
            '1. 打开[我的预订](page:rooms/list)',
            '2. 进入[周三例会](page:rooms/booking?id=b-1)',
            // one the reader may not open any more, one that leads nowhere, and one out of the product
            '3. 见[会议室管理](page:rooms/admin)、[平面图](page:rooms/floor)和[外部网站](https://example.test/a)',
          ].join('\n'),
          [],
          [
            { address: 'page:rooms/list', page: 'rooms/list', params: {}, object: null },
            {
              address: 'page:rooms/booking?id=b-1',
              page: 'rooms/booking',
              params: { bookingId: 'b-1' },
              object: { type: 'booking', id: 'b-1' },
            },
            { address: 'page:rooms/admin', page: 'rooms/admin', params: {}, object: null },
          ],
        ),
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
    const reply = page.getByRole('list').filter({ hasText: '会议室管理' })
    await expect
      .element(reply.getByRole('link', { name: '我的预订' }))
      .toHaveAttribute('href', '/bookings')
    await expect
      .element(reply.getByRole('link', { name: '周三例会' }))
      .toHaveAttribute('href', '/bookings/b-1')
    // where nothing can be opened the words stand as words
    await expect.element(reply).toMatchTextContent('见会议室管理、平面图和')
    expect(page.getByTestId('assistant-link').elements()).toHaveLength(2)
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
    ['spent', '您近期的 AI 使用额度已用完，将逐步恢复。如急需使用，请联系管理员。'],
    ['failed', '未能完成，请稍后重试。重试'],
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
    // while it is open the panel speaks for itself
    await expect.element(page.getByTestId('assistant-current')).toBeVisible()
    await expect.element(key).not.toHaveAttribute('data-state')
    await key.click()
    await expect.element(page.getByTestId('assistant-panel')).not.toBeVisible()
    await expect.element(key).toHaveAttribute('data-state', 'running')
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
    await expect.element(key).toHaveAttribute('aria-pressed', 'true')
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
    const ability = rooms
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
        listAbilities: () =>
          Effect.sync(() => ({ visible: true, open: [rooms.code], kinds: [], allowed })),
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
      .element(card.getByRole('heading', { name: '允许助手使用“会议室预订”？' }))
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
    await expect.element(steps.nth(0)).toHaveTextContent('已允许使用“会议室预订”')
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
    const Begin = ({ ability, children }: { ability: string; children: string }) => {
      const begin = useBegin(ability)
      return (
        begin && (
          <button type="button" onClick={begin}>
            {children}
          </button>
        )
      )
    }
    const of = talk({ entries: [said('改到周五')], turn: turn('completed') })
    await show(of, {
      assistant: { sendMessage },
      children: (
        <>
          <Begin ability="demo.people">查找同事</Begin>
          <Begin ability={rooms.code}>预订会议室</Begin>
          <Panel />
        </>
      ),
    })
    await resume(of)
    await expect.element(button('查找同事')).not.toBeInTheDocument()
    await button('预订会议室').click()
    // a conversation of its own, on what there is to begin with here
    await expect.element(page.getByTestId('assistant-starter').first()).toBeVisible()
    await expect.element(page.getByText('改到周五')).not.toBeInTheDocument()
    await expect.element(input).toHaveValue('')
    await page.getByTestId('assistant-starter').first().click()
    // what is offered is of an ability, which goes with the words of it
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledOnce())
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ payload: expect.objectContaining({ ability: rooms.code }) }),
    )
  })

  it('is not there at all while no ability is open to the reader', async () => {
    const notice = vi.fn(() => Effect.succeed({ seen: true, tips: [], digest: 'v' }))
    const listAbilities = vi.fn(() =>
      Effect.succeed({ visible: false, open: [], kinds: [], allowed: [] }),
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
