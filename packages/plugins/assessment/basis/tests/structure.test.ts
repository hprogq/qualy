import { describe, expect, it } from 'vitest'
import { type Block, cut } from '../src/structure/blocks.ts'
import type { SourceLine } from '../src/structure/lines.ts'
import { hanNumber, numeralsAt, romanNumber } from '../src/structure/numerals.ts'

// What a file is made of, found from the file alone: rule books, handbooks,
// notices and talk of every kind of institution, in several languages, each
// numbered as whoever wrote it liked. Nothing in the finder knows any of
// these ways of writing.

/** a text as a flow has it: a paragraph to a line */
const flow = (text: string): SourceLine[] =>
  text
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, n) => ({ id: `1-${String(n + 1)}`, page: 1, text: line, place: null }))

/** the same set on pages, broken where the line is full, each paragraph set in by so much */
const printed = (text: string, letters = 34, perPage = 28, setIn = 48): SourceLine[] => {
  const lines: SourceLine[] = []
  let page = 1
  let row = 0
  const put = (line: string, indent: number, wide: number) => {
    if (row === perPage) {
      page += 1
      row = 0
    }
    row += 1
    const top = 120 + row * 26
    lines.push({
      id: `${String(page)}-${String(row)}`,
      page,
      text: line,
      place: [100 + indent, top, 100 + indent + wide, top + 18],
    })
  }
  for (const paragraph of text
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)) {
    let rest = [...paragraph]
    let indent = setIn
    while (rest.length > 0) {
      const room = letters - Math.round(indent / 24)
      const now = rest.slice(0, room)
      rest = rest.slice(room)
      put(now.join(''), indent, now.length * (800 / letters))
      indent = 0
    }
  }
  return lines
}

/** the pieces that have a marker, each with its depth */
const outline = (blocks: readonly Block[]) =>
  blocks
    .filter(({ marker }) => marker !== '')
    .map(({ marker, depth }) => `${'  '.repeat(depth)}${marker}`)
const all = (blocks: readonly Block[]) => blocks.map(({ marker, text }) => `${marker}${text}`)
const nothingLost = (lines: readonly SourceLine[]) => {
  const { blocks, left } = cut(lines)
  const held = blocks.flatMap((block) => block.lines)
  expect(new Set(held).size).toBe(held.length)
  expect(held.length + left.size).toBe(lines.length)
}

