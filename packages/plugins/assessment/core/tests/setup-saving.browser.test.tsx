import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  amountBox,
  BOTH_CALCULATORS,
  compose,
  determine,
  filedRows,
  formulaItem,
  GRADE,
  ITEM_ID,
  MINTED_ID,
  nameBox,
  officerItem,
  officerWithAppeals,
  open,
  OTHER_ID,
  paper,
  PAPER_ID,
  pick,
  pickGroup,
  previewFor,
  REVISION_ID,
  saveKey,
  SECTION_ID,
  sheet,
  standing,
  turnTo,
} from './support/question-page.tsx'
import { addressNow, apiError } from './support/screen.tsx'
import type { QuestionBasisContext } from '../src/surfaces.ts'

// Saving a question from any of its pages, what a save is asked and refused,
// and what becomes of whatever is not saved when the reader goes on.

beforeEach(() => page.viewport(1600, 900))
afterEach(() => page.viewport(1280, 800))

const other = () => ({ ...officerItem(), id: OTHER_ID, title: '志愿服务', sortOrder: 1 })
/** a round with one section, where moving a question asks for a reason */
const sectioned = [
  paper,
  { ...paper, id: SECTION_ID, parentGroupId: PAPER_ID, name: '学生工作', cap: '10' },
]
const inSection = () => ({ ...officerItem(), scoreGroupId: SECTION_ID })
const setUp = (had: Parameters<typeof open>[0] = {}) =>
  open({ items: [officerItem()], question: ITEM_ID, panel: 'basics', ...had })
/** the way back to the question, and from there to all of them */
const toAll = async () => {
  await page.getByTestId('setup-back').click()
  await page
    .getByRole('navigation', { name: '项目配置' })
    .getByRole('button', { name: '全部项目' })
    .click()
  await expect.element(page.getByTestId('paper-table')).toBeVisible()
}
/** into the pages a question is set up on, from its line in the list */
const intoSetup = async (title: string, way = '进入配置') => {
  await page.getByTestId('paper-table').getByRole('button', { name: title }).click()
  await page.getByRole('dialog', { name: title }).getByRole('button', { name: way }).click()
  await expect.element(sheet()).toBeVisible()
}
const unsaved = () => page.getByTestId('setup-unsaved')
const refused = () => page.getByTestId('setup-refused')
const toPaper = async () => {
  await turnTo('scoring')
  await pickGroup(PAPER_ID)
}
const elsewhere = () => page.getByTestId('elsewhere')
const leave = () => page.getByRole('link', { name: 'elsewhere' }).click()
const wait = (ms: number) => new Promise((settle) => setTimeout(settle, ms))

describe('what is written, while the page of the round is open', () => {
  it('is kept when the reader goes back to the list, which says so, and is there on return', async () => {
    await setUp()
    await nameBox().fill('学生干部任职（改）')
    await expect.element(unsaved()).toBeVisible()
    await toAll()
    expect(page.getByRole('alertdialog').elements()).toHaveLength(0)
    await expect
      .element(page.getByTestId('paper-table'))
      .toMatchTextContent(/学生干部任职有未保存的修改/)
    await intoSetup('学生干部任职')
    await expect.element(nameBox()).toHaveValue('学生干部任职（改）')
    await expect.element(unsaved()).toBeVisible()
  })

  it('is kept when the browser goes back, page by page', async () => {
    await setUp({ withBack: true })
    await nameBox().fill('学生干部任职（改）')
    await turnTo('fields')
    await page.getByTestId('browser-back').click()
    await expect.element(sheet()).toHaveAttribute('data-leaf', 'basics')
    await expect.element(nameBox()).toHaveValue('学生干部任职（改）')
  })

  it('leaves no trace of a question nothing was written in, and lists one that was', async () => {
    await compose({ items: [other()] })
    await toAll()
    expect(page.getByTestId('paper-table').getByText('未保存').elements()).toHaveLength(0)
    await page.getByRole('button', { name: '新建' }).click()
    await page.getByRole('menuitem', { name: '新建项目' }).click()
    await nameBox().fill('班级荣誉')
    await toAll()
    await intoSetup('班级荣誉', '继续配置')
    await expect.element(nameBox()).toHaveValue('班级荣誉')
  })
})

