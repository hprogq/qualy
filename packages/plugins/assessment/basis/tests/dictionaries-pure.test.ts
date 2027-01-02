import { describe, expect, it } from 'vitest'
import { wholeTable } from '../src/charters/clause-parts.ts'
import {
  type Cells,
  type Column,
  fit,
  HEAD_WITHIN,
  kindOf,
  mainColumn,
  namesIn,
  plainName,
  readCells,
  ROWS_MOST,
} from '../src/dictionaries/columns.ts'
import { figuresOf } from '../src/dictionaries/db.ts'
import { listNames, nearest, wordColumns } from '../src/dictionaries/finding.ts'
import { keyAmong, repeatedIn } from '../src/dictionaries/keys.ts'
import { listOf, nameOfFile, oneList, partsOf, readTable } from '../src/dictionaries/lists.ts'
import { alike, matchColumns } from '../src/dictionaries/matching.ts'
import { mergeIn } from '../src/dictionaries/merging.ts'
import { headOf, tablesIn } from '../src/dictionaries/tables.ts'

// Lists of every kind, as people hand them in: which column is which, what a
// file would do, and which row somebody means.

const COLUMNS: readonly Column[] = [
  { key: 'n', name: '期刊名称', kind: 'text', prime: true },
  { key: 'o', name: '别名', kind: 'text', prime: false },
  { key: 'h', name: '主办单位', kind: 'text', prime: false },
  { key: 'l', name: '级别', kind: 'choice', prime: false, options: ['核心', '一般'] },
  { key: 'y', name: '收录年份', kind: 'number', prime: false },
  { key: 'u', name: '有效期至', kind: 'date', prime: false },
  { key: 's', name: '停刊', kind: 'flag', prime: false },
]
const known = [
  ['澄州护理实践', '护理实践、澄护', '澄州医学会', '核心', '2019', '2027-12-31', '否'],
  ['远江临床检验', '临床检验', '远江检验医学会', '核心', '2020', '2027-12-31', '否'],
  ['海湾急诊医学', '急诊医学导刊', '海湾医学中心', '一般', '2018', '2028-12-31', '否'],
  [
    'Harbour Ward Journal',
    'HWJ、Ward Journal',
    'Harbour Press',
    '核心',
    '2022',
    '2027-12-31',
    '否',
  ],
].map((row) => Object.fromEntries(COLUMNS.map(({ key }, n) => [key, row[n]!])))

