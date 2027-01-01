import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Locator, page, userEvent } from 'vitest/browser'
import type {
  CapabilityState,
  ChangeRow,
  ProviderView,
  ReachView,
  SettingsView,
  UseView,
} from '../src/api.ts'
import AiAssistPage from '../src/client/AiAssistPage.tsx'
import AttentionBadge from '../src/client/AttentionBadge.tsx'
import StageFigure from '../src/client/StageFigure.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The institution's AI settings (§32.111): what is open and who works for it,
// each ability on a page of its own, the agreement and every change. Nothing
// is confirmed that was not on the screen, and terms that have not moved are
// not read again.

const DIGEST = 'a'.repeat(64)
const SOURCE = '11111111-1111-4111-8111-111111111111'
const AGREEMENT = '# 服务协议\n\n版本：1\n\n## 1. 范围\n\n1.1 正文\n\n## 2. 责任\n\n2.1 其他'
const details = { legalName: '示例机构', department: '信息部', contact: 'ai@example.org' }
const operator = { name: '示例运营公司', contact: 'help@example.org' }

const state = (over: Partial<CapabilityState> = {}): CapabilityState => ({
  code: 'test.rooms',
  name: '会议室预订',
  purpose: '查询和预订会议室',
  icon: 'calendar-clock',
  data: [{ key: 'data:rooms', label: '会议室', personal: false }],
  operations: [
    {
      key: 'operation:book',
      id: 'test.rooms.book',
      label: '预订',
      always: false,
      reach: 'own',
      undo: '可在日程中取消',
    },
    {
      key: 'operation:drop',
      id: 'test.rooms.drop',
      label: '取消预订',
      always: true,
      reach: 'shared',
      undo: null,
    },
  ],
  state: 'on',
  enabled: true,
  available: true,
  confirmed: {
    at: '2026-12-22T13:30:00.000Z',
    by: { id: SOURCE, displayName: '张三' },
    change: SOURCE,
    version: null,
  },
  unchanged: true,
  conditions: [],
  previous: [{ key: 'purpose:x', label: 'x' }],
  added: [],
  removed: [],
  takesEffect: null,
  ...over,
})
const minutes = state({
  code: 'test.minutes',
  name: '会议纪要',
  purpose: '整理会议纪要',
  enabled: false,
  state: 'off',
})
const provider: ProviderView = {
  provider: 'one',
  name: '服务商甲',
  company: '甲公司',
  region: '北京',
  recipientId: 'one',
  regionId: 'bj',
  access: '北京',
  storage: '北京',
  service: '',
  training: '',
  cache: '',
  retention: '',
  deletion: '',
  sources: [],
  recordVersion: null,
  reviewedAt: null,
  models: [{ name: 'model-a', kind: 'chat', label: '对话' }],
  capabilities: ['test.rooms', 'test.minutes'],
}
const view = (over: Partial<SettingsView> = {}): SettingsView => ({
  service: state({ code: 'assistant', name: '助手' }),
  details,
  everyone: false,
  operator,
  version: '1',
  providers: [provider],
  capabilities: [state(), minutes],
  needsAttention: false,
  ...over,
})
const DAY = 86_400_000
const START = Date.parse('2026-11-27T16:00:00.000Z')
const days = (today: number, before = 0) =>
  Array.from({ length: 30 }, (_, at) => (at === 29 ? today : before))
const lately = (over: Partial<UseView> = {}): UseView => ({
  starts: Array.from({ length: 30 }, (_, at) => START + at * DAY),
  days: days(4, 1),
  people: 3,
  capabilities: [
    {
      code: 'test.rooms',
      days: days(2, 1),
      people: 2,
      operations: [{ id: 'test.rooms.book', count: 6 }],
    },
    { code: 'test.minutes', days: days(0), people: 0, operations: [] },
  ],
  budget: { days: 30, used: 36, spent: false, backOn: null },
  ...over,
})
const reached: readonly ReachView[] = [
  {
    code: 'test.rooms',
    everyone: false,
    people: 5,
    roles: [
      { id: SOURCE, name: '行政', people: 4 },
      { id: DIGEST.slice(0, 36), name: '机构管理员', people: 2 },
    ],
  },
]
const row = (over: Partial<ChangeRow>): ChangeRow => ({
  id: SOURCE,
  actor: { id: SOURCE, displayName: '张三' },
  occurredAt: '2026-12-22T13:30:00.000Z',
  kind: 'open',
  version: null,
  capabilities: [],
  changes: [],
  hasTerms: false,
  ...over,
})

const show = (
  settings: SettingsView,
  over: Record<string, unknown> = {},
  route = '/organization/ai',
) =>
  renderScreen({
    route,
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      llmFeatures: {
        settings: () => Effect.succeed(settings),
        use: () => Effect.succeed(lately()),
        reach: () => Effect.succeed(reached),
        agreement: () => Effect.succeed({ body: AGREEMENT, version: '1' }),
        changes: () => Effect.succeed({ items: [], nextCursor: null }),
        exempted: () => Effect.succeed({ items: [], nextCursor: null }),
        previewSettings: () => Effect.never,
        changeSettings: () => Effect.never,
        snapshot: () => Effect.never,
        ...over,
      },
    }),
    children: <AiAssistPage />,
  })
