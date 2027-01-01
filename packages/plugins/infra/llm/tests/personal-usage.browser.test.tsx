import { Effect } from 'effect'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import type { PersonalView } from '../src/api.ts'
import OwnUsage from '../src/client/personal/OwnUsage.tsx'
import PersonUsage from '../src/client/personal/PersonUsage.tsx'
import PersonUsageEnd from '../src/client/personal/PersonUsageEnd.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// How much of their own somebody has used: under their account, and beside who
// they are for whoever administers AI, who can set it back.

const share = (over: Partial<PersonalView> = {}): PersonalView => ({
  days: 30,
  used: 36,
  spent: false,
  backOn: null,
  unlimited: null,
  ...over,
})
const client = (llmFeatures: Record<string, unknown>) =>
  fakeClient({
    app: { getManifest: () => Effect.succeed(emptyManifest()) },
    llmFeatures,
  })
const own = (allowance: PersonalView | null) =>
  renderScreen({
    client: client({ ownAllowance: () => Effect.succeed({ allowance }) }),
    children: <OwnUsage />,
  })

const person = { userId: 'u-1', name: '林知远', onSection: () => {} }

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

  it('says that no limit of their own holds them, and no share', async () => {
    await own(share({ unlimited: 'granted' }))
    await expect.element(page.getByText('不限个人额度，以机构总额度为准。')).toBeVisible()
    await expect.element(page.getByText('36%')).not.toBeInTheDocument()
  })

  it('is lifted once that is confirmed, and put back at once', async () => {
    let unlimited: PersonalView['unlimited'] = null
    const limitAllowance = vi.fn(({ payload }: { payload: { limited: boolean } }) =>
      Effect.sync(() => {
        unlimited = payload.limited ? null : 'granted'
        return { ok: true as const }
      }),
    )
    await renderScreen({
      client: client({
        personAllowance: () => Effect.sync(() => ({ allowance: share({ unlimited }) })),
        limitAllowance,
      }),
      children: <PersonUsage context={{ ...person, onChanged: () => {} }} />,
    })
    const free = page.getByRole('switch', { name: '不限个人额度' })
    await expect.element(free).not.toBeChecked()
    await free.click()
    expect(limitAllowance).not.toHaveBeenCalled()
    await page.getByRole('alertdialog').getByRole('button', { name: '不再限制' }).click()
    await expect.element(free).toBeChecked()
    // there is nothing it would count against
    await expect.element(page.getByRole('button', { name: '重置' })).not.toBeInTheDocument()
    await free.click()
    await expect.element(free).not.toBeChecked()
    expect(limitAllowance.mock.calls.map(([{ payload }]) => payload.limited)).toEqual([false, true])
  })

  it('has nothing to decide for whoever administers AI', async () => {
    await renderScreen({
      client: client({
        personAllowance: () => Effect.succeed({ allowance: share({ unlimited: 'manager' }) }),
      }),
      children: <PersonUsage context={{ ...person, onChanged: () => {} }} />,
    })
    await expect.element(page.getByText(/具有“管理 AI 辅助”权限的用户/)).toBeVisible()
    await expect.element(page.getByRole('switch')).not.toBeInTheDocument()
    await expect.element(page.getByRole('button')).not.toBeInTheDocument()
  })
})
