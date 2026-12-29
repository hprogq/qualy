import { describe, expect, it } from 'vitest'
import { clausesOf } from '../src/charters/clauses.ts'
import { partsOf, sourceOf } from '../src/charters/source.ts'
import { isTop, readOut, wholeOf } from '../src/charters/tree.ts'
import { cut } from '../src/structure/blocks.ts'
import type { SourceLine } from '../src/structure/lines.ts'

// The pieces of a file put together as what an institution refers to.

const flow = (text: string): SourceLine[] =>
  text
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, n) => ({ id: `1-${String(n + 1)}`, page: 1, text: line, place: null }))

/** each as it stands under the others: a heading by its strokes, and what a clause says it is about in angles */
const said = (text: string) => {
  const lines = flow(text)
  const { clauses, left, name } = clausesOf(cut(lines))
  const held = [...clauses, ...left].flatMap((one) => one.lines)
  // every line is in one of them or among what was left out, and none in two
  expect(held.toSorted()).toEqual(lines.map(({ id }) => id).toSorted())
  return {
    name,
    left: left.map(({ why, lines: own }) => [why, ...own]),
    clauses: clauses.map(
      ({ kind, depth, label, topic, body }) =>
        '  '.repeat(depth) +
        [kind === 'section' ? '#' : '', label, topic === '' ? '' : `<${topic}>`, body]
          .filter((one) => one !== '')
          .join(' '),
    ),
    /** the articles, and all that each of them says */
    tops: clauses.flatMap((clause, at) =>
      isTop(clauses, at) ? [`${clause.label} ${wholeOf(clauses, at)}`.trim()] : [],
    ),
  }
}

