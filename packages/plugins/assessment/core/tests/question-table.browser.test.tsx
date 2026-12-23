import { describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { blankTable, laidOut, titled, withCondition } from '../src/client/items/table/edits.ts'
import { marksOn } from '../src/client/items/table/scoring.ts'
import type { ScoreTable } from '../src/scoring/score-table.ts'
import {
  ITEM_ID,
  OTHER_ID,
  OWN_CALCULATORS,
  RECOGNITION_ID,
  backButton,
  chooseSource,
  composeQuestion,
  editor,
  linkedRows,
  nameBox,
  officerItem,
  open,
  parameterRow,
  pendingCodes,
  seat,
  type TrialCall,
} from './support/question-page.tsx'

// Filling in a score table on a question's page: typed the way a sheet is,
// pasted out of a document, and carrying the determination and the field its
// conditions stand for.

type Saved = { config?: unknown; itemType?: unknown }

const scoringOf = (one: Saved) =>
  (one.config as { scoringConfig: Record<string, any> }).scoringConfig
const formOf = (one: Saved) =>
  (one.config as { formConfig: { fields: Record<string, any>[] } }).formConfig.fields
const tableOf = (one: Saved) => scoringOf(one)['calculator'].config as ScoreTable

const table = () => page.getByTestId('score-table')
const cell = (at: string) => seat(`[data-testid="score-table"] [data-cell="${at}"]`)
/** the word the focused cell is spelled as */
const focused = () => (document.activeElement as HTMLElement | null)?.dataset['cell']
const method = (name: string) => page.getByTestId('scoring-method').getByRole('radio', { name })
const save = () => page.getByTestId('item-save')

/** what the table says at each of its places, a row at a time, the names in front */
const written = () =>
  [...document.querySelectorAll('[data-testid="score-table-row"]')].map((row) =>
    [...row.querySelectorAll('input, textarea')].map((one) => (one as HTMLInputElement).value),
  )

/** a paste the way a browser hands one over, on whatever holds the focus */
const paste = (data: { html?: string; text?: string }, at: Element = document.activeElement!) => {
  const carried = new DataTransfer()
  if (data.html !== undefined) carried.setData('text/html', data.html)
  carried.setData('text/plain', data.text ?? '')
  return at.dispatchEvent(
    new ClipboardEvent('paste', { clipboardData: carried, bubbles: true, cancelable: true }),
  )
}

/** a new question with a name, about to be scored by a table */
const composeTable = async (had: Parameters<typeof open>[0] = {}) => {
  // beside one that is reviewed already, whose route a new one starts with
  const beside = { ...officerItem(), id: OTHER_ID }
  await composeQuestion({ surfaces: OWN_CALCULATORS, items: [beside], ...had })
  await nameBox().fill('学生组织任职')
  await method('分值表').click()
  await expect.element(table()).toBeVisible()
}

/** a saved question scored by a table of one condition, determined from a field */
const tableItem = (over: { defaultFromFieldId?: string | null } = {}) => ({
  ...officerItem(),
  title: '学生组织任职',
  currentRevision: {
    ...officerItem().currentRevision,
    formConfig: {
      files: {},
      fields: [
        {
          id: 'post',
          key: 'post',
          label: '职务',
          type: 'choice',
          required: true,
          options: [
            { id: 'chair', value: 'chair', label: '主席', enabled: true },
            { id: 'member', value: 'member', label: '干事', enabled: true },
          ],
        },
      ],
    },
    scoringConfig: {
      version: 2,
      calculator: {
        ref: 'lookup@1',
        config: {
          axes: [
            {
              key: 'post',
              title: '职务',
              options: [
                { value: 'chair', label: '主席' },
                { value: 'member', label: '干事' },
              ],
            },
          ],
          amounts: [['8'], ['5']],
        },
      },
      aggregator: { ref: 'max@1', config: {} },
      recognitions: {
        [RECOGNITION_ID]: {
          label: '职务',
          refinement: null,
          defaultFromFieldId:
            over.defaultFromFieldId === undefined ? 'post' : over.defaultFromFieldId,
        },
      },
      bindings: { post: { kind: 'recognition', recognitionId: RECOGNITION_ID } },
    },
  },
})

describe('choosing how a question is scored', () => {
  it('offers the methods in the order they ask for, whichever plugin came first', async () => {
    const methods = OWN_CALCULATORS.collections['assessment/calculator-authoring-options']
    await open({
      items: [tableItem()],
      question: ITEM_ID,
      surfaces: {
        ...OWN_CALCULATORS,
        collections: { 'assessment/calculator-authoring-options': methods.toReversed() },
      },
    })
    await expect.element(method('分值表')).toBeChecked()
    expect(
      page
        .getByTestId('scoring-method')
        .getByRole('radio')
        .elements()
        .map((one) => (one as HTMLInputElement).labels?.[0]?.textContent),
    ).toEqual(['固定分值', '分值表'])
  })
})

describe('filling in a table', () => {
  it('is typed row by row without leaving the keyboard, and saved with the field it asks for', async () => {
    const saved: Saved[] = []
    await composeTable({ saved })
    expect(await pendingCodes()).toContain('table-blank')
    await page.getByTestId('pending-trigger').click()
    await (await cell('-1:-1')).click()
    await userEvent.keyboard('职务{Enter}主席{ArrowRight}8{Enter}副主席{ArrowRight}6.5{Enter}')
    expect(focused()).toBe('2:-1')
    await userEvent.keyboard('干事{ArrowRight}5{Enter}')
    // the last row that was written in adds one more under it
    expect(focused()).toBe('3:-1')
    expect(written()).toEqual([
      ['主席', '8'],
      ['副主席', '6.5'],
      ['干事', '5'],
      ['', ''],
    ])
    // the condition is a determination and a question to the participant by now
    const row = await parameterRow(
      (document.querySelector('[data-parameter-row]') as HTMLElement).dataset['parameterRow']!,
    )
    await expect.element(row).toMatchTextContent('职务')
    expect(linkedRows()).toHaveLength(1)
    expect(linkedRows()[0]!.textContent).toContain('职务')
    await save().click()
    await expect.poll(() => saved.length).toBe(1)
    const kept = tableOf(saved[0]!)
    // the row nobody wrote in is paper, and stays behind
    expect(kept.axes[0]!.options.map((one) => one.label)).toEqual(['主席', '副主席', '干事'])
    expect(kept.amounts).toEqual([['8'], ['6.5'], ['5']])
    const [field] = formOf(saved[0]!)
    expect(field).toMatchObject({ type: 'choice', label: '职务', required: true })
    expect(field!['options'].map((one: { value: string }) => one.value)).toEqual(
      kept.axes[0]!.options.map((one) => one.value),
    )
    expect(scoringOf(saved[0]!)['recognitions']).toMatchObject([
      { label: '职务', refinement: null, defaultFromFieldId: field!['id'] },
    ])
  })

  it('moves by the arrows as a sheet does, and takes back what was typed a cell at a time', async () => {
    await open({ items: [tableItem()], question: ITEM_ID, surfaces: OWN_CALCULATORS })
    await (await cell('0:0')).click()
    await userEvent.keyboard('{ArrowDown}')
    expect(focused()).toBe('1:0')
    // inside words an arrow moves among them first
    await userEvent.keyboard('{ArrowLeft}')
    expect(focused()).toBe('1:-1')
    await userEvent.keyboard('{ArrowUp}{ArrowUp}')
    expect(focused()).toBe('-1:-1')
    await userEvent.keyboard('{ArrowUp}{ArrowLeft}')
    expect(focused()).toBe('-1:-1')
    await (await cell('1:0')).click()
    await userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}4.5{Shift>}{Enter}{/Shift}')
    expect(focused()).toBe('0:0')
    await userEvent.keyboard('9')
    expect(written()).toEqual([
      ['主席', '9'],
      ['干事', '4.5'],
    ])
    await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}')
    expect(written()[0]).toEqual(['主席', '8'])
    await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}')
    expect(written()[1]).toEqual(['干事', '5'])
    // everything taken back is the question as it was saved, with nothing to save
    await expect.element(save()).toBeDisabled()
    await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}')
    await userEvent.keyboard('{ControlOrMeta>}{Shift>}z{/Shift}{/ControlOrMeta}')
    expect(written()).toEqual([
      ['主席', '8'],
      ['干事', '4.5'],
    ])
    await expect.element(save()).toBeEnabled()
  })

  it('takes an amount however it was written down, and says one that is none', async () => {
    await open({ items: [tableItem()], question: ITEM_ID, surfaces: OWN_CALCULATORS })
    await (await cell('0:0')).fill('＋10 分')
    await userEvent.keyboard('{Tab}')
    expect(written()[0]).toEqual(['主席', '10'])
    await (await cell('1:0')).fill('若干')
    await expect.element(await cell('1:0')).toHaveAttribute('aria-invalid', 'true')
    await expect.element(page.getByTestId('score-table-problem')).toBeVisible()
    await expect.element(save()).toBeDisabled()
    // half an amount is not a mistake yet
    await (await cell('1:0')).fill('0.')
    await expect.element(await cell('1:0')).not.toHaveAttribute('aria-invalid')
    await expect.element(page.getByTestId('score-table-pending')).toBeVisible()
    await (await cell('1:0')).fill('0.5')
    await expect.element(page.getByTestId('score-table-standing')).not.toBeInTheDocument()
    await expect.element(save()).toBeEnabled()
  })

  it('is written in wherever a cell is pressed, however tall the cell', async () => {
    await open({ items: [tableItem()], question: ITEM_ID, surfaces: OWN_CALCULATORS })
    await (await cell('0:-1')).fill('主席、执行主席、副主席以及由学院委派的同等职务人员'.repeat(3))
    const box = (await cell('0:0')).element()
    const place = box.closest('td')!
    expect(place.getBoundingClientRect().height).toBeGreaterThan(50)
    await userEvent.click(place, { position: { x: 8, y: 6 } })
    expect(focused()).toBe('0:0')
  })

  it('goes to the very cell that still wants something', async () => {
    await open({ items: [tableItem()], question: ITEM_ID, surfaces: OWN_CALCULATORS })
    await (await cell('1:0')).fill('')
    expect(await pendingCodes()).toEqual(['table-amount-missing'])
    await page.getByTestId('pending-row').click()
    await expect.element(page.getByTestId('pending-list')).not.toBeInTheDocument()
    // and the list that shut does not take the hand back
    await new Promise((settle) => setTimeout(settle, 60))
    expect(focused()).toBe('1:0')
  })
})

