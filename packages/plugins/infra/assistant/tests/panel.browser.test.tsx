import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import { emptyManifest, fakeClient, renderScreen } from '@qualy/testkit/browser'
import '../../../../../apps/web/src/app.css'
import { registerUploadDriver } from '@qualy/plugin-storage/client'
import Panel, { OpenAssistant } from '../src/client/Panel.tsx'
import { openAssistant, updateAssistant } from '@qualy/web-runtime'

describe('docked assistant', () => {
  it('acknowledges the displayed terms, polls, answers by call id and restores a card from history', async () => {
    const id = crypto.randomUUID()
    const upload = vi.fn(async () => {})
    const dispose = registerUploadDriver({ driver: 'test-text', upload })
    let seen = false,
      phase = 0
    const object = { type: 'formula', name: 'My draft', id, version: '1' }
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
        if (phase === 1) phase = 2
        return {
          conversation: { title: 'Session', id, revision: stage },
          next: null,
          turn: {
            id,
            status: ['completed', 'running', 'waiting', 'completed'][stage],
            stepLimit: false,
            errorCode: null,
          },
          work: {
            goal: 'Score',
            decisions: [],
            sources: [],
            objects: [],
            pending:
              stage === 2
                ? [{ callId: 'q', question: 'Which?', options: ['A', 'B'], allowText: true }]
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
          messages:
            stage === 3
              ? [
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
              : [],
        }
      })
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(emptyManifest()) },
        llmFeatures: {
          notice: () =>
            Effect.succeed({ seen, conditions: [{ key: 'v', label: 'Notice' }], digest: 'v' }),
          start,
        },
        assistant: {
          createConversation: () => Effect.succeed({ id }),
          prepareText: () =>
            Effect.succeed({ reservationId: id, grant: { driver: 'test-text', payload: {} } }),
          completeText: () => Effect.succeed({ id }),
          sendMessage,
          answerQuestions,
          getConversation,
          listConversations: () =>
            Effect.succeed({ items: [{ id, title: 'Session' }], nextCursor: null }),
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
    await page.getByRole('button', { name: '开始使用' }).click()
    await expect.element(page.getByTestId('assistant-input')).toBeVisible()
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { code: 'assistant.conversation', digest: 'v' } }),
    )
    openAssistant('Check', [object])
    await expect.element(page.getByTestId('assistant-input')).toHaveValue('Check')
    const attachment = new File(['test material'], 'rules.txt', { type: 'text/plain' })
    const files = new DataTransfer()
    files.items.add(attachment)
    const chooser = document.querySelector<HTMLInputElement>('input[type="file"]')!
    chooser.files = files.files
    chooser.dispatchEvent(new Event('change', { bubbles: true }))
    await expect.element(page.getByText('rules.txt')).toBeVisible()
    await page.getByTestId('assistant-send').click()
    await expect.element(page.getByTestId('assistant-questions')).toBeVisible()
    dispose()
    expect(upload).toHaveBeenCalledOnce()
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ sources: [object], text: 'Check', attachmentId: id }),
      }),
    )
    const answer = page.getByRole('button', { name: '提交回答并继续' })
    await expect.element(answer).toBeDisabled()
    await page.getByRole('textbox', { name: 'Which?' }).fill('custom')
    await answer.click()
    const card = page.getByTestId('assistant-card')
    await expect.element(card.getByText('My draft', { exact: true })).toBeVisible()
    expect(answerQuestions).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ answers: [{ callId: 'q', text: 'custom' }] }),
      }),
    )
    expect(card.element().textContent).not.toContain('Do not use as UI text')
    await expect.element(page.getByTestId('assistant-step')).not.toHaveAttribute('open')
    await page.getByRole('button', { name: '新对话' }).click()
    await page.getByRole('button', { name: '对话历史' }).click()
    await page.getByRole('button', { name: 'Session' }).click()
    await expect.element(card).toBeVisible()
    updateAssistant({ open: false })
  })
})
