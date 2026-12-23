import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { addressNow, apiError } from './support/screen.tsx'
import {
  BOTH_CALCULATORS,
  ITEM_ID,
  MINTED_ID,
  OTHER_ID,
  PAPER_ID,
  REVISION_ID,
  SECTION_ID,
  backButton,
  chooseSource,
  composeQuestion,
  editor,
  formulaItem,
  nameBox,
  officerItem,
  officerWithAppeals,
  open,
  paper,
} from './support/question-page.tsx'

/** the row of the structure that opens a question */
const row = (title: string) => page.getByRole('button', { name: title, exact: true })

/** a round with one section, where moving a question asks a reason */
const sectioned = [
  paper,
  { ...paper, id: SECTION_ID, parentGroupId: PAPER_ID, name: '学生工作', cap: '10' },
]
const inSection = () => ({ ...officerItem(), scoreGroupId: SECTION_ID })
/** the plainest change a running round wants a reason for */
const moveToPaper = async () => {
  await page.getByRole('combobox', { name: '所属分组' }).click()
  await page.getByRole('option', { name: '直接计入总分' }).click()
}

// What is typed into a question stays with it for as long as the page is
// open. Going back to the structure or on to another question used to ask
// what to do with it each time, which made looking something up in the
// question beside this one a decision about this one.
describe('what is typed, while the page is open', () => {
  it('is kept when the reader goes back to the structure, and is there on return', async () => {
    await open({ items: [officerItem()], question: ITEM_ID })
    await nameBox().fill('学生干部任职（改）')
    await expect.element(page.getByTestId('item-unsaved')).toBeVisible()

    await backButton().click()
    await expect.element(editor()).not.toBeInTheDocument()
    expect(page.getByRole('alertdialog').elements()).toHaveLength(0)
    // the structure says so on the row, under the name being typed
    await expect.element(page.getByTestId('structure-unsaved')).toBeVisible()

    await row('学生干部任职（改）').click()
    await expect.element(nameBox()).toHaveValue('学生干部任职（改）')
    await expect.element(page.getByTestId('item-unsaved')).toBeVisible()
  })

  it('is kept when the browser goes back, and when it goes to another question', async () => {
    const other = { ...officerItem(), id: OTHER_ID, title: '志愿服务', sortOrder: 1 }
    await open({ items: [officerItem(), other], withBack: true })
    await row('学生干部任职').click()
    await nameBox().fill('学生干部任职（改）')
    expect(addressNow()).toContain(`question=${ITEM_ID}`)

    await page.getByRole('button', { name: '下一个项目' }).click()
    await expect.element(nameBox()).toHaveValue('志愿服务')
    await expect.element(editor()).toHaveAttribute('data-dirty', 'false')
    await expect.element(page.getByTestId('question-list-row').first()).toMatchTextContent('未保存')

    await page.getByTestId('browser-back').click()
    await expect.element(nameBox()).toHaveValue('学生干部任职（改）')
    await page.getByTestId('browser-back').click()
    await expect.element(editor()).not.toBeInTheDocument()
    expect(addressNow()).not.toContain('question=')
    await expect.element(page.getByTestId('structure-unsaved')).toBeVisible()
  })

  it('leaves no trace of a new question nothing was written in, and lists one that was', async () => {
    await composeQuestion()
    await backButton().click()
    await expect.element(editor()).not.toBeInTheDocument()
    expect(page.getByTestId('structure-unsaved').elements()).toHaveLength(0)

    await page.getByRole('button', { name: '新建' }).click()
    await page.getByRole('menuitem', { name: '新建项目' }).click()
    await nameBox().fill('志愿服务')
    await backButton().click()
    await expect.element(page.getByTestId('structure-unsaved')).toBeVisible()
    await row('志愿服务').click()
    await expect.element(nameBox()).toHaveValue('志愿服务')
  })

  it('is thrown away with a new question that is deleted, once that is confirmed', async () => {
    await composeQuestion()
    await nameBox().fill('志愿服务')
    await page.getByRole('button', { name: '更多操作' }).click()
    await page.getByRole('menuitem', { name: '删除' }).click()
    await page.getByRole('alertdialog').getByTestId('confirm-accept').click()
    await expect.element(editor()).not.toBeInTheDocument()
    expect(page.getByTestId('structure-unsaved').elements()).toHaveLength(0)
    expect(addressNow()).not.toContain('question=')
  })
})

