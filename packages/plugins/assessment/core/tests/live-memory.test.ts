import { describe, expect, it } from 'vitest'
import type { AssessmentLiveEvent } from '../src/live/events.ts'
import { announcementMemory } from '../src/live/memory.ts'

// What a page missed between being drawn and dialling, as far as the process
// that answers it can vouch for that.

const said = (n: number): AssessmentLiveEvent => ({
  tenantId: 'tenant',
  batchId: `batch-${String(n)}`,
  kind: 'entries-changed',
  subjectUserId: null,
})

const begin = (at = 1_000_000) => {
  let clock = at
  const memory = announcementMemory(() => clock)
  return {
    memory,
    pass: (ms: number) => {
      clock += ms
    },
    now: () => clock,
  }
}

describe('what was announced lately', () => {
  it('is told from an instant on, a little before it included', () => {
    const { memory, pass, now } = begin()
    memory.listening()
    pass(10_000)
    memory.heard(said(1))
    pass(5_000)
    const drawn = now()
    // still on its way as the page was read
    memory.heard(said(2))
    pass(500)
    memory.heard(said(3))
    expect(memory.since(drawn)?.map(({ batchId }) => batchId)).toEqual(['batch-2', 'batch-3'])
    pass(2_000)
    expect(memory.since(now() - 200)).toHaveLength(1)
    pass(10_000)
    expect(memory.since(now())).toEqual([])
  })

  it('is not known for a time nobody was listening', () => {
    const { memory, pass, now } = begin()
    // not up yet
    expect(memory.since(now())).toBeUndefined()
    memory.listening()
    // up for less than the margin a page is given
    pass(1_000)
    expect(memory.since(now())).toBeUndefined()
    pass(4_000)
    expect(memory.since(now())).toEqual([])
    memory.deaf()
    expect(memory.since(now())).toBeUndefined()
    pass(3_000)
    memory.listening()
    // the page was drawn while the listener was down
    const drawn = now() - 1_000
    pass(5_000)
    expect(memory.since(drawn)).toBeUndefined()
    expect(memory.since(now())).toEqual([])
  })

  it('is not known for too long ago, nor for an instant still to come', () => {
    const { memory, pass, now } = begin()
    memory.listening()
    const drawn = now() + 3_000
    pass(60_000)
    expect(memory.since(drawn)).toEqual([])
    pass(90_000)
    expect(memory.since(drawn)).toBeUndefined()
    expect(memory.since(now() + 60_000)).toBeUndefined()
    expect(memory.since(Number.NaN)).toBeUndefined()
  })

  it('is not vouched for past what is kept of a busy time', () => {
    const { memory, pass, now } = begin()
    memory.listening()
    pass(5_000)
    const drawn = now()
    for (let n = 0; n < 6_000; n++) {
      memory.heard(said(n))
      pass(1)
    }
    // some of it is gone, and it says so rather than telling the rest
    expect(memory.since(drawn)).toBeUndefined()
    const later = memory.since(now())
    expect(later).toBeDefined()
    expect(later!.length).toBeLessThanOrEqual(2_001)
    expect(later!.at(-1)?.batchId).toBe('batch-5999')
  })
})
