import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { copyOf, draftOf } from '../src/client/items/editor/draft/reading.ts'
import { stagesOn } from '../src/client/items/editor/draft/writing.ts'
import { routesInUse, usualRoute } from '../src/client/items/editor/routes.ts'
import type { ItemDto } from '../src/client/entry/model.ts'
import { addressNow } from './support/screen.tsx'
import {
  BOTH_CALCULATORS,
  ITEM_ID,
  ORG_TYPE_ID,
  OTHER_ID,
  PAPER_ID,
  RECOGNITION_ID,
  ROLE_ID,
  SECTION_ID,
  backButton,
  composeQuestion,
  editor,
  formulaItem,
  nameBox,
  officerItem,
  open,
  paper,
} from './support/question-page.tsx'

// Setting a question up like another one: a whole question copied, or the
// two routes of one taken over, or the routes a new question starts with.

const AWARDS_ID = '55555555-5555-4555-8555-5555555555a2'
const sections = [
  { ...paper },
  { ...paper, id: SECTION_ID, parentGroupId: PAPER_ID, name: '学业表现' },
  { ...paper, id: AWARDS_ID, parentGroupId: PAPER_ID, name: '学生工作', sortOrder: 1 },
]
const options = {
  orgTypes: [{ id: ORG_TYPE_ID, name: '班级' }],
  roles: [{ id: ROLE_ID, name: '审核员' }],
}

const step = (id: string, label: string, over: Record<string, unknown> = {}) => ({
  id,
  label,
  selector: { kind: 'roleAt', nodeTypeId: ORG_TYPE_ID, roleIds: [ROLE_ID] },
  quorum: { type: 'any' },
  ...over,
})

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
  const base = officerItem()
  const at = (label: string, index: number) => step(`s${made}-${index}`, label)
  return {
    ...base,
    id: `66666666-6666-4666-8666-${String(made).padStart(12, '0')}`,
    title,
    scoreGroupId,
    sortOrder: made,
    currentRevision: {
      ...base.currentRevision,
      reviewPolicy: {
        normal: { stages: normal.map(at) },
        escalation: { stages: escalation.map((label, index) => at(label, index + 10)) },
      },
    },
    ...over,
  }
}
const read = (items: readonly unknown[]) => items as unknown as readonly ItemDto[]
const labels = (stages: readonly { label: string }[]) => stages.map((one) => one.label)

const steps = (chain: 'normal' | 'escalation') =>
  [
    ...document.querySelectorAll<HTMLElement>(
      `[data-testid="chain-${chain}"] [data-testid="chain-step"]`,
    ),
  ].map((node) => node.textContent ?? '')
const stepKeys = (chain: 'normal' | 'escalation') =>
  [
    ...document.querySelectorAll<HTMLElement>(
      `[data-testid="chain-${chain}"] [data-testid="chain-step"]`,
    ),
  ].map((node) => node.dataset['stageKey'])