describe('saving', () => {
  it('has nothing to press while nothing has changed', async () => {
    await open({ items: [officerWithAppeals()], question: ITEM_ID })
    await expect.element(page.getByTestId('item-save')).toBeDisabled()
    await nameBox().fill('学生干部任职（改）')
    await expect.element(page.getByTestId('item-save')).toBeEnabled()
    // back to what it was, there is nothing to save again
    await nameBox().fill('学生干部任职')
    await expect.element(page.getByTestId('item-save')).toBeDisabled()
    expect(page.getByTestId('item-unsaved').elements()).toHaveLength(0)
  })

  it('gives a new question its id and stays on it, as it was', async () => {
    const saved: { title?: string; scoreGroupId?: string }[] = []
    await composeQuestion({ saved: saved as never })
    await nameBox().fill('志愿服务')
    await page.getByRole('radio', { name: '自动计分' }).click()
    await page.getByRole('textbox', { name: '每人', exact: true }).fill('1')
    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]).toMatchObject({ title: '志愿服务', scoreGroupId: PAPER_ID })
    await vi.waitFor(() => expect(addressNow()).toContain(`question=${ITEM_ID}`))
    await expect.element(page.getByTestId('question-bar')).toHaveAttribute('data-revision', '1')
    await expect.element(page.getByTestId('question-bar')).toHaveAttribute('data-standing', 'draft')
    await expect.element(nameBox()).toHaveValue('志愿服务')
    expect(page.getByTestId('item-unsaved').elements()).toHaveLength(0)
  })

  it('saves and puts to use in one press, in that order', async () => {
    const saved: unknown[] = []
    const statuses: { itemId: string; status: string }[] = []
    await open({
      items: [{ ...officerWithAppeals(), status: 'draft' }],
      question: ITEM_ID,
      saved: saved as never,
      statuses,
    })
    // nothing written: there is only putting it to use
    await expect.element(page.getByTestId('item-publish')).toHaveTextContent('发布')
    await nameBox().fill('学生干部任职（改）')
    await expect.element(page.getByTestId('item-publish')).toHaveTextContent('保存并发布')
    await page.getByTestId('item-publish').click()
    await expect
      .element(page.getByTestId('question-bar'))
      .toHaveAttribute('data-standing', 'active')
    expect(saved).toHaveLength(1)
    expect(statuses).toEqual([{ itemId: ITEM_ID, status: 'active' }])
    await expect.element(page.getByTestId('item-save')).toBeDisabled()
  })

  // The save went through and the publication did not: what was written is
  // safe, and what stands in the way is listed with the way to each.
  it('says a refused publication as one, with the question saved', async () => {
    const saved: unknown[] = []
    await open({
      items: [{ ...officerWithAppeals(), status: 'draft' }],
      question: ITEM_ID,
      saved: saved as never,
      refuseStatus: [
        apiError('ASSESSMENT_ITEM_CONFIG_INVALID', {
          issues: [{ path: 'formConfig.fields[0]', reason: 'field-duplicate' }],
        }),
      ],
    })
    await nameBox().fill('学生干部任职（改）')
    await page.getByTestId('item-publish').click()
    const failure = page.getByTestId('save-failure')
    await expect.element(failure).toMatchTextContent('发布失败')
    expect(saved).toHaveLength(1)
    await expect.element(page.getByTestId('question-bar')).toHaveAttribute('data-standing', 'draft')
    await expect.element(editor()).toHaveAttribute('data-dirty', 'false')
    await expect
      .element(page.getByTestId('form-field-row'))
      .toHaveAttribute('data-problem', 'field-duplicate')
  })

  it('saves both doors when both are open', async () => {
    const saved: { config?: unknown }[] = []
    await open({ items: [officerWithAppeals()], question: ITEM_ID, saved })
    await page.getByRole('checkbox', { name: '工作人员统一认定' }).click()
    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    expect((saved[0]!.config as { entryChannels: string[] }).entryChannels).toEqual([
      'participant',
      'administrative',
    ])
  })

  it('names only the plain facts changed here, so a rename made elsewhere stands', async () => {
    const saved: Record<string, unknown>[] = []
    await open({ items: [officerWithAppeals()], question: ITEM_ID, saved })
    await page.getByRole('checkbox', { name: '工作人员统一认定' }).click()
    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    expect(Object.keys(saved[0]!)).not.toContain('title')
    expect(Object.keys(saved[0]!)).not.toContain('scoreGroupId')
    expect(Object.keys(saved[0]!)).not.toContain('maxEntries')

    // a title changed here is named
    await nameBox().fill('学生干部任职（改）')
    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(2))
    expect(saved[1]).toMatchObject({ title: '学生干部任职（改）' })
    expect(Object.keys(saved[1]!)).not.toContain('scoreGroupId')
  })

  // Going on to the next question while a save is out is how a list is
  // worked through: the answer arrives on another question's screen, and
  // must neither bring the reader back nor leave the first one unsaved.
  it('goes through while the reader is already on the next question', async () => {
    let answer = () => {}
    const answered = new Promise<void>((settle) => {
      answer = settle
    })
    const other = { ...officerItem(), id: OTHER_ID, title: '志愿服务', sortOrder: 1 }
    await open({ items: [officerItem(), other], question: ITEM_ID, answerAfter: answered })
    await nameBox().fill('学生干部任职（改）')
    await page.getByTestId('item-save').click()
    await page.getByRole('button', { name: '下一个项目' }).click()
    await expect.element(nameBox()).toHaveValue('志愿服务')
    answer()
    await vi.waitFor(() =>
      expect(page.getByTestId('question-list-row').first().element().textContent).not.toContain(
        '未保存',
      ),
    )
    expect(addressNow()).toContain(`question=${OTHER_ID}`)
    await page.getByRole('button', { name: '上一个项目' }).click()
    await expect.element(nameBox()).toHaveValue('学生干部任职（改）')
    await expect.element(editor()).toHaveAttribute('data-dirty', 'false')
    expect(page.getByTestId('save-refused').elements()).toHaveLength(0)
  })

  it('lists what a refused save was refused for, and thins the list as each is corrected', async () => {
    const saved: { config?: unknown }[] = []
    let live: readonly { path: string; reason: string }[] = []
    await open({
      items: [officerItem()],
      question: ITEM_ID,
      saved,
      check: () => live,
      refuse: [
        apiError('ASSESSMENT_ITEM_CONFIG_INVALID', {
          issues: [{ path: 'formConfig.fields[0]', reason: 'field-duplicate' }],
        }),
      ],
    })
    await nameBox().fill('学生干部任职（改）')
    live = [{ path: 'formConfig.fields[0]', reason: 'field-duplicate' }]
    await page.getByTestId('item-save').click()

    const failure = page.getByTestId('save-failure')
    await expect.element(failure).toBeVisible()
    await expect.element(failure).toHaveAttribute('data-count', '1')
    await expect.element(page.getByTestId('pending-trigger')).toHaveAttribute('data-failed', 'true')
    // and the row it is about says it too
    await expect
      .element(page.getByTestId('form-field-row'))
      .toHaveAttribute('data-problem', 'field-duplicate')
    expect(saved).toHaveLength(0)

    // corrected: the next reading finds nothing, and the card goes with the fault
    live = []
    await page.getByTestId('form-field-row').click()
    const sheet = page.getByTestId('field-sheet')
    await sheet.getByRole('textbox', { name: '名称' }).fill('任职级别')
    await sheet.getByRole('button', { name: '完成' }).click()
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="save-failure"]')).toBeNull(),
    )
    await expect.element(page.getByTestId('item-save')).toBeEnabled()
  })

  it('says what happened when somebody else saved first, and offers both ways on', async () => {
    const saved: { expectedRevisionId?: unknown }[] = []
    await open({
      items: [officerItem()],
      question: ITEM_ID,
      saved: saved as never,
      refuse: [
        apiError('ASSESSMENT_ITEM_CONFIG_INVALID', {
          issues: [{ path: 'expectedRevisionId', reason: 'item-revision-conflict' }],
        }),
      ],
    })
    await nameBox().fill('学生干部任职（改）')
    await page.getByTestId('item-save').click()
    const notice = page.getByTestId('save-refused')
    await expect.element(notice).toHaveAttribute('data-kind', 'conflict')
    expect(document.querySelector('[data-testid="save-failure"]')).toBeNull()

    // saving over it sends what was composed here against the revision now held
    await notice.getByRole('button', { name: '覆盖保存' }).click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]?.expectedRevisionId).toBe(REVISION_ID)
  })

  it('says a round that holds as many questions as it can takes no new one', async () => {
    await open({
      refuse: [
        apiError('ASSESSMENT_ITEM_CONFIG_INVALID', {
          issues: [{ path: 'batch', reason: 'too-many-items' }],
        }),
      ],
    })
    await page.getByRole('button', { name: '新建' }).click()
    await page.getByRole('menuitem', { name: '新建项目' }).click()
    await expect.element(editor()).toBeVisible()
    await nameBox().fill('第二百零一项')
    await page.getByRole('radio', { name: '自动计分' }).click()
    await page.getByRole('textbox', { name: '每人', exact: true }).fill('1')
    await page.getByTestId('item-save').click()
    await expect.element(page.getByTestId('save-refused')).toHaveAttribute('data-kind', 'full')
    expect(document.querySelector('[data-testid="save-failure"]')).toBeNull()
  })

  it('takes on what the save stored, so a second save keeps the minted determination', async () => {
    const saved: { config?: unknown }[] = []
    await open({
      items: [formulaItem({ defaultFromFieldId: null })],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS,
      saved,
    })
    // a determination of its own, made here: the server mints its id
    await chooseSource('level', '固定值')
    await chooseSource('level', '审核认定')
    await expect.element(page.getByTestId('item-unsaved')).toBeVisible()
    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))

    // saved is saved: nothing is left over for the pane to call unsaved
    await vi.waitFor(() => expect(page.getByTestId('item-unsaved').elements()).toHaveLength(0))

    // and the next save names the determination the first one minted
    await nameBox().fill('竞赛获奖（校级以上）')
    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(2))
    const second = saved[1]!.config as { scoringConfig: unknown }
    expect(JSON.stringify(second.scoringConfig)).toContain(MINTED_ID)
  })

  it('keeps the minted determination when the question moved while its save was out', async () => {
    const saved: { config?: unknown }[] = []
    let answer = () => {}
    const answered = new Promise<void>((settle) => {
      answer = settle
    })
    await open({
      items: [formulaItem({ defaultFromFieldId: null })],
      question: ITEM_ID,
      surfaces: BOTH_CALCULATORS,
      saved,
      answerAfter: answered,
    })
    await chooseSource('level', '固定值')
    await chooseSource('level', '审核认定')
    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))

    // written while the save is out, so the answer meets a composition that
    // is no longer the one it was asked about
    await nameBox().fill('竞赛获奖（校级以上）')
    await expect.element(page.getByTestId('item-save')).toBeDisabled()
    answer()
    await expect.element(page.getByTestId('item-save')).toBeEnabled()

    // what was typed stays, and the next save names the determination the
    // first one minted instead of creating another
    await expect.element(nameBox()).toHaveValue('竞赛获奖（校级以上）')
    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(2))
    const second = saved[1]!.config as { scoringConfig: unknown }
    expect(JSON.stringify(second.scoringConfig)).toContain(MINTED_ID)
  })
})

