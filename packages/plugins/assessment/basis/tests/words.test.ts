import { describe, expect, it } from 'vitest'
import { excerptOf, stretchesOf, wordsOf } from '../src/search/words.ts'

// Words that are looked for: what they are out of what somebody typed, where
// they stand, and what is shown of a long text that has them.

describe('words that are looked for', () => {
  it('are what stands between spaces, each of them once', () => {
    expect(wordsOf('  寝室　平均分 寝室 ')).toEqual(['寝室', '平均分'])
    expect(wordsOf('')).toEqual([])
    expect(wordsOf(undefined)).toEqual([])
    expect(wordsOf(Array.from({ length: 40 }, (_, n) => `w${String(n)}`).join(' '))).toHaveLength(
      10,
    )
  })

  it('are found wherever they stand, in capitals or not', () => {
    const text = 'ACM 竞赛与 acm-icpc，寝室寝室'
    expect(stretchesOf(text, ['acm', '寝室']).map(({ from, to }) => text.slice(from, to))).toEqual([
      'ACM',
      'acm',
      // two that touch are one
      '寝室寝室',
    ])
    expect(stretchesOf(text, [])).toEqual([])
  })

  it('keep their places behind letters that are longer in small', () => {
    const text = 'İİİ 寝室'
    expect(stretchesOf(text, ['寝室'])).toEqual([{ from: 4, to: 6 }])
  })

  it('are shown with a little of what stands before them', () => {
    const long = `${'说明'.repeat(60)}寝室检查按周进行。`
    expect(excerptOf(long, ['寝室'])).toBe(`…${'说明'.repeat(9)}寝室检查按周进行。`)
    expect(excerptOf('| 项目 | 分值 |\n| 寝室 | 2 |', ['寝室'])).toBe('项目 分值 寝室 2')
    expect(excerptOf('一'.repeat(300), ['二'], 10)).toBe(`${'一'.repeat(10)}…`)
  })
})
