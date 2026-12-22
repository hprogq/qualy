import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { whileBusy } from '../src/client/while-busy.ts'

const busy = { _tag: 'ASSESSMENT_FORMULA_AUTHORING_BUSY' }
const always = () => true

describe('asking while there is no room', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('asks again until there is room', async () => {
    const ask = vi.fn().mockRejectedValueOnce(busy).mockRejectedValueOnce(busy).mockResolvedValue(1)
    const answer = whileBusy(ask, always)
    await vi.runAllTimersAsync()
    await expect(answer).resolves.toBe(1)
    expect(ask).toHaveBeenCalledTimes(3)
  })

  it('says any other refusal at once', async () => {
    const refusal = { _tag: 'ASSESSMENT_FORMULA_TYPECHECK_FAILED' }
    const ask = vi.fn().mockRejectedValue(refusal)
    await expect(whileBusy(ask, always)).rejects.toBe(refusal)
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('stops once nobody waits for the answer, and gives up in the end', async () => {
    let wanted = true
    const ask = vi.fn().mockRejectedValue(busy)
    const left = expect(whileBusy(ask, () => wanted)).rejects.toBe(busy)
    await vi.advanceTimersByTimeAsync(100)
    wanted = false
    await vi.runAllTimersAsync()
    await left
    expect(ask).toHaveBeenCalledTimes(1)

    const spent = expect(whileBusy(ask, always)).rejects.toBe(busy)
    await vi.runAllTimersAsync()
    await spent
    expect(ask).toHaveBeenCalledTimes(7)
  })
})
