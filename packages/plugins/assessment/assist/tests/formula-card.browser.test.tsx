import FormulaEditorPage from '@qualy/plugin-assessment-formula/client/FormulaEditorPage'
import { monaco } from '@qualy/plugin-assessment-formula/client/monaco-setup'
import type { FormulaEditorTest } from '@qualy/plugin-assessment-formula/surfaces'
import Panel from '@qualy/plugin-assistant/client/Panel'
import { updateAssistant } from '@qualy/web-runtime'
import { normalizeAtomicSchema, normalizeInputSchema } from '@qualy/value-schema'
import { validateValue } from '@qualy/value-schema/validate'
import { Effect } from 'effect'
import { lazy } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

// the formula, before and after a category goes
const BEFORE = "const categories = ['competition', 'research', 'innovation']\n"

const schemaOf = (source: string) => {
  const keys = source.includes('competition')
    ? ['competition', 'research', 'innovation']
    : ['research', 'innovation']
  const words: Record<string, string> = {
    competition: '学科竞赛',
    research: '科研成果',
    innovation: '创新创业',
  }
  return normalizeInputSchema({
    type: 'object',
    properties: {
      category: {
        type: 'string',
        enum: keys,
        title: '成果类别',
        'x-qualy-enumLabels': Object.fromEntries(keys.map((key) => [key, words[key]!])),
      },
      base: { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 2, title: '基础分' },
    },
    required: ['category', 'base'],
    additionalProperties: false,
    'x-qualy-order': ['category', 'base'],
  })
}
const contractOf = (source: string) => ({
  sourceSha256: (source.includes('competition') ? 'a' : 'c').repeat(64),
  contractSha256: (source.includes('competition') ? 'b' : 'd').repeat(64),
  inputSchema: schemaOf(source),
  outputSchema: normalizeAtomicSchema({
    type: 'string',
    format: 'qualy-decimal',
    'x-qualy-maxScale': 2,
  }),
})

/**
 * The formula the stand-in compiler and evaluator answer for: what a source
 * compiles to, and what an example it takes comes to. A case about another
 * formula says so, and the one before is back for the next.
 */
const usual = {
  contractOf,
  actualOf: (input: Readonly<Record<string, unknown>>) => String(input['base']),
}
let formula: typeof usual = usual

const SAMPLE = {
  name: '测试样例1',
  input: { category: 'competition', base: '3.25' },
  expected: '3.25',
}

const NAME = '竞赛与科研'
const draft = {
  id: uuid(3, 0),
  name: NAME,
  description: null,
  authorUserId: AUTHOR,
  status: 'active',
  draftRevision: 3,
  latestVersionNo: null as number | null,
  latestReleaseName: null,
  updatedAt: new Date().toISOString(),
  draftSourceTs: BEFORE,
  draftTests: [SAMPLE] as readonly FormulaEditorTest[],
}

const OPERATIONS = { create: '新建公式草稿', change: '修改公式草稿', publish: '发布公式' }

interface Wrote {
  saves: unknown[]
  tried: { source: string; inputs: unknown[] }[]
}

