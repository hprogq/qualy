import FormulaEditorPage from '@qualy/plugin-assessment-formula/client/FormulaEditorPage'
import { monaco } from '@qualy/plugin-assessment-formula/client/monaco-setup'
import {
  compilerIn,
  registerFormulaLanguage,
} from '@qualy/plugin-assessment-formula/language/client'
import Panel from '@qualy/plugin-assistant/client/Panel'
import { updateAssistant } from '@qualy/web-runtime'
import { normalizeInputSchema } from '@qualy/value-schema'
import { Effect } from 'effect'
import { lazy } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import FormulaCard from '../src/client/FormulaCard.tsx'
import FormulaReview from '../src/client/FormulaReview.tsx'
import type { FormulaCard as Contents, FormulaChange } from '../src/formula-card.ts'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// A formula on the assistant's cards, and a change of one in the formula's
// own editor. The real panel stands beside the real workbench, over a server
// that answers as scripted: what is decided on one side has to be the same
// thing on the other.

const AUTHOR = '01920000-0000-7000-8000-0000000000a1'
const CONVERSATION = '01920000-0000-7000-8000-0000000000c1'
const uuid = (kind: number, index: number) =>
  `0193000${String(kind)}-0000-7000-8000-${String(index).padStart(12, '0')}`
// A formula of its own for every case: the editor keeps unsaved edits in
// this browser by formula, and one case's must not be offered to the next.
let formulas = 0
let FN_ID = uuid(3, 0)

const PARAMETERS = normalizeInputSchema({
  type: 'object',
  properties: {
    category: {
      type: 'string',
      enum: ['competition', 'research'],
      title: '成果类别',
      'x-qualy-enumLabels': { competition: '学科竞赛', research: '科研成果' },
    },
    base: { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 2, title: '基础分' },
  },
  required: ['category', 'base'],
  additionalProperties: false,
  'x-qualy-order': ['category', 'base'],
})
const SAMPLE = {
  name: '测试样例1',
  input: { category: 'competition', base: '3.25' },
  expected: '3.25',
}
/** the formula, before and after research counts for four */
const BEFORE = 'give base\n'
const AFTER = 'when category is research: give 4\ngive base\n'

const NAME = '竞赛与科研'
const draft = {
  id: uuid(3, 0),
  name: NAME,
  description: null,
  authorUserId: AUTHOR,
  status: 'active',
  draftRevision: 3,
  detailsRevision: 1,
  latestVersionNo: null as number | null,
  latestReleaseName: null,
  updatedAt: new Date().toISOString(),
  draft: { language: 'plain', source: BEFORE, parameters: PARAMETERS, examples: [SAMPLE] },
}

const OPERATIONS = { create: '新建公式草稿', change: '修改公式草稿', publish: '发布公式' }