const answer = (body: string) => ({
  body,
  digest: DIGEST,
  requiresConfirmation: body !== '',
  changed: true,
})
const paid = (fn: ReturnType<typeof vi.fn>) =>
  fn.mock.calls.map(([request]) => (request as { payload: unknown }).payload)
const press = (name: string, within: Pick<Locator, 'getByRole'> = page) =>
  within.getByRole('button', { name, exact: true }).click()
const dialog = () => page.getByRole('dialog')
const stands = () =>
  Object.fromEntries(
    [...document.querySelectorAll('[data-ability]')].map((one) => [
      one.getAttribute('data-ability'),
      one.getAttribute('data-stands'),
    ]),
  )
const contents = () => page.getByRole('navigation', { name: 'AI 辅助' })
/** what stands out with whatever the reader is at: abilities, providers, and the wires between */
const lit = () =>
  [
    ...new Set(
      [...document.querySelectorAll('[data-lit]')].map(
        (one) => one.getAttribute('data-ability') ?? one.getAttribute('data-provider') ?? 'wire',
      ),
    ),
  ].toSorted()

beforeEach(() => page.viewport(1440, 900))
afterEach(() => vi.restoreAllMocks())

describe('turning AI on for the first time', () => {
  const fresh = view({
    service: state({ enabled: false, state: 'off', previous: [], confirmed: null }),
    details: null,
    capabilities: [
      state({ enabled: false, state: 'off', previous: [], confirmed: null }),
      state({ ...minutes, previous: [], confirmed: null }),
    ],
  })

  it('says what it is and what it takes, and asks nothing of how it is used', async () => {
    const use = vi.fn(() => Effect.succeed(lately()))
    await show(fresh, { use })
    await expect.element(page.getByTestId('ai-state')).toMatchTextContent('未启用')
    await expect.element(page.getByText('各项操作均由使用者确认后执行')).toBeVisible()
    await expect.element(page.getByText('启用前请准备')).toBeVisible()
    await expect.element(page.getByTestId('ai-processing').getByText('服务商甲')).toBeVisible()
    // nothing can be turned here yet, and nothing is on its way to anybody
    expect(page.getByRole('switch').elements()).toHaveLength(0)
    expect(use).not.toHaveBeenCalled()
  })

  it('takes the word given under the agreement on the screen, and takes it back when that moves', async () => {
    let version = 0
    const preview = vi.fn(() =>
      Effect.sync(() => ({ ...answer(AGREEMENT), digest: String(++version).repeat(64) })),
    )
    const change = vi.fn(() => Effect.succeed(answer('')))
    await show(fresh, { previewSettings: preview, changeSettings: change })
    await press('启用 AI 辅助')
    const enable = dialog().getByRole('button', { name: '启用', exact: true })
    await expect.element(enable).toBeDisabled()
    await expect.element(page.getByTestId('ai-declaration')).toBeDisabled()
    await expect.element(dialog().getByText(/填写机构全称/)).toBeVisible()
    await page.getByRole('textbox', { name: '机构全称' }).fill(details.legalName)
    await page.getByRole('textbox', { name: '责任部门' }).fill(details.department)
    await page.getByRole('textbox', { name: '公开联系方式' }).fill(details.contact)
    // no agreement is shown for an institution that opens nothing
    await expect.element(dialog().getByText(/选择要开通的能力/)).toBeVisible()
    expect(preview).not.toHaveBeenCalled()
    await dialog().getByRole('checkbox', { name: '会议室预订' }).click()
    await expect.element(page.getByTestId('ai-agreement').getByText(/正文/)).toBeVisible()
    await page.getByTestId('ai-declaration').click()
    await expect.element(enable).toBeEnabled()

    await dialog().getByRole('checkbox', { name: '会议纪要' }).click()
    await expect.element(enable).toBeDisabled()
    await expect.poll(() => version).toBe(2)
    await expect.element(page.getByTestId('ai-declaration')).not.toBeChecked()
    await page.getByTestId('ai-declaration').click()
    await enable.click()
    expect(paid(change)).toEqual([
      {
        kind: 'enable',
        details,
        capabilities: ['test.rooms', 'test.minutes'],
        digest: '2'.repeat(64),
        accepted: true,
      },
    ])
    await expect.element(dialog()).not.toBeInTheDocument()
  })

  it('goes from the form to the agreement on a phone, one after the other', async () => {
    await page.viewport(390, 844)
    await show(fresh, { previewSettings: () => Effect.succeed(answer(AGREEMENT)) })
    await press('启用 AI 辅助')
    const next = dialog().getByRole('button', { name: '下一步' })
    await expect.element(next).toBeDisabled()
    for (const [name, value] of [
      ['机构全称', details.legalName],
      ['责任部门', details.department],
      ['公开联系方式', details.contact],
    ] as const)
      await page.getByRole('textbox', { name }).fill(value)
    await dialog().getByRole('checkbox', { name: '会议室预订' }).click()
    await expect.element(page.getByTestId('ai-declaration')).not.toBeInTheDocument()
    await expect.element(next).toBeEnabled()
    await next.click()
    await expect.element(page.getByTestId('ai-agreement').getByText(/正文/)).toBeVisible()
    await expect.element(page.getByTestId('ai-declaration')).toBeVisible()
  })

  it('says a model service is missing, and whom to turn to', async () => {
    await show({ ...fresh, service: { ...fresh.service, available: false } })
    await expect.element(page.getByTestId('ai-unconfigured')).toBeVisible()
    await expect.element(page.getByText(operator.contact)).toBeVisible()
    await expect.element(page.getByRole('button', { name: '启用 AI 辅助' })).toBeDisabled()
    // nobody is said to work for it who does not
    await expect
      .element(page.getByTestId('ai-processing').getByText('尚未配置模型服务'))
      .toBeVisible()
  })
})

