import ItemProposalsPage from '../src/client/ItemProposalsPage.tsx'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The drafting screen: rules go in and the run is read back; a draft says
// what it rests on and what keeps it from being adopted; adopting sends the
// revision that was read under one key; and where the institution has not
// turned models on, there is nothing to start.

const BATCH_ID = '01930000-0000-7000-8000-000000000001'
const RUN_ID = '01930000-0000-7000-8000-000000000002'
const CANDIDATE_ID = '01930000-0000-7000-8000-000000000003'
const GROUP_ID = '01930000-0000-7000-8000-000000000004'
const SOURCE_ID = '01930000-0000-7000-8000-000000000005'

const run = {
  id: RUN_ID,
  status: 'succeeded' as const,
  createdAt: '2026-12-19T08:00:00.000Z',
  finishedAt: '2026-12-19T08:00:20.000Z',
  errorCode: null,
  steps: [
    { code: 'queued', at: '2026-12-19T08:00:00.000Z' },
    { code: 'done', at: '2026-12-19T08:00:20.000Z' },
  ],
}

const proposal = {
  title: '无偿献血',
  description: null,
  channel: 'participant' as const,
  maxEntries: 1,
  fields: [],
  scoring: { kind: 'fixed' as const, value: '1', intent: null },
  aggregator: 'sum' as const,
  groupHint: '品德行为表现',
  references: [{ clause: '第四条（三）1（2）', quote: '凭献血证期末加 1 分' }],
  unresolved: [],
}

const candidate = (over: Record<string, unknown> = {}) => ({
  id: CANDIDATE_ID,
  revision: 1,
  author: 'model' as const,
  proposal,
  scoreGroupId: GROUP_ID,
  policyItemId: SOURCE_ID,
  level: 'adoptable' as const,
  blockers: [],
  issues: [],
  adoption: null,
  ...over,
})

const detail = (candidates: readonly unknown[]) => ({
  run,
  candidates,
  options: {
    groups: [{ id: GROUP_ID, name: '品德行为表现' }],
    policySources: [{ id: SOURCE_ID, title: '退役复学' }],
  },
})

const screen = (assist: Record<string, unknown>) =>
  renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [
              {
                id: 'assessment-assist/item-proposals',
                path: '/assessment/batches/:batchId/item-proposals',
                layout: 'admin',
              },
              {
                id: 'assessment/batch-items',
                path: '/assessment/batches/:batchId/items',
                layout: 'admin',
              },
            ],
          }),
      },
      assist: {
        listItemProposals: () =>
          Effect.succeed({
            availability: { state: 'ready', images: true },
            items: [run],
            nextCursor: null,
          }),
        getItemProposal: () => Effect.succeed(detail([candidate()])),
        startItemProposal: () => Effect.succeed(run),
        reviseItemCandidate: () => Effect.never,
        adoptItemCandidate: () => Effect.never,
        ...assist,
      },
    }),
    routes: [
      { path: '/assessment/batches/:batchId/item-proposals', element: <ItemProposalsPage /> },
    ],
    route: `/assessment/batches/${BATCH_ID}/item-proposals`,
  })

