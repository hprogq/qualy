import AiAssistPage from '../src/client/AiAssistPage.tsx'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The AI switch screen: it confirms only the notice the reader was shown,
// with the box under it ticked, and offers nothing to turn on where the
// deployment cannot disclose what it would send.

const off = {
  state: 'off' as const,
  environment: 'development' as const,
  sample: true,
  blockers: [] as ('no-features' | 'unconfigured' | 'operator-missing')[],
  current: null,
  prefill: { legalName: '示范大学', department: '', contact: '' },
}

const notice = {
  title: 'AI 辅助功能启用须知',
  version: '版本 2026-12',
  intro: '启用后……',
  sampleNote: '开发环境',
  facts: [{ label: '机构', lines: ['示范大学'] }],
  sections: [{ heading: '一、发送的资料', paragraphs: ['章程整理'] }],
  declaration: '本人已阅读本须知，确认已获本机构授权启用上表所列功能。',
}

const DIGEST = 'a'.repeat(64)

/** every call the screen may bind, each answering as a quiet server would */
const llm = (overrides: Record<string, unknown>) => ({
  getTenantAi: () => Effect.succeed(off),
  listTenantAiConfirmations: () => Effect.succeed({ items: [], nextCursor: null }),
  getTenantAiConfirmation: () => Effect.never,
  previewTenantNotice: () => Effect.never,
  enableTenantAi: () => Effect.never,
  updateTenantAiDetails: () => Effect.never,
  disableTenantAi: () => Effect.never,
  ...overrides,
})

describe('the AI assist screen', () => {
  it('turns AI on with the digest of the notice it showed, once the box is ticked', async () => {
    const preview = vi.fn(() => Effect.succeed({ notice, digest: DIGEST }))
    const enable = vi.fn(() => Effect.succeed({ ...off, state: 'on' as const }))
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(emptyManifest()) },
        llmFeatures: { features: () => Effect.succeed([]) },
        llm: llm({ previewTenantNotice: preview, enableTenantAi: enable }),
      }),
      children: <AiAssistPage />,
    })
    await page.getByRole('button', { name: '启用' }).click()
    await expect.element(page.getByRole('textbox', { name: '机构全称' })).toHaveValue('示范大学')
    await page.getByRole('textbox', { name: '责任部门' }).fill('学生工作部')
    await page.getByRole('textbox', { name: '公开联系方式' }).fill('ai@university.example')
    await page.getByRole('button', { name: '预览须知' }).click()
    expect(preview).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: {
          legalName: '示范大学',
          department: '学生工作部',
          contact: 'ai@university.example',
        },
      }),
    )
    await expect.element(page.getByTestId('ai-notice')).toBeVisible()
    const confirm = page.getByRole('button', { name: '确认并启用' })
    // nothing is confirmed by default
    await expect.element(confirm).toBeDisabled()
    await page.getByTestId('ai-declaration').click()
    await confirm.click()
    expect(enable).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: {
          details: {
            legalName: '示范大学',
            department: '学生工作部',
            contact: 'ai@university.example',
          },
          digest: DIGEST,
          accepted: true,
        },
      }),
    )
  })

  it('says why it cannot be turned on, and offers no way to', async () => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(emptyManifest()) },
        llmFeatures: { features: () => Effect.succeed([]) },
        llm: llm({
          getTenantAi: () => Effect.succeed({ ...off, blockers: ['no-features' as const] }),
        }),
      }),
      children: <AiAssistPage />,
    })
    await expect.element(page.getByTestId('ai-blockers')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '启用' })).not.toBeInTheDocument()
  })
})

it('distinguishes an added category from a changed region before reconfirmation', async () => {
  const feature = {
    code: 'assistant.conversation',
    state: 'paused',
    available: true,
    name: 'Assistant',
    conditions: [
      { key: 'region:b', label: 'Region B' },
      { key: 'data:formula', label: 'Formula' },
    ],
    added: ['region:b', 'data:formula'],
    removed: ['region:a'],
  }
  await renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      llm: llm({}),
      llmFeatures: { features: () => Effect.succeed([feature]) },
    }),
    children: <AiAssistPage />,
  })
  await page.getByRole('button', { name: '重新确认' }).click()
  const dialog = page.getByRole('dialog')
  await expect.element(dialog).toBeVisible()
  expect(dialog.element().textContent).toMatch(/有变化.*Region B/)
  expect(dialog.element().textContent).toMatch(/新增.*Formula/)
  expect(dialog.element().textContent).toMatch(/已移除.*数据处理地点.*a/)
})