describe('the overview of an institution that uses AI', () => {
  it('runs a wire from what is open to who works for it, and tells how much it is used', async () => {
    await show(view())
    await expect.element(page.getByTestId('ai-state')).toMatchTextContent('已启用')
    expect(stands()).toEqual({ 'test.rooms': 'on', 'test.minutes': 'none' })
    const wires = (stands: string) =>
      [...document.querySelectorAll(`[data-wire="${stands}"]`)].filter(
        (one) => one.getBoundingClientRect().height > 0,
      )
    const away = (stands: string) =>
      wires(stands).map((one) =>
        getComputedStyle(one.querySelector('svg')!).clipPath.includes('100%'),
      )
    // one is drawn whole, the other not at all
    await expect.poll(() => new Set(away('on'))).toEqual(new Set([false]))
    await expect.poll(() => new Set(away('none'))).toEqual(new Set([true]))
    // and it runs from the edge of the one card to the edge of the other
    const edge = (card: string) => document.querySelector(card)!.getBoundingClientRect()
    const [from, to] = [edge('[data-ability="test.rooms"]'), edge('[data-provider="one"]')]
    for (const { left, right } of wires('on').map((one) => one.getBoundingClientRect())) {
      expect(left - from.right).toBeCloseTo(7, 0)
      expect(to.left - right).toBeCloseTo(7, 0)
    }
    const use = page.getByTestId('ai-use')
    await expect.element(use.getByText(/^33/)).toBeVisible()
    expect(use.element().textContent).toMatch(/使用人数/)
    await expect.element(page.getByTestId('ai-budget').getByText(/^36/)).toBeVisible()
    // the contents say how often each was used, and nothing of one that never was
    await expect.element(contents().getByText('31')).toBeVisible()
    expect(contents().element().textContent).toContain('未开通会议纪要')
  })

  it('has what goes together stand out, to a pointer and to the keyboard', async () => {
    await show(view())
    const abilities = page.getByTestId('ai-abilities')
    const rooms = abilities.getByRole('button', { name: '会议室预订', exact: true })
    await expect.element(rooms).toBeVisible()
    expect(lit()).toEqual([])
    await rooms.hover()
    await expect.poll(lit).toEqual(['one', 'test.rooms', 'wire'])
    // one that is not open leads to nobody
    await abilities.getByRole('button', { name: '会议纪要', exact: true }).hover()
    await expect.poll(lit).toEqual([])
    await page.getByTestId('ai-processing').getByText('服务商甲').hover()
    await expect.poll(lit).toEqual(['one', 'test.rooms', 'wire'])
    await page.getByTestId('ai-state').hover()
    await expect.poll(lit).toEqual([])
    for (let at = 0; at < 30 && document.activeElement !== rooms.element(); at += 1) {
      await userEvent.keyboard('{Tab}')
    }
    await expect.poll(lit).toEqual(['one', 'test.rooms', 'wire'])
  })

  it('brings nothing out in one column, where nothing runs from one to the other', async () => {
    await page.viewport(390, 844)
    await show(view())
    const rooms = page.getByTestId('ai-abilities').getByRole('button', { name: '会议室预订' })
    await expect.element(rooms).toBeVisible()
    const looks = () =>
      ['[data-ability="test.rooms"]', '[data-provider="one"]'].map(
        (card) => getComputedStyle(document.querySelector(card)!).boxShadow,
      )
    const before = looks()
    await rooms.hover()
    await expect.poll(lit).toContain('test.rooms')
    // as long as it would take to be seen
    await new Promise((done) => setTimeout(done, 300))
    expect(looks()).toEqual(before)
  })

  it('goes on without its figures where they cannot be counted', async () => {
    await show(view(), { use: () => Effect.fail(apiError('BAD_REQUEST')) })
    await expect.element(page.getByTestId('ai-processing').getByText('服务商甲')).toBeVisible()
    await expect.element(page.getByTestId('ai-use')).not.toBeInTheDocument()
    await expect.element(page.getByText('机构信息')).toBeVisible()
  })

  it('says what has run out, and when there is some again', async () => {
    const spent = { days: 30, used: 100, spent: true, backOn: '2026-12-29T06:00:00.000Z' }
    await show(view(), { use: () => Effect.succeed(lately({ budget: spent })) })
    await expect.element(page.getByTestId('ai-spent')).toBeVisible()
    await expect.element(page.getByText(/12月29日起逐步恢复/)).toBeVisible()
    expect(stands()['test.rooms']).toBe('due')
    // who may raise it stands where the institution itself does otherwise
    await expect.element(page.getByText(operator.contact)).toBeVisible()
  })

  it.each([
    ['off', { enabled: false, state: 'off' }, 'held', /AI 辅助已停用/],
    ['paused', { state: 'paused' }, 'due', /请您先确认服务协议/],
  ] as const)(
    'holds every switch while it is %s, and says why',
    async (_name, service, how, why) => {
      const rooms = state({ state: service.state })
      await show(view({ service: state(service), capabilities: [rooms, minutes] }))
      const held = page.getByRole('switch', { name: '会议室预订' })
      await expect.element(held).toBeDisabled()
      expect(stands()['test.rooms']).toBe(how)
      await held.hover({ force: true })
      await expect.element(page.getByRole('tooltip').getByText(why)).toBeVisible()
    },
  )

  it('says so when nothing is open and nobody would see the assistant', async () => {
    await show(view({ capabilities: [minutes] }))
    await expect.element(page.getByText(/尚未开通任何能力/)).toBeVisible()
  })

  it('corrects who the institution is while it is off as well', async () => {
    const change = vi.fn(() => Effect.succeed(answer('')))
    await show(
      view({
        service: state({ enabled: false, state: 'off' }),
        capabilities: [state({ state: 'off' }), minutes],
      }),
      { changeSettings: change },
    )
    await press('修改')
    await expect.element(dialog().getByRole('button', { name: '保存' })).toBeDisabled()
    await page.getByRole('textbox', { name: '责任部门' }).fill('数据管理部')
    await press('保存', dialog())
    expect(paid(change)).toEqual([
      { kind: 'details', details: { ...details, department: '数据管理部' } },
    ])
  })

  it('stops all of it only once that is confirmed', async () => {
    const change = vi.fn(() => Effect.succeed(answer('')))
    await show(view(), { changeSettings: change })
    await press('停用')
    expect(change).not.toHaveBeenCalled()
    await page.getByTestId('confirm-accept').click()
    expect(paid(change)).toEqual([{ kind: 'disable' }])
  })
})

