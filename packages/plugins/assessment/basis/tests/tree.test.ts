import { describe, expect, it } from 'vitest'
import {
  aboveOf,
  allOver,
  endOf,
  headsOthers,
  isTop,
  overOf,
  readOut,
  settled,
  wholeOf,
} from '../src/charters/tree.ts'

// What stands under what, by nothing but how far in each of them stands.

type Kind = 'section' | 'clause'
const row = (depth: number, label: string, body = '', kind: Kind = 'clause', topic = '') => ({
  depth,
  label,
  body,
  kind,
  topic,
})
const RULES = [
  row(0, '第一章', '', 'section', '计分'),
  row(1, '第四条', '品德部分：'),
  row(2, '（三）', '加扣分细则：'),
  row(3, '（1）', '献血加 1 分。'),
  row(3, '（2）', '旷课扣 1 分。\n累计扣分。'),
  row(1, '第五条', '| 级别 | 分值 |\n| --- | --- |\n| 省级 | 2 |'),
]

describe('what stands under a clause', () => {
  it('is what follows it further in than itself', () => {
    expect(RULES.map((_, at) => endOf(RULES, at))).toEqual([6, 5, 5, 4, 5, 6])
    expect(RULES.map((_, at) => overOf(RULES, at))).toEqual([null, 0, 1, 2, 2, 0])
    expect(allOver(RULES, 3).map(({ label }) => label)).toEqual(['第一章', '第四条', '（三）'])
    expect(RULES.flatMap((one, at) => (isTop(RULES, at) ? [one.label] : []))).toEqual([
      '第四条',
      '第五条',
    ])
  })

  it('is part of what it says, and what it stands under is not', () => {
    expect(wholeOf(RULES, 1)).toBe(
      '品德部分：\n（三）加扣分细则：\n（1）献血加 1 分。\n（2）旷课扣 1 分。\n累计扣分。',
    )
    expect(wholeOf(RULES, 3)).toBe('献血加 1 分。')
    expect(aboveOf(RULES, 3)).toBe('品德部分：\n加扣分细则：')
    expect(aboveOf(RULES, 1)).toBe('')
    // a table begins on a line of its own, whatever number stands over it
    expect(readOut(RULES[5]!)).toMatch(/^第五条\n\| 级别/u)
    expect(readOut(row(0, 'Article 2', 'Hours count.'))).toBe('Article 2 Hours count.')
  })

  it('is headed by words that only name it', () => {
    expect(RULES.map((_, at) => headsOthers(RULES, at))).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
    ])
    // a sentence that opens a list says something itself
    const listed = [row(0, '第二条', '有下列情形之一的，不予认定：'), row(1, '（一）', '迟交的；')]
    expect(headsOthers(listed, 0)).toBe(false)
  })
})

describe('clauses that were moved', () => {
  it('stand no further in than right under what they are in', () => {
    const depths = (given: readonly number[]) =>
      settled(given.map((depth) => row(depth, ''))).map(({ depth }) => depth)
    // what stood under one that is gone stands where that one stood
    expect(depths([0, 2, 3, 2])).toEqual([0, 1, 2, 1])
    expect(depths([2, 3, 1, 4])).toEqual([0, 1, 0, 1])
    expect(depths([0, 1, 2, 1, 0])).toEqual([0, 1, 2, 1, 0])
  })

  it('are no sections any more once they stand in a clause', () => {
    const moved = settled([
      row(0, '第一条', '总则如下：'),
      row(1, '第二章', '', 'section', '细则'),
      row(2, '一、', '', 'section', '认定'),
      row(0, '第三章', '', 'section', '附则'),
    ])
    expect(moved.map(({ kind }) => kind)).toEqual(['clause', 'clause', 'clause', 'section'])
  })
})