describe('a cell', () => {
  it('is read by the kind of its column, and kept where it does not fit', () => {
    const cases = [
      ['number', '1,200', '1200', true],
      ['number', '０７.50', '7.5', true],
      ['number', '约三十', '约三十', false],
      ['date', '2027.12.31', '2027-12-31', true],
      ['date', '2027年3月8日', '2027-03-08', true],
      ['date', '2027/3', '2027-03', true],
      ['date', '20270308', '2027-03-08', true],
      ['date', '2027-02-30', '2027-02-30', false],
      ['date', '2028-02-29', '2028-02-29', true],
      ['date', '2100-02-29', '2100-02-29', false],
      ['date', '2027-13-01', '2027-13-01', false],
      ['date', '2027-04-31', '2027-04-31', false],
      ['date', '长期有效', '长期有效', false],
      ['flag', '√', 'true', true],
      ['flag', 'No', 'false', true],
      ['flag', '待定', '待定', false],
      ['text', ' 有空格 ', '有空格', true],
    ] as const
    for (const [kind, raw, value, fits] of cases) {
      expect(fit(kind, raw), `${kind} ${raw}`).toEqual({ value, fits })
    }
    expect(readCells(COLUMNS, { n: '甲', l: '最高', y: '近年', gone: 'x' })).toEqual({
      cells: { n: '甲', l: '最高', y: '近年' },
      odd: ['l', 'y'],
    })
  })

  it('may hold several names, and one name is the same however it is written', () => {
    expect(namesIn('护理实践、澄护；HWJ | Ward Journal')).toEqual([
      '护理实践',
      '澄护',
      'HWJ',
      'Ward Journal',
    ])
    expect(plainName('《Harbour  Ward-Journal》')).toBe(plainName('harbour ward journal'))
    expect(plainName('第 2027-1 号')).toBe(plainName('第2027.1号'))
    // what makes two names of one stays in them
    expect(plainName('标准 1.1')).not.toBe(plainName('标准 11'))
    expect(plainName('C++')).not.toBe(plainName('C#'))
  })

  it('says with the others what its column is for', () => {
    expect(kindOf(['2019', '2020', '2018'])).toEqual({ kind: 'number' })
    expect(kindOf(['001', '002', '010'])).toEqual({ kind: 'text' })
    expect(kindOf(['2027.12.31', '2028-1-1', ''])).toEqual({ kind: 'date' })
    expect(kindOf(['是', '否', '否'])).toEqual({ kind: 'flag' })
    expect(kindOf(['0', '1', '1'])).toEqual({ kind: 'number' })
    expect(kindOf(Array.from({ length: 12 }, (_, n) => ['甲', '乙', '丙'][n % 3]!))).toEqual({
      kind: 'choice',
      options: ['甲', '乙', '丙'],
    })
    expect(kindOf([])).toEqual({ kind: 'text' })
    // nobody chooses among sentences, among many, or among what is there once
    const again = (values: readonly string[], times: number) =>
      Array.from({ length: values.length * times }, (_, n) => values[n % values.length]!)
    const many = Array.from({ length: 21 }, (_, n) => `第${String(n)}组`)
    expect(kindOf(again(['由学院审核后报学校教务部门备案的赛事项目', '其他'], 5)).kind).toBe(
      'choice',
    )
    expect(kindOf(again([`${'长'.repeat(21)}`, '其他'], 5)).kind).toBe('text')
    expect(kindOf(again(many, 5)).kind).toBe('text')
    expect(kindOf(again(many.slice(1), 5)).kind).toBe('choice')
    expect(kindOf(again(['甲', '乙', '丙'], 2)).kind).toBe('text')
    expect(kindOf(again(['复核通过'], 9)).kind).toBe('text')
  })
})

