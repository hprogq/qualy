import { describe, expect, it } from 'vitest'
import { clausesOf } from '../src/charters/clauses.ts'
import { partsOf, sourceOf } from '../src/charters/source.ts'
import { cut } from '../src/server/structure/blocks.ts'
import type { SourceLine } from '../src/server/structure/lines.ts'

// The pieces of a file put together as what an institution refers to.

const flow = (text: string): SourceLine[] =>
  text
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, n) => ({ id: `1-${String(n + 1)}`, page: 1, text: line, place: null }))

const said = (text: string) => {
  const lines = flow(text)
  const { clauses, left } = clausesOf(cut(lines))
  const held = [...clauses, ...left].flatMap((one) => one.lines)
  // every line is in one of them or among what was left out, and none in two
  expect(held.toSorted()).toEqual(lines.map(({ id }) => id).toSorted())
  return {
    left,
    clauses: clauses.map(({ kind, depth, label, topic, body }) =>
      kind === 'section' ? `${'  '.repeat(depth)}# ${label} ${topic}` : [label, topic, body],
    ),
  }
}

describe('the clauses of a file', () => {
  it('are its articles, each with its items, under the chapters they stand in', () => {
    const { clauses, left } = said(`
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
      '# 第一章 总则',
      ['第一条', '', '为保障仓库安全，制定本办法。'],
      '# 第二章 作业',
      [
        '第二条',
        '',
        '叉车作业须符合下列要求：\n（一）持有效证件；\n1．红色为安全员；\n（二）佩戴安全帽。',
      ],
      ['第三条', '作业时限', '每日二十时以前结束。'],
      ['第四条', '', '违反第二条的，暂停作业。'],
    ])
    expect(left).toEqual([{ lines: ['1-1'], why: 'title' }])
  })

  it('are what says something, where no number goes on through all of it', () => {
    const { clauses } = said(`
      一、报名
      1.填写申请表，并由所在科室盖章。
      2.三月底以前提交。
      二、审核
      1.科室初审，五个工作日内完成。
      三、说明
      本方案由医务处解释。
    `)
    expect(clauses).toEqual([
      '# 一、 报名',
      ['1.', '', '填写申请表，并由所在科室盖章。'],
      ['2.', '', '三月底以前提交。'],
      '# 二、 审核',
      ['1.', '', '科室初审，五个工作日内完成。'],
      ['三、', '说明', '本方案由医务处解释。'],
    ])
  })

  it('are articles in any language, with what they are about', () => {
    const { clauses } = said(`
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
      ['Article 1', 'Scope', 'This policy covers all volunteers.'],
      [
        'Article 2',
        'Hours',
        'Hours are counted as follows:\n(a) events of a day count as 6 hours;\n(b) training counts in full.',
      ],
      ['Article 3', 'Records', 'A record is kept for each volunteer.'],
      ['Article 4', 'Changes', 'The board may change this policy.'],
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

  it('are the paragraphs of an article that only names them, and an article where it says them', () => {
    const { clauses } = said(`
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
    `)
    expect(clauses.map((one) => (Array.isArray(one) ? one.slice(0, 2) : one))).toEqual([
      '# § 1 Name und Sitz',
      ['(1)', ''],
      ['(2)', ''],
      '# § 2 Zweck, Gemeinnützigkeit',
      ['(1)', ''],
      ['(2)', ''],
      ['§ 3', 'Organe'],
      ['§ 4', ''],
      ['§ 5', 'Auflösung'],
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
    expect(clauses.every((one) => Array.isArray(one) && one[0] === '')).toBe(true)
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