describe('opening and closing an ability', () => {
  it('opens one only once its terms are ticked', async () => {
    const preview = vi.fn(() =>
      Effect.succeed(
        answer(
          '### 会议纪要\n\n| | |\n| --- | --- |\n| 用途 | 整理会议纪要 |\n| 发送给 | 甲公司 |',
        ),
      ),
    )
    const change = vi.fn(() => Effect.succeed(answer('')))
    await show(view(), { previewSettings: preview, changeSettings: change })
    await page.getByRole('switch', { name: '会议纪要' }).click()
    // the title has said which one, so the terms open on what they say of it
    await expect.element(dialog().getByRole('heading', { name: '开通「会议纪要」' })).toBeVisible()
    expect(page.getByTestId('ai-terms').getByRole('heading').elements()).toHaveLength(0)
    await expect.element(page.getByRole('rowheader', { name: '发送给' })).toBeVisible()
    // one ability is spoken of as one, on a line as tall as a line
    const word = page.getByText('我已获本机构授权开通该能力').element().closest('label')!
    expect(word.getBoundingClientRect().height).toBeLessThan(50)
    const open = dialog().getByRole('button', { name: '开通', exact: true })
    await expect.element(open).toBeDisabled()
    await page.getByTestId('ai-declaration').click()
    await open.click()
    expect(paid(change)).toEqual([
      { kind: 'open', capabilities: ['test.minutes'], digest: DIGEST, accepted: true },
    ])
    await expect.element(dialog()).not.toBeInTheDocument()
  })

  it('opens it again on unchanged terms with one press, and shows them on request', async () => {
    const change = vi.fn(() => Effect.succeed(answer('')))
    await show(view(), {
      previewSettings: () => Effect.succeed(answer('')),
      changeSettings: change,
      snapshot: () =>
        Effect.succeed([
          { id: SOURCE, locale: 'zh-CN', body: AGREEMENT, digest: DIGEST, version: '1' },
          { id: DIGEST, locale: 'zh-CN', body: '### 会议纪要', digest: DIGEST, version: null },
        ]),
    })
    await page.getByRole('switch', { name: '会议纪要' }).click()
    await expect.element(dialog()).toBeVisible()
    await expect.element(page.getByTestId('ai-declaration')).not.toBeInTheDocument()
    await press('查看条款')
    // the agreement it was opened under comes first, and its own terms after
    await expect
      .poll(() => page.getByTestId('ai-reading').element().textContent)
      .toMatch(/正文.*能力条款.*会议纪要/s)
    await page.getByRole('button', { name: '关闭', exact: true }).first().click()
    await press('开通', dialog())
    expect(paid(change)).toMatchObject([{ kind: 'open', capabilities: ['test.minutes'] }])
  })

  it('closes one and says how many it was used by', async () => {
    const change = vi.fn(() => Effect.succeed(answer('')))
    await show(view(), { changeSettings: change })
    await expect.element(page.getByTestId('ai-use').getByText(/^33/)).toBeVisible()
    await page.getByRole('switch', { name: '会议室预订' }).click()
    await expect.element(page.getByText(/近 30 天有 2 人使用/)).toBeVisible()
    await page.getByTestId('confirm-accept').click()
    expect(paid(change)).toEqual([{ kind: 'close', capabilities: ['test.rooms'] }])
  })

  it('puts the text up again, unticked, when it moved while it was on the screen', async () => {
    let asked = 0
    await show(view(), {
      previewSettings: () =>
        Effect.sync(() => ({
          ...answer(`## 会议纪要\n\n第${String(++asked)}版`),
          digest: String(asked).repeat(64),
        })),
      changeSettings: () => Effect.fail(apiError('LLM_TENANT_NOTICE_CHANGED')),
    })
    await page.getByRole('switch', { name: '会议纪要' }).click()
    await page.getByTestId('ai-declaration').click()
    await press('开通', dialog())
    await expect.element(page.getByTestId('ai-terms').getByText('第2版')).toBeVisible()
    await expect.element(page.getByTestId('ai-declaration')).not.toBeChecked()
    expect(asked).toBe(2)
  })
})