describe('saving', () => {
  it('has nothing to press while nothing has changed', async () => {
    await setUp({ items: [officerWithAppeals()] })
    await expect.element(saveKey()).toBeDisabled()
    await nameBox().fill('学生干部任职（改）')
    await expect.element(saveKey()).toBeEnabled()
    // back to what it was, there is nothing to save again
    await nameBox().fill('学生干部任职')
    await expect.element(saveKey()).toBeDisabled()
    await expect.element(unsaved()).not.toBeInTheDocument()
  })

  it('is done by the key everybody saves with as well', async () => {
    const saved: Record<string, unknown>[] = []
    await setUp({ saved })
    await nameBox().fill('学生干部任职（改）')
    await userEvent.keyboard('{ControlOrMeta>}s{/ControlOrMeta}')
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    // and does nothing where there is nothing to save
    await expect.element(saveKey()).toBeDisabled()
    await userEvent.keyboard('{ControlOrMeta>}s{/ControlOrMeta}')
    await wait(150)
    expect(saved).toHaveLength(1)
  })

  it('gives a new question its id and stays on the page it was saved from', async () => {
    const saved: { title?: string; scoreGroupId?: string }[] = []
    await compose({ saved: saved as never })
    await nameBox().fill('志愿服务')
    await pick('automatic')
    await turnTo('scoring')
    await amountBox().fill('1')
    await saveKey().click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]).toMatchObject({ title: '志愿服务', scoreGroupId: PAPER_ID })
    await vi.waitFor(() => expect(addressNow()).toContain(`question=${ITEM_ID}`))
    await expect.element(sheet()).toHaveAttribute('data-leaf', 'scoring')
    await expect.element(standing()).toHaveTextContent('未发布第 1 版')
    await expect.element(amountBox()).toHaveValue('1')
    await expect.element(unsaved()).not.toBeInTheDocument()
  })

  it('saves and puts to use in one press, in that order', async () => {
    const saved: unknown[] = []
    const statuses: { itemId: string; status: string }[] = []
    await setUp({
      items: [{ ...officerWithAppeals(), status: 'draft' }],
      saved: saved as never,
      statuses,
    })
    await nameBox().fill('学生干部任职（改）')
    await page.getByTestId('setup-publish').click()
    await expect.element(standing()).toHaveAttribute('data-standing', 'active')
    expect(saved).toHaveLength(1)
    expect(statuses).toEqual([{ itemId: ITEM_ID, status: 'active' }])
    await expect.element(saveKey()).toBeDisabled()
  })

  // The save went through and the publication did not: what was written is
  // safe, and what stands in the way is said on the page it is seen to on.
  it('says a refused publication as one, with the question saved', async () => {
    const saved: unknown[] = []
    await setUp({
      items: [{ ...officerWithAppeals(), status: 'draft' }],
      saved: saved as never,
      refuseStatus: [
        apiError('ASSESSMENT_ITEM_CONFIG_INVALID', {
          issues: [{ path: 'formConfig.fields[0]', reason: 'field-duplicate' }],
        }),
      ],
    })
    await nameBox().fill('学生干部任职（改）')
    await page.getByTestId('setup-publish').click()
    await expect.element(page.getByTestId('setup-stopped')).toMatchTextContent(/暂不能发布/)
    expect(saved).toHaveLength(1)
    await expect.element(standing()).toHaveAttribute('data-standing', 'draft')
    await expect.element(unsaved()).not.toBeInTheDocument()
    await page.getByTestId('setup-owes-fields').click()
    await expect.element(filedRows()).toMatchTextContent(/重复/)
  })

  it('names only the plain facts changed here, so a rename made elsewhere stands', async () => {
    const saved: Record<string, any>[] = []
    await setUp({ items: [officerWithAppeals()], saved })
    await pick('administrative')
    await saveKey().click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]!['config'].entryChannels).toEqual(['participant', 'administrative'])
    for (const fact of ['title', 'scoreGroupId', 'maxEntries'])
      expect(Object.keys(saved[0]!)).not.toContain(fact)
    await nameBox().fill('学生干部任职（改）')
    await saveKey().click()
    await vi.waitFor(() => expect(saved).toHaveLength(2))
    expect(saved[1]).toMatchObject({ title: '学生干部任职（改）' })
    expect(Object.keys(saved[1]!)).not.toContain('scoreGroupId')
  })

  // The answer arrives on another page, and must neither bring the reader
  // back nor leave the question unsaved.
  it('goes through while the reader is already among the others', async () => {
    let answer = () => {}
    const answerAfter = new Promise<void>((settle) => {
      answer = settle
    })
    await setUp({ items: [officerItem(), other()], answerAfter })
    await nameBox().fill('学生干部任职（改）')
    await saveKey().click()
    await toAll()
    answer()
    const table = page.getByTestId('paper-table')
    await vi.waitFor(() => expect(table.element().textContent).not.toContain('未保存'))
    expect(addressNow()).not.toContain('question=')
    await expect.element(table).toMatchTextContent(/学生干部任职（改）/)
  })

  it('says what a refused save was refused for, and takes it back as it is corrected', async () => {
    let live: readonly { path: string; reason: string }[] = []
    await setUp({
      panel: 'fields',
      check: () => live,
      refuse: [
        apiError('ASSESSMENT_ITEM_CONFIG_INVALID', {
          issues: [{ path: 'formConfig.fields[0]', reason: 'field-duplicate' }],
        }),
      ],
    })
    await userEvent.click(page.getByRole('button', { name: '获奖级别必填' }))
    live = [{ path: 'formConfig.fields[0]', reason: 'field-duplicate' }]
    await saveKey().click()
    await expect.element(page.getByTestId('setup-owes-fields')).toBeVisible()
    await expect.element(filedRows()).toMatchTextContent(/重复/)
    live = []
    await filedRows()
      .getByRole('button', { name: /获奖级别/ })
      .first()
      .click()
    await page.getByTestId('filed-name').fill('任职级别')
    await expect.element(page.getByTestId('setup-stopped')).not.toBeInTheDocument()
    await expect.element(saveKey()).toBeEnabled()
  })

  it('says so when somebody else saved first, and offers both ways on', async () => {
    const saved: Record<string, unknown>[] = []
    const conflict = () =>
      apiError('ASSESSMENT_ITEM_CONFIG_INVALID', {
        issues: [{ path: 'expectedRevisionId', reason: 'item-revision-conflict' }],
      })
    await setUp({ saved, refuse: [conflict(), conflict()] })
    await nameBox().fill('学生干部任职（改）')
    await saveKey().click()
    await expect.element(refused()).toHaveAttribute('data-kind', 'conflict')
    // what is there now, in the place of what was written
    await refused().getByRole('button', { name: '重新加载' }).click()
    await expect.element(nameBox()).toHaveValue('学生干部任职')
    await expect.element(refused()).not.toBeInTheDocument()
    // or what was written, over the version there is now
    await nameBox().fill('学生干部任职（改）')
    await saveKey().click()
    await refused().getByRole('button', { name: '覆盖保存' }).click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]).toMatchObject({
      title: '学生干部任职（改）',
      expectedRevisionId: REVISION_ID,
    })
  })

  it('says a round that holds as many questions as it can takes no new one', async () => {
    await compose({
      refuse: [
        apiError('ASSESSMENT_ITEM_CONFIG_INVALID', {
          issues: [{ path: 'batch', reason: 'too-many-items' }],
        }),
      ],
    })
    await nameBox().fill('第二百零一项')
    await pick('automatic')
    await turnTo('scoring')
    await amountBox().fill('1')
    await saveKey().click()
    await expect.element(refused()).toHaveAttribute('data-kind', 'full')
    await expect.element(page.getByTestId('setup-stopped')).not.toBeInTheDocument()
  })

  it('takes on what the save stored, so the next one keeps the determination it made', async () => {
    const saved: Record<string, any>[] = []
    let answer = () => {}
    const answerAfter = new Promise<void>((settle) => {
      answer = settle
    })
    await setUp({
      items: [formulaItem({ bindings: { bonus: { kind: 'constant', value: '65.5' } } })],
      preview: previewFor('formula@1', {
        parameters: { level: { ...GRADE, title: '等级分' }, bonus: { ...GRADE, title: '加分' } },
      }),
      panel: 'fields',
      surfaces: BOTH_CALCULATORS,
      saved,
      answerAfter,
    })
    // determined for the first time, it has no identity until it is saved
    await determine('bonus')
    await saveKey().click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    const named = (at: number) =>
      saved[at]!['config'].scoringConfig.recognitions.find(
        (one: { label: string }) => one.label === '加分',
      )
    expect(named(0).id ?? null).toBeNull()
    // written while the save is out, so the answer meets something else
    await turnTo('basics')
    await nameBox().fill('竞赛获奖（校级以上）')
    await expect.element(saveKey()).toBeDisabled()
    answer()
    await expect.element(saveKey()).toBeEnabled()
    await expect.element(nameBox()).toHaveValue('竞赛获奖（校级以上）')
    await saveKey().click()
    await vi.waitFor(() => expect(saved).toHaveLength(2))
    expect(named(1).id).toBe(MINTED_ID)
  })

  it('finds nothing to save where something was changed and changed back', async () => {
    await setUp({
      items: [formulaItem()],
      panel: 'fields',
      surfaces: BOTH_CALCULATORS,
    })
    await determine('level')
    await expect.element(unsaved()).toBeVisible()
    await determine('level')
    await expect.element(unsaved()).not.toBeInTheDocument()
    await expect.element(saveKey()).toBeDisabled()
  })
})

