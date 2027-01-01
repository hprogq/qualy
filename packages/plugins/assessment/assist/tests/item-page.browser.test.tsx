import FixedCalculatorEditor from '@qualy/plugin-assessment/client/items/FixedCalculatorEditor'
import ItemSettingsPage from '@qualy/plugin-assessment/client/items/ItemSettingsPage'
import Panel from '@qualy/plugin-assistant/client/Panel'
import { updateAssistant } from '@qualy/web-runtime'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import DraftItems from '../src/client/DraftItems.tsx'
import ItemCard from '../src/client/ItemCard.tsx'
import ItemReview from '../src/client/ItemReview.tsx'
import type { QuestionChange, QuestionDraft } from '../src/item-card.ts'
import { addressNow, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The assistant on the page a round's questions are set up on: its way in,
// and a change of a question read over in the question's own form. The real
// panel stands beside the real page, over a server that answers as scripted.

const BATCH = '01930000-0000-7000-8000-0000000000b1'
const PAPER = '01930000-0000-7000-8000-0000000000b2'
const ITEM = '01930001-0000-7000-8000-000000000001'
const FIRST = '01930002-0000-7000-8000-000000000001'
const SECOND = '01930002-0000-7000-8000-000000000002'
const THIRD = '01930001-0000-7000-8000-000000000003'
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
  state: 'waiting' as string | null,
  detail: true,
}

const RULE = '第八条 参加志愿服务的，每次计 0.5 分，累计不超过 3 分。'
/** two questions the round does not have yet, on one card */
const drafted = (title: string) => ({
  ...line,
  object: { ...line.object, id: null, name: title, version: null },
  card: {
    kind: 'question',
    unsaid: [],
    assumed: [],
    question: {
      title,
      group: [],
      filedBy: 'participants',
      entries: null,
      counted: 0,
      description: null,
      basis: RULE,
      score: { by: 'fixed', amount: '0.5' },
      determined: [],
      fields: [],
      review: null,
    },
  },
})
const draft = (title: string): QuestionDraft => ({
  title,
  scoreGroupId: PAPER,
  maxEntries: null,
  itemType: 'evidence',
  config: configOf('0.5'),
  grounds: [{ name: '第八条', from: '评定办法', text: RULE }],
  kept: {},
})
const DRAFTS = ['志愿服务活动', '无偿献血']