describe('the columns of a file', () => {
  const heads = ['刊名', '曾用名及简称', '主办单位', '分类', '起始年', '有效期', '备注']
  const rows = [
    ['澄州护理实践', '护理实践、澄护', '澄州医学会', '核心', '2019', '2027.12.31', '复核通过'],
    ['远江临床检验', '临床检验', '远江检验医学会', '核心', '2020', '2027.12.31', ''],
    ['海湾急诊医学', '急诊医学导刊', '海湾医学中心', '一般', '2018', '2028.12.31', ''],
    ['康复与职业健康', '职业健康', '澄州康复协会', '一般', '2023', '2027.12.31', ''],
  ]

  it('are found again by what stands in them, whatever they are called now', () => {
    const found = matchColumns(COLUMNS, known, heads, rows)
    expect(found.map(({ to }) => to)).toEqual(['n', 'o', 'h', 'l', 'y', 'u', null])
    // one a list never had is for somebody to ask for
    expect(found.at(-1)).toEqual({ at: 6, to: null })
  })

  it('are found by their names where nothing in them is known, in whatever order', () => {
    const found = matchColumns(
      COLUMNS,
      known,
      ['级别', '主办', '期刊名称'],
      [
        ['一般', '某学会', '全新的一本'],
        ['核心', '另一学会', '又一本'],
      ],
    )
    expect(found.map(({ to }) => to)).toEqual(['l', 'h', 'n'])
    // the numbers a list is counted with are none of its columns
    expect(
      matchColumns(
        COLUMNS,
        known,
        ['序号', '级别'],
        [
          ['1', '一般'],
          ['2', '核心'],
          ['3', '核心'],
        ],
      ).map(({ to }) => to),
    ).toEqual([null, 'l'])
    expect(alike('有效期', '有效期至')).toBeGreaterThan(0.7)
    expect(alike('主办单位', '备注')).toBe(0)
  })

  it('stand under a head, or have none', () => {
    const title = ['期刊目录', '期刊目录', '期刊目录']
    expect(headOf([title, ['刊名', '级别', '年份'], ['甲', '核心', '2019']])).toBe(1)
    expect(
      headOf([
        ['甲', '核心', '2019'],
        ['乙', '核心', '2020'],
      ]),
    ).toBeNull()
    expect(
      tablesIn({
        _tag: 'flow',
        remarks: [],
        pieces: [
          { part: 1, at: 1, text: '第一张', level: 1 },
          {
            part: 1,
            at: 2,
            text: '',
            rows: [
              ['刊名', '', '级别'],
              ['甲', '', '核心'],
              ['', '', ''],
            ],
          },
          { part: 2, at: 1, text: '一段说明' },
        ],
      }),
    ).toEqual([
      {
        name: '第一张',
        rows: [
          ['刊名', '级别'],
          ['甲', '核心'],
        ],
      },
    ])
    expect(tablesIn({ _tag: 'flow', remarks: [], pieces: [] })).toBe('no-table')
  })

  it('stand under whatever is said of the list as a whole', () => {
    const rows = [
      ['甲', '核心', '2019', '是'],
      ['乙', '一般', '2020', '是'],
      ['丙', '核心', '2020', '否'],
    ]
    const head = ['刊名', '级别', '年份', '在办']
    for (const over of [
      // who filled it in, and when
      [['填报单位：资料处', '', '填报日期：', '2027-12-29']],
      [
        ['期刊目录', '期刊目录', '期刊目录', '期刊目录'],
        ['单位', '资料处', '', ''],
      ],
      // a heading over several columns
      [['基本信息', '基本信息', '收录情况', '收录情况']],
    ]) {
      expect(headOf([...over, head, ...rows])).toBe(over.length)
    }
    // and none of it makes a head of a row that is one of the list
    expect(headOf([['填报单位：资料处', '', '', ''], ...rows])).toBeNull()
    expect(
      headOf([
        ['示例网', 'https://example.org/甲', '核心'],
        ['样例网', 'https://example.org/乙', '核心'],
      ]),
    ).toBeNull()
  })

  it('may be as many rows long as a list is, whatever stands over the first', () => {
    const long = (many: number) =>
      tablesIn({
        _tag: 'flow',
        remarks: [],
        pieces: [
          {
            part: 1,
            at: 1,
            text: '',
            rows: [
              ['名称', '简称'],
              ...Array.from({ length: many }, (_, at) => [`名录 ${String(at)}`, String(at)]),
            ],
          },
        ],
      })
    expect(long(ROWS_MOST)).toHaveLength(1)
    expect(long(ROWS_MOST + HEAD_WITHIN)).toBe('too-long')
  })

  it('may be one, with a name on every line', () => {
    const lines = ['活动名称', '春季义诊', '社区讲座'].map((text, n) => ({
      part: 2,
      at: n + 2,
      text,
    }))
    const [found] = tablesIn({
      _tag: 'flow',
      remarks: [],
      pieces: [{ part: 2, at: 1, text: '名单', level: 1 }, ...lines],
    }) as readonly { name: string; rows: string[][] }[]
    expect(found).toEqual({ name: '名单', rows: [['活动名称'], ['春季义诊'], ['社区讲座']] })
    expect(headOf(found!.rows)).toBeNull()
  })
})

type Opened = Parameters<typeof tablesIn>[0]
const LINE = { place: [0, 0, 10, 10] as const }
const page = (number: number, lines: readonly (string | readonly string[])[]) => ({
  number,
  width: 600,
  height: 800,
  wordless: null,
  figures: [],
  picture: null,
  lines: lines.map((line) =>
    typeof line === 'string'
      ? { ...LINE, text: line }
      : { ...LINE, text: line.join(' '), cells: [...line] },
  ),
})
const pages = (...all: readonly ReturnType<typeof page>[]) =>
  ({ _tag: 'pages', total: all.length, pages: all }) as unknown as Opened

