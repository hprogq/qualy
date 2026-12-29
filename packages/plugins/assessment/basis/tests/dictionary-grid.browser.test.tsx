import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { COLUMNS, dictionaryServer, row } from './support/dictionary.tsx'
import {
  cell,
  choose,
  chosen,
  grid,
  kept,
  keys,
  lines,
  openDictionary as open,
  paste,
  said,
  save,
} from './support/dictionary-page.tsx'
import * as m from '#messages'

// A list written in as a sheet is: by the keys, by hand, and by what is
// copied from anywhere else.

afterEach(() => page.viewport(1280, 800))

const box = () => page.getByTestId('dictionary-writing')
const words = (line: number, column: string) => cell(line, column).textContent

describe('the cells of a list', () => {
  it('stand as their columns read them, and what does not fit is pointed out', async () => {
    await open(kept())
    await expect.poll(() => lines().elements().length).toBe(3)
    expect(words(0, 'closed')).toBe(m.rows_no())
    expect(words(1, 'until')).toBe('2027-12-31')
    // it is kept as somebody wrote it, whatever the column is for
    expect(words(1, 'since')).toBe('约两千')
    expect([...document.querySelectorAll('td[data-odd]')]).toEqual([cell(1, 'since')])
    await expect.element(save()).toBeDisabled()
  })

  it('are written over with the first letter, and left as in any sheet', async () => {
    await open(kept())
    await choose(0, 'aka')
    await keys('示培中心')
    await expect.element(box()).toHaveValue('示培中心')
    await keys('{Enter}')
    await expect.poll(() => words(0, 'aka')).toBe('示培中心')
    // Enter goes down, Tab goes on, and an arrow leaves what was typed as well
    expect(chosen()).toEqual([1, '1 aka'])
    await keys('远技{Tab}')
    await expect.poll(chosen).toEqual([1, '1 grade'])
    await keys('{ArrowLeft}')
    await keys('远江{ArrowUp}')
    await expect.poll(() => words(1, 'aka')).toBe('远江')
    expect(chosen()).toEqual([1, '0 aka'])
    await expect.element(save()).toBeEnabled()
  })

  it('are gone on with where that is asked for, and let go of with Escape', async () => {
    await open(kept())
    await choose(0, 'name')
    await keys('{F2}')
    await expect.element(box()).toHaveValue('示例培训中心')
    await keys('（东区）{Enter}')
    await expect.poll(() => words(0, 'name')).toBe('示例培训中心（东区）')
    await userEvent.dblClick(cell(1, 'name'))
    await expect.element(box()).toHaveValue('远江技术学校')
    await keys('不要了{Escape}')
    await expect.poll(() => words(1, 'name')).toBe('远江技术学校')
    // the box waits unseen again, with nothing in it
    await expect.element(box()).toHaveValue('')
    await keys('{Delete}')
    await expect.poll(() => words(1, 'name')).toBe('')
    await keys('{ControlOrMeta>}zz{/ControlOrMeta}')
    await expect.poll(() => words(0, 'name')).toBe('示例培训中心')
    expect(words(1, 'name')).toBe('远江技术学校')
    await keys('{ControlOrMeta>}{Shift>}z{/Shift}{/ControlOrMeta}')
    await expect.poll(() => words(0, 'name')).toBe('示例培训中心（东区）')
    await expect.element(save()).toBeEnabled()
  })

  it('are chosen from where there is a choice, which may be added to', async () => {
    await open(kept())
    await choose(0, 'grade')
    await keys('乙')
    const options = () => page.getByRole('option')
    await expect
      .poll(() =>
        options()
          .elements()
          .map((one) => one.textContent),
      )
      .toEqual(['乙级', m.rows_newPick({ name: '乙' })])
    await keys('{Enter}')
    await expect.poll(() => words(0, 'grade')).toBe('乙级')
    // opened, it shows all there are, with the one it says
    await choose(0, 'grade')
    await keys('{Enter}')
    await expect.poll(() => options().elements().length).toBe(2)
    await expect.element(options().nth(1)).toHaveAttribute('aria-selected', 'true')
    await options().first().click()
    await expect.poll(() => words(0, 'grade')).toBe('甲级')
    // a word nobody chose from yet is one of them from then on
    await choose(1, 'grade')
    await keys('丙级{Enter}')
    await expect.poll(() => words(1, 'grade')).toBe('丙级')
    expect(cell(1, 'grade').dataset['odd']).toBeUndefined()
    await choose(2, 'closed')
    await keys('{Enter}')
    await page.getByRole('option', { name: m.rows_no() }).click()
    await expect.poll(() => words(2, 'closed')).toBe(m.rows_no())
  })

  it('take a letter that is put together from several strokes where it belongs', async () => {
    await open(kept())
    await choose(0, 'aka')
    const area = box().element() as HTMLTextAreaElement
    area.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    // it is laid over its cell from the first stroke on
    await expect
      .poll(() => {
        const [own, over] = [area.getBoundingClientRect(), cell(0, 'aka').getBoundingClientRect()]
        return Math.abs(own.left - over.left) < 3 && Math.abs(own.top - over.top) < 3
      })
      .toBe(true)
    expect(getComputedStyle(area).opacity).toBe('1')
    // the keys belong to whatever is putting it together
    area.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true }),
    )
    expect(chosen()).toEqual([1, '0 aka'])
  })
})

