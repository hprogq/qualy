import FormulaEditorPage from '../src/client/FormulaEditorPage.tsx'
import { forgetLocalDraft } from '../src/client/local-draft.ts'
import { monaco } from '@qualy/plugin-assessment-formula/client/monaco-setup'
import { Effect } from 'effect'
import { lazy, useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { normalizeAtomicSchema, normalizeInputSchema } from '@qualy/value-schema'
import { validateValue } from '@qualy/value-schema/validate'
import type {
  FormulaEditorPanelContext,
  FormulaEditorProposal,
  FormulaEditorTest,
} from '../src/surfaces.ts'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// A neighbour's panel beside the editor, and a proposal of its under review.
//
// The panel reads what the editor holds and puts a proposal up. Reviewing
// is the workbench's: the proposed source against the author's in the
// editor's place, the examples as the author settles them tried again for
// whatever they chose, and one line with the two things to do with it. What
// goes into the editor is what was on screen, saved or undone as any edit.

const FN_ID = '01a04f4b-83a1-763f-9fbc-bfa53bc98e77'
const AUTHOR = '01920000-0000-7000-8000-0000000000a1'
const SAVED = 'const saved_by_hand = 1\n'
const PROPOSED = 'const proposed_by_a_neighbour = 2\n'
const OTHER = 'const another_proposal = 3\n'
const BROKEN = 'const broken = \n'
const REF = 'test-round:01930000-0000-7000-8000-0000000000bb'
const SEED = [{ name: 'seed', input: { base: '1', bonus: 0 }, expected: '1' }]
const MOVED = { name: 'seed', input: { base: '2', bonus: 1 }, expected: '3' }
const ADDED = { name: 'added', input: { base: '1', bonus: 2 }, expected: '3' }

const schemaWith = (least: number) =>
  normalizeInputSchema({
    type: 'object',
    properties: {
      base: { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 2, title: '基础分' },
      bonus: { type: 'integer', minimum: least, maximum: 5, title: '加分' },
    },
    required: ['base', 'bonus'],
    additionalProperties: false,
    'x-qualy-order': ['base', 'bonus'],
  })

const contract = {
  sourceSha256: 'a'.repeat(64),
  contractSha256: 'b'.repeat(64),
  inputSchema: schemaWith(0),
  outputSchema: normalizeAtomicSchema({
    type: 'string',
    format: 'qualy-decimal',
    'x-qualy-maxScale': 2,
  }),
}
/** the same formula once it takes no bonus below one */
const stricter = { ...contract, contractSha256: 'c'.repeat(64), inputSchema: schemaWith(1) }
/** the same formula taking a reference as well, written the way the pattern says */
const coded = (pattern: string) => ({
  ...contract,
  contractSha256: (pattern.includes('N') ? 'e' : 'd').repeat(64),
  inputSchema: normalizeInputSchema({
    type: 'object',
    properties: {
      base: { type: 'string', format: 'qualy-decimal', 'x-qualy-maxScale': 2, title: '基础分' },
      bonus: { type: 'integer', minimum: 0, maximum: 5, title: '加分' },
      code: { type: 'string', pattern, title: '编号' },
    },
    required: ['base', 'bonus', 'code'],
    additionalProperties: false,
    'x-qualy-order': ['base', 'bonus', 'code'],
  }),
})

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
  draftTests: SEED as readonly FormulaEditorTest[],
}

/** a proposal that moves the one example and adds another */
const proposal = (over: Partial<FormulaEditorProposal> = {}): FormulaEditorProposal => ({
  ref: REF,
  title: '建议',
  source: PROPOSED,
  base: { source: SAVED, tests: SEED },
  examples: [
    {
      kind: 'change',
      index: 0,
      input: MOVED.input,
      expected: MOVED.expected,
      reason: '输入已调整',
    },
    { kind: 'add', ...ADDED, reason: '边界' },
  ],
  ...over,
})

/** what the stand-in neighbour does when it is pressed, and what it last read */
const stand: {
  context: FormulaEditorPanelContext | null
  offers: boolean
  next: (context: FormulaEditorPanelContext) => FormulaEditorProposal | null
} = { context: null, offers: true, next: () => proposal() }