/** the workbench with the panel beside it, over one conversation whose one card a case may settle */
const open = (
  given: { readonly status?: string; readonly card: Contents; readonly detail?: FormulaChange },
  { served = draft }: { served?: typeof draft } = {},
) => {
  const wrote = { saves: [] as unknown[] }
  let now = { ...served, id: FN_ID }
  const card = {
    kind: 'change',
    id: 'card',
    change: 1,
    status: given.status ?? 'pending',
    operation: OPERATIONS[given.card.kind],
    lines: [
      {
        object: {
          type: 'formula',
          label: '公式',
          icon: 'square-function',
          id: given.card.kind === 'create' && given.status !== 'done' ? null : FN_ID,
          name: NAME,
          version: '修订 3',
          within: null,
        },
        card: given.card,
        facts: [],
        outcome: null,
        state:
          (given.status ?? 'pending') === 'pending'
            ? 'waiting'
            : given.status === 'done'
              ? 'done'
              : null,
        detail: given.detail !== undefined,
      },
    ],
    apart: false,
    words: null,
    note: '科研成果按双倍基础分计分',
    undo: '可在公式的版本记录中恢复',
    affects: null,
    choices: [] as string[],
    component: 'assessment-assist/formula-card',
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
  let checked: Partial<typeof card> | undefined
  const calls = {
    // the business is asked, and finds that the draft was saved, or changed since
    checkChange: vi.fn(() => settle(checked ?? { status: 'done', by: 'page' })),
    decideChange: vi.fn((_: { payload: { decision: string } }) => settle({ status: 'declined' })),
    setFormulaFunctionStatus: vi.fn((request: { payload: { status: string } }) =>
      Effect.sync(() => {
        now = { ...now, status: request.payload.status }
        return { function: now }
      }),
    ),
  }
  const conversation = () => ({
    id: CONVERSATION,
    title: NAME,
    titleSource: 'model',
    lastActiveAt: new Date().toISOString(),
    revision,
  })
  return renderScreen({
    client: fakeClient({
      llmFeatures: { notice: () => Effect.succeed({ seen: true, tips: [], digest: 'v' }) },
      assistant: {
        listAbilities: () => Effect.succeed({ visible: true, open: [], kinds: [], allowed: [] }),
        getHere: () => Effect.succeed({ reader: '林知远', about: null, offers: '起草', asks: [] }),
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
        getChange: () => Effect.succeed({ detail: given.detail }),
        checkChange: calls.checkChange,
        decideChange: calls.decideChange,
      },
      app: {
        getManifest: {
          ...emptyManifest(),
          pages: [
            {
              id: 'assessment-formula/editor',
              path: '/assessment/formulas/:functionId',
              layout: 'app-shell/v1',
              object: { type: 'formula', param: 'functionId' },
            },
          ],
          slots: {
            'assistant/card': [{ id: 'assessment-assist/formula-card', order: 10 }],
            'assessment-formula/formula-review': [
              { id: 'assessment-assist/formula-review', order: 20 },
            ],
          },
        },
      },
      assessmentFormula: {
        getFormulaFunction: () =>
          Effect.sync(() => ({ function: now, versionCount: 0, copiedFrom: null })),
        setFormulaFunctionStatus: calls.setFormulaFunctionStatus,
        updateFormulaDraft: ({ payload }: { payload: { draft: typeof draft.draft } }) => {
          wrote.saves.push(payload)
          now = {
            ...now,
            draftRevision: now.draftRevision + 1,
            draft: { ...now.draft, ...payload.draft },
          }
          return Effect.succeed({ function: now })
        },
        askFormulaLanguage: () => Effect.succeed({ ask: 'format', found: null }),
        getFormulaVersion: () =>
          Effect.succeed({ version: { ...now.draft, versionNo: 1, releaseName: '规则 1' } }),
        listFormulaShareOptions: { nodes: [], truncated: false },
        listFormulaVersions: { items: [], total: 0, page: 1, pageSize: 50 },
        listFormulaHistory: { items: [], nextCursor: null },
      },
    }),
    registry: {
      slots: {
        'assistant/card': {
          'assessment-assist/formula-card': lazy(() =>
            Promise.resolve({ default: FormulaCard }),
          ) as never,
        },
        'assessment-formula/formula-review': {
          'assessment-assist/formula-review': lazy(() =>
            Promise.resolve({ default: FormulaReview }),
          ) as never,
        },
      },
    },
    route: `/assessment/formulas/${FN_ID}`,
    path: '/assessment/formulas/:functionId',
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
          <FormulaEditorPage />
        </div>
        <Panel />
      </div>
    ),
  }).then(async () => {
    await draftModel()
    updateAssistant({ open: true })
    await page.getByRole('button', { name: /，对话历史$/ }).click()
    await page
      .getByTestId('assistant-history')
      .getByRole('button', { name: new RegExp(`^${NAME}`) })
      .click()
    return {
      ...calls,
      wrote,
      /** what the business is going to say when it is asked about the change */
      finds: (more: Partial<typeof card>) => {
        checked = more
      },
    }
  })
}

const draftModel = async (): Promise<monaco.editor.ITextModel> => {
  let found: monaco.editor.ITextModel | null = null
  await vi.waitFor(
    () => {
      found =
        monaco.editor
          .getEditors()
          .map((editor) => editor.getModel())
          .find((model) => model?.uri.path.endsWith('/draft') === true) ?? null
      if (found === null) throw new Error('no draft editor yet')
    },
    { timeout: 10_000 },
  )
  return found!
}

