import { Effect } from 'effect'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { SOURCE, speakPlain } from './support/language.tsx'
import { CONTENT, formulaServer, type FormulaServer } from './support/server.tsx'
import { addressNow, apiError } from './support/screen.tsx'
import { draftModel, goTo, openFormula, typeInto } from './support/workbench.tsx'

// What became of a formula: its saves and what was published from them on one
// thread, each held against the one before it, and any of them the draft again.

let leave = () => {}
beforeAll(() => {
  leave = speakPlain()
})
afterAll(() => leave())
afterEach(async () => {
  await page.viewport(1280, 800)
})

const confirm = () => page.getByTestId('confirm-accept').click()
const sheet = page.getByTestId('formula-state-sheet')
const contents = () => document.querySelector('[data-slot="folio-contents"]')!
const keys = () => [...document.querySelectorAll<HTMLElement>('[data-line-key]')]
const course = () => keys().map((one) => one.textContent.replace(/\s+/g, ' '))
const choose = async (words: string) => {
  const line = () => keys().find((one) => one.textContent.includes(words))
  await expect.poll(line).toBeDefined()
  line()!.click()
}

/** created, written, published, and written on since */
const grown = (): FormulaServer => {
  const server = formulaServer()
  server.revision({ origin: 'created', source: '', examples: [] })
  server.revision({ source: 'give 7\n' })
  server.published({ source: 'give 7\n', releaseName: '春季规则' })
  server.revision({ source: SOURCE })
  return server
}

describe('what became of a formula', () => {
  it('is one line of saves and publications, each with what it changed', async () => {
    const server = grown()
    server.uses.push({
      versionNo: 1,
      releaseName: '春季规则',
      batch: { id: 'round', name: '2026 春季测评', status: 'active' },
      item: { id: 'item', title: '学科竞赛' },
    })
    await openFormula(server, { at: '?view=versions' })
    await expect.poll(() => course().length).toBe(5)
    const [draft, last, release, first, begun] = course()
    expect(draft).toContain('当前草稿')
    expect(last).toContain('保存，代码 1 处')
    expect(release).toContain('春季规则')
    expect(first).toContain('示例新增 2 条')
    expect(begun).toContain('新建')
    // it opens on what was published last, and says where that is at work
    await expect.element(sheet).toMatchTextContent('春季规则')
    await page.getByTestId('formula-tab-uses').click()
    await expect.element(page.getByTestId('formula-uses')).toMatchTextContent('学科竞赛')
  })

  it('holds a state against the draft, line by line and example by example', async () => {
    await openFormula(grown(), { at: '?view=release-1' })
    await page.getByTestId('formula-tab-draft').click()
    const changes = page.getByTestId('formula-changes')
    await expect.element(changes).toMatchTextContent('give 7')
    await expect.element(changes).toMatchTextContent('when level is gold: give 3')
    // 7 for either then, and 3 and 2 by now
    await expect
      .poll(() =>
        page
          .getByTestId('formula-score')
          .elements()
          .map((row) => [
            row.hasAttribute('data-moved'),
            ...[...row.querySelectorAll('td')].slice(1).map((one) => one.textContent),
          ]),
      )
      .toEqual([
        [true, '7.00', '3.00'],
        [true, '7.00', '2.00'],
      ])
    await page.getByTestId('formula-tab-whole').click()
    await expect.element(page.getByTestId('formula-state-source')).toMatchTextContent('give 7')
  })

  it('says of two that are the same that they are', async () => {
    const server = formulaServer()
    server.published()
    await openFormula(server, { at: '?view=draft' })
    const same = page.getByTestId('formula-changes-none')
    await expect.element(same).toMatchTextContent('内容相同')
    const [box, seat] = [same.element(), same.element().closest('section')!].map((one) =>
      one.getBoundingClientRect(),
    )
    // in the middle of its place, and not a word at its head
    expect(Math.abs(box!.left + box!.width / 2 - (seat!.left + seat!.width / 2))).toBeLessThan(2)
    expect(box!.height).toBeGreaterThan(seat!.height * 0.7)
  })

  it('makes a version the draft again, and a save by its number', async () => {
    const server = grown()
    await openFormula(server, { at: '?view=release-1' })
    await page.getByTestId('formula-state-restore').click()
    await confirm()
    await expect.element(page.getByText('已恢复为当前草稿。')).toBeVisible()
    expect((await draftModel()).getValue()).toBe('give 7\n')
    await goTo('versions')
    await choose('保存，代码 1 处')
    await page.getByTestId('formula-state-restore').click()
    await confirm()
    await expect.poll(async () => (await draftModel()).getValue()).toBe(SOURCE)
    expect(server.wrote.map(({ payload }) => payload)).toEqual([
      { expectedDraftRevision: 3, from: { kind: 'published-version', versionNo: 1 } },
      { expectedDraftRevision: 4, from: { kind: 'draft-revision', revisionNo: 3 } },
    ])
  })

  it('gives a version another name without publishing it again', async () => {
    const server = formulaServer()
    server.revision()
    server.published()
    await openFormula(server, { at: '?view=release-1' })
    await page.getByTestId('formula-state-more').click()
    await page.getByRole('menuitem', { name: '修改名称与说明' }).click()
    const dialog = page.getByRole('dialog', { name: '编辑版本信息' })
    const name = dialog.getByRole('textbox').first()
    await expect.element(name).toHaveValue('规则 1')
    await name.fill('秋季规则')
    await page.getByTestId('formula-version-info-save').click()
    await expect.poll(() => course().join()).toContain('秋季规则')
    expect(server.versions).toHaveLength(1)
    expect(server.wrote).toMatchObject([{ to: 'updateFormulaVersionInfo' }])
  })

  it('goes a page at a time where there is more than one', async () => {
    const server = grown()
    const { listFormulaHistory } = server.client
    Object.assign(server.client, {
      listFormulaHistory: (request: { query: { cursor?: string } }) =>
        Effect.map(
          listFormulaHistory(request as never) as Effect.Effect<{ items: unknown[] }>,
          (all) =>
            request.query.cursor === undefined
              ? { items: all.items.slice(0, 2), nextCursor: 'more' }
              : { items: all.items.slice(2), nextCursor: null },
        ),
    })
    await openFormula(server, { at: '?view=draft' })
    await expect.poll(() => course().length).toBe(4)
    await page.getByTestId('formula-history-more').click()
    await expect.poll(() => course().at(-1)).toContain('新建')
    await expect.element(page.getByTestId('formula-history-more')).not.toBeInTheDocument()
  })
})