describe('what has moved since it was confirmed', () => {
  it('holds the whole of it, and is confirmed beside the agreement with what moved', async () => {
    const preview = vi.fn(() => Effect.succeed(answer(AGREEMENT)))
    const change = vi.fn(() => Effect.succeed(answer('')))
    await show(
      view({
        service: state({
          state: 'paused',
          unchanged: false,
          added: ['destination:one:sh'],
          removed: ['destination:one:bj'],
          conditions: [{ key: 'destination:one:sh', label: '甲公司，上海' }],
          previous: [{ key: 'destination:one:bj', label: '甲公司，北京' }],
        }),
        capabilities: [state({ state: 'paused' })],
        needsAttention: true,
      }),
      { previewSettings: preview, changeSettings: change },
    )
    const told = page.getByTestId('ai-paused')
    await expect.element(told).toMatchTextContent('我们更新了 AI 辅助的服务协议')
    await press('查看并确认', told)
    const moved = page.getByTestId('ai-moved')
    await expect.element(moved.getByText('甲公司，北京')).toBeVisible()
    await expect.element(moved.getByText('甲公司，上海')).toBeVisible()
    await expect.element(dialog().getByText('确认后可继续使用')).toBeVisible()
    await expect.element(page.getByTestId('ai-agreement').getByText(/正文/)).toBeVisible()
    expect(paid(preview)).toEqual([{ kind: 'reconfirm' }])
    const confirm = dialog().getByRole('button', { name: '同意并确认' })
    await expect.element(confirm).toBeDisabled()
    await page.getByTestId('ai-declaration').click()
    await confirm.click()
    expect(paid(change)).toEqual([{ kind: 'reconfirm', digest: DIGEST, accepted: true }])
  })

  it('holds one ability without holding up the others, and marks what it has come to do', async () => {
    const preview = vi.fn(() => Effect.succeed(answer('## 会议纪要')))
    const widened = state({
      ...minutes,
      enabled: true,
      state: 'paused',
      unchanged: false,
      added: ['operation:drop'],
      conditions: [{ key: 'operation:drop', label: '取消预订' }],
    })
    await show(view({ capabilities: [state(), widened] }), { previewSettings: preview })
    await expect.element(page.getByTestId('ai-paused')).not.toBeInTheDocument()
    await expect.poll(stands).toEqual({ 'test.rooms': 'on', 'test.minutes': 'due' })
    await press('会议纪要', page.getByTestId('ai-abilities'))
    await expect.poll(addressNow).toContain('view=test.minutes')
    const lines = page.getByTestId('ai-operations').getByRole('row')
    await expect.element(lines.nth(2)).toMatchTextContent('新增')
    await expect.element(lines.nth(1)).not.toMatchTextContent('新增')
    await press('查看并确认', page.getByTestId('ai-ability-paused'))
    expect(paid(preview)).toEqual([{ kind: 'reconfirm', capabilities: ['test.minutes'] }])
  })
})

