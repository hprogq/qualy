import { byOffice, type Claim, type ListedState, type OffAccount, offAccountOf } from './model.ts'
import * as m from '#messages'

// How a claim stands, in the few words a heading or a column has room for.
//
// A round that is over promises nothing: what was still open when it ended
// says what never happened, not what is being waited for.

const OPEN: Readonly<Record<OffAccount, () => string>> = {
  asked: m.claims_stateAsked,
  returned: m.claims_stateReturned,
  review: m.claims_stateReview,
  draft: m.claims_stateDraft,
  refused: m.claims_stateRefused,
}

/** a claim that counts for nothing */
export const offWord = (claim: Claim, closed: boolean): string => {
  const as = offAccountOf(claim)
  if (as !== null) return closed ? m.claims_ended({ as }) : OPEN[as]()
  if (claim.state === 'settled') return m.claims_countsNot()
  return (
    byOffice(claim.entry)
      ? m.claims_actRevoked
      : claim.item.status === 'voided'
        ? m.items_statusVoided
        : m.claims_stateGivenUp
  )()
}

const PART: Readonly<Record<ListedState, () => string>> = {
  todo: m.claims_partTodo,
  draft: m.claims_partDraft,
  review: m.claims_partReview,
  refused: m.claims_partRefused,
  settled: m.claims_partSettled,
}
const ENDED: Partial<Readonly<Record<ListedState, OffAccount>>> = {
  todo: 'returned',
  draft: 'draft',
  review: 'review',
}

/** the claims of one state together */
export const partName = (state: ListedState, closed: boolean): string => {
  const as = ENDED[state]
  return closed && as !== undefined ? m.claims_ended({ as }) : PART[state]()
}
