import FormulaEditorPage from '../src/client/FormulaEditorPage.tsx'
import { describe, expect, it, vi } from 'vitest'
import { Effect } from 'effect'
import { normalizeAtomicSchema, normalizeInputSchema } from '@qualy/value-schema'
import { monaco } from '../src/client/monaco-setup.ts'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The authoring loop around the editor: the draft contract preview turns
// the JSON test box into a typed form, the try-run and the regression rows
// share one evaluator wire, results go stale with the code, and a save
// never holds the code hostage to broken cases.

/** this file's own formula: the browser suite shares one origin, so two
 *  files naming the same stored formula race over its kept draft and its
 *  remembered tries */
const FN_ID = '01a04f4b-83a1-763f-9fbc-bfa53bc98e05'

// the stubbed preview never compiles this; any stable text will do
const SOURCE = `// the draft buffer the page loads; the compiled truth lives server-side
`

const contract = {
  sourceSha256: 'a'.repeat(64),
  contractSha256: 'b'.repeat(64),
  inputSchema: normalizeInputSchema({
    type: 'object',
    properties: {
      level: {
        type: 'string',
        enum: ['national', 'provincial'],
        'x-qualy-enumLabels': { national: '国家级', provincial: '省级' },
        title: '赛事级别',
      },
      ordinal: { type: 'integer', minimum: 1, maximum: 10, title: '奖项序位' },
      base: {
        type: 'string',
        format: 'qualy-decimal',
        'x-qualy-maxScale': 2,
        'x-qualy-minimum': '0',
        'x-qualy-maximum': '10',
      },
    },
    required: ['base', 'level', 'ordinal'],
    additionalProperties: false,
    'x-qualy-order': ['level', 'ordinal', 'base'],
  }),
  outputSchema: normalizeAtomicSchema({
    type: 'string',
    format: 'qualy-decimal',
    'x-qualy-maxScale': 2,
  }),
}

const detail = (tests: readonly { name: string; input: unknown; expected: string }[]) => ({
  function: {
    id: FN_ID,
    name: '认定分值',
    description: null,
    ownerNodeId: 'node-1',
    status: 'active',
    draftRevision: 1,
    latestVersionNo: null,
    updatedAt: new Date().toISOString(),
    draftSourceTs: SOURCE,
    draftTests: tests,
  },
  versionCount: 0,
})

interface Wire {
  previews: unknown[]
  evaluations: {
    sourceTs: string
    cases: readonly { clientId: string; input: unknown; expected?: string }[]
  }[]
  saves: Record<string, unknown>[]
}

const screenFor = (
  tests: readonly { name: string; input: unknown; expected: string }[],
  answer: (
    cases: readonly { clientId: string; input: unknown }[],
  ) => readonly Record<string, unknown>[],
) => {
  const wire: Wire = { previews: [], evaluations: [], saves: [] }
  const client = fakeClient({
    app: { getManifest: emptyManifest() },
    assessmentFormula: {
      getFormulaFunction: detail(tests),
      listFormulaShareOptions: { nodes: [], truncated: false },
      listFormulaVersions: { items: [], total: 0, page: 1, pageSize: 50 },
      listFormulaDraftRevisions: { items: [], total: 0, page: 1, pageSize: 50 },
      getFormulaVersion: { version: { versionNo: 1, sourceTs: '', tests: [] } },
      previewFormulaDraft: (request: { payload: { sourceTs: string } }) => {
        wire.previews.push(request.payload.sourceTs)
        return Effect.succeed(contract)
      },
      evaluateFormulaDraft: (request: {
        payload: { sourceTs: string; cases: Wire['evaluations'][number]['cases'] }
      }) => {
        wire.evaluations.push(request.payload)
        return Effect.succeed({ ...contract, cases: answer(request.payload.cases) })
      },
      updateFormulaDraft: (request: { payload: Record<string, unknown> }) => {
        wire.saves.push(request.payload)
        return Effect.succeed(detail(tests))
      },
    },
  })
  const screen = renderScreen({
    client,
    route: `/assessment/formulas/${FN_ID}`,
    path: '/assessment/formulas/:functionId',
    children: <FormulaEditorPage />,
  })
  return { wire, screen }
}

