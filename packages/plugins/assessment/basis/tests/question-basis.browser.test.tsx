import { Effect } from 'effect'
import { beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { QuestionBasisContext } from '@qualy/plugin-assessment/surfaces'
import QuestionBasis from '../src/client/question/QuestionBasis.tsx'
import {
  BATCH,
  bound,
  CHARTERS,
  dictionary,
  found,
  ITEM,
  point,
  questionServer,
  type QuestionServer,
} from './support/question.tsx'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import * as m from '#messages'

// What one question is judged by, as whoever runs the round puts it together.

const context: QuestionBasisContext = {
  batchId: BATCH,
  item: ITEM,
  editable: true,
  row: ({ label, children }) => (
    <section aria-label={label} style={{ padding: 12 }}>
      {children}
    </section>
  ),
}

const open = (server: QuestionServer, more: Partial<QuestionBasisContext> = {}) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      assessmentBasis: server.answers,
    }),
    route: '/',
    routes: [{ path: '/', element: <QuestionBasis context={{ ...context, ...more }} /> }],
  })

const [HANDBOOK, FILING] = CHARTERS
const HOURS = found(1, '第三条', { topic: '时长', body: '每次记录不少于 2 小时。' })
const YEARLY = found(2, '第四条', { topic: '上限', body: '全年不超过 90 小时。' })
const STAMP = found(3, '第二条', { topic: '盖章', body: '归档材料须盖章。' }, FILING)
const LIBRARY = [HOURS, YEARLY, STAMP]

const boundRows = () => page.getByTestId('bound-clause')
const names = () =>
  boundRows()
    .elements()
    .map((row) => row.querySelector('span')?.textContent)
const picking = () => page.getByTestId('pick-clauses')
const lines = () => picking().getByTestId('pick-clause')
const go = () => picking().getByRole('button', { name: '引用', exact: true })

beforeEach(() => page.viewport(1280, 800))

