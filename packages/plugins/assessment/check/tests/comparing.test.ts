import { describe, expect, it } from 'vitest'
import {
  DECIMAL_FORMAT,
  ENUM_LABELS,
  IN_MATERIAL_RANGE,
  MAX_SCALE,
  type AtomicSchema,
} from '@qualy/value-schema'
import type { FieldAnswer, PersonAnswer } from '../src/server/answers.ts'
import type { Asked } from '../src/server/claim-words.ts'
import { comparedTo, datesOf, sameDay, sameNumber } from '../src/server/compare.ts'
import { bare, distance, isHanName, standsIn } from '../src/server/letters.ts'
import { partAround } from '../src/server/names.ts'
import { lineOf, linesIn, placedBy } from '../src/server/pages.ts'
import { named, type Sheet, written } from '../src/server/sheets.ts'
import { placeWithin, spotsOf } from '../src/server/spots.ts'
import { partlyHidden, subjectFound } from '../src/server/subject.ts'

// What the program makes of an answer: everything that can be worked out,
// and nothing where that is not enough.

const sheet = (lines: readonly string[], over: Partial<Sheet> = {}): Sheet => ({
  attachmentId: 'file-1',
  file: 1,
  page: 1,
  pages: 1,
  clear: 'all',
  lines: lines.map((text, n) => ({ text, place: [100, 100 + 50 * n, 900, 130 + 50 * n] })),
  marks: [],
  picture: null,
  ...over,
})

const text: AtomicSchema = { type: 'string' }
const date: AtomicSchema = { type: 'string', format: 'date' }
const inRange: AtomicSchema = { type: 'string', format: 'date', [IN_MATERIAL_RANGE]: true }
const decimal: AtomicSchema = { type: 'string', format: DECIMAL_FORMAT, [MAX_SCALE]: 1 }
const integer: AtomicSchema = { type: 'integer', minimum: 0, maximum: 9999 }
const truth: AtomicSchema = { type: 'boolean' }
const level: AtomicSchema = {
  type: 'string',
  enum: ['l1', 'l2'],
  [ENUM_LABELS]: { l1: '一级', l2: '二级' },
}

const asked = (schema: AtomicSchema, value: unknown, settled = false): Asked => ({
  key: 'f1',
  schema,
  field: { id: 'x', key: 'x', schema, value },
  determination: settled ? { id: 'd-x', schema, from: 'x' } : null,
})
const answer = (over: Partial<FieldAnswer>): FieldAnswer => ({ key: 'f1', ...over })

const MATERIAL = [
  '叉车操作培训合格证明',
  '2025年3月8日 理论 3.5 学时',
  '2025年3月9日 实操 4 学时',
  '2025年3月10日 考核 2 学时',
  '编号 HT-2025-0107',
]
const held = (sheets = [sheet(MATERIAL)]) => ({
  sheets,
  range: { start: '2025-01-01', end: '2026-01-01' },
  rules: [
    { name: 'B1', basis: null, text: '' },
    {
      name: 'R1',
      basis: {
        id: 'point-1',
        kind: 'method' as const,
        scope: 'question' as const,
        name: null,
        source: null,
        text: '',
        version: '1',
      },
      text: '',
    },
  ],
})
const says = (schema: AtomicSchema, value: unknown, over: Partial<FieldAnswer>, sheets?: Sheet[]) =>
  comparedTo(asked(schema, value), answer(over), held(sheets)).field