describe('the clauses of a file', () => {
  it('are its articles under the chapters they stand in, and every line that has a number under those', () => {
    const { clauses, left, tops } = said(`
      仓库安全管理办法
      第一章　总则
      第一条　为保障仓库安全，制定本办法。
      第二章　作业
      第二条　叉车作业须符合下列要求：
      （一）持有效证件；
      1．红色为安全员；
      （二）佩戴安全帽。
      第三条　作业时限
      每日二十时以前结束。
      第四条　违反第二条的，暂停作业。
    `)
    expect(clauses).toEqual([
      '# 第一章 <总则>',
      '  第一条 为保障仓库安全，制定本办法。',
      '# 第二章 <作业>',
      '  第二条 叉车作业须符合下列要求：',
      // one number alone begins no list
      '    （一） 持有效证件；\n1．红色为安全员；',
      '    （二） 佩戴安全帽。',
      '  第三条 <作业时限> 每日二十时以前结束。',
      '  第四条 违反第二条的，暂停作业。',
    ])
    expect(left).toEqual([['title', '1-1']])
    // whoever refers to an article has all of it, as it stands in the file
    expect(tops[1]).toBe(
      '第二条 叉车作业须符合下列要求：\n（一）持有效证件；\n1．红色为安全员；\n（二）佩戴安全帽。',
    )
  })

  it('are what says something, where no number goes on through all of it', () => {
    expect(
      said(`
      一、报名
      1.填写申请表，并由所在科室盖章。
      2.三月底以前提交。
      二、审核
      1.科室初审，五个工作日内完成。
      三、说明
      本方案由医务处解释。
    `).clauses,
    ).toEqual([
      '# 一、 <报名>',
      '  1. 填写申请表，并由所在科室盖章。',
      '  2. 三月底以前提交。',
      '# 二、 <审核>',
      '  1. 科室初审，五个工作日内完成。',
      '三、 <说明> 本方案由医务处解释。',
    ])
  })

  it('are articles in any language, with what they are about', () => {
    const { clauses, tops } = said(`
      Article 1 Scope
      This policy covers all volunteers.
      Article 2 Hours
      Hours are counted as follows:
      (a) events of a day count as 6 hours;
      (b) training counts in full.
      Article 3 Records
      A record is kept for each volunteer.
      Article 4 Changes
      The board may change this policy.
    `)
    expect(clauses).toEqual([
      'Article 1 <Scope> This policy covers all volunteers.',
      'Article 2 <Hours> Hours are counted as follows:',
      '  (a) events of a day count as 6 hours;',
      '  (b) training counts in full.',
      'Article 3 <Records> A record is kept for each volunteer.',
      'Article 4 <Changes> The board may change this policy.',
    ])
    expect(tops[1]).toBe(
      'Article 2 Hours are counted as follows:\n(a) events of a day count as 6 hours;\n(b) training counts in full.',
    )
  })

  it('keep their paragraphs together, and what comes after a list apart from it', () => {
    expect(
      said(`
      第一条　申请人应当在三月底以前提交材料。
      逾期提交的，不予受理。
      第二条　有下列情形之一的，不予认定：
      （一）材料不全的；
      （二）弄虚作假的。
      前款第二项的情形，由纪检部门处理。
      第三条　本办法由人事处负责解释。
      第四条　本办法自发布之日起施行。
    `).clauses,
    ).toEqual([
      '第一条 申请人应当在三月底以前提交材料。\n逾期提交的，不予受理。',
      '第二条 有下列情形之一的，不予认定：',
      '  （一） 材料不全的；',
      '  （二） 弄虚作假的。\n前款第二项的情形，由纪检部门处理。',
      '第三条 本办法由人事处负责解释。',
      '第四条 本办法自发布之日起施行。',
    ])
  })

  it('have the tables they speak of, and are told apart from what is only talk', () => {
    const { clauses } = clausesOf(
      cut([
        { id: '1-1', page: 1, text: '积分按下表计算：', place: null },
        { id: '1-2', page: 1, text: '级别 分值', cells: ['级别', '分值'], place: null },
        { id: '1-3', page: 1, text: '一级|特级 3', cells: ['一级|特级', '3\n上限'], place: null },
        { id: '1-4', page: 1, text: '未列明的不计分。', place: null },
      ]),
    )
    expect(clauses.map(({ body }) => body)).toEqual([
      '积分按下表计算：\n| 级别 | 分值 |\n| --- | --- |\n| 一级\\|特级 | 3<br>上限 |',
      '未列明的不计分。',
    ])
    expect(clauses[0]!.lines).toEqual(['1-1', '1-2', '1-3'])
  })

  it('are the numbered paragraphs of an article as well, whether it only names them or says something', () => {
    expect(
      said(`
      § 1 Name und Sitz
      (1) Der Verein führt den Namen Sportfreunde und ist im Vereinsregister eingetragen.
      (2) Der Verein hat seinen Sitz am Ort der Geschäftsstelle, die der Vorstand bestimmt.
      § 2 Zweck, Gemeinnützigkeit
      (1) Der Verein verfolgt ausschließlich gemeinnützige Zwecke im Sinne des Gesetzes.
      (2) Mittel des Vereins dürfen nur für die satzungsmäßigen Zwecke verwendet werden.
      § 3 Organe
      (1) Vorstand
      (2) Mitgliederversammlung
      § 4 Beiträge werden erhoben. Näheres regelt die Beitragsordnung.
      § 5 Auflösung
      Über die Auflösung entscheidet die Mitgliederversammlung.
    `).clauses.map((one) => one.slice(0, 34).trimEnd()),
    ).toEqual([
      '§ 1 <Name und Sitz>',
      '  (1) Der Verein führt den Namen S',
      '  (2) Der Verein hat seinen Sitz a',
      '§ 2 <Zweck, Gemeinnützigkeit>',
      '  (1) Der Verein verfolgt ausschli',
      '  (2) Mittel des Vereins dürfen nu',
      '§ 3 <Organe>',
      '  (1) Vorstand',
      '  (2) Mitgliederversammlung',
      '§ 4 Beiträge werden erhoben. Näher',
      '§ 5 <Auflösung> Über die Auflösung',
    ])
  })

  it('are what the rows of a table are about, where it is too large to be one', () => {
    const rows = [
      ['序号', '项目', '要求', '分值'],
      ...Array.from({ length: 6 }, (_, n) =>
        [1, 2].map((k) => [
          String(n + 1),
          `项目${'甲乙丙丁戊己'[n]!}`,
          `第${String(k)}项要求：${'按照规定完成并留下记录，由负责人核对。'.repeat(12)}`,
          String(k * 5),
        ]),
      ).flat(),
      Array<string>(4).fill('合计六十分，低于三十六分的不得评为先进。'),
    ]
    const lines = rows.map((cells, n): SourceLine => ({
      id: `1-${String(n + 1)}`,
      page: 1,
      text: cells.join(' '),
      cells,
      place: null,
    }))
    const { clauses } = clausesOf(cut(lines))
    expect(clauses.map(({ label, topic }) => [label, topic])).toEqual([
      ['1', '项目甲'],
      ['2', '项目乙'],
      ['3', '项目丙'],
      ['4', '项目丁'],
      ['5', '项目戊'],
      ['6', '项目己'],
      ['', ''],
    ])
    // each under the head of the table, with the rows that are its own
    expect(clauses[1]!.body.split('\n')).toHaveLength(4)
    expect(clauses[1]!.body).toContain('| 序号 | 项目 | 要求 | 分值 |')
    expect(clauses[6]!.body).toBe('合计六十分，低于三十六分的不得评为先进。')
    expect(clauses.flatMap((one) => one.lines)).toHaveLength(lines.length)
  })

  it('may be passages of something nobody numbered', () => {
    const { clauses } = said(`
      主持人：名额按人数的百分之十五来定，十个人以下的单位至少给一个。
      装备公司：我们同意，另外问一下，借调的算哪边。
      主持人：借调的算在现在干活的单位，原单位不要再报。
      协会：半天按四个小时算，全天按八个小时。
      主持人：好，那先到这里。
    `)
    expect(clauses).toHaveLength(5)
    expect(clauses.every((one) => /^\p{sc=Han}/u.test(one))).toBe(true)
  })
})

