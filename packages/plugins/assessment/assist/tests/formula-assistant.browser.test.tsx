import FormulaAssistantPanel, { PANEL_ID } from '../src/client/FormulaAssistantPanel.tsx'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import type { FormulaEditorPanelContext } from '@qualy/plugin-assessment-formula/surfaces'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The assistant beside the formula editor: it sends what the editor holds,
// says what changed in the parameters in the reader's words, puts into the
// editor only the changes to the examples the author takes, and goes on
// from a candidate with what the author answered.

const FUNCTION_ID = '01930000-0000-7000-8000-000000000021'
const RUN_ID = '01930000-0000-7000-8000-000000000022'
const ROUND_ID = '01930000-0000-7000-8000-000000000023'
const SOURCE = 'const before = 1\n'
const CANDIDATE = 'const after = 2\n'
const TESTS = [
  { name: '国家级第一名', input: { level: 'national', rank: 1 }, expected: '3' },
  { name: '市级第三名', input: { level: 'city', rank: 3 }, expected: '0.6' },
  { name: '旧编号', input: { level: 'city', rank: 2 }, expected: '0.8' },
]

const run = {
  id: RUN_ID,
  functionId: FUNCTION_ID,
  status: 'succeeded' as const,
  intent: 'change' as const,
  instruction: '市级改为每名递减 0.1 分',
  from: null,
  createdAt: '2026-12-21T01:00:00.000Z',
  finishedAt: '2026-12-21T01:00:20.000Z',
  errorCode: null,
  steps: [
    { code: 'queued', at: '2026-12-21T01:00:00.000Z' },
    { code: 'generate', at: '2026-12-21T01:00:01.000Z' },
    { code: 'end-ready', at: '2026-12-21T01:00:20.000Z' },
  ],
}

const author = (index: number) => ({ ...TESTS[index]!, origin: 'author' as const, fits: true })

const detail = {
  run,
  request: {
    intent: 'change' as const,
    instruction: '市级改为每名递减 0.1 分',
    rule: '第一名市级加 1 分，第二名至最后一名递减 0.1 分。',
    replies: [],
    source: SOURCE,
    cases: [author(0), author(1), author(2)],
    before: [null, null, null],
    editorBase: { source: SOURCE, tests: TESTS, draftRevision: 3 },
  },
  rounds: [
    {
      id: ROUND_ID,
      generation: 1,
      source: CANDIDATE,
      summary: '市级每名递减改为 0.1 分，并新增社会实践类别。',
      stage: 'compiled' as const,
      refusal: null,
      contractChanges: [
        {
          kind: 'parameter-changed' as const,
          parameter: 'category',
          title: 'Achievement category',
          titles: { 'zh-CN': '成果类别' },
          fields: [
            { field: 'enum', before: ['a'], after: ['a', 'practice'] },
            {
              field: 'x-qualy-enumLabels',
              before: { a: 'Academic competition' },
              after: { a: 'Academic competition', practice: 'Social practice' },
            },
            {
              field: 'x-qualy-i18n',
              before: { 'zh-CN': { title: '成果类别', enumLabels: { a: '学科竞赛' } } },
              after: {
                'zh-CN': { title: '成果类别', enumLabels: { a: '学科竞赛', practice: '社会实践' } },
              },
            },
          ],
        },
        {
          kind: 'parameter-changed' as const,
          parameter: 'code',
          title: 'Reference code',
          titles: { 'zh-CN': '认定编号' },
          fields: [{ field: 'pattern', before: '^[A-Z]{2}$', after: '^COM-[0-9]{6}$' }],
        },
      ],
      cases: [
        {
          ...author(0),
          from: 0,
          change: 'keep' as const,
          reason: null,
          problem: null,
          result: { passed: true, expected: '3', actual: '3' },
        },
        {
          ...author(1),
          expected: '0.8',
          origin: 'model' as const,
          from: 1,
          change: 'adjust' as const,
          reason: '每名递减 0.1',
          problem: null,
          result: { passed: true, expected: '0.8', actual: '0.8' },
        },
        {
          name: '市级第六名',
          input: { level: 'city', rank: 6 },
          expected: '0.5',
          origin: 'model' as const,
          from: null,
          change: 'new' as const,
          reason: '边界',
          problem: null,
          result: { passed: true, expected: '0.5', actual: '0.5' },
        },
      ],
      removed: [{ from: 2, name: '旧编号', reason: '编号格式已改' }],
      verdict: {
        compiled: true,
        contractKept: false,
        changed: true,
        authorFailures: [],
        invalidCases: [],
        modelDisagreements: [],
        unfitCases: [],
        forAuthor: 2,
        ready: true,
      },
      problems: [],
      pending: [
        { kind: 'ambiguity' as const, about: '第七名以后', detail: '原文没有写递减到零以下怎么办' },
      ],
      excluded: [],
      evaluationError: null,
    },
  ],
}