describe('what has come to an ability since, and holds up nothing of it', () => {
  const more = state({
    unchanged: false,
    data: [...state().data, { key: 'data:guests', label: '访客名单', personal: true }],
    added: ['data:guests'],
    conditions: [{ key: 'data:guests', label: '访客名单' }],
  })
  const settings = view({ capabilities: [more, minutes], needsAttention: true })

  it('is confirmed with what is new before all of it, while the rest goes on', async () => {
    const preview = vi.fn(() => Effect.succeed(answer('### 会议室预订\n\n全部条款')))
    const change = vi.fn(() => Effect.succeed(answer('')))
    await show(settings, { previewSettings: preview, changeSettings: change })
    await expect.element(page.getByTestId('ai-state')).toMatchTextContent('已启用')
    expect(stands()['test.rooms']).toBe('on')
    const turned = page.getByRole('switch', { name: '会议室预订' })
    await expect.element(turned).toBeChecked()
    await expect.element(turned).toBeEnabled()

    await press('查看并确认', page.getByTestId('ai-abilities'))
    expect(paid(preview)).toEqual([{ kind: 'reconfirm', capabilities: ['test.rooms'] }])
    await expect
      .poll(() => page.getByTestId('ai-terms').element().textContent)
      .toMatch(/访客名单新增.*全部条款/s)
    await page.getByTestId('ai-declaration').click()
    await press('同意并确认', dialog())
    expect(paid(change)).toEqual([
      { kind: 'reconfirm', capabilities: ['test.rooms'], digest: DIGEST, accepted: true },
    ])
  })

  it('is marked on its own page, which says that it goes on', async () => {
    await show(settings, {}, '/organization/ai?view=test.rooms')
    const sheet = page.getByTestId('ai-ability')
    await expect.element(page.getByTestId('ai-ability-paused')).toBeVisible()
    const read = [...sheet.element().querySelectorAll('li')].map((one) => one.textContent)
    expect(read).toEqual(['会议室', '访客名单个人信息新增'])
    // it is open, and does not say otherwise anywhere
    await expect.element(page.getByText('已暂停')).not.toBeInTheDocument()
  })
})

describe('a change that was said beforehand', () => {
  const takesEffect = '2099年1月15日'
  const added = ['destination:two:gz']
  const conditions = [{ key: added[0]!, label: '服务商乙，广州' }]
  const planned = state({ unchanged: false, added, conditions, takesEffect })

  it('names its day at the ability it is about, which goes on until then', async () => {
    const preview = vi.fn(() => Effect.succeed(answer('### 会议室预订\n\n全部条款')))
    await show(view({ capabilities: [planned, minutes], needsAttention: true }), {
      previewSettings: preview,
    })
    await expect.poll(() => stands()['test.rooms']).toBe('on')
    const abilities = page.getByTestId('ai-abilities')
    await expect
      .element(abilities.getByText(/服务协议已更新，将于 2099年1月15日生效。/))
      .toBeVisible()
    await press('查看并确认', abilities)
    // the agreement by its name, and one line on why it is here
    await expect
      .element(dialog().getByRole('heading', { name: '「会议室预订」服务协议' }))
      .toBeVisible()
    await expect
      .element(dialog().getByText('我们更新了「会议室预订」的服务协议，将于 2099年1月15日生效。'))
      .toBeVisible()
    await expect.element(page.getByTestId('ai-moved').getByText(/服务商乙，广州/)).toBeVisible()
  })

  it('names it for the whole of it as well, and holds up nothing', async () => {
    const service = state({ ...planned, code: 'assistant', name: '助手' })
    await show(view({ service, needsAttention: true }), {
      previewSettings: () => Effect.succeed(answer(AGREEMENT)),
    })
    await expect.element(page.getByTestId('ai-state')).toMatchTextContent('已启用')
    const told = page.getByTestId('ai-planned')
    const says = '我们更新了 AI 辅助的服务协议，将于 2099年1月15日生效。'
    await expect.element(told).toMatchTextContent(says)
    await press('查看并确认', told)
    await expect.element(page.getByTestId('ai-agreement').getByText(/正文/)).toBeVisible()
    await expect
      .element(dialog().getByRole('heading', { name: 'Qualy AI 辅助功能服务协议' }))
      .toBeVisible()
    await expect.element(dialog().getByText(says)).toBeVisible()
    // no ability is said to wait for it
    await expect.element(dialog().getByText('确认后可继续使用')).not.toBeInTheDocument()
  })
})

