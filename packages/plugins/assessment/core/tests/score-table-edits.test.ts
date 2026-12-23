import { describe, expect, it } from 'vitest'
import {
  blankTable,
  filled,
  isBlank,
  labelled,
  laidOut,
  priced,
  replacedBy,
  sameTable,
  tidy,
  titled,
  withCondition,
  withOptionMoved,
  withOptions,
  withoutCondition,
  withoutOption,
} from '../src/client/items/table/edits.ts'
import { amountOrWords, readTable } from '../src/client/items/table/paste.ts'
import { tableIssues, type ScoreTable } from '../src/scoring/score-table.ts'

// A score table under somebody's hands: what each act leaves standing, and
// what nothing touches - the names its options are stored under.

const axis = (key: string, title: string, labels: readonly string[]) => ({
  key,
  title,
  options: labels.map((label, at) => ({ value: `${key}-${at + 1}`, label })),
})

const BY_LEVEL: ScoreTable = {
  axes: [axis('level', '级别', ['国家级', '省级'])],
  amounts: [['8'], ['5']],
}

const BY_BOTH: ScoreTable = {
  axes: [axis('level', '级别', ['国家级', '省级']), axis('rank', '等级', ['一等奖', '二等奖'])],
  amounts: [
    ['8', '6'],
    ['5', '4'],
  ],
}

const words = (table: ScoreTable) => ({
  names: table.axes.map((one) => [one.title, ...one.options.map((option) => option.label)]),
  amounts: table.amounts,
})

const read = (cell: string) => amountOrWords(cell, '分')

describe('paper to write on', () => {
  it('opens with rows nobody has written in, which are not part of the table', () => {
    const view = laidOut(blankTable())
    expect(view.axes[0]!.options).toHaveLength(3)
    expect(isBlank(view)).toBe(true)
    expect(words(tidy(view))).toEqual({ names: [['']], amounts: [] })
    // the table that is kept opens the same way again
    expect(laidOut(tidy(view)).axes[0]!.options).toHaveLength(3)
  })

  it('counts a row or a column as soon as anything is in it', () => {
    let view = laidOut(blankTable())
    view = labelled(view, 0, 1, '省级')
    view = priced(view, 2, 0, '3')
    expect(words(tidy(view))).toEqual({ names: [['', '省级', '']], amounts: [[''], ['3']] })
    expect(tableIssues(tidy(view)).map((one) => one.code)).toEqual([
      'axis-unnamed',
      'option-unnamed',
      'amount-missing',
    ])
  })

  it('is the very same table where nothing was left blank', () => {
    expect(tidy(BY_BOTH)).toBe(BY_BOTH)
    expect(sameTable(BY_BOTH, structuredClone(BY_BOTH))).toBe(true)
    expect(sameTable(BY_BOTH, priced(BY_BOTH, 0, 0, '9'))).toBe(false)
    expect(sameTable(BY_BOTH, titled(BY_BOTH, 1, '名次'))).toBe(false)
  })
})

describe('rows and columns', () => {
  it('puts one in, takes one out and moves one, amounts and all', () => {
    const more = withOptions(BY_BOTH, 0, 1)
    expect(words(more)).toEqual({
      names: [
        ['级别', '国家级', '', '省级'],
        ['等级', '一等奖', '二等奖'],
      ],
      amounts: [
        ['8', '6'],
        ['', ''],
        ['5', '4'],
      ],
    })
    expect(withoutOption(more, 0, 1)).toEqual(BY_BOTH)
    expect(words(withoutOption(BY_BOTH, 1, 0)).amounts).toEqual([['6'], ['4']])
    const moved = withOptionMoved(BY_BOTH, 1, 1, 0)
    expect(words(moved)).toEqual({
      names: [
        ['级别', '国家级', '省级'],
        ['等级', '二等奖', '一等奖'],
      ],
      amounts: [
        ['6', '8'],
        ['4', '5'],
      ],
    })
    expect(withOptionMoved(moved, 1, 0, 1)).toEqual(BY_BOTH)
  })

  it('never gives two options one name to be stored under', () => {
    const many = withOptions(BY_LEVEL, 0, 2, 200)
    const values = many.axes[0]!.options.map((one) => one.value)
    expect(new Set(values).size).toBe(202)
    expect(values.slice(0, 2)).toEqual(['level-1', 'level-2'])
  })
})

