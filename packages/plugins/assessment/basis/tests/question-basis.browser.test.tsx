import { type ReactNode, useState } from 'react'
import { Effect } from 'effect'
import { beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type {
  HeldPart,
  QuestionBasisContext,
  QuestionChange,
} from '@qualy/plugin-assessment/surfaces'
import QuestionBasis from '../src/client/question/QuestionBasis.tsx'
import { type KeptBasis, PART, type SentBasis } from '../src/question/words.ts'
import {
  BATCH,
  bound,
  CHARTERS,
  dictionary,
  found,
  ITEM,
  point,
  PUBLISHED,
  questionServer,
  type QuestionServer,
  row,
} from './support/question.tsx'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import * as m from '#messages'

// What one question is judged by, as whoever runs the round puts it together
// on the question's own page: nothing is saved by itself, it is handed to the
// question and goes with it.

const [HANDBOOK, FILING] = CHARTERS
const HOURS = found(1, '第三条', { topic: '时长', body: '每次记录不少于 2 小时。' })
const YEARLY = found(2, '第四条', { topic: '上限', body: '全年不超过 90 小时。' })
const STAMP = found(3, '第二条', { topic: '盖章', body: '归档材料须盖章。' }, FILING)
const LIBRARY = [HOURS, YEARLY, STAMP]

const QUESTION = {
  title: ITEM.title,
  scoreGroupId: '',
  maxEntries: null,
  itemType: 'evidence',
  config: {
    entryChannels: ['participant'],
    formConfig: { fields: [] },
    scoringConfig: {},
    reviewPolicy: {},
    displayConfig: { basis: '每次记录计 0.5 分。' },
  },
}

/** what the question was handed last, as it would be sent */
let parts: Readonly<Record<string, HeldPart>> = {}
const handed = () => (parts[PART]?.sent ?? null) as SentBasis | null

const Row = ({ name, note, children }: { name: string; note?: unknown; children: ReactNode }) => (
  <section aria-label={name} style={{ padding: 12 }}>
    <span data-testid="note-of">{note as string}</span>
    {children}
  </section>
)

/** the pages of a question around it, which keep what was changed until that is saved */
function Page({
  item = ITEM,
  readOnly = false,
  sortable = false,
  refused = [],
  putBack,
}: {
  item?: QuestionBasisContext['item']
  readOnly?: boolean
  sortable?: boolean
  /** where in it the last save found something it could not take */
  refused?: readonly string[]
  /** an earlier version of it, once somebody puts it back */
  putBack?: Readonly<Record<string, unknown>>
}) {
  const [held, setHeld] = useState<Readonly<Record<string, HeldPart>>>({})
  const [backing, setBacking] = useState(false)
  parts = held
  const onPart = (key: string, part: HeldPart | null) =>
    setHeld(({ [key]: _, ...others }) => (part === null ? others : { ...others, [key]: part }))
  const at = { batchId: BATCH, item, parts: held }
  const desk = { readOnly, question: QUESTION, onPart, refused: { [PART]: refused } }
  const now = Object.fromEntries(Object.entries(held).map(([key, part]) => [key, part.held]))
  return (
    <div style={{ width: 'min(100%, 900px)' }}>
      <QuestionBasis
        context={{
          ...at,
          shown: { kind: 'document', part: (part) => <Row key={part.name} {...part} />, ...desk },
        }}
      />
      <QuestionBasis context={{ ...at, shown: { kind: 'notes', sortable, ...desk } }} />
      <QuestionBasis
        context={{
          ...at,
          shown: {
            kind: 'changes',
            was: null,
            now,
            draw: (changes) => changes.map((change, n) => <Told key={n} change={change} />),
          },
        }}
      />
      {putBack !== undefined && (
        <button type="button" onClick={() => setBacking(true)}>
          恢复
        </button>
      )}
      {backing && (
        <QuestionBasis
          context={{
            ...at,
            shown: {
              kind: 'restored',
              kept: putBack!,
              onPart,
              onEnd: () => setBacking(false),
            },
          }}
        />
      )}
    </div>
  )
}
const Told = ({ change: { kind, name, from, to } }: { change: QuestionChange }) => (
  <p data-testid="told">{[kind, name, from, to].filter((one) => one !== undefined).join(' | ')}</p>
)
const told = () =>
  page
    .getByTestId('told')
    .elements()
    .map((one) => one.textContent)

const open = (server: QuestionServer, page_: Parameters<typeof Page>[0] = {}) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      assessmentBasis: server.answers,
    }),
    route: '/',
    routes: [{ path: '/', element: <Page {...page_} /> }],
  })

