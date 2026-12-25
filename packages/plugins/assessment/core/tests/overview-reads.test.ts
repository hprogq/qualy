import { describe, expect, it } from 'vitest'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { overviewReads } from '../src/client/overview-reads.ts'

// The front page's reads as the page and the server that reads first for it
// both make them: the same inputs, the same cache keys.

describe("the front page's reads", () => {
  it('asks for a few lines of each story, each told once', () => {
    const { news, judged } = overviewReads('b')
    expect(news).toEqual({
      params: { batchId: 'b' },
      query: { perspective: 'participant', about: 'result', latest: 'claim', limit: '6' },
    })
    expect(judged).toEqual({
      params: { batchId: 'b' },
      query: { perspective: 'reviewer', about: 'own', limit: '5' },
    })
  })

  it('names the same cache entry on either side, and another for each story', () => {
    const key = (of: 'news' | 'judged') =>
      queryKeyOf('assessment', 'listMyActivity', overviewReads('b')[of])
    expect(key('news')).toEqual(key('news'))
    expect(key('news')).not.toEqual(key('judged'))
    expect(queryKeyOf('assessment', 'getBatch')).toEqual(['assessment', 'getBatch'])
  })
})