describe('rows, columns and conditions', () => {
  const act = async (at: string, name: string) => {
    await (await cell(at)).click()
    await page.getByRole('menuitem', { name }).click()
  }

  it('adds, moves and removes rows, with the hand on the row it was done to', async () => {
    await open({ items: [tableItem()], question: ITEM_ID, surfaces: OWN_CALCULATORS })
    await act('0:key', '在下方插入行')
    await expect.poll(focused).toBe('1:-1')
    await userEvent.keyboard('副主席')
    // the same menu again: closing it does not take the hand back to its key
    await act('0:key', '在下方插入行')
    await expect.poll(focused).toBe('1:-1')
    await new Promise((settle) => setTimeout(settle, 60))
    expect(focused()).toBe('1:-1')
    await userEvent.keyboard('秘书长')
    await act('3:key', '上移')
    expect(written().map((row) => row[0])).toEqual(['主席', '秘书长', '干事', '副主席'])
    await expect.poll(focused).toBe('2:-1')
    await act('3:key', '删除行')
    expect(written().map((row) => row[0])).toEqual(['主席', '秘书长', '干事'])
    await expect.poll(focused).toBe('2:-1')
  })

  // the options a table lends the field that feeds it are part of what a save
  // sends, so a field offering fewer than the table asks reads the same however
  // often it is read: a question is not changed by being opened
  it('is not changed by being opened, where its field offers less than it asks', async () => {
    const saved: Saved[] = []
    const item = tableItem()
    const { formConfig } = item.currentRevision
    formConfig.fields[0]!.options.pop()
    await open({ items: [item], question: ITEM_ID, surfaces: OWN_CALCULATORS, saved })
    await expect.element(table()).toBeVisible()
    await expect.element(editor()).toHaveAttribute('data-dirty', 'false')

    await act('1:key', '在下方插入行')
    await expect.poll(focused).toBe('2:-1')
    await userEvent.keyboard('部长{Tab}6')
    await save().click()
    await expect.poll(() => saved.length).toBe(1)
    const lent = formOf(saved[0]!)[0]!['options'] as { id: string; label: string }[]
    expect(lent.map((one) => one.label)).toEqual(['主席', '干事', '部长'])
    expect(lent[0]!.id).toBe('chair')
    expect(new Set(lent.map((one) => one.id)).size).toBe(3)
  })

  it('reads a second condition across, and takes it away with the field it brought', async () => {
    const saved: Saved[] = []
    await open({ items: [tableItem()], question: ITEM_ID, surfaces: OWN_CALCULATORS, saved })
    await table().getByRole('button', { name: '添加条件' }).click()
    await expect.poll(focused).toBe('-2:0')
    await userEvent.keyboard('级别{Enter}')
    expect(focused()).toBe('-1:0')
    await userEvent.keyboard('校级{Tab}院级{Enter}')
    // the amounts there were stand in the first of the new columns
    expect(written().map((row) => row.slice(0, 2))).toEqual([
      ['主席', '8'],
      ['干事', '5'],
    ])
    await expect.poll(() => linkedRows().length).toBe(2)
    await (await cell('0:1')).fill('6')
    await (await cell('1:1')).fill('3')
    await expect.element(page.getByTestId('score-table-standing')).not.toBeInTheDocument()

    await act('-2:key', '删除条件')
    await expect.poll(() => linkedRows().length).toBe(1)
    expect(written()).toEqual([
      ['主席', '8'],
      ['干事', '5'],
    ])
    await expect.element(save()).toBeDisabled()
    // and has it all back, the field with it
    await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}')
    await expect.poll(() => linkedRows().length).toBe(2)
    await save().click()
    await expect.poll(() => saved.length).toBe(1)
    const kept = tableOf(saved[0]!)
    expect(kept.axes.map((axis) => axis.title)).toEqual(['职务', '级别'])
    expect(kept.axes[1]!.options.map((one) => one.label)).toEqual(['校级', '院级'])
    expect(kept.amounts).toEqual([
      ['8', '6'],
      ['5', '3'],
    ])
    expect(formOf(saved[0]!).map((one) => one['label'])).toEqual(['职务', '级别'])
  })

  it('keeps an option records are already determined as, and says why', async () => {
    await open({
      items: [tableItem()],
      question: ITEM_ID,
      surfaces: OWN_CALCULATORS,
      standing: [
        {
          recognitionId: RECOGNITION_ID,
          records: 3,
          openRounds: 0,
          determined: ['chair'],
          pending: [],
        },
      ],
    })
    await expect
      .poll(async () => {
        await (await cell('0:key')).click()
        const item = page.getByRole('menuitem', { name: /^删除行/ })
        await expect.element(item).toBeVisible()
        const held = item.element().hasAttribute('data-disabled')
        await userEvent.keyboard('{Escape}')
        return held
      })
      .toBe(true)
    await (await cell('1:key')).click()
    await expect
      .element(page.getByRole('menuitem', { name: '删除行', exact: true }))
      .not.toHaveAttribute('data-disabled')
  })
})

