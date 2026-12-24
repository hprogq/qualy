import { updateAssistant, useAssistant } from '@qualy/web-runtime'
import { Effect } from 'effect'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { contentMark, type SavedContent } from '../src/client/draft/content.ts'
import {
  forgetLocalDraft,
  keepLocalDraft,
  readLocalDrafts,
} from '../src/client/draft/local-draft.ts'
import { emptyContent } from '../src/content.ts'
import { EXAMPLES, PARAMETERS, SOURCE, speakPlain } from './support/language.tsx'
import { formulaServer, type FormulaServer } from './support/server.tsx'
import { apiError } from './support/screen.tsx'
import { draftModel, isDrawn, openFormula, reread, typeInto } from './support/workbench.tsx'

// The draft in the workbench: its text and undo history outlive whatever
// draws them, what is unsaved is never lost to anything but its author's word,
// and the acts that take something away ask first.

let leave = () => {}
beforeAll(() => {
  leave = speakPlain()
})
afterAll(() => leave())
afterEach(async () => {
  await page.viewport(1280, 800)
})

const saveState = page.getByTestId('formula-save-state')
const isState = (state: string) => expect.element(saveState).toHaveAttribute('data-state', state)
const confirm = () => page.getByTestId('confirm-accept').click()
/** edits kept in this browser by a visit there was before */
const keep = (server: FormulaServer, keptBy: string, source: string, minutesAgo = 1) =>
  keepLocalDraft({
    functionId: server.id,
    keptBy,
    keptAt: Date.now() - minutesAgo * 60_000,
    base: { revision: server.now.draftRevision, mark: contentMark(server.now.draft) },
    content: { source, parameters: PARAMETERS, examples: EXAMPLES } satisfies SavedContent,
  })
const keptSources = async (server: FormulaServer) =>
  (await readLocalDrafts(server.id)).map(({ content }) => content.source).toSorted()

describe('the text of a draft', () => {
  it('and its undo history outlive a phone’s tabs', async () => {
    await page.viewport(390, 844)
    await openFormula(formulaServer())
    const model = await draftModel()
    typeInto(model, '# typed\n')
    await page.getByRole('tab', { name: /试运行/ }).click()
    await expect.poll(() => isDrawn(model)).toBe(false)
    await page.getByRole('tab', { name: /代码/ }).click()
    await expect.poll(() => isDrawn(model)).toBe(true)
    expect(model.getValue()).toBe('# typed\n' + SOURCE)
    await model.undo()
    expect(model.getValue()).toBe(SOURCE)
  })

  it('and its undo history outlive a look at a saved revision', async () => {
    const server = formulaServer()
    server.revision({ source: 'give 1\n' })
    await openFormula(server)
    const model = await draftModel()
    typeInto(model, '# typed\n')
    await page.getByTestId('formula-versions-open').click()
    await page.getByRole('tab', { name: '草稿记录' }).click()
    await page.getByTestId('formula-revision').click()
    await expect.element(page.getByTestId('formula-revision-view')).toBeVisible()
    await expect.poll(() => isDrawn(model)).toBe(false)
    await page.getByTestId('formula-back-to-draft').click()
    await expect.poll(() => isDrawn(model)).toBe(true)
    await model.undo()
    expect(model.getValue()).toBe(SOURCE)
  })
})