const contextWith = (over: Partial<FormulaEditorPanelContext> = {}): FormulaEditorPanelContext => ({
  panel: PANEL_ID,
  functionId: FUNCTION_ID,
  draftRevision: 3,
  archived: false,
  narrow: false,
  current: { source: SOURCE, tests: TESTS, unreadable: 0 },
  review: vi.fn(),
  reviewing: null,
  offer: vi.fn(),
  head: null,
  preview: vi.fn(),
  previewing: null,
  apply: vi.fn(() => 'applied' as const),
  applied: null,
  undo: vi.fn(),
  ...over,
})

const screen = (context: FormulaEditorPanelContext, assist: Record<string, unknown> = {}) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      assist: {
        listFormulaCandidates: () =>
          Effect.succeed({ availability: { state: 'ready' }, items: [run], nextCursor: null }),
        getFormulaCandidate: () => Effect.succeed(detail),
        startFormulaCandidate: () => Effect.succeed(run),
        ...assist,
      },
    }),
    children: <FormulaAssistantPanel context={context} />,
  })

describe('the formula assistant beside the editor', () => {
  it("sends what the editor holds, unsaved or not, with the author's words", async () => {
    const start = vi.fn(() => Effect.succeed(run))
    await screen(
      contextWith({ current: { source: `${SOURCE}// mine\n`, tests: TESTS, unreadable: 0 } }),
      {
        startFormulaCandidate: start,
      },
    )
    await page.getByRole('textbox', { name: 'AI 助手' }).fill('认定编号改为 COM- 加六位数字')
    await page.getByTestId('assistant-send').click()
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({
        params: { functionId: FUNCTION_ID },
        payload: {
          intent: 'change',
          instruction: '认定编号改为 COM- 加六位数字',
          base: { kind: 'editor', source: `${SOURCE}// mine\n`, tests: TESTS, draftRevision: 3 },
        },
      }),
    )
  })

  it('says what changed in the parameters in words', async () => {
    await screen(contextWith())
    const contract = page.getByTestId('assistant-contract')
    await expect.element(contract).toBeVisible()
    const words = contract.element().textContent ?? ''
    expect(words).toContain('成果类别')
    expect(words).not.toContain('Achievement category')
    expect(words).toContain('新增选项：社会实践')
    expect(words).toContain('认定编号')
    expect(words).toContain('格式：^[A-Z]{2}$ → ^COM-[0-9]{6}$')
  })

  it('puts in only the changes to the examples the author takes, and keeps what it would remove unless told', async () => {
    const context = contextWith()
    await screen(context)
    await expect.element(page.getByTestId('assistant-cases')).toBeVisible()
    // the author keeps the old expectation for the third place
    await page
      .getByTestId('assistant-cases')
      .getByRole('checkbox', { name: '采用这项变化' })
      .first()
      .click()
    await page.getByTestId('assistant-apply').click()
    expect(context.apply).toHaveBeenCalledWith({
      ref: `assist-round:${ROUND_ID}`,
      source: CANDIDATE,
      tests: [
        TESTS[0],
        TESTS[1],
        TESTS[2],
        { name: '市级第六名', input: { level: 'city', rank: 6 }, expected: '0.5' },
      ],
      base: { source: SOURCE, tests: TESTS },
    })
  })

  it('removes an example only when the author agrees', async () => {
    const context = contextWith()
    await screen(context)
    await page.getByRole('checkbox', { name: /旧编号/ }).click()
    await page.getByTestId('assistant-apply').click()
    expect(vi.mocked(context.apply).mock.calls[0]![0].tests.map((test) => test.name)).toEqual([
      '国家级第一名',
      '市级第三名',
      '市级第六名',
    ])
  })

  it('says so when the editor moved since the request', async () => {
    await screen(contextWith({ apply: vi.fn(() => 'moved' as const) }))
    await page.getByTestId('assistant-apply').click()
    await expect
      .element(page.getByText('编辑器内容在发起之后有改动', { exact: false }))
      .toBeVisible()
  })

  it('goes on from the candidate with what the author answered', async () => {
    const start = vi.fn(() => Effect.succeed(run))
    await screen(contextWith(), { startFormulaCandidate: start })
    await page.getByRole('textbox', { name: '你的答复：第七名以后' }).fill('递减到零为止')
    await page.getByTestId('assistant-continue').click()
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: {
          intent: 'change',
          replies: [{ about: '第七名以后', answer: '递减到零为止' }],
          rule: '第一名市级加 1 分，第二名至最后一名递减 0.1 分。',
          base: { kind: 'round', roundId: ROUND_ID },
        },
      }),
    )
  })

  it('offers nothing to send where models are not turned on', async () => {
    await screen(contextWith(), {
      listFormulaCandidates: () =>
        Effect.succeed({
          availability: { state: 'needs-confirmation' },
          items: [],
          nextCursor: null,
        }),
    })
    await expect.element(page.getByText('启用须知需要重新确认', { exact: false })).toBeVisible()
    expect(page.getByTestId('assistant-send').elements()).toHaveLength(0)
  })
})
