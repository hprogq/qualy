import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { Effect } from 'effect'
import { apiError, emptyManifest, fakeClient, renderScreen } from '@qualy/testkit/browser'
import '../../../../../apps/web/src/app.css'
import { registerUploadDriver } from '@qualy/plugin-storage/client'
import Panel, { OpenAssistant } from '../src/client/Panel.tsx'
import { openAssistant, updateAssistant } from '@qualy/web-runtime'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'

const formula = {
  code: 'test.formula',
  name: '公式编写',
  purpose: '起草公式',
  data: ['公式源码', '示例'],
  providers: [{ name: '服务商甲', company: '甲公司', region: '北京' }],
}
const listCapabilities = () =>
  Effect.succeed({ visible: true, capabilities: [formula], allowed: [] })

describe('docked assistant', () => {
  it('acknowledges the displayed terms, polls, answers by call id and restores a card from history', async () => {
    const id = crypto.randomUUID()
    const upload = vi.fn(async () => {})
    const dispose = registerUploadDriver({ driver: 'test-text', upload })
    let seen = false,
      phase = 0
    const request =
      '课堂考勤按旷课次数扣分，迟到或早退三次折算一次旷课。第 5 次起每次扣 1 分，最多扣 6 分。'
    // the server's own encoding: what the reader typed is one string,
    // everything else a list of parts
    const words = (role: string, text: string) => ({
      id: role,
      role,
      parts: { content: [{ content: role === 'user' ? text : [{ type: 'text', text }] }] },
      status: null,
    })
    const parts = (id: string, role: string, content: object[]) => ({
      id,
      role,
      status: null,
      parts: { content: [{ content }] },
    })
    const failing = { error: 'tests-failed', details: [{ passed: false }, { passed: true }] }
    const trial = { tests: [{}, {}] }
    const object = { type: 'formula', name: '课堂考勤扣分', id, version: '1' }
    const start = vi.fn(() =>
      Effect.sync(() => {
        seen = true
        return {}
      }),
    )
    const sendMessage = vi.fn(() =>
      Effect.sync(() => {
        phase = 1
        return { id }
      }),
    )
    const answerQuestions = vi.fn(() =>
      Effect.sync(() => {
        phase = 3
        return { id }
      }),
    )
    const getConversation = () =>
      Effect.sync(() => {
        const stage = phase

        return {
          conversation: {
            title: '课堂考勤扣分',
            titleSource: 'model',
            id,
            revision: stage,
            lastActiveAt: new Date().toISOString(),
          },
          next: null,
          turn: {
            id,
            current: stage === 1 ? { tool: 'trial_formula', count: 10, subject: '' } : null,
            status: ['completed', 'running', 'waiting', 'completed'][stage],
            stepLimit: false,
            errorCode: null,
          },
          work: {
            goal: 'Score',
            pendingCreation: null,
            decisions: [],
            sources: [],
            objects: [],
            pending:
              stage === 2
                ? [
                    {
                      callId: 'q',
                      question: '迟到和早退怎样计数？',
                      options: ['合并计数', '分别计数'],
                      allowText: true,
                    },
                    {
                      callId: 'q2',
                      question: '不足三次如何处理？',
                      options: ['忽略', '折算'],
                      allowText: true,
                    },
                  ]
                : [],
            progress:
              stage === 3
                ? [
                    {
                      object,
                      messageId: id,
                      status: null,
                      tool: 'create_formula_draft',
                      summary: 'Do not use as UI text',
                    },
                  ]
                : [],
          },
          messages: [
            ...(stage ? [words('user', request)] : []),
            ...(stage === 2 ? [words('assistant', '写公式前，有两处计分规则需要你确认。')] : []),
            ...(stage === 3
              ? [
                  parts('calls', 'assistant', [
                    {
                      type: 'tool-call',
                      id: 's',
                      name: 'search_formulas',
                      params: { query: '考勤' },
                    },
                    {
                      type: 'tool-call',
                      id: 'q',
                      name: 'ask_user',
                      params: { question: '迟到和早退怎样计数？' },
                    },
                    {
                      type: 'tool-call',
                      id: 'q2',
                      name: 'ask_user',
                      params: { question: '不足三次如何处理？' },
                    },
                    { type: 'tool-call', id: 'g', name: 'set_goal', params: { goal: 'Score' } },
                  ]),
                  parts('results', 'tool', [
                    {
                      type: 'tool-result',
                      id: 's',
                      name: 'search_formulas',
                      result: { items: [], total: 0 },
                    },
                    {
                      type: 'tool-result',
                      id: 'q',
                      name: 'ask_user',
                      result: { choice: '合并计数', note: null },
                    },
                    {
                      type: 'tool-result',
                      id: 'q2',
                      name: 'ask_user',
                      result: { choice: null, note: 'custom' },
                    },
                    { type: 'tool-result', id: 'g', name: 'set_goal', result: { goal: 'Score' } },
                  ]),
                  parts('t1', 'assistant', [
                    { type: 'tool-call', id: 't1', name: 'trial_formula', params: trial },
                  ]),
                  parts('r1', 'tool', [
                    {
                      type: 'tool-result',
                      id: 't1',
                      name: 'trial_formula',
                      result: failing,
                      isFailure: true,
                    },
                  ]),
                  parts('t2', 'assistant', [
                    { type: 'tool-call', id: 't2', name: 'trial_formula', params: trial },
                    {
                      type: 'tool-call',
                      id: 'c',
                      name: 'create_formula_draft',
                      params: { name: '课堂考勤扣分', tests: [] },
                    },
                  ]),
                  parts('r2', 'tool', [
                    {
                      type: 'tool-result',
                      id: 't2',
                      name: 'trial_formula',
                      result: failing,
                      isFailure: true,
                    },
                  ]),
                  {
                    id,
                    role: 'tool',
                    status: null,
                    parts: {
                      content: [
                        {
                          content: [
                            {
                              type: 'tool-result',
                              id: 'c',
                              name: 'create_formula_draft',
                              result: { passed: 2 },
                            },
                          ],
                        },
                      ],
                    },
                    artifact: { trial: { passed: 2 } },
                  },
                ]
              : []),
            ...(stage === 3 ? [words('assistant', '已新建私有草稿，10 条示例全部通过。')] : []),
          ],
        }
      })
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(emptyManifest()) },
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
        assistant: {
          listCapabilities,
          createConversation: () => Effect.succeed({ id }),
          prepareText: () =>
            Effect.succeed({ reservationId: id, grant: { driver: 'test-text', payload: {} } }),
          completeText: () => Effect.succeed({ id }),
          sendMessage,
          answerQuestions,
          getConversation,
          listConversations: () =>
            Effect.succeed({
              items: [
                {
                  id,
                  title: '课堂考勤扣分',
                  titleSource: 'model',
                  lastActiveAt: new Date().toISOString(),
                  revision: 3,
                },
              ],
              nextCursor: null,
              displayName: '张三',
            }),
        },
      }),
      children: (
        <>
          <OpenAssistant />
          <Panel />
        </>
      ),
    })
    await page.getByRole('button', { name: 'AI 助手' }).click()
    await expect.element(page.getByTestId('assistant-notice')).toBeVisible()
    await page.getByRole('button', { name: 'the annex' }).click()
    await expect
      .element(page.getByTestId('assistant-deployment').getByText('Somebody'))
      .toBeVisible()
    await page.getByRole('dialog').getByRole('button').click()
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    await page.getByRole('button', { name: '开始使用' }).click()
    // greeted by name
    await expect.element(page.getByRole('heading', { name: '你好，张三' })).toBeVisible()
    await expect.element(page.getByTestId('assistant-input')).toBeVisible()
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { code: 'assistant.conversation', digest: 'v' } }),
    )
    openAssistant(request, [object])
    await expect.element(page.getByTestId('assistant-input')).toHaveValue(request)
    const attachment = new File(['test material'], 'rules.txt', { type: 'text/plain' })
    const files = new DataTransfer()
    files.items.add(attachment)
    const chooser = document.querySelector<HTMLInputElement>('input[type="file"]')!
    chooser.files = files.files
    chooser.dispatchEvent(new Event('change', { bubbles: true }))
    await expect.element(page.getByText('rules.txt')).toBeVisible()
    await page.viewport(390, 820)
    await page.getByTestId('assistant-send').click()
    await expect.element(page.getByText(request, { exact: true })).toBeVisible()
    const bar = page.getByTestId('assistant-bar')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await expect
      .element(page.getByTestId('assistant-current'))
      .toHaveTextContent('正在试算 10 条示例')
    await button('收起对话').click()
    await expect.element(bar).toHaveAttribute('data-state', 'running')
    phase = 2

    await expect.element(bar).toHaveAttribute('data-state', 'questions')

    await bar.click()
    await expect.element(page.getByTestId('assistant-questions')).toBeVisible()
    await expect
      .element(page.getByTestId('assistant-asking'))
      .toHaveTextContent('AI 向你提出了 2 个问题')
    dispose()
    expect(upload).toHaveBeenCalledOnce()
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ sources: [object], text: request, attachmentIds: [id] }),
      }),
    )
    // the questions stand over the input, which stays
    await expect.element(page.getByTestId('assistant-input')).toBeVisible()
    await expect.element(button('提交')).toBeDisabled()
    await expect.element(page.getByRole('radio', { name: '合并计数' })).not.toBeChecked()
    // choosing moves on to the question not yet answered
    await page.getByRole('radio', { name: '合并计数' }).click()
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
    localStorage.removeItem('assistant-width')

    await page.viewport(390, 820)
    await expect.element(button('提交')).toBeDisabled()
    // Other opens a field of its own; the input below stays for a note
    await page.getByRole('radio', { name: '其他' }).click()
    await page.getByRole('textbox', { name: '其他' }).fill('custom')
    await page.getByTestId('assistant-input').fill('note')
    await button('上一题').click()
    await expect.element(page.getByRole('radio', { name: '合并计数' })).toBeChecked()
    await button('下一题').click()
    await button('提交').click()
    const card = page.getByTestId('assistant-card')
    await expect.element(card.getByText('课堂考勤扣分', { exact: true })).toBeVisible()
    expect(answerQuestions).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          answers: [
            { callId: 'q', option: 0 },
            { callId: 'q2', text: 'custom\nnote' },
          ],
        }),
      }),
    )
    expect(card.element().textContent).not.toContain('Do not use as UI text')

    // every call shows as a line, the same failure twice as one; the notes
    // the assistant keeps for itself do not
    const steps = page.getByTestId('assistant-step')
    await expect.element(steps.nth(0)).toHaveTextContent('查找公式「考勤」没有找到')
    await expect.element(steps.nth(1)).toHaveTextContent('试算 2 条示例1 条未通过2 次')
    await expect.element(steps.nth(1)).toHaveAttribute('data-state', 'failed')
    await expect.element(steps.nth(2)).toHaveTextContent('新建草稿课堂考勤扣分')
    expect(steps.elements()).toHaveLength(3)
    // each answer stands under the question it answers, not as a message of the reader's
    const asked = page.getByTestId('assistant-asked')
    await expect
      .element(asked)
      .toHaveTextContent('迟到和早退怎样计数？合并计数不足三次如何处理？custom')
    expect(page.getByText(request, { exact: true }).elements()).toHaveLength(1)
    await button('收起对话').click()
    await expect.element(bar).toHaveAttribute('data-state', 'done')

    await bar.click()
    await page.viewport(1500, 900)
    await page.getByRole('button', { name: '新对话' }).click()
    await page.getByRole('button', { name: '对话历史' }).click()
    await page
      .getByTestId('assistant-history')
      .getByRole('button', { name: /^课堂考勤扣分/ })
      .click()
    await expect.element(card).toBeVisible()
    updateAssistant({ open: false })
  })

  it('confirms a draft from the tray, sets questions aside for a message, and renames', async () => {
    const id = crypto.randomUUID()
    const asked = crypto.randomUUID()
    let phase = 0,
      title = '考勤'
    const preview = {
      messageId: asked,
      type: 'formula',
      name: '课堂考勤扣分',
      passed: 6,
      failed: 0,
    }
    const sendMessage = vi.fn(() =>
      Effect.sync(() => {
        phase += 1
        return { id }
      }),
    )
    const resolveCreation = vi.fn(() =>
      Effect.sync(() => {
        phase = 2
        return { id }
      }),
    )
    const answerQuestions = vi.fn(() => Effect.succeed({ id }))
    const renameConversation = vi.fn((input: { payload: { title: string } }) =>
      Effect.sync(() => {
        title = input.payload.title
        return { id, title, titleSource: 'user', lastActiveAt: '', revision: phase }
      }),
    )
    const getConversation = () =>
      Effect.sync(() => ({
        conversation: { id, title, titleSource: 'model', lastActiveAt: '', revision: phase },
        next: null,
        turn: {
          id,
          current: null,
          status: ['completed', 'review', 'waiting', 'completed'][phase],
          stepLimit: false,
          errorCode: null,
        },
        work: {
          goal: '',
          decisions: [],
          sources: [],
          objects: [],
          progress: [],
          pendingCreation: phase === 1 ? preview : null,
          pending:
            phase === 2
              ? [
                  {
                    callId: 'q',
                    question: '迟到怎样计数？',
                    options: ['合并', '分别'],
                    allowText: true,
                  },
                ]
              : [],
        },
        messages:
          phase === 1
            ? [
                {
                  id: 'calls',
                  role: 'assistant',
                  status: null,
                  parts: {
                    content: [
                      {
                        content: [
                          {
                            type: 'tool-call',
                            id: 'c1',
                            name: 'create_formula_draft',
                            params: { name: '课堂考勤扣分' },
                          },
                          {
                            type: 'tool-call',
                            id: 'c2',
                            name: 'create_formula_draft',
                            params: { name: '课堂考勤扣分' },
                          },
                        ],
                      },
                    ],
                  },
                },
                {
                  id: asked,
                  role: 'tool',
                  status: null,
                  parts: {
                    content: [
                      {
                        content: [
                          {
                            type: 'tool-result',
                            id: 'c1',
                            name: 'create_formula_draft',
                            isFailure: true,
                            result: { error: 'creation-not-authorized' },
                          },
                        ],
                      },
                    ],
                  },
                },
                {
                  id: 'refused',
                  role: 'tool',
                  status: null,
                  parts: {
                    content: [
                      {
                        content: [
                          {
                            type: 'tool-result',
                            id: 'c2',
                            name: 'create_formula_draft',
                            isFailure: true,
                            result: { error: 'one-proposal-at-a-time' },
                          },
                        ],
                      },
                    ],
                  },
                },
              ]
            : [],
      }))
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(emptyManifest()) },
        llmFeatures: {
          notice: () => Effect.succeed({ seen: true, tips: [], digest: 'v' }),
          start: () => Effect.succeed({}),
        },
        assistant: {
          listCapabilities,
          createConversation: () => Effect.succeed({ id }),
          sendMessage,
          answerQuestions,
          resolveCreation,
          renameConversation,
          getConversation,
          listConversations: () =>
            Effect.succeed({ items: [], nextCursor: null, displayName: '张三' }),
        },
      }),
      children: <Panel />,
    })
    updateAssistant({ open: true })
    const input = page.getByTestId('assistant-input')
    await input.fill('起草一个考勤公式')
    await page.getByTestId('assistant-send').click()

    // the draft to confirm stands in the conversation; the input stays open
    // for what comes next, and sending waits for the reader's word
    const tray = page.getByTestId('assistant-tray')
    const held = page.getByTestId('assistant-creation')
    await expect.element(held.getByText('课堂考勤扣分', { exact: true })).toBeVisible()
    await expect.element(held.getByText('试算 6 条示例，全部通过')).toBeVisible()
    // the held call reads as waiting, once; the refused second one is not shown
    const steps = page.getByTestId('assistant-step')
    await expect.element(steps.first()).toHaveTextContent('新建草稿课堂考勤扣分等待你确认')
    expect(steps.all()).toHaveLength(1)
    await expect.element(steps.first()).toHaveAttribute('data-state', 'waiting')
    await expect.element(tray).not.toBeInTheDocument()
    await expect.element(input).toBeEnabled()
    await expect.element(page.getByTestId('assistant-send')).toBeDisabled()
    await held.getByRole('button', { name: '新建草稿' }).click()
    expect(resolveCreation).toHaveBeenCalledWith(
      expect.objectContaining({
        params: { id },
        payload: { messageId: asked, decision: 'create' },
      }),
    )

    // questions next; set aside, the input sends a message of the reader's own
    await expect.element(tray.getByRole('radio', { name: '合并' })).toBeVisible()
    await tray.getByRole('button', { name: '跳过，直接发消息' }).click()
    await expect.element(tray).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: '回答' })).toBeVisible()
    await input.fill('先按合并计数，其余我稍后补充')
    await page.getByTestId('assistant-send').click()
    expect(answerQuestions).not.toHaveBeenCalled()
    expect(sendMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ text: '先按合并计数，其余我稍后补充' }),
      }),
    )

    // renamed where the title stands
    await page.getByRole('button', { name: '更多' }).click()
    await page.getByRole('menuitem', { name: '重命名' }).click()
    const field = page.getByRole('textbox', { name: '重命名' })
    await field.fill('课堂考勤')
    await userEvent.keyboard('{Enter}')
    expect(renameConversation).toHaveBeenCalledWith(
      expect.objectContaining({ params: { id }, payload: { revision: 3, title: '课堂考勤' } }),
    )
    updateAssistant({ open: false })
  })

  it('says a change made on its own updated the draft, with no decision of the reader', async () => {
    const id = crypto.randomUUID()
    const made = crypto.randomUUID()
    const object = { type: 'formula', name: '课堂考勤扣分', id, version: '3' }
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(emptyManifest()) },
        llmFeatures: {
          notice: () => Effect.succeed({ seen: true, tips: [], digest: 'v' }),
          start: () => Effect.succeed({}),
        },
        assistant: {
          listCapabilities,
          listConversations: () =>
            Effect.succeed({
              items: [{ id, title: '考勤', titleSource: 'model', lastActiveAt: '', revision: 2 }],
              nextCursor: null,
              displayName: '张三',
            }),
          getConversation: () =>
            Effect.succeed({
              conversation: {
                id,
                title: '考勤',
                titleSource: 'model',
                lastActiveAt: '',
                revision: 2,
              },
              next: null,
              turn: { id, current: null, status: 'completed', stepLimit: false, errorCode: null },
              work: {
                goal: '',
                decisions: [],
                sources: [],
                objects: [object],
                pending: [],
                pendingCreation: null,
                progress: [
                  {
                    tool: 'propose_formula_change',
                    object,
                    messageId: made,
                    summary: '',
                    status: 'auto-applied',
                  },
                ],
              },
              messages: [
                ...Array.from({ length: 30 }, (_, i) => ({
                  id: `line-${String(i)}`,
                  role: 'assistant',
                  status: null,
                  parts: {
                    content: [{ content: [{ type: 'text', text: `第 ${String(i + 1)} 段说明` }] }],
                  },
                })),
                { id: made, role: 'tool', status: 'auto-applied', parts: { content: [] } },
              ],
            }),
        },
      }),
      children: <Panel />,
    })
    updateAssistant({ open: true })
    await page.getByRole('button', { name: '对话历史' }).click()
    await page.getByTestId('assistant-history').getByRole('button', { name: /^考勤/ }).click()
    const card = page.getByTestId('assistant-card')
    await expect.element(card.getByText('已自动更新为修订 3')).toBeVisible()
    await expect.element(page.getByTestId('assistant-decision')).not.toBeInTheDocument()

    // a long conversation opens on its newest line; scrolled up, a key leads back
    const thread = page.getByTestId('assistant-thread').element()
    const inView = (node: Element) => {
      const box = node.getBoundingClientRect()
      const frame = thread.getBoundingClientRect()
      return box.bottom <= frame.bottom + 1 && box.top >= frame.top - 1
    }
    expect(thread.scrollHeight).toBeGreaterThan(thread.clientHeight)
    await vi.waitFor(() => expect(inView(card.element())).toBe(true))
    await expect.element(page.getByTestId('assistant-latest')).not.toBeInTheDocument()
    thread.scrollTop = -thread.scrollHeight
    thread.dispatchEvent(new Event('scroll'))
    await expect.element(page.getByTestId('assistant-latest')).toBeVisible()
    await page.getByTestId('assistant-latest').click()
    await vi.waitFor(() => expect(inView(card.element())).toBe(true))
    await expect.element(page.getByTestId('assistant-latest')).not.toBeInTheDocument()
    updateAssistant({ open: false })
  })

  it('leads to what a step was about, saves a file sent with a message, and says what lapsed', async () => {
    const id = crypto.randomUUID()
    const formula = crypto.randomUUID()
    const proposed = crypto.randomUUID()
    const object = { type: 'formula', name: '学术讲座', id: formula, version: '3' }
    const part = (key: string, role: string, content: unknown[], more = {}) => ({
      id: key,
      role,
      status: null,
      parts: { content: [{ content }] },
      ...more,
    })
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: [
                {
                  id: 'probe/formula',
                  path: '/formulas/:formulaId',
                  layout: 'app-shell/v1',
                  object: { type: 'formula', param: 'formulaId' },
                },
              ],
            }),
        },
        llmFeatures: { notice: () => Effect.succeed({ seen: true, tips: [], digest: 'v' }) },
        assistant: {
          listCapabilities,
          listConversations: () =>
            Effect.succeed({
              items: [{ id, title: '讲座', titleSource: 'model', lastActiveAt: '', revision: 2 }],
              nextCursor: null,
              displayName: '张三',
            }),
          getConversation: () =>
            Effect.sync(() => ({
              conversation: {
                id,
                title: '讲座',
                titleSource: 'model',
                lastActiveAt: '',
                revision: 2,
              },
              next: null,
              turn: {
                id,
                current: null,
                status: 'interrupted',
                stepLimit: false,
                errorCode: 'capability-unavailable',
              },
              work: {
                goal: '',
                decisions: [],
                sources: [],
                objects: [object],
                pending: [],
                pendingCreation: null,
                pendingCapability: null,
                progress: [
                  {
                    tool: 'propose_formula_change',
                    object,
                    messageId: proposed,
                    summary: '',
                    status: 'expired',
                  },
                ],
              },
              messages: [
                part(
                  'user',
                  'user',
                  [
                    {
                      type: 'text',
                      text: `看下这份规则\n${JSON.stringify({ sources: [] })}\n${JSON.stringify({ attachmentId: 'a', text: '第一行\n第二行' })}`,
                    },
                  ],
                  { artifact: { text: '看下这份规则', attachments: ['规则.txt'] } },
                ),
                part('calls', 'assistant', [
                  {
                    type: 'tool-call',
                    id: 'r',
                    name: 'read_formula',
                    params: { functionId: formula },
                  },
                ]),
                part('read', 'tool', [{ type: 'tool-result', id: 'r', result: {} }], {
                  object: { type: 'formula', name: '学术讲座' },
                }),
                { id: proposed, role: 'tool', status: 'expired', parts: { content: [] } },
              ],
            })),
        },
      }),
      children: <Panel />,
    })
    updateAssistant({ open: true })
    await page.getByRole('button', { name: '对话历史' }).click()
    await page.getByTestId('assistant-history').getByRole('button', { name: /^讲座/ }).click()
    // by the id the call was given, though the step itself carries only a name
    await expect
      .element(page.getByTestId('assistant-step').getByRole('link', { name: '学术讲座' }))
      .toHaveAttribute('href', `/formulas/${formula}`)

    const card = page.getByTestId('assistant-card')
    await expect.element(card.getByText('已失效')).toBeVisible()
    // the reader decided nothing, and nothing says they did
    await expect.element(page.getByTestId('assistant-decision')).not.toBeInTheDocument()
    await expect.element(page.getByText(/可继续发送消息/)).toBeVisible()

    const made = vi.spyOn(URL, 'createObjectURL')
    const saved: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download)
    })
    await page.getByRole('button', { name: /规则\.txt/ }).click()
    expect(saved).toEqual(['规则.txt'])
    expect(await (made.mock.calls[0]![0] as Blob).text()).toBe('第一行\n第二行')
    click.mockRestore()
    made.mockRestore()
    updateAssistant({ open: false })
  })

  it('keeps what was written when the panel is drawn again under another shell', async () => {
    // a new shell draws a new panel, as a key change does here
    function Shells() {
      const [shell, move] = useState(0)
      return (
        <>
          <button type="button" onClick={() => move((n) => n + 1)}>
            换个布局
          </button>
          <Panel key={shell} />
        </>
      )
    }
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(emptyManifest()) },
        llmFeatures: {
          notice: () => Effect.succeed({ seen: true, tips: [], digest: 'v' }),
          start: () => Effect.succeed({}),
        },
        assistant: {
          listCapabilities,
          listConversations: () =>
            Effect.succeed({ items: [], nextCursor: null, displayName: '张三' }),
        },
      }),
      children: <Shells />,
    })
    updateAssistant({ open: true })
    await page.getByTestId('assistant-input').fill('先写一半')
    await page.getByRole('button', { name: '换个布局' }).click()
    await expect.element(page.getByTestId('assistant-input')).toHaveValue('先写一半')
    updateAssistant({ open: false })
  })

  it('points at what may not be sent for as long as it is still in the message', async () => {
    const id = crypto.randomUUID()
    const sendMessage = vi.fn(() =>
      Effect.fail(
        apiError('ASSISTANT_SENSITIVE_INPUT', {
          found: [
            { kind: 'identity', file: null, excerpt: '1101…002X' },
            { kind: 'secret', file: '说明.txt', excerpt: 'sk-Ab3d…' },
          ],
        }),
      ),
    )
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(emptyManifest()) },
        llmFeatures: {
          notice: () => Effect.succeed({ seen: true, tips: [], digest: 'v' }),
          start: () => Effect.succeed({}),
        },
        assistant: {
          listCapabilities,
          listConversations: () =>
            Effect.succeed({ items: [], nextCursor: null, displayName: '张三' }),
          createConversation: () => Effect.succeed({ id }),
          getConversation: () =>
            Effect.succeed({
              conversation: {
                id,
                title: '',
                titleSource: 'fallback',
                revision: 0,
                lastActiveAt: new Date().toISOString(),
              },
              next: null,
              turn: null,
              messages: [],
              work: {
                goal: '',
                pendingCreation: null,
                decisions: [],
                sources: [],
                objects: [],
                pending: [],
                progress: [],
              },
            }),
          sendMessage,
        },
      }),
      children: <Panel />,
    })
    updateAssistant({ open: true })
    const input = page.getByTestId('assistant-input')
    await input.fill('我的证件号码是 11010519491231002X')
    await page.getByTestId('assistant-send').click()
    const alert = page.getByRole('alert')
    await expect.element(alert).toMatchTextContent('消息中有证件号码（1101…002X），删除后才能发送')
    await expect
      .element(alert)
      .toMatchTextContent('文件「说明.txt」中有密钥（sk-Ab3d…），删除后才能发送')
    // what was written is back to be corrected
    await expect.element(input).toHaveValue('我的证件号码是 11010519491231002X')
    await input.fill('请核对我的信息')
    await expect.element(alert).not.toBeInTheDocument()
    updateAssistant({ open: false })
  })

  it('goes on saying an answer is on its way under another shell, with the panel put away', async () => {
    const id = '0193a9e2-7c4b-7d10-8f3e-1a2b3c4d5e6f'
    let status = 'running'
    function Shells() {
      const [shell, move] = useState(0)
      return (
        <div key={shell}>
          <button type="button" onClick={() => move((n) => n + 1)}>
            换个布局
          </button>
          <OpenAssistant />
          <Panel />
        </div>
      )
    }
    const conversation = {
      id,
      title: '讲座',
      titleSource: 'model',
      lastActiveAt: new Date().toISOString(),
      revision: 1,
    }
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(emptyManifest()) },
        llmFeatures: { notice: () => Effect.succeed({ seen: true, tips: [], digest: 'v' }) },
        assistant: {
          listCapabilities,
          listConversations: () =>
            Effect.succeed({ items: [conversation], nextCursor: null, displayName: '张三' }),
          getConversation: () =>
            Effect.sync(() => ({
              conversation,
              messages: [],
              next: null,
              turn: { id: 'turn', status, errorCode: null, current: null },
              work: { goal: '', decisions: [], objects: [], pending: [], progress: [] },
            })),
        },
      }),
      children: <Shells />,
    })
    const key = page.getByTestId('assistant-key')
    await key.click()
    await page.getByRole('button', { name: '对话历史' }).click()
    await page.getByText('讲座').click()
    await expect.element(key).toHaveAttribute('data-state', 'running')
    await key.click()
    await expect.element(page.getByTestId('assistant-panel')).not.toBeVisible()
    await page.getByRole('button', { name: '换个布局' }).click()
    await expect.element(key).toHaveAttribute('data-state', 'running')
    // a reload would find it as well, until there is nothing to wait for
    expect(document.cookie).toContain(id)
    status = 'completed'
    await expect.element(key).toHaveAttribute('data-state', 'done')
    await vi.waitFor(() => expect(document.cookie).not.toContain(id))
  })

  it('hands a request chosen from a menu to the reader, with the caret after it', async () => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(emptyManifest()) },
        llmFeatures: { notice: () => Effect.succeed({ seen: true, tips: [], digest: 'v' }) },
        assistant: {
          listCapabilities,
          listConversations: () =>
            Effect.succeed({ items: [], nextCursor: null, displayName: '张三' }),
        },
      }),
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
    const input = page.getByTestId('assistant-input')
    const choose = async () => {
      await page.getByRole('button', { name: '快捷' }).click()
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
    await page.getByRole('button', { name: '舍弃', exact: true }).click()
    await ready()
    updateAssistant({ open: false })
  })

  it('asks before an ability is used, keeps the answer where it was given, and takes it back', async () => {
    const id = crypto.randomUUID()
    const gate = crypto.randomUUID()
    let decision: 'allow' | 'decline' | null = null
    const resolveCapability = vi.fn((input: { payload: { decision: 'allow' | 'decline' } }) =>
      Effect.sync(() => {
        decision = input.payload.decision
        return { id }
      }),
    )
    const revokeCapability = vi.fn(() =>
      Effect.sync(() => {
        decision = null
        return { code: formula.code }
      }),
    )
    const notice = vi.fn(() =>
      Effect.succeed({
        seen: true,
        tips: [{ title: '输出仅供参考', body: '请核对', link: null }],
        digest: 'v',
      }),
    )
    const part = (key: string, role: string, content: object[], more: object = {}) => ({
      id: key,
      role,
      status: null,
      artifact: null,
      parts: { content: [{ content }] },
      ...more,
    })
    const client = fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      llmFeatures: { notice, start: () => Effect.succeed({}) },
      assistant: {
        listCapabilities: () =>
          Effect.sync(() => ({
            visible: true,
            capabilities: [formula],
            allowed: decision === 'allow' ? [formula] : [],
          })),
        resolveCapability,
        revokeCapability,
        createConversation: () => Effect.succeed({ id }),
        sendMessage: () => Effect.succeed({ id }),
        listConversations: () =>
          Effect.succeed({
            items: [{ id, title: '讲座', titleSource: 'model', lastActiveAt: '', revision: 1 }],
            nextCursor: null,
            displayName: '张三',
          }),
        getConversation: () =>
          Effect.sync(() => ({
            conversation: {
              id,
              title: '讲座',
              titleSource: 'model',
              lastActiveAt: '',
              revision: decision === null ? 1 : 2,
            },
            next: null,
            turn: {
              id,
              status: decision === null ? 'permission' : 'completed',
              current: null,
              stepLimit: false,
              errorCode: null,
            },
            work: {
              goal: '',
              decisions: [],
              sources: [],
              objects: [],
              progress: [],
              pending: [],
              pendingCreation: null,
              pendingCapability: decision === null ? { messageId: gate, ...formula } : null,
            },
            messages: [
              part(gate, 'assistant', [], {
                parts: { content: [] },
                artifact: { capability: formula.code, name: formula.name, decision },
              }),
              ...(decision === 'allow'
                ? [
                    part('calls', 'assistant', [
                      { type: 'tool-call', id: 'r', name: 'read_formula', params: {} },
                    ]),
                    part('results', 'tool', [{ type: 'tool-result', id: 'r', result: {} }], {
                      object: { type: 'formula', name: '学术讲座' },
                    }),
                  ]
                : []),
            ],
          })),
      },
    })
    await renderScreen({ client, children: <Panel /> })
    updateAssistant({ open: true })
    await page.getByRole('button', { name: '对话历史' }).click()
    await page.getByTestId('assistant-history').getByRole('button', { name: /^讲座/ }).click()
    const card = page.getByTestId('assistant-permission')
    await expect.element(card.getByText('服务商甲')).toBeVisible()
    // the card is the question; no line repeats it, and nothing is sent past it
    await expect.element(page.getByTestId('assistant-step')).not.toBeInTheDocument()
    await page.getByTestId('assistant-input').fill('接着说')
    await expect.element(page.getByTestId('assistant-send')).toBeDisabled()
    await card.getByRole('button', { name: '允许', exact: true }).click()
    expect(resolveCapability).toHaveBeenCalledWith(
      expect.objectContaining({
        params: { id },
        payload: { messageId: gate, decision: 'allow' },
      }),
    )
    await expect.element(card).not.toBeInTheDocument()
    const steps = page.getByTestId('assistant-step')
    await expect.element(steps.nth(0)).toHaveTextContent('你已允许使用「公式编写」')
    // the mark says how it went; the formula is named beside it
    await expect.element(steps.nth(1)).toHaveAttribute('data-state', 'done')
    await expect.element(steps.nth(1).getByTestId('assistant-object')).toHaveTextContent('学术讲座')

    await page.getByRole('button', { name: '更多' }).click()
    await page.getByRole('menuitem', { name: 'AI 使用说明' }).click()
    await expect.element(page.getByText('输出仅供参考')).toBeVisible()
    await page.getByTestId('assistant-allowed').getByRole('button').click()
    expect(revokeCapability).toHaveBeenCalledWith(
      expect.objectContaining({ params: { code: formula.code } }),
    )
    await expect.element(page.getByTestId('assistant-allowed')).not.toBeInTheDocument()
    updateAssistant({ open: false })
  })

  it('is not there at all while no ability is open to the reader', async () => {
    const notice = vi.fn(() => Effect.succeed({ seen: true, tips: [], digest: 'v' }))
    const asked = vi.fn(() => Effect.succeed({ visible: false, capabilities: [], allowed: [] }))
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(emptyManifest()) },
        llmFeatures: { notice },
        assistant: { listCapabilities: asked },
      }),
      children: (
        <>
          <OpenAssistant />
          <Panel />
        </>
      ),
    })
    await expect.poll(() => asked.mock.calls.length).toBeGreaterThan(0)
    await expect.element(page.getByTestId('assistant-key')).not.toBeInTheDocument()
    // and nothing is asked about it either
    expect(notice).not.toHaveBeenCalled()
  })
})
