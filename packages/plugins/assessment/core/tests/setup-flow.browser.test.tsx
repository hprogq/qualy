import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { copyOf, draftOf } from '../src/client/items/editor/draft/reading.ts'
import { stagesOn } from '../src/client/items/editor/draft/writing.ts'
import { routesInUse } from '../src/client/items/editor/routes.ts'
import type { ItemDto } from '../src/client/entry/model.ts'
import {
  choose,
  compose,
  formulaItem,
  ITEM_ID,
  officerItem,
  open,
  ORG_TYPE_ID,
  paper,
  PAPER_ID,
  RECOGNITION_ID,
  ROLE_ID,
  saveKey,
  SECTION_ID,
} from './support/question-page.tsx'
import { apiError } from './support/screen.tsx'

// Who reviews a claim, one after another, and who hears it again after an
// appeal: composed step by step, or taken over from another question.

beforeEach(() => page.viewport(1600, 900))
afterEach(() => page.viewport(1280, 800))

type Chain = 'normal' | 'escalation'
type Saved = { config?: unknown }
const stageOf = (id: string, label: string, quorum: 'any' | 'all' = 'any') => ({
  id,
  label,
  selector: { kind: 'roleAt', nodeTypeId: ORG_TYPE_ID, roleIds: [ROLE_ID] },
  quorum: { type: quorum },
})
/** the officer question with these two ways */
const routed = (normal: readonly unknown[], escalation: readonly unknown[] = []) => {
  const item = officerItem()
  item.currentRevision.reviewPolicy = {
    normal: { stages: normal as never },
    escalation: { stages: escalation as never },
  }
  return item
}
const setUp = (had: Parameters<typeof open>[0] = {}) =>
  open({ items: [officerItem()], question: ITEM_ID, panel: 'review', ...had })
const way = (chain: Chain) => page.getByTestId(`way-${chain}`)
const steps = (chain: Chain) =>
  way(chain)
    .getByTestId('flow-step')
    .elements()
    .map((one) => one.querySelector('[aria-haspopup]')?.textContent ?? '')
const stepKeys = (chain: Chain) =>
  way(chain)
    .getByTestId('flow-step')
    .elements()
    .map((one) => (one as HTMLElement).dataset['step'])
const step = (chain: Chain, at: number) =>
  way(chain).getByTestId('flow-step').nth(at).getByRole('button').first()
const form = () => page.getByTestId('step-form')
const shut = () => userEvent.keyboard('{Escape}')
/** a level and a role, which with a name is all a step needs */
const appoint = async () => {
  await form().getByRole('radio', { name: '班级' }).click()
  await form().getByRole('button', { name: '审核员' }).click()
}
const policyOf = (one: Saved | undefined) =>
  (one!.config as { reviewPolicy: Record<Chain, { stages: Record<string, any>[] }> }).reviewPolicy

