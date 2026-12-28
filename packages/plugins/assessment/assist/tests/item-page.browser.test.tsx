import FixedCalculatorEditor from '@qualy/plugin-assessment/client/items/FixedCalculatorEditor'
import ItemSettingsPage from '@qualy/plugin-assessment/client/items/ItemSettingsPage'
import Panel from '@qualy/plugin-assistant/client/Panel'
import { updateAssistant } from '@qualy/web-runtime'
import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import DraftItems from '../src/client/DraftItems.tsx'
import ItemCard from '../src/client/ItemCard.tsx'
import ItemReview from '../src/client/ItemReview.tsx'
import type { QuestionChange } from '../src/item-card.ts'
import { addressNow, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The assistant on the page a round's questions are set up on: its way in,
// and a change of a question read over in the question's own form. The real
// panel stands beside the real page, over a server that answers as scripted.

const BATCH = '01930000-0000-7000-8000-0000000000b1'
const PAPER = '01930000-0000-7000-8000-0000000000b2'
const ITEM = '01930001-0000-7000-8000-000000000001'
const FIRST = '01930002-0000-7000-8000-000000000001'
const SECOND = '01930002-0000-7000-8000-000000000002'
const CONVERSATION = '01920000-0000-7000-8000-0000000000c1'
const ROLE = '01930003-0000-7000-8000-000000000001'
const UNIT = '01930003-0000-7000-8000-000000000002'
const ROUND = '2026 秋季测评'

const configOf = (amount: string) => ({
  entryChannels: ['participant'],
  formConfig: {
    fields: [
      { id: 'activity', key: 'activity', type: 'text', label: '活动名称', required: true },
      { id: 'proof', key: 'proof', type: 'attachment', label: '证明材料', maxCount: 3 },
    ] as Record<string, string | number | boolean>[],
  },
  // as a server writes it: the facade that builds one reaches the database
  scoringConfig: {
    version: 1,
    calculator: { ref: 'fixed@1', config: { value: amount } },
    aggregator: { ref: 'sum@1', config: {} },
    recognitions: {},
    bindings: {},
  },
  reviewPolicy: {
    normal: {
      stages: [
        {
          id: 'first',
          label: '初审',
          selector: { kind: 'roleAt', nodeTypeId: UNIT, roleIds: [ROLE] },
          quorum: { type: 'any' },
        },
      ],
    },
    escalation: { stages: [] },
  },
  displayConfig: { basis: '第八条 参加志愿服务的，每次计 0.5 分，累计不超过 3 分。' },
})
const itemOf = (revisionId: string, amount: string) => ({
  id: ITEM,
  batchId: BATCH,
  itemType: 'evidence',
  title: '志愿服务',
  scoreGroupId: PAPER,
  maxEntries: null as number | null,
  sortOrder: 0,
  status: 'draft',
  voidReason: null,
  currentRevision: {
    id: revisionId,
    revisionNo: revisionId === FIRST ? 1 : 2,
    ...configOf(amount),
    reason: null,
    createdAt: '2026-09-01T00:00:00.000Z',
  },
  createdAt: '2026-09-01T00:00:00.000Z',
})
/** half a point more each time, six times at most */
const change: QuestionChange = {
  itemId: ITEM,
  revisionId: FIRST,
  title: '志愿服务',
  scoreGroupId: PAPER,
  maxEntries: 6,
  itemType: 'evidence',
  config: configOf('1'),
}

const ability = {
  code: 'assessment.items',
  name: '项目编写',
  purpose: '根据计分规则起草测评项目。',
  data: ['测评批次的项目配置'],
  operations: [{ label: '修改项目', always: false }],
  providers: [{ name: '服务商甲', company: '甲公司', region: '北京' }],
  offers: '起草和修改测评项目',
  starters: ['根据计分规则起草项目'],
  objects: [
    { type: 'assessment-batch', label: '测评批次', icon: 'list-checks' },
    { type: 'assessment-item', label: '测评项目', icon: 'clipboard-list' },
  ],
}

const line = {
  object: {
    type: 'assessment-item',
    label: '测评项目',
    icon: 'clipboard-list',
    id: ITEM,
    name: '志愿服务',
    version: '第 1 版',
    within: { type: 'assessment-batch', id: BATCH },
  },
  card: {
    kind: 'change',
    more: 0,
    unsaid: [],
    differences: [
      { of: 'amount', where: [], was: '0.5', now: '1' },
      { of: 'entries', was: null, now: 6 },
    ],
  },
  facts: [],
  outcome: null,
  left: false,
}

/** the page of the round with the panel beside it, for a reader who may use these abilities */
const open = async ({
  abilities = [ability],
  empty = false,
  at = '',
}: {
  readonly abilities?: readonly (typeof ability)[]
  readonly empty?: boolean
  readonly at?: string
} = {}) => {
  const held = { item: itemOf(FIRST, '0.5') }
  const card = {
    kind: 'change',
    id: 'card',
    change: 1,
    status: 'pending',
    operation: '修改项目',
    lines: [line],
    note: '每次改为 1 分，最多申报 6 次',
    undo: '可在项目页改回，或恢复此前的版本',
    affects: '本批次其他管理员可见，参评人目前不可见',
    choices: [],
    component: 'assessment-assist/item-card',
    detail: true,
    by: null as string | null,
    under: null,
    grant: null,
    outcome: null as string | null,
  }
  let revision = 1
  const settle = (more: Partial<typeof card>) =>
    Effect.sync(() => {
      Object.assign(card, more)
      revision++
      return { status: card.status }
    })
  const calls = {
    sendMessage: vi.fn((_: { payload: Record<string, unknown> }) =>
      Effect.succeed({ id: CONVERSATION }),
    ),
    // the business is asked, and answers from what is stored
    checkChange: vi.fn(() =>
      Effect.suspend(() =>
        held.item.currentRevision.scoringConfig.calculator.config.value === '1'
          ? settle({ status: 'done', by: 'page' })
          : settle({ status: 'moved' }),
      ),
    ),
    decideChange: vi.fn((_: { payload: { decision: string } }) => settle({ status: 'declined' })),
    updateItem: vi.fn(({ payload }: { payload: Record<string, any> }) =>
      Effect.sync(() => {
        const saved = itemOf(SECOND, '1')
        held.item = {
          ...saved,
          maxEntries: payload['maxEntries'],
          currentRevision: {
            ...saved.currentRevision,
            scoringConfig: payload['config'].scoringConfig,
          },
        }
        return { item: held.item }
      }),
    ),
  }
  const conversation = () => ({
    id: CONVERSATION,
    title: '秋季测评项目',
    titleSource: 'model',
    lastActiveAt: new Date().toISOString(),
    revision,
  })
  const fixed = {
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
      'assessment/calculator-editor': [{ id: 'assessment/fixed-calculator-editor', order: 10 }],
      'assessment/question-making': [{ id: 'assessment-assist/draft-items', order: 10 }],
      'assessment/question-review': [{ id: 'assessment-assist/item-review', order: 10 }],
      'assistant/card': [{ id: 'assessment-assist/item-card', order: 20 }],
    },
  }
  await renderScreen({
    client: fakeClient({
      llmFeatures: { notice: () => Effect.succeed({ seen: true, tips: [], digest: 'v' }) },
      assistant: {
        listAbilities: () =>
          Effect.succeed({ visible: abilities.length > 0, abilities, allowed: [ability.code] }),
        listConversations: () =>
          Effect.sync(() => ({ items: [conversation()], nextCursor: null, displayName: '林知远' })),
        getConversation: () =>
          Effect.sync(() => ({
            conversation: conversation(),
            turn: { id: 'turn', status: 'completed', broken: null, current: null },
            waiting: null,
            entries: [{ ...card }],
            overview: { goal: '', results: [], decisions: [], sources: [], grants: [] },
          })),
        getChange: () => Effect.succeed({ detail: change }),
        createConversation: () => Effect.succeed({ id: CONVERSATION }),
        sendMessage: calls.sendMessage,
        checkChange: calls.checkChange,
        decideChange: calls.decideChange,
      },
      app: {
        getManifest: {
          ...emptyManifest(),
          pages: [
            {
              id: 'assessment/batch-items',
              path: '/assessment/batches/:batchId/items',
              layout: 'app-shell/v1',
              object: { type: 'assessment-item', param: 'question', in: 'query' },
              within: { type: 'assessment-batch', param: 'batchId' },
            },
          ],
          ...fixed,
        },
      },
      assessment: {
        getBatch: () =>
          Effect.succeed({
            batch: {
              id: BATCH,
              name: ROUND,
              descriptionMd: null,
              manageable: true,
              reviewReasons: { reject: [], escalate: [] },
              response: null,
              capabilities: {
                personal: false,
                review: false,
                record: false,
                manage: true,
                redetermine: false,
                readAll: false,
              },
              participantCount: 0,
              materialRange: { start: '2026-09-01', end: '2027-01-31' },
              timezone: 'Asia/Shanghai',
              status: 'draft',
              configRevision: 0,
              currentPhaseId: null,
              currentPhaseName: null,
              createdAt: '2026-09-01T00:00:00.000Z',
            },
          }),
        listScoreGroups: () =>
          Effect.succeed({
            groups: empty
              ? []
              : [
                  {
                    id: PAPER,
                    parentGroupId: null,
                    name: '综合测评',
                    cap: '100',
                    floor: null,
                    sortOrder: 0,
                    itemCount: 1,
                  },
                ],
            version: 1,
            capabilities: { canManage: true },
          }),
        listItems: () =>
          Effect.sync(() => ({
            items: empty ? [] : [held.item],
            capabilities: { canManage: true },
          })),
        itemOptions: () =>
          Effect.succeed({
            orgTypes: [{ id: UNIT, code: 'unit', name: '部门' }],
            roles: [{ id: ROLE, name: '初审员' }],
          }),
        reviewAlerts: () =>
          Effect.succeed({
            groups: [],
            blocked: { groupPage: 1, groupTotal: 0, pageSize: 20, waiting: 0, units: 0 },
            unreachable: { routes: [], cannotSubmit: 0, cannotAppeal: 0 },
          }),
        reviewCoverage: () => Effect.succeed({ nodes: [] }),
        listUnreachableParticipants: () =>
          Effect.succeed({ items: [], total: 0, page: 1, pageSize: 10 }),
        checkItem: () => Effect.succeed({ issues: [], standing: [] }),
        listItemRevisions: () => Effect.succeed({ revisions: [], nextCursor: null }),
        updateItem: calls.updateItem,
      },
    }),
    registry: {
      slots: {
        'assessment/calculator-editor': {
          'assessment/fixed-calculator-editor': FixedCalculatorEditor as never,
        },
        'assessment/question-making': { 'assessment-assist/draft-items': DraftItems as never },
        'assessment/question-review': { 'assessment-assist/item-review': ItemReview as never },
        'assistant/card': { 'assessment-assist/item-card': ItemCard as never },
      },
    },
    route: `/assessment/batches/${BATCH}/items${at}`,
    path: '/assessment/batches/:batchId/items',
    // The host supplies a full-height flex column in the application.
    children: (
      <div style={{ display: 'flex', height: '100dvh' }}>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            height: '100dvh',
            flex: 1,
            minWidth: 0,
          }}
        >
          <ItemSettingsPage />
        </div>
        <Panel />
      </div>
    ),
  })
  return { ...calls, held }
}