describe('a table that runs over several pages', () => {
  const HEAD = ['序号', '赛事名称', '等级']
  const opened = pages(
    page(1, ['关于公布认定结果的通知', '各部门：', '现将结果予以公布。', '- 1 -']),
    page(2, [
      '附件 1 A 类赛事目录',
      HEAD,
      ['1', '晨星杯设计大赛', '国家级'],
      ['2', '海湾建模竞赛', '国家级'],
      '- 2 -',
    ]),
    page(3, ['附件 2 B 类赛事目录', HEAD, ['1', '远江英语竞赛', '省级'], '- 3 -']),
    // its head is printed again, and the number of the page stands between two of its rows
    page(4, [HEAD, ['2', '澄州翻译大赛', '省级'], ['3', '北区辩论赛', '市级'], '- 4 -']),
    page(5, [['4', '南区摄影展', '市级'], '本目录自公布之日起施行。', '- 5 -']),
  )

  it('is one from its first page to its last, under what stands over it', () => {
    const tables = tablesIn(opened)
    expect(tables).toMatchObject([
      { name: '附件 1 A 类赛事目录', pages: [2, 2] },
      { name: '附件 2 B 类赛事目录', pages: [3, 5] },
    ])
    const read = (tables as readonly Parameters<typeof readTable>[0][]).map((one) => readTable(one))
    // the numbers it is counted with are left where they are
    expect(read.map(({ heads, rows }) => [heads, rows.length])).toEqual([
      [['赛事名称', '等级'], 2],
      [['赛事名称', '等级'], 4],
    ])
  })

  it('is cut where another one begins, however alike the pages are', () => {
    const wider = pages(
      page(1, [['名称', '等级'], ['甲赛', '一级'], '- 1 -']),
      page(2, [['名称', '等级', '主办'], ['乙赛', '一级', '某学会'], '- 2 -']),
    )
    expect(tablesIn(wider)).toMatchObject([{ pages: [1, 1] }, { pages: [2, 2] }])
  })

  it('makes one list with the others, and what only their titles say is a column of it', () => {
    const read = (tablesIn(opened) as readonly Parameters<typeof readTable>[0][]).map((one) =>
      readTable(one),
    )
    expect(oneList(read)).toBe(true)
    let n = 0
    const made = listOf(
      read,
      '附件2：《关于公布认定结果的通知》(1).pdf',
      () => `k${String((n += 1))}`,
    )
    expect(made.columns.map(({ name, kind, prime }) => [name, kind, prime])).toEqual([
      ['赛事名称', 'text', true],
      // so few of them, so often each
      ['分类', 'choice', false],
      ['等级', 'text', false],
    ])
    expect(made.name).toBe('赛事目录')
    expect(made.rows).toHaveLength(6)
    expect(made.rows.map((cells) => cells['k2'])).toEqual([
      'A类',
      'A类',
      'B类',
      'B类',
      'B类',
      'B类',
    ])
  })
})

