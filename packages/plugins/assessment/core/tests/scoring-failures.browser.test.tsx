import ItemSettingsPage from '../src/client/items/ItemSettingsPage.tsx'
import { lazy } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import { openScene, reviewOf, waitingOf } from './support/bench.tsx'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import { fixedScoring } from '../src/scoring/configuration.ts'

/** what the round's alerts say when every route reaches everybody */
const NOBODY_UNREACHABLE = { routes: [], cannotSubmit: 0, cannotAppeal: 0 }

// What a person sees when the arithmetic will not, or cannot, score.
//
// Three screens meet the same three answers. A reviewer whose last word the
// rule refuses reads the rule's own sentence and keeps what they typed; a
// student whose account cannot be computed sees that, and no total; an
// administrator whose new rule re-prices what stands is told how many, and
// told that a rule refusing what stands has no way through.

const BATCH_ID = '11111111-1111-4111-8111-111111111111'
const ITEM_ID = '22222222-2222-4222-8222-222222222222'

const batch = () => ({
  id: BATCH_ID,
  name: '2026 春季综测',
  descriptionMd: null,
  manageable: false,
  reviewReasons: { reject: [], escalate: [] },
  response: null,
  capabilities: {
    personal: true,
    review: true,
    record: true,
    manage: false,
    redetermine: false,
    readAll: false,
    statistics: false,
  },
  participantCount: 12,
  materialRange: { start: '2026-03-01', end: '2026-09-01' },
  timezone: 'Asia/Shanghai',
  status: 'active',
  configRevision: 1,
  currentPhaseId: null,
  currentPhaseName: '填报期',
  createdAt: '2026-02-01T00:00:00.000Z',
})

afterEach(() => page.viewport(1280, 800))

describe('a last word the rule sends back', () => {
  it("reads the rule's own sentence, keeps the bench, and keeps what was typed", async () => {
    await page.viewport(1440, 900)
    const decided = vi.fn(() =>
      Effect.fail(
        apiError('ASSESSMENT_DETERMINATION_REFUSED', {
          itemId: ITEM_ID,
          reason: '省级项目仅认定前十名',
        }),
      ),
    )
    await openScene({
      // the round is still the reviewer's to decide, so it stays in the
      // queue: a refusal is not a decision
      rows: [waitingOf(1)],
      reviews: [
        reviewOf({
          recognitionForm: {
            fields: [
              {
                id: 'rec-ordinal',
                schema: { type: 'integer', minimum: 1, maximum: 10, title: '认定获奖序位' },
              },
            ],
            seed: {},
            filed: {},
            sources: {},
            locked: null,
          },
        }),
      ],
      stubs: { decideReview: decided },
    })
    const ordinal = page.getByRole('textbox', { name: '「认定获奖序位」的认定结果' })
    await ordinal.fill('9')
    await page.getByRole('button', { name: /^通过/ }).click()
    await page.getByTestId('decide').click()
    // through the undo window, to the refusal
    await vi.waitFor(() => expect(decided).toHaveBeenCalled(), { timeout: 8_000 })
    // the rule's sentence is business data the reviewer has to read
    await expect.element(page.getByText('省级项目仅认定前十名', { exact: false })).toBeVisible()
    // the claim is back on the bench, determined as it was
    await expect.element(page.getByRole('button', { name: /^通过/ })).toBeVisible()
    await expect.element(ordinal).toHaveValue('9')
  }, 30_000)
})

