import FormulaEditorPage from '@qualy/plugin-assessment-formula/client/FormulaEditorPage'
import { monaco } from '@qualy/plugin-assessment-formula/client/monaco-setup'
import type {
  FormulaEditorExampleProposal,
  FormulaEditorTest,
} from '@qualy/plugin-assessment-formula/surfaces'
import { normalizeAtomicSchema, normalizeInputSchema } from '@qualy/value-schema'
import { validateValue } from '@qualy/value-schema/validate'
import { Effect } from 'effect'
import { lazy } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { updateAssistant } from '@qualy/web-runtime'
import Panel from '@qualy/plugin-assistant/client/Panel'
import Change, { Review } from '../src/client/Change.tsx'
import FormulaAssistantPanel from '../src/client/FormulaAssistantPanel.tsx'
import { PANEL_ID, refOf, type Round } from '../src/client/formula-assistant.ts'
import { FORMULA_IMPORT } from '../src/formula-contract.ts'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The formula assistant in the formula's own editor: the real panel beside
// the real workbench, over a server that answers as scripted. What the
// author is shown, what is tried, what they go on from and what is saved
// have to be one thing across the two - neither half can show that alone.

const AUTHOR = '01920000-0000-7000-8000-0000000000a1'
const uuid = (kind: number, index: number) =>
  `0193000${String(kind)}-0000-7000-8000-${String(index).padStart(12, '0')}`
// A formula of its own for every case: the editor keeps unsaved edits in
// this browser by formula, and one case's must not be offered to the next.
let formulas = 0
let FN_ID = uuid(3, 0)
const runId = (index: number) => uuid(1, index)
const roundId = (index: number) => uuid(2, index)

// the formula, before and after a category goes
const BEFORE = "const categories = ['competition', 'research', 'innovation']\n"
const AFTER = "const categories = ['research', 'innovation']\n"
const LATER = "// 创新创业按实际得分\nconst categories = ['research', 'innovation']\n"
const LAST = "// 第三次\nconst categories = ['research', 'innovation']\n"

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
const MIGRATED = { category: 'research', base: '3.25' }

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

/** what the scripted model answers a request with */
interface Scripted {
  readonly source: string
  readonly summary?: string
  readonly examples?: readonly FormulaEditorExampleProposal[]
  readonly pending?: readonly {
    readonly kind: 'assumption' | 'ambiguity'
    readonly about: string
    readonly detail: string
    readonly options: readonly string[]
  }[]
  readonly contractKept?: boolean
  /** what the request asked for, as the model read it */
  readonly asked?: 'rule' | 'examples' | 'question'
  /** the next answer could not be had, for this reason: the candidate stands */
  readonly interrupted?: string
  /** earlier attempts in this same request */
  readonly refused?: string
  readonly retriedFull?: boolean
  readonly inputChecks?: NonNullable<Round['verdict']>['inputChecks']
  /** what of the rule the model says the formula does not compute */
  readonly excluded?: readonly {
    readonly rule: string
    readonly handledBy: 'recognition' | 'aggregation' | 'evidence' | 'other'
    readonly reason: string
  }[]
}

const migrate: Scripted = {
  source: AFTER,
  summary: '已移除「学科竞赛」选项。',
  examples: [
    {
      kind: 'change',
      index: 0,
      input: MIGRATED,
      reason: '学科竞赛已移除，暂用科研成果代替。',
    },
  ],
}

interface Start {
  readonly intent: 'check' | 'change' | 'create'
  readonly instruction?: string
  readonly rule?: string
  readonly replies?: readonly { question: string; choice?: string; keep?: boolean; note?: string }[]
  readonly conversation?: string
  readonly base:
    | { kind: 'editor'; source: string; tests: readonly FormulaEditorTest[]; draftRevision: number }
    | { kind: 'round'; roundId: string; examples?: readonly unknown[] }
}

/** the assist server, answering as scripted: every run ends at once unless it is held */
const server = (script: (start: Start, index: number) => Scripted) => {
  const starts: Start[] = []
  const runs: Record<string, unknown>[] = []
  const details = new Map<string, Record<string, unknown>>()
  const held = new Map<string, () => void>()
  const state = { hold: false, progressLost: false, availability: 'ready', reject: false }
  // a run read back only once let go, and runs that cannot be read at all
  const slow = new Map<string, Promise<void>>()
  const missing = new Set<string>()
  const at = (index: number) => new Date(Date.UTC(2026, 11, 21, 1, index)).toISOString()

  const start = (asked: Start, ended = true) => {
    const index = runs.length
    starts.push(asked)
    const answer = script(asked, index)
    const from = asked.base.kind === 'round' ? asked.base.roundId : null
    const before =
      asked.base.kind === 'editor'
        ? asked.base
        : (
            [...details.values()].find((one) =>
              (one['rounds'] as { id: string }[]).some((round) => round.id === from),
            )!['request'] as { editorBase: Start['base'] }
          )['editorBase']
    // the exchange it goes on: its candidate's, the one named, or its own
    const from_ = asked.base.kind === 'round' ? asked.base.roundId : null
    const onRun =
      from_ === null
        ? undefined
        : [...details.values()].find((one) =>
            (one['rounds'] as { id: string }[]).some((round) => round.id === from_),
          )
    const conversation =
      (onRun?.['run'] as { conversation?: string } | undefined)?.conversation ??
      asked.conversation ??
      runId(index)
    // an answer read against the question it answers, wherever in the exchange that was asked
    const pendingOf = (question: string) => {
      const [round, at] = question.split(':')
      for (const one of details.values()) {
        const found = (one['rounds'] as { id: string; pending: Scripted['pending'] }[]).find(
          (candidate) => candidate.id === round,
        )
        if (found !== undefined) return found.pending?.[Number(at)]
      }
      return undefined
    }
    const run = {
      id: runId(index),
      functionId: FN_ID,
      conversation,
      status: 'running',
      intent: asked.intent,
      instruction: asked.instruction ?? null,
      from,
      createdAt: at(index),
      finishedAt: null as string | null,
      errorCode: null as string | null,
      steps: [
        { code: 'queued', at: at(index) },
        { code: 'generate', at: at(index) },
      ],
    }
    const detail = {
      run,
      request: {
        intent: asked.intent,
        instruction: asked.instruction ?? null,
        rule: asked.rule ?? null,
        replies: (asked.replies ?? []).map((one) => ({
          question: one.question,
          about: pendingOf(one.question)?.about ?? '',
          detail: pendingOf(one.question)?.detail ?? '',
          choice: one.choice ?? null,
          kept: one.keep === true,
          note: one.note ?? '',
        })),
        source: '',
        cases: [],
        before: [],
        editorBase: before,
      },
      rounds: [] as unknown[],
    }
    const end = () => {
      run.status = 'succeeded'
      run.finishedAt = at(index)
      if (answer.refused) run.steps.push({ code: 'generate', at: at(index) })
      if (answer.retriedFull) {
        run.steps.push({ code: 'retry-full', at: at(index) }, { code: 'generate', at: at(index) })
      }
      if (answer.interrupted) run.steps.push({ code: 'generate', at: at(index) })
      run.steps.push({
        code: answer.interrupted === undefined ? 'end-ready' : 'end-interrupted',
        at: at(index),
      })
      if (answer.interrupted !== undefined) run.errorCode = answer.interrupted
      detail.rounds = [
        {
          id: roundId(index),
          generation: answer.refused ? 2 : 1,
          source: answer.source,
          summary: answer.summary ?? '按要求处理。',
          stage: 'compiled',
          refusal: null,
          contractChanges: answer.inputChecks
            ? [
                {
                  kind: 'parameter-changed',
                  parameter: 'referenceCode',
                  title: 'Reference code',
                  titles: { 'zh-CN': '认定编号' },
                  fields: [],
                },
              ]
            : [],
          cases: [],
          removed: [],
          verdict: answer.inputChecks ? { inputChecks: answer.inputChecks } : null,
          problems: [],
          pending: answer.pending ?? [],
          excluded: answer.excluded ?? [],
          evaluationError: null,
          examples: answer.examples ?? [],
          contractKept: answer.contractKept ?? true,
          contractBasis: 'source',
          asked: answer.asked ?? 'rule',
          dropped: [],
        },
      ]
      if (answer.refused) {
        detail.rounds.unshift({
          ...(detail.rounds[0] as object),
          id: uuid(4, index),
          generation: 1,
          source: 'const invalid = ',
          stage: 'refused',
          summary: answer.refused,
          refusal: { tag: 'ASSESSMENT_FORMULA_CONTRACT_INVALID', issues: [] },
          verdict: null,
          examples: null,
        })
      }
    }
    if (ended) end()
    else held.set(run.id, end)
    runs.unshift(run)
    details.set(run.id, detail)
    return run
  }

  return {
    starts,
    state,
    /** a run made before the page was opened; still out, if it is not said to have ended */
    seed: (asked: Start, ended = true) => start(asked, ended),
    /** lets the run that was held end */
    release: () => {
      for (const end of held.values()) end()
      held.clear()
    },
    /** reads a run back only once the answer it returns is let go */
    slowly: (id: string) => {
      let go = () => {}
      slow.set(
        id,
        new Promise<void>((resolve) => {
          go = resolve
        }),
      )
      return () => {
        slow.delete(id)
        go()
      }
    },
    /** a run that can no longer be read */
    lose: (id: string) => missing.add(id),
    api: {
      listFormulaConversations: (request: { query: { cursor?: string } }) => {
        if (state.availability !== 'ready') {
          return Effect.succeed({
            availability: { state: state.availability },
            items: [],
            nextCursor: null,
          })
        }
        const items = [...new Set(runs.map((run) => run['conversation']))].map((id) => {
          const turns = runs.filter((run) => run['conversation'] === id)
          return {
            id,
            first: turns.at(-1),
            latest: turns[0],
            runs: turns.length,
            lastAt: turns[0]!['createdAt'],
          }
        })
        const from = request.query.cursor === undefined ? 0 : Number(request.query.cursor)
        return Effect.succeed({
          availability: { state: 'ready' },
          items: items.slice(from, from + 10),
          nextCursor: items.length > from + 10 ? String(from + 10) : null,
        })
      },
      getFormulaCandidate: (request: { params: { runId: string } }) =>
        state.progressLost
          ? Effect.fail({ _tag: 'ASSIST_RUN_NOT_FOUND' })
          : Effect.sync(() => structuredClone(details.get(request.params.runId)!)),
      getFormulaConversation: (request: { params: { conversationId: string } }) => {
        const id = request.params.conversationId
        if (missing.has(id)) return Effect.fail({ _tag: 'ASSIST_RUN_NOT_FOUND' })
        const read = Effect.sync(() => ({
          runs: structuredClone(
            runs
              .filter((run) => run['conversation'] === id)
              .reverse()
              .map((run) => details.get(String(run['id']))!),
          ),
        }))
        const waiting = slow.get(id)
        return waiting === undefined
          ? read
          : Effect.promise(() => waiting).pipe(Effect.andThen(read))
      },
      startFormulaCandidate: (request: { payload: Start }) =>
        state.reject
          ? Effect.fail({ _tag: 'ASSIST_FORMULA_INPUT_INVALID', reason: 'reply-invalid' })
          : Effect.succeed(structuredClone(start(request.payload, !state.hold))),
    },
  }
}