/** one of a case's own actions, which live in its menu */
const chooseFromMenu = async (row: Element, words: string) => {
  ;(row.querySelector('[data-testid="formula-test-menu"]') as HTMLButtonElement).click()
  let item: HTMLElement | undefined
  await vi.waitFor(
    () => {
      // a menu closing a moment ago may still be leaving; the newest one is last
      item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
        .filter((one) => one.textContent === words)
        .at(-1)
      if (item === undefined) throw new Error(`no "${words}" in the menu yet`)
    },
    { timeout: 5_000 },
  )
  item!.click()
}

/** a case's fields, in the sheet it opens into */
const openCase = async (row: Element): Promise<HTMLInputElement> => {
  ;(row as HTMLElement).click()
  let name: HTMLInputElement | null = null
  await vi.waitFor(
    () => {
      name = document.querySelector('[data-testid="formula-case-editor"] input')
      if (name === null) throw new Error('case not open yet')
    },
    { timeout: 5_000 },
  )
  return name!
}

const waitForForm = async (screen: Awaited<ReturnType<typeof renderScreen>>) => {
  await vi.waitFor(
    () => {
      const state = screen.container
        .querySelector('[data-testid="formula-structure"]')
        ?.getAttribute('data-state')
      if (state !== 'synced') throw new Error(`structure is ${state ?? 'absent'}`)
    },
    { timeout: 15_000 },
  )
}

/**
 * A parameter's choice, which is the product's select rather than a native
 * one: the words live behind the press that opens the list.
 */
const pickChoice = async (form: Element, parameter: string, label: string) => {
  const { userEvent } = await import('vitest/browser')
  await userEvent.click(
    form.querySelector(`[data-parameter="${parameter}"] [data-slot="select-trigger"]`)!,
  )
  await vi.waitFor(() => {
    const offered = [...document.querySelectorAll('[role="option"]')].map((one) => one.textContent)
    if (!offered.includes(label))
      throw new Error(`${label} is not offered; saw ${JSON.stringify(offered)}`)
  })
  await userEvent.click(
    [...document.querySelectorAll('[role="option"]')].find((one) => one.textContent === label)!,
  )
}

