import FormulaEditorPage from '@qualy/plugin-assessment-formula/client/FormulaEditorPage'
import { monaco } from '@qualy/plugin-assessment-formula/client/monaco-setup'
import type { FormulaEditorTest } from '@qualy/plugin-assessment-formula/surfaces'
import { normalizeAtomicSchema, normalizeInputSchema } from '@qualy/value-schema'
import { validateValue } from '@qualy/value-schema/validate'
import { Effect } from 'effect'
import { lazy } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { updateAssistant } from '@qualy/web-runtime'
import Panel from '@qualy/plugin-assistant/client/Panel'
import Change, { Review } from '../src/client/Change.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// What the assistant made, from its conversation to the formula it is about:
// opened or undone from a card, and reviewed in the formula's own editor. The
// real panel stands beside the real workbench, over a server that answers as
// scripted; what a review does to the draft and what the assistant is told of
// it have to be one thing across the two.

const AUTHOR = '01920000-0000-7000-8000-0000000000a1'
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

const SAMPLE: FormulaEditorTest = {
  name: '测试样例1',
  input: { category: 'competition', base: '3.25' },
  expected: '3.25',
}

const draft = {
  id: uuid(3, 0),
  name: '竞赛与科研',
  description: null,
  authorUserId: AUTHOR,
  status: 'active',
  draftRevision: 3,
  latestVersionNo: null,
  latestReleaseName: null,
  updatedAt: new Date().toISOString(),
  draftSourceTs: BEFORE,
  draftTests: [SAMPLE] as readonly FormulaEditorTest[],
}

interface Wrote {
  saves: unknown[]
  tried: { source: string; inputs: unknown[] }[]
}

