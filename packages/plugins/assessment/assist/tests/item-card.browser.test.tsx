import Panel from '@qualy/plugin-assistant/client/Panel'
import { updateAssistant } from '@qualy/web-runtime'
import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import ItemCard from '../src/client/ItemCard.tsx'
import type {
  FieldFacts,
  ItemCard as Contents,
  QuestionFacts,
  ScoreFacts,
} from '../src/item-card.ts'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// What the assistant's card says about the questions of a round, in the real
// panel over a server that answers as scripted.

const CONVERSATION = '01920000-0000-7000-8000-0000000000c1'
const BATCH = '01930000-0000-7000-8000-0000000000b1'
const itemId = (index: number) => `01930001-0000-7000-8000-${String(index).padStart(12, '0')}`

const field = (label: string, more: Partial<FieldFacts> = {}): FieldFacts => ({
  id: label,
  label,
  type: 'text',
  required: true,
  hint: null,
  options: [],
  files: null,
  inMaterialPeriod: false,
  condition: false,
  ...more,
})
const proof = field('证明材料', { type: 'attachment', files: 3 })
const reviewed = {
  steps: [{ name: '初审', who: ['初审员'], at: '部门', all: false }],
  escalation: [{ name: '复核', who: ['负责人'], at: null, all: false }],
}
const question = (title: string, more: Partial<QuestionFacts> = {}): QuestionFacts => ({
  title,
  group: ['实践活动'],
  filedBy: 'participants',
  entries: null,
  counted: 0,
  description: null,
  basis: null,
  score: { by: 'fixed', amount: '2' },
  determined: [],
  fields: [proof],
  review: reviewed,
  ...more,
})
const asked = (
  one: QuestionFacts,
  more: Partial<Extract<Contents, { kind: 'question' }>> = {},
): Contents => ({ kind: 'question', question: one, unsaid: [], assumed: [], ...more })

const LEVELS = ['国际级', '国家级', '省级', '市级', '单位级']
const PLACES = ['一等奖', '二等奖', '三等奖', '优秀奖']
const contest = question('学科竞赛与技能竞赛获奖', {
  counted: 1,
  basis:
    '第六条 参加各级主管部门主办的学科竞赛或技能竞赛获奖的，按下表计分。同一作品多次获奖的，只计最高一次；\n团体项目的成员按表中分值计分。',
  score: {
    by: 'table',
    conditions: [
      { name: '级别', options: LEVELS },
      { name: '奖项', options: PLACES },
    ],
    amounts: [
      ['20', '16', '12', '8'],
      ['15', '12', '9', '6'],
      ['8', '6', '4', '2'],
      ['4', '3', '2', '1'],
      ['2', '1.5', '1', '0.5'],
    ],
  },
  fields: [
    field('竞赛名称'),
    field('获奖日期', { type: 'date', inMaterialPeriod: true }),
    field('级别', { type: 'choice', options: LEVELS, condition: true }),
    field('奖项', { type: 'choice', options: PLACES, condition: true }),
    field('获奖证书', { type: 'attachment', files: 3, hint: '需能看清姓名、奖项和盖章。' }),
  ],
})
const volunteering = question('志愿服务', {
  group: ['实践活动', '志愿服务'],
  score: {
    by: 'formula',
    name: '志愿服务时长',
    version: 2,
    settings: [{ name: '每小时分值', value: '0.5' }],
  },
  determined: [
    { id: 'hours', name: '服务时长', least: null, most: null, asked: true },
    { id: 'grade', name: '表现评分', least: '1', most: '3', asked: false },
  ],
  fields: [field('服务内容'), field('服务时长', { type: 'decimal', condition: true }), proof],
})
const SEVERAL = [
  asked(contest, { unsaid: ['0.5'], assumed: ['entries'] }),
  asked(volunteering),
  asked(
    question('无故缺席集体活动', {
      group: ['品德表现'],
      filedBy: 'staff',
      score: { by: 'fixed', amount: '-1' },
      fields: [field('活动名称')],
    }),
    { assumed: ['filedBy', 'counted'] },
  ),
  asked(
    question('基础分', {
      group: ['品德表现'],
      filedBy: 'nobody',
      entries: 1,
      score: { by: 'fixed', amount: '10' },
      fields: [],
      review: null,
    }),
  ),
]
const GROUPS: Contents = {
  kind: 'groups',
  groups: [
    { name: '综合测评', depth: 0, cap: '100', floor: null, there: true },
    { name: '品德表现', depth: 1, cap: '20', floor: null, there: true },
    { name: '实践活动', depth: 1, cap: '30', floor: null, there: false },
    { name: '志愿服务', depth: 2, cap: '10', floor: null, there: false },
    { name: '文体活动与各类兴趣小组', depth: 2, cap: null, floor: null, there: false },
    { name: '违规扣分', depth: 1, cap: '0', floor: '-10', there: false },
  ],
}
const CHANGE: Contents = {
  kind: 'change',
  more: 0,
  unsaid: ['2.5'],
  differences: [
    { of: 'title', was: '学科竞赛获奖', now: '学科竞赛与技能竞赛获奖' },
    { of: 'group', was: ['实践活动'], now: ['实践活动', '竞赛'] },
    { of: 'amount', where: ['市级', '二等奖'], was: '2', now: '2.5' },
    { of: 'amount', where: ['单位级', '优秀奖'], was: null, now: '0.5' },
    { of: 'entries', was: 3, now: null },
    { of: 'counted', was: 0, now: 1 },
    {
      of: 'determined',
      was: { id: 'grade', name: '表现评分', least: '1', most: '3', asked: true },
      now: { id: 'grade', name: '表现评分', least: '1', most: '5', asked: false },
    },
    { of: 'field', was: null, now: field('指导人', { required: false }) },
    { of: 'field', was: field('备注'), now: null },
    {
      of: 'field',
      was: field('级别', { type: 'choice', options: LEVELS.slice(1), condition: true }),
      now: field('级别', { type: 'choice', options: LEVELS, condition: true }),
    },
    { of: 'steps', was: reviewed.steps, now: [...reviewed.steps, ...reviewed.escalation] },
  ],
}

