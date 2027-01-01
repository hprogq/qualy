import { Effect } from 'effect'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import type { ShareView } from '../src/api.ts'
import OwnUsage from '../src/client/personal/OwnUsage.tsx'
import PersonUsage from '../src/client/personal/PersonUsage.tsx'
import PersonUsageEnd from '../src/client/personal/PersonUsageEnd.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// How much of their own somebody has used: under their account, and beside who
// they are for whoever administers AI, who can set it back.

const share = (over: Partial<ShareView> = {}): ShareView => ({
  days: 30,
  used: 36,
  spent: false,
  backOn: null,
  ...over,
})
const client = (llmFeatures: Record<string, unknown>) =>
  fakeClient({
    app: { getManifest: () => Effect.succeed(emptyManifest()) },
    llmFeatures,
  })
const own = (allowance: ShareView | null) =>
  renderScreen({
    client: client({ ownAllowance: () => Effect.succeed({ allowance }) }),
    children: <OwnUsage />,
  })

describe('what somebody has used of AI', () => {
  it('is a share of what they may, and nothing for whoever has none', async () => {
    await own(share())
    await expect.element(page.getByText('AI 用量')).toBeVisible()
    await expect.element(page.getByText('36%')).toBeVisible()
    await expect.element(page.getByText('近 30 天的用量')).toBeVisible()
    await expect.element(page.getByRole('button')).not.toBeInTheDocument()
  })

  it('is not spoken of to whoever cannot use any', async () => {
    const read = vi.fn(() => Effect.succeed({ allowance: null }))
    await renderScreen({ client: client({ ownAllowance: read }), children: <OwnUsage /> })
    await vi.waitFor(() => expect(read).toHaveBeenCalled())
    await expect.element(page.getByText('AI 用量')).not.toBeInTheDocument()
  })

  it('says when there is some again', async () => {
    await own(share({ used: 100, spent: true, backOn: '2027-01-20T04:00:00.000Z' }))
    await expect.element(page.getByText(/额度已用完，预计 .*1月20日起逐步恢复/)).toBeVisible()
  })

  it.each([
    ['beside who they are', PersonUsage],
    ['under who they are, on a phone', PersonUsageEnd],
  ])('is set back once that is confirmed, %s', async (_, Part) => {
    let used = 80
    const resetAllowance = vi.fn(() =>
      Effect.sync(() => {
        used = 0
        return { ok: true as const }
      }),
    )
    const onChanged = vi.fn()
    await renderScreen({
      client: client({
        personAllowance: () => Effect.sync(() => ({ allowance: share({ used }) })),
        resetAllowance,
      }),
      children: (
        <Part context={{ userId: 'u-1', name: '林知远', onSection: () => {}, onChanged }} />
      ),
    })
    await page.getByRole('button', { name: '重置' }).click()
    const asked = page.getByRole('alertdialog')
    await expect.element(asked.getByText('重置林知远的 AI 用量？')).toBeVisible()
    expect(resetAllowance).not.toHaveBeenCalled()
    await asked.getByRole('button', { name: '重置' }).click()
    await expect.element(page.getByText('0%')).toBeVisible()
    expect(resetAllowance).toHaveBeenCalledWith(
      expect.objectContaining({ params: { userId: 'u-1' } }),
    )
    expect(onChanged).toHaveBeenCalled()
    // a share under one of a hundred reads as none, and can be set back as well
    await expect.element(page.getByRole('button', { name: '重置' })).toBeVisible()
  })
})