/** the workbench with the panel beside it, over one conversation whose one card a case may settle */
const open = (
  given: { readonly status?: string; readonly card: Contents; readonly detail?: FormulaChange },
  {
    wrote = { saves: [], tried: [] },
    served = draft,
  }: { wrote?: Wrote; served?: typeof draft } = {},
) => {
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
        left: false,
      },
    ],
    note: '科研成果按双倍基础分计分',
    undo: '可以在编辑器的历史里恢复到修改前',
    affects: null,
    choices: [] as string[],
    component: 'assessment-assist/formula-card',
    detail: given.detail !== undefined,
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
        listAbilities: () => Effect.succeed({ visible: true, abilities: [], allowed: [] }),
        listConversations: () =>
          Effect.sync(() => ({ items: [conversation()], nextCursor: null, displayName: '林知远' })),
        getConversation: () =>
          Effect.sync(() => ({
            conversation: conversation(),
            turn: { id: 'turn', status: 'completed', limit: false, errorCode: null, current: null },
            waiting: null,
            entries: [{ ...card }],
            overview: { goal: '', results: [], decisions: [], sources: [], grants: [] },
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
            'assessment-formula/editor-panel': [{ id: 'assessment-assist/review', order: 20 }],
          },
        },
      },
      assessmentFormula: {
        getFormulaFunction: () =>
          Effect.sync(() => ({ function: now, versionCount: 0, copiedFrom: null })),
        setFormulaFunctionStatus: calls.setFormulaFunctionStatus,
        updateFormulaDraft: (request: {
          payload: { draftSourceTs?: string; draftTests?: typeof draft.draftTests }
        }) => {
          wrote.saves.push(request.payload)
          now = {
            ...now,
            draftRevision: now.draftRevision + 1,
            draftSourceTs: request.payload.draftSourceTs ?? now.draftSourceTs,
            draftTests: request.payload.draftTests ?? now.draftTests,
          }
          return Effect.succeed({ function: now })
        },
        previewFormulaDraft: (request: { payload: { sourceTs: string } }) =>
          Effect.succeed(formula.contractOf(request.payload.sourceTs)),
        // an example is tried where the contract its source compiles to takes it
        evaluateFormulaDraft: (request: {
          payload: {
            sourceTs: string
            cases: {
              clientId: string
              input: Readonly<Record<string, unknown>>
              expected?: string
            }[]
          }
        }) => {
          const { sourceTs, cases } = request.payload
          wrote.tried.push({ source: sourceTs, inputs: cases.map((one) => one.input) })
          const taken = formula.contractOf(sourceTs)
          return Effect.succeed({
            ...taken,
            cases: cases.map((one) => {
              const issues = validateValue(taken.inputSchema, one.input)
              const actual = formula.actualOf(one.input)
              return issues.length > 0
                ? {
                    clientId: one.clientId,
                    problems: issues.map((issue) => ({
                      at: 'input',
                      parameter: issue.path.slice(1),
                      reason: issue.reason,
                    })),
                  }
                : {
                    clientId: one.clientId,
                    actual,
                    ...(one.expected === undefined
                      ? {}
                      : { expected: one.expected, passed: actual === one.expected }),
                  }
            }),
          })
        },
        getFormulaVersion: () =>
          Effect.succeed({ version: { versionNo: 1, releaseName: null, sourceTs: '', tests: [] } }),
        listFormulaShareOptions: { nodes: [], truncated: false },
        listFormulaVersions: { items: [], total: 0, page: 1, pageSize: 50 },
        listFormulaDraftRevisions: { items: [], total: 0, page: 1, pageSize: 50 },
      },
    }),
    registry: {
      slots: {
        'assistant/card': {
          'assessment-assist/formula-card': lazy(() =>
            Promise.resolve({ default: FormulaCard }),
          ) as never,
        },
        'assessment-formula/editor-panel': {
          'assessment-assist/review': lazy(() =>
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
          .find((model) => model?.uri.toString().endsWith('/draft/formula.ts') === true) ?? null
      if (found === null) throw new Error('no draft editor yet')
    },
    { timeout: 10_000 },
  )
  return found!
}

beforeEach(() => {
  FN_ID = uuid(3, ++formulas)
  formula = usual
})

afterEach(async () => {
  updateAssistant({ open: false, review: undefined, report: undefined })
  await page.viewport(1280, 800)
})

const AFTER =
  BEFORE +
  "// 科研成果按双倍基础分计分\nconst score = (category: string, base: number) =>\n  category === 'research' ? base * 2 : base\n"
const doubled = {
  ...usual,
  actualOf: (input: Readonly<Record<string, unknown>>) =>
    String(Number(input['base']) * (input['category'] === 'research' ? 2 : 1)),
}
const detail: FormulaChange = {
  baseRevision: 3,
  base: { source: BEFORE, tests: [SAMPLE] },
  source: AFTER,
  examples: [
    {
      kind: 'add',
      name: '科研成果基础分翻倍',
      input: { category: 'research', base: '2' },
      expected: '4',
      reason: null,
    },
  ],
}
const changed: Contents = {
  kind: 'change',
  lines: { added: 3, removed: 0 },
  passed: 2,
  examples: { changed: 0, added: 1, removed: 0 },
  shown: [{ name: '科研成果基础分翻倍', was: null, now: '4' }],
}
const created: Contents = {
  kind: 'create',
  inputs: ['成果类别', '基础分'],
  moreInputs: 0,
  passed: 10,
  examples: [{ name: '竞赛一等奖', expected: '3.25' }],
}
const card = page.getByTestId('assistant-card')
const button = (name: string) => card.getByRole('button', { name, exact: true })

describe('a formula on the assistant’s cards', () => {
  it('says what a new one takes and comes to, and once it is there, opens it or takes it back', async () => {
    const { setFormulaFunctionStatus } = await open(
      { status: 'done', card: { ...created, moreInputs: 2 } },
      { served: { ...draft, draftRevision: 1 } },
    )
    await button('查看内容').click()
    await expect.element(card).toMatchTextContent('填写内容成果类别、基础分等 4 项')
    await expect.element(card).toMatchTextContent('示例10 条示例全部通过')
    await expect.element(card).toMatchTextContent('竞赛一等奖3.25')
    // on its own page already, there is nowhere to go
    await expect.element(button('打开')).not.toBeInTheDocument()
    // taking it back asks in the product's own dialog, and keeping it closes that
    await button('撤销新建').click()
    const asked = page.getByRole('alertdialog', { name: '要归档刚创建的私有公式草稿吗？' })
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

  it.each([
    ['worked on', { draftRevision: 2 }],
    ['published', { draftRevision: 1, latestVersionNo: 1 }],
  ])('does not take back a new one that was %s since', async (_, more) => {
    await open({ status: 'done', card: created }, { served: { ...draft, ...more } })
    await button('查看内容').click()
    await expect.element(card).toMatchTextContent('10 条示例全部通过')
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
    for (const words of ['第 3 次发布', '科研加倍', '科研成果按双倍基础分计分', '竞赛一等奖3.25'])
      await expect.element(card).toMatchTextContent(words)
  })

  it('says which lines and examples a change touches', async () => {
    await open({
      card: {
        kind: 'change',
        lines: { added: 3, removed: 1 },
        passed: 12,
        examples: { changed: 2, added: 1, removed: 1 },
        shown: [
          { name: '迟到三次', was: '1', now: '0.5' },
          { name: '新的情况', was: null, now: '2' },
          { name: '过时的情况', was: '3', now: null },
        ],
      },
      detail,
    })
    for (const words of [
      '代码新增 3 行，删除 1 行',
      '示例修改 2 条、新增 1 条、删除 1 条',
      '迟到三次1 → 0.5',
      '新的情况2',
      '过时的情况3 → 删除',
      '试算12 条示例全部通过',
      'AI 的说明科研成果按双倍基础分计分',
    ])
      await expect.element(card).toMatchTextContent(words)
  })

  it('is not decided on while the editor holds something nobody saved', async () => {
    await open({ card: changed, detail })
    await expect.element(button('允许')).toBeEnabled()
    const model = await draftModel()
    model.setValue(BEFORE + '// typed\n')
    await expect.element(button('允许')).toBeDisabled()
    await expect
      .element(card.getByRole('status'))
      .toHaveTextContent(`页面上的「${NAME}」有未保存的修改，保存或放弃后才能允许。`)
    model.setValue(BEFORE)
    await expect.element(button('允许')).toBeEnabled()
  })
})

describe('a change looked at in the editor', () => {
  const review = async () => {
    await page.viewport(1550, 900)
    await button('在编辑器中核对').click()
  }
  const apply = page.getByTestId('formula-review-apply')

  it('is saved from there, and only then is the assistant to look', async () => {
    formula = doubled
    const { wrote, checkChange, decideChange } = await open({ card: changed, detail })
    await review()
    await expect.element(apply).toBeEnabled()
    // it is decided in one place, and the card says how, step by step
    await expect.element(button('允许')).not.toBeInTheDocument()
    await vi.waitFor(() => {
      const how = [...document.querySelectorAll('[data-testid="formula-review-steps"] li')].map(
        (one) => one.textContent,
      )
      expect(how).toHaveLength(3)
      expect(how[0]).toContain('代码变更')
      expect(how[1]).toContain('示例变更')
      expect(how[2]).toContain('应用')
    })
    await page.viewport(390, 820)
    await page.getByTestId('assistant-panel').getByRole('button', { name: '收起对话' }).click()
    const bar = page.getByTestId('assistant-bar')
    await expect.element(bar).toHaveAttribute('data-state', 'waiting')
    // the bar floats over the page without taking its room, clear of the
    // keys the page keeps at its foot
    await vi.waitFor(() => {
      const key = apply.element().getBoundingClientRect()
      const over = bar.element().getBoundingClientRect()
      expect(key.bottom <= over.top || key.top >= over.bottom).toBe(true)
    })
    await page.viewport(1550, 900)
    updateAssistant({ open: true })
    expect(checkChange).not.toHaveBeenCalled()
    await apply.click()
    await expect.element(card).toMatchTextContent('已完成')
    expect(wrote.saves).toMatchObject([
      {
        expectedDraftRevision: 3,
        draftSourceTs: AFTER,
        draftTests: [SAMPLE, { name: '科研成果基础分翻倍', expected: '4' }],
        candidate: { ref: 'assistant:' + CONVERSATION, edited: false },
      },
    ])
    expect(checkChange).toHaveBeenCalledExactlyOnceWith({
      params: { id: CONVERSATION, change: '1' },
    })
    expect(decideChange).not.toHaveBeenCalled()
    await expect.element(apply).not.toBeInTheDocument()
    await expect.element(page.getByTestId('formula-applied-undo')).not.toBeInTheDocument()
  })

  it('says so when some of it was left out before it was saved', async () => {
    formula = doubled
    const { wrote } = await open({ card: changed, detail })
    await review()
    // every change comes taken; the author leaves this one out
    const line = page.getByTestId('formula-review-row').first()
    await expect.element(line.getByRole('radio', { name: '接受' })).toBeChecked()
    await line.getByRole('radio', { name: '拒绝' }).click()
    await expect.element(line.getByRole('radio', { name: '拒绝' })).toBeChecked()
    await apply.click()
    await expect.element(card).toMatchTextContent('已完成')
    expect(wrote.saves).toMatchObject([
      { draftTests: [SAMPLE], candidate: { ref: 'assistant:' + CONVERSATION, edited: true } },
    ])
  })

  it('is said no to from there', async () => {
    formula = doubled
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