describe('what the material says beside what was filed', () => {
  it('is the same for the same words, however they are set', () => {
    expect(
      says(text, '叉车操作培训', { value: '叉车 操作培训', read: '叉车操作培训' }),
    ).toMatchObject({
      says: 'same',
      found: null,
    })
    // another way to say it is the model's to know, and shown
    expect(
      says(text, '叉车培训', { value: '叉车操作培训', read: '叉车操作培训', agrees: 'yes' }),
    ).toMatchObject({ says: 'same', found: '叉车操作培训' })
    expect(
      says(text, '焊工培训', { value: '叉车操作培训', read: '叉车操作培训', agrees: 'no' }),
    ).toMatchObject({ says: 'differs', found: '叉车操作培训' })
    expect(
      says(text, '焊工培训', { value: '叉车操作培训', read: '叉车操作培训', agrees: 'unclear' }),
    ).toMatchObject({ says: 'unsaid' })
  })

  it('takes a number of something figure by figure, whatever it is said to mean', () => {
    const near = { value: 'HT-2025-0107', read: 'HT-2025-0107', agrees: 'yes' }
    expect(says(text, 'ht 2025 0107', near)).toMatchObject({ says: 'same' })
    expect(says(text, 'HT-2025-0170', near)).toMatchObject({ says: 'differs' })
  })

  it('compares dates as far as they are written', () => {
    expect(sameDay('2025-03', '2025-03-08')).toBe(true)
    expect(sameDay('2025', '2024-03-08')).toBe(false)
    expect(sameDay('2025-3-8', '2025-03-08')).toBe(true)
    expect(sameDay('2025年3月8日', '2025-03-08')).toBe(true)
    expect(sameDay('2025-03-08/2025-03-10', '2025-03-09')).toBe(true)
    expect(sameDay('2025-03-08/2025-03-10', '2025-03-11')).toBe(false)
    expect(sameDay('去年春天', '2025-03-11')).toBeNull()
    expect(datesOf('2025.03')).toEqual(['2025-03', '2025-03'])
    expect(says(date, '2025-03-08', { value: '2025-03-08', read: '2025年3月8日' })).toMatchObject({
      says: 'same',
    })
    expect(says(date, '2025-03-08', { value: 'spring', read: '2025年3月8日' })).toMatchObject({
      says: 'unsaid',
    })
  })

  it('says of a date that has to be of the time of the round when it is not', () => {
    const [late] = [
      comparedTo(
        asked(inRange, '2025-03-08'),
        answer({ value: '2024-12-30', read: '2024年12月30日' }),
        held([sheet(['2024年12月30日'])]),
      ).field,
    ]
    expect(late).toMatchObject({ says: 'differs', note: { _tag: 'outOfRange' } })
    // a year that has some of it is not outside
    expect(
      comparedTo(
        asked(inRange, '2025-03-08'),
        answer({ value: '2025', read: '2025' }),
        held([sheet(['2025'])]),
      ).field,
    ).toMatchObject({ says: 'same', note: null })
  })

  it('adds up by itself, and holds a number to how exactly it was filed', () => {
    const read = '3.5 学时、4 学时、2 学时'
    // no value is no answer, and a list of what makes one up is
    expect(says(decimal, '9.5', { value: null, read })).toMatchObject({
      says: 'unsaid',
      found: null,
    })
    expect(says(decimal, '9.5', { value: null, add: [3.5, '4', '2'], read })).toMatchObject({
      says: 'same',
    })
    const sum = comparedTo(
      asked(decimal, '9.5', true),
      answer({ value: 99, add: [3.5, '4', '2'], read, rules: ['R1', 'B1', 'X9'] }),
      held(),
    )
    expect(sum.field).toMatchObject({
      says: 'same',
      note: { _tag: 'sum', parts: ['3.5', '4', '2'], total: '9.5' },
    })
    expect(sum.value).toMatchObject({ value: '9.5', basisIds: ['point-1', 'rule'] })
    expect(sameNumber(3.3333, '3.33')).toBe(true)
    expect(sameNumber(99.8, '100')).toBe(false)
    expect(sameNumber(2024, 2025)).toBe(false)
    expect(sameNumber(1200, '1,200')).toBe(true)
  })

  it('knows an option by what it is called, and yes from no', () => {
    const read = '叉车操作培训合格证明'
    expect(says(level, 'l1', { value: '一级', read })).toMatchObject({ says: 'same' })
    expect(says(level, 'l1', { value: '二级', read })).toMatchObject({
      says: 'differs',
      found: '二级',
    })
    expect(says(level, 'l1', { value: '特级', read })).toMatchObject({ says: 'unsaid' })
    expect(says(truth, true, { value: 'yes', read })).toMatchObject({ says: 'same' })
    expect(says(truth, true, { value: false, read })).toMatchObject({ says: 'differs' })
  })

  it('believes nothing that is not there, and holds nobody to what cannot be read', () => {
    expect(
      says(text, '叉车操作培训', { value: '焊接技能竞赛', read: '焊接技能竞赛', agrees: 'no' }),
    ).toMatchObject({ says: 'unsaid', note: { _tag: 'unverified' } })
    expect(
      says(text, '焊工培训', { value: '叉车操作培训', read: '叉车操作培训', agrees: 'no' }, [
        sheet(MATERIAL, { clear: 'part' }),
      ]),
    ).toMatchObject({ says: 'unsaid', found: '叉车操作培训', note: { _tag: 'hardToRead' } })
  })

  it('does not call it a mismatch where what was filed is there word for word', () => {
    const other = { value: '合格证明', read: '合格证明', agrees: 'no' }
    expect(says(text, '叉车操作培训', other)).toMatchObject({
      says: 'unsaid',
      note: { _tag: 'alsoThere' },
    })
    // a few letters turn up anywhere
    expect(says(text, '叉车', other)).toMatchObject({ says: 'differs' })
  })

  it('takes a value that follows from a rule, and shows no place for it', () => {
    const rules = [{ name: 'R1', basis: null, text: '以班组名义参加的，每人计 0.2 学时。' }]
    expect(
      comparedTo(
        asked(decimal, '0.2'),
        answer({ value: 0.2, read: '每人计 0.2 学时', lines: ['R1'] }),
        { ...held(), rules },
      ).field,
    ).toMatchObject({ says: 'same', at: [] })
  })

  it('has nothing to say of what was not filed, and may still propose it', () => {
    const { field, value } = comparedTo(
      asked(integer, undefined, true),
      answer({ value: '共 4 学时', read: '4 学时' }),
      held(),
    )
    expect(field).toBeNull()
    expect(value).toMatchObject({ determinationId: 'd-x', value: 4 })
    // a value the reviewer's own form would refuse is not offered
    expect(
      comparedTo(asked(integer, 1, true), answer({ value: 3.5, read: '3.5 学时' }), held()).value,
    ).toBeNull()
  })
})