let leave = () => {}
beforeAll(() => {
  leave = registerFormulaLanguage({
    id: 'plain',
    name: 'Plain',
    load: async () => ({
      compile: compilerIn(
        () =>
          new Worker(new URL('./support/plain.worker.tsx', import.meta.url), { type: 'module' }),
      ),
      bare: 'give 0\n',
      demonstration: () => 'give 0\n',
      extension: 'plain',
      grammar: async () => ({
        name: 'plain-formula',
        scopeName: 'source.plain',
        patterns: [],
        repository: {},
      }),
      editing: {},
    }),
  })
})
afterAll(() => leave())
beforeEach(() => {
  FN_ID = uuid(3, ++formulas)
})

afterEach(async () => {
  updateAssistant({ open: false, review: undefined, report: undefined })
  await page.viewport(1280, 800)
})

const RESEARCH = {
  name: '科研成果按四分计',
  input: { category: 'research', base: '2' },
  expected: '4',
}
const parameters = PARAMETERS as unknown as FormulaChange['base']['parameters']
const detail: FormulaChange = {
  summary: '科研成果按双倍基础分计分',
  baseRevision: 3,
  base: { source: BEFORE, parameters, examples: [SAMPLE] },
  formula: { source: AFTER, parameters, examples: [SAMPLE, RESEARCH] },
}
const none = { changed: 0, added: 0, removed: 0 }
const changed: Contents = {
  kind: 'change',
  lines: { added: 1, removed: 0 },
  parameters: none,
  passed: 2,
  examples: { ...none, added: 1 },
  shown: [{ name: RESEARCH.name, was: null, now: '4' }],
}
const created: Contents = {
  kind: 'create',
  inputs: ['成果类别', '基础分'],
  moreInputs: 0,
  passed: 10,
  examples: [{ name: '竞赛一等奖', expected: '3.25' }],
  more: 9,
}
const card = page.getByTestId('assistant-card')
const button = (name: string) => card.getByRole('button', { name, exact: true })

