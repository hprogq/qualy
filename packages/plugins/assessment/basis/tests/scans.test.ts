import { describe, expect, it } from 'vitest'
import { agreedLines, type ReadLine, twiceRead } from '../src/charters/scans.ts'

// One page and two readers, neither of them always right.

const at = (n: number, text: string): ReadLine => ({ text, place: [100, n * 30, 900, n * 30 + 20] })
const lines = (...said: string[]) => said.map((text, n) => at(n + 1, text))

describe('a page read twice', () => {
  it('leaves nothing to look at where both saw the same, however they wrote it', () => {
    const {
      lines: read,
      doubts,
      unclear,
    } = twiceRead(
      3,
      lines('第十六条　满12分的，记一次', '级别 | 分值', '一级 | 3，上限'),
      lines('第十六条 满１２分的,记一次', '级别|分值', '一级|3;上限'),
    )
    expect(doubts).toEqual([])
    expect(unclear).toBe(false)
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
    const { doubts, unclear } = twiceRead(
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
    expect(unclear).toBe(false)
  })

  it('takes no offence at the order a table was read in', () => {
    const cell = (text: string, column: number, row: number): ReadLine => ({
      text,
      place: [column * 300, row * 40, column * 300 + 250, row * 40 + 30],
    })
    const across = [
      cell('级别', 0, 0),
      cell('上限', 1, 0),
      cell('一级', 0, 1),
      cell('12 分', 1, 1),
      cell('二级', 0, 2),
      cell('8 分', 1, 2),
    ]
    const down = [0, 2, 4, 1, 3, 5].map((n) => across[n]!)
    expect(twiceRead(1, across, down).doubts).toEqual([])
    // what differs is still found, and said of the right line
    const other = down.map((line) => (line.text === '8 分' ? { ...line, text: '6 分' } : line))
    expect(twiceRead(1, across, other).doubts).toEqual([
      { line: '1-6', before: '', after: ' 分', readings: ['8', '6'] },
    ])
  })

  it('says which rows have the same words in other cells', () => {
    const { doubts, moved } = twiceRead(
      1,
      lines('序号|名称|类别|等级', '1|澄州中心|焊接|甲级', '2|远江中心||乙级'),
      lines('序号|名称|类别|等级', '1|澄州中心|焊接|甲级', '2|远江中心|乙级|'),
    )
    expect(doubts).toEqual([])
    expect(moved).toEqual([{ line: '1-3', cells: ['2', '远江中心', '乙级', ''] }])
  })

  it('takes marks for marks, and those in a number for a part of it', () => {
    const asked = (one: string, other: string) =>
      twiceRead(1, lines(one), lines(other)).doubts.map(({ readings }) => readings)
    expect(asked('— 2 —', '-2-')).toEqual([])
    expect(asked('称为“甲类”、“乙类”', '称为"甲类","乙类"')).toEqual([])
    expect(asked('计 5 分。', '计 5 分')).toEqual([])
    expect(asked('每次扣 0.5 分', '每次扣 05 分')).toEqual([['0.5', '05']])
    expect(asked('占 5% 以上', '占 5 以上')).toEqual([['5%', '5']])
    expect(asked('2-3 次', '23 次')).toEqual([['2-3', '23']])
  })

  it('knows a row by its cells, wherever the other put them', () => {
    const cells: readonly ReadLine[] = [
      { text: '签发日期', place: [100, 40, 300, 60] },
      { text: '生效日期', place: [600, 40, 800, 60] },
      { text: '1 月 22 日', place: [100, 70, 300, 90] },
      { text: '3 月 8 日', place: [600, 70, 800, 90] },
    ]
    const rows: readonly ReadLine[] = [
      { text: '1 月 22 日 | | 3 月 8 日', place: [100, 68, 800, 92] },
      { text: '签发日期 | | 生效日期', place: [100, 38, 800, 62] },
    ]
    expect(twiceRead(1, cells, rows).doubts).toEqual([])
    // the same words in the other row are not the same place
    const swapped: readonly ReadLine[] = [
      { text: '一组 | 12 分', place: [100, 40, 800, 60] },
      { text: '二组 | 15 分', place: [100, 70, 800, 90] },
    ]
    const mistaken: readonly ReadLine[] = [
      { text: '一组 | 15 分', place: [100, 40, 800, 60] },
      { text: '二组 | 12 分', place: [100, 70, 800, 90] },
    ]
    expect(twiceRead(1, swapped, mistaken).doubts.map(({ readings }) => readings)).toEqual([
      ['12', '15'],
      ['15', '12'],
    ])
  })

  it('asks nothing about a page one of them did not read at all', () => {
    const {
      lines: read,
      doubts,
      unclear,
    } = twiceRead(
      1,
      lines('第一条 应附现场照片', '第二条 由经办人签字', '第三条 逾期不受理'),
      lines('甲乙丙丁戊己庚辛', '子丑寅卯辰巳午未', '天地玄黄宇宙洪荒'),
    )
    expect(read).toHaveLength(3)
    expect(doubts).toEqual([])
    expect(unclear).toBe(true)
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

describe('a picture that stands on a page of words', () => {
  it('has the words both of them saw in it, and none that only one of them did', () => {
    const texts = (one: readonly ReadLine[], other: readonly ReadLine[]) =>
      agreedLines(1, one, other).map(({ text }) => text)
    // a table somebody pasted as a picture, one of them a letter off
    expect(
      texts(
        lines('级别 | 分值', '一级 | 3 分', '二级 | 2 分'),
        lines('级别 | 分值', '一级 | 3 分', '二级 | 2 份'),
      ),
    ).toEqual(['级别 分值', '一级 3 分', '二级 2 分'])
    // a drawing, and what each of them makes of it
    expect(texts(lines('1234567890', '1234567890'), lines('法', '典'))).toEqual([])
    expect(texts(lines('□□□□', '□□'), lines('□□□□', '□□'))).toEqual([])
    expect(texts(lines('继续教育项目'), [])).toEqual([])
  })
})