describe('a block of cells', () => {
  const pull = async (from: HTMLElement, to: HTMLElement) => {
    await userEvent.dragAndDrop(from, to)
  }

  it('is pulled up by hand, or with the keys, and is emptied and filled as one', async () => {
    await open(kept())
    await expect.poll(() => lines().elements().length).toBe(3)
    await pull(cell(0, 'grade'), cell(2, 'grade'))
    await expect.poll(chosen).toEqual([3, '0 grade'])
    await expect.element(page.getByText(m.rows_chosen({ count: 3 }))).toBeVisible()
    await page.getByTestId('chosen-down').click()
    await expect
      .poll(() => [0, 1, 2].map((line) => words(line, 'grade')))
      .toEqual(['甲级', '甲级', '甲级'])
    await page.getByTestId('chosen-clear').click()
    await expect.poll(() => [0, 1, 2].map((line) => words(line, 'grade'))).toEqual(['', '', ''])
    await page.getByTestId('chosen-fill').click()
    await page.getByRole('radio', { name: '乙级' }).click()
    // what it would come to is seen in the cells before it is done
    await expect.poll(() => words(2, 'grade')).toBe('乙级')
    await page.getByTestId('fill').click()
    await expect.poll(() => words(0, 'grade')).toBe('乙级')
    await choose(0, 'aka')
    await keys('{Shift>}{ArrowDown}{ArrowDown}{/Shift}')
    await expect.poll(chosen).toEqual([3, '0 aka'])
    await keys('{ControlOrMeta>}d{/ControlOrMeta}')
    await expect.poll(() => [1, 2].map((line) => words(line, 'aka'))).toEqual(['示培', '示培'])
  })

  it('is drawn on from its corner', async () => {
    await open(kept())
    await choose(0, 'since')
    const handle = grid().element().querySelector<HTMLElement>('[data-handle]')!
    await userEvent.dragAndDrop(handle, cell(2, 'since'))
    await expect.poll(() => [1, 2].map((line) => words(line, 'since'))).toEqual(['2019', '2019'])
    expect(chosen()).toEqual([3, '0 since'])
  })

  it('may be whole rows by their numbers, or a whole column by its head', async () => {
    await open(kept())
    await expect.poll(() => lines().elements().length).toBe(3)
    await userEvent.click(grid().element().querySelector('tr[data-line="1"] > [data-number]')!)
    await expect.poll(chosen).toEqual([COLUMNS.length, '1 name'])
    await page.getByTestId('chosen-remove').click()
    await expect.poll(() => lines().elements().length).toBe(2)
    await userEvent.click(page.getByText('收录年份').element())
    await expect.poll(chosen).toEqual([2, '0 since'])
  })

  it('goes over what is there as it is pasted, and on under it', async () => {
    await open(kept())
    await choose(2, 'name')
    paste('海湾学院\t海院\t丙级\n北区职校\t\t甲级')
    await expect.poll(() => lines().elements().length).toBe(4)
    expect(said(2)).toBe('海湾学院海院丙级是')
    expect(said(3)).toBe('北区职校甲级')
    // both of them are chosen, for whatever comes next
    expect(chosen()[0]).toBe(6)
    // one word goes into every cell that is chosen
    await userEvent.dragAndDrop(cell(0, 'aka'), cell(2, 'aka'))
    paste('同名')
    await expect
      .poll(() => [0, 1, 2].map((line) => words(line, 'aka')))
      .toEqual(['同名', '同名', '同名'])
  })

  it('is copied as a table', async () => {
    await open(kept())
    await choose(0, 'name')
    await keys('{Shift>}{ArrowRight}{ArrowDown}{/Shift}')
    const data = new DataTransfer()
    box()
      .element()
      .dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true }))
    expect(data.getData('text/plain')).toBe('示例培训中心\t示培\n远江技术学校\t')
  })
})