/** the page of the round with the panel beside it, for a reader who may use these abilities */
const open = async ({
  abilities = [ability],
  empty = false,
  at = '',
  drafts = false,
}: {
  readonly abilities?: readonly (typeof ability)[]
  readonly empty?: boolean
  readonly at?: string
  /** the card is about two new questions instead of a change of the one there is */
  readonly drafts?: boolean
} = {}) => {
  const held = { item: itemOf(FIRST, '0.5') }
  const card = {
    kind: 'change',
    id: 'card',
    change: 1,
    status: 'pending',
    operation: drafts ? '新建项目' : '修改项目',
    lines: (drafts ? DRAFTS.map(drafted) : [line]) as (typeof line)[],
    note: '每次改为 1 分，最多申报 6 次',
    undo: '可在项目页改回，或恢复此前的版本',
    affects: '本批次其他管理员可见，参评人目前不可见',
    choices: [],
    component: 'assessment-assist/item-card',
    apart: drafts,
    words: drafts
      ? {
          allow: ['加入批次', '加入 2 个项目'],
          decline: '不加入',
          done: '已加入',
          left: '未加入',
        }
      : null,
    by: null as string | null,
    under: null,
    grant: null,
    outcome: null as string | null,
  }
  let revision = 1
  const settle = (more: Partial<typeof card>) =>
    Effect.sync(() => {
      Object.assign(card, more)
      // the one thing it is about stands as it does
      card.lines = card.lines.map((one) => ({
        ...one,
        state: card.status === 'pending' ? 'waiting' : card.status === 'done' ? 'done' : null,
      }))
      revision++
      return { status: card.status }
    })
  /** one of the drafts, as it was decided */
  const settleOne = (at: number, id: string | null) => {
    card.lines = card.lines.map((one, n) =>
      n + 1 === at
        ? { ...one, object: { ...one.object, id: id! }, state: id === null ? 'left' : 'done' }
        : one,
    )
    if (card.lines.every(({ state }) => state !== 'waiting')) card.status = 'done'
    revision++
    return { status: card.status }
  }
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
    decideChange: vi.fn(
      ({ payload: { decision, only } }: { payload: { decision: string; only?: number } }) =>
        only === undefined
          ? settle({ status: 'declined' })
          : Effect.sync(() => settleOne(only, decision === 'once' ? SECOND : null)),
    ),
    madeChange: vi.fn(({ payload: { line: at, id } }: { payload: { line: number; id: string } }) =>
      Effect.sync(() => settleOne(at, id)),
    ),
    createItem: vi.fn(({ payload }: { payload: Record<string, any> }) =>
      Effect.sync(() => ({
        item: { ...itemOf(FIRST, '0.5'), id: THIRD, title: payload['title'] },
      })),
    ),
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
          Effect.succeed({
            visible: abilities.length > 0,
            open: abilities.map(({ code }) => code),
            kinds: [],
            allowed: [ability],
          }),
        getHere: () =>
          Effect.succeed({
            reader: '林知远',
            about: null,
            offers: '起草项目',
            asks: [
              { label: '从章程起草项目', says: '请根据所附条款起草项目。', write: null },
              {
                label: '从文字起草项目',
                says: '从文字起草项目',
                write: { fill: '请根据下面的计分规则起草项目：\n', wants: null },
              },
            ].map((ask) => ({
              ...ask,
              ability: 'assessment.items',
              icon: 'clipboard-list',
              hint: null,
              material: null,
              due: false,
            })),
          }),
        listConversations: () => Effect.sync(() => ({ items: [conversation()], nextCursor: null })),
        getConversation: () =>
          Effect.sync(() => ({
            conversation: conversation(),
            turn: { id: 'turn', status: 'completed', broken: null, current: null },
            waiting: null,
            entries: [{ ...card }],
            overview: { goal: '', results: [], decisions: [], sources: [], grants: [] },
            next: [],
          })),
        getChange: ({ query }: { query: { line?: string } }) =>
          Effect.succeed({ detail: drafts ? draft(DRAFTS[Number(query.line) - 1]!) : change }),
        createConversation: () => Effect.succeed({ id: CONVERSATION }),
        sendMessage: calls.sendMessage,
        checkChange: calls.checkChange,
        decideChange: calls.decideChange,
        madeChange: calls.madeChange,
      },
      app: {
        getManifest: {
          ...emptyManifest(),
          pages: [
            {
              id: 'assessment/batch-items',
              path: '/assessment/batches/:batchId/items',
              layout: 'app-shell/v1',
              object: { type: 'assessment-item', param: 'question', in: 'query', proposed: true },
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
        getQuestionsStanding: () => Effect.succeed({ items: [] }),
        listVacancies: () => Effect.succeed({ steps: [] }),
        listUnreachableParticipants: () =>
          Effect.succeed({ items: [], total: 0, page: 1, pageSize: 10 }),
        checkItem: () => Effect.succeed({ issues: [], standing: [] }),
        listItemRevisions: () =>
          Effect.sync(() => ({
            revisions: [
              { ...held.item.currentRevision, authorName: '林知远', parts: {}, handled: null },
            ],
            nextCursor: null,
          })),
        updateItem: calls.updateItem,
        createItem: calls.createItem,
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
const amount = () => page.getByTestId('fixed-amount')
/** the way in stands among what can be made */
const draftKey = async () => {
  await page.getByRole('button', { name: '新建', exact: true }).click()
  return page.getByRole('menuitem', { name: 'AI 起草' })
}
/** what the amount is said to be, on its own page of the question */
const amountIs = async (value: string) => {
  await page.getByTestId('rail-scoring').click()
  await expect.element(amount()).toHaveValue(value)
}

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
  await card.getByRole('button', { name: '在页面上核对' }).click()
  // what it would change is read first
  await expect.element(page.getByTestId('version-view')).toMatchTextContent('AI 建议')
}

afterEach(async () => {
  updateAssistant({
    open: false,
    request: undefined,
    review: undefined,
    report: undefined,
  })
  await page.viewport(1280, 800)
})
beforeEach(() => page.viewport(1600, 900))

describe('the way into the assistant on the page', () => {
  it('opens on what there is to draft from, in a conversation of its own', async () => {
    const { sendMessage } = await open()
    await talk()
    await (await draftKey()).click()
    const starters = page.getByTestId('assistant-starter')
    await expect.element(starters.first()).toHaveTextContent('从章程起草项目')
    // the one that was open before is left as it is, and a change in it waits
    await expect.element(card).not.toBeInTheDocument()
    await starters.nth(1).click()
    await expect.element(input).toHaveValue('请根据下面的计分规则起草项目：\n')
    await expect.element(input).toHaveFocus()
    await userEvent.keyboard('参加志愿服务的，每次计 0.5 分。')
    await page.getByTestId('assistant-send').click()
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledOnce())
    expect(sendMessage.mock.calls[0]![0].payload).toMatchObject({
      text: '请根据下面的计分规则起草项目：\n参加志愿服务的，每次计 0.5 分。',
      ability: 'assessment.items',
    })
  })

  it('is one of the ways to begin where nothing is set up yet', async () => {
    await open({ empty: true })
    await expect.element(page.getByTestId('paper-start')).toBeVisible()
    await page.getByRole('button', { name: 'AI 起草' }).click()
    await expect.element(page.getByTestId('assistant-starter').first()).toBeVisible()
  })

  it.each([
    ['has no assistant at all', []],
    ['may not use this ability', [{ ...ability, code: 'demo.rooms' }]],
  ])('is not there for a reader who %s', async (_, abilities) => {
    await open({ abilities })
    const way = await draftKey()
    await expect.element(page.getByRole('menuitem', { name: '新建项目' })).toBeVisible()
    await expect.element(way).not.toBeInTheDocument()
  })
})

describe('a change of a question, read over on its pages', () => {
  it('is put in from its card, tried and saved there, and done on the card', async () => {
    const { updateItem, checkChange, decideChange } = await open()
    await lookedAt()
    expect(addressNow()).toContain(`question=${ITEM}`)
    const compared = page.getByTestId('version-view')
    await expect.poll(() => compared.getByTestId('change').elements()).toHaveLength(2)
    await amountIs('1')
    // decided there and in one place at a time, and the card says how
    await expect.element(card).toMatchTextContent('已放入页面，保存后生效')
    await expect.element(card.getByRole('button', { name: '允许' })).not.toBeInTheDocument()
    // which is adopted by saving it
    await page.getByTestId('setup-save').click()
    await vi.waitFor(() => expect(checkChange).toHaveBeenCalledOnce())
    expect(updateItem.mock.calls[0]![0].payload).toMatchObject({
      maxEntries: 6,
      expectedRevisionId: FIRST,
    })
    await expect.element(card).toMatchTextContent('已完成')
    expect(decideChange).not.toHaveBeenCalled()
  })

  it('is declined by letting go of it', async () => {
    const { updateItem, checkChange, decideChange } = await open({
      at: `?question=${ITEM}&panel=scoring`,
    })
    await expect.element(amount()).toHaveValue('0.5')
    await lookedAt()
    await page.getByTestId('versions-drop').click()
    await vi.waitFor(() => expect(decideChange).toHaveBeenCalledOnce())
    expect(decideChange.mock.calls[0]![0].payload.decision).toBe('decline')
    await expect.element(card).toMatchTextContent('未允许')
    await amountIs('0.5')
    expect(updateItem).not.toHaveBeenCalled()
    expect(checkChange).not.toHaveBeenCalled()
  })

  it('is said to have changed where somebody saved the question since', async () => {
    const { held, checkChange } = await open()
    held.item = itemOf(SECOND, '0.8')
    await talk()
    await card.getByRole('button', { name: '在页面上核对' }).click()
    await vi.waitFor(() => expect(checkChange).toHaveBeenCalledOnce())
    await expect.element(card).toMatchTextContent('内容已变化')
    await amountIs('0.8')
  })

  it('goes with the page, and its card asks as it did', async () => {
    const { decideChange, checkChange } = await open()
    await lookedAt()
    await page.getByTestId('setup-back').click()
    await expect.element(card.getByRole('button', { name: '允许', exact: true })).toBeEnabled()
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument()
    await page.getByTestId('question-setup').click()
    await amountIs('0.5')
    expect(decideChange).not.toHaveBeenCalled()
    expect(checkChange).not.toHaveBeenCalled()
  })
})

describe('questions that are drafted, each read on the page it would have', () => {
  const rowOf = (name: string) => card.getByRole('button', { name: new RegExp(name) })
  const title = (name: string) => page.getByTestId('assistant-panel').getByText(name)
  const openedNow = () => new URLSearchParams(addressNow().split('?')[1]).get('question')

  it('are taken in one after another, changed there first or not', async () => {
    const { decideChange, madeChange, createItem } = await open({ drafts: true })
    await talk()
    await expect.element(card.getByRole('button', { name: '加入 2 个项目' })).toBeEnabled()
    await rowOf('志愿服务活动').click()
    const grounds = page.getByTestId('question-grounds')
    await expect.element(grounds).toMatchTextContent('评定办法第八条')
    await expect.element(page.getByText('AI 起草', { exact: true })).toBeVisible()
    expect(openedNow()).toBe('~1.1')
    // what a question is about goes along with what is written beside it
    await expect.element(title('志愿服务活动').last()).toBeVisible()
    await page.getByTestId('proposed-take').click()
    expect(decideChange.mock.calls[0]![0].payload).toEqual({ decision: 'once', only: 1 })

    // the next one takes its place by itself
    await vi.waitFor(() => expect(openedNow()).toBe('~1.2'))
    await page.getByTestId('proposed-setup').click()
    await expect.element(page.getByTestId('setup-standing')).toHaveTextContent('AI 起草，尚未加入')
    await page.getByTestId('setup-title').fill('参加无偿献血')
    await page.getByTestId('setup-save').click()
    await vi.waitFor(() => expect(madeChange).toHaveBeenCalledOnce())
    expect(createItem.mock.calls[0]![0].payload['title']).toBe('参加无偿献血')
    expect(madeChange.mock.calls[0]![0].payload).toEqual({ line: 2, id: THIRD })
    // with none left, the questions of the round are there
    await vi.waitFor(() => expect(openedNow()).toBe(null))
    await expect.element(card).toMatchTextContent('已加入')
  })

  it('are left out one by one as well', async () => {
    const { decideChange } = await open({ drafts: true })
    await talk()
    await rowOf('无偿献血').click()
    await page.getByTestId('proposed-leave').click()
    expect(decideChange.mock.calls[0]![0].payload).toEqual({ decision: 'decline', only: 2 })
    await vi.waitFor(() => expect(openedNow()).toBe('~1.1'))
    await expect.element(card.getByRole('button', { name: '加入批次' })).toBeEnabled()
  })
})
