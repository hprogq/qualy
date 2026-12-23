import AiAssistPage from '../src/client/AiAssistPage.tsx'
import AttentionBadge from '../src/client/AttentionBadge.tsx'
import type { CapabilityState, ChangeRow, ProviderView, SettingsView } from '../src/api.ts'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The institution's AI settings (§32.111): nothing is confirmed that was not
// on the screen, terms that have not moved are not read again, and a change
// says no more in the list than fits there.

const DIGEST = 'a'.repeat(64)
const SOURCE = '11111111-1111-4111-8111-111111111111'
const AGREEMENT = '# 服务协议\n\n版本：1\n\n## 1. 范围\n\n1.1 正文'
const details = { legalName: '示例机构', department: '信息部', contact: 'ai@example.org' }

const state = (over: Partial<CapabilityState> = {}): CapabilityState => ({
  code: 'test.rooms',
  name: '会议室预订',
  purpose: '查询和预订会议室',
  data: ['会议室', '本人的预订'],
  operations: [],
  state: 'on',
  enabled: true,
  available: true,
  lastConfirmedAt: '2026-12-22T13:30:00.000Z',
  confirmedBy: SOURCE,
  unchanged: true,
  conditions: [],
  previous: [{ key: 'purpose:x', label: 'x' }],
  added: [],
  removed: [],
  ...over,
})
const items = state({ code: 'test.minutes', name: '会议纪要', enabled: false, state: 'off' })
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
  version: '1',
  providers: [provider],
  capabilities: [state(), items],
  needsAttention: false,
  ...over,
})
const row = (over: Partial<ChangeRow>): ChangeRow => ({
  id: SOURCE,
  actor: { id: SOURCE, displayName: '张三' },
  occurredAt: '2026-12-22T13:30:00.000Z',
  operationId: SOURCE,
  sequence: 0,
  kind: 'open',
  version: null,
  capabilities: [],
  count: 0,
  fields: [],
  hasDetails: false,
  hasSnapshot: false,
  ...over,
})

const show = (settings: SettingsView, over: Record<string, unknown> = {}, width?: number) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      llmFeatures: {
        settings: () => Effect.succeed(settings),
        changes: () => Effect.succeed({ items: [], nextCursor: null }),
        previewSettings: () => Effect.never,
        changeSettings: () => Effect.never,
        changeDetail: () => Effect.never,
        snapshot: () => Effect.never,
        ...over,
      },
    }),
    children:
      width === undefined ? <AiAssistPage /> : <div style={{ width }}>{<AiAssistPage />}</div>,
  })
const answer = (body: string) => ({
  body,
  digest: DIGEST,
  requiresConfirmation: body !== '',
  changed: true,
})
const paid = (fn: ReturnType<typeof vi.fn>) =>
  fn.mock.calls.map(([request]) => (request as { payload: unknown }).payload)

describe('turning AI on for the first time', () => {
  const fresh = view({
    service: state({ enabled: false, state: 'off', previous: [], lastConfirmedAt: null }),
    details: null,
    capabilities: [
      state({ enabled: false, state: 'off', previous: [] }),
      state({ ...items, previous: [] }),
    ],
  })

  it('takes the word given under the agreement on the screen, and takes it back when that moves', async () => {
    let version = 0
    const preview = vi.fn(() =>
      Effect.sync(() => ({ ...answer(AGREEMENT), digest: String(++version).repeat(64) })),
    )
    const change = vi.fn(() => Effect.succeed(answer('')))
    await show(fresh, { previewSettings: preview, changeSettings: change })
    const enable = page.getByRole('button', { name: '启用' })
    await expect.element(enable).toBeDisabled()
    await page.getByRole('textbox', { name: '机构全称' }).fill(details.legalName)
    await page.getByRole('textbox', { name: '责任部门' }).fill(details.department)
    await page.getByRole('textbox', { name: '公开联系方式' }).fill(details.contact)
    // no agreement is shown for an institution that opens nothing
    expect(preview).not.toHaveBeenCalled()
    await page.getByRole('checkbox', { name: '会议室预订' }).click()
    await expect.element(page.getByTestId('ai-agreement').getByText(/正文/)).toBeVisible()
    await page.getByTestId('ai-declaration').click()
    await expect.element(enable).toBeEnabled()

    await page.getByRole('checkbox', { name: '会议纪要' }).click()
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
  })

  it('says a model service is missing instead of offering a form that cannot work', async () => {
    await show({ ...fresh, service: { ...fresh.service, available: false } })
    await expect.element(page.getByRole('heading', { name: 'AI 辅助' })).toBeVisible()
    await expect.element(page.getByRole('textbox')).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: '启用' })).not.toBeInTheDocument()
  })
})