describe('the drafting screen', () => {
  it('sends the pasted rules, and adopts the revision it shows under one key', async () => {
    const start = vi.fn(() => Effect.succeed(run))
    const adopt = vi.fn(() =>
      Effect.succeed({
        itemId: '01930000-0000-7000-8000-000000000009',
        itemState: 'openable' as const,
      }),
    )
    await screen({ startItemProposal: start, adoptItemCandidate: adopt })
    await page.getByRole('textbox', { name: '粘贴原文' }).fill('凭献血证期末加 1 分')
    await page.getByRole('button', { name: '生成草稿' }).click()
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({
        params: { batchId: BATCH_ID },
        payload: { text: '凭献血证期末加 1 分' },
      }),
    )
    await expect.element(page.getByTestId('assist-candidate')).toBeVisible()
    await page.getByRole('button', { name: '采用为草稿题目' }).click()
    expect(adopt).toHaveBeenCalledWith(
      expect.objectContaining({
        params: { candidateId: CANDIDATE_ID },
        payload: expect.objectContaining({ revision: 1 }),
      }),
    )
  })

  it('says what keeps a draft from being adopted, and offers no way to adopt it', async () => {
    await screen({
      getItemProposal: () =>
        Effect.succeed(
          detail([
            candidate({
              level: 'blocked',
              blockers: ['needs-formula', 'unresolved-blocking'],
              proposal: {
                ...proposal,
                scoring: { kind: 'formula', value: null, intent: '按最高职务取上限' },
                unresolved: [{ topic: '裁量', detail: '须人工判断', blocking: true }],
              },
            }),
          ]),
        ),
    })
    await expect.element(page.getByTestId('assist-blockers')).toBeVisible()
    await expect.element(page.getByTestId('assist-unresolved')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '采用为草稿题目' })).toBeDisabled()
  })

  it('offers nothing to start where models are not turned on', async () => {
    await screen({
      listItemProposals: () =>
        Effect.succeed({ availability: { state: 'tenant-disabled' }, items: [], nextCursor: null }),
    })
    await expect.element(page.getByText('本机构尚未启用 AI 辅助，请联系机构管理员')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '生成草稿' })).not.toBeInTheDocument()
  })

  it('rotates the idempotency key on manual retry after a 409 key conflict without auto-submitting', async () => {
    const calls: Array<{
      readonly params: { readonly candidateId: string }
      readonly payload: { readonly revision: number; readonly idempotencyKey: string }
    }> = []
    await screen({
      adoptItemCandidate: (request: {
        readonly params: { readonly candidateId: string }
        readonly payload: { readonly revision: number; readonly idempotencyKey: string }
      }) => {
        calls.push(request)
        return calls.length === 1
          ? Effect.fail({ _tag: 'ASSIST_IDEMPOTENCY_KEY_REUSED' as const })
          : Effect.succeed({
              itemId: '01930000-0000-7000-8000-000000000009',
              itemState: 'openable' as const,
            })
      },
    })
    await expect.element(page.getByTestId('assist-candidate')).toBeVisible()
    const adopt = page.getByRole('button', { name: '采用为草稿题目' })
    await adopt.click()
    await expect.element(adopt).toBeEnabled()
    expect(calls).toHaveLength(1)

    await adopt.click()
    await expect.poll(() => calls.length).toBe(2)
    for (const call of calls) {
      expect(call.params.candidateId).toBe(CANDIDATE_ID)
      expect(call.payload.revision).toBe(1)
      expect(call.payload.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/i)
    }
    expect(calls[1]!.payload.idempotencyKey).not.toBe(calls[0]!.payload.idempotencyKey)
  })

  it('shows deleted or unavailable adopted states without rendering a broken link, while keeping openable links active', async () => {
    await screen({
      getItemProposal: () =>
        Effect.succeed(
          detail([
            candidate({
              id: '01930000-0000-7000-8000-000000000011',
              level: 'adopted',
              adoption: {
                itemId: '01930000-0000-7000-8000-000000000021',
                revision: 1,
                adoptedAt: '2026-12-21T08:00:00.000Z',
                itemState: 'deleted',
              },
            }),
            candidate({
              id: '01930000-0000-7000-8000-000000000012',
              level: 'adopted',
              adoption: {
                itemId: '01930000-0000-7000-8000-000000000022',
                revision: 1,
                adoptedAt: '2026-12-21T08:00:00.000Z',
                itemState: 'unavailable',
              },
            }),
            candidate({
              id: '01930000-0000-7000-8000-000000000013',
              level: 'adopted',
              adoption: {
                itemId: '01930000-0000-7000-8000-000000000023',
                revision: 1,
                adoptedAt: '2026-12-21T08:00:00.000Z',
                itemState: 'openable',
              },
            }),
          ]),
        ),
    })

    await expect.element(page.getByText('原草稿题目已删除')).toBeVisible()
    await expect.element(page.getByText('无法打开已采用的题目')).toBeVisible()
    // Exactly one link exists (for the openable item only)
    const links = page.getByRole('link', { name: '前往题目设置' })
    await expect.element(links).toBeVisible()
  })
})