describe('one ability by itself', () => {
  it('says what it does to whom, how that is taken back, and whom it is open to', async () => {
    await show(view(), {}, '/organization/ai?view=test.rooms')
    await expect.element(page.getByRole('heading', { level: 2, name: '会议室预订' })).toBeVisible()
    const cells = [...page.getByTestId('ai-operations').element().querySelectorAll('tbody tr')].map(
      (line) => [...line.querySelectorAll('td')].map((cell) => cell.textContent.trim()),
    )
    expect(cells).toEqual([
      ['预订', '可在会话内免确认', '仅本人', '可在日程中取消'],
      ['取消预订', '每次确认', '涉及他人', '不能撤销'],
    ])
    const about = page.getByRole('complementary', { name: '能力信息' })
    await expect.element(about.getByText('5 人可以使用')).toBeVisible()
    await expect.element(about.getByText('行政')).toBeVisible()
    // only what it has done: the other operation was never carried out
    const done = about.getByText('已执行的操作').element().closest('section')!
    expect(done.textContent).toBe('已执行的操作预订6')
  })

  it('says of one that works by itself when it runs and on what, and what to see to first', async () => {
    const alone = state({
      code: 'test.alone',
      name: '自动整理',
      enabled: false,
      state: 'off',
      confirmed: null,
      operations: [],
      data: [{ key: 'data:people', label: '到会人员', personal: true }],
      unattended: { basis: '到会人员均已同意' },
    })
    await show(view({ capabilities: [alone] }), {}, '/organization/ai?view=test.alone')
    const sheet = page.getByTestId('ai-ability')
    await expect.element(sheet.getByText('到会人员均已同意')).toBeVisible()
    await expect.element(sheet.getByText('个人信息')).toBeVisible()
    await expect.element(page.getByText('个人信息保护影响评估')).toBeVisible()
    await expect.element(page.getByTestId('ai-operations')).not.toBeInTheDocument()
    await expect.element(page.getByText(/人可以使用/)).not.toBeInTheDocument()
  })
})

