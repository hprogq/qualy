import { type ReactNode, useState } from 'react'
import { Effect } from 'effect'
import { beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type {
  BasisFinding,
  BasisUse,
  ReviewBasisContext,
  ReviewPiece,
} from '@qualy/plugin-assessment/surfaces'
import ClaimBasis from '../src/client/bench/ClaimBasis.tsx'
import ClausePiece from '../src/client/bench/ClausePiece.tsx'
import QuestionReading from '../src/client/reading/QuestionReading.tsx'
import { idOf } from './support/charter.tsx'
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
  row,
} from './support/question.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// What a claim is judged by, as whoever judges it has it beside the claim, and
// the clauses of it as whoever files reads them.

const CLAIM = idOf('e000', 1)
const [, FILING] = CHARTERS
const HOURS = found(1, '第三条', { topic: '时长', body: '每次记录不少于 2 小时。' })
const STAMP = found(3, '第二条', { topic: '盖章', body: '归档材料须盖章。' }, FILING)

const screen = (server: QuestionServer, element: ReactNode) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      assessmentBasis: server.answers,
    }),
    route: '/',
    routes: [{ path: '/', element }],
  })

/** the desk around it: a tab it draws its parts into, and the papers' place beside */
function Desk({
  called,
  found,
}: {
  called: string | null
  found: ReadonlyMap<string, BasisFinding>
}) {
  const [piece, open] = useState<ReviewPiece | null>(null)
  const context: ReviewBasisContext = {
    instanceId: CLAIM,
    batchId: BATCH,
    item: ITEM,
    called,
    found,
    looked: found.size > 0,
    changes: 0,
    point: ({ id, text, number }) => (
      <p key={id} data-testid="point">
        {found.get(id)?.use ?? number} {text}
      </p>
    ),
    part: ({ name, tools, children }) => (
      <section aria-label={name}>
        {tools}
        {children}
      </section>
    ),
    page: ({ name, note, tools, head, children, onBack }) => (
      <section aria-label={`整页${name}`}>
        <button type="button" onClick={onBack}>
          返回
        </button>
        <span>{note}</span>
        {tools}
        {head}
        {children}
      </section>
    ),
    opened: piece?.key ?? null,
    open,
  }
  return (
    <div style={{ width: 372 }}>
      <ClaimBasis context={context} />
      {piece !== null && (
        <aside aria-label={piece.name}>
          <ClausePiece
            context={{
              instanceId: CLAIM,
              batchId: BATCH,
              itemId: ITEM.id,
              called,
              piece: piece.key,
              frame: ({ name, note, tools, children }) => (
                <>
                  <h3>{name}</h3>
                  <span>{note}</span>
                  {tools}
                  {children}
                </>
              ),
            }}
          />
        </aside>
      )}
    </div>
  )
}

const open = (
  server: QuestionServer,
  { called = null, uses = [] }: { called?: string | null; uses?: [string, BasisUse][] } = {},
) =>
  screen(
    server,
    <Desk called={called} found={new Map(uses.map(([id, use]) => [id, { use, note: '' }]))} />,
  )

const part = (name: string) => page.getByRole('region', { name, exact: true })
const texts = () =>
  part('审核要点')
    .getByTestId('point')
    .elements()
    .map((line) => line.textContent)

beforeEach(() => page.viewport(1000, 900))