describe('looking back', () => {
  it('costs nothing that is unsaved, and replacing it is asked about', async () => {
    const server = grown()
    await openFormula(server)
    const model = await draftModel()
    typeInto(model, '# mine\n')
    await goTo('versions')
    await page.getByTestId('formula-state-restore').click()
    await page.getByTestId('confirm-dismiss').click()
    expect(server.wrote).toEqual([])
    await goTo('code')
    expect(model.getValue()).toBe('# mine\n' + SOURCE)
    await goTo('versions')
    await page.getByTestId('formula-state-restore').click()
    await confirm()
    await expect.poll(async () => (await draftModel()).getValue()).toBe('give 7\n')
  })

  it.each([
    ['a version', '?view=release-9'],
    ['a save', '?view=revision-9'],
  ])('at %s that is not there says so, and leads on to the others', async (_, at) => {
    const server = grown()
    await openFormula(server, { at })
    await expect
      .poll(() =>
        document.querySelector('[data-slot="resource-state"]')?.getAttribute('data-state'),
      )
      .toBe('missing')
    await choose('当前草稿')
    await expect.element(page.getByTestId('formula-changes')).toBeVisible()
    expect(addressNow()).toBe(`/assessment/formulas/${server.id}?view=draft`)
  })

  it('says when there is nothing to look back at', async () => {
    const server = formulaServer({ draft: { ...CONTENT, source: '' } })
    await openFormula(server, { at: '?view=versions' })
    await expect.poll(course).toHaveLength(1)
    await expect.element(sheet).toMatchTextContent('当前草稿')
  })

  it('says that the list could not be read, and not that there is nothing', async () => {
    const server = grown()
    server.client.listFormulaHistory = () => Effect.fail(apiError('SERVICE_UNAVAILABLE')) as never
    await openFormula(server, { at: '?view=versions' })
    await expect
      .poll(() => contents().querySelector('[data-slot="resource-state"]'), { timeout: 12_000 })
      .not.toBeNull()
    await expect.element(page.getByRole('button', { name: '重试' })).toBeVisible()
  }, 20_000)
})

it('goes one after the other on a phone, each on the whole window', async () => {
  await page.viewport(390, 844)
  const server = grown()
  await openFormula(server)
  await page.getByTestId('formula-more').click()
  await page.getByTestId('formula-versions-open').click()
  await page.getByText('春季规则').click()
  await expect.element(sheet).toBeVisible()
  await page.getByRole('button', { name: '返回' }).click()
  await expect.element(page.getByText('当前草稿')).toBeVisible()
})