describe('several tables', () => {
  const table = (name: string, heads: readonly string[], ...rows: readonly string[][]) => ({
    name,
    heads,
    rows,
  })

  it('are told apart by what their titles do not share', () => {
    expect(partsOf(['A 类竞赛目录', 'B 类竞赛目录'])).toEqual({
      said: ['A类', 'B类'],
      name: '分类',
      common: '竞赛目录',
    })
    expect(partsOf(['2025年认定名单', '2026年认定名单'])?.said).toEqual(['2025年', '2026年'])
    // written as it was, whatever its marks are
    expect(partsOf(['A 类目录（2026）', 'B 类目录（2026）'])?.common).toBe('目录（2026）')
    expect(partsOf(['国家级竞赛', '省级竞赛'])).toMatchObject({
      said: ['国家级', '省级'],
      name: '级别',
    })
    expect(partsOf(['Group A contests', 'Group B contests'])).toMatchObject({ name: 'Group' })
    // titles that say the same, or nothing, part nothing
    expect(partsOf(['竞赛目录', '竞赛目录'])).toBeNull()
    expect(partsOf(['', '竞赛目录'])).toBeNull()
    // and neither do two that have nothing to do with each other
    expect(partsOf(['关于印发本年度认定结果及其说明的若干补充规定', '联系人名单'])).toBeNull()
  })

  it('are one list where they have their columns in common, whatever order those are in', () => {
    const one = table('甲', ['名称', '级别'], ['甲赛', '一级'])
    expect(oneList([one, table('乙', ['级别', '名称'], ['二级', '乙赛'])])).toBe(true)
    expect(oneList([one, table('丙', ['姓名', '电话'], ['某人', '000'])])).toBe(false)
    expect(oneList([one])).toBe(false)
  })

  it('come to all of their columns, each cell under its own', () => {
    let n = 0
    const made = listOf(
      [
        table('春季', ['名称', '级别'], ['甲赛', '一级']),
        table('秋季', ['级别', '名称', '主办'], ['二级', '乙赛', '某学会']),
      ],
      '赛事.xlsx',
      () => `k${String((n += 1))}`,
    )
    expect(made.columns.map(({ name }) => name)).toEqual(['名称', '分类', '级别', '主办'])
    expect(made.rows).toEqual([
      { k1: '甲赛', k2: '春', k3: '一级' },
      { k1: '乙赛', k2: '秋', k3: '二级', k4: '某学会' },
    ])
    expect(made.name).toBe('赛事')
  })

  it('are called what the file is, without what files are called besides', () => {
    expect(nameOfFile('附件2：《关于公布认定结果的通知（2026）》(1).pdf')).toBe(
      '关于公布认定结果的通知（2026）',
    )
    expect(nameOfFile('期刊目录 - 副本.xlsx')).toBe('期刊目录')
    expect(nameOfFile('赛事认定（三列）.xlsx')).toBe('赛事认定（三列）')
    expect(nameOfFile('.xlsx')).toBe('.xlsx')
  })
})

describe('what tells the rows of a list apart', () => {
  it('is what the things are called, and beside it the fewest others there have to be', () => {
    expect(
      keyAmong([
        ['A类', '晨星杯设计大赛', '国家级'],
        ['A类', '海湾建模竞赛', '国家级'],
        ['B类', '远江英语竞赛', '省级'],
      ]),
    ).toEqual([1])
    // once to each level of it
    expect(
      keyAmong([
        ['晨星杯设计大赛', '国家级', '甲'],
        ['晨星杯设计大赛', '省级', '甲'],
        ['海湾建模竞赛', '国家级', '甲'],
        ['海湾建模竞赛', '省级', '甲'],
      ]),
    ).toEqual([0, 1])
    // a row that is there twice is told apart by nothing, and the name still says most of it
    expect(
      keyAmong([
        ['晨星杯设计大赛', '国家级'],
        ['海湾建模竞赛', '国家级'],
        ['海湾建模竞赛', '国家级'],
      ]),
    ).toEqual([0])
    // a few that are there twice are for somebody to look at
    const many = Array.from({ length: 60 }, (_, n) => [
      `第${String(n % 58)}项赛事`,
      n < 30 ? '甲' : '乙',
    ])
    expect(keyAmong(many)).toEqual([0])
    // what is not written for some of them tells none of those
    expect(
      keyAmong([
        ['春季义诊', '义诊'],
        ['社区讲座', ''],
        ['社区讲座', '讲座'],
        ['图书漂流', '漂流'],
      ]),
    ).toEqual([0])
    // and a list of numbers is told by them
    expect(keyAmong([['1001'], ['1002'], ['1003']])).toEqual([0])
    expect(keyAmong([])).toEqual([])
  })

  it('is one however it is written, and says which rows are there twice', () => {
    const key: readonly Column[] = [
      { key: 'n', name: '名称', kind: 'text', prime: true },
      { key: 'l', name: '级别', kind: 'choice', prime: true },
      { key: 'x', name: '备注', kind: 'text', prime: false },
    ]
    const rows: readonly { readonly cells: Cells }[] = [
      { cells: { n: '“晨星杯”设计大赛', l: '国家级', x: '甲' } },
      { cells: { n: '晨星杯 设计大赛', l: '国家级', x: '乙' } },
      { cells: { n: '晨星杯设计大赛', l: '省级' } },
      // what has nothing to be told by is not one with the others like it
      { cells: { x: '丙' } },
      { cells: { x: '丁' } },
    ]
    expect(repeatedIn(key, rows)).toEqual([[rows[0], rows[1]]])
    // and what a row is called is the first of them that has words in it
    const numbered = [{ ...key[1]!, kind: 'text' as const }, key[0]!]
    expect(mainColumn(numbered, [{ l: '1001', n: '晨星杯设计大赛' }])?.key).toBe('n')
  })
})

