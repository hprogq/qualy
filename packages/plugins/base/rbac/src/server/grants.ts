import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { Authority } from './escalation.ts'
import { makeGrantQuestions } from './grants/asking.ts'
import { makeGrantAuthority } from './grants/authority.ts'
import { grantsDeps } from './grants/deps.ts'
import { makeGranting } from './grants/granting.ts'
import { makeGrantOptions } from './grants/options.ts'
import { makeHoldings } from './grants/holdings.ts'
import { makeGrantPlaces } from './grants/places.ts'
import { makeGrantReading } from './grants/reading.ts'
import { makeRevoking } from './grants/revoking.ts'
import { makeGrantSurvey } from './grants/surveying.ts'
import { makeGrantTerms } from './grants/terms.ts'
import { makeWithdrawing } from './grants/withdrawing.ts'

// Handing a role to somebody, and taking it back.
//
// Four separate questions, deliberately not merged. Whether the caller may
// touch grants of that reach at all (where); whether the office is theirs to
// appoint (what, by the role_grant_rules edges - the whole of appointment
// authority, settled when the edge was written); whether they may touch this
// particular role; and whether this role can be held by this person here.
// Only a SELF-grant asks a fifth: that the role adds no authority its taker
// does not already hold - the one grant that is an escalation. Holding a
// role's every permission says nothing about being the one who appoints it,
// and appointing an office does not require personally holding its duties.
// Taking somebody's grant back asks the giver's three questions again: what
// one could not appoint, one cannot remove either, through either door a
// grant goes back through. Only one's own grant is shed without the
// appointment, and a grant confined to an object goes with that object's own
// record when its owner closes the record.

export const make = Effect.fn('Rbac.grants.make')(function* (
  authorityFor: (actor: Principal) => Authority,
) {
  const deps = yield* grantsDeps(authorityFor)
  const authority = makeGrantAuthority(deps)
  const choosing = makeGrantOptions(deps, authority)
  const questions = makeGrantQuestions(deps, authority, choosing)
  const withdrawing = makeWithdrawing(deps)
  return {
    mayConferHoldingsOf: authority.mayConferHoldingsOf,
    options: choosing.options,
    ...makeGrantReading(deps, authority),
    ...makeGranting(deps, authority, questions),
    ...makeRevoking(withdrawing, authority, questions),
    ...makeHoldings(deps, withdrawing),
    ...makeGrantTerms(deps, authority),
    ...makeGrantPlaces(deps),
    survey: makeGrantSurvey(authority, questions),
  }
})