describe('a file that was sent out', () => {
  const RULES = `
      第一条　为规范培训学时管理，制定本办法。
      第二条　参加培训的，按实际时长计算学时。
      第三条　各单位应当建立培训档案。
      第四条　本办法自发布之日起施行，由人事处负责解释。
  `

  it('has the letter in front of it told from it by the name it is sent under', () => {
    const { name, clauses, left } = said(`
      关于印发《职工培训学时管理办法》的通知
      各单位：
      《职工培训学时管理办法》已经研究同意，现予印发，请遵照执行。
      人事处
      2026年3月2日
      职工培训学时管理办法
      ${RULES}
      人事处 2026年3月3日印发
    `)
    expect(name).toBe('职工培训学时管理办法')
    expect(clauses.map((one) => one.slice(0, 3))).toEqual(['第一条', '第二条', '第三条', '第四条'])
    expect(left).toEqual([
      ['title', '1-6'],
      ['letter', '1-1', '1-2', '1-3', '1-4', '1-5'],
      ['closing', '1-11'],
    ])
  })

  it('is called without the room its name is printed with', () => {
    const { name } = said(`
      关于印发《职工培训学时管理办法（试行）》的通知
      现予印发，请遵照执行。
      职工培训学时管理办 法（试行）
      ${RULES}
    `)
    expect(name).toBe('职工培训学时管理办法（试行）')
  })

  it('has what stands over its name left with the name, and is no letter for it', () => {
    const { name, left } = said(`
      附件1
      职工培训学时管理办法
      ${RULES}
    `)
    expect([name, left]).toEqual([null, [['title', '1-1', '1-2']]])
  })

  it('keeps everything where nothing says that something else begins', () => {
    // it speaks of a day in a sentence, and its first lines name nothing that comes later
    const { name, clauses, left } = said(`
      职工培训学时管理办法
      各单位：
      ${RULES}
      本办法自2026年3月2日起施行。
    `)
    expect(name).toBeNull()
    expect(left).toEqual([['title', '1-1']])
    expect(clauses[0]).toBe('各单位：')
    expect(clauses.at(-1)).toContain('2026年3月2日起施行')
  })

  it('is signed before what is appended to it, and what is appended is kept', () => {
    const { clauses, left } = said(`
      职工培训学时管理办法
      一、参加培训的，按实际时长计算学时。
      二、获奖的可以另计学时。【集体获奖的减半。】
      培训管理处
      学时认定工作小组
      2026年3月2日
      附件1：
      培训记录表由本人填写。
      人事处 王某
      2026年3月3日填写，次日交回。
    `)
    expect(left).toEqual([
      ['title', '1-1'],
      ['closing', '1-4', '1-5', '1-6'],
    ])
    expect(clauses.join('')).toContain('【集体获奖的减半。】')
    expect(clauses.join('')).toContain('次日交回')
  })

  it('keeps a day that somebody writes something under, and one of a list of them', () => {
    const { left } = said(`
      一、参加培训的，按实际时长计算学时。
      二、获奖的可以另计学时。
      王某
      2026年3月2日
      今天下午参加了培训，记两个学时。
      王某
      2026年3月3日
      今天没有培训。
    `)
    expect(left.filter(([why]) => why === 'closing')).toEqual([])
  })

  it('has who else it went to and when it was sent left out under its end', () => {
    const { left } = said(`
      职工培训学时管理办法
      ${RULES}
      抄送：机关各处室，各二级单位，
      各群众团体。
      人事处办公室 2026年3月3日印发
    `)
    expect(left).toEqual([
      ['title', '1-1'],
      ['closing', '1-6', '1-7', '1-8'],
    ])
  })
})

