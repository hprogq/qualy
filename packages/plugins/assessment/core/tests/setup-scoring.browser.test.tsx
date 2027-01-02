import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { MAX_ENTRIES_PER_ITEM } from '../src/api/limits.ts'
import { blankTable, laidOut, titled, withCondition } from '../src/client/items/table/edits.ts'
import { marksOn } from '../src/client/items/table/scoring.ts'
import type { ScoreTable } from '../src/scoring/score-table.ts'
import {
  amountBox,
  choose,
  compose,
  determine,
  filedRows,
  ITEM_ID,
  nameBox,
  officerItem,
  officerWithAppeals,
  open,
  OTHER_ID,
  OWN_CALCULATORS,
  paper,
  PAPER_ID,
  pick,
  pickGroup,
  RECOGNITION_ID,
  saveKey,
  seat,
  SECTION_ID,
  turnTo,
  type TrialCall,
} from './support/question-page.tsx'

// How a claim is turned into points: one amount, or a table typed the way a
// sheet is and pasted out of a document; how many of them count, and where.

beforeEach(() => page.viewport(1600, 900))
afterEach(() => page.viewport(1280, 800))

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
/** what is wanting of the table, or wrong with it, beside its name */
const owes = () => document.querySelector('[data-slot="setup-owes"]')?.textContent ?? null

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

/** a new question with a name and somebody to review it, about to be scored by a table */
const composeTable = async (had: Parameters<typeof open>[0] = {}) => {
  // beside one that is reviewed already, whose way it takes over
  await compose({ surfaces: OWN_CALCULATORS, items: [{ ...officerItem(), id: OTHER_ID }], ...had })
  await nameBox().fill('学生组织任职')
  await turnTo('review')
  await page.getByTestId('flow-reuse').click()
  await page.getByTestId('reuse-window').getByRole('button', { name: '沿用该流程' }).click()
  await expect.element(page.getByTestId('flow-step')).toBeVisible()
  await turnTo('scoring')
  await pick('lookup@1')
  await expect.element(table()).toBeVisible()
}

/** a saved question scored by a table of one condition, determined from a field */
const tableItem = () => ({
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
      version: 1,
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
        [RECOGNITION_ID]: { label: '职务', refinement: null, defaultFromFieldId: 'post' },
      },
      bindings: { post: { kind: 'recognition', recognitionId: RECOGNITION_ID } },
    },
  },
})
const openTable = (had: Parameters<typeof open>[0] = {}) =>
  open({
    items: [tableItem()],
    question: ITEM_ID,
    panel: 'scoring',
    surfaces: OWN_CALCULATORS,
    ...had,
  })

describe('choosing how a question is scored', () => {
  it('offers the ways in the order they ask for, whichever plugin came first', async () => {
    const ways = OWN_CALCULATORS.collections['assessment/calculator-authoring-options']
    await openTable({
      surfaces: {
        ...OWN_CALCULATORS,
        collections: { 'assessment/calculator-authoring-options': ways.toReversed() },
      },
    })
    await expect.element(page.getByRole('radio', { name: /^分值表/ })).toBeChecked()
    const cards = document.querySelectorAll('[data-testid="setup-method"] [data-pick]')
    expect([...cards].map((one) => (one as HTMLElement).dataset['pick'])).toEqual([
      'fixed@1',
      'lookup@1',
    ])
  })

  it('takes one amount as it is typed, and nothing that is none', async () => {
    const saved: Saved[] = []
    await open({ items: [officerWithAppeals()], question: ITEM_ID, panel: 'scoring', saved })
    await expect.element(amountBox()).toHaveValue('2.00')
    await amountBox().fill('')
    await userEvent.type(amountBox(), '-1.5分')
    await expect.element(amountBox()).toHaveValue('-1.5')
    await saveKey().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(scoringOf(saved[0]!)['calculator'].config).toEqual({ value: '-1.5' })
  })
})