describe('a formula on the assistant’s cards', () => {
  it('says what a new one takes and comes to, and once it is there, opens it or takes it back', async () => {
    const { setFormulaFunctionStatus } = await open(
      { status: 'done', card: { ...created, moreInputs: 2 } },
      { served: { ...draft, draftRevision: 1 } },
    )
    await button('展开').click()
    await expect.element(card).toMatchTextContent('参数成果类别、基础分等 4 个')
    await expect.element(card).toMatchTextContent('试算10 个示例全部通过')
    await expect.element(card).toMatchTextContent('示例竞赛一等奖3.25 分另有 9 个')
    await expect.element(card).not.toMatchTextContent('请对照规定核对')
    // on its own page already, there is nowhere to go
    await expect.element(button('打开公式')).not.toBeInTheDocument()
    // taking it back asks in the product's own dialog, and keeping it closes that
    await button('撤销新建').click()
    const asked = page.getByRole('alertdialog', { name: '撤销新建的公式草稿？' })
    await asked.getByRole('button', { name: '保留' }).click()
    await expect.element(asked).not.toBeInTheDocument()
    expect(setFormulaFunctionStatus).not.toHaveBeenCalled()
    await button('撤销新建').click()
    await asked.getByRole('button', { name: '撤销新建' }).click()
    await expect.element(card).toMatchTextContent('草稿已归档')
    expect(setFormulaFunctionStatus).toHaveBeenCalledExactlyOnceWith({
      params: { functionId: FN_ID },
      payload: { status: 'archived' },
    })
  })

  it('says which amounts were changed after a trial, and what they were', async () => {
    await open({
      card: {
        kind: 'create',
        inputs: ['竞赛级别', '获奖名次', '是否集体项目', '是否优秀奖'],
        moreInputs: 0,
        passed: 12,
        examples: [
          { name: '国家级集体第二名（每档减 0.1）', was: '1.4', expected: '1.45' },
          { name: '省部级集体第三名', was: '0.8', expected: '0.9' },
          { name: '市级集体第十名不为负', was: '0', expected: null },
          { name: '国家级个人第一名', expected: '3' },
          { name: '省部级个人第一名', expected: '2' },
          { name: '市级个人第一名', expected: '1' },
          { name: '国家级集体第一名', expected: '1.5' },
          { name: '国家级个人第二名', expected: '2.8' },
          { name: '国家级个人第三名', expected: '2.6' },
          { name: '省部级优秀奖', expected: '1.8' },
          { name: '市级个人第六名恰好为零', expected: '0' },
          { name: '市级个人第七名不为负', expected: '0' },
          { name: '国家级个人第二十名', expected: '0' },
        ],
      },
    })
    for (const words of [
      '国家级集体第二名（每档减 0.1）1.4 分改为 1.45 分省部级集体第三名0.8 分改为 0.9 分',
      '市级集体第十名不为负删除',
      '国家级个人第一名3 分省部级个人第一名2 分',
      '国家级个人第二十名0 分',
      '“国家级集体第二名（每档减 0.1）”、“省部级集体第三名”、“市级集体第十名不为负”的预期分值在试算未通过后作了改动，请对照规定核对。',
    ])
      await expect.element(card).toMatchTextContent(words)
  })

  it.each([
    ['worked on', { draftRevision: 2 }],
    ['published', { draftRevision: 1, latestVersionNo: 1 }],
  ])('does not take back a new one that was %s since', async (_, more) => {
    await open({ status: 'done', card: created }, { served: { ...draft, ...more } })
    await button('展开').click()
    await expect.element(card).toMatchTextContent('10 个示例全部通过')
    await expect.element(page.getByTestId('assistant-card-keys-loading')).not.toBeInTheDocument()
    await expect.element(button('撤销新建')).not.toBeInTheDocument()
  })

  it('says what would be published, and as which version', async () => {
    const { inputs, moreInputs, passed, examples } = created
    await open({
      card: {
        kind: 'publish',
        version: 3,
        name: '科研加倍',
        notes: '科研成果按双倍基础分计分',
        inputs,
        moreInputs,
        passed,
        examples,
      },
    })
    for (const words of ['第 3 版', '科研加倍', '科研成果按双倍基础分计分', '竞赛一等奖3.25 分'])
      await expect.element(card).toMatchTextContent(words)
  })

  it('says which lines, parameters and examples a change touches', async () => {
    await open({
      card: {
        kind: 'change',
        lines: { added: 3, removed: 1 },
        parameters: { ...none, added: 2 },
        named: {
          changed: [],
          added: [
            { name: '最高分', type: 'decimal', least: 0, most: 20 },
            { name: '级别', type: 'choice', options: ['国家级', '省级'] },
          ],
          removed: [],
        },
        passed: 12,
        examples: { changed: 2, added: 1, removed: 1 },
        shown: [
          { name: '迟到三次', was: '1', now: '0.5' },
          { name: '新的情况', was: null, now: '2' },
          { name: '过时的情况', was: '3', now: null },
        ],
        altered: [{ name: '迟到五次', was: '1.5', expected: '2.5' }],
      },
      detail,
    })
    for (const words of [
      '代码新增 3 行，删除 1 行',
      '新增参数最高分数值，0 至 20级别国家级、省级',
      '示例迟到五次1.5 分改为 2.5 分迟到三次1 分改为 0.5 分新的情况新增，2 分过时的情况删除',
      '“迟到五次”的预期分值在试算未通过后作了改动',
      '试算12 个示例全部通过',
      '科研成果按双倍基础分计分',
    ])
      await expect.element(card).toMatchTextContent(words)
  })

  it('shows the lines that change, where they are few enough to be read there', async () => {
    await open({
      card: {
        ...changed,
        code: {
          language: 'plain',
          parts: [
            [
              { kind: 'removed', text: 'give base' },
              { kind: 'added', text: 'when category is research: give base times 2' },
            ],
            [{ kind: 'added', text: 'give base' }],
          ],
        },
      },
      detail,
    })
    const code = card.getByTestId('code-excerpt')
    await expect.element(code).toBeVisible()
    const lines = [...code.element().querySelectorAll('code')]
    expect(lines.map((one) => [one.dataset['kind'], one.textContent])).toEqual([
      ['removed', '-give base'],
      ['added', '+when category is research: give base times 2'],
      ['added', '+give base'],
    ])
    // the lines themselves say how many there are
    await expect.element(card).not.toMatchTextContent('新增 1 行')
  })

  it('is not decided on while the editor holds something nobody saved', async () => {
    await open({ card: changed, detail })
    await expect.element(button('允许')).toBeEnabled()
    const model = await draftModel()
    model.setValue(BEFORE + '# typed\n')
    await expect.element(button('允许')).toBeDisabled()
    await expect
      .element(card.getByRole('status'))
      .toHaveTextContent(`页面上的“${NAME}”有未保存的修改，请先保存或放弃。`)
    model.setValue(BEFORE)
    await expect.element(button('允许')).toBeEnabled()
  })
})

