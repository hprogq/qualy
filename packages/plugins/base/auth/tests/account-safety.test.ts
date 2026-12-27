import { describe, expect, it } from 'vitest'
import { safetyOf } from '../src/client/account/safety.ts'

// How well an account is kept, as a figure: what counts, what would raise it,
// and that nobody is marked down for what is not theirs to do.

type Own = Parameters<typeof safetyOf>[0]
type Way = Parameters<typeof safetyOf>[1][number]

const own = (over: Partial<Own>): Own =>
  ({
    email: 'a@b.c',
    emailVerified: true,
    businessNo: '1',
    passwordStatus: 'unavailable',
    ...over,
  }) as Own
const byNumber = {
  resolution: { mode: 'user-field', field: 'businessNo' },
  binding: null,
  bound: null,
  bindHref: null,
} as unknown as Way
const byPassword = (held: boolean) =>
  ({
    resolution: { mode: 'user-field', field: 'email' },
    binding: { mode: 'managed' },
    bound: held ? { hasCredential: true } : null,
    bindHref: null,
  }) as unknown as Way
const elsewhere = (isBound: boolean) =>
  ({
    resolution: { mode: 'binding-subject' },
    binding: { mode: 'self' },
    bound: isBound ? { hasCredential: false } : null,
    bindHref: isBound ? null : '/start',
  }) as unknown as Way

describe('how well an account is kept', () => {
  it('is whole for whoever has done all there is for them to do', () => {
    // one way in is all the institution has for them
    expect(safetyOf(own({}), [byNumber])).toMatchObject({ score: 100, steps: [] })
    expect(safetyOf(own({ passwordStatus: 'set' }), [byNumber, byPassword(true)])).toMatchObject({
      score: 100,
      steps: [],
    })
  })

  it('counts an address only once it is proven, by as much as proving it would raise it', () => {
    for (const email of ['a@b.c', null]) {
      const safety = safetyOf(own({ email, emailVerified: false }), [byNumber])
      expect(safety).toMatchObject({ score: 75, steps: [{ key: 'email', points: 25 }] })
    }
  })

  it('counts another way in where there is one to be had, and says which can be had now', () => {
    const unset = own({ passwordStatus: 'unset' })
    const only = safetyOf(unset, [byNumber, byPassword(false), elsewhere(false)])
    expect(only.score).toBe(80)
    expect(only.steps).toEqual([
      { key: 'second', points: 20, password: true, bind: [elsewhere(false)] },
    ])
    // a password waits for the address it is found again through
    const unproven = safetyOf({ ...unset, emailVerified: false }, [byNumber, byPassword(false)])
    expect(unproven.score).toBe(60)
    expect(unproven.steps).toEqual([
      { key: 'email', points: 20 },
      { key: 'second', points: 20, password: false, bind: [] },
    ])
    expect(safetyOf(unset, [byNumber, elsewhere(true)]).score).toBe(100)
  })

  it('is drawn of the same parts it is counted from', () => {
    const { score, shares } = safetyOf(own({ emailVerified: false, passwordStatus: 'set' }), [
      byNumber,
      byPassword(true),
    ])
    const whole = shares.reduce((sum, { weight }) => sum + weight, 0)
    const held = shares.reduce((sum, { weight, full }) => sum + weight * full, 0)
    expect(Math.round((held / whole) * 100)).toBe(score)
  })
})