describe('what a condition carries', () => {
  it('renames what goes by its name, and leaves a field somebody named', async () => {
    const saved: Saved[] = []
    await open({ items: [tableItem()], question: ITEM_ID, surfaces: OWN_CALCULATORS, saved })
    await (await cell('-1:-1')).fill('所任职务')
    await (await cell('1:-1')).fill('普通干事')
    await save().click()
    await expect.poll(() => saved.length).toBe(1)
    expect(formOf(saved[0]!)[0]).toMatchObject({
      id: 'post',
      label: '所任职务',
      options: [
        { id: 'chair', value: 'chair', label: '主席' },
        { id: 'member', value: 'member', label: '普通干事' },
      ],
    })
    expect(scoringOf(saved[0]!)['recognitions'][0]).toMatchObject({ label: '所任职务' })
  })

  it('gives its field back when somebody else fills the condition in', async () => {
    await composeTable()
    await (await cell('-1:-1')).click()
    await userEvent.keyboard('职务{Enter}主席{ArrowRight}8{Enter}干事{ArrowRight}5')
    const parameter = (document.querySelector('[data-parameter-row]') as HTMLElement).dataset[
      'parameterRow'
    ]!
    expect(linkedRows()).toHaveLength(1)
    await chooseSource(parameter, '固定值')
    await expect.poll(() => linkedRows().length).toBe(0)
    await expect.element(page.getByTestId('form-field-row')).not.toBeInTheDocument()
    await chooseSource(parameter, '审核认定')
    await expect.poll(() => linkedRows().length).toBe(1)
  })

  it('is as it was after another method was tried', async () => {
    await composeTable()
    await (await cell('-1:-1')).click()
    await userEvent.keyboard('职务{Enter}主席{ArrowRight}8{Enter}干事{ArrowRight}5')
    await method('固定分值').click()
    await expect.element(table()).not.toBeInTheDocument()
    await expect.element(page.getByTestId('form-field-row')).not.toBeInTheDocument()
    await method('分值表').click()
    await expect.element(table()).toBeVisible()
    expect(written().slice(0, 2)).toEqual([
      ['主席', '8'],
      ['干事', '5'],
    ])
    expect(linkedRows()).toHaveLength(1)
  })

  it('can be tried out before any of it is saved', async () => {
    const tried: TrialCall[] = []
    await composeTable({ tried, pane: '' })
    await (await cell('-1:-1')).click()
    await userEvent.keyboard('职务{Enter}主席{ArrowRight}8{Enter}干事{ArrowRight}5')
    const pane = page.getByTestId('question-pane')
    await pane.getByRole('combobox').first().click()
    await page.getByRole('option', { name: '主席' }).click()
    await expect.poll(() => tried.at(-1)?.records[0]?.recognition).toBeDefined()
    await expect.element(pane).toMatchTextContent(/8/)
  })
})

