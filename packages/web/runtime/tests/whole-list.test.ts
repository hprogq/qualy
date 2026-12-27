import { describe, expect, it, vi } from 'vitest'
import { wholeList, type PageQuery } from '../src/data/whole-list.ts'

const pages: Record<string, { rows: number[]; nextCursor: string | null; total: number }> = {
  '': { rows: [1, 2], nextCursor: 'b', total: 5 },
  b: { rows: [3, 4], nextCursor: 'c', total: 5 },
  c: { rows: [5], nextCursor: null, total: 5 },
}

describe('a list that is read whole', () => {
  it('is every page of it in the shape of the first, with nothing left to read', async () => {
    const read = vi.fn(async ({ cursor }: PageQuery) => pages[cursor ?? '']!)
    expect(await wholeList(read, 'rows')).toEqual({
      rows: [1, 2, 3, 4, 5],
      nextCursor: null,
      total: 5,
    })
    // the largest pages there are, the first of them without a cursor
    const limits = read.mock.calls.map(([query]) => query)
    expect(limits.map(({ cursor }) => cursor)).toEqual([undefined, 'b', 'c'])
    expect(new Set(limits.map(({ limit }) => limit)).size).toBe(1)
  })

  it('ends where a cursor comes back twice, and with whoever gives it up', async () => {
    const round = vi.fn(async () => ({ rows: [1], nextCursor: 'again' }))
    expect((await wholeList(round, 'rows')).rows).toEqual([1, 1])
    expect(round).toHaveBeenCalledTimes(2)
    const given = new AbortController()
    given.abort(new Error('left'))
    await expect(
      wholeList(async () => ({ rows: [1], nextCursor: 'b' }), 'rows', given.signal),
    ).rejects.toThrow('left')
  })
})
