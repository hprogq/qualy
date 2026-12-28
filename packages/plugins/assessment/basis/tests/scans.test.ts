import { describe, expect, it } from 'vitest'
import { type ReadLine, twiceRead } from '../src/charters/scans.ts'

// One page and two readers, neither of them always right.

const at = (n: number, text: string): ReadLine => ({ text, place: [100, n * 30, 900, n * 30 + 20] })
const lines = (...said: string[]) => said.map((text, n) => at(n + 1, text))

describe('a page read twice', () => {
  it('leaves nothing to look at where both saw the same, however they wrote it', () => {
    const {
      lines: read,
      doubts,
      apart,
    } = twiceRead(
      3,
      lines('第十六条　满12分的，记一次', '级别 | 分值', '一级 | 3，上限'),
      lines('第十六条 满１２分的,记一次', '级别|分值', '一级|3;上限'),
    )
    expect(doubts).toEqual([])
    expect(apart).toBe(0)
    expect(read.map(({ id, text, cells }) => [id, cells ?? text])).toEqual([
      ['3-1', '第十六条　满12分的，记一次'],
      ['3-2', ['级别', '分值']],
      ['3-3', ['一级', '3，上限']],
    ])
  })

  it('names each place they read apart, a number whole', () => {
    const { doubts } = twiceRead(
      1,
      lines('事项发生之日起13个工作日内提出申报', '由班组长签字，扣0.5分', '应当核实'),
      lines('事项发生之日起15个工作日内提出申报', '由班纽长签字，扣0.6分', '应由核实'),
    )
    expect(
      doubts.map(({ line, before, after, readings }) => [line, before, readings, after]),
    ).toEqual(
      [
        ['1-1', '项发生之日起', ['13', '15'], '个工作日内提出申'],
        ['1-2', '由班', ['组', '纽'], '长签字，扣0.5'],
        ['1-2', '由班组长签字，扣', ['0.5', '0.6'], '分'],
        ['1-3', '应', ['当', '由'], '核实'],
      ].map(([line, before, readings, after]) => [
        line,
        expect.stringContaining(before as string),
        readings,
        after,
      ]),
    )
  })

  it('says what only one of them saw', () => {
    const { doubts, apart } = twiceRead(
      1,
      lines('示例公司文件', '第一条 应附照片', '第三条 逾期不受理'),
      lines('第一条 应附现场照片', '第二条 由经办人签字', '第三条 逾期不受理'),
    )
    expect(doubts.map(({ line, readings }) => [line, ...readings])).toEqual([
      ['1-1', '示例公司文件', ''],
      ['1-2', '', '现场'],
      ['1-2', '', '第二条 由经办人签字'],
    ])
    // whole lines tell that a reader left something out, not that the page is bad
    expect(apart).toBeGreaterThan(0)
    expect(apart).toBeLessThan(0.15)
  })

  it('takes where a line stands from the one who knows, however it broke the lines', () => {
    const { lines: read } = twiceRead(
      1,
      [
        { text: '第一条 为了规范流程，制定本办法。', place: [0, 0, 5, 5] },
        { text: '合计', place: null },
        { text: '合计', place: null },
        { text: '手写的一行', place: [10, 900, 200, 920] },
      ],
      [
        { text: '第一条 为了规范流程，', place: [100, 100, 900, 120] },
        { text: '制定本办法。', place: [100, 130, 400, 150] },
        { text: '合计', place: [100, 200, 200, 220] },
        { text: '合计', place: [100, 300, 200, 320] },
      ],
    )
    expect(read.map(({ place }) => place)).toEqual([
      [100, 100, 900, 150],
      // two lines that say the same stand in their order
      [100, 200, 200, 220],
      [100, 300, 200, 320],
      [10, 900, 200, 920],
    ])
  })
})