describe('the group its points go to', () => {
  it('keeps every name whole and within its room, however long it is', async () => {
    const names = [
      '全国性官方新闻网站消息报道类投稿累计加分',
      '省市级官方新闻网站消息报道类投稿累计加分',
    ]
    const groups = [
      paper,
      ...Array.from({ length: 16 }, (_, at) => ({
        ...paper,
        id: `55555555-5555-4555-8555-5555555555${String(at + 10)}`,
        parentGroupId: PAPER_ID,
        name: names[at] ?? `分组 ${String(at + 1)}`,
        cap: '100',
        sortOrder: at + 1,
      })),
    ]
    await compose({ surfaces: OWN_CALCULATORS, groups })
    await turnTo('scoring')
    const list = page.getByTestId('setup-group').getByRole('radiogroup').element()
    await vi.waitFor(() => expect(list.querySelectorAll('[data-group]').length).toBeGreaterThan(16))
    // it scrolls down and never across
    expect(list.scrollHeight).toBeGreaterThan(list.clientHeight)
    expect(list.scrollWidth).toBe(list.clientWidth)
    for (const name of names) {
      const word = page.getByText(name, { exact: true }).element()
      expect(word.scrollWidth).toBeLessThanOrEqual(word.clientWidth)
    }
  })
})

describe('how many claims count', () => {
  it('says the most a question can give, by how many are counted and what the group takes', async () => {
    await compose({
      groups: [
        { ...paper, cap: '100' },
        { ...paper, id: SECTION_ID, parentGroupId: PAPER_ID, name: '学生工作', cap: '8' },
      ],
      group: PAPER_ID,
      panel: 'scoring',
    })
    const most = page.getByRole('spinbutton', { name: '每人可申报条数' })
    const ceiling = page.getByTestId('setup-ceiling')
    await amountBox().fill('2')
    await expect.element(most).toHaveValue('1')
    await most.fill('5')
    await expect.element(ceiling).toMatchTextContent(/10 分每条 2 分 × 5 条/)
    await choose('max')
    await expect.element(ceiling).toMatchTextContent(/2 分每条 2 分，仅计最高一条/)
    await choose('top-n')
    await expect.element(ceiling).toMatchTextContent(/4 分每条 2 分 × 最高的 2 条/)
    await choose('sum')
    // the group it counts in gives no more than its own cap
    await pickGroup(SECTION_ID)
    await expect.element(ceiling).toMatchTextContent(/学生工作最多计 8 分/)
    // no limit is a choice with no number, and nothing can be said to be the most
    await choose('any')
    await expect.element(most).not.toBeInTheDocument()
    await expect.element(ceiling).not.toBeInTheDocument()
    await choose('some')
    await expect.element(most).toHaveValue('5')
  })

  it('takes as many claims as a round does, and puts back what is more', async () => {
    await compose({ panel: 'scoring' })
    const most = page.getByRole('spinbutton', { name: '每人可申报条数' })
    await most.fill(String(MAX_ENTRIES_PER_ITEM + 1))
    await userEvent.keyboard('{Tab}')
    await expect.element(most).toHaveValue('1')
    await most.fill(String(MAX_ENTRIES_PER_ITEM))
    await userEvent.keyboard('{Tab}')
    await expect.element(most).toHaveValue(String(MAX_ENTRIES_PER_ITEM))
  })
})