describe('the two ways a claim goes', () => {
  it('begin empty, and take a step that is written where it is added', async () => {
    await compose({ panel: 'review' })
    await expect.element(way('normal')).toBeVisible()
    expect([steps('normal'), steps('escalation')]).toEqual([[], []])
    await page.getByTestId('step-add-normal').click()
    // its name comes first, and one left as it came goes again
    await expect.element(page.getByTestId('step-name')).toHaveFocus()
    await expect.poll(() => steps('normal')).toHaveLength(1)
    await shut()
    await expect.poll(() => steps('normal')).toHaveLength(0)

    await page.getByTestId('step-add-normal').click()
    await userEvent.type(page.getByTestId('step-name'), '班委初审')
    await appoint()
    await shut()
    await expect.poll(() => steps('normal')).toEqual(['班委初审参评人所在班级的审核员'])
  })

  it('take one between two others, from the place between them', async () => {
    const saved: Saved[] = []
    await setUp({
      items: [
        routed(
          [stageOf('s-first', '班委初审'), stageOf('s-second', '专业复审')],
          [stageOf('s-appeal', '学院复核')],
        ),
      ],
      saved,
    })
    await expect.poll(() => steps('normal')).toHaveLength(2)
    const place = page.getByRole('button', { name: '在专业复审之前插入环节' })
    // unseen until it is reached, and nothing moves for it
    const mark = () => place.element().firstElementChild!
    expect(getComputedStyle(mark()).opacity).toBe('0')
    const second = () =>
      way('normal').getByTestId('flow-step').nth(1).element().getBoundingClientRect().top
    const before = second()
    await userEvent.hover(place)
    await vi.waitFor(() => expect(getComputedStyle(mark()).opacity).toBe('1'))
    expect(second()).toBe(before)

    await place.click()
    await userEvent.type(page.getByTestId('step-name'), '辅导员审核')
    // the first way has no panels, so it asks nothing about that
    await expect.element(form().getByText('共同审核')).not.toBeInTheDocument()
    await appoint()
    await shut()
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(policyOf(saved[0]).normal.stages.map((one) => one['label'])).toEqual([
      '班委初审',
      '辅导员审核',
      '专业复审',
    ])
  })

  it('may be cleared, and are not saved without what they need', async () => {
    const saved: Saved[] = []
    await setUp({ saved })
    await step('normal', 0).click()
    await form().getByRole('button', { name: '删除环节' }).click()
    await expect.poll(() => steps('normal')).toHaveLength(0)
    await saveKey().click()
    await expect
      .element(page.getByTestId('setup-owes-review'))
      .toHaveTextContent('审核流程未设置审核环节')
    expect(saved).toHaveLength(0)
  })

  it('are put in another order by the grip of a step', async () => {
    await setUp({ items: [routed([stageOf('a', '甲'), stageOf('b', '乙'), stageOf('c', '丙')])] })
    await expect.poll(() => stepKeys('normal')).toEqual(['a', 'b', 'c'])
    const rows = way('normal').getByTestId('flow-step').elements()
    const grip = rows[0]!.querySelector('svg')!.parentElement!
    const from = grip.getBoundingClientRect()
    const to = rows[2]!.getBoundingClientRect().bottom
    const press = (type: string, y: number) =>
      (type === 'pointerdown' ? grip : window).dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 1,
          button: 0,
          clientX: from.left + 4,
          clientY: y,
        }),
      )
    press('pointerdown', from.top + 6)
    for (const part of [0.4, 0.8, 1]) press('pointermove', from.top + (to - from.top) * part)
    press('pointerup', to)
    await expect.poll(() => stepKeys('normal')).toEqual(['b', 'c', 'a'])
  })

  // Written as "any one" on save, a panel left last by a removal changed a
  // choice nobody had taken back, while the way still said the other thing.
  it('never end with several deciding together, which is said and never changed for anybody', async () => {
    const saved: Saved[] = []
    await setUp({
      items: [
        routed(
          [stageOf('s-first', '班委初审')],
          [stageOf('s-panel', '学院复核小组', 'all'), stageOf('s-final', '学院终审')],
        ),
      ],
      saved,
    })
    await step('escalation', 1).click()
    await form().getByRole('button', { name: '删除环节' }).click()
    const panel = way('escalation').getByTestId('flow-step')
    await expect.element(panel).toMatchTextContent(/共同审核/)
    await expect.element(panel.getByTestId('step-problem')).toBeVisible()
    await saveKey().click()
    await expect.element(page.getByTestId('setup-owes-review')).toBeVisible()
    expect(saved).toHaveLength(0)
    // a step after it, and it may stay as it was chosen
    await page.getByTestId('step-add-escalation').click()
    await userEvent.type(page.getByTestId('step-name'), '学院终审')
    await appoint()
    await shut()
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(policyOf(saved[0]).escalation.stages.map((one) => one['quorum'].type)).toEqual([
      'all',
      'any',
    ])
  })

  it('take no more steps than ten, and say a refusal about a way on that way', async () => {
    const ten = Array.from({ length: 10 }, (_, at) => stageOf(`s${at}`, `第${at + 1}审`))
    await setUp({
      items: [routed(ten, [stageOf('s-appeal', '学院复核'), stageOf('s-final', '学院终审')])],
    })
    await expect.element(page.getByTestId('step-add-normal')).toBeDisabled()
    await expect.element(page.getByTestId('step-add-normal')).toMatchTextContent(/10/)
    expect(
      way('normal')
        .getByRole('button', { name: /之前插入/ })
        .elements(),
    ).toHaveLength(0)
    await expect.element(page.getByTestId('step-add-escalation')).toBeEnabled()
    expect(
      way('escalation')
        .getByRole('button', { name: /之前插入/ })
        .elements(),
    ).toHaveLength(2)
    // all of them are there, however many
    expect(steps('normal')).toHaveLength(10)
  })

  it('look for somebody at a level, or upward from whoever files', async () => {
    const saved: Saved[] = []
    await setUp({ saved })
    await step('normal', 0).click()
    await choose('nearestRole')
    await form().getByRole('radio', { name: '审核员' }).click()
    await shut()
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(policyOf(saved[0]).normal.stages[0]!['selector']).toEqual({
      kind: 'nearestRole',
      roleId: ROLE_ID,
    })
  })
})