describe('a list brought into one that is there', () => {
  const rows = known.map((cells, n) => ({ key: `r${String(n)}`, position: n + 1, cells }))
  const merge = (brought: readonly Cells[], own: Parameters<typeof mergeIn>[0]['rows'] = rows) => {
    let n = 0
    return mergeIn({ columns: COLUMNS, rows: own, brought, newKey: () => `f${String((n += 1))}` })
  }

  it('fills in what is empty, adds what is new, and offers what is otherwise', () => {
    const { rows: after, ...counts } = merge([
      // the same, written otherwise
      { n: '《澄州护理实践》', l: '核心', u: '2027.12.31' },
      { n: '远江临床检验', l: '一般', s: '是' },
      { n: '全新一本', l: '一般' },
      { n: '全新一本', l: '核心' },
      {},
    ])
    expect(counts).toMatchObject({ fresh: 2, filled: 0, differing: 1, same: 1 })
    expect(after).toHaveLength(6)
    // a row nothing was said of is the very one it was
    expect(after[0]).toBe(rows[0])
    // what is there stays until somebody says which of the two it is
    expect(after[1]).toMatchObject({
      key: 'r1',
      cells: { l: '核心', s: '否' },
      offered: { l: '一般', s: '是' },
    })
    expect(after.slice(4)).toEqual([
      { key: 'f1', position: 5, cells: { n: '全新一本', l: '一般' } },
      { key: 'f2', position: 6, cells: { n: '全新一本', l: '核心' } },
    ])
  })

  it('takes nothing away with an empty cell, and asks nothing about one that was empty', () => {
    const own = [{ key: 'a', position: 1, cells: { n: '甲刊', l: '核心' } }]
    const { rows: after, filled } = merge([{ n: '甲刊', h: '某学会' }], own)
    expect(filled).toBe(1)
    expect(after).toEqual([{ key: 'a', position: 1, cells: { n: '甲刊', l: '核心', h: '某学会' } }])
  })

  it('knows several rows of one key again in whatever order they come', () => {
    const twice = [
      { key: 'a', position: 1, cells: { n: '甲', l: '核心' } },
      { key: 'b', position: 2, cells: { n: '甲', l: '一般' } },
    ]
    const swapped = [
      { n: '甲', l: '一般' },
      { n: '甲', l: '核心' },
      { n: '甲', l: '核心' },
    ]
    const after = merge(swapped, twice)
    expect(after).toMatchObject({ same: 2, fresh: 1, differing: 0 })
    expect(repeatedIn(COLUMNS, after.rows)).toHaveLength(1)
  })

  it('brings along what may be chosen in it', () => {
    const { columns } = merge([{ n: '新刊', l: '扩展' }])
    expect(columns.find(({ key }) => key === 'l')?.options).toEqual(['核心', '一般', '扩展'])
    expect(merge([{ n: '新刊', l: '一般' }]).columns).toBe(COLUMNS)
  })
})