describe('where on the paper something is wanted', () => {
  const option = (value: string, label: string) => ({ value, label })
  const paper: ScoreTable = {
    axes: [
      {
        key: 'post',
        title: '',
        options: [option('a', '主席'), option('b', ''), option('c', '主席'), option('d', '')],
      },
      { key: 'level', title: '级别', options: [option('x', ''), option('y', '校级')] },
    ],
    amounts: [
      ['', '8'],
      ['', ''],
      ['', '若干'],
      ['', '5'],
    ],
  }

  it('names the cells by where they stand, past the rows and columns nobody wrote in', () => {
    expect(
      Object.fromEntries(
        [...marksOn(paper)].map(([at, { code, tone }]) => [at, `${tone} ${code}`]),
      ),
    ).toEqual({
      '-1:-1': 'pending table-condition-unnamed',
      '2:-1': 'error table-option-repeated',
      '3:-1': 'pending table-option-unnamed',
      '2:1': 'error table-amount-invalid',
    })
  })

  it('begins a blank one at its first name, and a condition without options at its first option', () => {
    expect([...marksOn(blankTable())]).toEqual([
      ['-1:-1', { code: 'table-blank', tone: 'pending' }],
    ])
    const named = titled(laidOut(blankTable()), 0, '职务')
    expect([...marksOn(named).keys()]).toEqual(['0:-1'])
    const across = titled(withCondition(named), 1, '级别')
    expect([...marksOn(across).keys()]).toEqual(['0:-1', '-1:0'])
  })
})