describe('a rule that re-prices what stands', () => {
  const ORG_TYPE_ID = '33333333-3333-4333-8333-333333333333'
  const ROLE_ID = '44444444-4444-4444-8444-444444444444'
  const PAPER_ID = '77777777-7777-4777-8777-777777777777'
  const REVISION_ID = '88888888-8888-4888-8888-888888888888'

  const adminBatch = () => ({ ...batch(), manageable: true, status: 'draft' })
  const paper = {
    id: PAPER_ID,
    parentGroupId: null,
    name: '综合素质测评',
    cap: null,
    floor: null,
    sortOrder: 0,
    itemCount: 1,
  }
  /** a saved question whose rule is a fixed amount, with a finished review step */
  const item = () => ({
    id: ITEM_ID,
    batchId: BATCH_ID,
    itemType: 'evidence',
    title: '学生干部任职',
    scoreGroupId: PAPER_ID,
    maxEntries: 5,
    sortOrder: 0,
    status: 'active',
    voidReason: null,
    currentRevision: {
      id: REVISION_ID,
      revisionNo: 1,
      entryChannels: ['participant'],
      formConfig: {
        files: {},
        fields: [{ id: 'claimed-level', key: 'claimed-level', label: '获奖级别', type: 'text' }],
      },
      scoringConfig: fixedScoring('2.00', { ref: 'max@1', config: {} }),
      reviewPolicy: {
        normal: {
          stages: [
            {
              label: '班委初审',
              selector: { kind: 'roleAt', nodeTypeId: ORG_TYPE_ID, roleIds: [ROLE_ID] },
              quorum: { type: 'any' },
            },
          ],
        },
        escalation: { stages: [] },
      },
      displayConfig: {},
      createdAt: '2026-02-01T00:00:00.000Z',
    },
  })
  const scoring = (over: {
    amountChanged?: number
    refused?: number
    baselineFailed?: number
    derived?: {
      comparable: boolean
      amountChanged: boolean
      refused: boolean
      executionFailed: boolean
      baselineFailed: boolean
    } | null
  }) => ({
    changed: true,
    approved: {
      total: 128,
      comparable: 128 - (over.refused ?? 0) - (over.baselineFailed ?? 0),
      amountChanged: over.amountChanged ?? 0,
      refused: over.refused ?? 0,
      executionFailed: 0,
      baselineFailed: over.baselineFailed ?? 0,
    },
    derived: over.derived ?? null,
  })
  const decisionRequired = (amountChanged: number, baselineFailed = 0) =>
    apiError('ASSESSMENT_ITEM_CHANGE_DECISION_REQUIRED', {
      currentRevisionId: REVISION_ID,
      impactToken: 'token-1',
      form: {
        changed: false,
        inReview: { total: 0, incompatible: 0 },
        approved: { total: 128, incompatible: 0 },
      },
      review: {
        changed: false,
        open: 0,
        blocked: 0,
        sameStageMappable: 0,
        stageRemoved: 0,
        pastChanged: 0,
      },
      scoring: scoring({ amountChanged, baselineFailed }),
    })

  const openEditor = async (
    updateItem: (call: { payload: Record<string, unknown> }) => unknown,
  ) => {
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: [
                { id: 'assessment/batch-items', path: '/assessment/batches/:batchId/items' },
              ].map((entry) => ({ ...entry, layout: 'admin' })),
              collections: {
                'assessment/calculator-authoring-options': [
                  {
                    id: 'assessment/fixed-calculator',
                    ref: 'fixed@1',
                    label: '固定分值',
                    order: 10,
                    editor: 'line',
                  },
                ],
              },
              slots: {
                'assessment/calculator-editor': [
                  { id: 'assessment/fixed-calculator-editor', order: 10 },
                ],
              },
            }),
        },
        assessment: {
          getBatch: () => Effect.succeed({ batch: adminBatch() }),
          listScoreGroups: () =>
            Effect.succeed({ groups: [paper], version: 1, capabilities: { canManage: true } }),
          listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: true } }),
          itemOptions: () =>
            Effect.succeed({
              orgTypes: [{ id: ORG_TYPE_ID, code: 'class', name: '班级' }],
              roles: [{ id: ROLE_ID, name: '审核员' }],
            }),
          reviewAlerts: () =>
            Effect.succeed({
              groups: [],
              blocked: { groupPage: 1, groupTotal: 0, pageSize: 20, waiting: 0, units: 0 },
              unreachable: NOBODY_UNREACHABLE,
            }),
          reviewCoverage: () => Effect.succeed({ nodes: [] }),
          listUnreachableParticipants: () =>
            Effect.succeed({ items: [], total: 0, page: 1, pageSize: 10 }),
          checkItem: () => Effect.succeed({ issues: [], standing: [] }),
          previewScoring: () =>
            Effect.succeed({
              calculator: { ref: 'fixed@1', contractHash: 'contract-1' },
              inputSchema: {
                type: 'object',
                properties: {},
                required: [],
                additionalProperties: false,
              },
              bindableFields: [],
            }),
          updateItem,
        },
      }),
      routes: [
        { path: '/assessment/batches/:batchId/items', element: <ItemSettingsPage /> },
      ] as never,
      registry: {
        slots: {
          'assessment/calculator-editor': {
            'assessment/fixed-calculator-editor': lazy(
              () => (() => import('../src/client/items/FixedCalculatorEditor.tsx'))() as never,
            ),
          },
        },
      },
      route: `/assessment/batches/${BATCH_ID}/items?question=${ITEM_ID}`,
    })
  }

  const retitleAndSave = async () => {
    await expect.element(page.getByRole('textbox', { name: '名称', exact: true })).toBeVisible()
    await page.getByRole('textbox', { name: '名称', exact: true }).fill('学生干部任职(改名)')
    await page.getByTestId('item-save').click()
  }

  it('tells how many amounts change, and takes the token alone as the answer', async () => {
    const sent: Record<string, unknown>[] = []
    await openEditor((call) => {
      sent.push(call.payload)
      return sent.length === 1
        ? Effect.fail(decisionRequired(47))
        : Effect.succeed({ item: item() })
    })
    await retitleAndSave()
    const section = page.getByTestId('impact-scoring')
    await expect.element(section).toBeVisible()
    await expect.element(section).toHaveAttribute('data-approved', '128')
    await expect.element(section).toHaveAttribute('data-amount-changed', '47')
    await page.getByRole('dialog').getByRole('button', { name: '保存', exact: false }).click()
    await vi.waitFor(() => expect(sent).toHaveLength(2))
    // nothing to choose: the acknowledgement is the token, and only the token
    expect(sent[1]?.['effects']).toEqual({ impactToken: 'token-1' })
  }, 30_000)

  it('says what the rule in force already cannot score, and still lets it be replaced', async () => {
    const sent: Record<string, unknown>[] = []
    await openEditor((call) => {
      sent.push(call.payload)
      return sent.length === 1
        ? Effect.fail(decisionRequired(0, 3))
        : Effect.succeed({ item: item() })
    })
    await retitleAndSave()
    const section = page.getByTestId('impact-scoring')
    await expect.element(section).toBeVisible()
    await expect.element(section).toHaveAttribute('data-baseline-failed', '3')
    // and the way forward is open: replacing the rule is the repair
    await expect.element(page.getByTestId('impact-scoring-stuck')).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: '保存', exact: false }).click()
    await vi.waitFor(() => expect(sent).toHaveLength(2))
  }, 30_000)

  it('offers no way through when the rule cannot take what stands', async () => {
    const sent: Record<string, unknown>[] = []
    await openEditor((call) => {
      sent.push(call.payload)
      return Effect.fail(
        apiError('ASSESSMENT_ITEM_SCORING_INCOMPATIBLE', {
          itemId: ITEM_ID,
          approved: { total: 128, refused: 4, executionFailed: 3 },
          derived: null,
        }),
      )
    })
    await retitleAndSave()
    // a refusal, said where the save was made; no dialog asks anything
    await expect.element(page.getByRole('alert').first()).toBeVisible()
    expect(document.querySelector('[data-testid="impact-scoring"]')).toBeNull()
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    await expect.element(page.getByRole('textbox', { name: '名称', exact: true })).toBeVisible()
  }, 30_000)
})