describe('a step or a way that finds nobody', () => {
  const VACANT = [
    {
      nodeTypeId: ORG_TYPE_ID,
      roleIds: [ROLE_ID],
      units: 3,
      vacant: [
        { id: 'c1', name: '一班', above: null, people: 30 },
        { id: 'c2', name: '二班', above: null, people: 28 },
      ],
    },
  ]

  it('says in how many units, names them at a press, and holds no save for it', async () => {
    const saved: Saved[] = []
    await setUp({ vacancies: VACANT, saved })
    await page.getByRole('button', { name: '2 个班级缺少审核人' }).click()
    await expect
      .element(page.getByRole('dialog', { name: '缺少审核人的班级' }))
      .toMatchTextContent(/一班.*二班/)
    await shut()
    await step('normal', 0).click()
    await page.getByTestId('step-name').fill('班委审核')
    await shut()
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
  })

  it('says how many people a way being composed reaches nowhere, by the levels it asks', async () => {
    const asked: unknown[] = []
    const people = Array.from({ length: 12 }, (_, at) => ({
      participantId: `p-${at}`,
      userId: `u-${at}`,
      displayName: `参评人${at}`,
      businessNo: `2023${String(at).padStart(4, '0')}`,
      unitPath: ['示例大学', '管理学院'],
    }))
    await setUp({
      items: [{ ...officerItem(), status: 'draft' }],
      unreachable: ({ nodeTypeIds, page: at }) => {
        asked.push(nodeTypeIds)
        const from = (Number(at ?? '1') - 1) * 10
        return Effect.succeed({
          items: people.slice(from, from + 10),
          total: people.length,
          page: Number(at ?? '1'),
          pageSize: 10,
        })
      },
    })
    await page.getByRole('button', { name: '12 名参评人无法提交' }).click()
    const window = page.getByRole('dialog', { name: '无法提交该项目的参评人' })
    await expect.element(window).toMatchTextContent(/参评人0/)
    await window.getByRole('button', { name: '2', exact: true }).click()
    await expect.element(window).toMatchTextContent(/参评人11/)
    // the second way has no step, so nobody is asked about it
    expect(asked.every((one) => JSON.stringify(one) === JSON.stringify([ORG_TYPE_ID]))).toBe(true)
  })

  it('asks nothing of a way that finds its people wherever they sit, and is quiet where it may not know', async () => {
    const asked: unknown[] = []
    const upward = routed([
      { ...stageOf('s-first', '辅导员审核'), selector: { kind: 'nearestRole', roleId: ROLE_ID } },
    ])
    await setUp({
      items: [{ ...upward, status: 'draft' }],
      unreachable: (query) => {
        asked.push(query)
        return Effect.fail(apiError('ACCESS_DENIED'))
      },
    })
    await expect.poll(() => steps('normal')).toHaveLength(1)
    await new Promise((settle) => setTimeout(settle, 300))
    expect(asked).toHaveLength(0)
    expect(page.getByRole('button', { name: /无法提交/ }).elements()).toHaveLength(0)
  })
})