// Leaving for another page asks the application's own question, with a way
// to save on the way out; moving about among the questions asks nothing.
// What else a question is judged by is another plugin's to keep, and goes with
// the question: it is sent with it, and a refusal of it stands where that
// plugin draws it until it is changed there.
describe('what another plugin keeps of a question', () => {
  /** a word for each thing it is judged by, as whoever keeps them would draw them */
  function Keeper({ context: { parts, shown } }: { context: QuestionBasisContext }) {
    if (shown.kind !== 'document') return null
    const words = (parts['neighbour']?.held ?? []) as readonly string[]
    const put = (next: readonly string[]) =>
      shown.onPart('neighbour', next.length === 0 ? null : { held: next, sent: { words: next } })
    const wrong = shown.refused['neighbour'] ?? []
    return shown.part({
      name: '其他依据',
      children: (
        <>
          {words.map((word, at) => (
            <button key={word} type="button" onClick={() => put(words.filter((w) => w !== word))}>
              {`取消${word}${wrong.includes(`words.${String(at)}`) ? '（不可用）' : ''}`}
            </button>
          ))}
          <button type="button" onClick={() => put([...words, `依据${String(words.length + 1)}`])}>
            加一项
          </button>
        </>
      ),
    })
  }
  const add = () => page.getByRole('button', { name: '加一项' })
  const owes = () => page.getByTestId('setup-owes-basis')

  it('is saved with it, and nothing else of it is touched', async () => {
    const saved: { config?: unknown }[] = []
    await setUp({ panel: 'basis', keeper: Keeper, saved })
    await expect.element(saveKey()).toBeDisabled()
    await add().click()
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(saved[0]!.config).toMatchObject({ parts: { neighbour: { words: ['依据1'] } } })
    await expect.element(saveKey()).toBeDisabled()
  })

  it('says where it was refused for as long as that is there', async () => {
    const saved: { config?: unknown }[] = []
    await setUp({
      panel: 'basis',
      keeper: Keeper,
      saved,
      refuse: [
        apiError('ASSESSMENT_ITEM_CONFIG_INVALID', {
          issues: [{ path: 'parts.neighbour.words.1', reason: 'not-usable' }],
        }),
      ],
    })
    await add().click()
    await add().click()
    await turnTo('basics')
    await saveKey().click()
    // the page it is on says so, and the act leads there
    await expect.element(owes()).toMatchTextContent('1 项依据已不能引用')
    // what is changed elsewhere does not make it any better
    await nameBox().fill('学生干部任职（改）')
    await wait(900)
    await expect.element(owes()).toBeVisible()
    await turnTo('basis')
    await page.getByRole('button', { name: '取消依据2（不可用）' }).click()
    await expect.element(owes()).not.toBeInTheDocument()
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(saved[0]!.config).toMatchObject({ parts: { neighbour: { words: ['依据1'] } } })
  })
})