const input = page.getByTestId('assistant-input')
const card = page.getByTestId('assistant-card')
const amount = () => page.getByTestId('question-form').getByLabelText('每条', { exact: true })
const draftKey = () => page.getByRole('button', { name: 'AI 起草' })

/** the conversation whose one card asks for the change */
const talk = async () => {
  updateAssistant({ open: true })
  await page.getByRole('button', { name: /，对话历史$/ }).click()
  await page
    .getByTestId('assistant-history')
    .getByRole('button', { name: /^秋季测评项目/ })
    .click()
  await expect.element(card).toBeVisible()
}
const lookedAt = async () => {
  await talk()
  await card.getByRole('button', { name: '在编辑器中核对' }).click()
  await expect.element(amount()).toHaveValue('1')
}

afterEach(async () => {
  updateAssistant({
    open: false,
    request: undefined,
    review: undefined,
    report: undefined,
    location: undefined,
  })
  await page.viewport(1280, 800)
})

describe('the way into the assistant on the page', () => {
  it('begins with the round it is on and the words that ask for its questions', async () => {
    const { sendMessage } = await open()
    await expect
      .element(page.getByTestId('structure-head').getByRole('button', { name: '新建' }))
      .toBeVisible()
    await draftKey().click()
    await expect.element(input).toHaveValue('请根据下面的计分规则起草项目：\n')
    await expect.element(input).toHaveFocus()
    await expect.element(page.getByTestId('assistant-panel')).toMatchTextContent(ROUND)
    expect(sendMessage).not.toHaveBeenCalled()
    await userEvent.keyboard('参加志愿服务的，每次计 0.5 分。')
    await page.getByTestId('assistant-send').click()
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledOnce())
    expect(sendMessage.mock.calls[0]![0].payload).toMatchObject({
      text: '请根据下面的计分规则起草项目：\n参加志愿服务的，每次计 0.5 分。',
      references: [{ type: 'assessment-batch', id: BATCH, name: ROUND }],
      ability: 'assessment.items',
    })
  })

  it('is one of the ways to begin where nothing is set up yet', async () => {
    await open({ empty: true })
    await expect.element(page.getByRole('button', { name: '开始设置' })).toBeVisible()
    await expect.element(page.getByText('从计分规则开始')).toBeVisible()
    await draftKey().click()
    await expect.element(input).toHaveValue('请根据下面的计分规则起草项目：\n')
  })

  it.each([
    ['has no assistant at all', []],
    ['may not use this ability', [{ ...ability, code: 'demo.rooms' }]],
  ])('is not there for a reader who %s', async (_, abilities) => {
    await open({ abilities })
    await expect.element(page.getByRole('button', { name: '新建', exact: true })).toBeVisible()
    await expect.element(draftKey()).not.toBeInTheDocument()
  })
})