describe('what a claim is judged by, beside the claim', () => {
  const [TWO, THREE] = [point(2, '每次须有两人签字。'), point(3, '按落款日期认定。', 'method')]
  const ROUND = [point(1, '证明须盖有印章。')]

  it('has every point there is, the ones that do not hold first', async () => {
    const server = questionServer({ points: [TWO, THREE], round: ROUND, reads: true })
    await open(server, {
      uses: [
        [`point:${ROUND[0]!.id}`, 'unmet'],
        [`point:${THREE.id}`, 'used'],
        [`point:${TWO.id}`, 'met'],
      ],
    })
    await expect
      .poll(texts)
      .toEqual(['unmet 证明须盖有印章。', 'met 每次须有两人签字。', 'used 按落款日期认定。'])
    await expect.element(part('审核要点').getByText('3 条')).toBeVisible()
    // whoever judges reads them, and changes none
    expect(part('审核要点').getByRole('button').elements()).toHaveLength(0)
  })

  it('has them as they were written down where nobody has looked at the claim', async () => {
    await open(questionServer({ points: [TWO, THREE], round: ROUND, reads: true }))
    await expect
      .poll(texts)
      .toEqual(['1 每次须有两人签字。', '2 按落款日期认定。', '3 证明须盖有印章。'])
  })

  it('has the points of the question changed where they are read, by whoever runs the round', async () => {
    const server = questionServer({ points: [TWO], round: ROUND })
    await open(server)
    await part('审核要点').getByRole('button', { name: '编辑' }).click()
    const all = part('整页审核要点')
    await all.getByRole('button', { name: '添加' }).click()
    await all.getByRole('textbox', { name: '审核要点' }).fill('起止日期须写明。')
    await all.getByTestId('point-form').getByRole('button', { name: '添加' }).click()
    await expect.element(all.getByText('起止日期须写明。')).toBeVisible()
    // one of the round's own is not changed from here
    const pens = all.getByRole('button', { name: /^修改审核要点/ })
    expect(pens.elements()).toHaveLength(2)
    await pens.nth(1).click()
    await all.getByTestId('point-form').getByRole('button', { name: '删除' }).click()
    await expect.element(all.getByText('每次须有两人签字。')).not.toBeInTheDocument()
    expect(
      server.sent
        .filter(({ to }) => to === 'putQuestionReviewPoints')
        .map(({ payload }) =>
          (payload as { points: { text: string }[] }).points.map(({ text }) => text),
        ),
    ).toEqual([['起止日期须写明。', '每次须有两人签字。'], ['起止日期须写明。']])
  })

  it('opens a clause where the papers lie, with its words or the file it stands in', async () => {
    const server = questionServer({ clauses: [bound(HOURS), bound(STAMP)], open: true })
    await open(server)
    const rules = part('章程')
    await expect.element(rules.getByText('归档细则')).toBeVisible()
    await rules.getByRole('button', { name: /第三条/ }).click()
    const beside = page.getByRole('complementary', { name: '第三条' })
    await expect.element(beside.getByRole('heading', { name: '记录办法' })).toBeVisible()
    // the file, with the clause marked in it
    const marked = beside.element().querySelector.bind(beside.element())
    await expect.poll(() => marked('[data-on]')?.textContent).toBe('第三条 每次记录不少于 2 小时。')
    await beside.getByRole('radio', { name: '条款' }).click()
    await expect.element(beside.getByText('每次记录不少于 2 小时。', { exact: true })).toBeVisible()
    await expect.poll(() => marked('[data-on]')).toBe(null)
  })

  it('reads a list where the papers lie, what comes near to the claim before the rest', async () => {
    const server = questionServer({
      dictionaries: [dictionary(1, '培训目录')],
      rows: [row(1, '记录整理培训', '甲类', 'same'), row(2, '归档培训', '乙类', 'letters')],
      whole: [row(1, '记录整理培训', '甲类', 'same'), row(3, '叉车培训', '乙类', 'letters')],
    })
    await open(server, { called: '记录整理培训' })
    await part('业务字典')
      .getByRole('button', { name: /培训目录/ })
      .click()
    const sheet = page.getByRole('complementary', { name: '培训目录' })
    const lines = () =>
      sheet
        .getByRole('row')
        .elements()
        .map((line) => line.textContent)
    await expect
      .poll(lines)
      .toEqual([
        '名称级别',
        '与申报内容相近',
        '记录整理培训甲类',
        '归档培训乙类',
        '全部内容',
        '记录整理培训甲类',
        '叉车培训乙类',
      ])
    // what a name has in common with the claim stands out in it
    const marked = [...sheet.element().querySelectorAll('mark')].map((one) => one.textContent)
    expect(marked.slice(0, 2)).toEqual(['记录整理培训', '培训'])
    // looked through, it is the list alone
    await sheet.getByRole('searchbox').fill('叉车')
    await expect.poll(lines).toEqual(['名称级别', '叉车培训乙类'])
  })

  it('says nothing of what there is none of', async () => {
    await open(questionServer({ clauses: [bound(HOURS)], reads: true }))
    await expect.element(part('章程')).toBeVisible()
    await expect.element(part('审核要点')).not.toBeInTheDocument()
    await expect.element(part('业务字典')).not.toBeInTheDocument()
  })
})

describe('what whoever files should know', () => {
  const read = (server: QuestionServer) =>
    screen(
      server,
      <QuestionReading
        context={{
          batchId: BATCH,
          itemId: ITEM.id,
          part: ({ name, children }) => <section aria-label={name}>{children}</section>,
        }}
      />,
    )

  it('has the clauses a press away from what they say, and the file not where nobody opened it', async () => {
    await read(questionServer({ clauses: [bound(HOURS)] }))
    await part('章程')
      .getByRole('button', { name: /第三条/ })
      .click()
    const dialog = page.getByRole('dialog')
    await expect.element(dialog.getByText('每次记录不少于 2 小时。')).toBeVisible()
    await expect.element(dialog.getByText('《记录办法》')).toBeVisible()
    await expect.element(dialog.getByText('原文')).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await expect.element(dialog).not.toBeInTheDocument()
  })

  it('has them come with the file where its keepers opened it', async () => {
    await read(questionServer({ clauses: [bound(HOURS)], open: true }))
    await part('章程')
      .getByRole('button', { name: /第三条/ })
      .click()
    await page.getByRole('radio', { name: '原文' }).click()
    await expect.element(page.getByText('第四条 全年不超过 90 小时。')).toBeVisible()
  })

  it('has the lists looked through for the question, and nothing asked before a word is there', async () => {
    const server = questionServer({
      dictionaries: [dictionary(1, '培训目录')],
      rows: [row(1, '记录整理培训', '甲类', 'same')],
    })
    await read(server)
    await expect.element(part('章程')).not.toBeInTheDocument()
    await part('业务字典')
      .getByRole('button', { name: /培训目录/ })
      .click()
    const dialog = page.getByRole('dialog', { name: '培训目录' })
    await expect.element(dialog.getByText('请输入名称')).toBeVisible()
    expect(server.sent).toEqual([])
    await dialog.getByRole('searchbox').fill('记录整理')
    await expect.element(dialog.getByTestId('found-row')).toMatchTextContent('级别甲类')
    expect(server.sent.map(({ to }) => to)).toEqual(['lookUpForQuestion'])
  })
})