describe('whose it is', () => {
  const LUO = { name: '罗禾', businessNo: 'H02317' }
  const found = (
    person: Partial<PersonAnswer> & Pick<PersonAnswer, 'relation'>,
    over: Partial<Parameters<typeof subjectFound>[0]> = {},
  ) =>
    subjectFound({
      person,
      clues: [],
      subject: LUO,
      sheets: [sheet(['姓名 羅禾', '工号 H02317', '张三'])],
      looked: [],
      ...over,
    })

  it('is theirs by name, by number, in another alphabet or through a unit of theirs', () => {
    expect(found({ relation: 'same', written: '羅禾', lines: ['1-1'] })).toMatchObject({
      says: 'same',
      found: null,
      at: [{ page: 1, words: '姓名 羅禾' }],
    })
    expect(found({ relation: 'same', written: 'Luo He' })).toMatchObject({
      says: 'same',
      found: 'Luo He',
    })
    expect(
      found(
        { relation: 'absent' },
        { clues: [{ kind: '工号', written: 'H02317', lines: ['1-2'] }] },
      ),
    ).toMatchObject({
      says: 'same',
      note: { _tag: 'numberOnly', number: 'H02317' },
      at: [{ words: '工号 H02317' }],
    })
    expect(found({ relation: 'unit', written: '装配二班' })).toMatchObject({
      says: 'same',
      note: { _tag: 'unit', unit: '装配二班' },
    })
  })

  it('is somebody else’s where another name stands, though never on a page nobody can read', () => {
    expect(
      found({ relation: 'other', written: '张三' }, { sheets: [sheet(['张三'])] }),
    ).toMatchObject({ says: 'differs', found: '张三' })
    expect(found({ relation: 'other', written: '张三', as: '评审人' })).toMatchObject({
      says: 'differs',
      note: { _tag: 'role', role: '评审人' },
    })
    // of many none is them
    expect(
      found({ relation: 'absent', several: true }, { sheets: [sheet(['张三', '李四'])] }),
    ).toMatchObject({ says: 'differs', note: { _tag: 'unlisted' } })
    expect(
      found(
        { relation: 'other', written: '张三' },
        { sheets: [sheet(['张三'], { clear: 'part' })] },
      ),
    ).toMatchObject({ says: 'unsaid', note: { _tag: 'hardToRead' } })
  })

  it('stays open where a model and the letters disagree', () => {
    // one letter off is another name, whatever a model thinks of it
    expect(found({ relation: 'same', written: '罗和' })).toMatchObject({
      says: 'unsaid',
      note: { _tag: 'nearly' },
    })
    // their name is on it, and a model that says it is not about them did not see it
    expect(found({ relation: 'absent', several: true })).toMatchObject({
      says: 'unsaid',
      note: { _tag: 'elsewhere' },
    })
    expect(found({ relation: 'other', written: '张三' })).toMatchObject({
      says: 'unsaid',
      note: { _tag: 'elsewhere' },
    })
    // unless it was looked at again, and nobody read theirs
    expect(
      found({ relation: 'same', written: '罗和' }, { looked: [{ read: '罗和', reads: 'none' }] }),
    ).toMatchObject({ says: 'differs' })
    // of two who looked again only one read it
    expect(
      found({ relation: 'same', written: '罗禾' }, { looked: [{ read: '罗和', reads: 'some' }] }),
    ).toMatchObject({ says: 'unsaid', found: '罗和', note: { _tag: 'nearly', name: '罗禾' } })
    expect(
      found({ relation: 'same', written: '罗禾' }, { looked: [{ read: '罗和', reads: 'all' }] }),
    ).toMatchObject({ says: 'same' })
    // covered on purpose is no misreading
    expect(found({ relation: 'same', written: '罗*' })).toMatchObject({
      says: 'same',
      found: '罗*',
    })
  })

  it('shows of a number this product does not keep only how it begins and ends', () => {
    expect(partlyHidden('210204199001017516')).toBe('2102…7516')
    expect(partlyHidden('wx_lh')).toBe('wx_lh')
    expect(
      found(
        { relation: 'absent' },
        { clues: [{ kind: '证件号码', written: '210204199001017516' }] },
      ),
    ).toMatchObject({
      says: 'unsaid',
      note: { _tag: 'clueOnly', kind: '证件号码', written: '2102…7516' },
    })
    expect(found({ relation: 'absent' })).toMatchObject({
      says: 'unsaid',
      note: { _tag: 'nobody' },
    })
  })
})