describe('filling in a table', () => {
  it('is typed row by row without leaving the keyboard, and saved with the field it asks for', async () => {
    const saved: Saved[] = []
    await composeTable({ saved })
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
    // the condition is a determination and a question to whoever files by now
    await turnTo('fields')
    await expect.element(page.getByTestId('parameter-row')).toMatchTextContent(/职务/)
    await expect.element(page.getByTestId('fields-judged')).toMatchTextContent(/职务/)
    await expect.element(filedRows()).toMatchTextContent(/职务主席、副主席、干事/)
    await saveKey().click()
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
    await openTable()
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
    await expect.element(saveKey()).toBeDisabled()
    await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}')
    await userEvent.keyboard('{ControlOrMeta>}{Shift>}z{/Shift}{/ControlOrMeta}')
    expect(written()).toEqual([
      ['主席', '8'],
      ['干事', '4.5'],
    ])
    await expect.element(saveKey()).toBeEnabled()
  })

  it('takes an amount however it was written down, and says one that is none', async () => {
    await openTable()
    await (await cell('0:0')).fill('＋10 分')
    await userEvent.keyboard('{Tab}')
    expect(written()[0]).toEqual(['主席', '10'])
    await (await cell('1:0')).fill('若干')
    await expect.element(await cell('1:0')).toHaveAttribute('aria-invalid', 'true')
    await vi.waitFor(() => expect(owes()).toMatch(/分值/))
    // half an amount is not a mistake yet
    await (await cell('1:0')).fill('0.')
    await expect.element(await cell('1:0')).not.toHaveAttribute('aria-invalid')
    await (await cell('1:0')).fill('0.5')
    await vi.waitFor(() => expect(owes()).toBeNull())
    await expect.element(saveKey()).toBeEnabled()
  })

  it('is written in wherever a cell is pressed, however tall the cell', async () => {
    await openTable()
    await (await cell('0:-1')).fill('主席、执行主席、副主席以及由学院委派的同等职务人员'.repeat(3))
    const place = (await cell('0:0')).element().closest('td')!
    expect(place.getBoundingClientRect().height).toBeGreaterThan(50)
    await userEvent.click(place, { position: { x: 8, y: 6 } })
    expect(focused()).toBe('0:0')
  })

  it('says how many amounts are wanting, and is led to from what keeps it from being saved', async () => {
    await openTable()
    await (await cell('1:0')).fill('')
    await vi.waitFor(() => expect(owes()).not.toBeNull())
    await turnTo('basics')
    await saveKey().click()
    await expect
      .element(page.getByTestId('setup-owes-scoring'))
      .toHaveTextContent('计分方式1 项分值未填写')
    await page.getByTestId('setup-owes-scoring').click()
    await expect.element(await cell('1:0')).toBeVisible()
  })
})

