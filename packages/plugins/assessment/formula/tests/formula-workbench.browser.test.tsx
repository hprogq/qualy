import FormulaEditorPage from '../src/client/FormulaEditorPage.tsx'
import { WorkbenchSkeleton } from '../src/client/WorkbenchLayout.tsx'
import { DEFAULT_WORKBENCH_SIZES } from '../src/client/workbench-sizes.ts'
import { UiProvider } from '@qualy/ui/provider'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { MINIMAL_EXAMPLE } from '../src/client/starter-source.ts'
import {
  draftFingerprint,
  forgetLocalDraft,
  keepLocalDraft,
  readLocalDraft,
  readLocalDrafts,
} from '../src/client/local-draft.ts'
import { monaco } from '@qualy/plugin-assessment-formula/client/monaco-setup'
import { useQueryClient } from '@tanstack/react-query'
import { updateAssistant, useAssistant } from '@qualy/web-runtime'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { normalizeAtomicSchema, normalizeInputSchema } from '@qualy/value-schema'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The workbench around the draft: the buffer and its undo history outlive
// whatever draws them, what the page does to the buffer can be undone, the
// columns fold where they do not fit, and the acts that take something away
// ask first.

/** this file's own formula: the browser suite shares one origin, so two
 *  files naming the same stored formula race over its kept draft and its
 *  remembered tries */
const FN_ID = '01a04f4b-83a1-763f-9fbc-bfa53bc98e03'
const AUTHOR = '01920000-0000-7000-8000-0000000000a1'
const SAVED = 'const saved_by_hand = 1\n'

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
  draftTests: [{ name: 'seed', input: { base: '1', bonus: 0 }, expected: '1' }],
}

const open = (
  wrote: { status: unknown[]; tries?: unknown[]; deleted?: unknown[]; saves?: unknown[] } = {
    status: [],
  },
  published?: { readonly source: string; readonly tests: unknown },
  /** a save made to the draft from outside this page, once there is one */
  elsewhere: { save?: Partial<typeof draft> } = {},
) => {
  // the draft as the server holds it, which a save moves on
  let served =
    published === undefined
      ? draft
      : { ...draft, latestVersionNo: 1, latestReleaseName: '秋季规则' }
  return renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [{ id: 'assessment-formula/list', path: '/assessment/formulas' }],
            slots: { 'app-shell/header-actions': [{ id: 'probe/key', order: 1 }] },
          }),
      },
      assessmentFormula: {
        getFormulaFunction: () =>
          Effect.succeed({
            function: { ...served, ...elsewhere.save },
            versionCount: 0,
            copiedFrom: null,
          }),
        updateFormulaDraft: (request: {
          payload: { draftSourceTs?: string; draftTests?: typeof draft.draftTests }
        }) => {
          wrote.saves?.push(request.payload)
          served = {
            ...served,
            draftRevision: served.draftRevision + 1,
            draftSourceTs: request.payload.draftSourceTs ?? served.draftSourceTs,
            draftTests: request.payload.draftTests ?? served.draftTests,
          }
          return Effect.succeed({ function: served })
        },
        getFormulaVersion: () =>
          Effect.succeed({
            version: {
              versionNo: 1,
              releaseName: '秋季规则',
              sourceTs: published?.source ?? '',
              tests: published?.tests ?? [],
            },
          }),
        previewFormulaDraft: () => Effect.succeed(contract),
        evaluateFormulaDraft: (request: { payload: { cases: { input: unknown }[] } }) => {
          wrote.tries?.push(request.payload.cases[0]!.input)
          return Effect.succeed({ ...contract, cases: [{ clientId: 'try', actual: '3.5' }] })
        },
        listFormulaShareOptions: { nodes: [], truncated: false },
        listFormulaVersions: { items: [], total: 0, page: 1, pageSize: 50 },
        listFormulaDraftRevisions: {
          items: [
            {
              revisionNo: 2,
              origin: 'saved',
              sourceSha256: 'e'.repeat(64),
              savedBy: AUTHOR,
              savedByName: '张老师',
              savedAt: '2026-08-30T02:00:00.000Z',
              sourceVersion: null,
              sourceDraftRevisionNo: null,
              candidate: null,
            },
          ],
          total: 1,
          page: 1,
          pageSize: 50,
        },
        getFormulaDraftRevision: {
          revision: {
            revisionNo: 2,
            origin: 'saved',
            sourceSha256: 'e'.repeat(64),
            savedBy: AUTHOR,
            savedByName: '张老师',
            savedAt: '2026-08-30T02:00:00.000Z',
            sourceVersion: null,
            sourceDraftRevisionNo: null,
            candidate: null,
            sourceTs: 'const earlier_save = 0\n',
            tests: [],
          },
        },
        setFormulaFunctionStatus: (request: { payload: unknown }) => {
          wrote.status.push(request.payload)
          return Effect.succeed({ function: { ...draft, status: 'archived' } })
        },
        deleteFormulaFunction: (request: { params: unknown }) => {
          wrote.deleted?.push(request.params)
          return Effect.succeed({ deleted: true })
        },
      },
    }),
    registry: {
      slots: {
        'app-shell/header-actions': {
          'probe/key': (() => (
            <i data-assistant-key="" data-testid="shell-key" style={{ width: 32, height: 32 }} />
          )) as never,
        },
      },
    },
    route: `/assessment/formulas/${FN_ID}`,
    path: '/assessment/formulas/:functionId',
    children: (
      <>
        <Reread />
        <Asked />
        <FormulaEditorPage />
      </>
    ),
  })
}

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
/** what the page has asked the assistant, which no panel here takes up */
function Asked() {
  const { request } = useAssistant()
  return <output data-testid="asked">{request?.references.map((x) => x.id).join() ?? ''}</output>
}
const reread = () => document.querySelector<HTMLElement>('[data-testid="reread"]')!.click()

