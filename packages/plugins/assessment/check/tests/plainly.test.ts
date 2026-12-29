import { describe, expect, it } from 'vitest'
import type { BasisText } from '@qualy/plugin-assessment/plugin'
import { rulesOf } from '../src/server/claim-words.ts'
import { calledIn, plainly } from '../src/server/plainly.ts'
import type { Sheet } from '../src/server/sheets.ts'

// The short names a question goes out with, where a model wrote them into a
// sentence somebody is to read.

const text = (over: Partial<BasisText>): BasisText => ({
  id: 'one',
  kind: 'condition',
  scope: 'question',
  name: null,
  source: null,
  text: '证明须盖有印章。',
  version: '1',
  ...over,
})
const rules = rulesOf('按培训证明上的学时计分。', [
  text({}),
  text({ scope: 'round' }),
  text({ kind: 'clause', name: '第三条', source: '培训管理办法', text: '每次不少于 2 小时。' }),
  text({ kind: 'entry', source: '培训目录', text: '名称: 叉车操作培训; 级别: 甲类' }),
])
const sheet = (...lines: readonly string[]) =>
  ({ lines: lines.map((line) => ({ text: line, place: null })) }) as unknown as Sheet

describe('a sentence with the names of a question in it', () => {
  it('says what they stand for', () => {
    const called = calledIn(rules, [sheet('培训证明')])
    expect(plainly('证书赛事与L1名称相近，无法确认', called)).toBe(
      '证书赛事与“叉车操作培训”名称相近，无法确认',
    )
    expect(plainly('不符合 R1 和 C1 的要求', called)).toBe('不符合审核要点和第三条的要求')
    expect(plainly('B1、T1 均未提及', called)).toBe('评分依据、审核要点均未提及')
  })

  it('leaves alone what only looks like one, and what the material itself says', () => {
    const called = calledIn(rules, [sheet('准驾车型：C1')])
    for (const words of ['持有C1驾驶证', '编号 A-L1-07', '第 R12 号', 'HSK1 级'])
      expect(plainly(words, called)).toBe(words)
  })
})