describe('letters', () => {
  it('are the same in either writing, at any width', () => {
    expect(bare('羅 禾（Ｈ０２３１７）')).toBe('罗禾h02317')
    expect(isHanName('羅禾')).toBe(true)
    expect(isHanName('Luo He')).toBe(false)
    expect(distance('罗禾', '罗和')).toBe(1)
  })

  it('stand in a text part by part, with a little left out', () => {
    const all = '叉车操作培训合格证明\n2025年3月8日'
    expect(standsIn(all, '叉车操作培训；2025年3月8日')).toBe(true)
    expect(standsIn(all, '叉车操作培训证明（复印件）')).toBe(true)
    expect(standsIn(all, '焊接技能竞赛')).toBe(false)
    // a page without any words can hold nobody to them
    expect(standsIn('', '焊接技能竞赛')).toBe(true)
  })
})

describe('lines and their places', () => {
  it('are taken from an answer however it is written down', () => {
    expect(lineOf('120,85,880,140 第一行 2025')).toEqual({
      text: '第一行 2025',
      place: [120, 85, 880, 140],
    })
    expect(lineOf('第一行')).toEqual({ text: '第一行', place: null })
    // pixels instead of thousandths say nothing about where
    expect(lineOf('120,85,1880,2140 第一行').place).toBeNull()
    // or under names nobody asked for, in either order, whole or broken off
    const line = { text: '甲', place: [10, 20, 300, 40] }
    for (const said of [
      '{"lines":[{"bbox_2d":[10,20,300,40],"text":"甲"},{"bbox_2d":[10,60,300,80],"text":"乙"}]}',
      '[{"lines":"甲","pos":[10,20,300,40],"text":"甲"},{"pos":[10,60,300,80],"text":"乙"}]',
      '[{"lines":["10,20,300,40"],"text":"甲"},{"lines":["10,60,300,80"],"text":"乙"}]',
      '[{"lines":["10,20,300,40 甲"},{"text":"乙","位置":[10,60,300,80]},{"text":"丙","位',
    ]) {
      expect(linesIn(said)).toEqual([line, { text: '乙', place: [10, 60, 300, 80] }])
    }
    // one that broke off in the middle still has its lines
    expect(linesIn('{"lines":["10,20,300,40 甲","10,60,300,80 乙 \\"丙\\"","10,1')).toEqual([
      { text: '甲', place: [10, 20, 300, 40] },
      { text: '乙 "丙"', place: [10, 60, 300, 80] },
    ])
  })

  it('are found again in what somebody else copied', () => {
    const lines = [
      { text: '序号 | 姓名 | 学时', place: null },
      { text: '1 | 罗禾 | 9.5', place: null },
      { text: '盖章有效', place: null },
    ]
    const located = [
      { text: '1 | 罗禾 | 9.5', place: [10, 60, 900, 80] as const },
      { text: '序号|姓名|学 时', place: [10, 20, 900, 40] as const },
    ]
    expect(placedBy(lines, located).map(({ place }) => place)).toEqual([
      [10, 20, 900, 40],
      [10, 60, 900, 80],
      null,
    ])
  })

  it('have names an answer can use, and the words where it names the wrong ones', () => {
    const sheets = [sheet(['甲乙', '丙丁']), sheet(['戊己'], { page: 2, pages: 2 })]
    expect(named(sheets, ['2-1', '1-9', '？']).map(({ line }) => line.text)).toEqual(['戊己'])
    const other = [sheet(['甲乙', '丙丁']), sheet(['完成日期 戊己'], { page: 2, pages: 2 })]
    expect(spotsOf(other, ['1-1'], '完成日期')).toMatchObject([{ page: 2 }])
    expect(spotsOf(other, ['1-1'], '完成')).toMatchObject([{ page: 1 }])
    expect(spotsOf(sheets, ['1-1'], '')).toMatchObject([{ page: 1, words: '甲乙' }])
    expect(written(sheets)).toContain('### 材料 2（文件 1 的第 2 页）\n2-1 戊己')
    // long numbers are spelled out, for whoever counts at a glance
    expect(written([sheet(['证号 210204199001017516'])])).toContain('210204199001017516＝1:2 2:1')
  })

  it('are as narrow as the words they are about', () => {
    const line = { text: '完成叉车操作培训，成绩合格', place: [100, 300, 620, 340] as const }
    // twelve letters of one width and a comma, 40 each
    expect(placeWithin(line, ['叉车操作培训'])).toEqual([180, 300, 420, 340])
    expect(placeWithin(line, ['焊接', '成绩'])).toEqual([460, 300, 540, 340])
    // letters of an alphabet take about half as much room
    const mixed = { text: '编号 AB12 有效', place: [0, 0, 600, 20] as const }
    const [l, , r] = placeWithin(mixed, ['ab12'])!
    expect(l).toBeGreaterThan(180)
    expect(r).toBeLessThan(420)
    // most of a line is the line, and of a table it is the row
    expect(placeWithin(line, ['完成叉车操作培训成绩合格'])).toEqual(line.place)
    const row = { text: '1 | 罗禾 | 9.5', place: line.place }
    expect(placeWithin(row, ['罗禾'])).toEqual(line.place)
    expect(placeWithin({ text: '罗禾', place: null }, ['罗禾'])).toBeNull()
  })

  it('are cut around a name, and not across the whole page', () => {
    expect(partAround('姓名 罗和', '罗和', [100, 200, 300, 230])).toEqual([85, 179, 315, 251])
    const [left, , right] = partAround('1 | 张三 | 罗和 | 9.5 | 合格', '罗和', [0, 200, 1000, 220])
    expect(right - left).toBeCloseTo(380)
    expect(left).toBeGreaterThan(100)
  })
})