interface Given {
  readonly operation: string
  readonly lines: readonly { readonly name: string; readonly card: Contents }[]
  readonly status?: string
  readonly shape?: Record<string, unknown>
}

const open = async ({ operation, lines, status = 'pending', shape = {} }: Given) => {
  const about = operation === '新建分组' ? 'assessment-batch' : 'assessment-item'
  const done = status === 'done'
  const card = {
    kind: 'change',
    id: 'card',
    change: 1,
    status,
    operation,
    lines: lines.map(({ name, card }, at) => ({
      object: {
        type: about,
        label: about === 'assessment-batch' ? '测评批次' : '测评项目',
        icon: about === 'assessment-batch' ? 'list-checks' : 'clipboard-list',
        id:
          about === 'assessment-batch' ? BATCH : done || card.kind === 'change' ? itemId(at) : null,
        name,
        version: null,
        within: about === 'assessment-batch' ? null : { type: 'assessment-batch', id: BATCH },
      },
      card,
      facts: [],
      outcome: null,
      left: false,
    })),
    note: '按第六条到第九条各建一个项目，相同级别的不同奖项合在一个项目里。',
    undo: '发布前可在项目配置页删除',
    affects: '本批次其他管理员可见，发布前参评人不可见',
    choices: [],
    component: 'assessment-assist/item-card',
    detail: false,
    by: done ? 'card' : null,
    under: null,
    grant: null,
    outcome: null,
    ...shape,
  }
  const decide = vi.fn((_: { payload: { decision: string; leaveOut?: readonly number[] } }) =>
    Effect.sync(() => ({ status: 'done' })),
  )
  const conversation = {
    id: CONVERSATION,
    title: '秋季测评项目',
    titleSource: 'model',
    lastActiveAt: new Date().toISOString(),
    revision: 1,
  }
  await renderScreen({
    client: fakeClient({
      llmFeatures: { notice: () => Effect.succeed({ seen: true, tips: [], digest: 'v' }) },
      assistant: {
        listAbilities: () => Effect.succeed({ visible: true, open: [], kinds: [], allowed: [] }),
        getHere: () => Effect.succeed({ reader: '林知远', about: null, offers: '起草', asks: [] }),
        listConversations: () => Effect.succeed({ items: [conversation], nextCursor: null }),
        getConversation: () =>
          Effect.succeed({
            conversation,
            turn: { id: 'turn', status: 'completed', broken: null, current: null },
            waiting: null,
            entries: [card],
            overview: { goal: '', results: [], decisions: [], sources: [], grants: [] },
          }),
        decideChange: decide,
      },
      app: {
        getManifest: {
          ...emptyManifest(),
          pages: [
            {
              id: 'assessment/batch-items',
              path: '/assessment/batches/:batchId/items',
              layout: 'app-shell/v1',
              object: { type: 'assessment-item', param: 'question', in: 'query' },
              within: { type: 'assessment-batch', param: 'batchId' },
            },
            {
              id: 'assessment/batch',
              path: '/assessment/batches/:batchId',
              layout: 'app-shell/v1',
              object: { type: 'assessment-batch', param: 'batchId' },
            },
          ],
          slots: { 'assistant/card': [{ id: 'assessment-assist/item-card', order: 10 }] },
        },
      },
    }),
    registry: {
      slots: { 'assistant/card': { 'assessment-assist/item-card': ItemCard } as never },
    },
    children: (
      <div style={{ display: 'flex', height: '100dvh' }}>
        <div style={{ flex: 1, minWidth: 0 }} />
        <Panel />
      </div>
    ),
  })
  updateAssistant({ open: true })
  await page.getByRole('button', { name: /，对话历史$/ }).click()
  await page
    .getByTestId('assistant-history')
    .getByRole('button', { name: /^秋季测评项目/ })
    .click()
  const shown = page.getByTestId('assistant-card')
  await expect.element(shown).toBeVisible()
  return { decide, card: shown }
}