describe('the parts of a numbered text', () => {
  it('nest as their numbers do, whatever they look like', () => {
    const { blocks } = cut(
      flow(`
        仓库安全管理办法
        第一章　总则
        第一条　为保障仓库安全，制定本办法。
        第二条　本办法适用于全体员工和外来人员。
        第二章　作业
        第三条　叉车作业须符合下列要求：
        （一）持有效证件；
        （二）佩戴安全帽；
        1．红色为安全员；
        2．黄色为操作员；
        （三）限速行驶。
        第四条　违反第三条的，暂停作业。
      `),
    )
    expect(outline(blocks)).toEqual([
      '第一章',
      '  第一条',
      '  第二条',
      '第二章',
      '  第三条',
      '    （一）',
      '    （二）',
      '      1．',
      '      2．',
      '    （三）',
      '  第四条',
    ])
    expect(blocks[0]).toMatchObject({ kind: 'passage', text: '仓库安全管理办法' })
    expect(blocks.find(({ marker }) => marker === '第二章')).toMatchObject({
      kind: 'heading',
      text: '作业',
    })
  })

  it('are found in English, with letters and roman numbers', () => {
    const { blocks } = cut(
      flow(`
        Volunteer Policy
        Article 1 Scope
        This policy covers all volunteers.
        Article 2 Hours
        Hours are counted as follows:
        (a) events of a day count as 6 hours;
        (b) training counts in full, provided that
        (i) it was approved beforehand, and
        (ii) it was completed;
        (c) travel does not count.
        Article 3 Records
        A record is kept for each volunteer.
      `),
    )
    expect(outline(blocks)).toEqual([
      'Article 1',
      'Article 2',
      '  (a)',
      '  (b)',
      '    (i)',
      '    (ii)',
      '  (c)',
      'Article 3',
    ])
    // what an article says stands under it, its title included
    expect(blocks.filter(({ depth }) => depth === 1).map(({ text }) => text)).toContain(
      'This policy covers all volunteers.',
    )
  })

  it('may be numbered with points between', () => {
    const { blocks } = cut(
      flow(`
        1 General
        1.1 Purpose of this manual.
        1.2 Definitions used here.
        2 Handling
        2.1 Lifting. Loads above 25 kg need two people.
        2.1.1 Straps are checked first.
        2.1.2 The path is cleared.
        2.2 Storage. Keep below 30 °C.
        3 Records
      `),
    )
    expect(outline(blocks)).toEqual([
      '1',
      '  1.1',
      '  1.2',
      '2',
      '  2.1',
      '    2.1.1',
      '    2.1.2',
      '  2.2',
      '3',
    ])
  })

  it('may begin again under every heading, or in the middle of a book', () => {
    const { blocks } = cut(
      flow(`
        一、报名
        1.填写申请表。
        2.提交材料。
        二、审核
        1.科室初审。
        2.医务处复审。
        3.公布结果。
      `),
    )
    expect(outline(blocks)).toEqual(['一、', '  1.', '  2.', '二、', '  1.', '  2.', '  3.'])
    expect(outline(cut(flow('第十二条 甲。\n第十三条 乙。\n第十四条 丙。')).blocks)).toEqual([
      '第十二条',
      '第十三条',
      '第十四条',
    ])
  })

  it('may be large letters over small ones, and letters of any alphabet', () => {
    expect(
      outline(
        cut(flow('A. One\na. first\nb. second\nB. Two\na. first\nb. second\nC. Three')).blocks,
      ),
    ).toEqual(['A.', '  a.', '  b.', 'B.', '  a.', '  b.', 'C.'])
    expect(
      outline(cut(flow('I. Премии\nа) месячная;\nб) годовая;\nв) разовая.\nII. Порядок')).blocks),
    ).toEqual(['I.', '  а)', '  б)', '  в)', 'II.'])
    expect(
      outline(
        cut(flow('1.0 Scope\n1.1 All crews.\n1.2 All bases.\n2.0 Tiers\n2.1 Bronze.\n2.2 Silver.'))
          .blocks,
      ),
    ).toEqual(['1.0', '  1.1', '  1.2', '2.0', '  2.1', '  2.2'])
  })

  it('may be in rings, in other scripts and in both widths', () => {
    expect(outline(cut(flow('① 甲\n② 乙\n③ 丙')).blocks)).toEqual(['①', '②', '③'])
    expect(
      outline(
        cut(
          flow(
            '第１条　この規程は、表彰について定める。\n第２条　対象は次のとおりとする。\n(1) 職員\n(2) 団体\n第３条　附則',
          ),
        ).blocks,
      ),
    ).toEqual(['第１条', '第２条', '  (1)', '  (2)', '第３条'])
    expect(outline(cut(flow('제1조 목적\n제2조 범위\n제3조 시행')).blocks)).toEqual([
      '제1조',
      '제2조',
      '제3조',
    ])
    expect(outline(cut(flow('§ 1 Geltung\n§ 2 Beiträge\n§ 3 Austritt')).blocks)).toEqual([
      '§ 1',
      '§ 2',
      '§ 3',
    ])
  })

  it('may have two numbers on one line, or say the first of them every time', () => {
    const { blocks } = cut(
      flow(`
        第一条　（一）年满十八周岁；
        （二）身体健康。
        第二条　（一）按时到岗；
        （二）服从安排；
        （三）做好记录。
        第三条　本办法自发布之日起施行。
      `),
    )
    expect(outline(blocks)).toEqual([
      '第一条',
      '  （一）',
      '  （二）',
      '第二条',
      '  （一）',
      '  （二）',
      '  （三）',
      '第三条',
    ])
    const repeated = cut(flow('제1조 ① 甲\n제1조 ② 乙\n제2조 ① 丙\n제2조 ② 丁\n제2조 ③ 戊'))
    expect(outline(repeated.blocks)).toEqual([
      '제1조',
      '  ①',
      '  제1조 ②',
      '제2조',
      '  ①',
      '  제2조 ②',
      '  제2조 ③',
    ])
    expect(
      outline(cut(flow('第1条 対象\n1項 職員\n2項 団体\n第2条 期間\n1項 一年\n2項 二年')).blocks),
    ).toEqual(['第1条', '  1項', '  2項', '第2条', '  1項', '  2項'])
  })

  it('end where something with a name of its own begins', () => {
    const { blocks } = cut(
      flow(`
        第一条 甲。
        第二条 乙。
        附件一 计分表
        1. 一次计一分。
        2. 最多五分。
        附件二 名单
      `),
    )
    expect(outline(blocks)).toEqual(['第一条', '第二条', '附件一', '  1.', '  2.', '附件二'])
  })

  it('are about what stands right above them, where most of them have such a line', () => {
    const { blocks, titles } = cut(
      flow(
        '表彰要綱\n（目的）\n第１条　表彰について定める。\n（対象）\n第２条　職員とする。\n（附則）\n第３条　四月から施行する。',
      ),
    )
    expect(titles).toEqual(['1-1'])
    expect(
      blocks.slice(1).map(({ depth, marker, about, lines }) => [depth, marker, about, lines]),
    ).toEqual([
      [0, '第１条', '目的', ['1-2', '1-3']],
      [0, '第２条', '対象', ['1-4', '1-5']],
      [0, '第３条', '附則', ['1-6', '1-7']],
    ])
    // a line above a few of them is the heading of several
    const chapters = cut(
      flow(
        '须知\n总则\n1. 适用于全体人员。\n2. 由办公室解释。\n考勤\n3. 上班须打卡。\n4. 外出须登记。\n5. 迟到须说明。',
      ),
    )
    expect(chapters.blocks.filter(({ kind }) => kind === 'heading')).toHaveLength(2)
  })

  it('stand under questions', () => {
    const asked = cut(
      flow('借阅须知\n如何办理？\n带上证件到服务台。\n可以续借吗？\n可以，每次三十天。'),
    )
    expect(asked.blocks.map(({ kind, depth }) => [kind, depth])).toEqual([
      ['passage', 0],
      ['heading', 0],
      ['passage', 1],
      ['heading', 0],
      ['passage', 1],
    ])
  })

  it('stand where a list like theirs is usual, as deep as something is open for it', () => {
    const { blocks } = cut(
      flow(`
        一、时间
        1. 四月申请。
        2. 五月公布。
        二、范围
        （一）基本要求
        1. 已经登记。
        2. 按时完成。
        （二）等级
        按时长分为两级。
        1. 一级满六十小时。
        2. 二级满一百小时。
      `),
    )
    const under = (words: string) => {
      const { parent } = blocks.find(({ text }) => text.startsWith(words))!
      return parent === null ? null : blocks[parent]!.marker
    }
    expect([under('四月'), under('已经'), under('一级')]).toEqual(['一、', '（一）', '（二）'])
  })

  it('begin where their number is next, though nothing is set in and the line above is full', () => {
    // every line is as long as every other, and one looks as if it went on with another
    const { blocks } = cut(
      printed(
        `
        第一条　为了规范表彰工作，特制定本办法。
        第二条　凡符合下列条件的，可以申请表彰：
        （1）遵守各项规章制度，没有违反纪律的；
        （2）认真履行职责，按时完成各项任务的；
        第三条　名单应由办公室公布，并接受监督。第一条所称的表彰，包括了各级各类的奖励。
        第四条　本办法自公布之日起，开始执行的。
        `,
        20,
        28,
        0,
      ),
    )
    expect(outline(blocks)).toEqual([
      '第一条',
      '第二条',
      '  （1）',
      '  （2）',
      // what it says of the first of them goes on with it
      '第三条',
      '第四条',
    ])
    expect(blocks.find(({ marker }) => marker === '第三条')?.text).toContain('第一条所称的表彰')
  })

  it('say that a number is missing between them', () => {
    const { blocks } = cut(flow('第一条 甲\n第二条 乙\n第四条 丁\n第五条 戊'))
    expect(blocks.map(({ marker, gap }) => [marker, gap])).toEqual([
      ['第一条', false],
      ['第二条', false],
      ['第四条', true],
      ['第五条', false],
    ])
  })
})

