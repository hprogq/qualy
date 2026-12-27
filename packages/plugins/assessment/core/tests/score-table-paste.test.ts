import { describe, expect, it } from 'vitest'
import { blockOfText } from '@qualy/ui/table-text'
import {
  amountIn,
  amountOrWords,
  readTable,
  type Reading,
} from '../src/client/items/table/paste.ts'

// Tables the way they arrive from documents, read as a score table.

const UNIT = '分'

const read = (...rows: string[]) => readTable(blockOfText(rows.join('\n')), UNIT)

/** a reading as a person would check it: titles, names across and down, amounts */
const shown = (reading: Reading | null) =>
  reading === null
    ? null
    : {
        down: [reading.axes[0]!.title, ...reading.axes[0]!.labels],
        ...(reading.axes[1] === undefined
          ? {}
          : { across: [reading.axes[1].title, ...reading.axes[1].labels] }),
        amounts: reading.amounts,
      }

describe('one cell', () => {
  it.each([
    ['8', '8'],
    [' 0.5 ', '0.5'],
    ['+8', '8'],
    ['8分', '8'],
    ['8 分', '8'],
    ['1.5分/次', '1.5'],
    ['８．５', '8.5'],
    ['－2', '-2'],
    ['−2', '-2'],
    ['.5', '0.5'],
  ])('reads %s as %s', (cell, amount) => {
    expect(amountIn(cell, UNIT)).toBe(amount)
  })

  it.each(['', '一等奖', '第1名', '3项', '1-3', '5/3/1', '10%', '03', '1.23456'])(
    'does not take %s for an amount',
    (cell) => {
      expect(amountIn(cell, UNIT)).toBeNull()
    },
  )

  it('leaves a dash blank and keeps words nobody can read as an amount', () => {
    expect(amountOrWords('—', UNIT)).toBe('')
    expect(amountOrWords('/', UNIT)).toBe('')
    expect(amountOrWords('酌情加分', UNIT)).toBe('酌情加分')
    expect(amountOrWords('1－3分', UNIT)).toBe('1-3分')
  })
})

describe('cells on a clipboard', () => {
  it('reads tabs, lines, and quotes around a cell that holds either', () => {
    expect(blockOfText('a\tb\r\n"c\nd"\t"say ""e"""\r\n')).toEqual([
      ['a', 'b'],
      ['c\nd', 'say "e"'],
    ])
  })
})

describe('a table with one condition', () => {
  it('reads names and amounts under their headings', () => {
    expect(shown(read('获奖级别\t分值', '国家级\t8', '省级\t5分', '校级\t3'))).toEqual({
      down: ['获奖级别', '国家级', '省级', '校级'],
      amounts: [['8'], ['5'], ['3']],
    })
  })

  it('reads rows without headings, and says there were none', () => {
    const reading = read('国家级\t8', '省级\t5')
    expect(shown(reading)).toEqual({ down: ['', '国家级', '省级'], amounts: [['8'], ['5']] })
    expect(reading?.headed).toBe(false)
  })

  it('reads a table lying on its side', () => {
    expect(shown(read('获奖级别\t国家级\t省级\t校级', '分值\t8\t5\t3'))).toEqual({
      down: ['获奖级别', '国家级', '省级', '校级'],
      amounts: [['8'], ['5'], ['3']],
    })
  })

  it('reads a condition that is a number of times', () => {
    expect(shown(read('参加项数\t分值', '1\t0.5', '2\t0.8', '3\t1'))).toEqual({
      down: ['参加项数', '1', '2', '3'],
      amounts: [['0.5'], ['0.8'], ['1']],
    })
  })

  it('leaves out a running number, a title over the table and a remark behind it', () => {
    const reading = read(
      '竞赛加分标准\t\t\t',
      '序号\t获奖级别\t分值\t备注',
      '1\t国家级\t8\t教育部主办',
      '2\t省级\t5\t',
    )
    expect(shown(reading)).toEqual({
      down: ['获奖级别', '国家级', '省级'],
      amounts: [['8'], ['5']],
    })
    expect(reading?.leftOut).toEqual(['备注'])
  })

  it('takes a column of remarks nobody filled in for nothing', () => {
    const reading = read('获奖级别\t分值\t备注', '国家级\t8\t', '省级\t5\t')
    expect(shown(reading)).toEqual({
      down: ['获奖级别', '国家级', '省级'],
      amounts: [['8'], ['5']],
    })
    expect(reading?.leftOut).toEqual([])
  })

  it('leaves out a line merged from edge to edge', () => {
    const cells = [
      ['获奖级别', '分值'],
      ['国家级', '8'],
      ['注：同一奖项取最高', '注：同一奖项取最高'],
    ]
    expect(shown(readTable(cells, UNIT))).toEqual({
      down: ['获奖级别', '国家级'],
      amounts: [['8']],
    })
  })

  it('carries over what is not an amount as it was written', () => {
    expect(shown(read('级别\t分值', '国家级\t8', '其他\t酌情加分'))?.amounts).toEqual([
      ['8'],
      ['酌情加分'],
    ])
  })
})