describe('a formula nobody has written yet', () => {
  it('begins from a minimal example, which is worth publishing as it is', async () => {
    const server = formulaServer({ draftRevision: 1, draft: emptyContent('plain') })
    await openFormula(server)
    await expect.element(page.getByTestId('formula-empty-source')).toBeVisible()
    await page.getByRole('button', { name: '载入最小示例' }).click()
    const model = await draftModel()
    expect(model.getValue()).toBe('# to begin from\ngive points\n')
    // it can be read, tried and published as it is
    await expect.element(page.getByTestId('formula-gate')).toMatchTextContent('全部示例通过')
    await expect.element(page.getByTestId('formula-publish-open')).toBeEnabled()
    // emptied again, it does not go back to asking how to begin
    model.setValue('')
    await expect.element(page.getByTestId('formula-gate')).toMatchTextContent('尚未编写公式')
    await expect.element(page.getByTestId('formula-empty-source')).not.toBeInTheDocument()
  })

  it('or from nothing, and then has an editor however empty it is', async () => {
    await openFormula(formulaServer({ draftRevision: 1, draft: emptyContent('plain') }))
    await expect.element(page.getByTestId('formula-publish-open')).toBeDisabled()
    await page.getByRole('button', { name: '从空白开始' }).click()
    expect((await draftModel()).getValue()).toBe('')
    await expect.element(page.getByTestId('formula-gate')).toMatchTextContent('尚未编写公式')
  })

  it('takes the place of what is written only when its author says so', async () => {
    await openFormula(formulaServer())
    const model = await draftModel()
    await page.getByTestId('formula-more').click()
    await page.getByRole('menuitem', { name: '载入最小示例' }).click()
    await confirm()
    // for the parameters there are, which stay as they are
    await expect.poll(() => model.getValue()).toBe('# to begin from\ngive count\n')
    await model.undo()
    expect(model.getValue()).toBe(SOURCE)
  })
})

describe('saving', () => {
  it('sends the whole of what is written, once, by the key as well', async () => {
    const server = formulaServer()
    await openFormula(server)
    const model = await draftModel()
    await expect.element(page.getByTestId('formula-save')).toBeDisabled()
    typeInto(model, '# more\n')
    await isState('dirty')
    await userEvent.keyboard('{Control>}s{/Control}')
    await isState('clean')
    expect(server.wrote).toEqual([
      {
        to: 'updateFormulaDraft',
        payload: {
          expectedDraftRevision: 3,
          draft: { source: '# more\n' + SOURCE, parameters: PARAMETERS, examples: EXAMPLES },
        },
      },
    ])
    // with nothing unsaved the key has nothing to do
    await userEvent.keyboard('{Control>}s{/Control}')
    expect(server.wrote).toHaveLength(1)
  })

  it('calls an example nobody named by its place', async () => {
    const server = formulaServer()
    await openFormula(server)
    await draftModel()
    await page.getByTestId('formula-test-case').first().click()
    const name = page.getByTestId('formula-case-editor').getByRole('textbox', { name: '名称' })
    await name.clear()
    await page.getByRole('button', { name: '完成' }).click()
    await expect.element(page.getByTestId('formula-test-case').first()).toMatchTextContent('示例 1')
    await page.getByTestId('formula-save').click()
    await isState('clean')
    expect(server.now.draft.examples[0]!.name).toBe('示例 1')
  })

  it('says why it was refused, and keeps what is written', async () => {
    const server = formulaServer()
    server.answerOnce('updateFormulaDraft', () =>
      Effect.fail(apiError('ASSESSMENT_FORMULA_SOURCE_TOO_LARGE', { limit: 1 })),
    )
    await openFormula(server)
    const model = await draftModel()
    typeInto(model, '# long\n')
    await page.getByTestId('formula-save').click()
    await expect
      .element(page.getByTestId('formula-failure'))
      .toMatchTextContent('代码过大，无法保存。')
    await isState('dirty')
    expect(model.getValue()).toBe('# long\n' + SOURCE)
  })
})