describe('leaving the page', () => {
  it('asks before another page is opened over changes, and saves on the way out', async () => {
    const saved: Record<string, unknown>[] = []
    // the round read again after the save answers late, as it can over a
    // real network: late enough to land after the reader has left
    await setUp({ saved, elsewhere: true, slowReads: 150 })
    await nameBox().fill('学生干部任职（改）')
    await leave()
    const asked = page.getByRole('alertdialog')
    await expect.element(asked).toBeVisible()
    expect(addressNow()).toContain('/items')
    await asked.getByRole('button', { name: '保存并离开' }).click()
    await expect.element(elsewhere()).toBeVisible()
    expect(saved).toHaveLength(1)
    // and the save does not bring the reader back to the question it saved
    await wait(400)
    expect(addressNow()).toContain('/access')
    await expect.element(sheet()).not.toBeInTheDocument()
  })

  it('stays on a question whose save cannot go through, and says why', async () => {
    const saved: Record<string, unknown>[] = []
    await setUp({ saved, elsewhere: true })
    await nameBox().fill('')
    await leave()
    await page.getByRole('alertdialog').getByRole('button', { name: '保存并离开' }).click()
    await expect.element(page.getByTestId('setup-owes-basics')).toBeVisible()
    expect(addressNow()).toContain('/items')
    expect(saved).toHaveLength(0)
    // letting the changes go is leaving without them
    await leave()
    await page.getByRole('alertdialog').getByRole('button', { name: '放弃修改' }).click()
    await expect.element(elsewhere()).toBeVisible()
    expect(saved).toHaveLength(0)
  })

  it('asks the reason a running round wants on the way out, then leaves once saved', async () => {
    const saved: Record<string, unknown>[] = []
    await setUp({
      items: [inSection()],
      groups: sectioned,
      status: 'active',
      saved,
      elsewhere: true,
      refuse: [
        apiError('ASSESSMENT_ITEM_CONFIG_INVALID', {
          issues: [{ path: 'reason', reason: 'reason-required' }],
        }),
      ],
    })
    await toPaper()
    await leave()
    await page.getByRole('alertdialog').getByRole('button', { name: '保存并离开' }).click()
    // asked here, where the question is, and nothing saved or left yet
    const asked = page.getByTestId('saving-window')
    await expect.element(asked).toBeVisible()
    expect(addressNow()).toContain('/items')
    expect(saved).toHaveLength(0)
    await expect.element(asked.getByRole('button', { name: '保存' })).toBeDisabled()
    await asked.getByRole('textbox').fill('并入总分')
    await asked.getByRole('button', { name: '保存' }).click()
    await expect.element(elsewhere()).toBeVisible()
    expect(saved[0]).toMatchObject({ scoreGroupId: PAPER_ID, reason: '并入总分' })
    await wait(300)
    expect(addressNow()).toContain('/access')
  })

  it('stays on the question when no reason is given, and does not leave on a later save', async () => {
    const saved: Record<string, unknown>[] = []
    const why = () =>
      apiError('ASSESSMENT_ITEM_CONFIG_INVALID', {
        issues: [{ path: 'reason', reason: 'reason-required' }],
      })
    await setUp({
      items: [inSection()],
      groups: sectioned,
      status: 'active',
      saved,
      elsewhere: true,
      refuse: [why(), why()],
    })
    await toPaper()
    await leave()
    await page.getByRole('alertdialog').getByRole('button', { name: '保存并离开' }).click()
    const asked = page.getByTestId('saving-window')
    await asked.getByRole('button', { name: '取消' }).click()
    await expect.element(asked).not.toBeInTheDocument()
    // saved on its own afterwards, the question stays where it is
    await saveKey().click()
    await asked.getByRole('textbox').fill('并入总分')
    await asked.getByRole('button', { name: '保存' }).click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    await wait(300)
    expect(addressNow()).toContain('/items')
    await expect.element(sheet()).toBeVisible()
  })

  it('lets the reader leave while the round is read again after a save', async () => {
    const saved: Record<string, unknown>[] = []
    await setUp({ saved, elsewhere: true, slowReads: 600 })
    await nameBox().fill('学生干部任职（改）')
    await saveKey().click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    await expect.element(unsaved()).not.toBeInTheDocument()
    await leave()
    await expect.element(elsewhere()).toBeVisible()
    await wait(1000)
    expect(addressNow()).toContain('/access')
  })

  it('lets the page go without asking when nothing was changed', async () => {
    await setUp({ elsewhere: true })
    await expect.element(sheet()).toBeVisible()
    await leave()
    await expect.element(elsewhere()).toBeVisible()
    expect(page.getByRole('alertdialog').elements()).toHaveLength(0)
  })

  // One "save and leave" can only save one of them, so with several changed
  // it is not offered: going and see is, or letting them all go.
  it('offers no save on the way out when more than one question has changes', async () => {
    const saved: unknown[] = []
    await setUp({ items: [officerItem(), other()], elsewhere: true, saved: saved as never })
    await nameBox().fill('学生干部任职（改）')
    await toAll()
    await intoSetup('志愿服务')
    await nameBox().fill('志愿服务（改）')
    await leave()
    const asked = page.getByRole('alertdialog')
    await expect.element(asked).toBeVisible()
    expect(asked.getByRole('button', { name: '保存并离开' }).elements()).toHaveLength(0)
    await asked.getByRole('button', { name: '放弃修改' }).click()
    await expect.element(elsewhere()).toBeVisible()
    expect(saved).toHaveLength(0)
  })

  it('asks from the list as well, where a question left behind still has changes', async () => {
    await setUp({ elsewhere: true })
    await nameBox().fill('学生干部任职（改）')
    await toAll()
    await leave()
    await expect.element(page.getByRole('alertdialog')).toBeVisible()
  })
})
