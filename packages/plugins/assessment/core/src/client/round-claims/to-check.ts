import { FINDING_KINDS, type FindingKind } from '../../round-claims/finding-kinds.ts'
import type { ItemDto } from '../entry/model.ts'
import type { FindingsDto, RoundClaims, RoundFindingsDto } from './use-round-claims.ts'

// How much there is of what: the claims of some questions, and what is worth
// another look by the kinds that can be noted as looked at. What reviewers
// determined otherwise than it was filed is told beside those and calls for
// nothing.

const none = { all: 0, review: 0 }

/** how many of some questions' claims there are, and how many of those are out for review */
export const countOf = (work: RoundClaims, items: readonly Pick<ItemDto, 'id'>[]) =>
  items.reduce((sum, item) => {
    const one = work.counts.get(item.id) ?? none
    return { all: sum.all + one.all, review: sum.review + one.review }
  }, none)

/**
 * What was found of one kind, as far as it asks for a look by itself. What
 * was determined differently in a field that hardly a name agrees in is
 * listed with the rest, and marked nowhere.
 */
export const callingIn = (findings: RoundFindingsDto, kind: FindingKind) =>
  kind === 'differ' ? findings.differ.filter(({ calls }) => calls) : findings[kind]

/** the questions with something to check, and in how many ways */
export const toCheckOn = (findings: RoundFindingsDto | undefined): ReadonlyMap<string, number> => {
  const on = new Map<string, number>()
  for (const kind of FINDING_KINDS)
    for (const { itemId } of findings === undefined ? [] : callingIn(findings, kind))
      on.set(itemId, (on.get(itemId) ?? 0) + 1)
  return on
}

/** the kinds of which there is anything at all in the round */
export const kindsToCheck = (findings: RoundFindingsDto | undefined): readonly FindingKind[] =>
  FINDING_KINDS.filter((kind) => findings !== undefined && callingIn(findings, kind).length > 0)

/** how many of a kind nobody has looked at yet */
export const openOf = (findings: FindingsDto, kind: FindingKind): number =>
  findings[kind]?.open.many ?? 0