describe('the row somebody means', () => {
  const columns = wordColumns(COLUMNS)
  const listed = (rows: readonly Readonly<Record<string, string>>[]) =>
    listNames(
      columns,
      rows.map((cells, n) => ({
        key: `r${String(n)}`,
        said: columns.map(({ key }) => cells[key] ?? ''),
      })),
    )
  const list = listed(known)
  const first = (...words: readonly string[]) => {
    const [found] = nearest(list, words)
    return found === undefined ? null : [found.why.name, found.why.how]
  }

  it('is found however its name is written, and says how', () => {
    const cases = [
      ['《harbour ward-journal》', 'Harbour Ward Journal', 'same'],
      ['发表于海湾急诊医学2027年第3期', '海湾急诊医学', 'inside'],
      ['在《护理实践》上发表', '护理实践', 'inside'],
      ['临床', '临床检验', 'part'],
      ['hwj', 'HWJ', 'same'],
      ['海急医', '海湾急诊医学', 'short'],
      ['海湾门诊医学', '海湾急诊医学', 'letters'],
      ['Harbour Journal of Ward Rounds', 'Harbour Ward Journal', 'letters'],
    ] as const
    for (const [word, name, how] of cases) expect(first(word), word).toEqual([name, how])
    // the first letters of its words, where nobody wrote them down
    const own = listed([{ n: 'Annals of Shift Work' }, { n: '远江药学服务' }])
    expect(nearest(own, ['AOSW'])[0]?.why.how).toBe('short')
    expect(nearest(own, ['在 AOSW 发表'])[0]?.why.how).toBe('short')
  })

  it('may be called something else, which is told by what stands in a column', () => {
    const own = new Set(list.names.map(({ column }) => column))
    // the column of other names, and none of who keeps it or what it is
    expect([...own]).toEqual(['n', 'o'])
    // a key of two columns has its number looked for as well
    const numbered: readonly Column[] = [
      { key: 'i', name: 'ISSN', kind: 'text', prime: true },
      { key: 'n', name: '名称', kind: 'text', prime: true },
    ]
    const twofold = listNames(numbered, [
      { key: 'a', said: ['1000-0429', '远江语言研究'] },
      { key: 'b', said: ['1000-873X', '海湾翻译'] },
    ])
    expect(nearest(twofold, ['1000-873x'])[0]).toMatchObject({ key: 'b', why: { how: 'same' } })
    expect(nearest(twofold, ['海湾翻译'])[0]).toMatchObject({ key: 'b', why: { column: 'n' } })
  })

  it('is nearer the more there is to it, and comes from any of the words', () => {
    const near = (word: string) => nearest(list, [word])[0]?.near ?? 0
    expect(near('海湾急诊医学')).toBe(1)
    expect(near('海湾急诊医学，2027年')).toBeGreaterThan(near('海湾门诊医学，2027年'))
    // what stands around a name takes nothing from it, however long it is
    const long = `${'说明材料齐全，情况属实。'.repeat(20)}海湾门诊医学${'附件共三页，均已核对。'.repeat(20)}`
    expect(near(long)).toBeGreaterThan(near('海湾门诊医学') * 0.8)
    expect(first('第一作者', '《护理实践》', '2027年')).toEqual(['护理实践', 'same'])
  })

  it('is not there where nothing is near', () => {
    // a word inside another word, and letters that only happen to follow each other
    expect(first('a long award for hard work')).toBeNull()
    expect(first('全体职工运动会')).toBeNull()
    expect(first('……')).toBeNull()
    expect(nearest(listed([]), ['海湾急诊医学'])).toEqual([])
  })
})

describe('a date that is looked for', () => {
  it('is found however it was written', () => {
    const written = new RegExp(figuresOf('2027-03-08')!)
    for (const cell of ['2027-03-08', '2027.3.8', '2027/3/8', '2027年3月8日', '20270308']) {
      expect(written.test(cell), cell).toBe(true)
    }
    expect(written.test('2027-08-03')).toBe(false)
    expect(new RegExp(figuresOf('1200')!).test('1,200')).toBe(true)
    expect(figuresOf('第3期')).toBeNull()
  })
})

