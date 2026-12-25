import { describe, expect, it } from 'vitest'
import { inParts } from '../src/client/in-parts.ts'

describe('a long list handed over a part at a time', () => {
  const all = [1, 2, 3, 4, 5]

  it('goes in order, each part once the one before it was answered', async () => {
    const sent: (readonly number[])[] = []
    let under = 0
    const handed = await inParts(all, 2, async (part) => {
      expect(++under).toBe(1)
      sent.push(part)
      await Promise.resolve()
      under -= 1
      return part.length
    })
    expect(sent).toEqual([[1, 2], [3, 4], [5]])
    expect(handed).toEqual({ done: [2, 2, 1], left: [], stopped: null })
  })

  it('keeps what went through, and gives back the rest with what stopped it', async () => {
    const stopped = new Error('gone')
    const handed = await inParts(all, 2, (part) =>
      part.includes(3) ? Promise.reject(stopped) : Promise.resolve(part.length),
    )
    expect(handed).toEqual({ done: [2], left: [3, 4, 5], stopped })
  })

  it('fails as a whole where nothing was done', async () => {
    const stopped = new Error('gone')
    await expect(inParts(all, 2, () => Promise.reject(stopped))).rejects.toBe(stopped)
  })
})