describe('a numbered text with parts missing', () => {
  const HAN = '一 二 三 四 五 六 七 八 九 十 十一 十二 十三 十四 十五 十六 十七 十八 十九 二十'
  const numbers = HAN.split(' ')
  /** twenty articles in four chapters, but for the ones that were struck out or not read */
  const book = (missing: readonly number[]) =>
    flow(
      numbers
        .flatMap((number, n) => [
          ...(n % 6 === 0 ? [`第${numbers[n / 6]!}章　作业${number}`] : []),
          ...(missing.includes(n + 1) ? [] : [`第${number}条　作业人员应当按规定登记。`]),
        ])
        .join('\n'),
    )

  it.each([[2], [5], [7], [10], [11], [13], [15], [5, 6], [6, 7, 8]])(
    'has all the others in their chapters without article %s',
    (...missing) => {
      const { blocks } = cut(book(missing))
      const there = numbers.filter((_, n) => !missing.includes(n + 1))
      expect(
        blocks.filter(({ shape }) => shape === '第|han|条').map(({ marker }) => marker),
      ).toEqual(there.map((number) => `第${number}条`))
      expect(outline(blocks).filter((line) => !line.startsWith('  '))).toHaveLength(4)
      const after = numbers[missing.at(-1)!]!
      expect(blocks.filter(({ gap }) => gap).map(({ marker }) => marker)).toEqual([`第${after}条`])
    },
  )

  it('goes on after whole pages of it, where its numbers say what they are and go on', () => {
    const { blocks } = cut(
      flow(`
        第一条　作业人员应当按规定登记。
        第二条　登记须写明日期。
        第三条　登记保存三年。
        第十四条　违反规定的，暂停作业。
        第十五条　暂停作业由主管决定。
        第二十二条　本办法自发布之日起施行。
        第二十三条　本办法由仓库管理部门解释。
      `),
    )
    expect(blocks.map(({ marker, gap }) => [marker, gap])).toEqual([
      ['第一条', false],
      ['第二条', false],
      ['第三条', false],
      ['第十四条', true],
      ['第十五条', false],
      ['第二十二条', true],
      ['第二十三条', false],
    ])
  })

  it('takes no number far ahead for the next one where it says nothing of itself', () => {
    const { blocks } = cut(
      flow(`
        领用须知
        1. 领用人须签字。
        2. 当日归还的，可以口头登记。
        40. 号仓库暂不开放。
        3. 遗失的按原价赔偿。
      `),
    )
    expect(outline(blocks)).toEqual(['1.', '2.', '3.'])
  })
})