// ---- the ways the other questions go ----------------------------------------

const AWARDS_ID = '55555555-5555-4555-8555-5555555555a2'
const sections = [
  { ...paper },
  { ...paper, id: SECTION_ID, parentGroupId: PAPER_ID, name: '学业表现' },
  { ...paper, id: AWARDS_ID, parentGroupId: PAPER_ID, name: '学生工作', sortOrder: 1 },
]
let made = 0
/** a question of a section, reviewed by these steps */
const question = (
  title: string,
  scoreGroupId: string,
  normal: readonly string[],
  escalation: readonly string[] = [],
  over: Record<string, unknown> = {},
) => {
  made += 1
  const at = (label: string, index: number) => stageOf(`s${made}-${index}`, label)
  return {
    ...routed(
      normal.map(at),
      escalation.map((label, index) => at(label, index + 10)),
    ),
    id: `66666666-6666-4666-8666-${String(made).padStart(12, '0')}`,
    title,
    scoreGroupId,
    sortOrder: made,
    ...over,
  }
}
const read = (items: readonly unknown[]) => items as unknown as readonly ItemDto[]
const options = {
  orgTypes: [{ id: ORG_TYPE_ID, name: '班级' }],
  roles: [{ id: ROLE_ID, name: '审核员' }],
}

describe('the ways a round has in use', () => {
  it('counts questions by what their steps ask, whatever the steps are known by', () => {
    const routes = routesInUse(
      read([
        question('甲', SECTION_ID, ['班级审核']),
        question('乙', SECTION_ID, ['班级审核', '辅导员确认'], ['学院复核']),
        question('丙', AWARDS_ID, ['班级审核', '辅导员确认'], ['学院复核']),
        question('丁', AWARDS_ID, ['班级审核', '辅导员确认']),
      ]),
      options,
    )
    expect(routes.map((one) => one.questions.map(({ title }) => title))).toEqual([
      ['乙', '丙'],
      ['甲'],
      ['丁'],
    ])
  })

  it('leaves out what says nothing about how the round reviews', () => {
    const gone = question('角色已删', SECTION_ID, ['班级审核'])
    ;(gone.currentRevision.reviewPolicy.normal.stages[0] as any).selector.roleIds = ['nobody']
    expect(
      routesInUse(
        read([
          question('已停用', SECTION_ID, ['班级审核'], [], { status: 'voided' }),
          question('自动', SECTION_ID, ['班级审核'], [], { itemType: 'constant' }),
          question('直接', SECTION_ID, []),
          gone,
        ]),
        options,
      ),
    ).toEqual([])
  })
})