describe('the agreement and the record of changes', () => {
  it('reads the agreement as it stands, by its parts, with who confirmed it', async () => {
    await show(view())
    await contents().getByRole('button', { name: '服务协议' }).click()
    await expect.element(page.getByTestId('ai-agreement').getByText(/正文/)).toBeVisible()
    const parts = page.getByRole('navigation', { name: '目录' })
    expect(
      parts
        .getByRole('button')
        .elements()
        .map((one) => one.textContent),
    ).toEqual(['1范围', '2责任'])
    const about = page.getByRole('complementary', { name: '协议信息' })
    await expect.element(about.getByText('张三')).toBeVisible()
    await expect.element(about.getByText(operator.name)).toBeVisible()
  })

  it('writes what stood there before beside what stands there now, and reads the terms kept', async () => {
    const snapshot = vi.fn(() =>
      Effect.succeed([
        { id: SOURCE, locale: 'zh-CN', body: AGREEMENT, digest: DIGEST, version: '1' },
      ]),
    )
    await show(
      view(),
      {
        snapshot,
        changes: () =>
          Effect.succeed({
            items: [
              row({
                id: `2${SOURCE.slice(1)}`,
                kind: 'details',
                changes: [{ field: 'department', before: '信息部', after: '数据部' }],
              }),
              row({
                capabilities: [
                  { code: 'a', name: '会议纪要' },
                  { code: 'b', name: '通知起草' },
                  { code: 'c', name: '日程核对' },
                ],
                hasTerms: true,
              }),
              row({ id: `3${SOURCE.slice(1)}`, kind: 'disable' }),
            ],
            nextCursor: null,
          }),
      },
      '/organization/ai?view=changes',
    )
    const lines = page.getByTestId('ai-change')
    await expect.element(lines.nth(0)).toMatchTextContent('责任部门信息部数据部')
    expect(lines.nth(0).element().querySelector('del')!.textContent).toBe('信息部')
    // every ability it was done to is named, however many
    await expect.element(lines.nth(1)).toMatchTextContent('会议纪要通知起草日程核对')
    // turning everything off has nothing more to say
    expect(lines.nth(2).getByRole('button').elements()).toHaveLength(0)
    await press('查看条款')
    await expect.element(page.getByTestId('ai-reading').getByText(/正文/)).toBeVisible()
    expect(snapshot).toHaveBeenCalledTimes(1)
  })

  it('goes on down the record a page at a time', async () => {
    const at = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`
    const changes = vi.fn(({ query }: { query: { cursor?: string } }) =>
      Effect.succeed(
        query.cursor === undefined
          ? { items: [row({ id: at(1), kind: 'disable' })], nextCursor: 'second' }
          : { items: [row({ id: at(2), kind: 'enable', version: '1' })], nextCursor: null },
      ),
    )
    await show(view(), { changes }, '/organization/ai?view=changes')
    await expect.element(page.getByTestId('ai-change')).toHaveLength(1)
    await press('查看更多')
    await expect.element(page.getByTestId('ai-change')).toHaveLength(2)
    await expect.element(page.getByRole('button', { name: '查看更多' })).not.toBeInTheDocument()
    expect(new Set(changes.mock.calls.map(([request]) => request.query.cursor))).toEqual(
      new Set([undefined, 'second']),
    )
  })
})

it('has the agreement by the time somebody who is about to read it presses', async () => {
  const agreement = vi.fn(() => Effect.succeed({ body: AGREEMENT, version: '1' }))
  await show(view(), { agreement })
  const line = contents().getByRole('button', { name: '服务协议' })
  await userEvent.hover(line)
  await expect.poll(() => agreement.mock.calls.length).toBe(1)
  await line.click()
  await expect.element(page.getByTestId('ai-agreement').getByText(/正文/)).toBeVisible()
  expect(agreement).toHaveBeenCalledTimes(1)
})

it('marks the entry only while something waits to be confirmed', async () => {
  const mount = (needsAttention: boolean, navigationId: string) =>
    renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(emptyManifest()) },
        llmFeatures: { attention: () => Effect.succeed({ needsAttention }) },
      }),
      children: <AttentionBadge context={{ navigationId }} />,
    })
  const waiting = await mount(true, 'llm/tenant/nav')
  await expect.element(page.getByTestId('ai-attention')).toBeVisible()
  await waiting.unmount()
  const elsewhere = await mount(true, 'org/page/nav')
  await expect.element(page.getByTestId('ai-attention')).not.toBeInTheDocument()
  await elsewhere.unmount()
})

it('says on the first page of the application where AI stands', async () => {
  const settings = vi.fn((over: Partial<SettingsView>) => Effect.succeed(view(over)))
  const told = async (over: Partial<SettingsView>, navigationId = 'llm/tenant/nav') => {
    const { unmount } = await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed(emptyManifest()) },
        llmFeatures: { settings: () => settings(over) },
      }),
      children: (
        <p data-testid="stands">
          <StageFigure context={{ navigationId }} />
        </p>
      ),
    })
    const stands = page.getByTestId('stands')
    await expect.element(stands).toBeInTheDocument()
    if (navigationId === 'llm/tenant/nav')
      await expect.poll(() => stands.element().textContent).not.toBe('')
    const words = stands.element().textContent
    await unmount()
    return words
  }
  const service = (over: Partial<CapabilityState>) =>
    state({ code: 'assistant', name: '助手', ...over })
  const off = service({ state: 'off', enabled: false })
  // beside another page it says nothing, and asks nothing
  expect(await told({}, 'org/page/nav')).toBe('')
  expect(settings).not.toHaveBeenCalled()
  expect(await told({})).toBe('已启用')
  expect(await told({ needsAttention: true })).toBe('有协议待确认')
  expect(await told({ service: service({ state: 'paused' }), needsAttention: true })).toBe('已暂停')
  expect(await told({ service: off })).toBe('已停用')
  expect(await told({ service: off, details: null })).toBe('未启用')
})

describe('who may use it', () => {
  const people = '/organization/ai?view=people'
  const service = { ...reached[0]!, code: 'assistant', people: 72 }

  it('is opened to everybody once that is confirmed', async () => {
    const changeSettings = vi.fn(() => Effect.succeed({ changed: true } as never))
    await show(
      view(),
      { reach: () => Effect.succeed([service, ...reached]), changeSettings },
      people,
    )
    const roles = page.getByRole('radio', { name: /仅限有权限的角色/ })
    await expect.element(roles).toBeChecked()
    await expect.element(page.getByText('现有 72 人')).toBeVisible()
    const everyone = page.getByRole('radio', { name: /本机构全体用户/ })
    await everyone.click()
    // it stands as it is until somebody says so
    await page.getByRole('alertdialog').getByRole('button', { name: '取消' }).click()
    await expect.element(roles).toBeChecked()
    await everyone.click()
    expect(changeSettings).not.toHaveBeenCalled()
    await page.getByRole('alertdialog').getByRole('button', { name: '开放' }).click()
    await vi.waitFor(() =>
      expect(changeSettings).toHaveBeenCalledWith({ payload: { kind: 'everyone' } }),
    )
  })

  it('lists whom no limit of their own holds, and holds them again', async () => {
    let items = [
      {
        id: SOURCE,
        displayName: '林知远',
        businessNo: '2023001',
        since: '2026-12-22T13:30:00.000Z',
        by: '张三',
      },
    ]
    const limitAllowance = vi.fn(() =>
      Effect.sync(() => {
        items = []
        return { ok: true as const }
      }),
    )
    await show(
      view({ everyone: true }),
      { exempted: () => Effect.sync(() => ({ items, nextCursor: null })), limitAllowance },
      people,
    )
    await expect.element(page.getByRole('radio', { name: /本机构全体用户/ })).toBeChecked()
    const row = page.getByTestId('ai-exempted')
    await expect.element(row).toMatchTextContent('林知远')
    await expect.element(row).toMatchTextContent('2023001')
    await row.getByRole('button', { name: '恢复限制' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '恢复限制' }).click()
    await expect.element(row).not.toBeInTheDocument()
    expect(limitAllowance).toHaveBeenCalledWith({
      params: { userId: SOURCE },
      payload: { limited: true },
    })
  })

  it('is not spoken of before AI was ever turned on', async () => {
    await show(
      view({ details: null, service: state({ code: 'assistant', enabled: false, state: 'off' }) }),
    )
    await expect.element(page.getByText('概览').first()).toBeVisible()
    await expect.element(page.getByText('使用范围')).not.toBeInTheDocument()
  })
})