describe('a table with two conditions', () => {
  const GRID = {
    down: ['级别', '国家级', '省级'],
    across: ['等级', '一等奖', '二等奖', '三等奖'],
    amounts: [
      ['8', '6', '4'],
      ['5', '4', '3'],
    ],
  }

  it('reads names down and across', () => {
    expect(shown(read('级别\t一等奖\t二等奖\t三等奖', '国家级\t8\t6\t4', '省级\t5\t4\t3'))).toEqual(
      { ...GRID, across: ['', '一等奖', '二等奖', '三等奖'] },
    )
  })

  it('reads a heading over the columns', () => {
    expect(
      shown(read('级别\t等级\t\t', '\t一等奖\t二等奖\t三等奖', '国家级\t8\t6\t4', '省级\t5\t4\t3')),
    ).toEqual(GRID)
  })

  it('reads a corner that names both ways', () => {
    expect(
      shown(read('级别\\等级\t一等奖\t二等奖\t三等奖', '国家级\t8\t6\t4', '省级\t5\t4\t3')),
    ).toEqual(GRID)
  })

  it('reads one row for each pair of them, merged cells and all', () => {
    expect(
      shown(
        read(
          '级别\t等级\t分值',
          '国家级\t一等奖\t8',
          '\t二等奖\t6',
          '\t三等奖\t4',
          '省级\t一等奖\t5',
          '\t二等奖\t4',
          '\t三等奖\t3',
        ),
      ),
    ).toEqual(GRID)
  })

  it('leaves blank what a pair is not given an amount for', () => {
    expect(
      shown(
        read(
          '级别\t等级\t分值',
          '国家级\t一等奖\t8',
          '国家级\t二等奖\t6',
          '省级\t一等奖\t5',
          '省级\t二等奖\t4',
          '校级\t一等奖\t2',
        ),
      )?.amounts,
    ).toEqual([
      ['8', '6'],
      ['5', '4'],
      ['2', ''],
    ])
  })

  it('keeps a column that is still to be filled in', () => {
    expect(shown(read('级别\t一等奖\t二等奖\t三等奖', '国家级\t8\t6\t', '省级\t5\t4\t—'))).toEqual({
      down: ['级别', '国家级', '省级'],
      across: ['', '一等奖', '二等奖', '三等奖'],
      amounts: [
        ['8', '6', ''],
        ['5', '4', ''],
      ],
    })
  })
})

describe('more than two conditions', () => {
  it('makes one name of the two that lead a row', () => {
    expect(
      shown(
        read(
          '类别\t级别\t一等奖\t二等奖',
          '学科竞赛\t国家级\t8\t6',
          '\t省级\t5\t4',
          '文体竞赛\t国家级\t4\t3',
          '\t省级\t2\t1',
        ),
      ),
    ).toEqual({
      down: ['类别 级别', '学科竞赛 国家级', '学科竞赛 省级', '文体竞赛 国家级', '文体竞赛 省级'],
      across: ['', '一等奖', '二等奖'],
      amounts: [
        ['8', '6'],
        ['5', '4'],
        ['4', '3'],
        ['2', '1'],
      ],
    })
  })

  it('makes one condition of a second that only says more about the first', () => {
    expect(
      shown(
        read(
          '类别\t职务\t分值',
          '委员会\t主任\t3',
          '\t副主任\t2',
          '社团\t社长\t2',
          '\t干事\t1',
          '其他\t负责人\t1',
        ),
      ),
    ).toEqual({
      down: ['类别 职务', '委员会 主任', '委员会 副主任', '社团 社长', '社团 干事', '其他 负责人'],
      amounts: [['3'], ['2'], ['2'], ['1'], ['1']],
    })
  })

  it('makes one name of two headings one over the other', () => {
    expect(
      shown(
        read(
          '级别\t个人\t\t团体\t',
          '\t一等奖\t二等奖\t一等奖\t二等奖',
          '国家级\t8\t6\t4\t3',
          '省级\t5\t4\t2\t1',
        ),
      )?.across,
    ).toEqual(['', '个人 一等奖', '个人 二等奖', '团体 一等奖', '团体 二等奖'])
  })
})

describe('what is no table', () => {
  it.each([
    ['words alone', ['国家级\t一等奖', '省级\t二等奖']],
    ['one column of names', ['国家级', '省级']],
    ['nothing', ['']],
  ])('refuses %s', (_, rows) => {
    expect(read(...rows)).toBeNull()
  })
})