describe('what only looks like a number of a part', () => {
  it('is a date, a count or the end of a sentence', () => {
    const text = `
      2025年3月1日起施行。
      3个工作日内答复。
      每人限报两项。
      12月底前完成。
      2024年版同时废止。
    `
    expect(outline(cut(flow(text)).blocks)).toEqual([])
    nothingLost(flow(text))
  })

  it('is not taken for the next article where a line happens to break before it', () => {
    const lines = printed(`
      第一条　为了规范表彰工作，结合实际情况，制定本办法，并由办公室负责解释和组织实施。
      第二条　符合条件的个人和集体，可以由所在部门推荐，经评审后认定，具体程序和要求按照本办法
      第三条　评审小组由五人组成，任期两年，可以连任，成员名单由办公室公布并报上级备案，按照
      第四条　本办法自发布之日起施行。
    `)
    const { blocks } = cut(lines)
    expect(outline(blocks)).toEqual(['第一条', '第二条', '第三条', '第四条'])
    // the same words, met in the middle of a sentence
    const wrapped = printed(
      `第一条　申请人须在每年三月底以前提出申请，逾期不予受理，特殊情况按照本办法的有关规定，即
      第二条　评审依据材料进行，材料不齐的一次性告知，须在五个工作日以内补齐，否则视为放弃，见
      第三条　争议由委员会裁定。`,
      30,
    ).map((line) => (line.text.startsWith('第') || !line.text.includes('办法') ? line : line))
    nothingLost(wrapped)
    expect(outline(cut(wrapped).blocks)).toEqual(['第一条', '第二条', '第三条'])
  })
})