const menu = async (item: string) => {
  await page.getByRole('button', { name: '更多操作' }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

describe('the routes a round has in use', () => {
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
    expect(routes.map((one) => one.questions.map((q) => q.title))).toEqual([
      ['乙', '丙'],
      ['甲'],
      ['丁'],
    ])
  })

  it('leaves out what says nothing about how the round reviews', () => {
    const gone = question('角色已删', SECTION_ID, ['班级审核'])
    gone.currentRevision.reviewPolicy.normal.stages[0]!.selector.roleIds = ['nobody']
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

  it('starts a question the way most of its section goes, or most of the round', () => {
    const items = read([
      question('甲', SECTION_ID, ['班级审核']),
      question('乙', AWARDS_ID, ['年级审核'], ['学院复核']),
      question('丙', AWARDS_ID, ['年级审核'], ['学院复核']),
    ])
    expect(labels(usualRoute(items, SECTION_ID, options))).toEqual(['班级审核'])
    expect(labels(usualRoute(items, AWARDS_ID, options))).toEqual(['年级审核', '学院复核'])
    expect(labels(usualRoute(items, '', options))).toEqual(['年级审核', '学院复核'])
    expect(usualRoute([], '', options)).toEqual([])
    // its steps are its own from the start
    const [first] = usualRoute(items, SECTION_ID, options)
    expect(items[0]!.currentRevision!.reviewPolicy).not.toMatchObject({
      normal: { stages: [{ id: first!.key }] },
    })
  })
})

describe('a new question', () => {
  const round = () => [
    question('竞赛', SECTION_ID, ['班级审核']),
    question('论文', SECTION_ID, ['班级审核']),
    question('干部', AWARDS_ID, ['年级审核'], ['学院复核']),
    question('寝室', AWARDS_ID, ['年级审核'], ['学院复核']),
    question('献血', AWARDS_ID, ['年级审核'], ['学院复核']),
  ]

  it('has the usual route already, and is no more written in than a blank one', async () => {
    await composeQuestion({ items: round(), groups: sections })
    // no section was meant yet, so it is the round's
    await vi.waitFor(() => expect(steps('normal')).toHaveLength(1))
    expect(steps('normal')[0]).toContain('年级审核')
    expect(steps('escalation')[0]).toContain('学院复核')
    await expect.element(page.getByTestId('review-chain')).toMatchTextContent('与其他 3 个项目相同')
    await expect.element(editor()).toHaveAttribute('data-dirty', 'false')
    await expect.element(nameBox()).toHaveFocus()
    await backButton().click()
    await expect.element(editor()).not.toBeInTheDocument()
    expect(page.getByTestId('structure-unsaved').elements()).toHaveLength(0)
  })

  it('takes the route of the section it is composed into', async () => {
    const items = round()
    await open({ items, groups: sections, question: items[0]!.id })
    await page.getByRole('button', { name: '新建项目' }).click()
    await expect.element(nameBox()).toHaveValue('')
    await vi.waitFor(() => expect(steps('normal')[0]).toContain('班级审核'))
    expect(steps('escalation')).toHaveLength(0)
  })
})

describe('taking over the routes of another question', () => {
  const round = () => [
    { ...question('竞赛', SECTION_ID, ['班级审核', '辅导员确认']), id: ITEM_ID },
    question('论文', SECTION_ID, ['班级审核', '辅导员确认']),
    question('干部', AWARDS_ID, ['班级审核'], ['学院复核']),
  ]

  it('lists them by the questions that use them, and replaces both routes at once', async () => {
    const saved: { config?: unknown }[] = []
    await open({ items: round(), groups: sections, question: ITEM_ID, saved })
    await vi.waitFor(() => expect(steps('normal')).toHaveLength(2))
    const [kept] = stepKeys('normal')

    await page.getByTestId('route-reuse').click()
    const choices = page.getByTestId('route-choice')
    await expect.element(choices.nth(1)).toBeVisible()
    expect(choices.elements()).toHaveLength(2)
    // the question's own routes are the ones another question has as well
    await expect.element(choices.nth(0)).toHaveAttribute('aria-current', 'true')
    await expect.element(choices.nth(0)).toMatchTextContent('论文')
    await expect.element(choices.nth(1)).toMatchTextContent('班级审核（班级、审核员）')
    await expect.element(choices.nth(1)).toMatchTextContent('学院复核（班级、审核员）')
    await choices.nth(1).click()

    // nothing is asked: what stood there can be picked from the list again
    expect(page.getByRole('alertdialog').elements()).toHaveLength(0)
    await vi.waitFor(() => expect(steps('escalation')).toHaveLength(1))
    expect(steps('normal')).toHaveLength(1)
    // the step both have stays the step it was
    expect(stepKeys('normal')).toEqual([kept])

    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]!.config).toMatchObject({
      reviewPolicy: {
        normal: { stages: [{ id: kept, label: '班级审核' }] },
        escalation: { stages: [{ label: '学院复核' }] },
      },
    })
  })

  it('asks first where what it replaces is nowhere else in the round', async () => {
    const items = round()
    await open({ items: [items[0]!, items[2]!], groups: sections, question: ITEM_ID })
    await vi.waitFor(() => expect(steps('normal')).toHaveLength(2))
    // nobody else goes this way, so there is nobody to be the same as
    expect(page.getByTestId('review-chain').element().textContent).not.toContain('相同')

    const take = async () => {
      await page.getByTestId('route-reuse').click()
      await page.getByTestId('route-choice').click()
      await expect.element(page.getByRole('alertdialog')).toBeVisible()
    }
    await take()
    await page.getByTestId('confirm-dismiss').click()
    expect(steps('normal')).toHaveLength(2)
    await take()
    await page.getByTestId('confirm-accept').click()
    await vi.waitFor(() => expect(steps('normal')).toHaveLength(1))
    expect(steps('escalation')).toHaveLength(1)
  })

  it('offers nothing in a round where no other question is reviewed', async () => {
    await open({ items: [officerItem()], question: ITEM_ID })
    await vi.waitFor(() => expect(steps('normal')).toHaveLength(1))
    expect(page.getByTestId('route-reuse').elements()).toHaveLength(0)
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
    expect(labels(copy.stages)).toEqual(labels(was.stages))
    expect(copy.stages[0]!.key).not.toBe(was.stages[0]!.key)
    // a name as long as one may be makes room for the word
    const long = copyOf({ ...was, title: '长'.repeat(100) }, (title) => `${title} 副本`)
    expect(long.title).toHaveLength(100)
    expect(long.title.endsWith(' 副本')).toBe(true)
    // one with no name yet is not called a copy of nothing
    expect(copyOf({ ...was, title: ' ' }, (title) => `${title} 副本`).title).toBe('')
    expect(stagesOn(copy, 'normal')).toHaveLength(1)
  })

  it('opens beside the one it was taken from, and is saved as a question of its own', async () => {
    const saved: { title?: string; config?: Record<string, any> }[] = []
    const touched: string[] = []
    await open({
      items: [{ ...formulaItem(), id: OTHER_ID }],
      surfaces: BOTH_CALCULATORS,
      question: OTHER_ID,
      saved,
      touched,
    })
    // as it stands here, changes and all
    await page
      .getByTestId('question-form')
      .getByRole('textbox', { name: '说明', exact: true })
      .fill('附上证书')
    await menu('复制')

    await expect.element(nameBox()).toHaveValue('竞赛获奖 副本')
    await expect.element(page.getByTestId('question-bar')).toHaveAttribute('data-standing', 'new')
    // its name is what is seen to first, and typing replaces it
    await expect.element(nameBox()).toHaveFocus()
    const box = nameBox().element() as HTMLInputElement
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, '竞赛获奖 副本'.length])
    expect(addressNow()).toContain('question=draft')
    // both are in the list, each with something to save
    expect(page.getByTestId('question-list-row').elements()).toHaveLength(2)

    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    expect(touched).toHaveLength(0)
    expect(saved[0]).toMatchObject({
      title: '竞赛获奖 副本',
      config: { displayConfig: { description: '附上证书' } },
    })
    const scoring = saved[0]!.config!['scoringConfig']
    expect(scoring.recognitions).toHaveLength(1)
    expect(scoring.recognitions[0]).not.toHaveProperty('id')
    expect(JSON.stringify(scoring)).not.toContain(RECOGNITION_ID)
  })

  it("is offered on the question's row, and not in a round that is closed", async () => {
    await open({ items: [officerItem()] })
    const rowMenu = page.getByRole('button', { name: '「学生干部任职」的更多操作' })
    await rowMenu.click()
    await page.getByRole('menuitem', { name: '复制' }).click()
    await expect.element(nameBox()).toHaveValue('学生干部任职 副本')
    await expect.element(editor()).toHaveAttribute('data-dirty', 'true')
  })

  it('is not offered in a round that is closed', async () => {
    await open({ items: [officerItem()], question: ITEM_ID, status: 'archived' })
    await expect.element(editor()).toBeVisible()
    expect(page.getByRole('button', { name: '更多操作' }).elements()).toHaveLength(0)
  })
})
