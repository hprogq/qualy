import { describe, expect, it } from 'vitest'
import { abandonConsequence } from '../src/client/entry/standing.ts'

// Giving a claim up is the whole claim, never only an appeal on it (ruling
// of 2026-09-25 #16): the confirmation says a running appeal ends with it,
// and a counted result leaves the score.
describe('what giving a claim up takes with it', () => {
  it('names the appeal and the score only where they are at stake', () => {
    const at = (status: string, origin: string | null) =>
      abandonConsequence({
        status,
        openRound: origin === null ? null : { origin },
      } as never)
    expect(at('approved', 'appeal')).toBe('appeal-and-result')
    expect(at('rejected', 'appeal')).toBe('appeal')
    // a re-examination staff opened is not the owner's appeal
    expect(at('approved', 'reopen')).toBe('reopen-and-result')
    expect(at('rejected', 'reopen')).toBe('reopen')
    expect(at('approved', null)).toBe('result')
    expect(at('rejected', null)).toBe('claim')
    expect(at('draft', null)).toBe('claim')
    expect(at('in_review', 'initial')).toBe('claim')
  })
})