describe('a text nobody numbered', () => {
  it('is cut where lines begin alike', () => {
    const { blocks } = cut(
      flow(`
        10:21 林主管：值班怎么算
        10:22 陈护士：夜班算一次，白班也算一次
        连着上两天的算两次
        10:25 林主管：节假日呢
        10:26 陈护士：加倍
        10:31 王医生：中午吃什么
      `),
    )
    expect(blocks).toHaveLength(5)
    expect(blocks[1]!.text).toBe('10:22 陈护士：夜班算一次，白班也算一次\n连着上两天的算两次')
    const asked = cut(
      flow(
        '问：可以代领吗\n答：不可以。\n问：迟到怎么办\n答：说明原因。\n问：几点结束\n答：五点。',
      ),
    )
    expect(asked.blocks).toHaveLength(6)
  })

  it('is its paragraphs where they do not', () => {
    const text = `
      各位同事，今天主要说三件事情，都和今年的表彰有关系，请大家注意时间。
      名额比去年多了一些，具体分到各个部门的数量，散会以后发给大家。
      材料还是要真实，去年有一份材料出了问题，影响很不好。
    `
    const { blocks } = cut(flow(text))
    expect(blocks.map(({ kind }) => kind)).toEqual(['passage', 'passage', 'passage'])
    // set on a page, a paragraph is one again
    expect(all(cut(printed(text)).blocks)).toEqual(all(blocks))
  })

  it('goes by the headings its file names', () => {
    const lines: SourceLine[] = [
      { id: '1-1', page: 1, text: 'Handbook', place: null, level: 1 },
      { id: '1-2', page: 1, text: 'Welcome.', place: null },
      { id: '1-3', page: 1, text: 'Leave', place: null, level: 2 },
      { id: '1-4', page: 1, text: 'Ask your lead first.', place: null },
      { id: '1-5', page: 1, text: 'Expenses', place: null, level: 2 },
      { id: '1-6', page: 1, text: 'Keep the receipts.', place: null },
    ]
    expect(cut(lines).blocks.map(({ depth, text }) => [depth, text])).toEqual([
      [0, 'Handbook'],
      [1, 'Welcome.'],
      [1, 'Leave'],
      [2, 'Ask your lead first.'],
      [1, 'Expenses'],
      [2, 'Keep the receipts.'],
    ])
  })
})