describe('the clauses a question is judged by', () => {
  it('are ticked in any charter the round may refer to, or found by what they say', async () => {
    const server = questionServer({ library: LIBRARY })
    await open(server)
    await page.getByTestId('pick-clauses-open').click()
    // the first charter is open, and nothing is ticked for anybody
    await expect.poll(() => lines().elements().length).toBe(2)
    await expect.element(go()).toBeDisabled()
    await lines().first().click()
    await picking().getByTestId('pick-charter').nth(1).click()
    await expect.poll(() => lines().elements().length).toBe(1)
    await lines().first().click()
    // words that stand in a clause lead to it, whatever charter it is of
    await picking().getByRole('searchbox').fill('全年')
    await expect
      .poll(() =>
        lines()
          .elements()
          .map((one) => one.textContent),
      )
      .toEqual([expect.stringContaining(`《${HANDBOOK.title}》`)])
    await lines().first().click()
    await expect
      .poll(() => picking().getByTestId('work-says').element().textContent)
      .toContain('3 条')
    await go().click()
    await expect.poll(names).toEqual(['第三条', '第二条', '第四条'])
    expect(server.sent).toEqual([
      {
        to: 'putQuestionClauses',
        payload: { token: null, clauseIds: [HOURS.id, STAMP.id, YEARLY.id] },
      },
    ])
  })

  it('are looked for by a model only once somebody asks, and never chosen by it', async () => {
    const server = questionServer({
      library: LIBRARY,
      assisted: true,
      related: [
        { ...YEARLY, about: { kind: 'worth' } },
        { ...HOURS, about: { kind: 'field', name: '记录时长' } },
      ],
    })
    await open(server)
    await expect.element(page.getByTestId('pick-clauses-open')).toBeVisible()
    expect(server.sent).toEqual([])
    await page.getByRole('button', { name: '查找相关条款' }).click()
    await expect.poll(() => lines().elements().length).toBe(2)
    expect(lines().nth(1).element().textContent).toContain('与「记录时长」有关')
    await expect.element(go()).toBeDisabled()
    await lines().nth(1).click()
    await go().click()
    await expect.poll(names).toEqual(['第三条'])
    // asked once, however often it was drawn
    expect(server.sent.filter(({ to }) => to === 'proposeQuestionClauses')).toHaveLength(1)
  })

  it('may be asked about again where the model gave no answer', async () => {
    const server = questionServer({
      library: LIBRARY,
      assisted: true,
      related: [{ ...HOURS, about: { kind: 'whole' } }],
    })
    server.instead.set(
      'proposeQuestionClauses',
      Effect.fail(apiError('ASSESSMENT_BASIS_NO_MODEL', { reason: 'busy' })),
    )
    await open(server)
    await page.getByRole('button', { name: '查找相关条款' }).click()
    await picking().getByRole('button', { name: '重新查找' }).click()
    await expect.poll(() => lines().elements().length).toBe(1)
  })

  const LATER = { id: 'later', number: 2, label: '勘误：第三条' }
  const changed = bound(HOURS, {
    later: {
      ...LATER,
      how: 'changed',
      now: { ...HOURS, id: found(11, '第三条').id, body: '每次记录不少于 3 小时。' },
    },
  })
  const gone = bound(YEARLY, { later: { ...LATER, how: 'removed', now: null } })
  const seeChanges = () => page.getByRole('button', { name: m.basis_seeChanges() })

  it('go over to a later edition together, or stay in the one they are of', async () => {
    const server = questionServer({ library: LIBRARY, clauses: [changed, gone] })
    await open(server)
    await expect
      .element(page.getByText(m.basis_later({ title: '记录办法', name: LATER.label, count: 2 })))
      .toBeVisible()
    await seeChanges().click()
    const dialog = page.getByRole('dialog')
    const lines = dialog.getByTestId('clause-change')
    await expect
      .poll(() => lines.elements().map((one) => one.dataset['how']))
      .toEqual(['changed', 'removed'])
    expect([...dialog.element().querySelectorAll('s, ins')].map((one) => one.textContent)).toEqual([
      '2',
      '3',
    ])
    // one that is not there any more is said to be gone, and goes with the rest
    await expect.element(lines.nth(1).getByText(m.change_removed())).toBeVisible()
    await dialog.getByTestId('update-clauses').click()
    await expect
      .poll(() => server.sent.at(-1))
      .toEqual({
        to: 'followCharterEdition',
        payload: { charterId: HANDBOOK.id, editionId: LATER.id, follow: true },
      })
    await expect.element(seeChanges()).not.toBeInTheDocument()
    await expect.poll(names).toEqual(['第三条'])
  })

  it('stay in the edition they are of once somebody says so', async () => {
    const server = questionServer({ library: LIBRARY, clauses: [changed, gone] })
    await open(server)
    await seeChanges().click()
    await page.getByRole('button', { name: m.update_keep() }).click()
    await expect
      .poll(() => server.sent.at(-1)?.payload)
      .toEqual({ charterId: HANDBOOK.id, editionId: LATER.id, follow: false })
    await expect.element(seeChanges()).not.toBeInTheDocument()
    await expect.poll(names).toEqual(['第三条', '第四条'])
  })

  it('are not spoken of where a later edition says the same of all of them', async () => {
    const same = bound(HOURS, { later: { ...LATER, how: 'same', now: HOURS } })
    await open(questionServer({ library: LIBRARY, clauses: [same] }))
    await expect.poll(names).toEqual(['第三条'])
    expect(seeChanges().elements()).toHaveLength(0)
  })

  it('go over to next year’s charter, each to the one somebody confirms for it', async () => {
    const [mine, yours] = [
      found(21, '第三条', { body: '每次记录不少于 3 小时。' }, FILING),
      found(22, '第九条', { body: '归档后不得修改。' }, FILING),
    ]
    const server = questionServer({
      library: [...LIBRARY, mine, yours],
      clauses: [
        bound(STAMP),
        bound(HOURS, { withdrawn: true }),
        bound(YEARLY, { withdrawn: true }),
      ],
    })
    await open(server)
    await page.getByRole('button', { name: m.move_title() }).click()
    const dialog = page.getByRole('dialog')
    const confirm = dialog.getByTestId('move-clauses')
    await dialog.getByRole('combobox', { name: m.move_to() }).click()
    await page.getByRole('option', { name: /归档细则/ }).click()
    const pairs = dialog.getByTestId('clause-pair')
    await expect.poll(() => pairs.elements().length).toBe(2)
    // what was found is there to be confirmed, with what is new in it lit
    const beside = (name: string) => dialog.getByRole('combobox', { name: m.move_clause({ name }) })
    await expect.element(beside('第三条')).toHaveValue('第三条')
    expect(
      [...pairs.nth(0).element().querySelectorAll('ins')].map((one) => one.textContent),
    ).toEqual(['3'])
    // and what was not waits for somebody
    await expect.element(beside('第四条')).toHaveValue('')
    await expect.element(confirm).toBeDisabled()
    await beside('第四条').click()
    await page.getByRole('option', { name: m.move_letGo() }).click()
    await expect.element(confirm).toBeEnabled()
    await beside('第四条').click()
    await userEvent.keyboard('不得修改')
    await page.getByRole('option', { name: /第九条/ }).click()
    await confirm.click()
    await expect
      .poll(() => server.sent.at(-1))
      .toEqual({
        to: 'putQuestionClauses',
        payload: { token: 'list-0', clauseIds: [STAMP.id, mine.id, yours.id] },
      })
    await expect.element(dialog).not.toBeInTheDocument()
    await expect.poll(names).toEqual(['第二条', '第三条', '第九条'])
  })

  it('are let go of where they stand', async () => {
    const server = questionServer({
      library: LIBRARY,
      clauses: [bound(HOURS), bound(YEARLY)],
    })
    await open(server)
    await page.getByRole('button', { name: '取消引用第三条' }).click()
    await expect.poll(names).toEqual(['第四条'])
    expect(server.sent.at(-1)!.payload).toEqual({ token: 'list-0', clauseIds: [YEARLY.id] })
  })
})

