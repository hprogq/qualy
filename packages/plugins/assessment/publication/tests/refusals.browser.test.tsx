import { describe, expect, it } from 'vitest'
import { sayFailure } from '../src/client/refusals.ts'
import { REFUSALS } from '../src/errors.ts'

// Every reason something is refused for is said, and none as another: a code
// that is not spelled the way its message names it is told as the last of them.

describe('why something asked of a publication was not done', () => {
  it('is said for each reason in words of its own', () => {
    const said = REFUSALS.map((reason) =>
      sayFailure({ _tag: 'ASSESSMENT_PUBLICATION_REFUSED', reason }),
    )
    expect(new Set(said).size).toBe(REFUSALS.length)
  })

  it('is said for each moment that cannot be chosen', () => {
    const said = (['round-not-begun', 'before-round-began', 'in-the-future'] as const).map(
      (reason) => sayFailure({ _tag: 'ASSESSMENT_MOMENT_REFUSED', reason }),
    )
    expect(new Set(said).size).toBe(3)
  })
})
