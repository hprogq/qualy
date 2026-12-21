import ItemProposalsPage from '../src/client/ItemProposalsPage.tsx'
import ItemDraftSourceBridge from '../src/client/ItemDraftSourceBridge.tsx'
import ItemOriginBanner from '../src/client/ItemOriginBanner.tsx'
import type { ExternalDraftSeed } from '@qualy/plugin-assessment/surfaces'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The drafting screen and editor handoff bridges: rules go in and candidates
// come back with citations, non-blocking verification hints, and open policy
// points; adopting always routes into the unified item editor (even on an empty
// batch with zero existing items); the bridge manages idempotency-key rotation
// and two-admin conflicts; and the origin strip links saved items back to their
// AI drafting run.

const BATCH_ID = '01930000-0000-7000-8000-000000000001'
const RUN_ID = '01930000-0000-7000-8000-000000000002'
const CANDIDATE_ID = '01930000-0000-7000-8000-000000000003'
const GROUP_ID = '01930000-0000-7000-8000-000000000004'
const ITEM_ID = '01930000-0000-7000-8000-000000000009'
const ITEM_REV_ID = '01930000-0000-7000-8000-000000000010'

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
  fields: [
    {
      key: 'donated-on',
      type: 'date' as const,
      label: '献血日期',
      required: true,
      options: null,
      inMaterialRange: true,
      maxCount: null,
    },
  ],
  scoring: { kind: 'fixed' as const, value: '1', intent: null },
  aggregator: 'sum' as const,
  groupHint: '品德行为表现',
  references: [{ clause: '第四条（三）1（2）', quote: '凭献血证期末加 1 分' }],
  verificationHints: ['核对献血证原件'],
  unresolved: [],
}

const candidate = (over: Record<string, unknown> = {}) => ({
  id: CANDIDATE_ID,
  revision: 1,
  author: 'model' as const,
  proposal,
  scoreGroupId: GROUP_ID,
  policyItemId: null,
  level: 'adoptable' as const,
  blockers: [],
  policyQuestions: [],
  issues: [],
  adoption: null,
  ...over,
})

const detail = (candidates: readonly unknown[]) => ({
  run,
  candidates,
  options: {
    groups: [{ id: GROUP_ID, name: '品德行为表现' }],
    policySources: [],
  },
})

const manifestPages = [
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
]

const screen = (assist: Record<string, unknown>) =>
  renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: manifestPages,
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
        getItemCandidate: () =>
          Effect.succeed({
            run,
            candidate: candidate(),
            options: { groups: [{ id: GROUP_ID, name: '品德行为表现' }], policySources: [] },
          }),
        getItemProvenance: () => Effect.succeed({ provenance: null }),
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

const sampleEditorPayload = {
  itemType: 'evidence',
  title: '无偿献血',
  scoreGroupId: GROUP_ID,
  maxEntries: 1,
  config: {
    entryChannels: ['participant' as const],
    formConfig: { fields: [] },
    scoringConfig: {
      calculator: { ref: 'fixed@1', config: { value: '1' } },
      aggregator: { ref: 'sum@1', config: {} },
    },
    reviewPolicy: { normal: { stages: [] }, escalation: { stages: [] } },
  },
}

