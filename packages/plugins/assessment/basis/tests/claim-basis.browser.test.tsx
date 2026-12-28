import { type ReactNode, useState } from 'react'
import { Effect } from 'effect'
import { beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { BasisUse, ReviewBasisContext, ReviewPiece } from '@qualy/plugin-assessment/surfaces'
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
function Desk({ called, uses }: { called: string | null; uses: ReadonlyMap<string, BasisUse> }) {
  const [piece, open] = useState<ReviewPiece | null>(null)
  const context: ReviewBasisContext = {
    instanceId: CLAIM,
    batchId: BATCH,
    item: ITEM,
    called,
    uses,
    mark: (use) => (
      <span role="img" aria-label={use}>
        *
      </span>
    ),
    changes: 0,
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
            context={{ instanceId: CLAIM, batchId: BATCH, itemId: ITEM.id, piece: piece.key }}
          />
        </aside>
      )}
    </div>
  )
}

const open = (
  server: QuestionServer,
  { called = null, uses = [] }: { called?: string | null; uses?: [string, BasisUse][] } = {},
) => screen(server, <Desk called={called} uses={new Map(uses)} />)

const part = (name: string) => page.getByRole('region', { name, exact: true })
const texts = (name: string) =>
  part(name)
    .getByRole('listitem')
    .elements()
    .map((line) => line.textContent)

beforeEach(() => page.viewport(1000, 900))

describe('what a claim is judged by, beside the claim', () => {
  const [TWO, THREE] = [point(2, '每次须有两人签字。'), point(3, '按落款日期认定。', 'method')]
  const ROUND = [point(1, '证明须盖有印章。')]

  it('begins with the points that had a part in it, and has all of them a press away', async () => {
    const server = questionServer({ points: [TWO, THREE], round: ROUND, reads: true })
    await open(server, {
      uses: [
        [`point:${ROUND[0]!.id}`, 'met'],
        [`point:${THREE.id}`, 'used'],
        [`point:${TWO.id}`, 'unmet'],
      ],
    })
    // what does not hold first; one that is met needs nobody's eye
    await expect.poll(() => texts('审核要点')).toEqual(['*每次须有两人签字。', '*按落款日期认定。'])
    await part('审核要点').getByRole('button', { name: '全部 3 条' }).click()
    const all = part('整页审核要点')
    await expect.element(all.getByText('证明须盖有印章。')).toBeVisible()
    await expect.element(all.getByText('不符合')).toBeVisible()
    await expect.element(all.getByText('本次用到')).toBeVisible()
    // whoever judges reads them, and changes none
    expect(
      all
        .getByRole('button')
        .elements()
        .map((key) => key.textContent),
    ).toEqual(['返回'])
    await all.getByRole('searchbox').fill('签字')
    await expect.element(all.getByText('按落款日期认定。')).not.toBeInTheDocument()
    await expect.element(all.getByText('每次须有两人签字。')).toBeVisible()
  })

  it('shows the first of them where nobody has looked at the claim', async () => {
    await open(questionServer({ points: [TWO, THREE], round: ROUND, reads: true }))
    await expect
      .poll(() => texts('审核要点'))
      .toEqual(['每次须有两人签字。', '按落款日期认定。', '证明须盖有印章。'])
  })

  it('has the points of the question changed where they are read, by whoever runs the round', async () => {
    const server = questionServer({ points: [TWO], round: ROUND })
    await open(server)
    await part('审核要点').getByRole('button', { name: '全部 2 条' }).click()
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
    await open(server, { uses: [[`clause:${STAMP.key}`, 'used']] })
    const rules = part('章程')
    await expect.element(rules.getByText('归档细则')).toBeVisible()
    await expect.element(rules.getByRole('img', { name: 'used' })).toBeVisible()
    await rules.getByRole('button', { name: /第三条/ }).click()
    const beside = page.getByRole('complementary', { name: '记录办法' })
    // the file, with the clause marked in it
    const marked = beside.element().querySelector.bind(beside.element())
    await expect.poll(() => marked('[data-on]')?.textContent).toBe('第三条 每次记录不少于 2 小时。')
    await beside.getByRole('radio', { name: '条款' }).click()
    await expect.element(beside.getByText('每次记录不少于 2 小时。', { exact: true })).toBeVisible()
    await expect.poll(() => marked('[data-on]')).toBe(null)
  })

  it('looks a list through for what the claim is called, and for whatever else is asked', async () => {
    const server = questionServer({
      dictionaries: [dictionary(1, '培训目录')],
      rows: [row(1, '记录整理培训', '甲类', 'same'), row(2, '归档培训', '乙类', 'letters')],
    })
    await open(server, { called: '记录整理培训' })
    await part('业务字典')
      .getByRole('button', { name: /培训目录/ })
      .click()
    const list = part('整页培训目录')
    await expect.element(list.getByRole('searchbox')).toHaveValue('记录整理培训')
    await expect.poll(() => list.getByTestId('found-row').elements().length).toBe(2)
    await expect.element(list.getByTestId('found-row').first()).toMatchTextContent('名称一致')
    await expect.element(list.getByTestId('found-row').nth(1)).toMatchTextContent('级别乙类')
    await list.getByRole('searchbox').fill('归档')
    await expect
      .poll(() => [...new Set(server.sent.map(({ payload }) => (payload as { q: string }).q))])
      .toEqual(['记录整理培训', '归档'])
    await list.getByRole('searchbox').fill('')
    await expect.element(list.getByText('请输入名称')).toBeVisible()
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