describe('edits this browser kept', () => {
  it('are kept when the page is left before anything was', async () => {
    const server = formulaServer()
    const view = await openFormula(server)
    typeInto(await draftModel(), '# typed\n')
    await isState('dirty')
    expect(await keptSources(server)).toEqual([])
    await view.unmount()
    await expect.poll(() => keptSources(server)).toEqual(['# typed\n' + SOURCE])
  })

  it('are offered beside what is typed now, and take its place only when asked for twice', async () => {
    const server = formulaServer()
    await keep(server, 'an-earlier-visit', 'give 7\n')
    await openFormula(server)
    const model = await draftModel()
    await expect.element(page.getByTestId('formula-local-draft')).toBeVisible()
    model.setValue('give 8\n')
    await expect.poll(() => keptSources(server)).toEqual(['give 7\n', 'give 8\n'])
    const take = page.getByTestId('formula-local-draft-take')
    await take.click()
    await page.getByTestId('confirm-dismiss').click()
    expect(model.getValue()).toBe('give 8\n')
    await take.click()
    await confirm()
    await expect.poll(() => model.getValue()).toBe('give 7\n')
    await isState('dirty')
    await expect.poll(() => keptSources(server)).toEqual(['give 7\n'])
  })

  it('come one after the other, the newest first', async () => {
    const server = formulaServer()
    await keep(server, 'long-ago', 'give 5\n', 2)
    await keep(server, 'just-now', 'give 6\n')
    await openFormula(server)
    await page.getByRole('button', { name: '丢弃' }).click()
    await page.getByTestId('formula-local-draft-take').click()
    await expect.poll(async () => (await draftModel()).getValue()).toBe('give 5\n')
    await expect.poll(() => keptSources(server)).toEqual(['give 5\n'])
  })

  it('are let go of by the page that kept them, and never another tab’s', async () => {
    const server = formulaServer()
    await openFormula(server)
    const model = await draftModel()
    typeInto(model, '# here\n')
    await expect.poll(() => keptSources(server)).toHaveLength(1)
    await keep(server, 'another-tab', 'give 9\n')
    typeInto(model, '# and on\n')
    await page.getByTestId('formula-save').click()
    await isState('clean')
    await expect.poll(() => keptSources(server)).toEqual(['give 9\n'])
    await forgetLocalDraft(server.id, 'another-tab')
  })

  it('are nothing to offer once the server has the same', async () => {
    const server = formulaServer()
    await keep(server, 'an-earlier-visit', SOURCE)
    await openFormula(server)
    await draftModel()
    await expect.poll(() => keptSources(server)).toEqual([])
    await expect.element(page.getByTestId('formula-local-draft')).not.toBeInTheDocument()
  })

  // a revision number counts again once the database is put back from a copy
  it('wait for a choice where their revision holds something else by now', async () => {
    const server = formulaServer()
    await keep(server, 'an-earlier-visit', 'give 7\n')
    server.saveElsewhere({ source: 'give 4\n' })
    const moved = formulaServer({ ...server.now, draftRevision: 3 })
    await openFormula(moved)
    await page.getByTestId('formula-local-draft-take').click()
    await expect.element(page.getByTestId('formula-remote-moved')).toBeVisible()
    await page.getByTestId('formula-save').click()
    await expect.element(page.getByTestId('formula-failure')).toBeVisible()
    expect(moved.wrote).toEqual([])
    await page.getByRole('button', { name: '保留我的修改并覆盖保存' }).click()
    await page.getByTestId('formula-save').click()
    await isState('clean')
    expect(moved.now.draft.source).toBe('give 7\n')
  })
})

describe('a draft saved from somewhere else', () => {
  it('is followed while nothing here is unsaved, and said once', async () => {
    const server = formulaServer()
    await openFormula(server)
    const model = await draftModel()
    server.saveElsewhere({ source: 'give 4\n' })
    reread()
    await expect.poll(() => model.getValue()).toBe('give 4\n')
    await expect.element(page.getByText('已切换到修订 4')).toBeVisible()
    await expect.element(page.getByTestId('formula-remote-moved')).not.toBeInTheDocument()
    await isState('clean')
  })

  it('leaves unsaved edits alone until their author gives them up', async () => {
    const server = formulaServer()
    await openFormula(server)
    const model = await draftModel()
    typeInto(model, '# mine\n')
    await isState('dirty')
    server.saveElsewhere({ source: 'give 4\n' })
    reread()
    await expect.element(page.getByTestId('formula-remote-moved')).toBeVisible()
    expect(model.getValue()).toBe('# mine\n' + SOURCE)
    await page.getByRole('button', { name: '放弃本地修改并刷新' }).click()
    await expect.poll(() => model.getValue()).toBe('give 4\n')
    await isState('clean')
  })
})

