import { Effect } from 'effect'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import type { RoundSettingContext } from '@qualy/plugin-assessment/surfaces'
import type { Policy } from '../src/client/api.ts'
import RoundChecks from '../src/client/round/RoundChecks.tsx'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// Whether a round has its claims read by a model, as whoever runs it meets it.

const BATCH = '01920000-0000-7000-8000-0000000000b1'

const policyOf = (more: Partial<Policy> = {}): Policy => ({
  enabled: false,
  open: true,
  mayEnable: true,
  filingFrom: '2027-01-04T01:00:00.000Z',
  filing: false,
  agreed: 0,
  declined: 0,
  checked: 0,
  failed: 0,
  terms: [
    { key: 'purpose:check.purpose', label: '核对是否一致' },
    { key: 'data:check.material:personal', label: '附件' },
  ],
  ...more,
})

const context: RoundSettingContext = {
  batch: { id: BATCH, name: '年度评价', people: 10 },
  editable: true,
  draw: ({ children }) => <section data-testid="part">{children}</section>,
}

const open = (
  first: Policy,
  { put, editable = true }: { put?: (enabled: boolean) => unknown; editable?: boolean } = {},
) => {
  let policy = first
  return renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      assessmentCheck: {
        getCheckPolicy: () => Effect.succeed(policy),
        putCheckPolicy: ({ payload }: { payload: { enabled: boolean } }) =>
          (put?.(payload.enabled) as Effect.Effect<Policy>) ??
          Effect.sync(() => (policy = { ...policy, enabled: payload.enabled })),
      },
    }),
    route: '/',
    routes: [{ path: '/', element: <RoundChecks context={{ ...context, editable }} /> }],
  })
}

const key = () => page.getByRole('switch')

describe('whether claims of a round are checked', () => {
  it('is turned on by one press, and off only after it was asked about', async () => {
    const put = vi.fn()
    await open(policyOf(), { put })
    await key().click()
    await expect.element(key()).toBeChecked()
    // on, it says how many people chose what, out of all there are
    await expect.element(page.getByText('共 10 人')).toBeVisible()
    await key().click()
    const dialog = page.getByRole('alertdialog')
    await expect.element(dialog).toBeVisible()
    expect(put.mock.calls).toEqual([[true]])
    await dialog.getByRole('button', { name: '停用' }).click()
    await expect.element(key()).not.toBeChecked()
    expect(put.mock.calls).toEqual([[true], [false]])
  })

  it('says why it cannot be turned on any more', async () => {
    await open(policyOf({ mayEnable: false, filing: true }))
    await expect.element(key()).toBeDisabled()
    await expect.element(page.getByText(/本批次不能再启用/)).toBeVisible()
  })

  it('stays as it is where the server refuses, and says so', async () => {
    await open(policyOf(), {
      put: () => Effect.fail(apiError('ASSESSMENT_CHECK_TOO_LATE')),
    })
    await key().click()
    await expect.element(page.getByText('填报已经开始，本批次不能再启用')).toBeVisible()
    await expect.element(key()).not.toBeChecked()
  })

  it('tells what people are told, under what each of it is about', async () => {
    await open(policyOf({ enabled: true, agreed: 7, declined: 1, checked: 12, failed: 2 }))
    await expect.element(page.getByText('12 条申报，另有 2 条未能核对')).toBeVisible()
    await page.getByRole('button', { name: '查看说明' }).click()
    const terms = page.getByRole('dialog', { name: 'AI 核对说明' })
    expect([...terms.element().querySelectorAll('dt, dd')].map((one) => one.textContent)).toEqual([
      '用途',
      '核对是否一致',
      '读取内容',
      '附件',
    ])
  })
})
