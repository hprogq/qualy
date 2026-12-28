import { describe, expect, it } from 'vitest'
import {
  type Column,
  fit,
  HEAD_WITHIN,
  kindOf,
  namesIn,
  plainName,
  readCells,
  ROWS_MOST,
} from '../src/dictionaries/columns.ts'
import { figuresOf } from '../src/dictionaries/db.ts'
import { listNames, nameColumns, nearest } from '../src/dictionaries/finding.ts'
import { wholeTable } from '../src/charters/clause-parts.ts'
import { alike, followable, matchColumns } from '../src/dictionaries/matching.ts'
import { columnsAfter, planOf } from '../src/dictionaries/planning.ts'
import { headOf, tablesIn } from '../src/dictionaries/tables.ts'

// Lists of every kind, as people hand them in: which column is which, what a
// file would do, and which row somebody means.

const COLUMNS: readonly Column[] = [
  { key: 'n', name: '期刊名称', kind: 'text', role: 'name' },
  { key: 'o', name: '别名', kind: 'text', role: 'other-names' },
  { key: 'h', name: '主办单位', kind: 'text', role: null },
  { key: 'l', name: '级别', kind: 'choice', role: null, options: ['核心', '一般'] },
  { key: 'y', name: '收录年份', kind: 'number', role: null },
  { key: 'u', name: '有效期至', kind: 'date', role: null },
  { key: 's', name: '停刊', kind: 'flag', role: null },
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
    // two of a file's columns for one of ours are one too many, and no other column takes the names over
    const asked = [
      { at: 0, to: 'n' },
      { at: 1, to: 'n' },
      { at: 2, to: 'gone' },
      { at: 3, to: null, as: { name: '名称', kind: 'text', role: 'name' } },
    ] as const
    expect(followable(asked, COLUMNS, false).map(({ to, as }) => to ?? as?.role)).toEqual([
      'n',
      undefined,
      undefined,
      null,
    ])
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
    expect(alike('有效期', '有效期至')).toBeGreaterThan(0.7)
    expect(alike('主办单位', '备注')).toBe(0)
  })

  it('are all new to a list with nothing in it, and one of them has the names', () => {
    const [empty]: readonly Column[] = [{ key: 'a', name: '名称', kind: 'text', role: 'name' }]
    const found = matchColumns(
      [empty!],
      [],
      ['序号', '机构', '开始日期'],
      [
        ['1', '甲中心', '2024-1-1'],
        ['2', '乙中心', '2025-1-1'],
      ],
    )
    expect(found.map(({ as }) => [as?.name, as?.kind, as?.role])).toEqual([
      ['序号', 'number', null],
      ['机构', 'text', 'name'],
      ['开始日期', 'date', null],
    ])
    // what else each is called is told by the names beside it, whatever the column is called
    const listed = matchColumns([empty!], [], heads.slice(0, 4), rows)
    expect(listed.map(({ as }) => as?.role)).toEqual(['name', 'other-names', null, null])
    // and so it is where the file calls the names as the dictionary does
    const same = matchColumns([empty!], [], ['名称', ...heads.slice(1, 4)], rows)
    expect(same.map(({ to, as }) => to ?? as?.role)).toEqual(['a', 'other-names', null, null])
    // two letters of each name are as good, and two letters of something else are not
    const cut = matchColumns(
      [empty!],
      [],
      ['机构', '甲', '乙'],
      [
        ['澄州技术中心', '澄技', '王宁'],
        ['远江信息中心', '远信', '李文'],
        ['海湾职业中心', '海职', '陈远'],
        ['临川管理中心', '临管', '林知'],
      ],
    )
    expect(cut.map(({ as }) => as?.role)).toEqual(['name', 'other-names', null])
    let n = 0
    const after = columnsAfter([empty!], found, () => `k${String((n += 1))}`)
    expect(after.columns.map(({ name, role }) => [name, role])).toEqual([
      ['机构', 'name'],
      ['序号', null],
      ['开始日期', null],
    ])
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
    // it says what the columns are where the dictionary calls them the same
    expect(
      headOf(
        [
          ['乙', '核心'],
          ['期刊名称', '级别'],
          ['甲', '核心'],
        ],
        COLUMNS,
      ),
    ).toBe(1)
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
    expect(headOf(found!.rows, [{ name: '名称' }])).toBe(0)
  })
})

describe('what a file would do', () => {
  const rows = known.map((cells, n) => ({
    key: `r${String(n)}`,
    position: n + 1,
    revision: 1,
    cells,
  }))
  const keys = new Map([
    [0, 'n'],
    [1, 'l'],
    [2, 'u'],
  ])
  const file = [
    // the same, written otherwise
    ['《澄州护理实践》', '核心', '2027.12.31'],
    ['远江临床检验', '一般', ''],
    ['全新一本', '一般', '2028-1-1'],
    ['全新一本', '核心', '2028-1-1'],
    ['', '核心', ''],
  ]

  it('is counted row by row, and an empty cell takes nothing away', () => {
    const plan = planOf({ columns: COLUMNS, keys, known: rows, rows: file, existing: 'update' })
    expect(plan).toMatchObject({ rows: 5, nameless: 1, repeated: 1 })
    expect(plan.fresh).toHaveLength(2)
    // a name with marks around it is written down as it came
    expect(plan.changed.map(({ key, to }) => [key, to['l'], to['u']])).toEqual([
      ['r0', '核心', '2027.12.31'],
      ['r1', '一般', '2027-12-31'],
    ])
  })

  it('knows several rows of one name again in whatever order they come', () => {
    const twice = [
      { key: 'a', position: 1, revision: 1, cells: { n: '甲', l: '核心' } },
      { key: 'b', position: 2, revision: 1, cells: { n: '甲', l: '一般' } },
    ]
    const swapped = [
      ['甲', '一般'],
      ['甲', '核心'],
      ['甲', '核心'],
    ]
    const plan = planOf({ columns: COLUMNS, keys, known: twice, rows: swapped, existing: 'update' })
    expect([plan.same, plan.changed.length, plan.fresh.length, plan.repeated]).toEqual([2, 0, 1, 1])
  })

  it('leaves alone what is there where that has the last word', () => {
    const plan = planOf({ columns: COLUMNS, keys, known: rows, rows: file, existing: 'keep' })
    expect([plan.changed.length, plan.same, plan.fresh.length]).toEqual([0, 2, 2])
  })
})

describe('the row somebody means', () => {
  const columns = nameColumns(COLUMNS)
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