describe('a table that exists already', () => {
  // as Word writes one: a title across the top, a name over the columns, and
  // the rows' own name in a cell two lines high
  const WORD = `<html><body><table>
    <tr><td colspan="4"><p>表3 学科竞赛加分标准</p></td></tr>
    <tr><td rowspan="2"><p>级别</p></td><td colspan="3"><p>奖项</p></td></tr>
    <tr><td><p>一等奖</p></td><td><p>二等奖</p></td><td><p>三等奖</p></td></tr>
    <tr><td><p>国家级</p></td><td><p>10分</p></td><td><p>8分</p></td><td><p>6分</p></td></tr>
    <tr><td><p>省级</p></td><td><p>8分</p></td><td><p>6分</p></td><td><p>4分</p></td></tr>
  </table></body></html>`

  it('is pasted whole, before any cell is pressed', async () => {
    const saved: Saved[] = []
    await composeTable({ saved })
    // the hand is still on the method that was just chosen
    expect(table().element().contains(document.activeElement)).toBe(false)
    paste({ html: WORD }, document.activeElement ?? document.body)
    await expect.poll(written).toEqual([
      ['国家级', '10', '8', '6'],
      ['省级', '8', '6', '4'],
    ])
    await expect.element(await cell('-1:-1')).toHaveValue('级别')
    await expect.element(await cell('-2:0')).toHaveValue('奖项')
    await expect.poll(() => linkedRows().length).toBe(2)
    await save().click()
    await expect.poll(() => saved.length).toBe(1)
    expect(tableOf(saved[0]!).amounts).toEqual([
      ['10', '8', '6'],
      ['8', '6', '4'],
    ])
  })

  it('stands instead of the one there was, whose options go on being themselves', async () => {
    await open({ items: [tableItem()], question: ITEM_ID, surfaces: OWN_CALCULATORS })
    await (await cell('1:0')).click()
    paste({ text: '职务\t分值\t备注\n主席\t9\t须满一年\n部长\t7\t\n干事\t4\t' })
    await expect.poll(written).toEqual([
      ['主席', '9'],
      ['部长', '7'],
      ['干事', '4'],
    ])
    // the column that says nothing about an amount is left behind, and said to be
    await expect.element(page.getByText('已粘贴，未包含以下列：备注')).toBeVisible()
    await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}')
    await expect.element(save()).toBeDisabled()
  })

  it('has a run of amounts written from the cell it is pasted at', async () => {
    await open({ items: [tableItem()], question: ITEM_ID, surfaces: OWN_CALCULATORS })
    await (await cell('0:0')).click()
    paste({ text: '7\n4 分\n2' })
    await expect.poll(written).toEqual([
      ['主席', '7'],
      ['干事', '4'],
      ['', '2'],
    ])
  })

  it('refuses what is no table, and leaves what is there alone', async () => {
    await open({ items: [tableItem()], question: ITEM_ID, surfaces: OWN_CALCULATORS })
    await (await cell('0:0')).click()
    paste({ text: '姓名\t性别\n张三\t男' })
    await expect.element(page.getByText('未识别到分值表', { exact: false })).toBeVisible()
    expect(written()).toEqual([
      ['主席', '8'],
      ['干事', '5'],
    ])
  })
})

describe('a question scored by a table, seen from the round', () => {
  it('says the range a record is worth, and the most a person can score', async () => {
    await open({ items: [tableItem()], question: ITEM_ID, surfaces: OWN_CALCULATORS })
    await expect.element(page.getByTestId('item-ceiling')).toMatchTextContent(/8/)
    await backButton().click()
    const each = page.getByTestId('structure-each')
    await expect.element(each).toMatchTextContent('5 到 8')
  })
})