interface Wrote {
  saves: unknown[]
  tried: { source: string; inputs: unknown[] }[]
}

const open = (
  assist: ReturnType<typeof server>,
  wrote: Wrote = { saves: [], tried: [] },
  served: typeof draft = draft,
  session?: Record<string, unknown>,
) => {
  let now = { ...served, id: FN_ID }
  return renderScreen({
    client: fakeClient({
      ...(session
        ? {
            assistant: session,
            llmFeatures: {
              notice: () => Effect.succeed({ seen: true, conditions: [], digest: 'v' }),
            },
          }
        : {}),
      app: {
        getManifest: {
          ...emptyManifest(),
          collections: {
            'assessment-formula/editor-panels': [
              { id: PANEL_ID, label: 'AI 助手', icon: 'sparkles', order: 10 },
            ],
          },
          slots: {
            'assistant/change-actions': [{ id: 'assessment-assist/change-actions', order: 10 }],
            'assessment-formula/editor-panel': [
              { id: 'assessment-assist/formula-assistant-panel', order: 10 },
              { id: 'assessment-assist/review', order: 20 },
            ],
          },
        },
      },
      assist: assist.api,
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
          'assessment-assist/formula-assistant-panel': lazy(() =>
            Promise.resolve({ default: FormulaAssistantPanel }),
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
const proposedSource = () =>
  monaco.editor
    .getModels()
    .filter((one) => one.uri.toString().endsWith('/modified.ts'))
    .map((one) => one.getValue())

const warnsBeforeLeaving = () =>
  !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
const panelButton = () => page.getByTestId(`formula-panel-${PANEL_ID}`)
/** picks a run from the ones before, by where it was made */
const pick = async (index: number) => {
  await page.getByTestId('assistant-history').click()
  await page
    .elementLocator(
      document.querySelector(`[data-testid="assistant-history-run"][data-run="${runId(index)}"]`)!,
    )
    .click()
}
const openPanel = async () => {
  await panelButton().click()
  await expect.element(page.getByTestId('formula-assistant')).toBeVisible()
}
const say = async (words: string) => {
  await page.getByTestId('assistant-composer').getByRole('textbox').first().fill(words)
  await page.getByTestId('assistant-send').click()
}
const attribute = (testId: string, name: string) =>
  document.querySelector(`[data-testid="${testId}"]`)?.getAttribute(name) ?? null
const barIs = (state: string) =>
  vi.waitFor(() => expect(attribute('formula-review-bar', 'data-state')).toBe(state), {
    timeout: 6_000,
  })
const row = (key: string) =>
  page.elementLocator(
    document.querySelector(`[data-testid="formula-review-row"][data-key="${key}"]`)!,
  )
/** one of the ways a question may be answered, by where it stands among them */
const way = (index: number) => page.getByTestId('assistant-way').nth(index)
/** one of the three ways a line is settled: accepted, rejected, or written by the author */
const choose = (key: string, choice: 'accepted' | 'rejected' | 'custom') =>
  page
    .elementLocator(
      document.querySelector(
        `[data-testid="formula-review-row"][data-key="${key}"] input[type="radio"][value="${choice}"]`,
      )!,
    )
    .click()
/** one parameter's field in the form an example is written in */
const field = (parameter: string) =>
  page.elementLocator(
    document.querySelector(`[data-testid="formula-example-new"] [data-parameter="${parameter}"]`)!,
  )
/** accepts everything the candidate says of the examples, at the one press the panel offers for it */
const takeEvery = () => page.getByTestId('formula-review-take-all').click()
const type = (model: monaco.editor.ITextModel, text: string) =>
  model.pushEditOperations([], [{ range: new monaco.Range(1, 1, 1, 1), text }], () => null)
const rowIs = (key: string) => {
  const element = document.querySelector(`[data-testid="formula-review-row"][data-key="${key}"]`)
  return {
    choice: element?.getAttribute('data-choice') ?? null,
    verdict:
      element
        ?.querySelector('[data-testid="formula-review-result"]')
        ?.getAttribute('data-verdict') ?? null,
  }
}

beforeEach(() => {
  FN_ID = uuid(3, ++formulas)
  formula = usual
})

afterEach(async () => {
  await page.viewport(1280, 800)
})

describe('the formula assistant in the formula’s editor', () => {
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
    await open(
      server(() => migrate),
      undefined,
      draft,
      {
        listConversations: () => Effect.succeed({ items: [], nextCursor: null }),
        getConversation,
        createConversation: () => Effect.succeed({ id: AUTHOR }),
        sendMessage: () => Effect.succeed({ id: AUTHOR }),
      },
    )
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
        server(() => migrate),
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
      // where it is reviewed, the card says how, step by step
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
      await open(
        server(() => migrate),
        wrote,
      )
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
  it('asks from what the editor holds, and puts the candidate up for review by itself', async () => {
    const assist = server(() => migrate)
    await open(assist)
    const model = await draftModel()
    await openPanel()
    await expect.element(page.getByTestId('assistant-empty')).toBeVisible()
    expect(warnsBeforeLeaving()).toBe(false)
    // unsaved, and sent all the same
    type(model, '// 我的\n')
    await vi.waitFor(() => expect(attribute('formula-save-state', 'data-state')).toBe('dirty'))
    expect(warnsBeforeLeaving()).toBe(true)
    await say('删除成果类别中的学科竞赛')
    await barIs('pending')
    expect(assist.starts).toEqual([
      {
        intent: 'change',
        instruction: '删除成果类别中的学科竞赛',
        base: { kind: 'editor', source: `// 我的\n${BEFORE}`, tests: [SAMPLE], draftRevision: 3 },
      },
    ])
    // the workbench shows the candidate where the editor was, and the panel says so
    expect(proposedSource()).toEqual([AFTER])
    // what is said next goes on from it
    expect(attribute('assistant-base', 'data-base')).toBe('proposal')
  })

  it('tries the example the author decided on, and applies and saves exactly that', async () => {
    const assist = server(() => migrate)
    const wrote: Wrote = { saves: [], tried: [] }
    await open(assist, wrote)
    const model = await draftModel()
    await openPanel()
    await say('删除成果类别中的学科竞赛')
    await barIs('pending')
    // as proposed: another category stands in, and the sum still comes out
    expect(rowIs('e0')).toEqual({ choice: 'pending', verdict: 'passed' })
    // the author rejects that: the example as it was is tried, and no longer fits
    await choose('e0', 'rejected')
    await barIs('failing')
    expect(rowIs('e0')).toEqual({ choice: 'rejected', verdict: 'fix' })
    expect(wrote.tried.at(-1)).toEqual({ source: AFTER, inputs: [SAMPLE.input] })
    // a settled review asks nothing more until something in it changes
    const asked = wrote.tried.length
    await new Promise((settle) => setTimeout(settle, 1200))
    expect(wrote.tried).toHaveLength(asked)
    // neither is right: they write it themselves, with the category it should have been moved to
    await choose('e0', 'custom')
    await field('category').getByRole('combobox').click()
    await page.getByRole('option', { name: '创新创业' }).click()
    await page.getByTestId('formula-example-add-confirm').click()
    await barIs('ready')
    expect(rowIs('e0')).toEqual({ choice: 'custom', verdict: 'passed' })

    await page.getByTestId('formula-review-apply').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(AFTER))
    expect(attribute('assistant-standing', 'data-standing')).toBe('in-editor')
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toEqual({
      expectedDraftRevision: 3,
      draftSourceTs: AFTER,
      draftTests: [{ ...SAMPLE, input: { category: 'innovation', base: '3.25' } }],
      candidate: { ref: refOf(roundId(0)), edited: false },
    })
  })

  it('goes on from the candidate with the examples as the author settled them', async () => {
    const assist = server((_start, index) => (index === 0 ? migrate : { source: LATER }))
    await open(assist)
    await draftModel()
    await openPanel()
    await say('删除成果类别中的学科竞赛')
    await barIs('pending')
    await choose('e0', 'rejected')
    await barIs('failing')
    // the next candidate is made while this one stays up, taking no choice meanwhile
    assist.state.hold = true
    await say('创新创业按实际得分')
    await barIs('busy')
    expect(assist.starts[1]).toEqual({
      intent: 'change',
      instruction: '创新创业按实际得分',
      base: {
        kind: 'round',
        roundId: roundId(0),
        // the example as the author left it, and that they left it
        examples: [{ ...SAMPLE, index: 0, settled: true, declined: true }],
      },
    })
    for (const way of row('e0').getByRole('radio').elements()) expect(way).toBeDisabled()
    expect(proposedSource()).toEqual([AFTER])
    // it ends, and takes the place of the one it was made from
    assist.release()
    await vi.waitFor(() => expect(proposedSource()).toEqual([LATER]), { timeout: 8_000 })
    await barIs('failing')
  })

  it('goes on with an example the author wrote themselves as theirs, and does not ask about it again', async () => {
    // the model stands another category in, and says the example then comes to less
    const both: Scripted = {
      source: AFTER,
      examples: [
        {
          kind: 'change',
          index: 0,
          input: MIGRATED,
          expected: '3',
          reason: '学科竞赛已移除，暂用科研成果代替；按新的系数应得 3。',
        },
      ],
    }
    // what the server says of the next candidate: the example as the author wrote it, theirs
    const kept: Scripted = {
      source: LATER,
      examples: [{ kind: 'change', index: 0, input: MIGRATED, reason: null, settled: true }],
    }
    const assist = server((_start, index) => (index === 0 ? both : kept))
    const wrote: Wrote = { saves: [], tried: [] }
    await open(assist, wrote)
    const model = await draftModel()
    await openPanel()
    await say('删除成果类别中的学科竞赛')
    await barIs('pending')
    // what goes in and what should come out are on show apart, with why in the model's own words
    const line = document.querySelector('[data-testid="formula-review-row"][data-key="e0"]')!
    expect(line.querySelectorAll('[data-change="input"]')).toHaveLength(1)
    expect(line.querySelectorAll('[data-change="expected"]')).toHaveLength(1)
    await expect
      .element(row('e0').getByTestId('formula-review-note'))
      .toMatchTextContent(/^AI 建议.*按新的系数应得 3。$/)
    // as proposed, the code does not come to what the model says it should
    expect(rowIs('e0')).toEqual({ choice: 'pending', verdict: 'failed' })
    // the author keeps the new category and writes what it should come to themselves
    await choose('e0', 'custom')
    await field('expected').getByRole('textbox').fill('3.25')
    await page.getByTestId('formula-example-add-confirm').click()
    await barIs('ready')
    expect(rowIs('e0')).toEqual({ choice: 'custom', verdict: 'passed' })
    expect(wrote.tried.at(-1)).toEqual({ source: AFTER, inputs: [MIGRATED] })

    // asked again: the example goes with the request as the author's own
    await say('创新创业按实际得分')
    await vi.waitFor(() => expect(assist.starts).toHaveLength(2))
    expect(assist.starts[1]!.base).toEqual({
      kind: 'round',
      roundId: roundId(0),
      examples: [{ ...SAMPLE, input: MIGRATED, index: 0, settled: true }],
    })
    // and the next candidate opens with it settled: it is not asked about again
    await vi.waitFor(() => expect(proposedSource()).toEqual([LATER]), { timeout: 8_000 })
    await barIs('ready')
    expect(rowIs('e0')).toEqual({ choice: 'accepted', verdict: 'passed' })
    await page.getByTestId('formula-review-apply').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(LATER))
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toMatchObject({
      draftSourceTs: LATER,
      draftTests: [{ ...SAMPLE, input: MIGRATED }],
    })
  })

  it('does not apply a candidate made from what the author has since changed, nor ask more of it', async () => {
    const assist = server(() => migrate)
    assist.state.hold = true
    await open(assist)
    const model = await draftModel()
    await openPanel()
    await say('删除成果类别中的学科竞赛')
    await vi.waitFor(() => expect(assist.starts).toHaveLength(1))
    // typed while the candidate is being made
    type(model, '// 我的\n')
    await vi.waitFor(() => expect(attribute('formula-save-state', 'data-state')).toBe('dirty'))
    assist.release()
    await barIs('moved')
    expect(page.getByTestId('formula-review-apply').element()).toBeDisabled()
    // nothing made from it could go in either: the box says so, and takes nothing
    expect(attribute('assistant-base', 'data-off')).toBe('true')
    expect(
      page.getByTestId('assistant-composer').getByRole('textbox').first().element(),
    ).toBeDisabled()
    // put down, the editor holds what the author wrote, and asking starts from that
    await page.getByTestId('formula-review-discard').click()
    await expect.element(page.getByTestId('formula-code-editor')).toBeVisible()
    expect(model.getValue()).toBe(`// 我的\n${BEFORE}`)
    await vi.waitFor(() => expect(attribute('assistant-base', 'data-off')).toBeNull())
    expect(attribute('assistant-base', 'data-base')).toBe('editor')
  })

  it('reads a long formula by what changed in it, and leaves the rest as it was', async () => {
    // twenty parameters: a reference, a category, and eighteen figures
    const figures = Array.from({ length: 18 }, (_, index) => `detail${String(index + 1)}`)
    const names: Record<string, string> = {
      competition: '学科竞赛',
      research: '科研成果',
      socialPractice: '社会实践',
    }
    const sourceOf = (categories: readonly string[], pattern: string) =>
      [
        FORMULA_IMPORT,
        '',
        '// 竞赛与科研成果认定',
        'export default defineFormula({',
        '  input: Schema.input({',
        '    referenceCode: Schema.text({',
        `      pattern: '${pattern}',`,
        "      title: '认定编号',",
        '    }),',
        '    category: Schema.choice({',
        ...categories.map((key) => `      ${key}: '${names[key]!}',`),
        '    }),',
        ...figures.flatMap((name, index) => [
          `    ${name}: Schema.integer({`,
          '      minimum: 0,',
          `      maximum: ${String(10 + index)},`,
          `      title: '明细 ${String(index + 1)}',`,
          '    }),',
        ]),
        '  }),',
        '  output: Schema.scoreAmount({ maxScale: 2 }),',
        '  // 各项明细相加',
        '  run: (input, q) => q.decimal.fromInteger(input.detail1 + input.detail2),',
        '})',
        '',
      ].join('\n')
    const before = sourceOf(['competition', 'research'], '^[A-Z]{2}-[0-9]{4}$')
    const after = sourceOf(['competition', 'research', 'socialPractice'], '^COM-[0-9]{6}$')
    expect(before.split('\n').length).toBeGreaterThan(100)
    formula = {
      contractOf: (source) => {
        const now = source === after
        const categories = now
          ? ['competition', 'research', 'socialPractice']
          : ['competition', 'research']
        return {
          sourceSha256: (now ? 'e' : 'f').repeat(64),
          contractSha256: (now ? '1' : '2').repeat(64),
          inputSchema: normalizeInputSchema({
            type: 'object',
            properties: {
              referenceCode: {
                type: 'string',
                pattern: now ? '^COM-[0-9]{6}$' : '^[A-Z]{2}-[0-9]{4}$',
                title: '认定编号',
              },
              category: {
                type: 'string',
                enum: categories,
                title: '成果类别',
                'x-qualy-enumLabels': Object.fromEntries(
                  categories.map((key) => [key, names[key]!]),
                ),
              },
              ...Object.fromEntries(
                figures.map((name, index) => [
                  name,
                  {
                    type: 'integer',
                    minimum: 0,
                    maximum: 10 + index,
                    title: `明细 ${String(index + 1)}`,
                  },
                ]),
              ),
            },
            required: ['referenceCode', 'category', ...figures],
            additionalProperties: false,
            'x-qualy-order': ['referenceCode', 'category', ...figures],
          }),
          outputSchema: contractOf('').outputSchema,
        }
      },
      actualOf: (input) => String(Number(input['detail1']) + Number(input['detail2'])),
    }
    const example = (name: string, code: string, category: string, first: number) => ({
      name,
      input: {
        referenceCode: code,
        category,
        ...Object.fromEntries(figures.map((figure, index) => [figure, index === 0 ? first : 1])),
      },
      expected: String(first + 1),
    })
    const tests = [
      example('竞赛一等奖', 'CP-2026', 'competition', 4),
      example('科研立项', 'RS-2026', 'research', 2),
    ]
    const added = example('社会实践', 'COM-260003', 'socialPractice', 3)
    const coded = (test: (typeof tests)[number], code: string) => ({
      ...test,
      input: { ...test.input, referenceCode: code },
    })
    const assist = server(() => ({
      source: after,
      examples: [
        { kind: 'change', index: 0, input: coded(tests[0]!, 'COM-260001').input, reason: null },
        { kind: 'change', index: 1, input: coded(tests[1]!, 'COM-260002').input, reason: null },
        { kind: 'add', ...added, reason: '覆盖新增的类别。' },
      ],
    }))
    const wrote: Wrote = { saves: [], tried: [] }
    await open(assist, wrote, { ...draft, draftSourceTs: before, draftTests: tests })
    const model = await draftModel()
    await openPanel()
    await say('成果类别加一个社会实践，认定编号改为 COM- 加六位数字')
    await barIs('pending')

    // of some hundred lines, the two that changed are counted, and the rest is folded away
    await expect.element(page.getByTestId('formula-diff-count')).toHaveTextContent('+2−1')
    await vi.waitFor(() =>
      expect(
        document.querySelectorAll('[data-testid="formula-diff-viewer"] .diff-hidden-lines').length,
      ).toBeGreaterThan(0),
    )
    // of twenty parameters, the two that changed are named
    await page.getByRole('tab', { name: /参数变化/ }).click()
    await vi.waitFor(() =>
      expect(
        [
          ...document.querySelectorAll(
            '[data-testid="formula-review-parameters"] [data-parameter]',
          ),
        ].map((one) => one.getAttribute('data-parameter')),
      ).toEqual(['referenceCode', 'category']),
    )
    // the references are said to be rewritten for the format alone; what waits is accepted at one press
    await page.getByRole('tab', { name: /示例变更/ }).click()
    expect(
      [...document.querySelectorAll('[data-testid="formula-review-kind"]')].map((chip) =>
        chip.getAttribute('data-kind'),
      ),
    ).toEqual(['format', 'format', 'add'])
    await takeEvery()
    await barIs('ready')
    await page.getByTestId('formula-review-apply').click()
    // every line the request did not ask about is as it was
    await vi.waitFor(() => expect(model.getValue()).toBe(after))
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toMatchObject({
      draftSourceTs: after,
      draftTests: [coded(tests[0]!, 'COM-260001'), coded(tests[1]!, 'COM-260002'), added],
    })
  }, 60_000)

  it('asks nothing while the editor holds an example nobody can read', async () => {
    const assist = server(() => migrate)
    await open(assist, undefined, {
      ...draft,
      draftTests: [SAMPLE, { name: '读不出', input: '学科竞赛' as never, expected: '' }],
    })
    await draftModel()
    await openPanel()
    // whatever came back would leave it behind, so nothing is asked until it is put right
    await vi.waitFor(() => expect(attribute('assistant-base', 'data-off')).toBe('true'))
    expect(page.getByTestId('assistant-check').element()).toBeDisabled()
    expect(
      page.getByTestId('assistant-composer').getByRole('textbox').first().element(),
    ).toBeDisabled()
  })

  it('asks nothing while an example is half typed over in the editor', async () => {
    const assist = server(() => migrate)
    await open(assist)
    await draftModel()
    // the example opened, and its required base emptied: what is shown makes no example yet
    await page.getByTestId('formula-test-case').click()
    const base = await vi.waitFor(() => {
      const found = document.querySelector(
        '[data-testid="formula-case-editor"] [data-parameter="base"]',
      )
      if (found === null) throw new Error('the example is not open yet')
      return page.elementLocator(found)
    })
    await base.getByRole('textbox').fill('')
    await expect.element(page.getByTestId('formula-case-unfinished')).toBeVisible()
    await page.getByRole('button', { name: '完成' }).click()
    await openPanel()
    await vi.waitFor(() => expect(attribute('assistant-base', 'data-off')).toBe('true'))
    await expect
      .element(page.getByTestId('assistant-base').getByRole('textbox').first())
      .toHaveAttribute('placeholder', '有 1 条示例还没填完，填好或撤销修改后再提问')
    expect(page.getByTestId('assistant-send').element()).toBeDisabled()
  })

  it('answers a question in words, and puts nothing up', async () => {
    const assist = server(() => ({
      source: BEFORE,
      summary: '这条示例是校级竞赛，不受这次修改影响，所以仍是 3.25 分。',
      examples: [],
      asked: 'question',
    }))
    await open(assist)
    await draftModel()
    await openPanel()
    await say('为什么这条示例还是 3.25 分')
    await vi.waitFor(() => expect(attribute('assistant-end', 'data-ending')).toBe('answered'))
    await expect
      .element(page.getByTestId('assistant-end'))
      .toHaveTextContent('已回答，公式没有修改')
    expect(page.getByTestId('formula-review-bar').elements()).toHaveLength(0)
  })

  it('keeps the last complete proposal and its earlier attempts together, even in history', async () => {
    const assist = server((_, index) =>
      index
        ? { source: LATER }
        : {
            ...migrate,
            refused: '将编号格式改为六位。',
            interrupted: 'rate-limited',
          },
    )
    await open(assist)
    await draftModel()
    await openPanel()
    await say('删除成果类别中的学科竞赛')
    await vi.waitFor(() => expect(attribute('assistant-end', 'data-ending')).toBe('interrupted'))
    await expect
      .element(page.getByTestId('assistant-end'))
      .toHaveTextContent('自动调整中断，已保留本次生成的建议。当前请求较多，请稍后重试。')
    await barIs('pending')
    const attempts = page.getByTestId('assistant-attempts')
    const inspect = async () => {
      const summary = attempts.element().querySelector('summary')!
      expect(summary.textContent).toContain('共 3 次')
      expect(attempts.element().hasAttribute('open')).toBe(false)
      await page.elementLocator(summary).click()
      await expect.element(attempts.getByRole('list')).toBeVisible()
      expect(
        attempts
          .getByRole('listitem')
          .elements()
          .map((item) => item.textContent),
      ).toEqual([
        '第 1 版参数或输出设置不符合要求。将编号格式改为六位。',
        '第 2 版（本次结果）',
        '另有 1 次未生成可用的建议当前请求较多，请稍后重试',
      ])
      expect(attempts.element().textContent).not.toContain('const invalid')
      expect(attempts.element().textContent).not.toContain(migrate.summary!)
    }
    await inspect()
    expect(proposedSource()).toEqual([AFTER])
    await takeEvery()
    await barIs('ready')
    await say('再调整创业类别')
    await expect.element(page.getByTestId('assistant-turn')).toBeVisible()
    await inspect()
    expect(
      page.getByTestId('assistant-turn').element().querySelector('[data-ending]')?.textContent,
    ).toBe('自动调整中断，已保留本次生成的建议。当前请求较多，请稍后重试。')
    expect(attempts.elements()).toHaveLength(1)
  })

  it('explains a retry with the full source and shows actual input checks against the expected format', async () => {
    const assist = server(() => ({
      ...migrate,
      refused: '修改编号。',
      retriedFull: true,
      inputChecks: [
        { parameter: 'referenceCode', value: 'ABCDEF', valid: true, accepted: true, passed: true },
        {
          parameter: 'referenceCode',
          value: '3eDA5P',
          valid: false,
          accepted: true,
          passed: false,
        },
        { parameter: 'referenceCode', value: '3', valid: false, accepted: false, passed: true },
        {
          parameter: 'category',
          value: 'competition',
          valid: false,
          accepted: false,
          passed: true,
          display: {
            default: { name: 'Category', value: 'Competition' },
            'zh-CN': { name: '成果类别', value: '学科竞赛' },
          },
        },
      ],
    }))
    await open(assist)
    await draftModel()
    await openPanel()
    await say('只允许六位大写字母或数字')
    await barIs('pending')
    const attempts = page.getByTestId('assistant-attempts')
    await expect
      .element(attempts.getByRole('listitem').last())
      .toHaveTextContent('第 2 次生成的内容无法使用，已请模型重新提供完整代码。')
    expect(attempts.element().querySelector('summary')?.textContent).toBe(
      '查看生成记录（共 3 次），有 1 项输入检查未通过',
    )
    expect(attempts.element().hasAttribute('open')).toBe(true)
    const rows = page.getByTestId('assistant-input-check').elements()
    expect(rows.map((row) => row.getAttribute('data-passed'))).toEqual([
      'true',
      'false',
      'true',
      'true',
    ])
    expect(rows.map((row) => row.textContent)).toEqual([
      '认定编号「ABCDEF」应接受，实际接受',
      '认定编号「3eDA5P」应拒绝，实际接受',
      '认定编号「3」应拒绝，实际拒绝',
      '成果类别「学科竞赛」应拒绝，实际拒绝',
    ])
    expect(attempts.element().textContent).not.toContain('未生成可用的建议')
  })

  it('flags a missing input even on a single attempt, without implying a retry', async () => {
    const assist = server(() => ({
      ...migrate,
      inputChecks: [
        { parameter: 'code', value: 'ABCDEF', valid: true, accepted: null, passed: false },
      ],
    }))
    await open(assist)
    await draftModel()
    await openPanel()
    await say('检查认定编号')
    await barIs('pending')
    await expect.element(page.getByTestId('assistant-input-check')).toBeVisible()
    await expect
      .element(page.getByTestId('assistant-input-check'))
      .toHaveTextContent('code「ABCDEF」应接受，但找不到参数')
    expect(page.getByTestId('assistant-attempts').element().textContent).not.toContain('第 1 版')
  })

  it('sends choices, individual notes and the message together, retaining unanswered questions across turns', async () => {
    const assist = server((_, index) =>
      index
        ? { source: LATER }
        : {
            ...migrate,
            summary: '已移除“学科竞赛”。原示例改用“科研成果”，预期得分仍为 3.25。',
            pending: [
              {
                kind: 'assumption',
                about: '社会实践',
                detail: '暂按科研成果计分。',
                options: ['按科研成果计分', '按公益服务计分'],
              },
              { kind: 'ambiguity', about: '认定编号', detail: '是否允许字母？', options: [] },
              {
                kind: 'assumption',
                about: '社会实践',
                detail: '暂不设上限。',
                options: ['不设上限', '最多 2 次'],
              },
            ],
          },
    )
    await open(assist)
    await draftModel()
    await openPanel()
    await expect.element(page.getByTestId('assistant-first-notice')).toBeVisible()
    await say('移除学科竞赛，并检查社会实践的计分方式')
    await barIs('pending')
    expect(page.getByTestId('assistant-first-notice').elements()).toHaveLength(0)
    await way(1).click()
    await page.getByTestId('assistant-note').fill('只算本学年')
    await way(0).click()
    await way(1).click()
    await page.getByTestId('assistant-next').click()
    await page.getByTestId('assistant-note').fill('仅数字')
    await page.getByTestId('assistant-prev').click()
    await expect.element(page.getByTestId('assistant-note')).toHaveValue('只算本学年')
    await takeEvery()
    await barIs('held')
    expect(page.getByTestId('formula-review-apply').element()).toBeDisabled()
    const field = page.getByTestId('assistant-composer').getByRole('textbox').first()
    await field.fill('其他类别不变')
    await page.getByTestId('assistant-overview').click()
    const preview = page.getByTestId('assistant-preview')
    expect(preview.elements()).toHaveLength(3)
    expect(preview.nth(0).element().textContent).toContain('只算本学年')
    expect(preview.nth(1).element().textContent).toContain('仅数字')
    expect(page.getByTestId('assistant-all-questions').element().textContent).toContain(
      '其他类别不变',
    )
    await preview.nth(0).click()
    const checkDock = async (layout: string) => {
      await vi.waitFor(() => {
        expect(attribute('workbench-panes', 'data-layout')).toBe(layout)
        const note = page.getByTestId('assistant-note').element().getBoundingClientRect()
        const card = page.getByTestId('assistant-questions').element().getBoundingClientRect()
        const send = page.getByTestId('assistant-send').element().getBoundingClientRect()
        expect(note.bottom).toBeLessThanOrEqual(card.bottom)
        expect(card.bottom).toBeLessThan(send.top)
        expect(send.bottom).toBeLessThan(window.innerHeight)
      })
    }
    await checkDock('bottom')
    await page.viewport(1728, 932)
    await checkDock('side')
    await field.click()
    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() => expect(assist.starts).toHaveLength(2))
    expect(assist.starts[1]).toMatchObject({
      intent: 'change',
      base: { kind: 'round', roundId: roundId(0) },
      instruction: '其他类别不变',
      replies: [
        { question: roundId(0) + ':0', choice: '按公益服务计分', note: '只算本学年' },
        { question: roundId(0) + ':1', note: '仅数字' },
      ],
    })
    await vi.waitFor(() => expect(attribute('assistant-questions', 'data-open')).toBe('1'))
    await vi.waitFor(() => {
      const sent = page.getByTestId('assistant-asked').element().textContent
      expect(sent).toContain('按公益服务计分')
      expect(sent).toContain('只算本学年')
      expect(sent).toContain('仅数字')
    })
    expect(page.getByTestId('assistant-turn').element().textContent).toContain(
      '移除学科竞赛，并检查社会实践的计分方式',
    )
    await expect.element(field).toHaveValue('')
    await way(1).click()
    await page.getByTestId('assistant-send').click()
    await vi.waitFor(() => expect(assist.starts).toHaveLength(3))
    expect(assist.starts[2]!.replies).toEqual([
      { question: roundId(0) + ':2', choice: '最多 2 次' },
    ])
    await vi.waitFor(() => expect(page.getByTestId('assistant-turn').elements()).toHaveLength(2))
    await page.getByTestId('assistant-history').click()
    expect(page.getByTestId('assistant-history-run').elements()).toHaveLength(1)
  })

  it('keeps the unsent draft through a rejected request and a history switch without copying it to a new conversation', async () => {
    const assist = server(() => ({
      ...migrate,
      pending: [
        {
          kind: 'assumption',
          about: '计分',
          detail: '暂按 2 分计。',
          options: ['按 2 分计', '按 3 分计'],
        },
      ],
    }))
    await open(assist)
    await draftModel()
    await openPanel()
    await say('第一次')
    await barIs('pending')
    const field = page.getByTestId('assistant-composer').getByRole('textbox').first()
    await way(1).click()
    await page.getByTestId('assistant-note').fill('仅限校级')
    assist.state.reject = true
    await say('其他不变')
    await expect.element(page.getByTestId('assistant-send')).toBeEnabled()
    await expect.element(field).toHaveValue('其他不变')
    await expect.element(page.getByTestId('assistant-note')).toHaveValue('仅限校级')
    assist.state.reject = false
    await page.getByTestId('assistant-new').click()
    await expect.element(page.getByTestId('assistant-first-notice')).toBeVisible()
    await expect.element(field).toHaveValue('')
    expect(page.getByTestId('assistant-question').elements()).toHaveLength(0)
    expect(page.getByTestId('formula-review-bar').elements()).toHaveLength(0)
    await say('第二次')
    await barIs('pending')
    expect(assist.starts[1]).not.toHaveProperty('conversation')
    expect(assist.starts[1]).not.toHaveProperty('replies')
    await pick(0)
    await expect.element(field).toHaveValue('其他不变')
    await expect.element(page.getByTestId('assistant-note')).toHaveValue('仅限校级')
    await expect.element(way(1)).toHaveAttribute('aria-pressed', 'true')
    await page.getByTestId('assistant-send').click()
    await vi.waitFor(() =>
      expect(assist.starts[2]).toMatchObject({
        base: { kind: 'round', roundId: roundId(0) },
        instruction: '其他不变',
        replies: [{ question: roundId(0) + ':0', choice: '按 3 分计', note: '仅限校级' }],
      }),
    )
  })

  it('continues in the same conversation from the editor after applying, even without a question', async () => {
    const assist = server(() => migrate)
    await open(assist)
    const model = await draftModel()
    await openPanel()
    await say('第一次')
    await barIs('pending')
    await takeEvery()
    await barIs('ready')
    await page.getByTestId('formula-review-apply').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(AFTER))
    await say('补充一条边界示例')
    await vi.waitFor(() =>
      expect(assist.starts[1]).toMatchObject({
        conversation: runId(0),
        base: { kind: 'editor', source: AFTER, tests: [{ ...SAMPLE, input: MIGRATED }] },
      }),
    )
  })

  it('allows reading a full conversation and starting another from the current formula', async () => {
    const assist = server(() => migrate)
    const base = { kind: 'editor' as const, source: BEFORE, tests: [SAMPLE], draftRevision: 3 }
    for (let i = 0; i < 20; i++)
      assist.seed({ intent: 'change', instruction: String(i), base, conversation: runId(0) })
    await open(assist)
    await draftModel()
    await openPanel()
    await pick(0)
    await vi.waitFor(() => expect(page.getByTestId('assistant-turn').elements()).toHaveLength(19))
    expect(
      page.getByTestId('assistant-composer').getByRole('textbox').first().element(),
    ).toBeDisabled()
    await page.getByTestId('assistant-new').click()
    await expect.element(page.getByTestId('assistant-first-notice')).toBeVisible()
    await say('从头开始')
    await vi.waitFor(() => expect(assist.starts).toHaveLength(21))
    expect(assist.starts[20]).not.toHaveProperty('conversation')
  })

  it('answers two questions about the same thing each as itself', async () => {
    const assist = server(() => ({
      ...migrate,
      pending: [
        {
          kind: 'assumption',
          about: '社会实践',
          detail: '暂按科研成果计分。',
          options: ['按科研成果计分', '按公益服务计分'],
        },
        {
          kind: 'assumption',
          about: '社会实践',
          detail: '暂不设上限。',
          options: ['不设上限', '最多 2 次'],
        },
      ],
    }))
    await open(assist)
    await draftModel()
    await openPanel()
    await say('加一个社会实践类别')
    await barIs('pending')
    await way(1).click()
    // the first is answered, and only the first
    await vi.waitFor(() => expect(attribute('assistant-questions', 'data-open')).toBe('1'))
    await page.getByTestId('assistant-next').click()
    await way(1).click()
    await page.getByTestId('assistant-send').click()
    await vi.waitFor(() => expect(assist.starts).toHaveLength(2))
    expect(assist.starts[1]!.replies).toEqual([
      { question: `${roundId(0)}:0`, choice: '按公益服务计分' },
      { question: `${roundId(0)}:1`, choice: '最多 2 次' },
    ])
  })

  it('answers what the model left with a press, and says what is still open before applying', async () => {
    const asking: Scripted = {
      ...migrate,
      examples: [],
      pending: [
        {
          kind: 'assumption',
          about: '社会实践的计分',
          detail: '暂按通用流程处理。',
          options: ['按通用流程处理', '按公益服务计分', '不计分'],
        },
        {
          kind: 'ambiguity',
          about: '编号中的 X',
          detail: '按数字处理。',
          options: ['只允许数字', '也允许字母'],
        },
      ],
    }
    const assist = server((_start, index) => (index === 0 ? asking : { source: LATER }))
    await open(assist)
    const model = await draftModel()
    await openPanel()
    await say('删除成果类别中的学科竞赛')
    await barIs('failing')
    expect(attribute('assistant-questions', 'data-open')).toBe('2')
    // nothing said about them yet: applying asks first, and nothing goes in
    await page.getByTestId('formula-review-apply').click()
    await expect.element(page.getByTestId('confirm-accept')).toBeVisible()
    await page.getByTestId('confirm-dismiss').click()
    expect(model.getValue()).toBe(BEFORE)
    // one may stand as it is handled; the other is answered by picking a way
    expect(
      page
        .getByTestId('assistant-way')
        .elements()
        .map((option) => option.textContent),
    ).toEqual(['按通用流程处理', '按公益服务计分', '不计分'])
    await page.getByTestId('assistant-next').click()
    await way(0).click()
    await page.getByTestId('assistant-prev').click()
    await way(1).click()
    await vi.waitFor(() => expect(attribute('assistant-questions', 'data-open')).toBe('0'))
    await page.getByTestId('assistant-send').click()
    await vi.waitFor(() => expect(assist.starts).toHaveLength(2))
    expect(assist.starts[1]).toEqual({
      intent: 'change',
      // each answer by its question: the one that stands, and the one that asks for something else
      replies: [
        { question: `${roundId(0)}:0`, choice: '按公益服务计分' },
        { question: `${roundId(0)}:1`, choice: '只允许数字' },
      ],
      base: {
        kind: 'round',
        roundId: roundId(0),
        examples: [{ ...SAMPLE, index: 0, settled: true }],
      },
    })
  })

  it('says what of the rule the formula leaves to others, each with who settles it and why', async () => {
    const assist = server(() => ({
      ...migrate,
      excluded: [
        {
          rule: '同一赛事只以最高等级记入加分',
          handledBy: 'aggregation',
          reason: '属于多条申报之间的取舍',
        },
      ],
    }))
    await open(assist)
    await draftModel()
    await openPanel()
    await say('删除成果类别中的学科竞赛')
    await barIs('pending')
    const rules = page.getByTestId('formula-assistant').getByRole('group')
    await expect.element(rules.getByRole('listitem')).toBeVisible()
    await rules.getByText(/不在公式中计算的规则/).click()
    await expect.element(rules).not.toHaveAttribute('open')
    await rules.getByText(/不在公式中计算的规则/).click()
    await expect.element(rules.getByRole('listitem')).toBeVisible()
    expect(rules.getByRole('listitem').element().textContent).toBe(
      '同一赛事只以最高等级记入加分多条申报的合并属于多条申报之间的取舍',
    )
    // nothing on the page is strung together with a middle dot: not here, not in the review
    expect(document.body.textContent).not.toContain('·')
  })

  it('keeps the summary and excluded rules distinct across updates and history', async () => {
    const assist = server(() => ({
      ...migrate,
      excluded: [{ rule: '只取最高奖项', handledBy: 'aggregation', reason: '需比较多条申报' }],
    }))
    await open(assist)
    await draftModel()
    await openPanel()
    const errors = vi.spyOn(console, 'error')
    try {
      await say('删除学科竞赛')
      await barIs('pending')
      const summary = page.getByTestId('assistant-summary')
      const rules = page.getByTestId('assistant-excluded')
      await expect.element(summary).toBeVisible()
      await page.elementLocator(rules.element().querySelector('summary')!).click()
      await takeEvery()
      await barIs('ready')
      await expect.element(rules).not.toHaveAttribute('open')
      await page.getByTestId('assistant-new').click()
      await expect.element(page.getByTestId('assistant-empty')).toBeVisible()
      await pick(0)
      await expect.element(summary).toBeVisible()
      await expect.element(rules.getByRole('listitem')).toBeVisible()
      expect(errors.mock.calls.filter(([message]) => String(message).includes('same key'))).toEqual(
        [],
      )
    } finally {
      errors.mockRestore()
    }
  })

  it('shows, in the editor and here, the one candidate picked from the runs before', async () => {
    const assist = server((start) => ({
      source: start.instruction === '第一次' ? AFTER : LATER,
      examples: [{ kind: 'change', index: 0, input: MIGRATED, reason: null }],
    }))
    const base = { kind: 'editor' as const, source: BEFORE, tests: [SAMPLE], draftRevision: 3 }
    assist.seed({ intent: 'change', instruction: '第一次', base })
    assist.seed({ intent: 'change', instruction: '第二次', base })
    await open(assist)
    const model = await draftModel()
    await openPanel()
    // Only an explicit choice resumes history.
    await expect.element(page.getByTestId('assistant-empty')).toBeVisible()
    expect(page.getByTestId('assistant-asked').elements()).toHaveLength(0)
    expect(page.getByTestId('formula-review-bar').elements()).toHaveLength(0)
    await pick(0)
    await vi.waitFor(() => expect(proposedSource()).toEqual([AFTER]))
    await pick(1)
    await vi.waitFor(() => expect(proposedSource()).toEqual([LATER]))
    // the words beside it are the second run's too
    await expect.element(page.getByTestId('assistant-asked')).toHaveTextContent('第二次')
    await barIs('pending')
    await takeEvery()
    await barIs('ready')
    await page.getByTestId('formula-review-apply').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(LATER))
  })

  it('takes a candidate down when the run picked has nothing to change, and does not apply it', async () => {
    const assist = server((start) =>
      start.intent === 'check'
        ? { source: BEFORE, summary: '公式没有问题。', examples: [] }
        : {
            ...migrate,
            pending: [
              {
                kind: 'assumption',
                about: '社会实践的计分方式',
                detail: '暂按科研成果计分。',
                options: ['按科研成果计分', '按公益服务计分'],
              },
            ],
          },
    )
    const base = { kind: 'editor' as const, source: BEFORE, tests: [SAMPLE], draftRevision: 3 }
    assist.seed({ intent: 'change', instruction: '删除学科竞赛', base })
    assist.seed({ intent: 'check', base })
    await open(assist)
    const model = await draftModel()
    await openPanel()
    await pick(0)
    await vi.waitFor(() => expect(proposedSource()).toEqual([AFTER]))
    await takeEvery()
    await barIs('ready')
    // the open question is asked about before it goes in; not now
    await page.getByTestId('formula-review-apply').click()
    await page.getByRole('button', { name: '取消' }).click()
    // the check beside it now: it changed nothing, so nothing is up to apply
    await pick(1)
    await expect.element(page.getByTestId('assistant-asked')).toHaveTextContent('检查当前公式')
    await vi.waitFor(() =>
      expect(page.getByTestId('formula-review-bar').elements()).toHaveLength(0),
    )
    expect(proposedSource()).toEqual([])
    expect(model.getValue()).toBe(BEFORE)
  })

  it('keeps what it shows, and takes no decision, until the run picked is read; the last picked wins', async () => {
    const assist = server((start) => ({
      source:
        start.instruction === '第一次' ? AFTER : start.instruction === '第二次' ? LATER : LAST,
      examples: [{ kind: 'change', index: 0, input: MIGRATED, reason: null }],
    }))
    const base = { kind: 'editor' as const, source: BEFORE, tests: [SAMPLE], draftRevision: 3 }
    assist.seed({ intent: 'change', instruction: '第一次', base })
    assist.seed({ intent: 'change', instruction: '第二次', base })
    assist.seed({ intent: 'change', instruction: '第三次', base })
    await open(assist)
    await draftModel()
    await openPanel()
    await pick(0)
    await vi.waitFor(() => expect(proposedSource()).toEqual([AFTER]))
    await barIs('pending')
    // the second is slow to be read: the first stays, words and all, and takes nothing meanwhile
    const second = assist.slowly(runId(1))
    await pick(1)
    await barIs('busy')
    await expect.element(page.getByTestId('assistant-asked')).toHaveTextContent('第一次')
    expect(proposedSource()).toEqual([AFTER])
    for (const one of row('e0').getByRole('radio').elements()) expect(one).toBeDisabled()
    // the third is picked before the second answers, and answers first
    await pick(2)
    await vi.waitFor(() => expect(proposedSource()).toEqual([LAST]))
    await expect.element(page.getByTestId('assistant-asked')).toHaveTextContent('第三次')
    // the second's late answer changes nothing
    second()
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(proposedSource()).toEqual([LAST])
    await expect.element(page.getByTestId('assistant-asked')).toHaveTextContent('第三次')
    await barIs('pending')
  })

  it('goes back to what it showed when the run picked cannot be read', async () => {
    const assist = server(() => migrate)
    const base = { kind: 'editor' as const, source: BEFORE, tests: [SAMPLE], draftRevision: 3 }
    assist.seed({ intent: 'change', instruction: '第一次', base })
    assist.seed({ intent: 'change', instruction: '第二次', base })
    assist.seed({ intent: 'change', instruction: '第三次', base })
    // the second can no longer be read, whoever asks
    assist.lose(runId(1))
    await open(assist)
    const model = await draftModel()
    await openPanel()
    await pick(0)
    await vi.waitFor(() => expect(proposedSource()).toEqual([AFTER]))
    await pick(1)
    // the first is still what is shown and up, and it can still go in
    await expect.element(page.getByTestId('assistant-asked')).toHaveTextContent('第一次')
    await barIs('pending')
    await takeEvery()
    await barIs('ready')
    await page.getByTestId('formula-review-apply').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(AFTER))
  })

  it('finds what was decided about a candidate when it is picked again', async () => {
    const assist = server((start) => ({
      source: start.instruction === '第一次' ? AFTER : LATER,
      examples: [{ kind: 'change', index: 0, input: MIGRATED, reason: null }],
    }))
    const base = { kind: 'editor' as const, source: BEFORE, tests: [SAMPLE], draftRevision: 3 }
    assist.seed({ intent: 'change', instruction: '第一次', base })
    assist.seed({ intent: 'change', instruction: '第二次', base })
    await open(assist)
    await draftModel()
    await openPanel()
    await pick(0)
    await vi.waitFor(() => expect(proposedSource()).toEqual([AFTER]))
    await choose('e0', 'rejected')
    await vi.waitFor(() => expect(rowIs('e0').choice).toBe('rejected'))
    await pick(1)
    await vi.waitFor(() => expect(proposedSource()).toEqual([LATER]))
    expect(rowIs('e0').choice).toBe('pending')
    await pick(0)
    await vi.waitFor(() => expect(proposedSource()).toEqual([AFTER]))
    expect(rowIs('e0').choice).toBe('rejected')
  })

  it('does not say a candidate is in the editor when only its source is', async () => {
    const assist = server(() => ({
      source: BEFORE,
      examples: [{ kind: 'change', index: 0, expected: '3', reason: '应得调整为 3。' }],
    }))
    assist.seed({
      intent: 'change',
      instruction: '市级第三名改为 3 分',
      base: { kind: 'editor', source: BEFORE, tests: [SAMPLE], draftRevision: 3 },
    })
    await open(assist)
    await draftModel()
    await openPanel()
    await pick(0)
    await barIs('pending')
    await page.getByTestId('formula-review-discard').click()
    // the source is the editor's, the example is not: there is something to look at
    await vi.waitFor(() => expect(attribute('assistant-standing', 'data-standing')).toBe('idle'))
    await page.getByTestId('assistant-view').click()
    await barIs('pending')
  })

  it('retries a progress read without submitting the formula twice', async () => {
    const assist = server(() => migrate)
    assist.state.hold = true
    assist.state.progressLost = true
    await open(assist)
    await draftModel()
    await openPanel()
    await say('改一下编号格式')
    const retry = page.getByTestId('assistant-progress-retry')
    await expect.element(retry).toBeVisible()
    expect(page.getByTestId('assistant-send').element()).toBeDisabled()
    assist.state.progressLost = false
    assist.release()
    await retry.click()
    await barIs('pending')
    expect(assist.starts).toHaveLength(1)
  })

  it('follows a run that was still out when the page was opened, and puts its candidate up when it ends', async () => {
    const assist = server(() => migrate)
    assist.seed(
      {
        intent: 'change',
        instruction: '删除成果类别中的学科竞赛',
        base: { kind: 'editor', source: BEFORE, tests: [SAMPLE], draftRevision: 3 },
      },
      false,
    )
    await open(assist)
    await draftModel()
    await openPanel()
    await expect.element(page.getByTestId('assistant-empty')).toBeVisible()
    await pick(0)
    // still being made: nothing to read yet, and nothing more to ask meanwhile
    await expect.element(page.getByTestId('assistant-asked')).toBeVisible()
    const composer = page.getByTestId('assistant-composer')
    expect(composer.element().lastElementChild).toBe(page.getByTestId('assistant-base').element())
    await expect
      .element(composer.getByRole('textbox').first())
      .toHaveAttribute('placeholder', '正在生成建议…')
    const icons = ['assistant-privacy', 'assistant-new', 'assistant-history'].map((key) => {
      const box = page.getByTestId(key).element().querySelector('svg')!.getBoundingClientRect()
      return { width: box.width, height: box.height, center: box.top + box.height / 2 }
    })
    expect(icons[0]!.width).toBeGreaterThan(0)
    expect(icons[1]).toEqual(icons[0])
    expect(icons[2]).toEqual(icons[0])
    expect(page.getByTestId('assistant-end').elements()).toHaveLength(0)
    expect(page.getByTestId('assistant-check').element()).toBeDisabled()
    assist.release()
    await barIs('pending')
    expect(proposedSource()).toEqual([AFTER])
  })

  it('protects a run left in the background without resuming it in a new conversation', async () => {
    const assist = server(() => migrate)
    assist.state.hold = true
    await open(assist)
    await draftModel()
    await openPanel()
    await say('检查编号')
    await expect.element(page.getByTestId('assistant-asked')).toBeVisible()
    await page.getByTestId('assistant-new').click()
    await expect.element(page.getByTestId('assistant-empty')).toBeVisible()
    expect(warnsBeforeLeaving()).toBe(true)
    assist.release()
    await vi.waitFor(() => expect(warnsBeforeLeaving()).toBe(false), { timeout: 6500 })
    await expect.element(page.getByTestId('assistant-empty')).toBeVisible()
    expect(page.getByTestId('formula-review-bar').elements()).toHaveLength(0)
    await pick(0)
    await barIs('pending')
    expect(warnsBeforeLeaving()).toBe(true)
    expect(assist.starts).toHaveLength(1)
  })

  it('keeps the attached rule readable on return and protects only unfinished work', async () => {
    const assist = server(() => migrate)
    assist.state.hold = true
    await open(assist)
    await draftModel()
    await expect.element(panelButton()).toHaveAttribute('aria-selected', 'false')
    await openPanel()
    expect(warnsBeforeLeaving()).toBe(false)
    await page.getByTestId('assistant-rule').click()
    const rule = '竞赛按最高奖计分。\n同一项目仅报一次。'
    await page.getByTestId('assistant-composer').getByRole('textbox').nth(1).fill(rule)
    await vi.waitFor(() => expect(warnsBeforeLeaving()).toBe(true))
    await page.getByTestId('assistant-send').click()
    await expect.element(page.getByTestId('assistant-asked')).toBeVisible()
    expect(assist.starts[0]).toMatchObject({ intent: 'check', rule })
    expect(assist.starts[0]?.instruction).toBeUndefined()
    const attachment = page.getByTestId('assistant-rule-text')
    const readRule = async () => {
      await expect.element(attachment).not.toHaveAttribute('open')
      await page.elementLocator(attachment.element().querySelector('summary')!).click()
      await expect.element(attachment).toHaveAttribute('open')
      expect(attachment.element().lastElementChild?.textContent).toBe(rule)
    }
    await readRule()
    expect(warnsBeforeLeaving()).toBe(true)
    assist.release()
    await barIs('pending')
    expect(warnsBeforeLeaving()).toBe(true)
    await page.getByRole('tab', { name: '试运行' }).click()
    await expect.element(page.getByTestId('formula-review-try')).toBeVisible()
    expect(warnsBeforeLeaving()).toBe(true)
    await openPanel()
    await page.getByTestId('formula-review-discard').click()
    await vi.waitFor(() => expect(warnsBeforeLeaving()).toBe(false))
    await page.getByTestId('assistant-new').click()
    await expect.element(page.getByTestId('assistant-empty')).toBeVisible()
    await pick(0)
    await barIs('pending')
    await readRule()
  })

  it('sends a rule typed into a blank formula with Enter, preserving IME and multiline input', async () => {
    const assist = server(() => ({ source: AFTER }))
    await open(assist, { saves: [], tried: [] }, { ...draft, draftSourceTs: '  ', draftTests: [] })
    await expect.element(page.getByTestId('assistant-empty')).toBeVisible()
    expect(page.getByTestId('assistant-check').elements()).toHaveLength(0)
    const field = page.getByTestId('assistant-composer').getByRole('textbox').first()
    await field.fill('参加活动')
    await field.click()
    await userEvent.keyboard('{End}')
    field
      .element()
      .dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true }),
      )
    await userEvent.keyboard('{Control>}{Enter}{/Control}每次{Shift>}{Enter}{/Shift}0.2')
    expect(assist.starts).toHaveLength(0)
    await expect.element(field).toHaveValue('参加活动\n每次\n0.2')
    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() => expect(assist.starts).toHaveLength(1))
    expect(assist.starts[0]).toMatchObject({ intent: 'create', instruction: '参加活动\n每次\n0.2' })
  })

  it('keeps a long pasted rule intact without a separate instruction', async () => {
    const assist = server(() => ({ source: AFTER }))
    await open(assist, { saves: [], tried: [] }, { ...draft, draftSourceTs: '', draftTests: [] })
    await expect.element(page.getByTestId('assistant-empty')).toBeVisible()
    const rule = '参加活动加 0.2 分。\n'.repeat(180)
    await say(rule)
    await vi.waitFor(() => expect(assist.starts).toHaveLength(1))
    expect(assist.starts[0]).toMatchObject({ intent: 'create', rule })
    expect(assist.starts[0]?.instruction).toBeUndefined()
  })

  it('scrolls a long question without squeezing its answer into a partial line', async () => {
    const assist = server(() => ({
      ...migrate,
      pending: [
        {
          kind: 'assumption',
          about: '一次申报是否可包含多篇论文',
          detail: '目前按篇数乘以 0.3 累加计分。'.repeat(10),
          options: ['只填一篇', '保留篇数并设上限', '保留篇数且不设上限'],
        },
      ],
    }))
    await open(assist)
    await draftModel()
    await openPanel()
    await say('检查篇数')
    await barIs('pending')
    const note = page.getByTestId('assistant-note')
    await note.fill('每篇只计一次')
    await vi.waitFor(() => {
      const input = note.element()
      const card = page.getByTestId('assistant-question').element()
      expect(card.scrollHeight).toBeGreaterThan(card.clientHeight)
      expect(input.clientHeight).toBeGreaterThanOrEqual(34)
      expect(input.scrollHeight).toBeLessThanOrEqual(input.clientHeight + 1)
    })
  })

  it('writes a formula from the rule, shown whole where the empty editor was', async () => {
    const assist = server(() => ({
      source: AFTER,
      examples: [
        { kind: 'add', name: '科研成果', input: MIGRATED, expected: '3.25', reason: null },
      ],
    }))
    const wrote: Wrote = { saves: [], tried: [] }
    await open(assist, wrote, { ...draft, draftSourceTs: '', draftTests: [] })
    await expect.element(page.getByTestId('formula-empty-source')).toBeVisible()
    await expect.element(panelButton()).toHaveAttribute('aria-selected', 'true')
    await expect
      .element(page.getByTestId('assistant-empty').getByText('从计分规则开始', { exact: true }))
      .toBeVisible()
    expect(page.getByTestId('assistant-check').elements()).toHaveLength(0)
    // with nothing to write it from, the rule is asked for rather than a run started
    await page.getByTestId('assistant-create').click()
    expect(assist.starts).toHaveLength(0)
    const fields = page.getByTestId('assistant-composer').getByRole('textbox')
    await vi.waitFor(() => expect(fields.elements()).toHaveLength(2))
    await fields.nth(1).fill('成果按类别计分。')
    await page.getByTestId('assistant-send').click()
    await barIs('pending')
    expect(assist.starts[0]).toEqual({
      intent: 'create',
      rule: '成果按类别计分。',
      base: { kind: 'editor', source: '', tests: [], draftRevision: 3 },
    })
    await expect.element(page.getByTestId('formula-diff-viewer')).toBeVisible()
    expect(page.getByTestId('formula-empty-source').elements()).toHaveLength(0)
    await takeEvery()
    await barIs('ready')
    await page.getByTestId('formula-review-apply').click()
    const model = await draftModel()
    await vi.waitFor(() => expect(model.getValue()).toBe(AFTER))
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toMatchObject({
      draftSourceTs: AFTER,
      draftTests: [{ name: '科研成果', input: MIGRATED, expected: '3.25' }],
    })
  })

  it('does not apply a check that changed the parameters without a word', async () => {
    const assist = server(() => ({ ...migrate, examples: [], contractKept: false }))
    await open(assist)
    const model = await draftModel()
    await openPanel()
    await page.getByTestId('assistant-check').click()
    await barIs('failing')
    expect(assist.starts[0]).toMatchObject({ intent: 'check' })
    await page.getByTestId('formula-review-apply').click()
    await expect.element(page.getByTestId('confirm-accept')).toBeVisible()
    expect(model.getValue()).toBe(BEFORE)
    await page.getByTestId('confirm-accept').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(AFTER))
  })

  it('answers onto the editor once the candidate is in it', async () => {
    const asking: Scripted = {
      ...migrate,
      examples: [],
      pending: [
        {
          kind: 'ambiguity',
          about: '编号中的 X',
          detail: '按数字处理。',
          options: ['只允许数字', '也允许字母'],
        },
      ],
    }
    const assist = server((_start, index) => (index === 0 ? asking : { source: LATER }))
    await open(assist)
    const model = await draftModel()
    await openPanel()
    await say('删除成果类别中的学科竞赛')
    await barIs('failing')
    await page.getByTestId('formula-review-apply').click()
    await page.getByTestId('confirm-accept').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(AFTER))
    // what is said now is said about the editor, which holds the candidate
    expect(attribute('assistant-base', 'data-base')).toBe('editor')
    await way(1).click()
    await page.getByTestId('assistant-send').click()
    await vi.waitFor(() => expect(assist.starts).toHaveLength(2))
    expect(assist.starts[1]).toEqual({
      intent: 'change',
      replies: [{ question: `${roundId(0)}:0`, choice: '也允许字母' }],
      // the exchange goes on, from what the editor holds now
      conversation: runId(0),
      base: { kind: 'editor', source: AFTER, tests: [SAMPLE], draftRevision: 3 },
    })
  })

  it('reads on through the runs before, a page at a time', async () => {
    const assist = server(() => migrate)
    const base = { kind: 'editor' as const, source: BEFORE, tests: [SAMPLE], draftRevision: 3 }
    for (let index = 0; index < 12; index++) {
      assist.seed({ intent: 'change', instruction: `第 ${String(index)} 次`, base })
    }
    await open(assist)
    await draftModel()
    await openPanel()
    await page.getByTestId('assistant-history').click()
    const listed = () => document.querySelectorAll('[data-testid="assistant-history-run"]').length
    await vi.waitFor(() => expect(listed()).toBe(10))
    await page.getByTestId('assistant-history-more').click()
    await vi.waitFor(() => expect(listed()).toBe(12))
    expect(page.getByTestId('assistant-history-more').elements()).toHaveLength(0)
  })

  it('has no way in where the institution has not turned models on, and says why where it must confirm again', async () => {
    const off = server(() => migrate)
    off.state.availability = 'tenant-disabled'
    const first = await open(off)
    await draftModel()
    // asked, and answered that there is nothing to offer
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(panelButton().elements()).toHaveLength(0)
    expect(page.getByTestId('formula-side-head').elements()).toHaveLength(0)
    await first.unmount()

    const stale = server(() => migrate)
    stale.state.availability = 'needs-confirmation'
    await open(stale)
    await draftModel()
    await panelButton().click()
    await expect.element(page.getByTestId('assistant-unavailable')).toBeVisible()
    expect(page.getByTestId('assistant-composer').elements()).toHaveLength(0)
  })

  it('works on a phone: asked on its own tab, decided under the tabs', async () => {
    await page.viewport(390, 800)
    const assist = server(() => migrate)
    await open(assist)
    await page.getByRole('tab', { name: 'AI 助手' }).click()
    await say('删除成果类别中的学科竞赛')
    await barIs('pending')
    await expect.element(page.getByTestId('formula-review-apply')).toBeVisible()
    await userEvent.click(page.getByTestId('formula-review-see'))
    await expect.element(row('e0')).toBeVisible()
  })
})