describe('a change of a question, read over in its form', () => {
  it('is put in from its card, tried and saved there, and done on the card', async () => {
    const { updateItem, checkChange, decideChange } = await open()
    await lookedAt()
    expect(addressNow()).toContain(`question=${ITEM}`)
    const compared = page.getByTestId('version-unsaved')
    await expect.element(compared.getByRole('heading').first()).toHaveTextContent('AI 建议')
    expect(compared.getByTestId('change').elements()).toHaveLength(2)
    // decided there and in one place at a time, and the card says how
    await expect.element(card.getByTestId('item-review-steps')).toBeVisible()
    await expect.element(card.getByRole('button', { name: '允许' })).not.toBeInTheDocument()
    // which is adopted by saving it: the filled key, though the question is
    // not in use yet and could be published with it
    const save = page.getByTestId('question-bar').getByRole('button', { name: '保存', exact: true })
    await expect.element(save).toHaveAttribute('data-variant', 'default')
    await save.click()
    await vi.waitFor(() => expect(checkChange).toHaveBeenCalledOnce())
    expect(updateItem.mock.calls[0]![0].payload).toMatchObject({
      maxEntries: 6,
      expectedRevisionId: FIRST,
    })
    await expect.element(card).toMatchTextContent('已完成')
    expect(decideChange).not.toHaveBeenCalled()
  })

  it('is declined by letting go of it', async () => {
    const { updateItem, checkChange, decideChange } = await open({ at: `?question=${ITEM}` })
    await expect.element(amount()).toHaveValue('0.5')
    await lookedAt()
    await page.getByTestId('version-unsaved').getByRole('button', { name: '放弃修改' }).click()
    await vi.waitFor(() => expect(decideChange).toHaveBeenCalledOnce())
    expect(decideChange.mock.calls[0]![0].payload.decision).toBe('decline')
    await expect.element(card).toMatchTextContent('未允许')
    await expect.element(amount()).toHaveValue('0.5')
    expect(updateItem).not.toHaveBeenCalled()
    expect(checkChange).not.toHaveBeenCalled()
  })

  it('is said to have changed where somebody saved the question since', async () => {
    const { held, checkChange } = await open()
    held.item = itemOf(SECOND, '0.8')
    await talk()
    await card.getByRole('button', { name: '在编辑器中核对' }).click()
    await vi.waitFor(() => expect(checkChange).toHaveBeenCalledOnce())
    await expect.element(card).toMatchTextContent('内容已变化')
    await expect.element(amount()).toHaveValue('0.8')
  })

  it('goes with the page, and its card asks as it did', async () => {
    const { decideChange, checkChange } = await open()
    await lookedAt()
    await page.getByRole('button', { name: '返回项目配置' }).click()
    await expect.element(card.getByRole('button', { name: '允许', exact: true })).toBeEnabled()
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument()
    await page.getByTestId('structure-row').getByRole('button', { name: '志愿服务' }).click()
    await expect.element(amount()).toHaveValue('0.5')
    expect(decideChange).not.toHaveBeenCalled()
    expect(checkChange).not.toHaveBeenCalled()
  })
})