describe('a table that stands in a charter', () => {
  const HEAD = '| 名称 | 级别 |\n| --- | --- |'
  const said = (id: string, body: string, more: object = {}) => ({
    id,
    kind: 'clause' as const,
    label: '',
    topic: '',
    topicDrafted: false,
    body,
    ...more,
  })
  const over = (id: string) => said(id, '', { kind: 'section' as const })
  const rowsOf = (clauses: Parameters<typeof wholeTable>[0], id: string) =>
    wholeTable(clauses, id)?.rows.map(([cell]) => cell)

  it('is the longest of what a clause has, where there is a row under its head', () => {
    const one = said(
      'a',
      `按下列目录认定：\n${HEAD}\n| 甲赛 | 一级 |\n| 乙\\|赛 | 二级 |\n说明如下：\n| 项 |\n| --- |\n| 备注 |`,
    )
    expect(wholeTable([one], 'a')).toEqual({
      rows: [
        ['名称', '级别'],
        ['甲赛', '一级'],
        ['乙|赛', '二级'],
      ],
      parts: [one],
    })
    expect(wholeTable([said('a', '没有表格的条款。')], 'a')).toBeNull()
    expect(wholeTable([said('a', HEAD)], 'a')).toBeNull()
  })

  it('is put together again where it was cut into several clauses', () => {
    const clauses = [
      over('s'),
      said('a', `${HEAD}\n| 甲赛 | 一级 |`, { topic: '甲赛' }),
      // a remark across the whole of it, which a model found words for
      said('b', '名次以公布的为准。', { topic: '名次', topicDrafted: true }),
      said('c', `${HEAD}\n| 3 | 乙赛 |`, { label: '3', topic: '乙赛' }),
      said('d', `${HEAD}\n| 丙<br>赛 | 二级 |`, { topic: '丙 赛' }),
      over('t'),
      said('e', `${HEAD}\n| 丁赛 | 一级 |`, { topic: '丁赛' }),
    ]
    for (const id of ['a', 'c', 'd']) {
      expect(rowsOf(clauses, id)).toEqual(['名称', '甲赛', '3', '丙\n赛'])
    }
    expect(wholeTable(clauses, 'c')?.parts.map(({ id }) => id)).toEqual(['a', 'c', 'd'])
    // what stands under the next heading is another table, however alike the two are
    expect(rowsOf(clauses, 'e')).toEqual(['名称', '丁赛'])
    expect(wholeTable(clauses, 'b')).toBeNull()
  })

  it('is one of its own in an article that says something of it, and under a head of two lines', () => {
    const articles = [
      said('a', `${HEAD}\n| 甲赛 | 一级 |`, { label: '（一）', topic: '竞赛' }),
      said('b', `${HEAD}\n| 乙刊 | 一级 |`, { label: '（二）', topic: '论文' }),
      said('c', `计分如下：\n${HEAD}\n| 丙 | 一级 |`),
    ]
    expect(articles.map(({ id }) => rowsOf(articles, id))).toEqual([
      ['名称', '甲赛'],
      ['名称', '乙刊'],
      ['名称', '丙'],
    ])
    const head = '| 名称 | 名称 |\n| --- | --- |\n| 名称 | 简称 |'
    const cut = [
      said('a', `${head}\n| 甲中心 | 甲 |`, { topic: '甲中心' }),
      said('b', `${head}\n| 乙中心 | 乙 |\n| 乙中心 | 二 |`, { topic: '乙中心' }),
    ]
    expect(wholeTable(cut, 'b')?.rows).toEqual([
      ['名称', '名称'],
      ['名称', '简称'],
      ['甲中心', '甲'],
      ['乙中心', '乙'],
      ['乙中心', '二'],
    ])
  })
})