describe('taking over the way of another question', () => {
  const round = () => [
    { ...question('竞赛', SECTION_ID, ['班级审核', '辅导员确认']), id: ITEM_ID },
    question('论文', SECTION_ID, ['班级审核', '辅导员确认']),
    question('干部', AWARDS_ID, ['班级审核'], ['学院复核']),
  ]
  const window = () => page.getByTestId('reuse-window')
  const lines = () =>
    [...document.querySelectorAll<HTMLElement>('[data-choose]')].map((one) => one.textContent)
  const look = (at: number) =>
    page.elementLocator(document.querySelectorAll<HTMLElement>('[data-choose]')[at]!).click()
  const key = () => window().getByRole('button', { name: '沿用该流程' })

  it('shows each with its steps and who goes it, and replaces both at once', async () => {
    const saved: Saved[] = []
    await setUp({ items: round(), groups: sections, saved })
    await expect.poll(() => steps('normal')).toHaveLength(2)
    const [kept] = stepKeys('normal')
    await page.getByTestId('flow-reuse').click()
    // the one this question goes already says so, and is not taken over again
    await expect
      .poll(lines)
      .toEqual([
        expect.stringMatching(/班级审核、辅导员确认当前流程论文/),
        expect.stringMatching(/班级审核干部/),
      ])
    await expect.element(key()).toBeDisabled()
    await look(1)
    await expect.element(window()).toMatchTextContent(/学院复核参评人所在班级的审核员/)
    await expect.element(window()).toMatchTextContent(/使用该流程的项目1学生工作干部/)
    await expect.element(window()).toMatchTextContent(/将替换当前的审核环节和复核环节/)
    await key().click()
    await expect.poll(() => steps('escalation')).toHaveLength(1)
    // the step both have stays the step it was
    expect(stepKeys('normal')).toEqual([kept])
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(policyOf(saved[0])).toMatchObject({
      normal: { stages: [{ id: kept, label: '班级审核' }] },
      escalation: { stages: [{ label: '学院复核' }] },
    })
  })

  it('is found by the name of a question or a step, and by the group it is in', async () => {
    await setUp({ items: round(), groups: sections })
    await page.getByTestId('flow-reuse').click()
    await window().getByRole('searchbox').fill('学院')
    await expect.poll(lines).toEqual([expect.stringMatching(/干部/)])
    await window().getByRole('searchbox').fill('论文')
    await expect.poll(lines).toEqual([expect.stringMatching(/论文/)])
    await window().getByRole('searchbox').fill('没有的')
    await expect.element(window()).toMatchTextContent(/没有符合条件的流程/)
    await window().getByRole('searchbox').fill('')
    await window().getByRole('combobox', { name: '所属分组' }).click()
    await page.getByRole('option', { name: '学生工作' }).click()
    await expect.poll(lines).toEqual([expect.stringMatching(/干部/)])
  })

  it('says so in a round where no other question is reviewed', async () => {
    await setUp()
    await page.getByTestId('flow-reuse').click()
    await expect.element(window()).toMatchTextContent(/尚未设置审核流程/)
    await expect.element(key()).toBeDisabled()
  })
})

describe('a copy of a question', () => {
  it('carries everything but what belongs to one question alone', () => {
    const item = formulaItem() as unknown as ItemDto
    const was = draftOf(item, [{ id: PAPER_ID }], options)
    const copy = copyOf(was, (title) => `${title} 副本`)
    expect(copy.title).toBe('竞赛获奖 副本')
    expect(copy.fields).toEqual(was.fields)
    expect(copy.scoring).toMatchObject({
      recognitions: {
        'draft:level': { id: null, label: '认定级别', fieldId: 'claimed-level' },
      },
      bindings: { level: { kind: 'recognition', handle: 'draft:level' } },
    })
    expect(JSON.stringify(copy.scoring)).not.toContain(RECOGNITION_ID)
    expect(copy.stages.map(({ label }) => label)).toEqual(was.stages.map(({ label }) => label))
    expect(copy.stages[0]!.key).not.toBe(was.stages[0]!.key)
    // a name as long as one may be makes room for the word
    const long = copyOf({ ...was, title: '长'.repeat(100) }, (title) => `${title} 副本`)
    expect(long.title).toHaveLength(100)
    expect(long.title.endsWith(' 副本')).toBe(true)
    // one with no name yet is not called a copy of nothing
    expect(copyOf({ ...was, title: ' ' }, (title) => `${title} 副本`).title).toBe('')
    expect(stagesOn(copy, 'normal')).toHaveLength(1)
  })
})
