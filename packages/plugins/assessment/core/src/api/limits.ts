// The most of anything one request or one account may hold.

/**
 * The most phases one plan may hold.
 *
 * A real round has a handful; fifty is room for every supplementary period a
 * year could need. Without it a plan write was bounded only by the request
 * body, and a few tens of thousands of phases held the batch lock while each
 * was reviewed against the plan and written - then made every batch list
 * that showed the round pay for the whole timeline again.
 */
export const MAX_PLAN_PHASES = 50

/**
 * The most live claims one participant may hold on one question, whatever
 * the question allows (ruling of 2026-09-25: "no limit" means no business
 * rule, not no ceiling). Voided claims do not count, the same as for a
 * question's own limit. Every write that adds a claim - filing, recording,
 * importing - refuses past it rather than taking one more; a question may
 * not set a limit of its own above it.
 */
export const MAX_ENTRIES_PER_ITEM = 100

/** the question's own words, as the participant reads them above the form */
export const DESCRIPTION_MOST = 2000

/** the clause a question scores by, long enough for one with its table of amounts */
export const BASIS_MOST = 4000

/**
 * The most live claims one participant may hold across a whole round that
 * they filed themselves (or that were filed for them as if by them), on
 * every question together, counted the same way as the per-question
 * ceiling. Filing refuses past it.
 *
 * An allowance of its own, not a share of one pool with the office's
 * records: a participant who could fill a shared pool with drafts would
 * shut the office out of recording anything about them - a deduction
 * included - and nobody else may give those drafts up for them.
 */
export const MAX_PARTICIPANT_ENTRIES_PER_ACCOUNT = 200

/**
 * The most live administrative facts the office may hold about one
 * participant across a whole round, recorded or imported, on every question
 * together. Recording and importing refuse past it; nothing the participant
 * files counts against it.
 */
export const MAX_ADMINISTRATIVE_ENTRIES_PER_ACCOUNT = 100

/**
 * The most steps one review route may hold, the ordinary route and the
 * escalation route each. Every round frozen from a policy carries its steps
 * and every reviewer lookup walks them, so a policy past it is refused; the
 * editor stops offering another step once a route is full.
 */
export const MAX_STAGES_PER_ROUTE = 10

/**
 * The two allowances together: the most live claims one participant's
 * account can hold. It is what keeps an account readable: one reading
 * evaluates at most one amount per granted question and one per approved
 * claim, so as long as the questions a round may hold plus this stay within
 * MAX_ACCOUNT_EVALUATIONS, no account the writes admit is refused on
 * reading. No door counts against it directly; each counts against its own
 * allowance.
 */
export const MAX_ENTRIES_PER_ACCOUNT =
  MAX_PARTICIPANT_ENTRIES_PER_ACCOUNT + MAX_ADMINISTRATIVE_ENTRIES_PER_ACCOUNT

/**
 * The most distinct evaluations one reading of an account may ask for: the
 * questions that grant an amount on their own, plus every approved claim
 * whose determination differs from the others on its question (claims
 * determined alike are evaluated once). An account past it is refused as a
 * whole rather than scored in part.
 */
export const MAX_ACCOUNT_EVALUATIONS = 500

/**
 * The most business numbers a roster may be narrowed to at once, and how long
 * they may be written one after another. They stand in the address of the
 * page and of every read behind it, and what forwards an address on its way
 * here commonly takes no more than eight thousand characters of one.
 */
export const MAX_NUMBERS_TEXT = 6000
export const MAX_NUMBERS_LISTED = 500

/** and the most somebody may paste to add the people who have them */
export const MAX_NUMBERS_PASTED = 5000

/** the most people a stage is opened to one by one */
export const MAX_STAGE_PEOPLE = 5000

/** the most people one request lets back onto a roster, and the most it decides the place of */
export const MAX_READMITTED = 500
export const MAX_DECIDED = 1000

/** the most records one request takes back */
export const MAX_REVOKED = 500
