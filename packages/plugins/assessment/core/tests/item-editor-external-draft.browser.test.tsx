import ItemSettingsPage from '../src/client/items/ItemSettingsPage.tsx'
import type {
  ExternalDraftSaveResult,
  ItemDraftSourceContext,
  ItemOriginContext,
} from '../src/surfaces.ts'
import { useEffect } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import { addressNow, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// External draft handoff into the full item editor: an empty batch with zero
// existing items can open a draft seed via `?draftSource=`, configure a review
// stage from scratch, save atomically through the seed's callback, and show
// origin provenance after reopening; an existing batch can copy a review route
// as an editable snapshot; and a conflict preserves unsaved edits without
// rendering dead links.

const BATCH_ID = '11111111-1111-4111-8111-111111111111'
const PAPER_ID = '22222222-2222-4222-8222-222222222222'
const MORAL_GROUP_ID = '55555555-5555-4555-8555-555555555555'
const ORG_TYPE_ID = '33333333-3333-4333-8333-333333333333'
const ROLE_ID = '44444444-4444-4444-8444-444444444444'
const EXISTING_ITEM_ID = '66666666-6666-4666-8666-666666666666'
const CREATED_ITEM_ID = '77777777-7777-4777-8777-777777777777'
const CREATED_REV_ID = '88888888-8888-4888-8888-888888888888'

const batch = () => ({
  id: BATCH_ID,
  name: '2026 春季综测',
  descriptionMd: null,
  manageable: true,
  reviewReasons: { reject: [], escalate: [] },
  capabilities: {
    personal: false,
    review: false,
    record: false,
    manage: true,
    redetermine: false,
    readAll: false,
  },
  participantCount: 12,
  materialRange: { start: '2026-03-01', end: '2026-09-01' },
  timezone: 'Asia/Shanghai',
  status: 'draft',
  configRevision: 0,
  currentPhaseId: null,
  currentPhaseName: null,
  createdAt: '2026-02-01T00:00:00.000Z',
})

const groups = [
  {
    id: PAPER_ID,
    parentGroupId: null,
    name: '综合素质测评',
    cap: '100.00',
    floor: null,
    sortOrder: 0,
    itemCount: 0,
  },
  {
    id: MORAL_GROUP_ID,
    parentGroupId: PAPER_ID,
    name: '品德行为表现',
    cap: '15.00',
    floor: null,
    sortOrder: 0,
    itemCount: 0,
  },
]

const options = {
  orgTypes: [{ id: ORG_TYPE_ID, name: '班级' }],
  roles: [{ id: ROLE_ID, name: '班委', scopeKind: 'org' as const, active: true }],
  itemTypes: [{ id: 'evidence', name: '申报' }],
}

const existingItem = () => ({
  id: EXISTING_ITEM_ID,
  batchId: BATCH_ID,
  itemType: 'evidence',
  title: '退役复学',
  scoreGroupId: MORAL_GROUP_ID,
  maxEntries: 1,
  sortOrder: 0,
  status: 'draft' as const,
  voidReason: null,
  currentRevision: {
    id: '99999999-9999-4999-8999-999999999999',
    revisionNo: 1,
    entryChannels: ['participant' as const],
    formConfig: { fields: [] },
    scoringConfig: {
      calculator: { ref: 'fixed@1', config: { value: '3' } },
      aggregator: { ref: 'sum@1', config: {} },
    },
    reviewPolicy: {
      normal: {
        stages: [
          {
            id: 's-existing',
            label: '班委初审',
            selector: { kind: 'roleAt', nodeTypeId: ORG_TYPE_ID, roleIds: [ROLE_ID] },
            quorum: { type: 'any' },
          },
        ],
      },
      escalation: { stages: [] },
    },
    displayConfig: {},
    reason: null,
    createdAt: '2026-02-01T00:00:00.000Z',
  },
  createdAt: '2026-02-01T00:00:00.000Z',
})

const makeSlots = (
  saveDraft: (payload: unknown) => Promise<ExternalDraftSaveResult>,
  seedOver: Partial<{ scoreGroupId: string | null }> = {},
) => {
  const DraftSourceStub = ({ context }: { context: ItemDraftSourceContext }) => {
    const { sourceKey, phase, onReady } = context
    useEffect(() => {
      if (phase !== 'load') return
      onReady({
        sourceKey,
        title: '无偿献血',
        description: null,
        scoreGroupId: 'scoreGroupId' in seedOver ? (seedOver.scoreGroupId ?? null) : MORAL_GROUP_ID,
        channel: 'participant',
        maxEntries: 1,
        aggregator: 'sum',
        fixedValue: '1',
        fields: [
          {
            key: 'donated-on',
            type: 'date',
            label: '献血日期',
            required: true,
            options: null,
            inMaterialRange: true,
            maxCount: null,
          },
          {
            key: 'proof',
            type: 'attachment',
            label: '献血证照片',
            required: true,
            options: null,
            inMaterialRange: null,
            maxCount: 2,
          },
        ],
        saveDraft,
      })
    }, [phase, sourceKey, onReady])
    if (phase !== 'banner') return null
    return <div data-testid="stub-draft-banner">来自 AI 拟题草稿（第 1 版）</div>
  }

  const OriginStub = ({ context }: { context: ItemOriginContext }) =>
    context.itemId === CREATED_ITEM_ID ? (
      <div data-testid="stub-item-origin">由 AI 拟题采用（第 1 版 → 第 2 版）</div>
    ) : null

  return {
    DraftSourceStub,
    OriginStub,
  }
}

describe('item editor external draft handoff', () => {
  it('opens a pre-filled blood donation draft in an empty batch, configures a review stage, saves once and shows provenance', async () => {
    const storedItems: unknown[] = []
    const saveDraft = vi.fn(async (payload: unknown): Promise<ExternalDraftSaveResult> => {
      const p = payload as {
        itemType: string
        title: string
        scoreGroupId: string
        maxEntries: number | null
        config: ReturnType<typeof existingItem>['currentRevision']
      }
      const created = {
        id: CREATED_ITEM_ID,
        batchId: BATCH_ID,
        itemType: p.itemType,
        title: p.title,
        scoreGroupId: p.scoreGroupId,
        maxEntries: p.maxEntries,
        sortOrder: 0,
        status: 'draft' as const,
        voidReason: null,
        currentRevision: {
          id: CREATED_REV_ID,
          revisionNo: 1,
          entryChannels: p.config.entryChannels,
          formConfig: p.config.formConfig,
          scoringConfig: p.config.scoringConfig,
          reviewPolicy: p.config.reviewPolicy,
          displayConfig: p.config.displayConfig ?? {},
          reason: null,
          createdAt: '2026-12-21T09:00:00.000Z',
        },
        createdAt: '2026-12-21T09:00:00.000Z',
      }
      storedItems.push(created)
      return { ok: true, itemId: CREATED_ITEM_ID, item: created }
    })
    const { DraftSourceStub, OriginStub } = makeSlots(saveDraft)

    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: [
                {
                  id: 'assessment/batch-items',
                  path: '/assessment/batches/:batchId/items',
                  layout: 'admin',
                },
              ],
              slots: {
                'assessment/item-draft-source': [{ id: 'stub/draft-source', order: 10 }],
                'assessment/item-origin': [{ id: 'stub/item-origin', order: 10 }],
              },
            }),
        },
        assessment: {
          getBatch: () => Effect.succeed({ batch: batch() }),
          listBatches: () => Effect.succeed({ items: [batch()], nextCursor: null }),
          listScoreGroups: () => Effect.succeed({ groups, version: 2 }),
          listItems: () =>
            Effect.succeed({ items: [...storedItems], capabilities: { canManage: true } }),
          itemOptions: () => Effect.succeed(options),
          reviewAlerts: () =>
            Effect.succeed({
              groups: [],
              blocked: [],
              unreachable: { routes: [], cannotSubmit: 0, cannotAppeal: 0 },
            }),
          reviewCoverage: () => Effect.succeed({ nodes: [{ nodeId: 'n1', reviewers: 2 }] }),
          listUnreachableParticipants: () =>
            Effect.succeed({ items: [], total: 0, page: 1, pageSize: 10 }),
          checkItem: () => Effect.succeed({ issues: [], standing: [] }),
        },
      }),
      registry: {
        slots: {
          'assessment/item-draft-source': {
            'stub/draft-source': DraftSourceStub as never,
          },
          'assessment/item-origin': {
            'stub/item-origin': OriginStub as never,
          },
        },
      },
      routes: [{ path: '/assessment/batches/:batchId/items', element: <ItemSettingsPage /> }],
      route: `/assessment/batches/${BATCH_ID}/items?draftSource=assist:blood:1`,
    })

    // Pre-filled blood donation editor opens with context banner; empty batch has no copy-route bar
    await expect.element(page.getByTestId('item-editor')).toBeVisible()
    await expect.element(page.getByTestId('stub-draft-banner')).toBeVisible()
    await expect.element(page.getByRole('textbox', { name: '项目名称' })).toHaveValue('无偿献血')

    // Switch to Rules tab: empty batch hides copy-review-route; add a review stage explicitly
    await page.getByRole('tab', { name: '记录与审核' }).click()
    await expect.element(page.getByTestId('copy-review-route')).not.toBeInTheDocument()
    await page.getByTestId('chain-normal').getByRole('button', { name: '添加审核步骤' }).click()
    await page.getByRole('textbox', { name: '步骤名称' }).fill('班委初审')
    await page.getByRole('checkbox', { name: '班委' }).click()
    await page.getByTestId('stage-apply').click()

    // Save once via native ItemEditor save button
    await page.getByTestId('item-save').click()
    await expect.poll(() => saveDraft.mock.calls.length).toBe(1)

    // Saved payload carries explicit reviewPolicy, fixed 1-point score, and transitions URL to ?question=<id>
    const sent = saveDraft.mock.calls[0]![0] as {
      title: string
      scoreGroupId: string
      maxEntries: number | null
      config: { reviewPolicy: { normal: { stages: unknown[] } } }
    }
    expect(sent.title).toBe('无偿献血')
    expect(sent.scoreGroupId).toBe(MORAL_GROUP_ID)
    expect(sent.maxEntries).toBe(1)
    expect(sent.config.reviewPolicy.normal.stages).toHaveLength(1)

    await expect.element(page.getByTestId('stub-item-origin')).toBeVisible()
    expect(addressNow()).toContain(`question=${CREATED_ITEM_ID}`)
    expect(addressNow()).not.toContain('draftSource=')
  })

  it('copies a review route snapshot from an existing item and preserves unsaved edits on a two-admin conflict', async () => {
    const existing = existingItem()
    const saveDraft = vi.fn(async (): Promise<ExternalDraftSaveResult> => ({
      ok: false,
      kind: 'conflict',
      message: '另一位管理员已使用其他配置采用了该草稿',
      existingItemId: EXISTING_ITEM_ID,
      existingItemOpenable: true,
    }))
    const { DraftSourceStub, OriginStub } = makeSlots(saveDraft)

    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: [
                {
                  id: 'assessment/batch-items',
                  path: '/assessment/batches/:batchId/items',
                  layout: 'admin',
                },
              ],
              slots: {
                'assessment/item-draft-source': [{ id: 'stub/draft-source', order: 10 }],
                'assessment/item-origin': [{ id: 'stub/item-origin', order: 10 }],
              },
            }),
        },
        assessment: {
          getBatch: () => Effect.succeed({ batch: batch() }),
          listBatches: () => Effect.succeed({ items: [batch()], nextCursor: null }),
          listScoreGroups: () => Effect.succeed({ groups, version: 2 }),
          listItems: () => Effect.succeed({ items: [existing], capabilities: { canManage: true } }),
          itemOptions: () => Effect.succeed(options),
          reviewAlerts: () =>
            Effect.succeed({
              groups: [],
              blocked: [],
              unreachable: { routes: [], cannotSubmit: 0, cannotAppeal: 0 },
            }),
          reviewCoverage: () => Effect.succeed({ nodes: [{ nodeId: 'n1', reviewers: 2 }] }),
          listUnreachableParticipants: () =>
            Effect.succeed({ items: [], total: 0, page: 1, pageSize: 10 }),
          checkItem: () => Effect.succeed({ issues: [], standing: [] }),
        },
      }),
      registry: {
        slots: {
          'assessment/item-draft-source': {
            'stub/draft-source': DraftSourceStub as never,
          },
          'assessment/item-origin': {
            'stub/item-origin': OriginStub as never,
          },
        },
      },
      routes: [{ path: '/assessment/batches/:batchId/items', element: <ItemSettingsPage /> }],
      route: `/assessment/batches/${BATCH_ID}/items?draftSource=assist:blood:1`,
    })

    // Customize title so we can verify conflict keeps unsaved edits
    await expect.element(page.getByTestId('item-editor')).toBeVisible()
    await page.getByRole('textbox', { name: '项目名称' }).fill('无偿献血（我的未保存版本）')

    // Copy review route snapshot from existing item
    await page.getByRole('tab', { name: '记录与审核' }).click()
    await expect.element(page.getByTestId('copy-review-route')).toBeVisible()
    await page
      .getByTestId('copy-review-route')
      .getByRole('combobox')
      .selectOptions(EXISTING_ITEM_ID)
    await page.getByRole('button', { name: '复制审核流程' }).click()
    await expect.element(page.getByTestId('chain-normal')).toHaveAttribute('data-steps', '1')

    // Attempt save -> conflict returned: editor stays put, disables save, keeps unsaved title!
    await page.getByTestId('item-save').click()
    await expect.element(page.getByTestId('save-refused')).toBeVisible()
    await expect.element(page.getByTestId('item-save')).toBeDisabled()
    await expect.element(page.getByText('另一位管理员已使用其他配置采用了该草稿')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '查看已有题目' })).toBeVisible()

    await page.getByRole('tab', { name: '基本信息' }).click()
    await expect
      .element(page.getByRole('textbox', { name: '项目名称' }))
      .toHaveValue('无偿献血（我的未保存版本）')
  })

  it('refuses silent root-group fallback when scoreGroupId is null, filters mode:none items from copy-route, and supports undo after overwriting stages', async () => {
    const existing = existingItem()
    const directItem = {
      ...existing,
      id: '66666666-6666-4666-8666-666666666667',
      title: '免审直出项目',
      currentRevision: {
        ...existing.currentRevision,
        reviewPolicy: { mode: 'none' },
      },
    }
    const saveDraft = vi.fn(async (): Promise<ExternalDraftSaveResult> => ({
      ok: true,
      itemId: CREATED_ITEM_ID,
      item: existing,
    }))
    const { DraftSourceStub, OriginStub } = makeSlots(saveDraft, { scoreGroupId: null })

    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: [
                {
                  id: 'assessment/batch-items',
                  path: '/assessment/batches/:batchId/items',
                  layout: 'admin',
                },
              ],
              slots: {
                'assessment/item-draft-source': [{ id: 'stub/draft-source', order: 10 }],
                'assessment/item-origin': [{ id: 'stub/item-origin', order: 10 }],
              },
            }),
        },
        assessment: {
          getBatch: () => Effect.succeed({ batch: batch() }),
          listBatches: () => Effect.succeed({ items: [batch()], nextCursor: null }),
          listScoreGroups: () => Effect.succeed({ groups, version: 2 }),
          listItems: () =>
            Effect.succeed({ items: [existing, directItem], capabilities: { canManage: true } }),
          itemOptions: () => Effect.succeed(options),
          reviewAlerts: () =>
            Effect.succeed({
              groups: [],
              blocked: [],
              unreachable: { routes: [], cannotSubmit: 0, cannotAppeal: 0 },
            }),
          reviewCoverage: () => Effect.succeed({ nodes: [{ nodeId: 'n1', reviewers: 2 }] }),
          listUnreachableParticipants: () =>
            Effect.succeed({ items: [], total: 0, page: 1, pageSize: 10 }),
          checkItem: () => Effect.succeed({ issues: [], standing: [] }),
        },
      }),
      registry: {
        slots: {
          'assessment/item-draft-source': {
            'stub/draft-source': DraftSourceStub as never,
          },
          'assessment/item-origin': {
            'stub/item-origin': OriginStub as never,
          },
        },
      },
      routes: [{ path: '/assessment/batches/:batchId/items', element: <ItemSettingsPage /> }],
      route: `/assessment/batches/${BATCH_ID}/items?draftSource=assist:blood-nogroup:1`,
    })

    // 1. Score group is NOT silently defaulted to 综合素质测评; Rules tab filters out mode:none item
    await expect.element(page.getByTestId('item-editor')).toBeVisible()
    await page.getByRole('tab', { name: '记录与审核' }).click()
    const copySelect = page.getByTestId('copy-review-route').getByRole('combobox')
    await expect.element(copySelect).toBeVisible()
    expect(copySelect.element().textContent).toContain('退役复学')
    expect(copySelect.element().textContent).not.toContain('免审直出项目')

    // 2. Add manual stage, then copy existing route over it, then undo copy to restore manual stage
    await page.getByTestId('chain-normal').getByRole('button', { name: '添加审核步骤' }).click()
    await page.getByRole('textbox', { name: '步骤名称' }).fill('手工初审')
    await page.getByRole('checkbox', { name: '班委' }).click()
    await page.getByTestId('stage-apply').click()
    await expect
      .element(page.getByTestId('chain-step').filter({ hasText: '手工初审' }))
      .toBeVisible()

    await copySelect.selectOptions(EXISTING_ITEM_ID)
    await page.getByRole('button', { name: '复制审核流程' }).click()
    await expect
      .element(page.getByTestId('chain-step').filter({ hasText: '班委初审' }))
      .toBeVisible()
    await expect.element(page.getByTestId('copy-route-undo')).toBeVisible()
    await page.getByTestId('copy-route-undo').click()
    await expect
      .element(page.getByTestId('chain-step').filter({ hasText: '手工初审' }))
      .toBeVisible()

    // 3. Clicking Save WITHOUT picking a score group MUST NOT submit — jumps back to basics with group alert
    await page.getByTestId('item-save').click()
    expect(saveDraft).not.toHaveBeenCalled()
    await expect.element(page.getByTestId('basics-problem')).toBeVisible()
  })
})