describe('rows, columns and conditions', () => {
  const act = async (at: string, name: string) => {
    await (await cell(at)).click()
    await page.getByRole('menuitem', { name }).click()
  }

  it('adds, moves and removes rows, with the hand on the row it was done to', async () => {
    await openTable()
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
    item.currentRevision.formConfig.fields[0]!.options.pop()
    await openTable({ items: [item], saved })
    await expect.element(table()).toBeVisible()
    await expect.element(saveKey()).toBeDisabled()

    await act('1:key', '在下方插入行')
    await expect.poll(focused).toBe('2:-1')
    await userEvent.keyboard('部长{Tab}6')
    await saveKey().click()
    await expect.poll(() => saved.length).toBe(1)
    const lent = formOf(saved[0]!)[0]!['options'] as { id: string; label: string }[]
    expect(lent.map((one) => one.label)).toEqual(['主席', '干事', '部长'])
    expect(lent[0]!.id).toBe('chair')
    expect(new Set(lent.map((one) => one.id)).size).toBe(3)
  })

  it('reads a second condition across, and takes it away with the field it brought', async () => {
    const saved: Saved[] = []
    await openTable({ saved })
    await page.getByTestId('score-table-add-condition').click()
    await expect.poll(focused).toBe('-2:0')
    await userEvent.keyboard('级别{Enter}')
    expect(focused()).toBe('-1:0')
    await userEvent.keyboard('校级{Tab}院级{Enter}')
    // the amounts there were stand in the first of the new columns
    expect(written().map((row) => row.slice(0, 2))).toEqual([
      ['主席', '8'],
      ['干事', '5'],
    ])
    await (await cell('0:1')).fill('6')
    await (await cell('1:1')).fill('3')
    await vi.waitFor(() => expect(owes()).toBeNull())

    await act('-2:key', '删除条件')
    await expect.poll(written).toEqual([
      ['主席', '8'],
      ['干事', '5'],
    ])
    await expect.element(saveKey()).toBeDisabled()
    // and has it all back, the field with it
    await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}')
    await saveKey().click()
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

  it('keeps an option claims are determined as already, and says why', async () => {
    await openTable({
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
    await (await cell('0:key')).click()
    // what stands on the table arrives after the table does
    await expect
      .element(page.getByRole('menuitem', { name: /^删除行/ }))
      .toHaveAttribute('data-disabled')
    await userEvent.keyboard('{Escape}')
    await (await cell('1:key')).click()
    await expect
      .element(page.getByRole('menuitem', { name: '删除行', exact: true }))
      .not.toHaveAttribute('data-disabled')
  })
})

describe('what a condition carries', () => {
  const fill = async () => {
    await (await cell('-1:-1')).click()
    await userEvent.keyboard('职务{Enter}主席{ArrowRight}8{Enter}干事{ArrowRight}5')
  }

  it('renames what goes by its name, and leaves a field somebody named', async () => {
    const saved: Saved[] = []
    await openTable({ saved })
    await (await cell('-1:-1')).fill('所任职务')
    await (await cell('1:-1')).fill('普通干事')
    await saveKey().click()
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

  it('gives its field back once the condition has one value for every claim', async () => {
    await composeTable()
    await fill()
    await turnTo('fields')
    const { parameter } = (await seat('[data-testid="parameter-row"]')).element().dataset as {
      parameter: string
    }
    await expect.element(filedRows()).toBeVisible()
    await determine(parameter)
    await expect.element(filedRows()).not.toBeInTheDocument()
    await determine(parameter)
    await expect.element(filedRows()).toMatchTextContent(/职务/)
  })

  it('is as it was after another way was tried', async () => {
    await composeTable()
    await fill()
    await pick('fixed@1')
    await expect.element(table()).not.toBeInTheDocument()
    await pick('lookup@1')
    await expect.element(table()).toBeVisible()
    expect(written().slice(0, 2)).toEqual([
      ['主席', '8'],
      ['干事', '5'],
    ])
    await turnTo('fields')
    await expect.element(filedRows()).toMatchTextContent(/职务/)
  })

  it('can be tried out before any of it is saved', async () => {
    const tried: TrialCall[] = []
    await page.viewport(1728, 940)
    await composeTable({ tried })
    await fill()
    await page.getByTestId('preview-open').click()
    const preview = page.getByTestId('preview')
    await preview.getByRole('combobox').first().click()
    await page.getByRole('option', { name: '主席' }).click()
    await expect.poll(() => tried.at(-1)?.records[0]?.recognition).toBeDefined()
    await expect.element(page.getByTestId('trial-score')).toMatchTextContent(/8/)
  })
})

describe('where on the paper something is wanted', () => {
  const option = (value: string, label: string) => ({ value, label })
  const half: ScoreTable = {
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
      Object.fromEntries([...marksOn(half)].map(([at, { code, tone }]) => [at, `${tone} ${code}`])),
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
    // the hand is still on the way that was just chosen
    expect(table().element().contains(document.activeElement)).toBe(false)
    paste({ html: WORD }, document.activeElement ?? document.body)
    await expect.poll(written).toEqual([
      ['国家级', '10', '8', '6'],
      ['省级', '8', '6', '4'],
    ])
    await expect.element(await cell('-1:-1')).toHaveValue('级别')
    await expect.element(await cell('-2:0')).toHaveValue('奖项')
    await saveKey().click()
    await expect.poll(() => saved.length).toBe(1)
    expect(tableOf(saved[0]!).amounts).toEqual([
      ['10', '8', '6'],
      ['8', '6', '4'],
    ])
    expect(formOf(saved[0]!).map((one) => one['label'])).toEqual(['级别', '奖项'])
  })

  it('stands instead of the one there was, whose options go on being themselves', async () => {
    await openTable()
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
    await expect.element(saveKey()).toBeDisabled()
  })

  it('has a run of amounts written from the cell it is pasted at', async () => {
    await openTable()
    await (await cell('0:0')).click()
    paste({ text: '7\n4 分\n2' })
    await expect.poll(written).toEqual([
      ['主席', '7'],
      ['干事', '4'],
      ['', '2'],
    ])
  })

  it('refuses what is no table, and leaves what is there alone', async () => {
    await openTable()
    await (await cell('0:0')).click()
    paste({ text: '姓名\t性别\n张三\t男' })
    await expect.element(page.getByText('未识别到分值表', { exact: false })).toBeVisible()
    expect(written()).toEqual([
      ['主席', '8'],
      ['干事', '5'],
    ])
  })
})