// Leaving for another page asks the application's own question, with a
// way to save on the way out; moving between questions stays on the page
// and asks nothing.
describe('leaving the page', () => {
  it('asks before another page is opened over unsaved changes, and saves on the way out', async () => {
    const saved: Record<string, unknown>[] = []
    // the round read again after the save answers late, as it can over a
    // real network: late enough to land after the reader has left
    await open({
      items: [officerItem()],
      question: ITEM_ID,
      saved,
      elsewhere: true,
      slowReads: 150,
    })
    await nameBox().fill('学生干部任职（改）')
    await page.getByRole('link', { name: 'elsewhere' }).click()
    const asked = page.getByRole('alertdialog')
    await expect.element(asked).toBeVisible()
    // still on the question while the reader decides
    expect(addressNow()).toContain('/items')
    await asked.getByRole('button', { name: '保存并离开' }).click()
    await expect.element(page.getByTestId('elsewhere')).toBeVisible()
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ title: '学生干部任职（改）' })
    // and the save does not bring the reader back to the question it saved
    await new Promise((settle) => setTimeout(settle, 400))
    expect(addressNow()).toContain('/access')
    expect(document.querySelector('[data-testid="item-editor"]')).toBeNull()
  })

  it('stays on a question whose save cannot go through on the way out, and says why', async () => {
    const saved: Record<string, unknown>[] = []
    await open({ items: [officerItem()], question: ITEM_ID, saved, elsewhere: true })
    await nameBox().fill('')
    await page.getByRole('link', { name: 'elsewhere' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '保存并离开' }).click()
    await new Promise((settle) => setTimeout(settle, 400))
    expect(addressNow()).toContain('/items')
    await expect.element(editor()).toBeVisible()
    expect(saved).toHaveLength(0)
    await expect.element(page.getByTestId('pending-trigger')).toBeVisible()

    // letting the changes go is leaving without them
    await page.getByRole('link', { name: 'elsewhere' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '放弃修改' }).click()
    await expect.element(page.getByTestId('elsewhere')).toBeVisible()
    expect(saved).toHaveLength(0)
  })

  it('asks the reason a running round wants on the way out, then leaves once saved', async () => {
    const saved: Record<string, unknown>[] = []
    await open({
      items: [inSection()],
      groups: sectioned,
      question: ITEM_ID,
      status: 'active',
      saved,
      elsewhere: true,
    })
    await moveToPaper()
    await page.getByRole('link', { name: 'elsewhere' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '保存并离开' }).click()
    // asked here, where the question is, and nothing saved or left yet
    const asked = page.getByRole('dialog', { name: '变更原因' })
    await expect.element(asked).toBeVisible()
    expect(addressNow()).toContain('/items')
    expect(saved).toHaveLength(0)
    await asked.getByRole('textbox').fill('并入总分')
    await asked.getByRole('button', { name: '保存' }).click()
    await expect.element(page.getByTestId('elsewhere')).toBeVisible()
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ scoreGroupId: PAPER_ID, reason: '并入总分' })
    await new Promise((settle) => setTimeout(settle, 300))
    expect(addressNow()).toContain('/access')
  })

  it('stays on the question when the reason is not given, and does not leave on a later save', async () => {
    const saved: Record<string, unknown>[] = []
    await open({
      items: [inSection()],
      groups: sectioned,
      question: ITEM_ID,
      status: 'active',
      saved,
      elsewhere: true,
    })
    await moveToPaper()
    await page.getByRole('link', { name: 'elsewhere' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '保存并离开' }).click()
    const asked = page.getByRole('dialog', { name: '变更原因' })
    await expect.element(asked).toBeVisible()
    await asked.getByRole('button', { name: '取消' }).click()
    await vi.waitFor(() => expect(page.getByRole('dialog').elements()).toHaveLength(0))
    // saved on its own afterwards, the question stays where it is
    await page.getByTestId('item-save').click()
    const again = page.getByRole('dialog', { name: '变更原因' })
    await again.getByRole('textbox').fill('并入总分')
    await again.getByRole('button', { name: '保存' }).click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    await new Promise((settle) => setTimeout(settle, 300))
    expect(addressNow()).toContain('/items')
    await expect.element(editor()).toBeVisible()
  })

  it('lets the reader leave while the round is read again after a save', async () => {
    const saved: Record<string, unknown>[] = []
    await open({
      items: [officerItem()],
      question: ITEM_ID,
      saved,
      elsewhere: true,
      slowReads: 600,
    })
    await nameBox().fill('学生干部任职（改）')
    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="item-unsaved"]')).toBeNull(),
    )
    await page.getByRole('link', { name: 'elsewhere' }).click()
    await expect.element(page.getByTestId('elsewhere')).toBeVisible()
    await new Promise((settle) => setTimeout(settle, 1000))
    expect(addressNow()).toContain('/access')
    expect(document.querySelector('[data-testid="item-editor"]')).toBeNull()
  })

  it('lets the page go without asking when nothing was changed', async () => {
    await open({ items: [officerItem()], question: ITEM_ID, elsewhere: true })
    await expect.element(editor()).toBeVisible()
    await page.getByRole('link', { name: 'elsewhere' }).click()
    await expect.element(page.getByTestId('elsewhere')).toBeVisible()
    expect(page.getByRole('alertdialog').elements()).toHaveLength(0)
  })

  // One "save and leave" can only save one of them, so with several changed
  // it is not offered: going and see is, or letting them all go.
  it('offers no save on the way out when more than one question has changes', async () => {
    const saved: unknown[] = []
    const other = { ...officerItem(), id: OTHER_ID, title: '志愿服务', sortOrder: 1 }
    await open({
      items: [officerItem(), other],
      question: ITEM_ID,
      elsewhere: true,
      saved: saved as never,
    })
    await nameBox().fill('学生干部任职（改）')
    await page.getByRole('button', { name: '下一个项目' }).click()
    await expect.element(nameBox()).toHaveValue('志愿服务')
    await nameBox().fill('志愿服务（改）')
    await page.getByRole('link', { name: 'elsewhere' }).click()
    const asked = page.getByRole('alertdialog')
    await expect.element(asked).toBeVisible()
    expect(asked.getByRole('button', { name: '保存并离开' }).elements()).toHaveLength(0)
    await asked.getByRole('button', { name: '放弃修改' }).click()
    await expect.element(page.getByTestId('elsewhere')).toBeVisible()
    expect(saved).toHaveLength(0)
  })

  it('asks from the structure as well, where a question left behind still has changes', async () => {
    await open({ items: [officerItem()], question: ITEM_ID, elsewhere: true })
    await nameBox().fill('学生干部任职（改）')
    await backButton().click()
    await expect.element(page.getByTestId('structure-unsaved')).toBeVisible()
    await page.getByRole('link', { name: 'elsewhere' }).click()
    await expect.element(page.getByRole('alertdialog')).toBeVisible()
  })
})
