import { gateAllows } from '../../phase/gate.ts'

const SOME_ITEM: ReadonlySet<string> = new Set([''])
const NOBODY: ReadonlySet<string> = new Set()

/**
 * Whether an item allowance would change anything this stage opens.
 *
 * Asked of the gate: an allowance that names some other item refuses exactly
 * the actions it narrows, and reviewing is never among them. A stage that
 * opens none of those has nothing for an allowance to narrow.
 */
export const narrowsByItem = (profile: readonly string[]): boolean =>
  profile.some((code) => {
    const decision = gateAllows({ code, profile, itemScope: SOME_ITEM, participantScope: NOBODY })
    return !decision.allowed && decision.reason === 'item-out-of-scope'
  })