describe('a page', () => {
  it('has its sentences put together again, and what is printed on every page left out', () => {
    const text = `
      第一条　为了规范志愿服务活动的组织、记录和认定工作，保障志愿者和服务对象的合法权益，制定本办法。
      第二条　志愿服务时长以实际参加服务的时间计算，不包括往返路途和用餐的时间，每日最多计算八小时。
      第三条　本办法由秘书处负责解释。
    `
    const lines = printed(text, 24, 3)
    const pages = new Set(lines.map(({ page }) => page))
    const dressed = [...pages].flatMap((page) => [
      {
        id: `${String(page)}-90`,
        page,
        text: '志愿服务管理办法',
        place: [400, 40, 600, 58] as const,
      },
      ...lines.filter((line) => line.page === page),
      {
        id: `${String(page)}-91`,
        page,
        text: `— ${String(page)} —`,
        place: [480, 950, 520, 966] as const,
      },
    ])
    const { blocks, left } = cut(dressed)
    expect(all(blocks)).toEqual(all(cut(flow(text)).blocks))
    expect([...left.values()].every((why) => why === 'furniture')).toBe(true)
    expect(left.size).toBe(pages.size * 2)
    nothingLost(dressed)
  })

  it('has its tables whole, over the foot of one page and the head of the next', () => {
    const row = (page: number, at: number, cells: readonly string[]): SourceLine => ({
      id: `${String(page)}-${String(at)}`,
      page,
      text: cells.join(' '),
      cells,
      place: [100, 200 + at * 30, 900, 220 + at * 30],
    })
    const { blocks } = cut([
      { id: '1-1', page: 1, text: '第一条　按下表计算。', place: [148, 160, 500, 180] },
      row(1, 2, ['级别', '分值']),
      row(1, 3, ['一级', '3']),
      row(2, 1, ['级别', '分值']),
      row(2, 2, ['二级', '2']),
      { id: '2-5', page: 2, text: '第二条　未列明的不计。', place: [148, 420, 500, 440] },
    ])
    expect(blocks.map(({ kind }) => kind)).toEqual(['item', 'table', 'item'])
    expect(blocks[1]).toMatchObject({
      parent: 0,
      rows: [
        ['级别', '分值'],
        ['一级', '3'],
        ['二级', '2'],
      ],
      lines: ['1-2', '1-3', '2-1', '2-2'],
    })
  })

  it('tells the things of a list from the rows of a table', () => {
    const line = (at: number, cells: readonly string[]): SourceLine => ({
      id: `1-${String(at)}`,
      page: 1,
      text: cells.join(' '),
      cells,
      place: [100, 200 + at * 30, 900, 220 + at * 30],
    })
    const { blocks } = cut([
      line(1, ['•', 'Helmets are worn in the yard.']),
      line(2, ['•', 'Visitors sign in first.']),
      line(3, ['1.', 'Report to the gate.']),
      line(4, ['2.', 'Wait for an escort.']),
      line(5, ['Gate', '2']),
      line(6, ['Yard', '3']),
    ])
    expect(blocks.map(({ kind, marker, text }) => [kind, marker, text])).toEqual([
      ['item', '•', 'Helmets are worn in the yard.'],
      ['item', '•', 'Visitors sign in first.'],
      ['item', '1.', 'Report to the gate.'],
      ['item', '2.', 'Wait for an escort.'],
      ['table', '', ''],
    ])
  })

  it('trusts how its lines are set more than how few their words are', () => {
    const line = (at: number, text: string, look: SourceLine['look']): SourceLine => ({
      id: `1-${String(at)}`,
      page: 1,
      text,
      place: [100, 200 + at * 30, 100 + text.length * 10, 220 + at * 30],
      ...(look ? { look } : {}),
    })
    const { blocks } = cut([
      line(1, 'Yard rules', { size: 20, bold: true }),
      line(2, 'Helmets are worn at all times.', { size: 11 }),
      line(3, 'Quiet hours', { size: 14, bold: true }),
      line(4, 'Weekdays until nine', { size: 11 }),
      line(5, 'Weekends until eleven', { size: 11 }),
      line(6, 'Exceptions', { size: 14, bold: true }),
      line(7, 'Ask at the gate.', { size: 11 }),
    ])
    expect(blocks.map(({ depth, kind, text }) => [depth, kind, text])).toEqual([
      [0, 'passage', 'Yard rules'],
      [0, 'passage', 'Helmets are worn at all times.'],
      [0, 'heading', 'Quiet hours'],
      [1, 'passage', 'Weekdays until nine'],
      [1, 'passage', 'Weekends until eleven'],
      [0, 'heading', 'Exceptions'],
      [1, 'passage', 'Ask at the gate.'],
    ])
  })

  it('has words put together that were broken at its edge, and keeps the strokes that are their own', () => {
    const at = (n: number, text: string): SourceLine => ({
      id: `1-${String(n)}`,
      page: 1,
      text,
      place: [100, 200 + n * 24, 900, 218 + n * 24],
    })
    const { blocks } = cut([
      at(1, 'Volunteers describe their own work in a self-'),
      at(2, 'evaluation, which is read before the next evalu-'),
      at(3, 'ation of the team as a whole takes place there.'),
    ])
    expect(all(blocks)).toEqual([
      'Volunteers describe their own work in a self-evaluation, which is read before the next evaluation of the team as a whole takes place there.',
    ])
  })

  it('has its table of contents left out', () => {
    const { blocks, left } = cut(
      flow('目录\n总则 ........ 1\n作业 ........ 3\n罚则 ........ 9\n第一条 甲\n第二条 乙'),
    )
    // points look the same and lead nowhere
    const points = cut(flow('一次  1\n两次  2\n三次  3\n四次  4'))
    expect(points.left.size).toBe(0)
    expect([...left]).toEqual([
      ['1-2', 'contents'],
      ['1-3', 'contents'],
      ['1-4', 'contents'],
    ])
    expect(outline(blocks)).toEqual(['第一条', '第二条'])
  })
})