describe('conditions', () => {
  it('leaves the amounts standing where they stood when a second one comes, and when it goes', () => {
    const both = withCondition(BY_LEVEL)
    expect(both.axes[1]!.options).toHaveLength(3)
    expect(both.amounts).toEqual([
      ['8', '', ''],
      ['5', '', ''],
    ])
    // the columns nobody wrote in are not part of it
    expect(words(tidy(both)).amounts).toEqual([['8'], ['5']])
    expect(withoutCondition(both, 1)).toEqual(BY_LEVEL)
  })

  it('can lose the first of two and go on with the second', () => {
    expect(words(withoutCondition(BY_BOTH, 0))).toEqual({
      names: [['等级', '一等奖', '二等奖']],
      amounts: [['8'], ['6']],
    })
    expect(withoutCondition(BY_BOTH, 0).axes[0]!.key).toBe('rank')
  })
})

describe('cells pasted into a table', () => {
  it('writes over what is there and grows by what it needs', () => {
    const table = filled(BY_LEVEL, { row: 1, column: 0 }, [['4分'], ['3'], ['—']], read)
    expect(words(table)).toEqual({
      names: [['级别', '国家级', '省级', '', '']],
      amounts: [['8'], ['4'], ['3'], ['']],
    })
  })

  it('takes names and amounts together from the names on', () => {
    const table = filled(
      BY_LEVEL,
      { row: 1, column: -1 },
      [
        ['市级', '4'],
        ['校级', '2'],
      ],
      read,
    )
    expect(words(table)).toEqual({
      names: [['级别', '国家级', '市级', '校级']],
      amounts: [['8'], ['4'], ['2']],
    })
    // written over, an option is still the option it was
    expect(table.axes[0]!.options[1]!.value).toBe('level-2')
  })

  it('needs a second condition for more than one column of amounts', () => {
    const table = filled(
      BY_LEVEL,
      { row: 0, column: 0 },
      [
        ['8', '6', '4'],
        ['5', '4', '3'],
      ],
      read,
    )
    expect(table.axes).toHaveLength(2)
    expect(table.amounts).toEqual([
      ['8', '6', '4'],
      ['5', '4', '3'],
    ])
  })

  it('names the columns from a heading on', () => {
    const table = filled(BY_BOTH, { row: -1, column: 1 }, [['银奖', '铜奖']], read)
    expect(words(table)).toEqual({
      names: [
        ['级别', '国家级', '省级'],
        ['等级', '一等奖', '银奖', '铜奖'],
      ],
      amounts: [
        ['8', '6', ''],
        ['5', '4', ''],
      ],
    })
  })
})

describe('a whole table pasted', () => {
  it('stands instead of what was there, and knows again what kept its name', () => {
    const reading = readTable(
      [
        ['获奖级别', '一等奖', '三等奖'],
        ['省级', '5', '3'],
        ['校级', '2', '1'],
      ],
      '分',
    )!
    const table = replacedBy(BY_BOTH, reading)
    expect(words(table)).toEqual({
      names: [
        ['获奖级别', '省级', '校级'],
        ['等级', '一等奖', '三等奖'],
      ],
      amounts: [
        ['5', '3'],
        ['2', '1'],
      ],
    })
    expect(table.axes.map((one) => one.key)).toEqual(['level', 'rank'])
    expect(table.axes[0]!.options[0]!.value).toBe('level-2')
    expect(['level-1', 'level-2']).not.toContain(table.axes[0]!.options[1]!.value)
    expect(table.axes[1]!.options[0]!.value).toBe('rank-1')
    expect(tableIssues(table)).toEqual([])
  })
})