describe('the formula authoring tools', () => {
  it('turns the contract preview into a typed form and runs the try-case', async () => {
    const { wire, screen } = screenFor(
      [{ name: 'seed', input: { level: 'national', ordinal: 2, base: '4' }, expected: '8' }],
      (cases) => cases.map((one) => ({ clientId: one.clientId, actual: '5' })),
    )
    const view = await screen
    try {
      await waitForForm(view)
      // the preview asked about the loaded draft buffer
      expect(wire.previews[0]).toBe(SOURCE)

      // the try form speaks the annotation words, in authored order
      const tryForm = view.container.querySelector('[data-testid="value-form-try"]')!
      expect(tryForm.textContent).toContain('赛事级别')
      const order = [...tryForm.querySelectorAll('[data-parameter]')].map((node) =>
        node.getAttribute('data-parameter'),
      )
      expect(order).toEqual(['level', 'ordinal', 'base'])

      // fill and run: the wire sees the MATERIALIZED value, typed
      await pickChoice(tryForm, 'level', '省级')
      const [ordinalInput, baseInput] = [
        ...tryForm.querySelectorAll('input:not([type="checkbox"])'),
      ] as HTMLInputElement[]
      for (const [element, value] of [
        [ordinalInput!, '3'],
        [baseInput!, '2.50'],
      ] as const) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
        setter.call(element, value)
        element.dispatchEvent(new Event('input', { bubbles: true }))
      }
      const runButton = [...view.container.querySelectorAll('button')].find(
        (button) => button.textContent === '运行',
      )!
      runButton.click()
      await vi.waitFor(
        () => {
          if (view.container.querySelector('[data-testid="formula-try-result"]') === null)
            throw new Error('no result yet')
        },
        { timeout: 10_000 },
      )
      expect(wire.evaluations[0]!.cases).toEqual([
        { clientId: 'try', input: { level: 'provincial', ordinal: 3, base: '2.5' } },
      ])
      expect(
        view.container.querySelector('[data-testid="formula-try-result"]')!.textContent,
      ).toContain('5')
    } finally {
      await view.unmount()
    }
  }, 60_000)

  it('runs the whole suite and marks rows; an illegal row blocks only the tests', async () => {
    const { wire, screen } = screenFor(
      [
        { name: 'good', input: { level: 'national', ordinal: 2, base: '4' }, expected: '8' },
        { name: 'ghost', input: { level: 'municipal', ordinal: 1, base: '1' }, expected: '1' },
      ],
      (cases) =>
        cases.map((one, index) => ({
          clientId: one.clientId,
          passed: index === 0,
          actual: index === 0 ? '8' : '2',
          expected: '8',
        })),
    )
    const view = await screen
    try {
      await waitForForm(view)
      const rows = view.container.querySelectorAll('[data-testid="formula-test-case"]')
      expect(rows.length).toBe(2)
      expect(rows[0]!.getAttribute('data-legal')).toBe('true')
      // the stored value no longer fits the contract: marked, not deleted
      expect(rows[1]!.getAttribute('data-legal')).toBe('false')

      const runAll = [...view.container.querySelectorAll('button')].find(
        (button) => button.textContent === '全部运行',
      )!
      runAll.click()
      await vi.waitFor(
        () => {
          if (view.container.querySelector('[data-testid="formula-case-result"]') === null)
            throw new Error('no case results yet')
        },
        { timeout: 10_000 },
      )
      const results = view.container.querySelectorAll('[data-testid="formula-case-result"]')
      expect(results[0]!.getAttribute('data-passed')).toBe('true')

      // a CLEAN save is a business no-op: the button is disabled and no
      // request leaves the browser
      const saveButton = [...view.container.querySelectorAll('button')].find(
        (button) => button.textContent === '保存',
      )!
      expect(saveButton.disabled).toBe(true)
      expect(wire.saves.length).toBe(0)

      // dirty the tests (rename a case) and the source; saving then patches
      // the source only - the broken case holds the tests back, and nothing
      // claims they were contract-checked
      const model = monaco.editor
        .getEditors()
        .map((editor) => editor.getModel())
        .find((one) => one?.uri.toString().endsWith('/draft/formula.ts') === true)!
      model.pushEditOperations(
        null,
        [{ range: model.getFullModelRange(), text: `${SOURCE}// edited\n` }],
        () => null,
      )
      await vi.waitFor(
        () => {
          if (saveButton.disabled) throw new Error('still clean')
        },
        { timeout: 5_000 },
      )
      const caseName = await openCase(rows[0]!)
      const nameSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      nameSetter.call(caseName, 'renamed case')
      caseName.dispatchEvent(new Event('input', { bubbles: true }))
      saveButton.click()
      await vi.waitFor(
        () => {
          if (wire.saves.length === 0) throw new Error('no save yet')
        },
        { timeout: 10_000 },
      )
      expect(wire.saves[0]).toHaveProperty('draftSourceTs')
      expect(wire.saves[0]).not.toHaveProperty('draftTests')
      expect(wire.saves[0]).not.toHaveProperty('name')
    } finally {
      await view.unmount()
    }
  }, 60_000)

  it('saves nothing of a case left half typed over, and says which one', async () => {
    const { wire, screen } = screenFor(
      [{ name: 'seed', input: { level: 'national', ordinal: 2, base: '4' }, expected: '8' }],
      (cases) => cases.map((one) => ({ clientId: one.clientId, actual: '8' })),
    )
    const view = await screen
    try {
      await waitForForm(view)
      const row = () => view.container.querySelector('[data-testid="formula-test-case"]')!
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      const type = (parameter: string, value: string) => {
        const input = document.querySelector<HTMLInputElement>(
          `[data-testid="formula-case-editor"] [data-parameter="${parameter}"] input`,
        )!
        setter.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
      const press = (words: string) =>
        [...document.querySelectorAll<HTMLButtonElement>('button')]
          .find((button) => button.textContent === words)!
          .click()
      // the required place emptied and the base moved: what is on screen makes no case yet
      await openCase(row())
      type('ordinal', '')
      type('base', '5')
      await vi.waitFor(() =>
        expect(document.querySelector('[data-testid="formula-case-unfinished"]')).not.toBeNull(),
      )
      press('完成')
      // the row says so, and saving keeps nothing of it - not the base shown, not the one before
      await vi.waitFor(() => expect(row().getAttribute('data-legal')).toBe('false'))
      press('保存')
      await vi.waitFor(() =>
        expect(view.container.querySelector('[data-testid="formula-failure"]')?.textContent).toBe(
          '示例「seed」还没填完，填好或撤销修改后再保存',
        ),
      )
      expect(wire.saves).toEqual([])
      // finished, it is saved as it is shown
      await openCase(row())
      type('ordinal', '2')
      await vi.waitFor(() =>
        expect(document.querySelector('[data-testid="formula-case-unfinished"]')).toBeNull(),
      )
      press('完成')
      press('保存')
      await vi.waitFor(() => expect(wire.saves).toHaveLength(1))
      expect(wire.saves[0]).toMatchObject({
        draftTests: [{ name: 'seed', input: { level: 'national', ordinal: 2, base: '5' } }],
      })
    } finally {
      await view.unmount()
    }
  }, 60_000)

  it('lets what was typed into a case go, back to what it was', async () => {
    const { wire, screen } = screenFor(
      [{ name: 'seed', input: { level: 'national', ordinal: 2, base: '4' }, expected: '8' }],
      (cases) => cases.map((one) => ({ clientId: one.clientId, actual: '8' })),
    )
    const view = await screen
    try {
      await waitForForm(view)
      const row = view.container.querySelector('[data-testid="formula-test-case"]')!
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      await openCase(row)
      const ordinal = () =>
        document.querySelector<HTMLInputElement>(
          '[data-testid="formula-case-editor"] [data-parameter="ordinal"] input',
        )!
      setter.call(ordinal(), '')
      ordinal().dispatchEvent(new Event('input', { bubbles: true }))
      await vi.waitFor(() =>
        expect(document.querySelector('[data-testid="formula-case-revert"]')).not.toBeNull(),
      )
      ;(document.querySelector('[data-testid="formula-case-revert"]') as HTMLButtonElement).click()
      await vi.waitFor(() => expect(ordinal().value).toBe('2'))
      expect(document.querySelector('[data-testid="formula-case-unfinished"]')).toBeNull()
      // nothing is left unsaved
      const save = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => button.textContent === '保存',
      )!
      await vi.waitFor(() => expect(save.disabled).toBe(true))
      expect(wire.saves).toEqual([])
    } finally {
      await view.unmount()
    }
  }, 60_000)

  // A case the server held back behind one that ran out of time has not
  // failed: it was never asked.
  it('marks a case held back behind an interrupted one as not run, not failed', async () => {
    const { screen } = screenFor(
      [
        { name: 'slow', input: { level: 'national', ordinal: 2, base: '4' }, expected: '8' },
        { name: 'after', input: { level: 'provincial', ordinal: 1, base: '1' }, expected: '1' },
      ],
      (cases) => [
        {
          clientId: cases[0]!.clientId,
          passed: false,
          expected: '8',
          defect: 'execution interrupted',
        },
        { clientId: cases[1]!.clientId, passed: false, expected: '1', defect: 'not-run' },
      ],
    )
    const view = await screen
    try {
      await waitForForm(view)
      const runAll = [...view.container.querySelectorAll('button')].find(
        (button) => button.textContent === '全部运行',
      )!
      runAll.click()
      await vi.waitFor(
        () => {
          if (view.container.querySelectorAll('[data-testid="formula-case-result"]').length < 2)
            throw new Error('no case results yet')
        },
        { timeout: 10_000 },
      )
      const verdicts = [
        ...view.container.querySelectorAll('[data-testid="formula-case-result"]'),
      ].map((one) => one.getAttribute('data-verdict'))
      expect(verdicts).toEqual(['failed', 'not-run'])
    } finally {
      await view.unmount()
    }
  }, 60_000)

  it('keeps results honest: edits stale them, and a stale actual cannot be adopted', async () => {
    const { screen } = screenFor(
      [{ name: 'seed', input: { level: 'national', ordinal: 2, base: '4' }, expected: '8' }],
      (cases) => cases.map((one) => ({ clientId: one.clientId, actual: '5' })),
    )
    const view = await screen
    try {
      await waitForForm(view)
      const tryForm = view.container.querySelector('[data-testid="value-form-try"]')!
      await pickChoice(tryForm, 'level', '国家级')
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      const [ordinalInput, baseInput] = [
        ...tryForm.querySelectorAll('input:not([type="checkbox"])'),
      ] as HTMLInputElement[]
      setter.call(ordinalInput!, '2')
      ordinalInput!.dispatchEvent(new Event('input', { bubbles: true }))
      setter.call(baseInput!, '4')
      baseInput!.dispatchEvent(new Event('input', { bubbles: true }))
      const runButton = [...view.container.querySelectorAll('button')].find(
        (button) => button.textContent === '运行',
      )!
      runButton.click()
      await vi.waitFor(
        () => {
          if (view.container.querySelector('[data-testid="formula-try-result"]') === null)
            throw new Error('no result yet')
        },
        { timeout: 10_000 },
      )
      // fresh: the offer to keep the case with its actual as the expectation
      expect(view.container.querySelector('[data-testid="formula-try-adopt"]')).not.toBeNull()

      // the INPUT moves; the result and the adopt offer both go stale,
      // though the code never changed
      setter.call(ordinalInput!, '9')
      ordinalInput!.dispatchEvent(new Event('input', { bubbles: true }))
      await vi.waitFor(
        () => {
          const result = view.container.querySelector('[data-testid="formula-try-result"]')
          if (result?.getAttribute('data-stale') !== 'true') throw new Error('not stale yet')
        },
        { timeout: 5_000 },
      )
      expect(view.container.querySelector('[data-testid="formula-try-adopt"]')).toBeNull()
    } finally {
      await view.unmount()
    }
  }, 60_000)

  it('keeps results with their case when a neighbour is deleted', async () => {
    const { screen } = screenFor(
      [
        { name: 'first', input: { level: 'national', ordinal: 1, base: '1' }, expected: '2' },
        { name: 'second', input: { level: 'provincial', ordinal: 2, base: '2' }, expected: '2' },
      ],
      (cases) => cases.map((one) => ({ clientId: one.clientId, passed: true, actual: '2' })),
    )
    const view = await screen
    try {
      await waitForForm(view)
      const rows = () => [...view.container.querySelectorAll('[data-testid="formula-test-case"]')]
      // run the SECOND row only
      await chooseFromMenu(rows()[1]!, '运行')
      await vi.waitFor(
        () => {
          if (rows()[1]!.querySelector('[data-testid="formula-case-result"]') === null)
            throw new Error('no result yet')
        },
        { timeout: 10_000 },
      )
      // delete the FIRST row: the survivor keeps ITS result
      await chooseFromMenu(rows()[0]!, '移除')
      await vi.waitFor(
        () => {
          if (rows().length !== 1) throw new Error('row not deleted yet')
        },
        { timeout: 5_000 },
      )
      const survivor = rows()[0]!
      expect(survivor.textContent).toContain('second')
      expect(
        survivor.querySelector('[data-testid="formula-case-result"]')?.getAttribute('data-passed'),
      ).toBe('true')
    } finally {
      await view.unmount()
    }
  }, 60_000)
})