/** the model the page's draft editor draws, once it is drawn */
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

/** types into the model the way the editor does: one undoable edit */
const typeInto = (model: monaco.editor.ITextModel, text: string) => {
  model.pushStackElement()
  model.pushEditOperations([], [{ range: new monaco.Range(1, 1, 1, 1), text }], () => null)
  model.pushStackElement()
}

const drawn = (model: monaco.editor.ITextModel) =>
  monaco.editor.getEditors().some((editor) => editor.getModel() === model)

// A test that edits and unmounts inside the save's wait leaves its edits
// kept in this browser - which is what leaving the page is meant to do - and
// the next test would open onto them. Readwrite transactions on one store run
// in the order they were made, so this runs after any such keep.
beforeEach(async () => {
  await forgetLocalDraft(FN_ID)
})

afterEach(async () => {
  await page.viewport(1280, 800)
})

describe('the formula workbench', () => {
  it('hydrates the server outline before restoring the saved panel height and column width', async () => {
    const key = 'qualy.formula-workbench.sizes'
    const previous = localStorage.getItem(key)
    const host = document.createElement('div')
    document.body.append(host)
    const errors: unknown[] = []
    // React reports attribute mismatches to the console without calling onRecoverableError.
    const consoleError = vi.spyOn(console, 'error')
    let root: ReturnType<typeof hydrateRoot> | undefined
    try {
      const outline = (
        <UiProvider scheme="light">
          <WorkbenchSkeleton narrow={false} />
        </UiProvider>
      )
      localStorage.removeItem(key)
      host.innerHTML = renderToString(outline)
      const frame = host.querySelector<HTMLElement>('[data-testid="formula-workbench-waiting"]')!
      const column = frame.querySelector('section')!
      const panel = frame.lastElementChild as HTMLElement
      expect(column.style.width).toBe(`${DEFAULT_WORKBENCH_SIZES.tryWidth}px`)
      expect(panel.style.height).toBe(`${DEFAULT_WORKBENCH_SIZES.panelHeight}px`)

      localStorage.setItem(key, JSON.stringify({ tryWidth: 408, panelHeight: 224 }))
      root = hydrateRoot(host, outline, { onRecoverableError: (error) => errors.push(error) })
      await expect.poll(() => [column.style.width, panel.style.height]).toEqual(['408px', '224px'])
      expect(host.contains(frame)).toBe(true)
      expect(errors).toEqual([])
      expect(consoleError).not.toHaveBeenCalled()
    } finally {
      root?.unmount()
      consoleError.mockRestore()
      host.remove()
      if (previous === null) localStorage.removeItem(key)
      else localStorage.setItem(key, previous)
    }
  })

  it('keeps the buffer and its undo history across a phone’s tabs', async () => {
    await page.viewport(390, 844)
    const view = await open()
    try {
      const model = await draftModel()
      typeInto(model, '// typed\n')
      await page.getByRole('tab', { name: /试运行/ }).click()
      await vi.waitFor(() => expect(drawn(model)).toBe(false), { timeout: 5_000 })
      await page.getByRole('tab', { name: /代码/ }).click()
      await vi.waitFor(() => expect(drawn(model)).toBe(true), { timeout: 5_000 })
      // the same model, drawn again, with its history intact
      expect(model.isDisposed()).toBe(false)
      expect(model.getValue()).toBe(`// typed\n${SAVED}`)
      expect(model.canUndo()).toBe(true)
      await model.undo()
      expect(model.getValue()).toBe(SAVED)
    } finally {
      await view.unmount()
    }
  }, 60_000)

  it('keeps the buffer and its undo history across a look at a saved revision', async () => {
    const view = await open()
    try {
      const model = await draftModel()
      typeInto(model, '// typed\n')
      await page.getByTestId('formula-versions-open').click()
      await page.getByRole('tab', { name: '草稿记录' }).click()
      await page.getByTestId('formula-revision').click()
      await expect.element(page.getByTestId('formula-revision-view')).toBeVisible()
      await vi.waitFor(() => expect(drawn(model)).toBe(false), { timeout: 5_000 })
      await page.getByTestId('formula-back-to-draft').click()
      await vi.waitFor(() => expect(drawn(model)).toBe(true), { timeout: 5_000 })
      expect(model.getValue()).toBe(`// typed\n${SAVED}`)
      expect(model.canUndo()).toBe(true)
      await model.undo()
      expect(model.getValue()).toBe(SAVED)
    } finally {
      await view.unmount()
    }
  }, 60_000)

  it('deletes a formula nobody published, once the question is answered', async () => {
    const wrote = { status: [] as unknown[], deleted: [] as unknown[] }
    const view = await open(wrote)
    try {
      await page.getByTestId('formula-more').click()
      // nothing was published from it, so archiving is not what it offers
      expect(page.getByRole('menuitem', { name: '归档公式' }).elements()).toHaveLength(0)
      await page.getByTestId('formula-delete').click()
      await page.getByRole('button', { name: '取消' }).click()
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(wrote.deleted).toEqual([])

      await page.getByTestId('formula-more').click()
      await page.getByTestId('formula-delete').click()
      await page.getByRole('button', { name: '删除', exact: true }).click()
      await vi.waitFor(() => expect(wrote.deleted).toEqual([{ functionId: FN_ID }]), {
        timeout: 5_000,
      })
    } finally {
      await view.unmount()
    }
  }, 60_000)

  it('loads the minimal example as one step that undo takes back', async () => {
    const view = await open()
    try {
      const model = await draftModel()
      await page.getByTestId('formula-more').click()
      await page.getByRole('menuitem', { name: '载入最小示例' }).click()
      await page.getByRole('button', { name: '载入示例' }).click()
      await vi.waitFor(() => expect(model.getValue()).toBe(MINIMAL_EXAMPLE), { timeout: 5_000 })
      await model.undo()
      expect(model.getValue()).toBe(SAVED)
    } finally {
      await view.unmount()
    }
  }, 60_000)

  it('adds an example only once its dialog is confirmed', async () => {
    const view = await open()
    const rows = () => document.querySelectorAll('[data-testid="formula-test-case"]').length
    try {
      await vi.waitFor(() => expect(rows()).toBe(1), { timeout: 10_000 })
      await vi.waitFor(
        () =>
          expect(
            document.querySelector('[data-testid="formula-structure"]')?.getAttribute('data-state'),
          ).toBe('synced'),
        { timeout: 15_000 },
      )

      await page.getByRole('button', { name: '添加示例' }).click()
      await page.getByRole('button', { name: '取消' }).click()
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(rows()).toBe(1)

      await page.getByRole('button', { name: '添加示例' }).click()
      const form = page.getByTestId('formula-example-new')
      await expect.element(form).toBeVisible()
      // every field wears the key the code names it by, titled or not
      const keys = [
        ...document.querySelectorAll('[data-testid="formula-example-new"] [data-field-key]'),
      ]
      expect(
        keys.map((key) => [key.getAttribute('data-field-key'), key.getAttribute('data-titled')]),
      ).toEqual([
        ['base', 'true'],
        ['bonus', 'false'],
      ])
      const inputs = [
        ...document.querySelectorAll<HTMLInputElement>('[data-testid="formula-example-new"] input'),
      ]
      await userEvent.fill(inputs[0]!, '新示例')
      await userEvent.fill(inputs[1]!, '2.5')
      await userEvent.fill(inputs[2]!, '3')
      await userEvent.fill(inputs[3]!, '5.5')
      await page.getByTestId('formula-example-add-confirm').click()
      await vi.waitFor(() => expect(rows()).toBe(2), { timeout: 5_000 })
    } finally {
      await view.unmount()
    }
  }, 60_000)

  it('asks before archiving a published formula, and archives only on yes', async () => {
    const wrote = { status: [] as unknown[] }
    // archiving is what a formula somebody could already be scored by offers;
    // a draft nobody published offers deletion instead, below
    const view = await open(wrote, { source: 'const published = 1\n', tests: [] })
    try {
      await page.getByTestId('formula-more').click()
      await page.getByRole('menuitem', { name: '归档公式' }).click()
      await page.getByRole('button', { name: '取消' }).click()
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(wrote.status).toEqual([])

      await page.getByTestId('formula-more').click()
      await page.getByRole('menuitem', { name: '归档公式' }).click()
      await page.getByRole('button', { name: '归档', exact: true }).click()
      await vi.waitFor(() => expect(wrote.status).toEqual([{ status: 'archived' }]), {
        timeout: 5_000,
      })
    } finally {
      await view.unmount()
    }
  }, 60_000)

  // Leaving by the bar's way back is in-app navigation: no pagehide, no
  // visibilitychange, and the beforeunload guard cannot see it either. So a
  // draft still inside the debounce window went with the page - unasked,
  // and unkept for the next visit.
  it('keeps what was typed when the page is left before the debounce fires', async () => {
    const view = await open()
    try {
      const model = await draftModel()
      model.setValue('const typed_then_left = 3\n')
      // React has the edit - the model leads and React follows - and the
      // 800ms wait has not run out, so nothing is kept yet. Without that
      // second half this would pass on the timer rather than on the leaving.
      await expect
        .element(page.getByTestId('formula-save-state'))
        .toHaveAttribute('data-state', 'dirty')
      expect(await readLocalDraft(FN_ID)).toBeNull()

      await view.unmount()
      await vi.waitFor(
        async () => {
          const kept = await readLocalDraft(FN_ID)
          expect(kept?.source).toBe('const typed_then_left = 3\n')
        },
        { timeout: 5_000 },
      )
    } finally {
      await forgetLocalDraft(FN_ID)
    }
  }, 60_000)

  it('offers back the edits this browser kept, and puts them in the editor', async () => {
    await keepLocalDraft({
      functionId: FN_ID,
      name: '认定分值',
      source: 'const kept_in_browser = 2\n',
      tests: [{ name: 'seed', inputText: '{"base":"1","bonus":0}', expected: '1' }],
      baseRevision: 3,
      keptAt: Date.now() - 60_000,
    })
    const view = await open()
    try {
      await expect.element(page.getByTestId('formula-local-draft')).toBeVisible()
      await page.getByTestId('formula-local-draft-take').click()
      // the code this browser kept is the editor's again, and unsaved
      const model = await draftModel()
      await vi.waitFor(() => expect(model.getValue()).toBe('const kept_in_browser = 2\n'), {
        timeout: 5_000,
      })
      await expect
        .element(page.getByTestId('formula-save-state'))
        .toHaveAttribute('data-state', 'dirty')
    } finally {
      await view.unmount()
      await forgetLocalDraft(FN_ID)
    }
  }, 60_000)

  it('keeps this page’s edits while an earlier visit’s are still on offer, and asks before replacing them', async () => {
    await keepLocalDraft({
      functionId: FN_ID,
      name: '认定分值',
      source: 'const kept_earlier = 2\n',
      tests: [{ name: 'seed', inputText: '{"base":"1","bonus":0}', expected: '1' }],
      baseRevision: 3,
      keptBy: 'an-earlier-visit',
      keptAt: Date.now() - 60_000,
    })
    const view = await open()
    try {
      await expect.element(page.getByTestId('formula-local-draft')).toBeVisible()
      const model = await draftModel()
      model.setValue('const typed_now = 3\n')
      // what is typed now is kept beside what is on offer, neither in place of the other
      await vi.waitFor(
        async () =>
          expect((await readLocalDrafts(FN_ID)).map((one) => one.source).toSorted()).toEqual([
            'const kept_earlier = 2\n',
            'const typed_now = 3\n',
          ]),
        { timeout: 5_000 },
      )
      // putting the earlier edits back would replace these: asked first, and not done on no
      await page.getByTestId('formula-local-draft-take').click()
      await expect.element(page.getByTestId('confirm-accept')).toBeVisible()
      await page.getByTestId('confirm-dismiss').click()
      expect(model.getValue()).toBe('const typed_now = 3\n')
      await page.getByTestId('formula-local-draft-take').click()
      await page.getByTestId('confirm-accept').click()
      await vi.waitFor(() => expect(model.getValue()).toBe('const kept_earlier = 2\n'))
    } finally {
      await view.unmount()
      await forgetLocalDraft(FN_ID)
    }
  }, 60_000)

  // Two tabs on one formula keep their unsaved edits in one row. A tab whose
  // work has just been saved has nothing left to keep, and used to clear the
  // row whoever had written it last.
  it("lets go only of the edits this page kept, never another tab's", async () => {
    const wrote = { status: [] as unknown[], saves: [] as unknown[] }
    const view = await open(wrote)
    try {
      const model = await draftModel()
      model.setValue('const typed_here = 1\n')
      await vi.waitFor(
        async () => expect((await readLocalDraft(FN_ID))?.source).toBe('const typed_here = 1\n'),
        { timeout: 5_000 },
      )
      // the other tab keeps its own unsaved edits after this one did
      await keepLocalDraft({
        functionId: FN_ID,
        name: '认定分值',
        source: 'const typed_elsewhere = 2\n',
        tests: [],
        baseRevision: 3,
        keptBy: 'another-tab',
        keptAt: Date.now(),
      })
      await page.getByTestId('formula-save').click()
      await vi.waitFor(() => expect(wrote.saves).toHaveLength(1), { timeout: 5_000 })
      await expect
        .element(page.getByTestId('formula-save-state'))
        .toHaveAttribute('data-state', 'clean')
      // past the moment this page would have kept or cleared anything
      await new Promise((resolve) => setTimeout(resolve, 1_500))
      expect((await readLocalDraft(FN_ID))?.source).toBe('const typed_elsewhere = 2\n')
    } finally {
      await view.unmount()
      await forgetLocalDraft(FN_ID)
    }
  }, 60_000)

  // One row per formula went to whichever tab wrote last: a tab still typing
  // wrote over the edits another tab had kept, and then took them with it
  // when its own work was saved.
  it("keeps another tab's edits while this page goes on typing, and after it saves", async () => {
    const wrote = { status: [] as unknown[], saves: [] as unknown[] }
    const view = await open(wrote)
    try {
      const model = await draftModel()
      model.setValue('const typed_here = 1\n')
      await vi.waitFor(
        async () => expect((await readLocalDraft(FN_ID))?.source).toBe('const typed_here = 1\n'),
        { timeout: 5_000 },
      )
      await keepLocalDraft({
        functionId: FN_ID,
        name: '认定分值',
        source: 'const typed_elsewhere = 2\n',
        tests: [],
        baseRevision: 3,
        keptBy: 'another-tab',
        keptAt: Date.now(),
      })
      // this page goes on, and keeps again
      model.setValue('const typed_here = 3\n')
      await vi.waitFor(
        async () =>
          expect((await readLocalDrafts(FN_ID)).map((one) => one.source)).toContain(
            'const typed_here = 3\n',
          ),
        { timeout: 5_000 },
      )
      await page.getByTestId('formula-save').click()
      await vi.waitFor(() => expect(wrote.saves).toHaveLength(1), { timeout: 5_000 })
      await new Promise((resolve) => setTimeout(resolve, 1_500))
      expect((await readLocalDraft(FN_ID))?.source).toBe('const typed_elsewhere = 2\n')
    } finally {
      await view.unmount()
      await forgetLocalDraft(FN_ID)
    }
  }, 60_000)

  it('offers every kept version of the edits in turn, newest first', async () => {
    await keepLocalDraft({
      functionId: FN_ID,
      name: '认定分值',
      source: 'const kept_earlier = 1\n',
      tests: [],
      baseRevision: 3,
      keptBy: 'a-tab-closed-earlier',
      keptAt: Date.now() - 120_000,
    })
    await keepLocalDraft({
      functionId: FN_ID,
      name: '认定分值',
      source: 'const kept_later = 2\n',
      tests: [],
      baseRevision: 3,
      keptBy: 'a-tab-closed-later',
      keptAt: Date.now() - 60_000,
    })
    const view = await open()
    try {
      const offer = page.getByTestId('formula-local-draft')
      await expect.element(offer).toHaveAttribute('data-offered', '2')
      // letting the newest go offers the one before it, not nothing
      await page.getByRole('button', { name: '丢弃' }).click()
      await expect.element(offer).toHaveAttribute('data-offered', '1')
      await page.getByTestId('formula-local-draft-take').click()
      const model = await draftModel()
      await vi.waitFor(() => expect(model.getValue()).toBe('const kept_earlier = 1\n'), {
        timeout: 5_000,
      })
    } finally {
      await view.unmount()
      await forgetLocalDraft(FN_ID)
    }
  }, 60_000)

  // A revision number counts again once the database is put back from a
  // copy, so edits kept on revision 3 may meet a different revision 3.
  it('holds kept edits whose revision now names a different draft until the author chooses', async () => {
    await keepLocalDraft({
      functionId: FN_ID,
      name: '认定分值',
      source: 'const before_the_restore = 2\n',
      tests: [{ name: 'seed', inputText: '{"base":"1","bonus":0}', expected: '1' }],
      baseRevision: 3,
      baseFingerprint: draftFingerprint('a draft that is not the one on the server now'),
      keptBy: 'an-earlier-visit',
      keptAt: Date.now() - 60_000,
    })
    const wrote = { status: [] as unknown[], saves: [] as unknown[] }
    const view = await open(wrote)
    try {
      await page.getByTestId('formula-local-draft-take').click()
      await expect.element(page.getByTestId('formula-remote-moved')).toBeVisible()
      await page.getByTestId('formula-save').click()
      await expect.element(page.getByTestId('formula-failure')).toBeVisible()
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(wrote.saves).toEqual([])

      // keeping them is a choice the author makes, and then it saves
      await page.getByRole('button', { name: '保留我的修改并覆盖保存' }).click()
      await expect.element(page.getByTestId('formula-remote-moved')).not.toBeInTheDocument()
      await page.getByTestId('formula-save').click()
      await vi.waitFor(() => expect(wrote.saves).toHaveLength(1), { timeout: 5_000 })
      expect(wrote.saves[0]).toMatchObject({ draftSourceTs: 'const before_the_restore = 2\n' })
    } finally {
      await view.unmount()
      await forgetLocalDraft(FN_ID)
    }
  }, 60_000)

  it('follows a save made elsewhere while nothing here is unsaved', async () => {
    const elsewhere: { save?: Partial<typeof draft> } = {}
    const view = await open(undefined, undefined, elsewhere)
    try {
      await draftModel()
      elsewhere.save = {
        draftRevision: 4,
        draftSourceTs: 'const by_the_assistant = 4\n',
        draftTests: [{ name: 'seed', input: { base: '1', bonus: 0 }, expected: '4' }],
      }
      reread()
      await vi.waitFor(
        async () => expect((await draftModel()).getValue()).toBe('const by_the_assistant = 4\n'),
        { timeout: 5_000 },
      )
      await expect.element(page.getByTestId('formula-remote-moved')).not.toBeInTheDocument()
      await expect.element(page.getByTestId('formula-save')).toBeDisabled()
      // the text changed under the reader, who is told what they now see
      await expect.element(page.getByText('已切换到修订 4')).toBeVisible()
    } finally {
      await view.unmount()
    }
  }, 60_000)

  it('leaves unsaved edits alone when the draft is saved elsewhere, and asks', async () => {
    const elsewhere: { save?: Partial<typeof draft> } = {}
    const view = await open(undefined, undefined, elsewhere)
    try {
      const model = await draftModel()
      typeInto(model, 'const mine = 1\n')
      await expect.element(page.getByTestId('formula-save')).toBeEnabled()
      elsewhere.save = { draftRevision: 4, draftSourceTs: 'const by_the_assistant = 4\n' }
      reread()
      await expect.element(page.getByTestId('formula-remote-moved')).toBeVisible()
      expect(model.getValue()).toBe('const mine = 1\n' + SAVED)
    } finally {
      await view.unmount()
      await forgetLocalDraft(FN_ID)
    }
  }, 60_000)

  it('keeps what the shell bar offers while it stands in that bar’s place, and gives it back', async () => {
    const view = await open()
    try {
      const kept = page.getByTestId('workbench-shell-tools')
      await expect.element(kept.getByTestId('shell-key')).toBeVisible()
      await page.getByTestId('formula-layout').click()
      await page.getByTestId('formula-navigation').click()
      await expect.element(kept).not.toBeInTheDocument()
    } finally {
      await view.unmount()
    }
  }, 60_000)

  it('asks the assistant from a menu, about the draft as it was saved', async () => {
    updateAssistant({ available: true })
    const view = await open()
    try {
      const model = await draftModel()
      await page.getByTestId('formula-ask').click()
      await page.getByTestId('formula-ask-check').click()
      await expect.element(page.getByTestId('asked')).toHaveTextContent(FN_ID)
      // the same menu in the same bar once the assistant's key has gone up
      const joined = page.getByTestId('formula-ask').element().getBoundingClientRect()
      await page.getByTestId('formula-layout').click()
      await page.getByTestId('formula-navigation').click()
      await userEvent.keyboard('{Escape}')
      await expect.element(page.getByTestId('workbench-shell-tools')).not.toBeInTheDocument()
      const alone = page.getByTestId('formula-ask')
      await expect.element(alone).toHaveTextContent('AI 操作')
      expect(alone.element().getBoundingClientRect().right).toBeCloseTo(joined.right, 0)
      expect(alone.element().closest('header')!.getBoundingClientRect().height).toBeLessThan(48)
      // with something unsaved, what would be read is not what is on screen
      typeInto(model, 'const mine = 1\n')
      await expect.element(page.getByTestId('formula-save')).toBeEnabled()
      await page.getByTestId('formula-ask').click()
      await expect
        .element(page.getByTestId('formula-ask-check'))
        .toHaveAttribute('aria-disabled', 'true')
      await userEvent.keyboard('{Escape}')
    } finally {
      updateAssistant({ available: false, open: false, request: undefined })
      await view.unmount()
      await forgetLocalDraft(FN_ID)
    }
  }, 60_000)

  it('keeps the try-run beside the source, and the versions behind a drawer', async () => {
    const view = await open()
    try {
      // the try-run is a column of the workbench, not something to open
      await expect.element(page.getByTestId('formula-structure')).toBeVisible()
      await expect.element(page.getByTestId('formula-publish-open')).toBeVisible()
      expect(document.querySelectorAll('[role="dialog"]').length).toBe(0)

      await page.getByTestId('formula-versions-open').click()
      await expect.element(page.getByRole('dialog', { name: '版本' })).toBeVisible()
      // and opening one takes the drawer away with it
      await page.getByRole('tab', { name: '草稿记录' }).click()
      await page.getByTestId('formula-revision').click()
      await expect.element(page.getByTestId('formula-revision-view')).toBeVisible()
      await vi.waitFor(
        () => expect(document.querySelectorAll('[data-testid="formula-revisions"]').length).toBe(0),
        { timeout: 5_000 },
      )
    } finally {
      await view.unmount()
    }
  }, 60_000)

  it('remembers the tries it ran, and loads one back', async () => {
    const wrote = { status: [] as unknown[], tries: [] as unknown[] }
    const view = await open(wrote)
    try {
      await vi.waitFor(
        () =>
          expect(
            document.querySelector('[data-testid="formula-structure"]')?.getAttribute('data-state'),
          ).toBe('synced'),
        { timeout: 15_000 },
      )
      const inputs = () => [
        ...document.querySelectorAll<HTMLInputElement>('[data-testid="value-form-try"] input'),
      ]
      await userEvent.fill(inputs()[0]!, '1.5')
      await userEvent.fill(inputs()[1]!, '2')
      await page.getByRole('button', { name: '运行' }).click()
      await vi.waitFor(() => expect(wrote.tries.length).toBe(1), { timeout: 5_000 })
      await page.getByTestId('formula-try-records-open').click()
      await expect.element(page.getByTestId('formula-try-record')).toBeVisible()
      await vi.waitFor(() =>
        expect(
          document.querySelector('[data-testid="formula-try-record"]')?.textContent ?? '',
        ).toContain('3.5'),
      )
      await userEvent.keyboard('{Escape}')

      await userEvent.fill(inputs()[0]!, '9')
      await page.getByTestId('formula-try-records-open').click()
      await page.getByTestId('formula-try-record-pick').click()
      await vi.waitFor(() => expect(inputs()[0]!.value).toBe('1.5'), { timeout: 5_000 })
      expect(inputs()[1]!.value).toBe('2')
    } finally {
      await view.unmount()
    }
  }, 60_000)

  it('lets the edges between regions be moved, and remembers where they were left', async () => {
    const view = await open()
    try {
      const edge = () =>
        document.querySelector<HTMLElement>('[data-testid="workbench-edge"][data-size="tryWidth"]')!
      await vi.waitFor(() => expect(edge()).not.toBeNull(), { timeout: 10_000 })
      const before = Number(edge().getAttribute('aria-valuenow'))

      // a drag to the left widens the column to its right
      const box = edge().getBoundingClientRect()
      const at = (x: number) => ({
        bubbles: true,
        button: 0,
        pointerId: 7,
        clientX: x,
        clientY: box.top + 50,
      })
      edge().dispatchEvent(new PointerEvent('pointerdown', at(box.left)))
      edge().dispatchEvent(new PointerEvent('pointermove', at(box.left - 40)))
      edge().dispatchEvent(new PointerEvent('pointerup', at(box.left - 60)))
      await vi.waitFor(
        () => expect(Number(edge().getAttribute('aria-valuenow'))).toBe(before + 60),
        { timeout: 5_000 },
      )
      expect(
        JSON.parse(localStorage.getItem('qualy.formula-workbench.sizes') ?? '{}').tryWidth,
      ).toBe(before + 60)

      // a step at a time from the keyboard, and back to the default on a double press
      edge().focus()
      await userEvent.keyboard('{ArrowRight}')
      await vi.waitFor(() => expect(Number(edge().getAttribute('aria-valuenow'))).toBe(before + 44))
      edge().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      await vi.waitFor(() => expect(Number(edge().getAttribute('aria-valuenow'))).toBe(before))
    } finally {
      await view.unmount()
    }
  }, 60_000)

  it('keeps title, status and actions together from desktop to phone', async () => {
    const view = await open({ status: [] }, { source: SAVED, tests: draft.draftTests })
    try {
      const model = await draftModel()
      const release = page.getByTestId('formula-latest-release')
      await expect.element(release).toHaveAttribute('data-release', 'same')
      for (const width of [1280, 768, 390, 320]) {
        await page.viewport(width, 800)
        await vi.waitFor(() => {
          const header = release.element().closest('header')!
          const box = header.getBoundingClientRect()
          const back = header.querySelector('a')!
          const title = header.querySelector('[title="' + draft.name + '"]')!
          // the window's first row, but under the shell's own bar on a phone
          expect(box.height).toBe(width >= 768 ? 56 : 44)
          expect(back.getBoundingClientRect().width).toBeGreaterThan(24)
          expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth)
          expect(title.getBoundingClientRect().width).toBeGreaterThan(30)
          if (width >= 768) {
            const rule = back.nextElementSibling!.getBoundingClientRect()
            const label = back.querySelector('span')!.getBoundingClientRect()
            expect(rule.top).toBe(box.top)
            expect(rule.bottom).toBeGreaterThanOrEqual(box.bottom - 1)
            expect(rule.left - label.right).toBeCloseTo(
              title.getBoundingClientRect().left - rule.right,
              0,
            )
          } else {
            expect(back).toHaveAccessibleName()
            expect(page.getByTestId('formula-versions-open').element()).toHaveAccessibleName()
          }
        })
      }
      typeInto(model, '// edited\n')
      await expect
        .element(page.getByTestId('formula-save-state'))
        .toHaveAttribute('data-state', 'dirty')
      expect(release.elements()).toHaveLength(0)
      await model.undo()
      await expect.element(release).toHaveAttribute('data-release', 'same')
    } finally {
      await view.unmount()
    }
  }, 60_000)

  it('says whether the saved draft is exactly what was last published', async () => {
    const same = await open(
      { status: [] },
      { source: SAVED, tests: [{ expected: '1', input: { bonus: 0, base: '1' }, name: 'seed' }] },
    )
    try {
      await vi.waitFor(
        () =>
          expect(
            document
              .querySelector('[data-testid="formula-save-state"]')
              ?.getAttribute('data-release'),
          ).toBe('same'),
        { timeout: 10_000 },
      )
    } finally {
      await same.unmount()
    }
    const ahead = await open({ status: [] }, { source: 'const older = 0\n', tests: [] })
    try {
      await vi.waitFor(
        () =>
          expect(
            document
              .querySelector('[data-testid="formula-save-state"]')
              ?.getAttribute('data-release'),
          ).toBe('ahead'),
        { timeout: 10_000 },
      )
    } finally {
      await ahead.unmount()
    }
  }, 60_000)
})