const open = (
  wrote: Wrote = { saves: [], tried: [] },
  served: typeof draft = draft,
  session?: Record<string, unknown>,
) => {
  let now = { ...served, id: FN_ID }
  return renderScreen({
    client: fakeClient({
      ...(session
        ? {
            assistant: {
              listCapabilities: () =>
                Effect.succeed({ visible: true, capabilities: [], allowed: [] }),
              ...session,
            },
            llmFeatures: {
              notice: () => Effect.succeed({ seen: true, tips: [], digest: 'v' }),
            },
          }
        : {}),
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
            'assistant/change-actions': [{ id: 'assessment-assist/change-actions', order: 10 }],
            'assessment-formula/editor-panel': [{ id: 'assessment-assist/review', order: 20 }],
          },
        },
      },
      assessmentFormula: {
        getFormulaFunction: () =>
          Effect.succeed({ function: now, versionCount: 0, copiedFrom: null }),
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
        'assistant/change-actions': {
          'assessment-assist/change-actions': lazy(() =>
            Promise.resolve({ default: Change }),
          ) as never,
        },
        'assessment-formula/editor-panel': {
          'assessment-assist/review': lazy(() => Promise.resolve({ default: Review })) as never,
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
        {session && <Panel />}
      </div>
    ),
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

/** the source the workbench is showing against the author's, if a proposal is up */
beforeEach(() => {
  FN_ID = uuid(3, ++formulas)
  formula = usual
})

afterEach(async () => {
  await page.viewport(1280, 800)
})

describe('a change the assistant made to a formula', () => {
  it('opens the new draft or undoes it on a phone away from its formula', async () => {
    const request = '迟到早退合并计数，第 5 次起每次扣 1 分，最多扣 6 分。'
    const title = '课堂考勤扣分'
    const object = { type: 'formula', name: title, id: uuid(3, 999), version: '3' }
    const words = (role: string, text: string) => ({
      id: role,
      role,
      parts: { content: [{ content: [{ type: 'text', text }] }] },
      status: null,
    })
    const getConversation = () =>
      Effect.succeed({
        conversation: { id: AUTHOR, title, revision: 3 },
        next: null,
        turn: { id: AUTHOR, status: 'completed' },
        work: {
          goal: request,
          sources: [],
          pending: [],
          decisions: [],
          objects: [object],
          progress: [{ messageId: 'created', status: null, object }],
        },
        messages: [
          words('user', request),
          words('assistant', '已新建私有草稿，10 条示例全部通过。'),
          { id: 'created', role: 'tool', parts: { content: [] }, status: null, artifact: {} },
        ],
      })
    await open(undefined, draft, {
      listConversations: () => Effect.succeed({ items: [], nextCursor: null }),
      getConversation,
      createConversation: () => Effect.succeed({ id: AUTHOR }),
      sendMessage: () => Effect.succeed({ id: AUTHOR }),
    })
    await draftModel()
    await page.viewport(390, 820)
    const panel = page.getByTestId('assistant-panel')
    await expect.element(panel).toBeInTheDocument()
    updateAssistant({ open: true })
    await panel.getByTestId('assistant-input').fill(request)
    await panel.getByTestId('assistant-send').click()
    await expect.element(panel.getByRole('button', { name: '撤销新建' })).toBeVisible()
    await expect.element(panel.getByRole('button', { name: '打开', exact: true })).toBeVisible()
    // undoing asks in the product's own dialog, and keeping it closes that
    await panel.getByRole('button', { name: '撤销新建' }).click()
    const asked = page.getByRole('alertdialog', { name: '要归档刚创建的私有公式草稿吗？' })
    await expect.element(asked).toBeVisible()
    await asked.getByRole('button', { name: '保留' }).click()
    await expect.element(asked).not.toBeInTheDocument()
    await panel.getByRole('button', { name: '收起对话' }).click()
    await expect.element(page.getByTestId('assistant-bar')).toHaveAttribute('data-state', 'done')
    updateAssistant({ open: false })
    await page.getByTestId('assistant-bar').click()
    await panel.getByRole('button', { name: '新对话' }).click()
  })
  it.each(['applied', 'declined'])(
    'continues only a saved change from the unified dock: %s',
    async (decision) => {
      await page.viewport(1550, 900)
      const wrote: Wrote = { saves: [], tried: [] }
      const title = '竞赛与科研成果计分'
      const request = '把科研成果的基础分改为原来的两倍，其他类别保持不变。'
      const proposed =
        BEFORE +
        "// 科研成果按双倍基础分计分\nconst score = (category: string, base: number) =>\n  category === 'research' ? base * 2 : base\n"
      formula = {
        ...usual,
        actualOf: (input) =>
          String(Number(input['base']) * (input['category'] === 'research' ? 2 : 1)),
      }
      const object = { type: 'formula', name: title, id: FN_ID, version: '3' }
      let status = 'pending'
      const transcript = (role: string, text: string) => ({
        id: role,
        role,
        parts: { content: [{ content: [{ type: 'text', text }] }] },
        status: null,
      })
      const getConversation = () =>
        Effect.sync(() => ({
          conversation: { id: AUTHOR, title, revision: status === 'pending' ? 3 : 4 },
          next: null,
          turn: {
            id: AUTHOR,
            status:
              status === 'pending' ? 'review' : status === 'applied' ? 'running' : 'completed',
            current: { tool: 'trial_formula', count: 2, subject: title },
          },
          work: {
            goal: request,
            sources: [],
            pending: [],
            decisions: [],
            objects: [object],
            progress: [
              {
                messageId: 'review',
                status,
                object: { ...object, version: status === 'applied' ? '4' : '3' },
              },
            ],
          },
          messages: [
            transcript('user', request),
            transcript('assistant', '科研成果改为按双倍基础分计分，新增一条示例。'),
            {
              id: 'review',
              role: 'tool',
              status,
              parts: { content: [] },
              artifact: {
                heldBecause: 'elsewhere',
                baseRevision: 3,
                proposal: {
                  ref: 'assistant:42',
                  base: { source: BEFORE, tests: [SAMPLE] },
                  source: proposed,
                  examples: [
                    {
                      kind: 'add',
                      name: '科研成果基础分翻倍',
                      input: { category: 'research', base: '2' },
                      expected: '4',
                      reason: null,
                    },
                  ],
                },
              },
            },
          ],
        }))
      const reportProposal = vi.fn(({ payload }: { payload: { status: string } }) =>
        Effect.sync(() => {
          expect(wrote.saves).toHaveLength(decision === 'applied' ? 1 : 0)
          status = payload.status
          return { id: AUTHOR }
        }),
      )
      await open(
        wrote,
        { ...draft, name: title },
        {
          listConversations: () => Effect.succeed({ items: [], nextCursor: null }),
          getConversation,
          reportProposal,
          createConversation: () => Effect.succeed({ id: AUTHOR }),
          sendMessage: () => Effect.succeed({ id: AUTHOR }),
        },
      )
      await draftModel()
      await expect.element(page.getByTestId('assistant-panel')).toBeInTheDocument()
      updateAssistant({ open: true })
      await page.getByTestId('assistant-input').fill(request)
      await page.getByTestId('assistant-panel').getByTestId('assistant-send').click()
      const apply = page.getByTestId('formula-review-apply')
      await expect.element(apply).toBeEnabled()
      await expect
        .element(page.getByTestId('assistant-card').getByRole('button'))
        .not.toBeInTheDocument()
      // where it is reviewed, the card says why it waits
      await expect
        .element(page.getByTestId('formula-review-why'))
        .toHaveTextContent('这条公式不是在本次对话中新建的，修改需经你核对后才会保存。')
      // and how, step by step
      await vi.waitFor(() => {
        const how = [...document.querySelectorAll('[data-testid="formula-review-steps"] li')].map(
          (one) => one.textContent,
        )
        expect(how).toHaveLength(3)
        expect(how[0]).toContain('代码变更')
        expect(how[1]).toContain('示例变更')
        expect(how[2]).toContain('应用')
      })
      if (decision === 'applied') {
        await page.viewport(390, 820)
        await page.getByTestId('assistant-panel').getByRole('button', { name: '收起对话' }).click()
        const bar = page.getByTestId('assistant-bar')
        await expect.element(bar).toHaveAttribute('data-state', 'review')
        // the bar floats over the page without taking its room, clear of the
        // keys the page keeps at its foot
        await vi.waitFor(() => {
          const key = apply.element().getBoundingClientRect()
          const over = bar.element().getBoundingClientRect()
          expect(key.bottom <= over.top || key.top >= over.bottom).toBe(true)
        })
        await page.viewport(1550, 900)
        updateAssistant({ open: true })
        await apply.click()
        await expect.element(page.getByTestId('assistant-current')).toBeVisible()

        expect(wrote.saves[0]).toMatchObject({
          candidate: { ref: 'assistant:' + AUTHOR },
          draftSourceTs: proposed,
          draftTests: [SAMPLE, { expected: '4' }],
        })
      } else {
        // every change comes taken; the author leaves this one out
        const line = page.getByTestId('formula-review-row').first()
        await expect.element(line.getByRole('radio', { name: '接受' })).toBeChecked()
        await line.getByRole('radio', { name: '拒绝' }).click()
        await expect.element(line.getByRole('radio', { name: '拒绝' })).toBeChecked()
        await page.getByTestId('formula-review-discard').click()
        await expect.element(page.getByTestId('assistant-decision')).toBeVisible()
        await expect.element(page.getByTestId('assistant-current')).not.toBeInTheDocument()
      }
      expect(status).toBe(decision)
      expect(reportProposal).toHaveBeenCalledOnce()
      updateAssistant({ open: false })
    },
  )
  it.each(['applied', 'declined', 'stale'])(
    'reports %s from the dock through the editor slot',
    async (status) => {
      const wrote: Wrote = { saves: [], tried: [] }
      await open(wrote)
      await draftModel()
      const report = vi.fn()
      updateAssistant({
        review: {
          conversationId: AUTHOR,
          object: { id: FN_ID, type: 'formula', name: draft.name, version: '3' },
          artifact: {
            baseRevision: status === 'stale' ? 2 : 3,
            proposal: {
              base: { source: BEFORE, tests: [SAMPLE] },
              ref: 'assistant:42',
              source: '// change\n' + BEFORE,
              examples: [
                {
                  kind: 'add',
                  name: 'Second',
                  input: { ...SAMPLE.input, base: '4' },
                  expected: '4',
                  reason: 'Boundary',
                },
              ],
            },
          },
          report,
        },
      })
      if (status === 'stale') {
        const redo = page.getByTestId('formula-review-redo')
        await expect.element(redo).toBeVisible()
        expect(report).not.toHaveBeenCalled()

        await expect.element(page.getByTestId('formula-review-apply')).not.toBeInTheDocument()
        await redo.click()
      } else {
        await expect
          .element(
            page.getByTestId('formula-review-row').first().getByRole('radio', { name: '接受' }),
          )
          .toBeChecked()
        await expect.element(page.getByTestId('formula-review-take-all')).not.toBeInTheDocument()
        await expect.element(page.getByTestId('formula-review-bar')).not.toBeInTheDocument()
        const action = page.getByTestId(
          status === 'applied' ? 'formula-review-apply' : 'formula-review-discard',
        )
        await expect.element(action).toBeEnabled()
        await action.click()
      }
      await vi.waitFor(() => expect(report).toHaveBeenCalledWith(status))
      expect(report).toHaveBeenCalledTimes(1)
      if (status === 'applied') {
        expect(wrote.saves).toMatchObject([
          {
            expectedDraftRevision: 3,
            draftTests: [SAMPLE, { name: 'Second' }],
            candidate: { ref: 'assistant:' + AUTHOR, edited: false },
          },
        ])
        await expect.element(page.getByTestId('formula-applied-undo')).not.toBeInTheDocument()
      } else expect(wrote.saves).toHaveLength(0)
    },
  )
})
