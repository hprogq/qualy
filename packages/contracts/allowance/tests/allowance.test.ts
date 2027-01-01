import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import { Allowances, allowanceOf, countsFrom, daysOf, roomAgain } from '../src/index.ts'

const DAY = 86_400_000
const NOW = Date.parse('2027-01-20T00:00:00Z')
const rolling = { kind: 'rolling', days: 30 } as const
const fixed = { kind: 'fixed', from: NOW - 15 * DAY, until: NOW + 16 * DAY } as const

describe('what somebody may have', () => {
  it('is what the deployment says until somebody else answers for it', async () => {
    const configured = { amount: 5n, period: rolling }
    const ask = allowanceOf('ai.credits', { tenantId: 't' }, configured)
    expect(await Effect.runPromise(ask)).toBe(configured)
    const sold = { of: () => Effect.succeed({ amount: 9n, period: fixed }) }
    expect(await Effect.runPromise(ask.pipe(Effect.provideService(Allowances, sold)))).toEqual({
      amount: 9n,
      period: fixed,
    })
  })

  it('counts over the last days, or from when a stretch began', () => {
    expect(countsFrom(rolling, NOW)).toBe(NOW - 30 * DAY)
    expect(countsFrom(fixed, NOW)).toBe(fixed.from)
    // begun anew in between, it counts from there, until that is out of the days
    expect(countsFrom({ ...rolling, from: NOW - 2 * DAY }, NOW)).toBe(NOW - 2 * DAY)
    expect(countsFrom({ ...rolling, from: NOW - 60 * DAY }, NOW)).toBe(NOW - 30 * DAY)
    // room comes back as each use falls out of the days, or all at once
    expect(roomAgain(rolling, NOW - 10 * DAY)).toBe(NOW + 20 * DAY)
    expect(roomAgain(fixed, NOW - 10 * DAY)).toBe(fixed.until)
    expect([daysOf(rolling), daysOf(fixed)]).toEqual([30, 31])
  })
})