describe('what one clause says to whoever refers to it', () => {
  const { clauses } = clausesOf(
    cut(
      flow(`
      第一条　计分标准如下：
      （一）国家级加 3 分；
      （二）省级加 2 分。
      第二条　加分不累计。
      第三条　由办公室解释。
      第四条　自发布之日起施行。
    `),
    ),
  )

  it('is its own words with everything under it, wherever it stands', () => {
    expect(wholeOf(clauses, 0)).toBe('计分标准如下：\n（一）国家级加 3 分；\n（二）省级加 2 分。')
    expect(wholeOf(clauses, 1)).toBe('国家级加 3 分；')
    expect(readOut(clauses[2]!)).toBe('（二）省级加 2 分。')
  })
})

describe('a file without pages', () => {
  it('is its parts, with its pictures where they stood', () => {
    const { pages, pictures } = partsOf([
      { part: 1, at: 1, text: '评优方案', level: 1 },
      { part: 1, at: 2, text: '第一段\n第二段', notes: ['由办公室解释'] },
      { part: 1, at: 3, text: '', picture: 'jpeg' },
      {
        part: 2,
        at: 1,
        text: '',
        rows: [
          ['级别', '分值'],
          ['共享', '共享'],
        ],
      },
    ])
    expect(sourceOf(pages)).toEqual([
      { id: '1-1', page: 1, text: '评优方案', level: 1, place: null },
      { id: '1-2', page: 1, text: '第一段', place: null },
      { id: '1-3', page: 1, text: '第二段', place: null },
      { id: '1-4', page: 1, text: '由办公室解释', place: null },
      { id: '2-1', page: 2, text: '级别 分值', cells: ['级别', '分值'], place: null },
      { id: '2-2', page: 2, text: '共享', cells: ['共享', '共享'], place: null },
    ])
    expect(pictures).toEqual([{ part: 1, after: '1-4', picture: 'jpeg' }])
  })
})