describe('the menus of a list', () => {
  const menuOf = (name: string) => page.getByRole('button', { name: m.fields_menuOf({ name }) })
  const heads = () =>
    [...grid().element().querySelectorAll('[data-head]')].map((one) => one.textContent)

  it('change a column from its own head', async () => {
    await open(kept())
    await menuOf('简称').click()
    await page.getByRole('textbox', { name: m.columns_nameOf({ name: '简称' }) }).fill('别名')
    await keys('{Enter}')
    await expect.poll(heads).toContain('别名')
    // as many as are asked for, called by the places they stand at
    await menuOf('别名').click()
    const after = page.getByTestId('column-after')
    await after.getByRole('textbox').fill('2')
    await after.getByRole('button').click()
    await expect
      .poll(heads)
      .toEqual([
        '机构名称',
        '别名',
        m.fields_new({ number: 7 }),
        m.fields_new({ number: 8 }),
        '级别',
        '收录年份',
        '有效期至',
        '停办',
      ])
    await menuOf('级别').click()
    await page.getByTestId('column-remove').click()
    await expect.poll(heads).not.toContain('级别')
    await keys('{ControlOrMeta>}z{/ControlOrMeta}')
    await expect.poll(heads).toContain('级别')
    expect(words(0, 'grade')).toBe('甲级')
  })

  it('make a column one to choose from of what stands in it', async () => {
    await open(kept())
    await menuOf('简称').click()
    await page.getByTestId('column-kind').click()
    await page.getByRole('combobox', { name: m.columns_kind() }).click()
    await page.getByRole('option', { name: m.columns_choice() }).click()
    await expect
      .poll(() =>
        page
          .getByTestId('option')
          .elements()
          .map((one) => one.textContent),
      )
      .toEqual(['示培', 'HS'])
    // typed one after another: a space ends a word in a script that has none in its words
    await page.getByRole('textbox', { name: m.fields_addOption() }).fill('')
    await keys('远技 海院{Enter}')
    await expect.poll(() => page.getByTestId('option').elements().length).toBe(4)
    await page.getByRole('button', { name: m.fields_dropOption({ name: 'HS' }) }).click()
    await page.getByTestId('column-kind-done').click()
    // a cell that is none of them is there all the same, and pointed out
    await expect.poll(() => cell(2, 'aka').dataset['odd']).toBe('true')
    await choose(1, 'aka')
    await keys('{Enter}')
    await expect
      .poll(() =>
        page
          .getByRole('option')
          .elements()
          .map((one) => one.textContent),
      )
      .toEqual(['示培', '远技', '海院'])
  })

  it('fill what is empty in a column, once and for all', async () => {
    await open(kept())
    await menuOf('有效期至').click()
    await page.getByTestId('column-fill').click()
    await page.getByRole('textbox', { name: m.rows_fillBlanks({ count: 2 }) }).fill('2028-1-1')
    await page.getByTestId('fill').click()
    await expect
      .poll(() => [0, 1, 2].map((line) => words(line, 'until')))
      .toEqual(['2028-01-01', '2027-12-31', '2028-01-01'])
  })

  it('put rows in where they are asked for, and take them away', async () => {
    await open(kept())
    await expect.poll(() => lines().elements().length).toBe(3)
    const number = (line: number) =>
      grid()
        .element()
        .querySelector(`tr[data-line="${String(line)}"] > [data-number]`)!
    await userEvent.click(number(0), { button: 'right' })
    const after = page.getByTestId('row-after')
    await after.getByRole('textbox').fill('2')
    await after.getByText(m.rows_insertAfter()).click()
    await expect.poll(() => lines().elements().length).toBe(5)
    // the first of them is written in next
    await expect.poll(chosen).toEqual([1, '1 name'])
    await keys('新的一家{Enter}')
    await expect.poll(() => words(1, 'name')).toBe('新的一家')
    expect(words(3, 'name')).toBe('远江技术学校')
    await userEvent.click(number(1), { button: 'right' })
    await page.getByTestId('row-remove').click()
    await expect.poll(() => lines().elements().length).toBe(4)
  })
})