describe('numbers', () => {
  it('are read in every way they are written', () => {
    expect(['十', '十五', '二十', '九十九', '一百零三', '二〇'].map(hanNumber)).toEqual([
      10, 15, 20, 99, 103, 20,
    ])
    expect(hanNumber('三三十')).toBeNull()
    expect(['iv', 'IX', 'xiv', 'iiii', 'ic'].map(romanNumber)).toEqual([4, 9, 14, null, null])
    // one letter may be either, and what follows it says which
    expect(numeralsAt('i) x').map(({ kind, path }) => [kind, ...path])).toEqual([
      ['roman', 1],
      ['letter', 9],
    ])
    // letters are counted in the order of their own alphabet, and 2.0 is the second part itself
    expect(numeralsAt('в) x')[0]).toMatchObject({ kind: 'letter', path: [3] })
    expect(numeralsAt('다. x')[0]).toMatchObject({ kind: 'letter', path: [3] })
    expect(numeralsAt('ロ x').map(({ path }) => path)).toEqual([[2]])
    expect(numeralsAt('ⅳ x')[0]).toMatchObject({ kind: 'sign', path: [4] })
    expect(numeralsAt('2.0 x')[0]).toMatchObject({ path: [2], length: 3 })
    // a year numbers nothing
    expect(numeralsAt('2025年')).toEqual([])
    expect(numeralsAt('3.2.1 x')[0]).toMatchObject({ path: [3, 2, 1], length: 5 })
  })
})

describe('headings nobody numbered', () => {
  const set = (
    text: string,
    look: NonNullable<SourceLine['look']>,
    top: number,
    page = 1,
  ): SourceLine => ({
    id: `${String(page)}-${String(top)}`,
    page,
    text,
    look,
    place: [100, top, Math.min(900, 100 + [...text].length * 12), top + 18],
  })
  const plain = { size: 11, face: 'Song' }
  const said = 'Volunteers sign in before they begin and sign out when they are done for the day.'

  it('are told by a table of contents, however they are set', () => {
    const { blocks, left } = cut([
      set('Signing in, and out ........ 2', plain, 200),
      set('Meals ........ 2', plain, 230),
      set('Travel ........ 3', plain, 260),
      set('Signing in, and out', plain, 200, 2),
      set(said, plain, 230, 2),
      set('Meals', plain, 300, 2),
      set(said, plain, 330, 2),
      set('Travel', plain, 400, 2),
      set(said, plain, 430, 2),
    ])
    expect(left.size).toBe(3)
    expect(blocks.filter(({ kind }) => kind === 'heading').map(({ text }) => text)).toEqual([
      'Signing in, and out',
      'Meals',
      'Travel',
    ])
  })

  it('are told by letters few lines have, and rank by which stands above which', () => {
    const [outer, inner] = [
      { size: 11, face: 'Song-Bold', bold: true },
      { size: 11, face: 'Song-Italic' },
    ]
    const { blocks } = cut([
      set(said, plain, 60),
      set('Conditions', outer, 100),
      set('Phones', inner, 140),
      set(said, plain, 180),
      set('Computers', inner, 240),
      set(said, plain, 280),
      set('Ethics', outer, 340),
      set(said, plain, 380),
    ])
    expect(blocks.slice(1).map(({ depth, text }) => [depth, text === said ? '' : text])).toEqual([
      [0, 'Conditions'],
      [1, 'Phones'],
      [2, ''],
      [1, 'Computers'],
      [2, ''],
      [0, 'Ethics'],
      [1, ''],
    ])
  })

  it('are no day, no address and no strokes across the page', () => {
    const bold = { size: 11, face: 'Song-Bold', bold: true }
    const { blocks, left } = cut([
      set('2025年3月1日', bold, 100),
      set(said, plain, 140),
      set('________________', plain, 200),
      set('www.example.org', bold, 240),
      set(said, plain, 280),
    ])
    expect(blocks.some(({ kind }) => kind === 'heading')).toBe(false)
    expect([...left.values()]).toEqual(['furniture'])
  })
})