describe('the formula as a whole', () => {
  it('is deleted while nobody has published it, once the question is answered', async () => {
    const server = formulaServer()
    await openFormula(server)
    await draftModel()
    await page.getByTestId('formula-more').click()
    expect(page.getByRole('menuitem', { name: '归档公式' }).elements()).toHaveLength(0)
    await page.getByTestId('formula-delete').click()
    await page.getByTestId('confirm-dismiss').click()
    expect(server.wrote).toEqual([])
    await page.getByTestId('formula-more').click()
    await page.getByTestId('formula-delete').click()
    await confirm()
    await expect.poll(() => server.wrote.map(({ to }) => to)).toEqual(['deleteFormulaFunction'])
  })

  it('is archived once it is published, and can be tried but not changed from then on', async () => {
    const server = formulaServer()
    server.published()
    await openFormula(server)
    await draftModel()
    await page.getByTestId('formula-more').click()
    await page.getByRole('menuitem', { name: '归档公式' }).click()
    await confirm()
    await expect.poll(() => server.now.status).toBe('archived')
    await expect.element(page.getByTestId('formula-parameter-add')).not.toBeInTheDocument()
    await expect.element(page.getByTestId('formula-details-open')).not.toBeInTheDocument()
    await expect.element(page.getByTestId('formula-publish-open')).toBeDisabled()
  })

  it('stays on screen with what nobody saved when it goes away', async () => {
    const server = formulaServer()
    await openFormula(server)
    const model = await draftModel()
    typeInto(model, '# mine\n')
    await isState('dirty')
    server.takeAway()
    reread()
    await expect.element(page.getByTestId('formula-gone')).toBeVisible()
    await expect.element(page.getByTestId('formula-save')).toBeDisabled()
    expect(model.getValue()).toBe('# mine\n' + SOURCE)
  })
})

describe('the assistant', () => {
  /** what the page has asked it, which no panel here takes up */
  function Asked() {
    const { request } = useAssistant()
    return (
      <output data-testid="asked">{request?.references.map(({ id }) => id).join() ?? ''}</output>
    )
  }

  it('is asked about the draft as it was saved', async () => {
    updateAssistant({ available: true })
    const server = formulaServer()
    try {
      await openFormula(server, {
        beside: <Asked />,
        slots: {
          'app-shell/header-actions': {
            'probe/key': () => <i data-assistant-key="" data-testid="shell-key" />,
          },
        },
      })
      const model = await draftModel()
      await page.getByTestId('formula-ask').click()
      await page.getByTestId('formula-ask-check').click()
      await expect.element(page.getByTestId('asked')).toHaveTextContent(server.id)
      // the same menu on its own once the shell's bar is back
      await page.getByTestId('formula-layout').click()
      await page.getByTestId('formula-navigation').click()
      await userEvent.keyboard('{Escape}')
      await expect.element(page.getByTestId('workbench-shell-tools')).not.toBeInTheDocument()
      await expect.element(page.getByTestId('formula-ask')).toHaveTextContent('AI 操作')
      // with something unsaved, what it would read is not what is on screen
      typeInto(model, '# mine\n')
      await isState('dirty')
      await page.getByTestId('formula-ask').click()
      await expect
        .element(page.getByTestId('formula-ask-check'))
        .toHaveAttribute('aria-disabled', 'true')
    } finally {
      updateAssistant({ available: false, open: false, request: undefined })
    }
  })
})
