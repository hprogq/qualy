import { describe, expect, it } from 'vitest'
import { literal } from '@qualy/text'
import { cardIn, isCardBegun, piecesOf } from '../src/client/results.ts'
import { nextCard, shownAs } from '../src/server/cards.ts'

// What a step found, on its way into a reply.

describe('a reply with cards in it', () => {
  it('is read in its own order, each card once and on a line of its own', () => {
    expect(
      piecesOf('先看进度。\n\n[预订情况](card:1)\n\n再看：\n[成绩](card:2)\n[预订情况](card:1)'),
    ).toEqual(['先看进度。', 1, '再看：', 2])
    // in the middle of a sentence it is words, as any link that leads nowhere
    expect(piecesOf('见[预订情况](card:1)。')).toEqual(['见[预订情况](card:1)。'])
    expect(piecesOf('')).toEqual([])
  })

  it('knows one that is still being written from a sentence that begins with a bracket', () => {
    for (const begun of [
      '[',
      '[预订',
      '[预订情况]',
      '[预订情况](',
      '[预订情况](car',
      '[预订情况](card:1',
    ])
      expect(isCardBegun(begun), begun).toBe(true)
    for (const words of ['[预订情况](page:a', '[预订] 进度', '预订'])
      expect(isCardBegun(words), words).toBe(false)
    expect(cardIn('[预订情况](card:12)')).toBe(12)
  })
})

describe('what is shown of a result', () => {
  const things = (many: number, total?: number) => ({
    title: literal('会议室'),
    blocks: [
      {
        kind: 'things' as const,
        items: Array.from({ length: many }, (_, at) => ({ name: `第 ${String(at + 1)} 间` })),
        ...(total === undefined ? {} : { total }),
      },
    ],
  })
  const blockOf = (many: number, total?: number) =>
    shownAs(1, things(many, total), 'zh-CN').blocks[0]!

  it('is the first few, and how many there are where that is more', () => {
    expect(blockOf(3)).toMatchObject({ items: { length: 3 }, total: null })
    expect(blockOf(20)).toMatchObject({ items: { length: 8 }, total: 20 })
    expect(blockOf(5, 41)).toMatchObject({ items: { length: 5 }, total: 41 })
  })

  it('is numbered on from the last there was', () => {
    expect(nextCard([])).toBe(1)
    expect(nextCard([{ artifact: { card: 4 } }, { artifact: null }])).toBe(5)
  })
})
