import FormulaEditorPage from '../src/client/FormulaEditorPage.tsx'
import { forgetLocalDraft } from '../src/client/local-draft.ts'
import { monaco } from '@qualy/plugin-assessment-formula/client/monaco-setup'
import { Effect } from 'effect'
import { lazy, useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { normalizeAtomicSchema, normalizeInputSchema } from '@qualy/value-schema'
import type { FormulaEditorChange, FormulaEditorPanelContext } from '../src/surfaces.ts'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// A neighbour's panel beside the editor: it reads what the editor holds,
// shows a proposed source against it, and puts a change in - source and
// cases together, onto what it was made from only. The author saves it as
// any edit, and the save says which change it carried and whether it was
// edited first; or takes the change back out, whole.

const FN_ID = '01a04f4b-83a1-763f-9fbc-bfa53bc98e77'
const AUTHOR = '01920000-0000-7000-8000-0000000000a1'
const SAVED = 'const saved_by_hand = 1\n'
const PROPOSED = 'const proposed_by_a_neighbour = 2\n'
const REF = 'test-round:01930000-0000-7000-8000-0000000000bb'
const SEED = [{ name: 'seed', input: { base: '1', bonus: 0 }, expected: '1' }]
const NEW_TESTS = [{ name: 'proposed', input: { base: '2', bonus: 1 }, expected: '3' }]

const contract = {
  sourceSha256: 'a'.repeat(64),
  contractSha256: 'b'.repeat(64),
  inputSchema: normalizeInputSchema({
    type: 'object',
    properties: {
      base: { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 2, title: '基础分' },
      bonus: { type: 'integer', minimum: 0, maximum: 5 },
    },
    required: ['base', 'bonus'],
    additionalProperties: false,
    'x-qualy-order': ['base', 'bonus'],
  }),
  outputSchema: normalizeAtomicSchema({
    type: 'string',
    format: 'qualy-decimal',
    'x-qualy-maxScale': 2,
  }),
}

const draft = {
  id: FN_ID,
  name: '认定分值',
  description: null,
  authorUserId: AUTHOR,
  status: 'active',
  draftRevision: 3,
  latestVersionNo: null,
  latestReleaseName: null,
  updatedAt: new Date().toISOString(),
  draftSourceTs: SAVED,
  draftTests: SEED,
}

/** what the panel last said, for the test to read */
const seen: { context: FormulaEditorPanelContext | null; answer: string | null } = {
  context: null,
  answer: null,
}

const change = (base: { source: string; tests: typeof SEED }): FormulaEditorChange => ({
  ref: REF,
  source: PROPOSED,
  tests: NEW_TESTS,
  base,
})

/** a stand-in neighbour: buttons for each way in */
function TestPanel({ context }: { context: FormulaEditorPanelContext }) {
  const [answer, setAnswer] = useState<string | null>(null)
  seen.context = context
  seen.answer = answer
  if (context.panel !== 'test/panel') return null
  return (
    <div data-testid="test-panel">
      <button type="button" onClick={() => context.preview(PROPOSED)}>
        show
      </button>
      <button
        type="button"
        onClick={() => setAnswer(context.apply(change({ source: SAVED, tests: SEED })))}
      >
        apply
      </button>
      <button
        type="button"
        onClick={() =>
          setAnswer(
            context.apply({
              ref: REF,
              source: PROPOSED,
              tests: context.current.tests,
              base: { source: context.current.source, tests: context.current.tests },
            }),
          )
        }
      >
        apply source onto current
      </button>
      <button type="button" onClick={() => context.undo()}>
        undo
      </button>
      <span data-testid="test-answer">{answer ?? ''}</span>
    </div>
  )
}

/** the proposed source's contract when it takes fewer values than the seeded example holds */
const stricter = {
  ...contract,
  inputSchema: normalizeInputSchema({
    type: 'object',
    properties: {
      base: { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 2, title: '基础分' },
      bonus: { type: 'integer', minimum: 1, maximum: 5 },
    },
    required: ['base', 'bonus'],
    additionalProperties: false,
    'x-qualy-order': ['base', 'bonus'],
  }),
}

const open = (
  wrote: { saves: unknown[] },
  preview?: () => Promise<void>,
  more: { readonly proposed?: typeof contract; readonly save?: () => Promise<void> } = {},
) => {
  let served = draft
  return renderScreen({
    client: fakeClient({
      app: {
        getManifest: {
          ...emptyManifest(),
          collections: {
            'assessment-formula/editor-panels': [{ id: 'test/panel', label: '助手', order: 10 }],
          },
          slots: { 'assessment-formula/editor-panel': [{ id: 'test/panel-content', order: 10 }] },
        },
      },
      assessmentFormula: {
        getFormulaFunction: () =>
          Effect.succeed({ function: served, versionCount: 0, copiedFrom: null }),
        updateFormulaDraft: (request: {
          payload: { draftSourceTs?: string; draftTests?: typeof SEED }
        }) => {
          wrote.saves.push(request.payload)
          served = {
            ...served,
            draftRevision: served.draftRevision + 1,
            draftSourceTs: request.payload.draftSourceTs ?? served.draftSourceTs,
            draftTests: request.payload.draftTests ?? served.draftTests,
          }
          const answered = { function: served }
          return more.save === undefined
            ? Effect.succeed(answered)
            : Effect.promise(() => more.save!().then(() => answered))
        },
        previewFormulaDraft: (request: { payload: { sourceTs: string } }) =>
          request.payload.sourceTs.endsWith(PROPOSED)
            ? Effect.promise(() =>
                (preview?.() ?? Promise.resolve()).then(() => more.proposed ?? contract),
              )
            : Effect.succeed(contract),
        evaluateFormulaDraft: () => Effect.succeed({ ...contract, cases: [] }),
        getFormulaVersion: () =>
          Effect.succeed({ version: { versionNo: 1, releaseName: null, sourceTs: '', tests: [] } }),
        listFormulaShareOptions: { nodes: [], truncated: false },
        listFormulaVersions: { items: [], total: 0, page: 1, pageSize: 50 },
        listFormulaDraftRevisions: { items: [], total: 0, page: 1, pageSize: 50 },
      },
    }),
    registry: {
      slots: {
        'assessment-formula/editor-panel': {
          'test/panel-content': lazy(() => Promise.resolve({ default: TestPanel })) as never,
        },
      },
    },
    route: `/assessment/formulas/${FN_ID}`,
    path: '/assessment/formulas/:functionId',
    children: <FormulaEditorPage />,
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

const openPanel = async () => {
  await page.getByTestId('formula-panel-test/panel').click()
  await expect.element(page.getByTestId('test-panel')).toBeVisible()
}

beforeEach(async () => {
  await forgetLocalDraft(FN_ID)
  seen.context = null
  seen.answer = null
})

describe("a neighbour's panel beside the editor", () => {
  it('reads what the editor holds, and shows a proposal against it in the editor’s place', async () => {
    await open({ saves: [] })
    await draftModel()
    await openPanel()
    expect(seen.context?.current).toEqual({ source: SAVED, tests: SEED, unreadable: 0 })
    await page.getByRole('button', { name: 'show' }).click()
    await expect.element(page.getByTestId('formula-diff-viewer')).toBeVisible()
    await page.getByRole('button', { name: '关闭对比' }).click()
    await expect.element(page.getByTestId('formula-diff-viewer')).not.toBeInTheDocument()
  })

  it('puts a change in as one edit, saves its source and cases together, and says which it was', async () => {
    const wrote = { saves: [] as unknown[] }
    await open(wrote)
    const model = await draftModel()
    await openPanel()
    await page.getByRole('button', { name: 'apply', exact: true }).click()
    await expect.element(page.getByTestId('test-answer')).toHaveTextContent('applied')
    await vi.waitFor(() => expect(model.getValue()).toBe(PROPOSED))
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toEqual({
      expectedDraftRevision: 3,
      draftSourceTs: PROPOSED,
      draftTests: NEW_TESTS,
      candidate: { ref: REF, edited: false },
    })
  })

  it('says the author edited the change when they did', async () => {
    const wrote = { saves: [] as unknown[] }
    await open(wrote)
    const model = await draftModel()
    await openPanel()
    await page.getByRole('button', { name: 'apply', exact: true }).click()
    await vi.waitFor(() => expect(model.getValue()).toBe(PROPOSED))
    model.pushEditOperations(
      [],
      [{ range: new monaco.Range(1, 1, 1, 1), text: '// mine\n' }],
      () => null,
    )
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toMatchObject({ candidate: { ref: REF, edited: true } })
  })

  it('takes the change back out whole, and saves nothing of it', async () => {
    const wrote = { saves: [] as unknown[] }
    await open(wrote)
    const model = await draftModel()
    await openPanel()
    await page.getByRole('button', { name: 'apply', exact: true }).click()
    await vi.waitFor(() => expect(model.getValue()).toBe(PROPOSED))
    await page.getByRole('button', { name: 'undo' }).click()
    await vi.waitFor(() => expect(model.getValue()).toBe(SAVED))
    await vi.waitFor(() => expect(seen.context?.current.tests).toEqual(SEED))
    expect(seen.context?.applied).toBeNull()
    await expect.element(page.getByTestId('formula-save')).toBeDisabled()
  })

  it('puts nothing in over edits made since the change was asked for', async () => {
    await open({ saves: [] })
    const model = await draftModel()
    await openPanel()
    model.pushEditOperations(
      [],
      [{ range: new monaco.Range(1, 1, 1, 1), text: '// mine\n' }],
      () => null,
    )
    await vi.waitFor(() => expect(seen.context?.current.source).toBe(`// mine\n${SAVED}`))
    await page.getByRole('button', { name: 'apply', exact: true }).click()
    await expect.element(page.getByTestId('test-answer')).toHaveTextContent('moved')
    expect(model.getValue()).toBe(`// mine\n${SAVED}`)
  })

  it("waits for the new source's contract, then saves its cases with it rather than without", async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const wrote = { saves: [] as unknown[] }
    await open(wrote, () => gate)
    const model = await draftModel()
    await openPanel()
    await page.getByRole('button', { name: 'apply', exact: true }).click()
    await vi.waitFor(() => expect(model.getValue()).toBe(PROPOSED))
    await page.getByTestId('formula-save').click()
    // nothing goes while the contract the cases are checked against is unknown
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(wrote.saves).toHaveLength(0)
    release()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toMatchObject({ draftSourceTs: PROPOSED, draftTests: NEW_TESTS })
  })

  it('drops a save that was waiting when the editor is edited meanwhile', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const wrote = { saves: [] as unknown[] }
    await open(wrote, () => gate)
    const model = await draftModel()
    await openPanel()
    await page.getByRole('button', { name: 'apply', exact: true }).click()
    await vi.waitFor(() => expect(model.getValue()).toBe(PROPOSED))
    await page.getByTestId('formula-save').click()
    // typed after the save was asked for: it was not what the press meant to save
    model.pushEditOperations(
      [],
      [{ range: new monaco.Range(1, 1, 1, 1), text: '// later\n' }],
      () => null,
    )
    await vi.waitFor(() => expect(seen.context?.current.source).toBe(`// later\n${PROPOSED}`))
    release()
    await new Promise((resolve) => setTimeout(resolve, 2_000))
    expect(wrote.saves).toHaveLength(0)
    // asked again, it saves what is there now
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toMatchObject({
      draftSourceTs: `// later\n${PROPOSED}`,
      candidate: { ref: REF, edited: true },
    })
  })

  it('asks before taking a change back out over edits made since', async () => {
    await open({ saves: [] })
    const model = await draftModel()
    await openPanel()
    await page.getByRole('button', { name: 'apply', exact: true }).click()
    await vi.waitFor(() => expect(model.getValue()).toBe(PROPOSED))
    model.pushEditOperations(
      [],
      [{ range: new monaco.Range(1, 1, 1, 1), text: '// mine\n' }],
      () => null,
    )
    await vi.waitFor(() => expect(seen.context?.current.source).toBe(`// mine\n${PROPOSED}`))
    await page.getByRole('button', { name: 'undo' }).click()
    await expect.element(page.getByRole('button', { name: '撤销并丢弃' })).toBeVisible()
    expect(model.getValue()).toBe(`// mine\n${PROPOSED}`)
    await page.getByRole('button', { name: '撤销并丢弃' }).click()
    await vi.waitFor(() => expect(model.getValue()).toBe(SAVED))
  })

  it('keeps which change the editor holds through an earlier save that lands late', async () => {
    let release = () => {}
    const slow = new Promise<void>((resolve) => {
      release = resolve
    })
    const wrote = { saves: [] as unknown[] }
    await open(wrote, undefined, { save: () => slow })
    const model = await draftModel()
    await openPanel()
    model.pushEditOperations(
      [],
      [{ range: new monaco.Range(1, 1, 1, 1), text: '// mine\n' }],
      () => null,
    )
    await vi.waitFor(() => expect(seen.context?.current.source).toBe(`// mine\n${SAVED}`))
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    // a change goes in while that save is still on its way
    await page.getByRole('button', { name: 'apply source onto current' }).click()
    await vi.waitFor(() => expect(model.getValue()).toBe(PROPOSED))
    release()
    await vi.waitFor(() => expect(page.getByTestId('formula-save').element()).not.toBeDisabled())
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(2))
    expect(wrote.saves[1]).toMatchObject({
      draftSourceTs: PROPOSED,
      candidate: { ref: REF, edited: false },
    })
  })

  it("checks a change's source against the examples it left alone, and says which no longer fit", async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const wrote = { saves: [] as unknown[] }
    await open(wrote, () => gate, { proposed: stricter })
    const model = await draftModel()
    await openPanel()
    await page.getByRole('button', { name: 'apply source onto current' }).click()
    await vi.waitFor(() => expect(model.getValue()).toBe(PROPOSED))
    await page.getByTestId('formula-save').click()
    // the examples did not change, and whether they still fit is not known yet
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(wrote.saves).toHaveLength(0)
    release()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toEqual({
      expectedDraftRevision: 3,
      draftSourceTs: PROPOSED,
      candidate: { ref: REF, edited: false },
    })
    await expect.element(page.getByText('1 条示例与当前参数不符', { exact: false })).toBeVisible()
  })
})