it('cuts a long passage where a sentence ends, in letters of an alphabet too', () => {
  const sentence =
    'Expenses of up to 12.50 a day are paid to whoever keeps the receipts, e.g. for meals.'
  const pieces = cut(flow(Array(20).fill(sentence).join(' '))).blocks
  expect(pieces.length).toBeGreaterThan(1)
  for (const { text } of pieces) {
    expect(text.startsWith('Expenses')).toBe(true)
    expect(text.endsWith('meals.')).toBe(true)
  }
})

describe('lines of a page', () => {
  const at = (
    text: string,
    [left, top, right]: readonly [number, number, number],
    more: Partial<SourceLine> = {},
  ): SourceLine => ({
    id: `${String(more.page ?? 1)}-${String(left)}-${String(top)}`,
    page: 1,
    text,
    place: [left, top, right, top + 18],
    ...more,
  })
  const bodies = (lines: readonly SourceLine[]) => cut(lines).blocks.map(({ text }) => text)

  it('set to the right belong to nothing that follows them', () => {
    const { blocks } = cut([
      at(
        '本单位各部门须按时提交全年的考核材料，逾期提交的一律不予受理，请各部门互相转告。',
        [100, 100, 900],
      ),
      at('综合办公室', [780, 140, 900]),
      at('二〇二五年三月', [760, 170, 900]),
      at(
        '一、材料须由本人签字，并由所在部门的负责人核对以后统一提交，不接受个人单独提交。',
        [148, 210, 900],
      ),
      at('二、提交以后不得更换。', [148, 240, 420]),
    ])
    expect(blocks.map(({ kind, marker }) => [kind, marker])).toEqual([
      ['passage', ''],
      ['passage', ''],
      ['passage', ''],
      ['item', '一、'],
      ['item', '二、'],
    ])
  })

  it('go on in a box as wide as the lines around them, however wide the rest is', () => {
    const wide =
      '凡参加本单位组织的各类活动的人员，须在开始前到场签到，因故不能到场的提前说明原因。'
    expect(
      bodies([
        ...[100, 200, 300].flatMap((top) => [
          at(wide, [148, top, 900]),
          at(wide, [100, top + 26, 900]),
          at('请互相转告。', [100, top + 52, 220]),
        ]),
        at('满三个月的计二十五个学时，不', [100, 500, 380], { page: 2 }),
        at('足三个月的，按照实际参加的天', [100, 526, 380], { page: 2 }),
        at('数折算。', [100, 552, 180], { page: 2 }),
      ]).at(-1),
    ).toBe('满三个月的计二十五个学时，不足三个月的，按照实际参加的天数折算。')
  })

  it('make one heading where it takes two, and none by standing in brackets', () => {
    const large = { look: { size: 20, face: 'Hei' } }
    const plain = { look: { size: 12, face: 'Song' } }
    const { blocks } = cut([
      at('现将办法印发给各部门，请遵照执行。', [100, 100, 500], plain),
      at('职工疗休养管理办法', [380, 200, 620], large),
      at('（试行）', [450, 240, 550], large),
      at('为做好疗休养工作，制定本办法。', [100, 300, 460], plain),
      at('（内部资料）', [440, 400, 560], plain),
      at('疗休养每人每年一次。', [100, 440, 360], plain),
    ])
    expect(blocks.filter(({ kind }) => kind === 'heading').map(({ text }) => text)).toEqual([
      '职工疗休养管理办法（试行）',
    ])
  })

  it('that a colon opened, or that begin alike, are things of a list', () => {
    const { blocks } = cut(
      flow(`
        § 1 Vorstand
        (1) Der Vorstand besteht aus:
        der Vorsitzende
        die Stellvertreterin
        (2) Er wird für zwei Jahre gewählt.
        (3) Er tagt monatlich.
        § 2 Beiträge
        (1) Sie werden jährlich erhoben.
        (2) Sie sind im Januar fällig.
      `),
    )
    expect(blocks.some(({ kind, marker }) => kind === 'heading' && marker === '')).toBe(false)
    expect(blocks.map(({ marker }) => marker).filter(Boolean)).toEqual([
      '§ 1',
      '(1)',
      '(2)',
      '(3)',
      '§ 2',
      '(1)',
      '(2)',
    ])
  })
})
