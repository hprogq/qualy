import { describe, expect, it } from 'vitest'
import { unfinished } from '../src/server/unfinished.ts'

// What can be read of a call that a model is still writing.

/** nothing in it that is not in the whole, and nothing in another place */
const fits = (part: unknown, whole: unknown): boolean => {
  if (typeof part === 'string') return typeof whole === 'string' && whole.startsWith(part)
  if (Array.isArray(part))
    return (
      Array.isArray(whole) &&
      part.length <= whole.length &&
      part.every((one, at) => fits(one, whole[at]))
    )
  if (typeof part === 'object' && part !== null)
    return (
      typeof whole === 'object' &&
      whole !== null &&
      Object.entries(part).every(
        ([key, one]) =>
          Object.hasOwn(whole, key) && fits(one, (whole as Record<string, unknown>)[key]),
      )
    )
  return part === whole
}

const WHOLE = {
  rooms: [
    { room: '一楼会议室', seats: 12, time: '周三 “上午”\n九点', projector: true },
    { room: 'Room 2 \\ "small"', seats: -0.5, note: null, guests: [[], {}, ['小周']] },
  ],
  '': 'an empty key',
  far: { deep: { deeper: { deepest: [1e3, 20, 3] } } },
}

describe('a call that is still being written', () => {
  it.each([
    ['as it comes', JSON.stringify(WHOLE)],
    ['with spaces and lines', JSON.stringify(WHOLE, null, 2)],
    [
      'with letters written as numbers',
      JSON.stringify(WHOLE).replace(
        /[\u4e00-\u9fff]/g,
        (one) => `\\u${one.charCodeAt(0).toString(16)}`,
      ),
    ],
  ])('is read as far as it goes, %s', (_, text) => {
    expect(unfinished(text)).toEqual(WHOLE)
    let seen = 0
    for (let at = 0; at < text.length; at++) {
      const read = unfinished(text.slice(0, at))
      if (read === undefined) continue
      seen++
      expect(fits(read, WHOLE), text.slice(0, at)).toBe(true)
    }
    // from its first bracket on there is something to be read
    expect(seen).toBe(text.length - 1)
  })

  it('has as much of a string as there is, and nothing of a number that may go on', () => {
    expect(unfinished('{"name":"志愿服务')).toEqual({ name: '志愿服务' })
    expect(unfinished('{"name":"a\\')).toEqual({ name: 'a' })
    expect(unfinished('{"seats":1')).toEqual({})
    expect(unfinished('{"seats":12,')).toEqual({ seats: 12 })
    expect(unfinished('{"open":tru')).toEqual({})
    expect(unfinished('{"na')).toEqual({})
    expect(unfinished('')).toBeUndefined()
  })

  it('takes whatever a model may write, and hurts nobody', () => {
    for (const odd of ['nonsense', '{,,,', '[1 2 3]', '{"a" 1}', ']', '{"a":}', '"\\u12', '{1:2}'])
      expect(() => unfinished(odd)).not.toThrow()
    expect(() => unfinished('['.repeat(200_000))).not.toThrow()
    expect(() => unfinished('{"a":'.repeat(50_000))).not.toThrow()
    const read = unfinished('{"__proto__":{"seen":true},"b":"c"}') as Record<string, unknown>
    expect(read['b']).toBe('c')
    expect(({} as Record<string, unknown>)['seen']).toBeUndefined()
  })
})