afterEach(() => {
  updateAssistant({ open: false })
})

const changing = (card: Contents): Given => ({
  operation: '修改项目',
  lines: [{ name: '学科竞赛获奖', card }],
  shape: { detail: true },
})
const several = {
  operation: '新建项目',
  lines: SEVERAL.map((card) => ({
    name: card.kind === 'question' ? card.question.title : '',
    card,
  })),
}

const table = (within: ReturnType<typeof page.getByTestId>) =>
  within.getByTestId('item-card-table').getByRole('row')
const lines = page.getByTestId('assistant-line')

describe('the items on a card', () => {
  it('says of each new one what there is to know, and the rest once it is unfolded', async () => {
    const { card, decide } = await open(several)
    await expect.element(lines.nth(0)).toMatchTextContent('0.5')
    await expect.element(lines.nth(0)).toMatchTextContent('1 处需要核对')
    // what the rules leave open is said where it stands, and asks for nobody's eye
    expect(lines.nth(2).element().textContent).not.toContain('需要核对')
    await expect.element(lines.nth(1)).toMatchTextContent('实践活动 / 志愿服务')
    expect(card.getByTestId('item-card-table').elements()).toHaveLength(0)

    // the amounts as the rules have them, below what they were taken from
    await lines.nth(0).getByRole('button').last().click()
    await expect.element(lines.nth(0)).toMatchTextContent('每条 0.5 到 20 分')
    await lines.nth(0).getByRole('button', { name: '分值表' }).click()
    await expect.element(table(card).nth(2)).toMatchTextContent('国家级151296')
    expect(table(card).elements()).toHaveLength(1 + LEVELS.length)
    await expect.element(lines.nth(0)).toMatchTextContent('同一作品多次获奖的，只计最高一次')
    await expect.element(lines.nth(0)).toMatchTextContent('需能看清姓名、奖项和盖章。')
    await expect.element(lines.nth(0)).toMatchTextContent('不限条数原文未写明')

    // the one that is left out is not carried out with the others
    await lines.nth(2).getByRole('checkbox').click()
    await card.getByRole('button', { name: /3/ }).click()
    await vi.waitFor(() => expect(decide).toHaveBeenCalledOnce())
    expect(decide.mock.calls[0]![0].payload).toEqual({ decision: 'once', leaveOut: [3] })
  })

  it('shows one by itself in full', async () => {
    const { card } = await open({ ...several, lines: several.lines.slice(1, 2) })
    await expect.element(card).toMatchTextContent('公式「志愿服务时长」')
    await expect.element(card).toMatchTextContent('每小时分值：0.5')
    await expect.element(card).toMatchTextContent('初审（部门、初审员）')
    await expect.element(card).toMatchTextContent('复核（逐级向上、负责人）')
    // only what no field says: how far it may go, and that whoever files is not asked
    await expect.element(card).toMatchTextContent('审核认定表现评分1 到 3录入时不填写审核流程')
  })

  it('keeps what is long to a line of it until somebody opens it', async () => {
    const settings = LEVELS.map((name, at) => ({ name: `${name}分值`, value: String(5 - at) }))
    const { card } = await open({
      operation: '新建项目',
      lines: [
        {
          name: '学科竞赛',
          card: asked({
            ...contest,
            score: { by: 'formula', name: '竞赛计分', version: 1, settings },
          }),
        },
      ],
    })
    const clause = card.getByText(/^第六条/)
    const more = card.getByRole('button', { name: '评分依据' })
    await expect.element(more).toHaveAttribute('aria-expanded', 'false')
    const tall = () => clause.element().getBoundingClientRect().height
    const line = tall()
    expect(line).toBeLessThan(24)
    // the line itself opens it, and the key that did is still the one in hand
    const { left, top } = clause.element().getBoundingClientRect()
    await userEvent.click(document.elementFromPoint(left + 40, top + 10)!)
    await expect.element(more).toHaveAttribute('aria-expanded', 'true')
    expect(tall()).toBeGreaterThan(line * 3)
    expect(clause.element().getBoundingClientRect().left).toBe(left)
    await expect.element(more).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await expect.element(more).toHaveAttribute('aria-expanded', 'false')
    expect(tall()).toBe(line)

    await expect.element(card).toMatchTextContent('公式「竞赛计分」，第 1 次发布5 项参数')
    expect(card.element().textContent).not.toContain('国家级分值')
    await card.getByRole('button', { name: '5 项参数' }).click()
    await expect.element(card).toMatchTextContent('国家级分值：4')
  })

  it('says a short clause and a few settings as they are', async () => {
    const basis = '第八条 参加志愿服务的，每小时计 0.5 分。'
    const { card } = await open({
      operation: '新建项目',
      lines: [{ name: '志愿服务', card: asked({ ...volunteering, basis }) }],
    })
    await expect.element(card.getByText(basis)).toBeVisible()
    await expect.element(card).toMatchTextContent('每小时分值：0.5')
    expect(card.element().querySelectorAll('dl [aria-expanded]')).toHaveLength(0)
  })

  it('draws the table a clause has its amounts in, and shows no strokes for it', async () => {
    const basis = [
      '第九条 发表论文的，按下表计分。',
      '| 等级 | 第一作者 | 其他作者 |',
      '| --- | --- | --- |',
      '| 核心 | 5 | 2 |',
      '| 普通 | 2 | 1 |',
    ].join('\n')
    const { card } = await open({
      operation: '新建项目',
      lines: [{ name: '发表论文', card: asked({ ...volunteering, basis }) }],
    })
    const more = card.getByRole('button', { name: '评分依据' })
    await expect.element(more).toHaveAttribute('aria-expanded', 'false')
    expect(card.element().textContent).not.toContain('|')
    await more.click()
    const table = card.getByRole('table')
    await expect.element(table.getByRole('columnheader', { name: '第一作者' })).toBeVisible()
    expect(table.getByRole('row').elements()).toHaveLength(3)
    expect(card.element().textContent).not.toContain('|')
  })

  it('names nothing to file or review for one that everybody is given', async () => {
    const { card } = await open({ ...several, lines: several.lines.slice(3) })
    const facts = card.getByRole('term')
    await expect.element(facts.first()).toBeVisible()
    const named = facts.elements().map((one) => one.textContent)
    expect(named).not.toContain('申报内容')
    expect(named).not.toContain('审核流程')
  })

  it('lists what a change touches, each as it was and as it would be', async () => {
    const { card } = await open(changing(CHANGE))
    const rows = card.getByRole('definition')
    await expect.element(rows.nth(0)).toMatchTextContent('2.5')
    await expect.element(rows.nth(1)).toHaveTextContent('学科竞赛获奖 → 学科竞赛与技能竞赛获奖')
    await expect.element(rows.nth(3)).toHaveTextContent('2 → 2.5')
    await expect
      .element(rows.nth(7))
      .toHaveTextContent('表现评分1 到 3 → 表现评分1 到 5录入时不填写')
    await expect.element(rows.nth(10)).toMatchTextContent('国际级')
    await expect.element(card.getByRole('button', { name: '在编辑器中核对' })).toBeVisible()
  })

  it('shows the whole table where one is scored by it from now on', async () => {
    const was: ScoreFacts = { by: 'fixed', amount: '2' }
    const { card } = await open(
      changing({
        kind: 'change',
        more: 0,
        unsaid: [],
        differences: [{ of: 'score', was, now: contest.score }],
      }),
    )
    await expect.element(table(card).nth(5)).toMatchTextContent('单位级21.510.5')
  })

  it('shows new groups in the tree they go into', async () => {
    const { card } = await open({
      operation: '新建分组',
      lines: [{ name: '秋季测评', card: GROUPS }],
    })
    const groups = card.getByTestId('item-card-groups').getByRole('listitem')
    await expect.element(groups.nth(5)).toMatchTextContent('-10')
    const from = (at: number) =>
      groups.nth(at).element().firstElementChild!.getBoundingClientRect().left +
      Number.parseFloat(getComputedStyle(groups.nth(at).element().firstElementChild!).paddingLeft)
    expect(from(0)).toBeLessThan(from(2))
    expect(from(2)).toBeLessThan(from(3))
    expect(from(1)).toBe(from(5))
  })

  it('leads to each of them once they are made', async () => {
    const { card } = await open({ ...several, status: 'done' })
    const made = card.getByRole('link', { name: '志愿服务' })
    await expect
      .element(made)
      .toHaveAttribute('href', `/assessment/batches/${BATCH}/items?question=${itemId(1)}`)
  })
})
