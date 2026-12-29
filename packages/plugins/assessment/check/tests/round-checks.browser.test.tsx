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
  repeats: null,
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

interface Wanted {
  readonly enabled: boolean
  readonly repeats: { readonly batchIds: readonly string[] } | null
}
/** rounds that have people in common with this one */
const ROUNDS = [
  { id: '01920000-0000-7000-8000-0000000000b2', name: '上一年度评价', people: 9 },
  { id: '01920000-0000-7000-8000-0000000000b3', name: '推荐评审', people: 3 },
]

const context: RoundSettingContext = {
  batch: { id: BATCH, name: '年度评价', people: 10 },
  editable: true,
  draw: ({ children }) => <section data-testid="part">{children}</section>,
}

const open = (
  first: Policy,
  { put, editable = true }: { put?: (wanted: Wanted) => unknown; editable?: boolean } = {},
) => {
  let policy = first
  return renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      assessmentCheck: {
        getCheckPolicy: () => Effect.succeed(policy),
        putCheckPolicy: ({ payload }: { payload: Wanted }) =>
          (put?.(payload) as Effect.Effect<Policy>) ??
          Effect.sync(
            () =>
              (policy = {
                ...policy,
                enabled: payload.enabled,
                repeats: payload.repeats && {
                  rounds: ROUNDS.filter(({ id }) => payload.repeats!.batchIds.includes(id)),
                  open: true,
                },
              }),
          ),
        listCheckRounds: ({ query }: { query: { search?: string } }) => {
          const items = ROUNDS.filter(({ name }) => name.includes(query.search ?? ''))
          return Effect.succeed({ items, total: items.length, page: 1, pageSize: 30 })
        },
      },
    }),
    route: '/',
    routes: [{ path: '/', element: <RoundChecks context={{ ...context, editable }} /> }],
  })
}

const key = () => page.getByRole('switch', { name: '启用 AI 审核建议' })
const repeats = () => page.getByRole('switch', { name: '检查重复申报' })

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
    expect(put.mock.calls).toEqual([[{ enabled: true, repeats: null }]])
    await dialog.getByRole('button', { name: '停用' }).click()
    await expect.element(key()).not.toBeChecked()
    expect(put.mock.calls).toEqual([
      [{ enabled: true, repeats: null }],
      [{ enabled: false, repeats: null }],
    ])
  })

  it('holds claims against no other round until one is chosen', async () => {
    const put = vi.fn()
    await open(policyOf({ enabled: true }), { put })
    await expect.element(repeats()).not.toBeChecked()
    await repeats().click()
    await expect.element(repeats()).toBeChecked()
    const part = page.getByTestId('check-repeats')
    await expect.element(part.getByText('仅本批次')).toBeVisible()
    expect(page.getByTestId('check-repeats-wait').elements()).toHaveLength(0)

    await part.getByRole('button', { name: '更改' }).click()
    const dialog = page.getByRole('dialog', { name: '选择比对的批次' })
    await expect.element(dialog.getByText('9 人相同')).toBeVisible()
    await dialog.getByRole('checkbox', { name: /上一年度评价/ }).click()
    // what is chosen counts once it is taken
    expect(put.mock.calls).toHaveLength(1)
    await dialog.getByRole('button', { name: '确定' }).click()
    await expect.element(dialog).not.toBeInTheDocument()
    await expect.element(part.getByText('本批次和 1 个其他批次')).toBeVisible()
    await expect.element(part.getByRole('listitem')).toHaveTextContent('上一年度评价')
    expect(put.mock.calls.map(([wanted]) => wanted.repeats)).toEqual([
      { batchIds: [] },
      { batchIds: [ROUNDS[0]!.id] },
    ])
  })

  it('finds a round among many by its name, and keeps what was chosen before', async () => {
    const put = vi.fn()
    await open(
      policyOf({
        enabled: true,
        repeats: { rounds: [{ id: ROUNDS[0]!.id, name: '上一年度评价' }], open: true },
      }),
      { put },
    )
    await page.getByRole('button', { name: '更改' }).click()
    const dialog = page.getByRole('dialog', { name: '选择比对的批次' })
    await expect.element(dialog.getByRole('checkbox', { name: /上一年度评价/ })).toBeChecked()
    await dialog.getByRole('searchbox').fill('推荐')
    await expect.poll(() => dialog.getByRole('checkbox').elements()).toHaveLength(1)
    await dialog.getByRole('checkbox', { name: /推荐评审/ }).click()
    await dialog.getByRole('searchbox').fill('没有的')
    await expect.element(dialog.getByText('没有符合条件的批次')).toBeVisible()
    await dialog.getByRole('button', { name: '确定' }).click()
    await expect.poll(() => put.mock.calls.length).toBe(1)
    expect(put.mock.calls[0]![0].repeats.batchIds.toSorted()).toEqual(ROUNDS.map(({ id }) => id))
  })

  it('says so where the institution has yet to confirm what that takes', async () => {
    await open(policyOf({ enabled: true, repeats: { rounds: [], open: false } }))
    await expect.element(repeats()).toBeChecked()
    await expect.element(page.getByTestId('check-repeats-wait')).toBeVisible()
  })

  it('is no question where nothing is checked at all', async () => {
    await open(policyOf())
    await expect.element(key()).toBeVisible()
    expect(repeats().elements()).toHaveLength(0)
  })

  it('says why it cannot be turned on any more', async () => {
    await open(policyOf({ mayEnable: false, filing: true }))
    await expect.element(key()).toBeDisabled()
    await expect.element(page.getByText(/本批次无法再启用/)).toBeVisible()
  })

  it('stays as it is where the server refuses, and says so', async () => {
    await open(policyOf(), {
      put: () => Effect.fail(apiError('ASSESSMENT_CHECK_TOO_LATE')),
    })
    await key().click()
    await expect.element(page.getByText('填报已经开始，本批次无法再启用')).toBeVisible()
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