describe('a change looked at in the editor', () => {
  const review = async () => {
    await page.viewport(1550, 900)
    await button('在页面上核对').click()
  }
  const apply = page.getByTestId('formula-review-apply')

  it('is saved from there, and only then is the assistant to look', async () => {
    const { wrote, checkChange, decideChange } = await open({ card: changed, detail })
    await review()
    await expect.element(apply).toBeEnabled()
    // by what its author says it does
    await expect
      .element(page.getByTestId('formula-review-actions'))
      .toMatchTextContent('科研成果按双倍基础分计分')
    // it is decided in one place, and the card says where
    await expect.element(button('允许')).not.toBeInTheDocument()
    await expect.element(card).toMatchTextContent('已放入页面，保存后生效')
    expect(checkChange).not.toHaveBeenCalled()
    await apply.click()
    await expect.element(card).toMatchTextContent('已完成')
    expect(wrote.saves).toMatchObject([
      {
        expectedDraftRevision: 3,
        draft: { source: AFTER, examples: [SAMPLE, RESEARCH] },
      },
    ])
    // nothing of the save says where it came from
    expect(wrote.saves[0]).not.toHaveProperty('candidate')
    expect(checkChange).toHaveBeenCalledExactlyOnceWith({
      params: { id: CONVERSATION, change: '1' },
    })
    expect(decideChange).not.toHaveBeenCalled()
    await expect.element(apply).not.toBeInTheDocument()
  })

  it('says so when some of it was left out before it was saved', async () => {
    const { wrote } = await open({ card: changed, detail })
    await review()
    // every change comes taken; the author leaves this one out
    const line = page.getByRole('radiogroup', { name: `如何处理示例 ${RESEARCH.name}` })
    await expect.element(line.getByRole('radio', { name: '接受' })).toBeChecked()
    await line.getByRole('radio', { name: '拒绝' }).click()
    await expect.element(line.getByRole('radio', { name: '拒绝' })).toBeChecked()
    await apply.click()
    await expect.element(card).toMatchTextContent('已完成')
    expect(wrote.saves).toMatchObject([{ draft: { examples: [SAMPLE] } }])
  })

  it('waits there by itself, and its card goes on asking', async () => {
    const { wrote, decideChange } = await open({ card: changed, detail })
    const waits = page.getByTestId('rail-proposal')
    await expect.element(waits).toMatchTextContent('AI 建议')
    await expect.element(page.getByTestId('formula-proposal-waits')).toMatchTextContent('待接受')
    // the page is where it was, and either place decides
    expect((await draftModel()).getValue()).toBe(BEFORE)
    await expect.element(button('允许')).toBeEnabled()
    // folded beside an open panel, the rail has its answers on the page of it
    await page.viewport(1700, 900)
    await waits.hover()
    await page.getByTestId('formula-proposal-close').click()
    await expect.element(card).toMatchTextContent('未允许')
    expect(decideChange).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ payload: { decision: 'decline' } }),
    )
    await expect.element(waits).not.toBeInTheDocument()
    expect(wrote.saves).toEqual([])
  })

  it('is said no to from there', async () => {
    const { wrote, checkChange, decideChange } = await open({ card: changed, detail })
    await review()
    await expect.element(apply).toBeEnabled()
    await page.getByTestId('formula-review-discard').click()
    await expect.element(card).toMatchTextContent('未允许')
    expect(decideChange).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { decision: 'decline' } }),
    )
    expect(checkChange).not.toHaveBeenCalled()
    expect(wrote.saves).toEqual([])
  })

  it('cannot go in where the formula has moved on, which is found out by asking', async () => {
    const { wrote, checkChange, finds } = await open({
      card: changed,
      detail: { ...detail, baseRevision: 2 },
    })
    finds({ status: 'moved' })
    await review()
    const redo = page.getByTestId('formula-review-redo')
    await expect.element(redo).toBeVisible()
    await expect.element(apply).not.toBeInTheDocument()
    expect(checkChange).not.toHaveBeenCalled()
    await redo.click()
    await expect.element(card).toMatchTextContent('内容已变化')
    expect(checkChange).toHaveBeenCalledOnce()
    expect(wrote.saves).toEqual([])
  })
})