describe('the dictionaries names are looked up in', () => {
  const [NAMES, PLACES] = [dictionary(1, '名称目录'), dictionary(2, '单位名录', { rows: 38 })]

  it('are ticked together and referred to at once', async () => {
    const server = questionServer({ shelf: [NAMES, PLACES] })
    await open(server)
    await page.getByTestId('pick-dictionaries-open').click()
    const choices = page.getByTestId('pick-dictionary')
    await expect.poll(() => choices.elements().length).toBe(2)
    await choices.nth(1).click()
    await page.getByRole('button', { name: '引用 1 个' }).click()
    await expect
      .poll(() =>
        page
          .getByTestId('bound-dictionary')
          .elements()
          .map((one) => one.textContent),
      )
      .toEqual([expect.stringContaining('单位名录')])
    expect(server.sent).toEqual([
      {
        to: 'putQuestionDictionaries',
        payload: { token: null, dictionaryIds: [PLACES.id] },
      },
    ])
  })

  it('stay as they were until somebody follows a later edition, or says not to', async () => {
    const later = { number: 2, label: '2027年版', added: 3, removed: 1, changed: 4, columns: 0 }
    const server = questionServer({ dictionaries: [{ ...NAMES, later }] })
    await open(server)
    await expect.element(page.getByText(/新增 3 行，修改 4 行，删除 1 行/)).toBeVisible()
    await expect.element(page.getByText(/2027年版/)).toBeVisible()
    await page.getByRole('button', { name: m.lists_keep() }).click()
    await expect
      .poll(() => server.sent.at(-1))
      .toEqual({
        to: 'followDictionaryEdition',
        payload: { follow: [], keep: [NAMES.id] },
      })
    await expect.element(page.getByText(/新增 3 行/)).not.toBeInTheDocument()
  })
})

describe('the review points of a question', () => {
  it('are drafted from what it goes by, and only those somebody ticked are taken', async () => {
    const own = point(1, '记录须有本人签名。')
    const server = questionServer({
      points: [own],
      assisted: true,
      drafted: {
        points: [
          { kind: 'condition', text: '每次记录不少于 2 小时。', from: [HOURS], odd: false },
          { kind: 'method', text: '全年最多按 80 小时计算。', from: [YEARLY], odd: true },
        ],
        questions: [{ about: '跨年度的记录怎么计算', why: '引用的条款没有说明' }],
      },
    })
    await open(server)
    await page.getByRole('button', { name: 'AI 起草' }).click()
    const drafts = page.getByTestId('draft-point')
    await expect.poll(() => drafts.elements().length).toBe(2)
    expect(drafts.first().element().textContent).toContain('《记录办法》第三条')
    // a number none of the clauses has is for somebody to look at first
    await expect.element(drafts.nth(0).getByRole('checkbox')).toBeChecked()
    await expect.element(drafts.nth(1).getByRole('checkbox')).not.toBeChecked()
    await expect.element(page.getByText(/跨年度的记录怎么计算/)).toBeVisible()
    await page.getByTestId('draft-points-take').click()
    await expect
      .poll(() => server.sent.at(-1))
      .toEqual({
        to: 'putQuestionReviewPoints',
        payload: {
          token: 'list-0',
          points: [
            { id: own.id, kind: own.kind, text: own.text },
            { kind: 'condition', text: '每次记录不少于 2 小时。' },
          ],
        },
      })
    await expect.poll(() => page.getByTestId('review-point').elements().length).toBe(2)
  })
})

describe('a question that is not to be changed, or not there yet', () => {
  it('shows what it goes by and offers nothing', async () => {
    const server = questionServer({
      assisted: true,
      clauses: [bound(HOURS)],
      points: [point(1, '记录须有本人签名。')],
    })
    await open(server, { editable: false })
    await expect.poll(names).toEqual(['第三条'])
    await expect.element(page.getByText('记录须有本人签名。')).toBeVisible()
    expect(page.getByRole('button').elements()).toHaveLength(0)
  })

  it('is to be saved first', async () => {
    await open(questionServer(), { item: null })
    await expect.element(page.getByText(/保存项目后可以引用/)).toBeVisible()
    await userEvent.keyboard('{Tab}')
    expect(page.getByRole('button').elements()).toHaveLength(0)
  })
})