function TestPanel({ context }: { context: FormulaEditorPanelContext }) {
  // The slot is drawn again for the review while one is open; what the test
  // presses is this panel's own context, whichever of the two drew last.
  if (context.panel === 'test/panel') stand.context = context
  const { offer } = context
  useEffect(() => {
    offer(stand.offers)
    // said once: the editor keeps what a panel last said
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (context.panel !== 'test/panel') return null
  return (
    <div data-testid="test-panel" data-reviewing={context.reviewing?.ref ?? ''}>
      <button
        type="button"
        data-testid="test-propose"
        onClick={() => context.review(stand.next(context))}
      >
        propose
      </button>
    </div>
  )
}

/** the fake formula: an example comes to its base plus its bonus */
const sum = (input: { base?: string; bonus?: number }) =>
  String(Number(input.base ?? 0) + (input.bonus ?? 0))

interface Wrote {
  saves: unknown[]
  /** every evaluation asked for: the source, and each case's input */
  tried: { source: string; inputs: unknown[] }[]
}

const open = (
  wrote: Wrote,
  more: {
    readonly served?: typeof draft
    /** holds the contract of the proposed source back until it resolves */
    readonly preview?: () => Promise<void>
    /** the contract the proposed source compiles to */
    readonly proposed?: typeof contract
    /** the contract the saved source compiles to, where it is not the usual one */
    readonly saved?: typeof contract
    readonly save?: () => Promise<void>
  } = {},
) => {
  let served = more.served ?? draft
  const contractOf = (source: string) =>
    source.endsWith(PROPOSED) || source === OTHER
      ? (more.proposed ?? contract)
      : (more.saved ?? contract)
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
          payload: { draftSourceTs?: string; draftTests?: typeof draft.draftTests }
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
          request.payload.sourceTs === BROKEN
            ? Effect.fail(apiError('ASSESSMENT_FORMULA_TYPECHECK_FAILED', { diagnostics: [] }))
            : request.payload.sourceTs.endsWith(PROPOSED)
              ? Effect.promise(() =>
                  (more.preview?.() ?? Promise.resolve()).then(() =>
                    contractOf(request.payload.sourceTs),
                  ),
                )
              : Effect.succeed(contractOf(request.payload.sourceTs)),
        evaluateFormulaDraft: (request: {
          payload: {
            sourceTs: string
            cases: {
              clientId: string
              input: { base?: string; bonus?: number }
              expected?: string
            }[]
          }
        }) => {
          const { sourceTs, cases } = request.payload
          wrote.tried.push({ source: sourceTs, inputs: cases.map((one) => one.input) })
          if (sourceTs === BROKEN) {
            return Effect.fail(
              apiError('ASSESSMENT_FORMULA_TYPECHECK_FAILED', {
                diagnostics: [
                  { line: 1, column: 16, code: 'TS1109', message: 'Expression expected.' },
                ],
              }),
            )
          }
          // an example is tried where the contract the source compiles to takes it
          const taken = contractOf(sourceTs)
          return Effect.succeed({
            ...taken,
            cases: cases.map((one) => {
              const issues = validateValue(taken.inputSchema, one.input)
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
                    actual: sum(one.input),
                    ...(one.expected === undefined
                      ? {}
                      : { expected: one.expected, passed: sum(one.input) === one.expected }),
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

const wroteNothing = (): Wrote => ({ saves: [], tried: [] })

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

const type = (model: monaco.editor.ITextModel, text: string) =>
  model.pushEditOperations([], [{ range: new monaco.Range(1, 1, 1, 1), text }], () => null)

/** one line of the examples under review, by the key it wears */
const row = (key: string) =>
  page.elementLocator(
    document.querySelector(`[data-testid="formula-review-row"][data-key="${key}"]`)!,
  )
const rowState = (key: string) => {
  const element = document.querySelector(`[data-testid="formula-review-row"][data-key="${key}"]`)
  return {
    choice: element?.getAttribute('data-choice') ?? null,
    verdict:
      element
        ?.querySelector('[data-testid="formula-review-result"]')
        ?.getAttribute('data-verdict') ?? null,
    actual: element?.querySelector('[data-testid="formula-review-actual"]')?.textContent ?? null,
  }
}
/** one of the three ways a line is settled: accepted, rejected, or written by the author */
const choose = (key: string, choice: 'accepted' | 'rejected' | 'custom') =>
  page
    .elementLocator(
      document.querySelector(
        `[data-testid="formula-review-row"][data-key="${key}"] input[type="radio"][value="${choice}"]`,
      )!,
    )
    .click()
/** which of the three a line shows as chosen; none while it waits */
const chosen = (key: string) =>
  document.querySelector<HTMLInputElement>(
    `[data-testid="formula-review-row"][data-key="${key}"] input[type="radio"]:checked`,
  )?.value ?? null
/** the fields of the form an example is written in: its name, its parameters, what it should come to */
const fields = () => [
  ...document.querySelectorAll<HTMLInputElement>('[data-testid="formula-example-new"] input'),
]
/** what a line is said to be: what the proposal does to it, or what the author did */
const kinds = () =>
  [...document.querySelectorAll('[data-testid="formula-review-kind"]')].map((chip) =>
    chip.getAttribute('data-kind'),
  )
/** accepts everything the proposal says of the examples, at the one press the panel offers for it */
const takeEvery = () => page.getByTestId('formula-review-take-all').click()
/** what the way into the editor says it would carry */
const applyWords = () =>
  document.querySelector('[data-testid="formula-review-apply"]')?.textContent ?? null
/** whether a line says its result as what would be, rather than as what is */
const would = (key: string) =>
  document
    .querySelector(
      `[data-testid="formula-review-row"][data-key="${key}"] [data-testid="formula-review-result"]`,
    )
    ?.hasAttribute('data-would') ?? false
const bar = () => page.getByTestId('formula-review-bar')
const barState = () =>
  document.querySelector('[data-testid="formula-review-bar"]')?.getAttribute('data-state') ?? null

/** puts the stand-in's proposal up, from its panel */
const propose = async () => {
  await page.getByTestId('test-propose').click()
  await expect.element(bar()).toBeVisible()
}
/** the review, once its trial has answered */
const tried = (state: string) =>
  vi.waitFor(() => expect(barState()).toBe(state), { timeout: 5_000 })

beforeEach(async () => {
  await forgetLocalDraft(FN_ID)
  stand.context = null
  stand.offers = true
  stand.next = () => proposal()
})

afterEach(async () => {
  await page.viewport(1280, 800)
})

describe("a neighbour's panel beside the editor", () => {
  it('has a way in only once it says it has something to offer', async () => {
    stand.offers = false
    await open(wroteNothing())
    await draftModel()
    // asked out of sight: it read the editor, and nothing leads to it
    await vi.waitFor(() => expect(stand.context).not.toBeNull())
    expect(page.getByTestId('formula-panel-test/panel').elements()).toHaveLength(0)
    // the column beside the source is the try-run's alone, under its own head
    expect(page.getByTestId('formula-side-head').elements()).toHaveLength(0)
  })

  it('shares one head with the try-run, and reads what the editor holds', async () => {
    await open(wroteNothing())
    const model = await draftModel()
    await expect.element(page.getByTestId('formula-panel-test/panel')).toBeVisible()
    // one head for the column: the names in it are its tabs
    const head = page.getByTestId('formula-side-head')
    await expect.element(head).toBeVisible()
    expect(head.getByRole('tab').elements()).toHaveLength(2)
    await page.getByTestId('formula-panel-test/panel').click()
    await expect.element(page.getByTestId('test-panel')).toBeVisible()
    type(model, '// mine\n')
    await vi.waitFor(() =>
      expect(stand.context?.current).toEqual({
        source: `// mine\n${SAVED}`,
        tests: SEED,
        unreadable: 0,
        unfinished: 0,
      }),
    )
  })
})

describe('a proposal under review', () => {
  const ready = async (wrote: Wrote = wroteNothing(), more: Parameters<typeof open>[1] = {}) => {
    await open(wrote, more)
    const model = await draftModel()
    await page.getByTestId('formula-panel-test/panel').click()
    await expect.element(page.getByTestId('test-panel')).toBeVisible()
    return model
  }

  it('stands in the draft’s place, and the workbench says so everywhere', async () => {
    await ready()
    await propose()
    // the proposed source against what it was made from, where the editor was
    await expect.element(page.getByTestId('formula-diff-viewer')).toBeVisible()
    expect(page.getByTestId('formula-code-editor').elements()).toHaveLength(0)
    // the bar says whose it is where the draft's standing was, and everything
    // on it that acts on the draft stays where it is and waits
    await expect.element(page.getByTestId('formula-reviewing')).toBeVisible()
    expect(page.getByTestId('formula-standing').elements()).toHaveLength(0)
    for (const held of [
      'formula-save',
      'formula-publish-open',
      'formula-versions-open',
      'formula-more',
    ]) {
      expect(page.getByTestId(held).element()).toBeDisabled()
    }
    // A separate try-run is available for the proposal on screen.
    expect(page.getByRole('tab', { name: '试运行' }).element()).not.toBeDisabled()
    expect(
      page.getByTestId('formula-panel-test/panel').element().getAttribute('aria-selected'),
    ).toBe('true')
    // where it stands is said on the line at the foot, where the way to a publication was
    expect(page.getByTestId('formula-gate').elements()).toHaveLength(0)
    await expect.element(bar()).toMatchTextContent(/^建议/)
    // and the two things to do with it float where they are in reach of all of it, named for it
    const decisions = page.getByRole('group', { name: '建议' })
    await expect.element(decisions).toBeVisible()
    // over the foot of the whole page, in the middle of it and clear of the line
    // under it: they are about the code and the examples together
    const afloat = decisions.element().getBoundingClientRect()
    const line = bar().element().getBoundingClientRect()
    expect(Math.abs((afloat.left + afloat.right) / 2 - window.innerWidth / 2)).toBeLessThan(2)
    expect(afloat.bottom).toBeLessThanOrEqual(line.top)
    expect(line.top - afloat.bottom).toBeLessThan(40)
    await expect.element(decisions.getByTestId('formula-review-apply')).toBeVisible()
    await expect.element(decisions.getByTestId('formula-review-discard')).toBeVisible()
    // the neighbour reads the same review back
    await vi.waitFor(() => expect(stand.context?.reviewing?.ref).toBe(REF))
    // put down, the draft is back as it was
    await page.getByTestId('formula-review-discard').click()
    await expect.element(page.getByTestId('formula-code-editor')).toBeVisible()
    expect(stand.context?.reviewing).toBeNull()
    // and the bar and the line at the foot are the draft's again
    await expect.element(page.getByTestId('formula-standing')).toBeVisible()
    await expect.element(page.getByTestId('formula-gate')).toBeVisible()
    expect(page.getByTestId('formula-review-actions').elements()).toHaveLength(0)
    expect(page.getByTestId('formula-versions-open').element()).not.toBeDisabled()
    expect(page.getByTestId('formula-panel-test/panel').element()).not.toBeDisabled()
  })

  it('tries the proposed source and its fields without touching the draft or its trial', async () => {
    const wrote = wroteNothing()
    const model = await ready(wrote, { proposed: coded('^N-[0-9]+$') })
    const tryTab = page.getByRole('tab', { name: '试运行' })
    const panel = page.getByTestId('formula-panel-test/panel')
    const inputs = () => [
      ...document.querySelectorAll<HTMLInputElement>('[data-testid="value-form-try"] input'),
    ]
    const run = page.getByTestId('formula-try-run')
    const result = page.getByTestId('formula-try-result')
    await tryTab.click()
    await vi.waitFor(() => expect(inputs()).toHaveLength(2))
    await userEvent.fill(inputs()[0]!, '7')
    await userEvent.fill(inputs()[1]!, '1')
    await run.click()
    await expect.element(result.getByText('8', { exact: true })).toBeVisible()
    await panel.click()
    await propose()
    await tried('pending')
    await tryTab.click()
    await expect.element(page.getByTestId('formula-review-try')).toBeVisible()
    await vi.waitFor(() => expect(inputs()).toHaveLength(3))
    expect(inputs()[0]!.value).toBe('')
    expect(page.getByTestId('formula-try-records-open').elements()).toHaveLength(0)
    expect(page.getByTestId('formula-try-keep').elements()).toHaveLength(0)
    await userEvent.fill(inputs()[0]!, '3')
    await userEvent.fill(inputs()[1]!, '2')
    const calls = wrote.tried.length
    await run.click()
    await expect.element(run).toHaveAttribute('data-state', 'refused')
    expect(wrote.tried).toHaveLength(calls)
    await userEvent.fill(inputs()[2]!, 'N-23')
    await run.click()
    await expect.element(result.getByText('5', { exact: true })).toBeVisible()
    expect(wrote.tried.at(-1)).toEqual({
      source: PROPOSED,
      inputs: [{ base: '3', bonus: 2, code: 'N-23' }],
    })
    expect(page.getByTestId('formula-try-adopt').elements()).toHaveLength(0)
    await panel.click()
    await expect.element(page.getByTestId('test-panel')).toHaveAttribute('data-reviewing', REF)
    await tryTab.click()
    await expect.element(result.getByText('5', { exact: true })).toBeVisible()
    await userEvent.fill(inputs()[1]!, '4')
    await expect.element(result).toHaveAttribute('data-stale', 'true')
    // Refreshing this proposal's status leaves the trial where it is.
    stand.context!.review(proposal({ busy: '正在更新' }))
    await tried('busy')
    await expect.element(result).toBeVisible()
    // A different proposal gets a fresh trial, even for the same fields.
    stand.context!.review(proposal({ ref: `${REF}-other`, source: OTHER }))
    await tried('pending')
    await expect.element(panel).toHaveAttribute('aria-selected', 'true')
    await tryTab.click()
    await expect.element(page.getByTestId('formula-try-idle')).toBeVisible()
    expect(inputs().map((one) => one.value)).toEqual(['', '', ''])
    await page.getByTestId('formula-review-discard').click()
    await expect.element(result.getByText('8', { exact: true })).toBeVisible()
    expect(inputs().map((one) => one.value)).toEqual(['7', '1'])
    expect(stand.context?.current.tests).toEqual(SEED)
    expect(model.getValue()).toBe(SAVED)
    expect(wrote.saves).toHaveLength(0)
  })

  it('keeps the same review while making room for the sidebar or the example table', async () => {
    const layoutKey = 'qualy.formula-workbench.layout'
    const sizesKey = 'qualy.formula-workbench.sizes'
    const previous = localStorage.getItem(layoutKey)
    const sizes = localStorage.getItem(sizesKey)
    localStorage.removeItem(layoutKey)
    localStorage.removeItem(sizesKey)
    try {
      await page.viewport(1650, 900)
      await ready()
      await propose()
      await tried('pending')
      await choose('a0', 'accepted')
      const editor = page.getByTestId('formula-diff-viewer').element()
      const panel = page.getByTestId('test-panel').element()
      const panes = () => page.getByTestId('workbench-panes').element()
      const table = () => page.getByTestId('formula-review-examples').element()
      const check = async (layout: 'side' | 'bottom') => {
        await vi.waitFor(() => {
          expect(panes().getAttribute('data-layout')).toBe(layout)
          const space = panes().getBoundingClientRect()
          const examples = table().getBoundingClientRect()
          const side = page.getByTestId('formula-side-head').element().getBoundingClientRect()
          expect(
            Math.abs(examples.right - (layout === 'side' ? side.left : space.right)),
          ).toBeLessThan(2)
          expect(table().scrollWidth).toBeLessThanOrEqual(table().clientWidth)
          // the head's columns stand over the rows' columns: each begins where
          // its cells begin, and the choices end where their heading ends
          const head = table().firstElementChild!.children
          const first = table().querySelector('[data-testid="formula-review-row"]')!.children
          expect(head).toHaveLength(first.length)
          const edge = (node: Element, side: 'left' | 'right') => node.getBoundingClientRect()[side]
          for (let i = 0; i < head.length; i++) {
            const side = i === head.length - 1 ? 'right' : 'left'
            expect(Math.abs(edge(head[i]!, side) - edge(first[i]!, side))).toBeLessThan(1)
          }
          const actions = page
            .getByTestId('formula-review-actions')
            .element()
            .getBoundingClientRect()
          // The table extends behind the actions, all the way to the status line.
          expect(
            Math.abs(examples.bottom - bar().element().getBoundingClientRect().top),
          ).toBeLessThan(2)
          expect(examples.bottom).toBeGreaterThan(actions.bottom)
          expect(actions.right).toBeLessThan(examples.right)
          const list = table()
          list.scrollTop = list.scrollHeight
          expect(list.lastElementChild!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
            actions.top,
          )
        })
        expect(panel.isConnected && editor.isConnected).toBe(true)
        expect(rowState('a0').choice).toBe('accepted')
      }
      await check('side')
      const hidden = () => document.querySelector('[data-screen-fill-hide-navigation]') !== null
      expect(hidden()).toBe(true)
      await page.getByTestId('formula-layout').click()
      await page.getByTestId('formula-navigation').click()
      await vi.waitFor(() => expect(hidden()).toBe(false))
      await userEvent.keyboard('{Escape}')
      await check('side')
      await page.viewport(1280, 800)
      await check('bottom')
      const edge = document.querySelector<HTMLElement>(
        '[data-testid="workbench-edge"][data-size="panelHeight"]',
      )!
      const height = () => Number(edge.getAttribute('aria-valuenow'))
      const initial = Math.round(panes().clientHeight * 0.35)
      await vi.waitFor(() => expect(height()).toBe(initial))
      await page.getByRole('tab', { name: '试运行' }).click()
      await expect.element(page.getByTestId('formula-review-try')).toBeVisible()
      expect(height()).toBe(initial)
      await page.getByTestId('formula-panel-test/panel').click()
      expect(height()).toBe(initial)
      edge.focus()
      await userEvent.keyboard('{ArrowUp}')
      await vi.waitFor(() => expect(height()).toBe(initial + 16))
      const select = async (index: number) => {
        await page.getByTestId('formula-layout').click()
        await page.getByRole('menuitem').nth(index).click()
      }
      await select(1)
      await check('side')
      expect(height()).toBe(initial + 16)
      expect(localStorage.getItem(layoutKey)).toBe('side')
      await page.viewport(900, 760)
      await check('bottom')
      expect(height()).toBe(initial + 16)
      edge.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      await vi.waitFor(() => expect(height()).toBe(Math.round(panes().clientHeight * 0.35)))
      await page.viewport(1650, 900)
      await check('side')
      await select(2)
      await check('bottom')
      await select(0)
      await check('side')
    } finally {
      if (previous === null) localStorage.removeItem(layoutKey)
      else localStorage.setItem(layoutKey, previous)
      if (sizes === null) localStorage.removeItem(sizesKey)
      else localStorage.setItem(sizesKey, sizes)
    }
  })

  it('takes nothing for the author: every change waits, and nothing goes in while one does', async () => {
    await ready()
    await propose()
    await tried('pending')
    expect(rowState('e0')).toMatchObject({ choice: 'pending', verdict: 'passed', actual: '3' })
    expect(rowState('a0')).toMatchObject({ choice: 'pending', verdict: 'passed', actual: '3' })
    // that they pass is what would be if the author took them, and is said so
    expect([would('e0'), would('a0')]).toEqual([true, true])
    expect(page.getByTestId('formula-review-apply').element()).toBeDisabled()
    expect(stand.context?.reviewing?.examples).toEqual([
      { ...MOVED, index: 0, settled: false },
      { ...ADDED, index: null, settled: false },
    ])
    // none of the three is chosen for them
    expect([chosen('e0'), chosen('a0')]).toEqual([null, null])
    // The pencil sits in the option at the same scale as the label.
    const custom = row('e0').element().querySelector<HTMLInputElement>('input[value="custom"]')!
    const label = custom.labels![0]!
    const pencil = label.querySelector('svg')!.getBoundingClientRect()
    const option = custom.getBoundingClientRect()
    expect(pencil.width).toBeCloseTo(Number.parseFloat(getComputedStyle(label).fontSize))
    expect(
      Math.abs(pencil.top + pencil.height / 2 - (option.top + option.height / 2)),
    ).toBeLessThan(1)
    // why the proposal says what it says is its own words, under its own name
    await expect
      .element(row('e0').getByTestId('formula-review-note'))
      .toMatchTextContent(/^建议.*输入已调整$/)
    // accepted, it is what is
    await choose('a0', 'accepted')
    await vi.waitFor(() => expect(rowState('a0')).toMatchObject({ choice: 'accepted' }))
    await tried('pending')
    expect([would('e0'), would('a0')]).toEqual([true, false])
    expect([chosen('e0'), chosen('a0')]).toEqual([null, 'accepted'])
  })

  it('lets the author edit, remove and restore a previously accepted addition without voting again', async () => {
    await ready()
    stand.next = () =>
      proposal({ examples: [{ kind: 'add', ...ADDED, reason: null, settled: true }] })
    await propose()
    await tried('ready')
    expect(row('a0').getByRole('radio').elements()).toHaveLength(0)
    await row('a0').getByTestId('formula-review-edit').click()
    await page.getByTestId('formula-example-remove').click()
    await vi.waitFor(() => expect(rowState('a0').choice).toBe('custom'))
    await row('a0').getByTestId('formula-review-revert').click()
    await tried('ready')
    await vi.waitFor(() =>
      expect(stand.context?.reviewing?.examples.at(-1)).toEqual({
        ...ADDED,
        index: null,
        settled: true,
      }),
    )
  })

  it('tries again what the author chose, and puts exactly that into the editor', async () => {
    const wrote = wroteNothing()
    const model = await ready(wrote)
    await propose()
    await tried('pending')
    // the author keeps the example as it was, and takes the added one
    await choose('e0', 'rejected')
    await choose('a0', 'accepted')
    await tried('ready')
    // what stands on the line is what the kept example comes to, not what the proposal's came to
    expect(rowState('e0')).toMatchObject({ choice: 'rejected', verdict: 'passed', actual: '1' })
    expect(wrote.tried.at(-1)).toEqual({ source: PROPOSED, inputs: [SEED[0]!.input, ADDED.input] })
    expect(stand.context?.reviewing?.examples).toEqual([
      { ...SEED[0], index: 0, settled: true, declined: true },
      { ...ADDED, index: null, settled: true },
    ])

    await page.getByTestId('formula-review-apply').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(PROPOSED))
    await expect.element(page.getByTestId('formula-code-editor')).toBeVisible()
    expect(stand.context?.applied).toEqual({ ref: REF })
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toEqual({
      expectedDraftRevision: 3,
      draftSourceTs: PROPOSED,
      draftTests: [SEED[0], ADDED],
      candidate: { ref: REF, edited: false },
    })
  })

  it('says a kept example no longer fits where the proposed parameters do not take it', async () => {
    await ready(wroteNothing(), { proposed: stricter })
    await propose()
    await tried('pending')
    await choose('e0', 'rejected')
    await choose('a0', 'accepted')
    // nothing green is left on a line whose example was not the one tried
    await tried('failing')
    expect(rowState('e0')).toMatchObject({ choice: 'rejected', verdict: 'fix' })
    expect(rowState('e0').actual).not.toBe('3')
    // what moved in the parameters is read off the two contracts
    await page.getByRole('tab', { name: /参数变化|Parameter changes/ }).click()
    const changed = page.getByTestId('formula-review-parameters').getByRole('row').nth(1)
    await expect.element(changed).toHaveAttribute('data-parameter', 'bonus')
    await expect.element(changed).toHaveAttribute('data-change', 'changed')
  })

  it('lets the author write an example themselves where neither side is theirs', async () => {
    const wrote = wroteNothing()
    const model = await ready(wrote)
    // the proposal would move the example's bonus and say it comes to another amount
    stand.next = () =>
      proposal({
        examples: [
          { kind: 'change', index: 0, input: MOVED.input, expected: '4', reason: '加分规则调整' },
        ],
      })
    await propose()
    await tried('pending')
    // both are on show, apart: what goes in, and what should come out
    const line = document.querySelector('[data-testid="formula-review-row"][data-key="e0"]')!
    expect(kinds()).toEqual(['both'])
    expect(line.querySelectorAll('[data-change="input"]')).toHaveLength(2)
    expect(line.querySelectorAll('[data-change="expected"]')).toHaveLength(1)
    // as proposed, the example does not come to what the proposal says it should
    expect(rowState('e0')).toMatchObject({ choice: 'pending', verdict: 'failed', actual: '3' })

    // their own: the form opens on what the proposal would make of it, the name as it is
    await choose('e0', 'custom')
    await vi.waitFor(() => expect(fields()).toHaveLength(4))
    expect(fields()[0]!.readOnly).toBe(false)
    expect(fields().map((one) => one.value)).toEqual(['seed', '2', '1', '4'])
    // left without confirming, nothing is chosen
    await page.getByRole('button', { name: '取消' }).click()
    await vi.waitFor(() => expect(fields()).toHaveLength(0))
    expect(rowState('e0').choice).toBe('pending')
    // the new input kept, and what it should come to written by the author
    await choose('e0', 'custom')
    await vi.waitFor(() => expect(fields()).toHaveLength(4))
    await userEvent.fill(fields()[0]!, 'Third place')
    await userEvent.fill(fields()[3]!, '3')
    await page.getByTestId('formula-example-add-confirm').click()
    await tried('ready')
    expect(rowState('e0')).toMatchObject({ choice: 'custom', verdict: 'passed', actual: '3' })
    expect(chosen('e0')).toBe('custom')
    expect(kinds()).toEqual(['edited'])
    expect(wrote.tried.at(-1)).toEqual({ source: PROPOSED, inputs: [MOVED.input] })
    // it is their word on the example, not something they turned down
    expect(stand.context?.reviewing?.examples).toEqual([
      { ...MOVED, name: 'Third place', expected: '3', index: 0, settled: true },
    ])

    // another choice does not lose what they wrote: chosen again, it is there
    await choose('e0', 'rejected')
    await vi.waitFor(() => expect(rowState('e0').choice).toBe('rejected'))
    await choose('e0', 'custom')
    await vi.waitFor(() => expect(rowState('e0').choice).toBe('custom'))
    expect(fields()).toHaveLength(0)
    // a second press on the same choice edits it again
    await choose('e0', 'custom')
    await vi.waitFor(() =>
      expect(fields().map((one) => one.value)).toEqual(['Third place', '2', '1', '3']),
    )
    await page.getByRole('button', { name: '取消' }).click()

    await tried('ready')
    await page.getByTestId('formula-review-apply').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(PROPOSED))
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toMatchObject({
      draftTests: [{ ...MOVED, name: 'Third place', expected: '3' }],
    })
  })

  it('names a change that only rewrites text to fit the parameters, and accepts or rejects all of them at one press', async () => {
    const wrote = wroteNothing()
    const first = { name: 'first', input: { base: '1', bonus: 0, code: 'A-1' }, expected: '1' }
    const second = { name: 'second', input: { base: '2', bonus: 0, code: 'A-2' }, expected: '2' }
    const third = { name: 'third', input: { base: '3', bonus: 0, code: 'A-3' }, expected: '3' }
    const tests = [first, second, third]
    await open(wrote, {
      served: { ...draft, draftTests: tests },
      saved: coded('^A-[0-9]$'),
      proposed: coded('^N-[0-9]{2}$'),
    })
    const model = await draftModel()
    await page.getByTestId('formula-panel-test/panel').click()
    stand.next = () =>
      proposal({
        base: { source: SAVED, tests },
        examples: [
          // the reference rewritten the way the pattern now says, and nothing else
          { kind: 'change', index: 0, input: { ...first.input, code: 'N-01' }, reason: null },
          { kind: 'change', index: 1, input: { ...second.input, code: 'N-02' }, reason: null },
          // rewritten too, and given another bonus while at it
          {
            kind: 'change',
            index: 2,
            input: { ...third.input, code: 'N-03', bonus: 1 },
            expected: '4',
            reason: null,
          },
        ],
      })
    await propose()
    await tried('pending')
    // a line says which it is: only the format, or something about what the example means
    expect(kinds()).toEqual(['format', 'format', 'both'])
    const choices = () => ['e0', 'e1', 'e2'].map((key) => rowState(key).choice)

    const words = (testId: string) => page.getByTestId(testId).element().textContent
    // with nothing decided, the presses are for all of it
    expect([words('formula-review-take-all'), words('formula-review-leave-all')]).toEqual([
      '全部接受',
      '全部拒绝',
    ])
    // what the author wrote themselves is decided: the presses are for the rest, and leave it
    await choose('e2', 'custom')
    await vi.waitFor(() => expect(fields()).toHaveLength(5))
    await userEvent.fill(fields()[2]!, '0')
    await userEvent.fill(fields()[4]!, '3')
    await page.getByTestId('formula-example-add-confirm').click()
    await vi.waitFor(() => expect(choices()).toEqual(['pending', 'pending', 'custom']))
    expect([words('formula-review-take-all'), words('formula-review-leave-all')]).toEqual([
      '接受其余（2）',
      '拒绝其余（2）',
    ])
    await page.getByTestId('formula-review-leave-all').click()
    await vi.waitFor(() => expect(choices()).toEqual(['rejected', 'rejected', 'custom']))
    // A different set of examples needs new results, not a new parameter comparison.
    expect(rowState('e0').verdict).toBe('working')
    expect(kinds()).toEqual(['format', 'format', 'edited'])
    // nothing waits: neither press has anything left to take
    expect(page.getByTestId('formula-review-take-all').element()).toBeDisabled()
    expect(page.getByTestId('formula-review-leave-all').element()).toBeDisabled()
    // a line decided by itself is changed by itself
    await choose('e0', 'accepted')
    await choose('e1', 'accepted')
    await vi.waitFor(() => expect(choices()).toEqual(['accepted', 'accepted', 'custom']))
    await tried('ready')
    await page.getByTestId('formula-review-apply').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(PROPOSED))
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toMatchObject({
      draftTests: [
        { ...first, input: { ...first.input, code: 'N-01' } },
        { ...second, input: { ...second.input, code: 'N-02' } },
        { ...third, input: { ...third.input, code: 'N-03' } },
      ],
    })
  })

  it('says on the way into the editor what it would carry, and closes it where that is nothing', async () => {
    const model = await ready()
    await propose()
    await tried('pending')
    // it comes with changes to the examples, so both are headed for the editor
    expect(applyWords()).toBe('应用代码和示例')
    // every one of them rejected, only the code is
    await page.getByTestId('formula-review-leave-all').click()
    await vi.waitFor(() => expect(applyWords()).toBe('应用代码'))
    await choose('a0', 'accepted')
    await vi.waitFor(() => expect(applyWords()).toBe('应用代码和示例'))
    await page.getByTestId('formula-review-discard').click()

    // a proposal that leaves the source as it is and only moves an example
    stand.next = () =>
      proposal({
        ref: `${REF}-examples`,
        source: SAVED,
        examples: [{ kind: 'change', index: 0, expected: '2', reason: null }],
      })
    await propose()
    await tried('pending')
    expect(applyWords()).toBe('应用示例')
    await choose('e0', 'accepted')
    await tried('failing')
    expect(applyWords()).toBe('应用示例')
    // rejected, there is nothing left of it to put in
    await choose('e0', 'rejected')
    await tried('nothing')
    expect(page.getByTestId('formula-review-apply').element()).toBeDisabled()
    expect(model.getValue()).toBe(SAVED)
  })

  it('takes an example out of the set when the author removes it in place of either side', async () => {
    const wrote = wroteNothing()
    const model = await ready(wrote)
    await propose()
    await tried('pending')
    // the form an example is written in also offers to take it out
    await choose('e0', 'custom')
    await page.getByTestId('formula-example-remove').click()
    await vi.waitFor(() =>
      expect(rowState('e0')).toMatchObject({ choice: 'custom', verdict: 'removed' }),
    )
    expect(kinds()).toEqual(['dropped', 'add'])
    // an example the proposal would add is not theirs to take out: it is rejected, or not
    await choose('a0', 'custom')
    await vi.waitFor(() => expect(fields()).toHaveLength(4))
    expect(page.getByTestId('formula-example-remove').elements()).toHaveLength(0)
    await page.getByRole('button', { name: '取消' }).click()
    await choose('a0', 'accepted')
    await tried('ready')
    expect(wrote.tried.at(-1)!.inputs).toEqual([ADDED.input])
    await page.getByTestId('formula-review-apply').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(PROPOSED))
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toMatchObject({ draftTests: [ADDED] })
  })

  it('leaves an example the proposal does not touch to its author, to rewrite or take out', async () => {
    const wrote = wroteNothing()
    const other = { name: 'other', input: { base: '2', bonus: 0 }, expected: '2' }
    const tests = [...SEED, other]
    await open(wrote, { served: { ...draft, draftTests: tests } })
    const model = await draftModel()
    await page.getByTestId('formula-panel-test/panel').click()
    stand.next = () => proposal({ base: { source: SAVED, tests }, examples: [] })
    await propose()
    await tried('ready')
    // untouched and passing, they stay out of the way until asked for
    expect(document.querySelectorAll('[data-testid="formula-review-row"]')).toHaveLength(0)
    await page.getByTestId('formula-review-untouched').getByRole('button').click()
    await vi.waitFor(() =>
      expect(document.querySelectorAll('[data-testid="formula-review-row"]')).toHaveLength(2),
    )
    // nothing is proposed for them, so there is nothing to accept or reject
    expect(
      document.querySelectorAll('[data-testid="formula-review-row"] input[type="radio"]'),
    ).toHaveLength(0)
    expect(page.getByTestId('formula-review-take-all').elements()).toHaveLength(0)

    // rewritten as in the editor
    await row('e0').getByTestId('formula-review-edit').click()
    await vi.waitFor(() =>
      expect(fields().map((one) => one.value)).toEqual(['seed', '1', '0', '1']),
    )
    await userEvent.fill(fields()[2]!, '2')
    await userEvent.fill(fields()[3]!, '3')
    await page.getByTestId('formula-example-add-confirm').click()
    await vi.waitFor(() => expect(rowState('e0').choice).toBe('custom'))
    // and taken out
    await row('e1').getByTestId('formula-review-drop').click()
    await vi.waitFor(() => expect(kinds()).toEqual(['edited', 'dropped']))
    await tried('ready')
    expect(wrote.tried.at(-1)!.inputs).toEqual([{ base: '1', bonus: 2 }])
    // either is let go of, and the example is as it was
    await row('e1').getByTestId('formula-review-revert').click()
    await vi.waitFor(() => expect(kinds()).toEqual(['edited']))

    await tried('ready')
    await page.getByTestId('formula-review-apply').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(PROPOSED))
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toMatchObject({
      draftTests: [{ name: 'seed', input: { base: '1', bonus: 2 }, expected: '3' }, other],
    })
  })

  it('shows, tries and applies one proposal: the one put up last', async () => {
    const model = await ready()
    await propose()
    await tried('pending')
    stand.next = () => proposal({ ref: `${REF}-b`, source: OTHER, examples: [] })
    await propose()
    await vi.waitFor(() => expect(stand.context?.reviewing?.ref).toBe(`${REF}-b`))
    await tried('ready')
    // the source on screen is the second proposal's, and so is what goes in
    await vi.waitFor(() =>
      expect(
        monaco.editor
          .getModels()
          .filter((one) => one.uri.toString().endsWith('/modified.ts'))
          .map((one) => one.getValue()),
      ).toEqual([OTHER]),
    )
    await page.getByTestId('formula-review-apply').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(OTHER))
    expect(stand.context?.applied).toEqual({ ref: `${REF}-b` })
  })

  it('shows a formula written from nothing where the empty editor offered how to begin', async () => {
    const wrote = wroteNothing()
    await open(wrote, { served: { ...draft, draftSourceTs: '', draftTests: [] } })
    await expect.element(page.getByTestId('formula-empty-source')).toBeVisible()
    stand.next = () =>
      proposal({
        base: { source: '', tests: [] },
        examples: [{ kind: 'add', ...ADDED, reason: null }],
      })
    await page.getByTestId('formula-panel-test/panel').click()
    await propose()
    await expect.element(page.getByTestId('formula-diff-viewer')).toBeVisible()
    expect(page.getByTestId('formula-empty-source').elements()).toHaveLength(0)
    await tried('pending')
    await takeEvery()
    await tried('ready')
    await page.getByTestId('formula-review-apply').click()
    const model = await draftModel()
    await vi.waitFor(() => expect(model.getValue()).toBe(PROPOSED))
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toMatchObject({ draftSourceTs: PROPOSED, draftTests: [ADDED] })
  })

  it('does not offer to apply a proposal that does not compile, and leads to why', async () => {
    await ready()
    stand.next = () => proposal({ source: BROKEN, examples: [] })
    await propose()
    await tried('refused')
    expect(page.getByTestId('formula-review-apply').element()).toBeDisabled()
    await page.getByRole('tab', { name: '试运行' }).click()
    await expect
      .element(page.getByTestId('formula-try-pending'))
      .toHaveAttribute('data-state', 'refused')
    expect(page.getByTestId('formula-try-run').element()).toBeDisabled()
    expect(page.getByTestId('value-form-try').elements()).toHaveLength(0)
    await bar().getByRole('button').first().click()
    await expect.element(page.getByTestId('formula-review-refused')).toBeVisible()
  })

  it('takes no choice while the neighbour makes the proposal again, and keeps what was chosen', async () => {
    await ready()
    await propose()
    await tried('pending')
    await choose('a0', 'accepted')
    await vi.waitFor(() => expect(rowState('a0').choice).toBe('accepted'))
    stand.next = () => proposal({ busy: '正在更新' })
    await page.getByTestId('test-propose').click()
    await tried('busy')
    for (const way of row('e0').getByRole('radio').elements()) expect(way).toBeDisabled()
    expect(page.getByTestId('formula-review-take-all').element()).toBeDisabled()
    expect(page.getByTestId('formula-review-apply').element()).toBeDisabled()
    // the same proposal put up again: what the author chose is still chosen
    stand.next = () => proposal()
    await page.getByTestId('test-propose').click()
    await tried('pending')
    expect(rowState('a0').choice).toBe('accepted')
  })

  it('holds only application while a reply is pending, even during confirmation', async () => {
    const model = await ready()
    const cautions = ['参数有变化']
    const held = proposal({ applyHeld: 'Unsent reply', cautions })
    stand.next = () => held
    await propose()
    await tried('held')
    await expect.element(bar()).toHaveTextContent('建议Unsent reply')
    await takeEvery()
    await vi.waitFor(() => expect(rowState('e0').choice).toBe('accepted'))
    expect(page.getByTestId('formula-review-apply').element()).toBeDisabled()
    stand.context!.review(proposal({ cautions }))
    await tried('ready')
    await page.getByTestId('formula-review-apply').click()
    await expect.element(page.getByTestId('confirm-accept')).toBeVisible()
    stand.context!.review(held)
    await tried('held')
    await page.getByTestId('confirm-accept').click()
    await vi.waitFor(() => expect(page.getByTestId('confirm-accept').elements()).toHaveLength(0))
    expect(model.getValue()).toBe(SAVED)
    expect(rowState('e0').choice).toBe('accepted')
  })

  it('does not go in over what the author wrote after it was asked for', async () => {
    const model = await ready()
    // the proposal is made from the saved draft, and the author has typed since
    type(model, '// mine\n')
    await vi.waitFor(() => expect(stand.context?.current.source).toBe(`// mine\n${SAVED}`))
    await propose()
    await tried('moved')
    expect(stand.context?.reviewing?.moved).toBe(true)
    // whatever is decided about its examples, it cannot be applied
    await takeEvery()
    await vi.waitFor(() => expect(rowState('a0').choice).toBe('accepted'))
    expect(barState()).toBe('moved')
    expect(page.getByTestId('formula-review-apply').element()).toBeDisabled()
    // put down, the editor holds what the author wrote
    await page.getByTestId('formula-review-discard').click()
    await expect.element(page.getByTestId('formula-code-editor')).toBeVisible()
    expect(model.getValue()).toBe(`// mine\n${SAVED}`)
  })

  it('asks the author to agree to what the neighbour cautions about', async () => {
    const model = await ready()
    stand.next = () => proposal({ examples: [], cautions: ['参数有变化'] })
    await propose()
    await tried('ready')
    await page.getByTestId('formula-review-apply').click()
    await expect.element(page.getByTestId('confirm-accept')).toBeVisible()
    expect(model.getValue()).toBe(SAVED)
    await page.getByTestId('confirm-dismiss').click()
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(model.getValue()).toBe(SAVED)
    await expect.element(bar()).toBeVisible()
  })

  it('puts nothing in when what is up changed while its question was being answered', async () => {
    const model = await ready()
    stand.next = () => proposal({ examples: [], cautions: ['参数有变化'] })
    await propose()
    await tried('ready')
    await page.getByTestId('formula-review-apply').click()
    await expect.element(page.getByTestId('confirm-accept')).toBeVisible()
    // meanwhile the neighbour puts another proposal up in its place
    stand.context!.review(proposal({ ref: `${REF}-other`, examples: [], source: SAVED }))
    await page.getByTestId('confirm-accept').click()
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(model.getValue()).toBe(SAVED)
  })

  it('finds what was decided about a proposal when it is put up again after another', async () => {
    await ready()
    await propose()
    await tried('pending')
    await choose('e0', 'rejected')
    await vi.waitFor(() => expect(rowState('e0').choice).toBe('rejected'))
    stand.context!.review(proposal({ ref: `${REF}-other` }))
    await vi.waitFor(() => expect(rowState('e0').choice).toBe('pending'))
    stand.context!.review(proposal())
    await vi.waitFor(() => expect(rowState('e0').choice).toBe('rejected'))
  })

  it('holds a save while a proposal is up in the draft’s place', async () => {
    const wrote = wroteNothing()
    const model = await ready(wrote)
    type(model, '// mine\n')
    await vi.waitFor(() => expect(stand.context?.current.source).toBe(`// mine\n${SAVED}`))
    await propose()
    await userEvent.keyboard('{Control>}s{/Control}')
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(wrote.saves).toHaveLength(0)
    // put down, the same press saves the author's own edit
    await page.getByTestId('formula-review-discard').click()
    await userEvent.keyboard('{Control>}s{/Control}')
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toEqual({ expectedDraftRevision: 3, draftSourceTs: `// mine\n${SAVED}` })
  })

  it('stands on a phone as tabs, with the two decisions under them', async () => {
    await page.viewport(390, 800)
    await open(wroteNothing())
    // a phone has the panel among its tabs, by the name its plugin gave it
    await page.getByRole('tab', { name: '助手' }).click()
    await propose()
    await tried('pending')
    // the two decisions stand at the foot, where saving and publishing stand otherwise
    await expect.element(page.getByTestId('formula-review-apply')).toBeVisible()
    await expect.element(page.getByTestId('formula-review-discard')).toBeVisible()
    const equalWidths = () => {
      const discard = page.getByTestId('formula-review-discard').element().getBoundingClientRect()
      const apply = page.getByTestId('formula-review-apply').element().getBoundingClientRect()
      expect(Math.abs(discard.width - apply.width)).toBeLessThan(1)
    }
    expect(page.getByTestId('formula-review-apply').element()).toBeDisabled()
    equalWidths()
    expect(page.getByTestId('formula-review-actions').elements()).toHaveLength(0)
    expect(page.getByTestId('formula-save').elements()).toHaveLength(0)
    // A phone can also try the proposed source before applying it.
    expect(
      page
        .getByRole('tab')
        .elements()
        .map((tab) => tab.getAttribute('aria-selected')),
    ).toHaveLength(6)
    await page.getByRole('tab', { name: '试运行' }).click()
    await expect.element(page.getByTestId('formula-review-try')).toBeVisible()
    await expect.element(page.getByTestId('value-form-try')).toBeVisible()
    expect(page.getByTestId('formula-try-run').element()).not.toBeDisabled()
    await page.getByRole('tab', { name: '助手' }).click()
    await expect.element(page.getByTestId('test-panel')).toHaveAttribute('data-reviewing', REF)
    // the line over them leads to what waits, until that is what the phone shows
    await bar().getByTestId('formula-review-see').click()
    await expect.element(row('e0')).toBeVisible()
    expect(page.getByTestId('formula-review-see').elements()).toHaveLength(0)
    await takeEvery()
    await tried('ready')
    expect(page.getByTestId('formula-review-apply').element()).not.toBeDisabled()
    equalWidths()
  })
})

describe('a proposal put into the editor', () => {
  /** applies the stand-in's proposal as it is proposed */
  const applied = async (wrote: Wrote, more: Parameters<typeof open>[1] = {}) => {
    await open(wrote, more)
    const model = await draftModel()
    await page.getByTestId('formula-panel-test/panel').click()
    await propose()
    await vi.waitFor(() => expect(['pending', 'ready', 'failing']).toContain(barState()), {
      timeout: 5_000,
    })
    if (barState() === 'pending') await takeEvery()
    await vi.waitFor(() => expect(['ready', 'failing']).toContain(barState()))
    await page.getByTestId('formula-review-apply').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(PROPOSED))
    return model
  }

  it('says the author edited it when they did', async () => {
    const wrote = wroteNothing()
    const model = await applied(wrote)
    type(model, '// mine\n')
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toMatchObject({ candidate: { ref: REF, edited: true } })
  })

  it('says why it is not saved with its examples once its source is emptied, instead of waiting', async () => {
    const wrote = wroteNothing()
    const model = await applied(wrote)
    model.setValue('')
    await vi.waitFor(() => expect(stand.context?.current.source).toBe(''))
    await page.getByTestId('formula-save').click()
    await expect
      .element(page.getByTestId('formula-failure'))
      .toHaveTextContent('代码为空，不能连同应用的示例一起保存。请补上代码，或撤销这次应用')
    expect(wrote.saves).toEqual([])
  })

  it('takes the second of two back out to the first, and saves the first as what it carries', async () => {
    const wrote = wroteNothing()
    const model = await applied(wrote)
    // a second, made from what the first left in the editor
    stand.next = () =>
      proposal({
        ref: `${REF}-second`,
        source: OTHER,
        base: { source: PROPOSED, tests: [MOVED, ADDED] },
        examples: [],
      })
    await propose()
    await tried('ready')
    await page.getByTestId('formula-review-apply').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(OTHER))
    await expect
      .element(page.getByTestId('formula-applied'))
      .toHaveAttribute('data-ref', `${REF}-second`)
    await page.getByTestId('formula-applied-undo').click()
    // the first is the editor's again, and still its to save
    await vi.waitFor(() => expect(model.getValue()).toBe(PROPOSED))
    await expect.element(page.getByTestId('formula-applied')).toHaveAttribute('data-ref', REF)
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toMatchObject({ candidate: { ref: REF, edited: false } })
  })

  it('says the first was edited when the author wrote on it before the second went in', async () => {
    const wrote = wroteNothing()
    const model = await applied(wrote)
    type(model, '// mine\n')
    await vi.waitFor(() => expect(stand.context?.current.source).toBe(`// mine\n${PROPOSED}`))
    stand.next = () =>
      proposal({
        ref: `${REF}-second`,
        source: OTHER,
        base: { source: `// mine\n${PROPOSED}`, tests: [MOVED, ADDED] },
        examples: [],
      })
    await propose()
    await tried('ready')
    await page.getByTestId('formula-review-apply').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(OTHER))
    await page.getByTestId('formula-applied-undo').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(`// mine\n${PROPOSED}`))
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toMatchObject({ candidate: { ref: REF, edited: true } })
  })

  it('is taken back out whole, and saves nothing of it', async () => {
    const wrote = wroteNothing()
    const model = await applied(wrote)
    await expect.element(page.getByTestId('formula-applied')).toHaveAttribute('data-ref', REF)
    await page.getByTestId('formula-applied-undo').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(SAVED))
    await vi.waitFor(() => expect(stand.context?.current.tests).toEqual(SEED))
    expect(stand.context?.applied).toBeNull()
    await expect.element(page.getByTestId('formula-save')).toBeDisabled()
  })

  it('asks before it is taken back out over edits made since', async () => {
    const model = await applied(wroteNothing())
    type(model, '// mine\n')
    await vi.waitFor(() => expect(stand.context?.current.source).toBe(`// mine\n${PROPOSED}`))
    await page.getByTestId('formula-applied-undo').click()
    await expect.element(page.getByTestId('confirm-accept')).toBeVisible()
    expect(model.getValue()).toBe(`// mine\n${PROPOSED}`)
    await page.getByTestId('confirm-accept').click()
    await vi.waitFor(() => expect(model.getValue()).toBe(SAVED))
  })

  it("waits for its source's contract, then saves its examples with it rather than without", async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const wrote = wroteNothing()
    await applied(wrote, { preview: () => gate })
    await page.getByTestId('formula-save').click()
    // nothing goes while the contract the examples are checked against is unknown
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(wrote.saves).toHaveLength(0)
    release()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    expect(wrote.saves[0]).toMatchObject({ draftSourceTs: PROPOSED, draftTests: [MOVED, ADDED] })
  })

  it('drops a save that was waiting when the editor is edited meanwhile', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const wrote = wroteNothing()
    const model = await applied(wrote, { preview: () => gate })
    await page.getByTestId('formula-save').click()
    // typed after the save was asked for: it was not what the press meant to save
    type(model, '// later\n')
    await vi.waitFor(() => expect(stand.context?.current.source).toBe(`// later\n${PROPOSED}`))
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

  it('stays the editor’s through an earlier save that lands late', async () => {
    let release = () => {}
    const slow = new Promise<void>((resolve) => {
      release = resolve
    })
    const wrote = wroteNothing()
    await open(wrote, { save: () => slow })
    const model = await draftModel()
    await page.getByTestId('formula-panel-test/panel').click()
    type(model, '// mine\n')
    await vi.waitFor(() => expect(stand.context?.current.source).toBe(`// mine\n${SAVED}`))
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    // a proposal made from what the editor holds goes in while that save is on its way
    stand.next = (context) =>
      proposal({
        base: { source: context.current.source, tests: context.current.tests },
        examples: [],
      })
    await propose()
    await tried('ready')
    await page.getByTestId('formula-review-apply').click()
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

  it('is saved with a word on the examples it left alone that no longer fit', async () => {
    const wrote = wroteNothing()
    stand.next = () => proposal({ examples: [] })
    await applied(wrote, { proposed: stricter })
    await page.getByTestId('formula-save').click()
    await vi.waitFor(() => expect(wrote.saves).toHaveLength(1))
    // the examples did not change, so only the source travels
    expect(wrote.saves[0]).toEqual({
      expectedDraftRevision: 3,
      draftSourceTs: PROPOSED,
      candidate: { ref: REF, edited: false },
    })
    // and the one that no longer fits is said on its own line, as any example is
    await vi.waitFor(() =>
      expect(
        document.querySelector('[data-testid="formula-test-case"]')?.getAttribute('data-legal'),
      ).toBe('false'),
    )
  })
})