describe('the drafting screen', () => {
  it('sends pasted rules and hands off an empty-batch candidate into the unified item editor without a card mini-form', async () => {
    const start = vi.fn(() => Effect.succeed(run))
    await screen({ startItemProposal: start })
    await page.getByRole('textbox', { name: '粘贴原文' }).fill('凭献血证期末加 1 分')
    await page.getByRole('button', { name: '生成草稿' }).click()
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({
        params: { batchId: BATCH_ID },
        payload: { text: '凭献血证期末加 1 分' },
      }),
    )
    await expect.element(page.getByTestId('assist-candidate')).toBeVisible()
    await expect.element(page.getByTestId('assist-verification-hints')).toBeVisible()
    await expect.element(page.getByText('核对献血证原件')).toBeVisible()
    // Card mini-form buttons are gone; unified handoff link opens the item editor
    await expect
      .element(page.getByRole('button', { name: '采用为草稿题目' }))
      .not.toBeInTheDocument()
    const editorLink = page.getByRole('link', { name: '进入题目编辑器核对并保存' })
    await expect.element(editorLink).toBeVisible()
    await expect
      .element(editorLink)
      .toHaveAttribute(
        'href',
        `/assessment/batches/${BATCH_ID}/items?draftSource=${encodeURIComponent(`assist:${CANDIDATE_ID}:1`)}`,
      )
  })

  it('says what keeps a formula draft from being opened in the editor, and offers no handoff link', async () => {
    await screen({
      getItemProposal: () =>
        Effect.succeed(
          detail([
            candidate({
              level: 'blocked',
              blockers: ['needs-formula'],
              proposal: {
                ...proposal,
                scoring: { kind: 'formula', value: null, intent: '按最高职务取上限' },
                verificationHints: [],
                unresolved: [{ topic: '裁量', detail: '须人工判断', blocking: true }],
              },
            }),
          ]),
        ),
    })
    await expect.element(page.getByTestId('assist-blockers')).toBeVisible()
    await expect.element(page.getByTestId('assist-unresolved')).toBeVisible()
    await expect
      .element(page.getByRole('link', { name: '进入题目编辑器核对并保存' }))
      .not.toBeInTheDocument()
  })

  it('offers nothing to start where models are not turned on', async () => {
    await screen({
      listItemProposals: () =>
        Effect.succeed({ availability: { state: 'tenant-disabled' }, items: [], nextCursor: null }),
    })
    await expect.element(page.getByText('本机构尚未启用 AI 辅助，请联系机构管理员')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '生成草稿' })).not.toBeInTheDocument()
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
                itemRevisionId: null,
                baseRevision: 1,
                revision: 2,
                adoptedAt: '2026-12-21T08:00:00.000Z',
                itemState: 'deleted',
                confirmed: null,
              },
            }),
            candidate({
              id: '01930000-0000-7000-8000-000000000012',
              level: 'adopted',
              adoption: {
                itemId: '01930000-0000-7000-8000-000000000022',
                itemRevisionId: null,
                baseRevision: 1,
                revision: 2,
                adoptedAt: '2026-12-21T08:00:00.000Z',
                itemState: 'unavailable',
                confirmed: null,
              },
            }),
            candidate({
              id: '01930000-0000-7000-8000-000000000013',
              level: 'adopted',
              adoption: {
                itemId: '01930000-0000-7000-8000-000000000023',
                itemRevisionId: ITEM_REV_ID,
                baseRevision: 1,
                revision: 2,
                adoptedAt: '2026-12-21T08:00:00.000Z',
                itemState: 'openable',
                confirmed: {
                  version: 1,
                  title: '无偿献血（确认版）',
                  description: null,
                  scoreGroupId: GROUP_ID,
                  itemType: 'evidence',
                  entryChannels: ['participant'],
                  maxEntries: 2,
                  fields: [{ key: 'donated-on', type: 'date', label: '献血日期', required: true }],
                  scoring: { kind: 'fixed', value: '1' },
                  aggregation: { kind: 'top-n-sum', n: 2 },
                  reviewStageCount: 1,
                  escalationStageCount: 0,
                  reviewMode: 'review',
                },
              },
            }),
          ]),
        ),
    })

    await expect.element(page.getByText('原草稿题目已删除')).toBeVisible()
    await expect.element(page.getByText('无法打开已采用的题目')).toBeVisible()
    const links = page.getByRole('link', { name: '前往题目设置' })
    await expect.element(links).toBeVisible()
  })

  it('loads the candidate into ItemDraftSourceBridge, rotates keys after 409 key conflict, and surfaces two-admin adoption conflicts', async () => {
    const calls: Array<{
      readonly params: { readonly candidateId: string }
      readonly payload: {
        readonly revision: number
        readonly idempotencyKey: string
        readonly item?: unknown
      }
    }> = []
    let readySeed: ExternalDraftSeed | null = null

    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () => Effect.succeed({ ...emptyManifest(), pages: manifestPages }),
        },
        assist: {
          getItemCandidate: () =>
            Effect.succeed({
              run,
              candidate: candidate(),
              options: { groups: [{ id: GROUP_ID, name: '品德行为表现' }], policySources: [] },
            }),
          adoptItemCandidate: (request: {
            readonly params: { readonly candidateId: string }
            readonly payload: {
              readonly revision: number
              readonly idempotencyKey: string
              readonly item?: unknown
            }
          }) => {
            calls.push(request)
            if (calls.length === 1) {
              return Effect.fail({ _tag: 'ASSIST_IDEMPOTENCY_KEY_REUSED' as const })
            }
            if (calls.length === 2) {
              return Effect.fail({
                _tag: 'ASSIST_CANDIDATE_ALREADY_ADOPTED' as const,
                itemId: ITEM_ID,
                itemState: 'openable' as const,
                adoptedRevision: 2,
              })
            }
            return Effect.succeed({
              itemId: ITEM_ID,
              itemRevisionId: ITEM_REV_ID,
              itemState: 'openable' as const,
              item: null,
            })
          },
        },
      }),
      routes: [
        {
          path: '/test',
          element: (
            <>
              <ItemDraftSourceBridge
                context={{
                  batchId: BATCH_ID,
                  sourceKey: `assist:${CANDIDATE_ID}:1`,
                  phase: 'load',
                  onReady: (seed) => {
                    readySeed = seed
                  },
                  onError: vi.fn(),
                  onClose: vi.fn(),
                }}
              />
              <ItemDraftSourceBridge
                context={{
                  batchId: BATCH_ID,
                  sourceKey: `assist:${CANDIDATE_ID}:1`,
                  phase: 'banner',
                  onReady: vi.fn(),
                  onError: vi.fn(),
                  onClose: vi.fn(),
                }}
              />
            </>
          ),
        },
      ],
      route: '/test',
    })

    await expect.element(page.getByTestId('assist-editor-banner')).toBeVisible()
    await expect.element(page.getByTestId('assist-verification-hints')).toBeVisible()
    await expect.poll(() => readySeed !== null).toBe(true)

    const seed = readySeed!
    expect(seed.title).toBe('无偿献血')
    expect(seed.fixedValue).toBe('1')
    expect(seed.scoreGroupId).toBe(GROUP_ID)

    // 1. 409 key reused: fails cleanly, rotates key on next manual call (no auto-submit)
    const first = await seed.saveDraft(sampleEditorPayload)
    expect(first).toMatchObject({ ok: false, kind: 'error' })
    expect(calls).toHaveLength(1)

    // 2. Two-admin conflict: distinct key sent, returns conflict pointing to existing openable item
    const second = await seed.saveDraft(sampleEditorPayload)
    expect(second).toMatchObject({
      ok: false,
      kind: 'conflict',
      existingItemId: ITEM_ID,
      existingItemOpenable: true,
    })
    expect(calls).toHaveLength(2)
    expect(calls[1]!.payload.idempotencyKey).not.toBe(calls[0]!.payload.idempotencyKey)

    // 3. Subsequent save succeeds with fresh key and full item payload
    const third = await seed.saveDraft(sampleEditorPayload)
    expect(third).toMatchObject({ ok: true, itemId: ITEM_ID })
    expect(calls[2]!.payload.item).toMatchObject({ title: '无偿献血', scoreGroupId: GROUP_ID })
  })

  it('renders ItemOriginBanner with run link when provenance exists and hides when null', async () => {
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () => Effect.succeed({ ...emptyManifest(), pages: manifestPages }),
        },
        assist: {
          getItemProvenance: ({ params }: { params: { itemId: string } }) =>
            Effect.succeed({
              provenance:
                params.itemId === ITEM_ID
                  ? {
                      runId: RUN_ID,
                      candidateId: CANDIDATE_ID,
                      baseRevision: 1,
                      adoptedRevision: 2,
                      itemRevisionId: ITEM_REV_ID,
                      adoptedAt: '2026-12-21T09:00:00.000Z',
                      createdMeta: {
                        title: '无偿献血',
                        scoreGroupId: GROUP_ID,
                        maxEntries: 1,
                        itemType: 'evidence',
                      },
                      modelProposal: proposal,
                      confirmed: {
                        version: 1,
                        title: '无偿献血',
                        description: null,
                        scoreGroupId: GROUP_ID,
                        itemType: 'evidence',
                        entryChannels: ['participant'],
                        maxEntries: 1,
                        fields: [
                          { key: 'donated-on', type: 'date', label: '献血日期', required: true },
                        ],
                        scoring: { kind: 'fixed', value: '1' },
                        aggregation: { kind: 'sum' },
                        reviewStageCount: 1,
                        escalationStageCount: 0,
                        reviewMode: 'review',
                      },
                      policyDecisions: [],
                    }
                  : null,
            }),
        },
      }),
      routes: [
        {
          path: '/test',
          element: (
            <>
              <ItemOriginBanner context={{ batchId: BATCH_ID, itemId: ITEM_ID }} />
              <ItemOriginBanner
                context={{
                  batchId: BATCH_ID,
                  itemId: '01930000-0000-7000-8000-000000000099',
                }}
              />
            </>
          ),
        },
      ],
      route: '/test',
    })

    await expect.element(page.getByTestId('assist-item-origin')).toBeVisible()
    const runLink = page.getByRole('link', { name: '查看原拟题记录' })
    await expect.element(runLink).toBeVisible()
    await expect
      .element(runLink)
      .toHaveAttribute('href', `/assessment/batches/${BATCH_ID}/item-proposals?run=${RUN_ID}`)
  })
})
