import { byOffice, type Claim, offAccountOf } from '../claims/model.ts'
import { offWord } from '../claims/state-words.ts'
import type { StatedClaim } from './statement.ts'

/** one of the reader's own claims, as their statement says it */
export const ownStated = (claim: Claim, closed: boolean): StatedClaim => ({
  id: claim.id,
  itemId: claim.item.id,
  question: claim.item.title,
  state: claim.state,
  name: claim.name,
  course: claim.course,
  fresh: claim.fresh,
  worth: claim.worth,
  office: byOffice(claim.entry),
  off: offAccountOf(claim),
  says: offWord(claim, closed),
})
