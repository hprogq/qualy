import ItemSettingsPage from '@qualy/plugin-assessment/client/items/ItemSettingsPage'
import ItemDraftSourceBridge from '../src/client/ItemDraftSourceBridge.tsx'
import ItemOriginBanner from '../src/client/ItemOriginBanner.tsx'
import ItemProposalsPage from '../src/client/ItemProposalsPage.tsx'
import { describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { usePageQueryUpdate } from '@qualy/web-runtime'
import { useQueryClient } from '@tanstack/react-query'
import { Effect } from 'effect'
import { addressNow, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// Cross-plugin browser regressions composing the REAL assessment ItemSettingsPage
// (including ItemEditor, BasicsTab, RulesTab) with the REAL assist
// ItemDraftSourceBridge, ItemOriginBanner, and ItemProposalsPage against a
// stateful mock backend whose responses follow actual server semantics.

const BATCH_ID = '01930000-0000-7000-8000-000000000101'
const PAPER_ID = '01930000-0000-7000-8000-000000000102'
const MORAL_GROUP_ID = '01930000-0000-7000-8000-000000000103'
const ORG_TYPE_ID = '01930000-0000-7000-8000-000000000104'
const ROLE_ID = '01930000-0000-7000-8000-000000000105'
const RUN_ID = '01930000-0000-7000-8000-000000000106'
const CAND_ID = '01930000-0000-7000-8000-000000000107'
const EXISTING_ITEM_ID = '01930000-0000-7000-8000-000000000108'
const DIRECT_ITEM_ID = '01930000-0000-7000-8000-000000000109'
const CREATED_ITEM_ID = '01930000-0000-7000-8000-000000000110'
const CREATED_REV_ID = '01930000-0000-7000-8000-000000000111'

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

const run = {
  id: RUN_ID,
  status: 'succeeded' as const,
  createdAt: '2026-12-21T08:00:00.000Z',
  finishedAt: '2026-12-21T08:00:10.000Z',
  errorCode: null,
  steps: [
    { code: 'queued', at: '2026-12-21T08:00:00.000Z' },
    { code: 'done', at: '2026-12-21T08:00:10.000Z' },
  ],
}

const baseProposal = {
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
    {
      key: 'proof',
      type: 'attachment' as const,
      label: '献血证照片',
      required: true,
      options: null,
      inMaterialRange: null,
      maxCount: 2,
    },
  ],
  scoring: { kind: 'fixed' as const, value: '1', intent: null },
  aggregator: 'sum' as const,
  groupHint: '品德行为表现',
  references: [{ clause: '第四条（三）1（2）', quote: '凭献血证期末加 1 分' }],
  verificationHints: ['核对献血证原件'],
  unresolved: [] as readonly { topic: string; detail: string; blocking: boolean }[],
}

const reviewedItem = (id = EXISTING_ITEM_ID, title = '退役复学') => ({
  id,
  batchId: BATCH_ID,
  itemType: 'evidence',
  title,
  scoreGroupId: MORAL_GROUP_ID,
  maxEntries: 1,
  sortOrder: 0,
  status: 'draft' as const,
  voidReason: null,
  currentRevision: {
    id: '01930000-0000-7000-8000-000000000199',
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

const directItem = () => ({
  ...reviewedItem(DIRECT_ITEM_ID, '免审直出项目'),
  currentRevision: {
    ...reviewedItem().currentRevision,
    reviewPolicy: { mode: 'none' },
  },
})

interface AdoptRequest {
  readonly params: { readonly candidateId: string }
  readonly payload: {
    readonly revision: number
    readonly idempotencyKey: string
    readonly item?: {
      readonly itemType: string
      readonly title: string
      readonly scoreGroupId: string
      readonly maxEntries: number | null
      readonly config: {
        readonly entryChannels: readonly ('participant' | 'administrative')[]
        readonly formConfig: unknown
        readonly scoringConfig: unknown
        readonly reviewPolicy: unknown
        readonly displayConfig?: unknown
      }
    }
    readonly policyDecisions?: readonly unknown[]
  }
}

const makeCandidate = (over: Record<string, unknown> = {}) => ({
  id: CAND_ID,
  revision: 1,
  author: 'model' as const,
  proposal: baseProposal,
  scoreGroupId: MORAL_GROUP_ID as string | null,
  policyItemId: null,
  level: 'adoptable' as const,
  blockers: [] as readonly string[],
  policyQuestions: [] as readonly {
    id: string
    topic: string
    detail: string
    kind: 'entry-policy' | 'score-group' | 'entry-channel' | 'fixed-score' | 'unsupported'
    expressible: boolean
  }[],
  issues: [],
  adoption: null as null | {
    itemId: string
    itemRevisionId: string | null
    baseRevision: number | null
    revision: number
    adoptedAt: string
    itemState: 'openable' | 'deleted' | 'unavailable'
    confirmed: unknown
  },
  ...over,
})

const OTHER_CAND_ID = '01930000-0000-7000-8000-000000000198'

function TestNavControls() {
  const queryClient = useQueryClient()
  const updateQuery = usePageQueryUpdate()
  return (
    <div>
      <button
        type="button"
        data-testid="trigger-background-refetch"
        onClick={() => void queryClient.invalidateQueries()}
      >
        trigger-refetch
      </button>
      <button
        type="button"
        data-testid="switch-other-draft-source"
        onClick={() =>
          updateQuery({ draftSource: `assist:${OTHER_CAND_ID}:1` }, { history: 'push' })
        }
      >
        switch-draft
      </button>
      <button
        type="button"
        data-testid="trigger-return-structure"
        onClick={() => updateQuery({ draftSource: '', question: '' }, { history: 'push' })}
      >
        return-structure
      </button>
    </div>
  )
}

const mountCrossPlugin = ({
  initialRoute,
  initialItems = [],
  getCandidate,
  onAdopt,
  getProvenance,
}: {
  initialRoute: string
  initialItems?: unknown[]
  getCandidate: () => ReturnType<typeof makeCandidate>
  onAdopt: (req: AdoptRequest, storedItems: unknown[]) => Effect.Effect<unknown, unknown>
  getProvenance?: (itemId: string) => unknown
}) => {
  const storedItems = [...initialItems]
  const candidateFetches: number[] = []
  const adoptRequests: AdoptRequest[] = []

  const promise = renderScreen({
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
            slots: {
              'assessment/item-draft-source': [{ id: 'assessment-assist/draft-source', order: 10 }],
              'assessment/item-origin': [{ id: 'assessment-assist/item-origin', order: 10 }],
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
      assist: {
        listItemProposals: () =>
          Effect.succeed({
            availability: { state: 'ready', images: true },
            items: [run],
            nextCursor: null,
          }),
        getItemProposal: () =>
          Effect.succeed({
            run,
            candidates: [getCandidate()],
            options: {
              groups: [{ id: MORAL_GROUP_ID, name: '品德行为表现' }],
              policySources: [],
            },
          }),
        getItemCandidate: () => {
          candidateFetches.push(Date.now())
          return Effect.succeed({
            run,
            candidate: getCandidate(),
            options: {
              groups: [{ id: MORAL_GROUP_ID, name: '品德行为表现' }],
              policySources: [],
            },
          })
        },
        getItemProvenance: ({ params }: { params: { itemId: string } }) =>
          Effect.succeed({
            provenance: getProvenance?.(params.itemId) ?? null,
          }),
        adoptItemCandidate: (req: AdoptRequest) => {
          adoptRequests.push(req)
          return onAdopt(req, storedItems)
        },
      },
    }),
    registry: {
      slots: {
        'assessment/item-draft-source': {
          'assessment-assist/draft-source': ItemDraftSourceBridge as never,
        },
        'assessment/item-origin': {
          'assessment-assist/item-origin': ItemOriginBanner as never,
        },
      },
    },
    routes: [
      { path: '/assessment/batches/:batchId/item-proposals', element: <ItemProposalsPage /> },
      {
        path: '/assessment/batches/:batchId/items',
        element: (
          <>
            <TestNavControls />
            <ItemSettingsPage />
          </>
        ),
      },
    ],
    route: initialRoute,
  })

  return { promise, storedItems, candidateFetches, adoptRequests }
}

const buildCreatedItem = (req: AdoptRequest, id = CREATED_ITEM_ID) => {
  const item = req.payload.item!
  return {
    id,
    batchId: BATCH_ID,
    itemType: item.itemType,
    title: item.title,
    scoreGroupId: item.scoreGroupId,
    maxEntries: item.maxEntries,
    sortOrder: 0,
    status: 'draft' as const,
    voidReason: null,
    currentRevision: {
      id: CREATED_REV_ID,
      revisionNo: 1,
      entryChannels: item.config.entryChannels,
      formConfig: item.config.formConfig,
      scoringConfig: item.config.scoringConfig,
      reviewPolicy: item.config.reviewPolicy,
      displayConfig: item.config.displayConfig ?? {},
      reason: null,
      createdAt: '2026-12-21T09:00:00.000Z',
    },
    createdAt: '2026-12-21T09:00:00.000Z',
  }
}

describe('cross-plugin AI item drafting editor flow', () => {
  it('completes empty-batch blood donation from ItemProposalsPage into real ItemEditor and renders real ItemOriginBanner', async () => {
    let currentCandidate = makeCandidate()
    let provenanceRecord: unknown = null

    const { promise, adoptRequests } = mountCrossPlugin({
      initialRoute: `/assessment/batches/${BATCH_ID}/item-proposals`,
      getCandidate: () => currentCandidate,
      getProvenance: (itemId) => (itemId === CREATED_ITEM_ID ? provenanceRecord : null),
      onAdopt: (req, storedItems) => {
        const created = buildCreatedItem(req)
        storedItems.push(created)
        currentCandidate = makeCandidate({
          revision: 2,
          author: 'person',
          level: 'adopted',
          adoption: {
            itemId: CREATED_ITEM_ID,
            itemRevisionId: CREATED_REV_ID,
            baseRevision: 1,
            revision: 2,
            adoptedAt: '2026-12-21T09:00:00.000Z',
            itemState: 'openable',
            confirmed: null,
          },
        })
        provenanceRecord = {
          runId: RUN_ID,
          candidateId: CAND_ID,
          baseRevision: 1,
          adoptedRevision: 2,
          itemRevisionId: CREATED_REV_ID,
          adoptedAt: '2026-12-21T09:00:00.000Z',
          createdMeta: {
            title: created.title,
            scoreGroupId: created.scoreGroupId,
            maxEntries: created.maxEntries,
            itemType: created.itemType,
          },
          modelProposal: baseProposal,
          confirmed: null,
          policyDecisions: req.payload.policyDecisions ?? [],
        }
        return Effect.succeed({
          itemId: CREATED_ITEM_ID,
          itemRevisionId: CREATED_REV_ID,
          itemState: 'openable' as const,
          item: created,
        })
      },
    })
    await promise

    // Start on ItemProposalsPage, follow handoff link to unified ItemSettingsPage
    await expect.element(page.getByTestId('assist-candidate')).toBeVisible()
    await page.getByRole('link', { name: '进入题目编辑器核对并保存' }).click()

    await expect.element(page.getByTestId('item-editor')).toBeVisible()
    await expect.element(page.getByTestId('assist-editor-banner')).toBeVisible()
    await expect.element(page.getByTestId('assist-verification-hints')).toBeVisible()
    await expect.element(page.getByRole('textbox', { name: '项目名称' })).toHaveValue('无偿献血')

    // Empty batch: explicitly configure a review stage
    await page.getByRole('tab', { name: '记录与审核' }).click()
    await expect.element(page.getByTestId('copy-review-route')).not.toBeInTheDocument()
    await page.getByTestId('chain-normal').getByRole('button', { name: '添加审核步骤' }).click()
    await page.getByRole('textbox', { name: '步骤名称' }).fill('班委初审')
    await page.getByRole('checkbox', { name: '班委' }).click()
    await page.getByTestId('stage-apply').click()

    await page.getByTestId('item-save').click()
    await expect.poll(() => adoptRequests.length).toBe(1)

    // Transitions cleanly to saved item with real ItemOriginBanner pointing back to run
    await expect.element(page.getByTestId('assist-item-origin')).toBeVisible()
    expect(addressNow()).toContain(`question=${CREATED_ITEM_ID}`)
    expect(addressNow()).not.toContain('draftSource=')
    await expect
      .element(page.getByRole('link', { name: '查看原拟题记录' }))
      .toHaveAttribute('href', `/assessment/batches/${BATCH_ID}/item-proposals?run=${RUN_ID}`)
  })

  it('keeps real ItemEditor mounted with unsaved edits and disables saving after 409 conflict triggers invalidateQueries refetch', async () => {
    let currentCandidate = makeCandidate()
    const { promise, candidateFetches } = mountCrossPlugin({
      initialRoute: `/assessment/batches/${BATCH_ID}/items?draftSource=${encodeURIComponent(`assist:${CAND_ID}:1`)}`,
      initialItems: [reviewedItem()],
      getCandidate: () => currentCandidate,
      onAdopt: () => {
        // Real server state flips to adopted rev 2 before 409 reaches the client
        currentCandidate = makeCandidate({
          revision: 2,
          author: 'person',
          level: 'adopted',
          adoption: {
            itemId: EXISTING_ITEM_ID,
            itemRevisionId: reviewedItem().currentRevision.id,
            baseRevision: 1,
            revision: 2,
            adoptedAt: '2026-12-21T09:05:00.000Z',
            itemState: 'openable',
            confirmed: null,
          },
        })
        return Effect.fail({
          _tag: 'ASSIST_CANDIDATE_ALREADY_ADOPTED' as const,
          itemId: EXISTING_ITEM_ID,
          itemState: 'openable' as const,
          adoptedRevision: 2,
        })
      },
    })
    await promise

    await expect.element(page.getByTestId('item-editor')).toBeVisible()
    await expect.element(page.getByText('来自 AI 拟题草稿（第 1 版）')).toBeVisible()

    // Admin B edits title and copies review route on Rules tab
    await page.getByRole('textbox', { name: '项目名称' }).fill('无偿献血（管理员 B 的本地修改）')
    await page.getByRole('tab', { name: '记录与审核' }).click()
    await page
      .getByTestId('copy-review-route')
      .getByRole('combobox')
      .selectOptions(EXISTING_ITEM_ID)
    await page.getByRole('button', { name: '复制审核流程' }).click()
    await expect
      .element(page.getByTestId('chain-step').filter({ hasText: '班委初审' }))
      .toBeVisible()

    // Save hits 409 -> invalidateQueries refetches getItemCandidate -> candidate is now adopted rev 2
    await page.getByTestId('item-save').click()
    await expect.poll(() => candidateFetches.length).toBeGreaterThanOrEqual(2)

    // Real ItemEditor MUST remain mounted on Rules tab, preserving banner baseline, stage, and title!
    await expect.element(page.getByTestId('item-editor')).toBeVisible()
    await expect.element(page.getByTestId('save-refused')).toBeVisible()
    await expect.element(page.getByText('另一位管理员已使用其他配置采用了该草稿')).toBeVisible()
    await expect.element(page.getByTestId('item-save')).toBeDisabled()
    await expect.element(page.getByText('来自 AI 拟题草稿（第 1 版）')).toBeVisible()
    await expect
      .element(page.getByTestId('chain-step').filter({ hasText: '班委初审' }))
      .toBeVisible()

    // Clicking "查看已有题目" protects unsaved local edits with confirm dialog
    await page.getByRole('button', { name: '查看已有题目' }).click()
    await expect.element(page.getByRole('button', { name: '取消' })).toBeVisible()
    await page.getByRole('button', { name: '取消' }).click()

    // Still on editor with unsaved edits completely intact
    await page.getByRole('tab', { name: '基本信息' }).click()
    await expect
      .element(page.getByRole('textbox', { name: '项目名称' }))
      .toHaveValue('无偿献血（管理员 B 的本地修改）')
  })

  it('surfaces non-destructive conflict without dead links when background window focus refetches a deleted adoption', async () => {
    let currentCandidate = makeCandidate()
    const { promise, candidateFetches } = mountCrossPlugin({
      initialRoute: `/assessment/batches/${BATCH_ID}/items?draftSource=${encodeURIComponent(`assist:${CAND_ID}:1`)}`,
      getCandidate: () => currentCandidate,
      onAdopt: () => Effect.never,
    })
    await promise

    await expect.element(page.getByTestId('item-editor')).toBeVisible()
    await page.getByRole('textbox', { name: '项目名称' }).fill('焦点刷新前的本地编辑')

    // Candidate is adopted and deleted elsewhere, then window focus triggers refetch
    currentCandidate = makeCandidate({
      revision: 2,
      author: 'person',
      level: 'adopted',
      adoption: {
        itemId: CREATED_ITEM_ID,
        itemRevisionId: null,
        baseRevision: 1,
        revision: 2,
        adoptedAt: '2026-12-21T09:10:00.000Z',
        itemState: 'deleted',
        confirmed: null,
      },
    })
    const before = candidateFetches.length
    await page.getByTestId('trigger-background-refetch').click()
    await expect.poll(() => candidateFetches.length).toBeGreaterThan(before)

    await expect.element(page.getByTestId('item-editor')).toBeVisible()
    await expect.element(page.getByTestId('save-refused')).toBeVisible()
    await expect.element(page.getByTestId('item-save')).toBeDisabled()
    await expect.element(page.getByRole('button', { name: '查看已有题目' })).not.toBeInTheDocument()
    await expect
      .element(page.getByRole('textbox', { name: '项目名称' }))
      .toHaveValue('焦点刷新前的本地编辑')
  })

  it('blocks saving unanswered policy questions despite AI prefill, syncs concrete controls both ways, and submits verified policyDecisions', async () => {
    const policyCandidate = makeCandidate({
      level: 'needs-review',
      proposal: {
        ...baseProposal,
        maxEntries: 1,
        aggregator: 'sum',
        unresolved: [
          { topic: '多次献血', detail: '学期内多次献血，累计还是只计一次？', blocking: true },
        ],
      },
      policyQuestions: [
        {
          id: 'u-0',
          topic: '多次献血',
          detail: '学期内多次献血，累计还是只计一次？',
          kind: 'entry-policy',
          expressible: true,
        },
      ],
    })

    const { promise, adoptRequests } = mountCrossPlugin({
      initialRoute: `/assessment/batches/${BATCH_ID}/items?draftSource=${encodeURIComponent(`assist:${CAND_ID}:1`)}`,
      initialItems: [reviewedItem()],
      getCandidate: () => policyCandidate,
      onAdopt: (req, storedItems) => {
        const created = buildCreatedItem(req)
        storedItems.push(created)
        return Effect.succeed({
          itemId: CREATED_ITEM_ID,
          itemRevisionId: CREATED_REV_ID,
          itemState: 'openable' as const,
          item: created,
        })
      },
    })
    await promise

    await expect.element(page.getByTestId('assist-policy-decisions')).toBeVisible()
    await expect
      .element(page.getByTestId('assist-policy-question-u-0'))
      .toHaveAttribute('data-settled', 'false')

    // Copy a review stage so the ONLY remaining blocker is the unanswered policy question
    await page.getByRole('tab', { name: '记录与审核' }).click()
    await page
      .getByTestId('copy-review-route')
      .getByRole('combobox')
      .selectOptions(EXISTING_ITEM_ID)
    await page.getByRole('button', { name: '复制审核流程' }).click()

    // Even though AI prefilled maxEntries=1, saving MUST be blocked!
    await page.getByTestId('item-save').click()
    expect(adoptRequests).toHaveLength(0)

    // Choose "可多次申报，仅计最高一条" -> real RulesTab controls update AND policy becomes settled
    await page.getByTestId('policy-option-u-0-multi-max').click()
    await expect
      .element(page.getByTestId('assist-policy-question-u-0'))
      .toHaveAttribute('data-settled', 'true')
    await expect
      .element(page.getByRole('radio', { name: '不限条数' }))
      .toHaveAttribute('aria-checked', 'true')
    await expect
      .element(page.getByRole('radio', { name: '仅计最高一条' }))
      .toHaveAttribute('aria-checked', 'true')

    // Contradicting the choice directly in RulesTab immediately invalidates the policy decision!
    await page.getByRole('radio', { name: '全部累加' }).click()
    await expect
      .element(page.getByTestId('assist-policy-question-u-0'))
      .toHaveAttribute('data-settled', 'false')
    await page.getByTestId('item-save').click()
    expect(adoptRequests).toHaveLength(0)

    // Explicitly choose "限申报 1 次" -> configures maxEntries=1 and unlocks Save!
    await page.getByTestId('policy-option-u-0-single-entry').click()
    await expect
      .element(page.getByTestId('assist-policy-question-u-0'))
      .toHaveAttribute('data-settled', 'true')
    await page.getByTestId('item-save').click()
    await expect.poll(() => adoptRequests.length).toBe(1)

    expect(adoptRequests[0]!.payload.item?.maxEntries).toBe(1)
    expect(adoptRequests[0]!.payload.policyDecisions).toEqual([
      { questionId: 'u-0', kind: 'entry-policy', choice: 'single-entry' },
    ])
  })

  it('refuses unmatched scoreGroupId root fallback, filters mode:none copy sources, supports copy undo, and reuses idempotencyKey across transient retry', async () => {
    const unmatchedCandidate = makeCandidate({
      scoreGroupId: null,
      proposal: { ...baseProposal, groupHint: '不存在的分组' },
    })
    let attempts = 0

    const { promise, adoptRequests } = mountCrossPlugin({
      initialRoute: `/assessment/batches/${BATCH_ID}/items?draftSource=${encodeURIComponent(`assist:${CAND_ID}:1`)}`,
      initialItems: [reviewedItem(), directItem()],
      getCandidate: () => unmatchedCandidate,
      onAdopt: (req, storedItems) => {
        attempts += 1
        if (attempts === 1) {
          // Transient non-use-case platform failure (must keep the SAME idempotencyKey!)
          return Effect.fail({ _tag: 'INTERNAL_ERROR' as const })
        }
        const created = buildCreatedItem(req)
        storedItems.push(created)
        return Effect.succeed({
          itemId: CREATED_ITEM_ID,
          itemRevisionId: CREATED_REV_ID,
          itemState: 'openable' as const,
          item: created,
        })
      },
    })
    await promise

    await expect.element(page.getByTestId('item-editor')).toBeVisible()
    await page.getByRole('tab', { name: '记录与审核' }).click()

    // mode:none item is excluded from copy-review-route; reviewedItem is present
    const copySelect = page.getByTestId('copy-review-route').getByRole('combobox')
    expect(copySelect.element().textContent).toContain('退役复学')
    expect(copySelect.element().textContent).not.toContain('免审直出项目')

    // Copy review route over a manual stage, undo to verify restoration, then copy again
    await page.getByTestId('chain-normal').getByRole('button', { name: '添加审核步骤' }).click()
    await page.getByRole('textbox', { name: '步骤名称' }).fill('手工初审')
    await page.getByRole('checkbox', { name: '班委' }).click()
    await page.getByTestId('stage-apply').click()
    await copySelect.selectOptions(EXISTING_ITEM_ID)
    await page.getByRole('button', { name: '复制审核流程' }).click()
    await expect
      .element(page.getByTestId('chain-step').filter({ hasText: '班委初审' }))
      .toBeVisible()
    await page.getByTestId('copy-route-undo').click()
    await expect
      .element(page.getByTestId('chain-step').filter({ hasText: '手工初审' }))
      .toBeVisible()

    // Save without picking a score group MUST NOT submit (never silently selects root group!)
    await page.getByTestId('item-save').click()
    expect(adoptRequests).toHaveLength(0)
    await expect.element(page.getByTestId('basics-problem')).toBeVisible()

    // Pick 品德行为表现 explicitly
    await page.getByRole('combobox', { name: '所属分组' }).click()
    await page.getByRole('option', { name: '品德行为表现' }).click()

    // First save fails with transient network error; manual retry reuses the EXACT SAME idempotencyKey!
    await page.getByTestId('item-save').click()
    await expect.poll(() => adoptRequests.length).toBe(1)
    await expect.element(page.getByTestId('save-refused')).toBeVisible()
    await page.getByRole('button', { name: '重试' }).click()
    await expect.poll(() => adoptRequests.length).toBe(2)

    expect(adoptRequests[1]!.payload.idempotencyKey).toBe(adoptRequests[0]!.payload.idempotencyKey)
    expect(adoptRequests[1]!.payload.item?.scoreGroupId).toBe(MORAL_GROUP_ID)
    await expect.poll(() => addressNow()).toContain(`question=${CREATED_ITEM_ID}`)
  })

  it('protects unsaved external draft edits on Cancel and Save-and-Leave back to ItemProposalsPage', async () => {
    const cand = makeCandidate()
    const { promise, adoptRequests } = mountCrossPlugin({
      initialRoute: `/assessment/batches/${BATCH_ID}/items?draftSource=${encodeURIComponent(`assist:${CAND_ID}:1`)}`,
      initialItems: [reviewedItem()],
      getCandidate: () => cand,
      onAdopt: (req, storedItems) => {
        const created = buildCreatedItem(req)
        storedItems.push(created)
        return Effect.succeed({
          itemId: CREATED_ITEM_ID,
          itemRevisionId: CREATED_REV_ID,
          itemState: 'openable' as const,
          item: created,
        })
      },
    })
    await promise

    await expect.element(page.getByTestId('item-editor')).toBeVisible()
    await page.getByRole('textbox', { name: '项目名称' }).fill('无偿献血（准备保存并离开）')
    await page.getByRole('tab', { name: '记录与审核' }).click()
    await page
      .getByTestId('copy-review-route')
      .getByRole('combobox')
      .selectOptions(EXISTING_ITEM_ID)
    await page.getByRole('button', { name: '复制审核流程' }).click()

    // Clicking "返回项目配置" prompts before discarding unsaved external edits
    await page.getByRole('button', { name: '返回项目配置' }).click()
    await expect.element(page.getByText('放弃尚未保存的修改？')).toBeVisible()
    await page.getByRole('button', { name: '取消' }).click()

    // Navigating away via "查看原拟题记录" triggers useLeaveGuard -> "保存并离开" saves & navigates cleanly!
    await page.getByRole('link', { name: '查看原拟题记录' }).click()
    await expect.element(page.getByRole('button', { name: '保存并离开' })).toBeVisible()
    await page.getByRole('button', { name: '保存并离开' }).click()
    await expect.poll(() => adoptRequests.length).toBe(1)
    await expect.poll(() => addressNow()).toContain('/item-proposals')
    expect(adoptRequests[0]!.payload.item?.title).toBe('无偿献血（准备保存并离开）')
  })

  it('guards same-path draftSource switching and browser Back before discarding unsaved edits, then loads the next candidate once confirmed', async () => {
    let activeCandidate = makeCandidate()
    const { promise } = mountCrossPlugin({
      initialRoute: `/assessment/batches/${BATCH_ID}/items?draftSource=${encodeURIComponent(`assist:${CAND_ID}:1`)}`,
      getCandidate: () => activeCandidate,
      onAdopt: () => Effect.never,
    })
    await promise

    await expect.element(page.getByTestId('item-editor')).toBeVisible()
    await page.getByRole('textbox', { name: '项目名称' }).fill('候选一的未保存修改')

    // Switch same-path `?draftSource=` to a second candidate -> confirm dialog protects unsaved edits
    activeCandidate = makeCandidate({
      id: OTHER_CAND_ID,
      proposal: { ...baseProposal, title: '第二道候选题目' },
    })
    await page.getByTestId('switch-other-draft-source').click()
    await expect.element(page.getByRole('button', { name: '取消' })).toBeVisible()
    await page.getByRole('button', { name: '取消' }).click()

    // Cancelling keeps candidate 1 mounted with its unsaved edits intact
    await expect
      .element(page.getByRole('textbox', { name: '项目名称' }))
      .toHaveValue('候选一的未保存修改')
    expect(addressNow()).toContain(`draftSource=${encodeURIComponent(`assist:${CAND_ID}:1`)}`)

    // Confirming discard switches cleanly to candidate 2
    await page.getByTestId('switch-other-draft-source').click()
    await page.getByRole('button', { name: '放弃修改' }).click()
    await expect
      .element(page.getByRole('textbox', { name: '项目名称' }))
      .toHaveValue('第二道候选题目')
    expect(addressNow()).toContain(`draftSource=${encodeURIComponent(`assist:${OTHER_CAND_ID}:1`)}`)

    // Address move back to structure after editing candidate 2 also prompts before discarding
    await page.getByRole('textbox', { name: '项目名称' }).fill('候选二的未保存修改')
    await page.getByTestId('trigger-return-structure').click()
    await expect.element(page.getByRole('button', { name: '取消' })).toBeVisible()
    await page.getByRole('button', { name: '取消' }).click()
    await expect
      .element(page.getByRole('textbox', { name: '项目名称' }))
      .toHaveValue('候选二的未保存修改')
  })
})
