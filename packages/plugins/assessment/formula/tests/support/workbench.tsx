import { useQueryClient } from '@tanstack/react-query'
import { Effect } from 'effect'
import type { ReactNode } from 'react'
import { expect, vi } from 'vitest'
import { page } from 'vitest/browser'
import { monaco } from '../../src/client/code/monaco-setup.ts'
import FormulaEditorPage from '../../src/client/FormulaEditorPage.tsx'
import { emptyManifest, fakeClient, renderScreen } from './screen.tsx'
import type { FormulaServer } from './server.tsx'

// The page of one formula, over a server of `formulaServer`.

/** what the assistant does once it has written something: the page reads again */
function Reread() {
  const cache = useQueryClient()
  return (
    <button
      type="button"
      hidden
      data-testid="reread"
      onClick={() => void cache.invalidateQueries()}
    />
  )
}
export const reread = () => document.querySelector<HTMLElement>('[data-testid="reread"]')!.click()

export const openFormula = (
  server: FormulaServer,
  {
    at = '',
    slots = {},
    beside,
  }: {
    /** the state of it the address names, such as `?view=release-1` */
    readonly at?: string
    readonly slots?: Record<string, Record<string, unknown>>
    readonly beside?: ReactNode
  } = {},
) =>
  renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [
              { id: 'assessment-formula/list', path: '/assessment/formulas' },
              {
                id: 'assessment-formula/editor',
                path: '/assessment/formulas/:functionId',
                object: { type: 'formula', param: 'functionId' },
              },
            ].map((one) => ({ ...one, layout: 'admin' })),
            slots: Object.fromEntries(
              Object.entries(slots).map(([slot, contributions]) => [
                slot,
                Object.keys(contributions).map((id, order) => ({ id, order })),
              ]),
            ),
          }),
      },
      assessmentFormula: server.client,
    }),
    registry: { slots: slots as never },
    route: `/assessment/formulas/${server.id}${at}`,
    routes: [
      {
        path: '/assessment/formulas/:functionId',
        // the host supplies a full-height flex column in the application
        element: (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
            <Reread />
            {beside}
            <FormulaEditorPage />
          </div>
        ),
      },
      { path: '/assessment/formulas', element: <div data-testid="formula-list-page" /> },
    ],
  })

/** the model the page's draft editor draws, once it is drawn */
export const draftModel = (): Promise<monaco.editor.ITextModel> =>
  vi.waitFor(
    () => {
      const found = monaco.editor
        .getEditors()
        .map((editor) => editor.getModel())
        .find((model) => model?.uri.path.endsWith('/draft') === true)
      if (found === null || found === undefined) throw new Error('no draft editor yet')
      return found
    },
    { timeout: 10_000 },
  )

/** types at the start of the text the way the editor does: as one edit that can be undone */
export const typeInto = (model: monaco.editor.ITextModel, text: string) => {
  model.pushStackElement()
  model.pushEditOperations([], [{ range: new monaco.Range(1, 1, 1, 1), text }], () => null)
  model.pushStackElement()
}

export const isDrawn = (model: monaco.editor.ITextModel) =>
  monaco.editor.getEditors().some((editor) => editor.getModel() === model)

/** how the formula stands, as the line over the work says it */
export const says = (words: string) =>
  expect.element(page.getByTestId('formula-verdict')).toMatchTextContent(words)

/** to a part of the formula, by the rail beside it */
export const goTo = (part: 'code' | 'examples' | 'versions' | 'parameters' | 'proposal') =>
  page.getByTestId(`rail-${part}`).click()

/** a table of examples or of parameters, by the place a cell has in it */
export const tableOf = (row: string) => {
  const rows = () => page.getByTestId(row).elements() as readonly HTMLElement[]
  const cell = (at: number, column: string): HTMLElement => {
    const found = rows()[at]?.querySelector<HTMLElement>(`[data-cell="${column}"]`)
    if (found === undefined || found === null) throw new Error(`no ${column} on line ${at}`)
    return found
  }
  return {
    rows,
    cell,
    /** what is written in now: a box, or the key of a list */
    here: () => document.activeElement as HTMLInputElement,
    press: async (at: number, column: string) => {
      cell(at, column).dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
      )
      await expect.poll(() => cell(at, column).contains(document.activeElement)).toBe(true)
    },
  }
}
