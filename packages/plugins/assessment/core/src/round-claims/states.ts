/**
 * How a claim stands to whoever answers for the whole round, in the order it
 * calls for them: nobody can judge it, it waits for its owner, it waits for a
 * reviewer, it was refused, it was passed - or its question was withdrawn,
 * and none of that matters any more. One given up by its owner, or revoked by
 * the office, is in no list; it is only met where somebody names it.
 */
export const CLAIM_STATES = [
  'stuck',
  'owner',
  'review',
  'refused',
  'settled',
  'off',
  'gone',
] as const
export type ClaimStanding = (typeof CLAIM_STATES)[number]
