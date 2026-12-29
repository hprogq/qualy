import { describe, expect, it } from 'vitest'
import { placesOf } from '../src/charters/places.ts'

// What each clause of a file is called where its number alone does not say it.

type Line = readonly [depth: number, label: string, topic?: string, kind?: 'section' | 'clause']

const pathsOf = (lines: readonly Line[], origin = 'file') => {
  const clauses = lines.map(([depth, label, topic = '', kind = 'clause'], at) => ({
    id: String(at),
    kind,
    depth,
    label,
    topic,
    origin,
  }))
  const places = placesOf(clauses)
  return clauses
    .filter(({ kind }) => kind === 'clause')
    .map(({ id }) => {
      const { path, seat } = places.get(id)!
      return path || seat
    })
}

describe('what a clause is called', () => {
  it('is its number wherever one number is one clause', () => {
    expect(
      pathsOf([
        [0, '第一章', '总则', 'section'],
        [1, '第一条'],
        [1, '第二条'],
        [0, '第二章', '认定', 'section'],
        [1, '第三条'],
      ]),
    ).toEqual(['第一条', '第二条', '第三条'])
  })

  it('takes as many of the numbers it stands under as say which it is', () => {
    expect(
      pathsOf([
        [0, '一、', '原则', 'section'],
        [1, '1.'],
        [1, '5.'],
        [0, '二、', '办法', 'section'],
        [1, '（一）', '范围', 'section'],
        [2, '1.'],
        [2, '2.'],
        [1, '（二）', '标准', 'section'],
        [2, '1.'],
        [2, '2.'],
      ]),
    ).toEqual(['一、1.', '5.', '（一）1.', '（一）2.', '（二）1.', '（二）2.'])
    // the same number under the same number, in two parts
    expect(
      pathsOf([
        [0, 'Part A', '', 'section'],
        [1, '1', 'Scope', 'section'],
        [2, '(a)'],
        [0, 'Part B', '', 'section'],
        [1, '1', 'Scope', 'section'],
        [2, '(a)'],
      ]),
    ).toEqual(['Part A 1 (a)', 'Part B 1 (a)'])
  })

  it('goes by a heading where the parts have no number, cut short where that is long', () => {
    expect(
      pathsOf([
        [0, '', 'Purpose', 'section'],
        [1, '1.'],
        [0, '', 'What everybody who keeps a record is asked for', 'section'],
        [1, '1.'],
      ]),
    ).toEqual(['Purpose 1.', 'What everybody who keeps… 1.'])
  })

  it('counts those nobody numbered, each kind by itself', () => {
    expect(
      pathsOf([
        [0, ''],
        [0, '第一条'],
        [0, ''],
      ]),
    ).toEqual([1, '第一条', 2])
    expect(pathsOf([[0, '']], 'drafted')).toEqual([1])
  })

  it('goes on from the article for whatever stands in one', () => {
    const clauses = (
      [
        [0, '第一章', 'section'],
        [1, '第四条', 'clause'],
        [2, '（三）', 'clause'],
        [3, '1.', 'clause'],
        [4, '（2）', 'clause'],
        [1, '第五条', 'clause'],
        [2, '（三）', 'clause'],
        [2, '', 'clause'],
        [2, '', 'clause'],
      ] as const
    ).map(([depth, label, kind], at) => ({
      id: String(at),
      kind,
      depth,
      label,
      topic: '',
      origin: 'file',
    }))
    const places = placesOf(clauses)
    expect(clauses.slice(1).map(({ id }) => Object.values(places.get(id)!))).toEqual([
      ['第四条', null],
      ['第四条（三）', null],
      ['第四条（三）1.', null],
      ['第四条（三）1.（2）', null],
      ['第五条', null],
      ['第五条（三）', null],
      // a paragraph nobody numbered is called by what it is a paragraph of
      ['第五条', 1],
      ['第五条', 2],
    ])
  })

  it('leaves two that cannot be told apart as they are', () => {
    expect(
      pathsOf([
        [0, '1.'],
        [0, '1.'],
      ]),
    ).toEqual(['1.', '1.'])
  })
})