const cited = () =>
  page
    .getByTestId('cited-clause')
    .elements()
    .map((one) => one.querySelector('button span')?.textContent)
const add = () => page.getByTestId('cite-add')
const news = () => page.getByTestId('basis-news')
const picking = () => page.getByTestId('pick-clauses')
const lines = () => picking().getByTestId('pick-clause')
const go = () => picking().getByRole('button', { name: m.pick_go(), exact: true })
/** a charter among those there are to choose from */
const charter = (name: string) => picking().getByRole('radio', { name: new RegExp(name) })
/** what was asked of the server besides reading */
const askedOf = (server: QuestionServer) => server.sent.map(({ to }) => to)

beforeEach(async () => {
  parts = {}
  await page.viewport(1280, 900)
})

/** how a model can leave somebody without an answer */
const UNANSWERED = [
  ['gave no answer', apiError('ASSESSMENT_BASIS_NO_MODEL', { reason: 'busy' })],
  ['could not be reached', { _tag: 'HttpClientError', reason: { _tag: 'TransportError' } }],
] as const

describe('the clauses a question is judged by', () => {
  it('are ticked in any charter the round may refer to, or found by what they say', async () => {
    const server = questionServer({ library: LIBRARY })
    await open(server)
    await add().click()
    // the first charter is open, and nothing is ticked for anybody
    await expect.poll(() => lines().elements().length).toBe(2)
    await expect.element(go()).toBeDisabled()
    await lines().first().click()
    await charter(FILING.title).click()
    await expect.poll(() => lines().elements().length).toBe(1)
    await lines().first().click()
    // words that stand in a clause lead to it, whatever charter it is of
    await picking().getByRole('searchbox').fill('全年')
    await expect.poll(() => lines().elements().length).toBe(1)
    await expect.element(picking().getByText(`《${HANDBOOK.title}》`)).toBeVisible()
    await lines().first().click()
    await expect.element(picking().getByTestId('work-says')).toMatchTextContent('3 条')
    await go().click()
    await expect.poll(cited).toEqual(['第三条', '第四条', '第二条'])
    // it is the question's to save, and nothing was written by itself
    expect(handed()).toEqual({
      clauses: [HOURS.id, STAMP.id, YEARLY.id],
      open: [],
      dictionaries: [],
      points: [],
    })
    expect(askedOf(server)).toEqual([])
    expect(told()).toEqual([
      'added | 《记录办法》引用的条款 | 第三条、第四条',
      'added | 《归档细则》引用的条款 | 第二条',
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
    await expect.element(add()).toBeVisible()
    expect(server.sent).toEqual([])
    await page.getByRole('button', { name: m.pick_related() }).click()
    await expect.poll(() => lines().elements().length).toBe(2)
    await expect.element(picking().getByText('与“记录时长”有关')).toBeVisible()
    await expect.element(go()).toBeDisabled()
    await lines().nth(1).click()
    await go().click()
    await expect.poll(cited).toEqual(['第三条'])
    // asked once, however often it was drawn, and of the question as it stands there
    expect(server.sent).toEqual([
      {
        to: 'proposeClauses',
        payload: {
          question: expect.objectContaining({ itemId: ITEM.id, title: ITEM.title }) as unknown,
        },
      },
    ])
  })

  it.each(UNANSWERED)('may be asked about again where the model %s', async (_, failure) => {
    const server = questionServer({
      library: LIBRARY,
      assisted: true,
      related: [{ ...HOURS, about: { kind: 'whole' } }],
    })
    server.instead.set('proposeClauses', Effect.fail(failure))
    await open(server)
    await page.getByRole('button', { name: m.pick_related() }).click()
    await picking().getByRole('button', { name: m.pick_again() }).click()
    await expect.poll(() => lines().elements().length).toBe(1)
  })

  const LATER = { id: 'later', number: 2, label: '勘误：第三条', publishedAt: PUBLISHED }
  const revised = found(11, '第三条', { topic: '时长', body: '每次记录不少于 3 小时。' })
  const changed = bound(HOURS, { later: { ...LATER, how: 'changed', now: revised } })
  const gone = bound(YEARLY, { later: { ...LATER, how: 'removed', now: null } })
  const later = () => page.getByTestId('later-charter')

  it('go over to a later edition together, once they were read against it', async () => {
    const server = questionServer({ library: LIBRARY, clauses: [changed, gone] })
    await open(server)
    await news().click()
    const changes = later().getByTestId('later-clause')
    await expect.poll(() => changes.elements().length).toBe(2)
    // what is otherwise in a clause is marked on both sides of it
    expect(
      [...changes.first().element().querySelectorAll('del, ins')].map((one) => one.textContent),
    ).toEqual(['2', '3'])
    // one that is not there any more is said to be gone, and goes with the rest
    await expect.element(changes.nth(1).getByText(m.later_gone())).toBeVisible()
    await later().getByRole('button', { name: m.later_take() }).click()
    await expect.poll(cited).toEqual(['第三条'])
    expect(handed()!.clauses).toEqual([revised.id])
    expect(news().elements()).toHaveLength(0)
    expect(told()).toEqual([
      'changed | 《记录办法》引用的条款 | 第三条、第四条 | 第三条',
      'changed | 《记录办法》的版本 | 第 1 版 | 勘误：第三条',
    ])
  })

  it('are told of a later edition for as long as nobody takes it', async () => {
    await open(questionServer({ library: LIBRARY, clauses: [changed, gone] }))
    await news().click()
    await later().getByRole('button', { name: m.later_keep() }).click()
    await expect.element(later()).not.toBeInTheDocument()
    await expect.element(news()).toBeVisible()
    await expect.poll(cited).toEqual(['第三条', '第四条'])
    expect(handed()).toBeNull()
  })

  it('are not spoken of where a later edition says the same of all of them', async () => {
    const same = bound(HOURS, { later: { ...LATER, how: 'same', now: HOURS } })
    await open(questionServer({ library: LIBRARY, clauses: [same] }))
    await expect.poll(cited).toEqual(['第三条'])
    expect(news().elements()).toHaveLength(0)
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
    // a charter that is out of use says so, and leads to what comes instead of it
    await news().click()
    const window = page.getByTestId('move-clauses')
    const confirm = window.getByRole('button', { name: m.move_go() })
    await window.getByRole('combobox', { name: m.move_to() }).click()
    await page.getByRole('option', { name: /归档细则/ }).click()
    const pairs = window.getByTestId('clause-pair')
    await expect.poll(() => pairs.elements().length).toBe(2)
    // what was found is there to be confirmed, with what is new in it lit
    const beside = (name: string) => window.getByRole('combobox', { name: m.move_clause({ name }) })
    await expect.element(beside('第三条')).toHaveValue('第三条')
    expect(
      [...pairs.nth(0).element().querySelectorAll('ins')].map((one) => one.textContent),
    ).toEqual(['3'])
    // and what was not waits for somebody
    await expect.element(beside('第四条')).toHaveValue('')
    await expect.element(confirm).toBeDisabled()
    await expect.element(window.getByTestId('work-says')).toMatchTextContent('1 条')
    await beside('第四条').click()
    await page.getByRole('option', { name: m.move_letGo() }).click()
    await expect.element(confirm).toBeEnabled()
    await beside('第四条').click()
    await userEvent.keyboard('不得修改')
    await page.getByRole('option', { name: /第九条/ }).click()
    await confirm.click()
    await expect.element(window).not.toBeInTheDocument()
    await expect.poll(cited).toEqual(['第二条', '第三条', '第九条'])
    expect(handed()!.clauses).toEqual([STAMP.id, mine.id, yours.id])
  })

  it('are let go of where they stand, one of them or all of a charter', async () => {
    await open(
      questionServer({ library: LIBRARY, clauses: [bound(HOURS), bound(YEARLY), bound(STAMP)] }),
    )
    await page.getByRole('button', { name: m.basis_leave({ name: '第三条' }) }).click()
    await expect.poll(cited).toEqual(['第四条', '第二条'])
    expect(handed()!.clauses).toEqual([YEARLY.id, STAMP.id])
    await page.getByTestId('cited-charter').nth(1).getByTestId('cite-more').click()
    await page.getByRole('menuitem', { name: m.cite_leave() }).click()
    await expect.poll(cited).toEqual(['第四条'])
    expect(handed()!.clauses).toEqual([YEARLY.id])
  })

  it('are open to everybody by themselves, or with the whole of the charter', async () => {
    await open(questionServer({ clauses: [bound(HOURS), bound(STAMP)] }))
    const scope = page.getByTestId('cite-scope')
    await scope.first().click()
    const choice = (name: string) => page.getByRole('radio', { name: new RegExp(`^${name}`) })
    // each says what it opens
    await expect
      .element(choice(m.cite_scopeClauses()))
      .toMatchTextContent(m.cite_scopeClausesSays())
    await choice(m.cite_scopeWhole()).click()
    // of that charter, and of no other
    expect(handed()!.open).toEqual([HANDBOOK.id])
    await expect.element(scope.first()).toMatchTextContent(m.cite_scopeWhole())
    await expect.element(scope.nth(1)).toMatchTextContent(m.cite_scopeClauses())
    expect(told()).toEqual([
      `changed | 《记录办法》的公开范围 | ${m.cite_scopeClauses()} | ${m.cite_scopeWhole()}`,
    ])
    // and taken back, nothing of it is changed any more
    await scope.first().click()
    await choice(m.cite_scopeClauses()).click()
    await expect.poll(handed).toBeNull()
  })

  it('are read at length in a window, and in the file only where that is open', async () => {
    const long = Array.from({ length: 9 }, (_, at) =>
      bound(
        found(30 + at, `第${String(30 + at)}条`, { body: '条文。'.repeat(at === 4 ? 600 : 3) }),
      ),
    )
    await open(
      questionServer({ clauses: [...long, bound(STAMP, { open: true })], library: LIBRARY }),
    )
    // a charter with many of them shows the first ones, and the rest once they are asked for
    await expect.poll(() => cited().length).toBe(7)
    await page.getByRole('button', { name: m.cite_rest({ count: 3 }) }).click()
    await expect.poll(() => cited().length).toBe(10)
    // however long one of them is, it takes a few lines there
    const tall = page.getByTestId('cited-clause').nth(4)
    expect(tall.element().getBoundingClientRect().height).toBeLessThan(140)
    await page.getByRole('button', { name: m.cite_read({ name: '第34条' }) }).click()
    const window = page.getByTestId('clause-window')
    await expect.element(window.getByRole('heading', { name: /第34条/ })).toBeInViewport()
    expect(window.getByRole('radio', { name: m.paper_title() }).elements()).toHaveLength(0)
    await window.getByRole('button', { name: new RegExp(`^${FILING.title}`) }).click()
    await window.getByRole('radio', { name: m.paper_title() }).click()
    await expect.element(window.getByText('第四条 全年不超过 90 小时。')).toBeVisible()
  })
})

describe('the dictionaries names are looked up in', () => {
  const [NAMES, PLACES] = [dictionary(1, '名称目录'), dictionary(2, '单位名录', { rows: 38 })]
  const listed = () =>
    page
      .getByTestId('cited-dictionary')
      .elements()
      .map((one) => one.querySelector('button')?.textContent)
  const wanted = ({ id, editionId }: { id: string; editionId: string }) => ({ id, editionId })

  it('are looked into, ticked together and referred to at once', async () => {
    const server = questionServer({
      shelf: [NAMES, PLACES],
      whole: [row(1, '甲单位', 'x', 'same'), row(2, '乙单位', 'y', 'same')],
    })
    await open(server)
    await page.getByTestId('cite-dictionary').click()
    const window = page.getByTestId('pick-dictionaries')
    const take = window.getByRole('button', { name: m.pick_go(), exact: true })
    // looking into one takes none of them
    await window.getByRole('radio', { name: /单位名录/ }).click()
    await expect.element(window.getByRole('table')).toMatchTextContent(/甲单位.*乙单位/)
    await expect.element(take).toBeDisabled()
    await window.getByRole('checkbox', { name: m.lists_take({ name: '单位名录' }) }).click()
    await window.getByRole('checkbox', { name: m.lists_take({ name: '名称目录' }) }).click()
    await take.click()
    await expect.poll(listed).toEqual(['单位名录', '名称目录'])
    expect(handed()!.dictionaries).toEqual([PLACES, NAMES].map(wanted))
    expect(askedOf(server)).toEqual([])
  })

  it('stay as they were until somebody takes a later edition', async () => {
    const later = {
      editionId: dictionary(9, '').editionId,
      number: 2,
      label: '2027年版',
      publishedAt: PUBLISHED,
      added: 1,
      removed: 1,
      changed: 1,
      columns: 0,
    }
    const cells = (n: string, l = '') => ({ n, l })
    const server = questionServer({
      dictionaries: [{ ...NAMES, later }],
      rowChanges: [
        { key: 'a', was: cells('甲项'), now: cells('甲项（新）') },
        { key: 'b', was: null, now: cells('乙项') },
        { key: 'c', was: cells('丙项'), now: null },
      ],
    })
    await open(server)
    await news().click()
    const window = page.getByTestId('later-dictionary')
    await expect.element(window).toMatchTextContent('3 行有变化')
    const rows = window.getByRole('row')
    // the head, and a row to each
    await expect.poll(() => rows.elements().length).toBe(4)
    await window.getByRole('radio', { name: /^新增/ }).click()
    await expect.poll(() => rows.elements().length).toBe(2)
    await expect.element(rows.nth(1)).toMatchTextContent('乙项')
    await window.getByRole('button', { name: m.later_keep() }).click()
    await expect.element(window).not.toBeInTheDocument()
    expect(handed()).toBeNull()
    await news().click()
    await window.getByRole('button', { name: m.later_take() }).click()
    await expect
      .poll(() => handed()?.dictionaries)
      .toEqual([{ id: NAMES.id, editionId: later.editionId }])
    expect(news().elements()).toHaveLength(0)
    expect(told()).toEqual(['changed | 业务字典“名称目录” | 第 1 版 | 2027年版'])
  })

  it('are read where they stand, and let go of there', async () => {
    const many = Array.from({ length: 12 }, (_, at) => row(at, `名称${String(at)}`, 'x', 'same'))
    await open(questionServer({ dictionaries: [NAMES, PLACES], whole: many }))
    await page.getByRole('button', { name: '名称目录', exact: true }).click()
    const window = page.getByTestId('dictionary-window')
    await expect.poll(() => window.getByRole('row').elements().length).toBe(13)
    await window.getByRole('searchbox').fill('名称3')
    await expect.poll(() => window.getByRole('row').elements().length).toBe(2)
    await window.getByRole('button', { name: '关闭' }).click()
    await page.getByRole('button', { name: m.basis_leave({ name: '名称目录' }) }).click()
    await expect.poll(listed).toEqual(['单位名录'])
    expect(handed()!.dictionaries).toEqual([wanted(PLACES)])
  })
})

describe('what a save could not take', () => {
  it('is marked where it stands, with the way out in sight', async () => {
    const many = Array.from({ length: 9 }, (_, at) =>
      bound(found(30 + at, `第${String(30 + at)}条`, { topic: '', body: '条文。' })),
    )
    await open(
      questionServer({ clauses: many, dictionaries: [dictionary(1, '甲'), dictionary(2, '乙')] }),
      // one that is not among the first ones there are to see
      { refused: ['clauses.8', 'dictionaries.1'] },
    )
    const marked = page.getByTestId('cite-refused')
    await expect.poll(() => marked.elements().length).toBe(2)
    await expect
      .element(page.getByTestId('cited-clause').nth(8))
      .toMatchTextContent(m.cite_refused())
    await expect
      .element(page.getByTestId('cited-dictionary').nth(1))
      .toMatchTextContent(m.cite_refused())
    await page.getByRole('button', { name: m.basis_leave({ name: '第38条' }) }).click()
    expect(handed()!.clauses).toHaveLength(8)
  })
})

describe('the review points of a question', () => {
  const OWN = [point(1, '记录须有本人签名。'), point(2, '按落款日期认定。', 'method')]
  const notes = (kind: 'condition' | 'method') => page.getByTestId(`notes-${kind}`)
  const written = (kind: 'condition' | 'method') =>
    notes(kind)
      .getByRole('textbox')
      .elements()
      .map((one) => (one as HTMLTextAreaElement).value)
  const sent = () => handed()?.points.map(({ id, kind, text }) => [id, kind, text])

  it('are written where they stand, one after another', async () => {
    await open(questionServer({ points: OWN }))
    await notes('condition').getByRole('textbox').first().click()
    await userEvent.keyboard('{End}{Enter}')
    // one with nothing in it is none yet
    await expect.poll(() => written('condition')).toEqual(['记录须有本人签名。', ''])
    expect(handed()).toBeNull()
    await userEvent.keyboard('须写明起止时间。{Enter}')
    await userEvent.keyboard('须盖章。')
    await expect
      .poll(() => written('condition'))
      .toEqual(['记录须有本人签名。', '须写明起止时间。', '须盖章。'])
    expect(sent()).toEqual([
      [OWN[0]!.id, 'condition', '记录须有本人签名。'],
      [undefined, 'condition', '须写明起止时间。'],
      [undefined, 'condition', '须盖章。'],
      [OWN[1]!.id, 'method', '按落款日期认定。'],
    ])
    expect(told()).toEqual([
      'added | 审核要点（认定条件） | 须写明起止时间。',
      'added | 审核要点（认定条件） | 须盖章。',
    ])
  })

  it('go back to the one before with nothing in them, and are gone', async () => {
    await open(questionServer({ points: OWN }))
    await page.getByTestId('note-add-condition').click()
    await userEvent.keyboard('{Backspace}')
    await expect.poll(() => written('condition')).toEqual(['记录须有本人签名。'])
    await expect.element(notes('condition').getByRole('textbox')).toHaveFocus()
    // one that is emptied is left out, and what was there before is there again once it is back
    await notes('condition').getByRole('textbox').fill('')
    await expect.poll(sent).toEqual([[OWN[1]!.id, 'method', '按落款日期认定。']])
    await notes('condition').getByRole('textbox').fill('记录须有本人签名。')
    await expect.poll(handed).toBeNull()
  })

  it('are turned into the other kind, or taken away, with the words as they are', async () => {
    await open(questionServer({ points: OWN }))
    await notes('condition').getByRole('textbox').hover()
    await notes('condition')
      .getByRole('button', { name: m.note_turn({ kind: m.point_method() }) })
      .click()
    await expect.poll(() => written('method')).toEqual(['按落款日期认定。', '记录须有本人签名。'])
    expect(told()).toEqual(['changed | 记录须有本人签名。 | 认定条件 | 认定方法'])
    await notes('method').getByRole('textbox').first().hover()
    await notes('method').getByRole('button', { name: m.point_removeHint() }).first().click()
    await expect.poll(sent).toEqual([[OWN[0]!.id, 'method', '记录须有本人签名。']])
  })

  it('stand over those of the round, which are set for all of its questions elsewhere', async () => {
    await open(questionServer({ points: OWN, round: [point(9, '证明须盖有印章。')] }))
    const round = page.getByRole('region', { name: m.note_round() })
    await expect.element(round).toMatchTextContent('证明须盖有印章。')
    expect(round.getByRole('textbox').elements()).toHaveLength(0)
  })

  it('are drafted from what it goes by, read against that, and only the ticked ones taken', async () => {
    const server = questionServer({
      points: [OWN[0]!],
      clauses: [bound(HOURS)],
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
    await page.getByTestId('notes-draft').click()
    const window = page.getByTestId('draft-points')
    const drafts = window.getByTestId('draft-point')
    await expect.poll(() => drafts.elements().length).toBe(2)
    // asked of the question as it stands, by what it goes by there and has already
    expect(server.sent).toEqual([
      {
        to: 'proposeReviewPoints',
        payload: expect.objectContaining({
          clauseIds: [HOURS.id],
          known: ['记录须有本人签名。'],
        }) as unknown,
      },
    ])
    // each stands beside what it follows from
    await expect.element(window.getByRole('heading', { name: m.draft_from() })).toBeVisible()
    await expect.element(window.getByText('《记录办法》')).toBeVisible()
    // a number none of the clauses has is for somebody to look at first
    await expect.element(drafts.nth(0).getByRole('checkbox')).toBeChecked()
    await expect.element(drafts.nth(1).getByRole('checkbox')).not.toBeChecked()
    await drafts.nth(1).getByRole('button').click()
    await expect.element(window.getByText(m.draft_odd())).toBeVisible()
    // what nothing it goes by says is told, and is nobody's point
    await window.getByRole('button', { name: '跨年度的记录怎么计算' }).click()
    await expect.element(window.getByText('引用的条款没有说明')).toBeVisible()
    // and one may be put otherwise before it is taken
    await drafts.nth(0).getByRole('button').click()
    await window.getByRole('textbox').fill('每次记录至少 2 小时。')
    await window.getByRole('button', { name: m.draft_go({ count: 1 }) }).click()
    await expect
      .poll(() => written('condition'))
      .toEqual(['记录须有本人签名。', '每次记录至少 2 小时。'])
    expect(written('method')).toEqual([])
  })

  it.each(UNANSWERED)('are drafted once more where the model %s', async (_, failure) => {
    const server = questionServer({
      clauses: [bound(HOURS)],
      assisted: true,
      drafted: {
        points: [{ kind: 'condition', text: '每次记录不少于 2 小时。', from: [HOURS], odd: false }],
        questions: [],
      },
    })
    server.instead.set('proposeReviewPoints', Effect.fail(failure))
    await open(server)
    await page.getByTestId('notes-draft').click()
    const window = page.getByTestId('draft-points')
    await window.getByRole('button', { name: m.draft_again() }).click()
    await expect.poll(() => window.getByTestId('draft-point').elements().length).toBe(1)
  })
})

describe('a question that is not to be changed, or not there yet', () => {
  it('shows what it goes by, to be read and not to be changed', async () => {
    await open(
      questionServer({
        assisted: true,
        clauses: [bound(HOURS, { later: { ...LATER_SAME, how: 'changed', now: YEARLY } })],
        dictionaries: [dictionary(1, '名称目录')],
        points: [point(1, '记录须有本人签名。')],
      }),
      { readOnly: true },
    )
    await expect.poll(cited).toEqual(['第三条'])
    await expect.element(page.getByTestId('note')).toMatchTextContent('记录须有本人签名。')
    // it is read in the same windows
    const keys = page
      .getByRole('button')
      .elements()
      .map((one) => one.getAttribute('aria-label') ?? one.textContent)
    expect(keys).toEqual(['《记录办法》', m.cite_read({ name: '第三条' }), '名称目录'])
    await page.getByRole('button', { name: m.cite_read({ name: '第三条' }) }).click()
    await expect.element(page.getByTestId('clause-window')).toBeVisible()
  })

  it('says of each that there is none of it', async () => {
    await open(questionServer(), { readOnly: true })
    await expect.element(page.getByText(m.basis_noClauses())).toBeVisible()
    await expect.element(page.getByText(m.lists_noneBound())).toBeVisible()
    expect(page.getByRole('button').elements()).toHaveLength(0)
  })

  it('goes by what it is given before it was ever saved', async () => {
    const server = questionServer({ library: LIBRARY })
    await open(server, { item: null })
    await add().click()
    await lines().first().click()
    await go().click()
    await expect.poll(cited).toEqual(['第三条'])
    await page.getByTestId('note-add-method').click()
    await userEvent.keyboard('按次计算。')
    await expect.poll(handed).toEqual({
      clauses: [HOURS.id],
      open: [],
      dictionaries: [],
      points: [{ kind: 'method', text: '按次计算。' }],
    })
  })
})

const LATER_SAME = { id: 'later', number: 2, label: null, publishedAt: PUBLISHED }

describe('an earlier version of a question', () => {
  it('is put back with what it went by then, to be read over and saved', async () => {
    const list = dictionary(1, '名称目录')
    const kept: KeptBasis = {
      clauses: [
        {
          id: HOURS.id,
          key: HOURS.key,
          label: HOURS.label,
          path: HOURS.path,
          seat: HOURS.seat,
          origin: HOURS.origin,
          topic: HOURS.topic,
          charterId: HANDBOOK.id,
          charter: HANDBOOK.title,
          edition: { number: 1, label: null },
          open: true,
        },
      ],
      dictionaries: [
        {
          id: list.id,
          name: list.name,
          editionId: list.editionId,
          edition: { number: 1, label: null },
          rows: list.rows,
        },
      ],
      points: [{ id: point(1, '').id, kind: 'condition', text: '记录须有本人签名。' }],
    }
    await open(
      questionServer({
        library: LIBRARY,
        shelf: [list],
        clauses: [bound(STAMP)],
        points: [point(2, '按落款日期认定。', 'method')],
      }),
      { putBack: { [PART]: kept } },
    )
    await expect.poll(cited).toEqual(['第二条'])
    await page.getByRole('button', { name: '恢复' }).click()
    await expect.poll(cited).toEqual(['第三条'])
    expect(handed()).toEqual({
      clauses: [HOURS.id],
      open: [HANDBOOK.id],
      dictionaries: [{ id: list.id, editionId: list.editionId }],
      points: [{ id: point(1, '').id, kind: 'condition', text: '记录须有本人签名。' }],
    })
  })
})

describe('what a question goes by, in the hand', () => {
  beforeEach(() => page.viewport(390, 844))

  it('has a line to each thing, and what may be done with it in a sheet from below', async () => {
    const list = dictionary(1, '名称目录')
    await open(
      questionServer({
        library: LIBRARY,
        clauses: [bound(HOURS), bound(STAMP)],
        dictionaries: [list],
        whole: [row(1, '甲项', 'x', 'same')],
      }),
      { sortable: true },
    )
    const [first] = [page.getByTestId('cited-charter').first()]
    await first.getByRole('button').first().click()
    await page.getByRole('radio', { name: new RegExp(`^${m.cite_scopeWhole()}`) }).click()
    expect(handed()!.open).toEqual([HANDBOOK.id])
    await page.getByRole('button', { name: m.cite_leave() }).click()
    await expect.poll(() => page.getByTestId('cited-charter').elements().length).toBe(1)
    expect(handed()!.clauses).toEqual([STAMP.id])
    // a dictionary is let go of where it is read
    await page.getByTestId('cited-dictionary').getByRole('button').click()
    const window = page.getByTestId('dictionary-window')
    await expect.element(window.getByText('甲项')).toBeVisible()
    await window.getByRole('button', { name: m.basis_leaveHint() }).click()
    await expect.element(window).not.toBeInTheDocument()
    expect(handed()!.dictionaries).toEqual([])
  })

  it('puts its points in order only once somebody says so', async () => {
    await open(
      questionServer({ points: [point(1, '一'), point(2, '二'), point(3, '三', 'method')] }),
      { sortable: true },
    )
    const grips = () =>
      page
        .getByTestId('note')
        .elements()
        .map((one) => one.querySelector('svg'))
    await expect.poll(() => grips().length).toBe(3)
    await page.getByRole('button', { name: m.note_sort() }).click()
    // while they are put in order nothing else is done to them
    await expect.element(page.getByTestId('note-add-condition')).not.toBeInTheDocument()
    await page.getByRole('button', { name: m.note_sorted() }).click()
    await expect.element(page.getByTestId('note-add-condition')).toBeVisible()
  })
})