describe('an institution that uses AI', () => {
  it('opens an ability only once its terms are ticked', async () => {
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
    await expect
      .element(page.getByRole('dialog').getByRole('heading', { name: '开通「会议纪要」' }))
      .toBeVisible()
    expect(page.getByTestId('ai-terms').getByRole('heading').elements()).toHaveLength(0)
    await expect.element(page.getByRole('rowheader', { name: '发送给' })).toBeVisible()
    // one ability is spoken of as one, on a line as tall as a line
    const word = page.getByText('我已获本机构授权开通这项能力').element().closest('label')!
    expect(word.getBoundingClientRect().height).toBeLessThan(50)
    const open = page.getByRole('dialog').getByRole('button', { name: '开通', exact: true })
    await expect.element(open).toBeDisabled()
    await page.getByTestId('ai-declaration').click()
    await open.click()
    expect(paid(change)).toEqual([
      { kind: 'open', capabilities: ['test.minutes'], digest: DIGEST, accepted: true },
    ])
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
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
    await expect.element(page.getByRole('dialog')).toBeVisible()
    await expect.element(page.getByTestId('ai-declaration')).not.toBeInTheDocument()
    await page.getByRole('button', { name: '查看条款' }).click()
    await expect.element(page.getByTestId('ai-snapshot')).toBeVisible()
    // the agreement it was opened under comes first, and its own terms after
    expect(page.getByTestId('ai-snapshot').element().textContent).toMatch(
      /正文.*能力条款.*会议纪要/s,
    )
    await page
      .getByRole('dialog')
      .getByRole('button', { name: '关闭', exact: true })
      .first()
      .click()
    await page.getByRole('dialog').getByRole('button', { name: '开通', exact: true }).click()
    expect(paid(change)).toMatchObject([{ kind: 'open', capabilities: ['test.minutes'] }])
  })

  it('closes one ability and leaves the rest alone', async () => {
    const change = vi.fn(() => Effect.succeed(answer('')))
    await show(view(), { changeSettings: change })
    await page.getByRole('switch', { name: '会议室预订' }).click()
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
    await page.getByRole('dialog').getByRole('button', { name: '开通', exact: true }).click()
    await expect.element(page.getByTestId('ai-terms').getByText('第2版')).toBeVisible()
    await expect.element(page.getByTestId('ai-declaration')).not.toBeChecked()
    expect(asked).toBe(2)
  })

  it('still shows the agreement and lets the institution be corrected while it is off', async () => {
    const change = vi.fn(() => Effect.succeed(answer('')))
    const off = view({
      service: state({ enabled: false, state: 'off' }),
      capabilities: [state({ state: 'off' }), items],
    })
    await show(off, {
      changeSettings: change,
      snapshot: () =>
        Effect.succeed([
          { id: SOURCE, locale: 'zh-CN', body: AGREEMENT, digest: DIGEST, version: '1' },
        ]),
    })
    await page.getByRole('button', { name: '查看服务协议' }).click()
    await expect.element(page.getByTestId('ai-reading').getByText(/正文/)).toBeVisible()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: '关闭', exact: true })
      .first()
      .click()
    await page.getByRole('button', { name: '修改', exact: true }).click()
    await page.getByRole('textbox', { name: '责任部门' }).fill('数据管理部')
    await page.getByRole('button', { name: '保存' }).click()
    expect(paid(change)).toEqual([
      { kind: 'details', details: { ...details, department: '数据管理部' } },
    ])
  })

  it('writes the agreement out for one that confirmed terms before there was one', async () => {
    const preview = vi.fn(() => Effect.succeed(answer(AGREEMENT)))
    await show(view({ service: state({ enabled: false, state: 'off', confirmedBy: null }) }), {
      previewSettings: preview,
    })
    await page.getByRole('button', { name: '查看服务协议' }).click()
    await expect.element(page.getByTestId('ai-reading').getByText(/正文/)).toBeVisible()
    await expect.element(page.getByTestId('ai-declaration')).not.toBeInTheDocument()
    expect(paid(preview)).toEqual([{ kind: 'enable' }])
  })

  it.each([
    ['off', { enabled: false, state: 'off' }, 'AI 辅助已停用，启用后才能开通或关闭能力'],
    ['paused', { state: 'paused' }, 'AI 辅助已暂停，重新确认条款后才能开通或关闭能力'],
  ] as const)('says why no switch moves while it is %s', async (_name, service, why) => {
    await show(view({ service: state(service) }))
    const held = page.getByRole('switch', { name: '会议室预订' })
    await expect.element(held).toBeDisabled()
    await held.hover({ force: true })
    await expect.element(page.getByRole('tooltip').getByText(why)).toBeVisible()
  })

  it('keeps a record to a line or two where an open assistant leaves it little room', async () => {
    const enabled = row({ kind: 'enable', version: '2026-12-22', hasDetails: true })
    await page.viewport(1440, 900)
    await show(
      view(),
      { changes: () => Effect.succeed({ items: [enabled], nextCursor: null }) },
      780,
    )
    const cell = page.getByText('适用 2026-12-22 版服务协议')
    await expect.element(cell).toBeVisible()
    expect(cell.element().getBoundingClientRect().height).toBeLessThan(44)
    await page.viewport(1280, 800)
  })

  it('walks the change records a page at a time, there and back', async () => {
    const at = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`
    const changes = vi.fn(({ query }: { query: { cursor?: string } }) =>
      Effect.succeed(
        query.cursor === undefined
          ? { items: [row({ id: at(1), kind: 'disable' })], nextCursor: 'second' }
          : { items: [row({ id: at(2), kind: 'enable', version: '1' })], nextCursor: null },
      ),
    )
    await show(view(), { changes })
    const log = page.getByTestId('ai-changes')
    // turning everything off is done to nothing in particular
    await expect.element(log.getByText('——')).toBeVisible()
    await page.getByRole('button', { name: '下一页' }).click()
    await expect.element(log.getByText('适用 1 版服务协议')).toBeVisible()
    await expect.element(log.getByText('——')).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: '下一页' })).toBeDisabled()
    await page.getByRole('button', { name: '上一页' }).click()
    await expect.element(log.getByText('——')).toBeVisible()
    const read = changes.mock.calls.map(([request]) => request.query.cursor)
    expect(new Set(read)).toEqual(new Set([undefined, 'second']))
  })

  it('names what moved while the whole assistant waits, and confirms the service', async () => {
    const preview = vi.fn(() => Effect.succeed(answer(AGREEMENT)))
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
      { previewSettings: preview },
    )
    const banner = page.getByTestId('ai-paused')
    await expect.element(banner.getByText('甲公司，北京')).toBeVisible()
    await expect.element(banner.getByText('甲公司，上海')).toBeVisible()
    await expect.element(page.getByRole('switch', { name: '会议室预订' })).toBeDisabled()
    await banner.getByRole('button').click()
    await expect.element(page.getByTestId('ai-terms').getByText(/正文/)).toBeVisible()
    expect(paid(preview)).toEqual([{ kind: 'reconfirm' }])
  })

  it('pauses one ability without holding up the others', async () => {
    const preview = vi.fn(() => Effect.succeed(answer('## 会议纪要')))
    await show(
      view({
        capabilities: [
          state(),
          state({ ...items, enabled: true, state: 'paused', added: ['data:x'] }),
        ],
      }),
      { previewSettings: preview },
    )
    await expect.element(page.getByTestId('ai-paused')).not.toBeInTheDocument()
    await page.getByRole('button', { name: '查看并确认' }).click()
    expect(paid(preview)).toEqual([{ kind: 'reconfirm', capabilities: ['test.minutes'] }])
  })

  it('says what an ability does, and which of it is asked about every time', async () => {
    const operations = [
      { label: '修改预订', always: false },
      { label: '取消预订', always: true },
    ]
    const added = 'operation:test.cancel:shared:final'
    const widened = state({
      operations,
      state: 'paused',
      unchanged: false,
      added: [added],
      conditions: [{ key: added, label: '取消预订' }],
    })
    const minutes = state({
      code: 'meetings.minutes',
      name: '会议纪要',
      unattended: { basis: '到会人员均已同意' },
    })
    await show(view({ capabilities: [widened, items, minutes] }))
    const listed = page.getByTestId('ai-ability')
    await expect
      .element(listed.nth(0))
      .toMatchTextContent('经使用者确认后执行：修改预订、取消预订（每次都须确认）')
    await expect.element(listed.nth(0)).toMatchTextContent('可执行的操作有变化')
    // one that only reads says nothing of the kind
    await expect.element(listed.nth(1)).not.toMatchTextContent('确认后执行')
    await expect.element(listed.nth(1)).not.toMatchTextContent('后台')
    await expect
      .element(listed.nth(2))
      .toMatchTextContent('在后台自动进行，处理依据：到会人员均已同意')
  })
  it('says so when nothing is open and nobody would see the assistant', async () => {
    await show(view({ capabilities: [items] }))
    await expect.element(page.getByText('尚未开通任何能力，使用者看不到助手入口')).toBeVisible()
  })

  it('names two abilities in the list and all of them behind it', async () => {
    const names = ['会议纪要', '会议室预订', '通知起草']
    const listed = names.map((name) => ({
      code: name,
      name,
      purpose: '',
      data: ['甲', '乙'],
      operations: [],
    }))
    const many = row({
      id: '22222222-2222-4222-8222-222222222222',
      capabilities: listed.slice(0, 2).map(({ code, name }) => ({ code, name })),
      count: 3,
      hasDetails: true,
      hasSnapshot: true,
    })
    let arrive = () => {}
    const come = new Promise<void>((done) => (arrive = done))
    await show(view(), {
      changes: () => Effect.succeed({ items: [many, row({ kind: 'disable' })], nextCursor: null }),
      changeDetail: () =>
        Effect.as(
          Effect.promise(() => come),
          { ...many, capabilities: listed, changes: [], details: null, references: {} },
        ),
    })
    const log = page.getByTestId('ai-changes')
    await expect.element(log.getByText(/会议纪要.*会议室预订.*3/)).toBeVisible()
    await expect.element(log.getByText(/通知起草/)).not.toBeInTheDocument()
    // turning everything off has nothing more to say
    expect(log.getByRole('button').elements()).toHaveLength(1)
    await log.getByRole('button').click()
    // it opens with what it shows, and not before that has come
    await new Promise((done) => setTimeout(done, 100))
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    arrive()
    await expect.element(page.getByTestId('ai-change').getByText('通知起草')).toBeVisible()
  })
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