describe('a long list', () => {
  const MANY = 6_000
  const long = () =>
    dictionaryServer({
      published: [
        {
          columns: COLUMNS,
          rows: Array.from({ length: MANY }, (_, at) => row(`机构 ${String(at + 1)}`)),
          label: '首次发布',
        },
      ],
      atOnce: 1_000,
    })

  it('comes in parts, and has no more of it drawn than is in sight', async () => {
    await open(long())
    // where one is in it is said once all of it is there
    await expect.element(page.getByText(/^第 1 至 \d+ 行，共 6,000 行$/u)).toBeVisible()
    expect(lines().elements().length).toBeLessThan(60)
    grid().element().scrollTop = 37 * 3_000
    await expect.poll(() => said(3_001)).toBe('机构 3002')
    expect(lines().elements().length).toBeLessThan(60)
    // to its very end by the keys, where another row is begun
    await userEvent.click(cell(3_002, 'name'))
    await keys('{ControlOrMeta>}{ArrowDown}{/ControlOrMeta}')
    await expect.poll(chosen).toEqual([1, `${String(MANY - 1)} name`])
    await page.getByTestId('dictionary-row-add').click()
    await expect.poll(chosen).toEqual([1, `${String(MANY)} name`])
    await keys('最后一家{Enter}')
    await expect.poll(() => said(MANY)).toBe('最后一家')
  })

  it('goes to a column that is out of sight', async () => {
    await page.viewport(900, 700)
    await open(long())
    await page.getByRole('button', { name: m.columns_many({ count: COLUMNS.length }) }).click()
    await page.getByRole('dialog').getByRole('button', { name: '停办' }).click()
    await expect
      .poll(() => {
        const [seat, at] = [
          grid().element().getBoundingClientRect(),
          cell(0, 'closed').getBoundingClientRect(),
        ]
        return at.right <= seat.right + 1
      })
      .toBe(true)
  })
})

describe('an empty list', () => {
  it('takes a table with the names of its columns, or is written in from its first cell on', async () => {
    const server = dictionaryServer({
      draft: {
        columns: [1, 2, 3].map((number) => ({
          key: `k${String(number)}`,
          name: m.fields_new({ number }),
          kind: 'text',
          prime: number === 1,
        })),
      },
    })
    await open(server)
    await expect.element(page.getByText(m.rows_pasteHint(), { exact: false })).toBeVisible()
    await expect.poll(chosen).toEqual([1, '0 k1'])
    paste('序号\t机构\t所在地区\n1\t甲中心\t东区\n2\t乙中心\t西区\n3\t丙中心\t东区')
    await expect.poll(() => lines().elements().length).toBe(3)
    expect(
      [...grid().element().querySelectorAll('[data-head]')].map((one) => one.textContent),
    ).toEqual(['机构', '所在地区'])
    // what was pasted is chosen, and what may be done to that stands over the list
    await page.getByRole('button', { name: m.rows_unchoose() }).click()
    await save().click()
    await expect.poll(() => server.rows().length).toBe(3)
    expect(server.columns().map(({ name, prime }) => [name, prime])).toEqual([
      ['机构', true],
      ['所在地区', false],
    ])
    expect(server.keys()).toEqual(['甲中心', '乙中心', '丙中心'])
  })
})
