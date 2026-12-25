// How long whoever filed a claim is given when it comes back to them
// (§32.120): the time to answer a reviewer's ask, or to revise a claim that
// was sent back. The round sets the bounds, whoever asks picks within them,
// and the instant picked is what counts from then on - a later change of the
// bounds moves no deadline anybody was already given.
//
// Read by the page as by the server, so what a form offers is what is taken.

const DAY = 24 * 60 * 60 * 1000

/** the longest a round may give anybody */
export const MAX_RESPONSE_DAYS = 30

/** whole days */
export interface ResponseTerms {
  readonly min: number
  readonly max: number
  /** what a form starts on */
  readonly preset: number
}

/** what a fresh round starts with */
export const DEFAULT_RESPONSE_TERMS: ResponseTerms = { min: 1, max: 7, preset: 3 }

/** what whoever asks chose: a number of days, or as long as reviewing goes on */
export type ResponseWithin =
  | { readonly kind: 'days'; readonly days: number }
  | { readonly kind: 'review-end' }

export const termsInOrder = ({ min, max, preset }: ResponseTerms): boolean =>
  [min, max, preset].every(Number.isInteger) &&
  min >= 1 &&
  min <= preset &&
  preset <= max &&
  max <= MAX_RESPONSE_DAYS

export const sameTerms = (one: ResponseTerms | null, other: ResponseTerms | null): boolean =>
  one === null || other === null
    ? one === other
    : one.min === other.min && one.max === other.max && one.preset === other.preset

/** the terms as a round's row keeps them: all three, or none while it sets no deadlines */
export const termsOfRow = (row: {
  readonly responseDaysMin: number | null
  readonly responseDaysMax: number | null
  readonly responseDaysPreset: number | null
}): ResponseTerms | null =>
  row.responseDaysMin === null || row.responseDaysMax === null || row.responseDaysPreset === null
    ? null
    : { min: row.responseDaysMin, max: row.responseDaysMax, preset: row.responseDaysPreset }

/** how a round gives time now: its terms, and until when it reviews */
export interface ResponseRule {
  readonly terms: ResponseTerms
  /** when reviewing ends; null while nobody has said when */
  readonly until: number | null
  /** reviewing is over, and nobody can be given any time */
  readonly over: boolean
}

export interface ResponseChoices {
  /** the whole days on offer, shortest first; none when there is no longer time for the shortest */
  readonly days: readonly number[]
  /** the one a form starts on */
  readonly preset: number | null
  /** the end of reviewing, on offer in place of the days it cut off */
  readonly reviewEnd: number | null
}

/** what may be chosen at `now`: no deadline runs past the end of reviewing */
export const responseChoices = (
  { terms, until, over }: ResponseRule,
  now: number,
): ResponseChoices => {
  const room = over ? 0 : until === null ? Number.POSITIVE_INFINITY : until - now
  const days = Array.from(
    { length: terms.max - terms.min + 1 },
    (_, step) => terms.min + step,
  ).filter((count) => count * DAY <= room)
  const longest = days.at(-1)
  return {
    days,
    preset: longest === undefined ? null : Math.min(terms.preset, longest),
    reviewEnd:
      until !== null && longest !== undefined && until < now + terms.max * DAY ? until : null,
  }
}

export type DeadlineRefusal =
  /** the round sets deadlines, and none was chosen */
  | 'deadline-required'
  /** the round sets none, and one was */
  | 'deadline-not-allowed'
  | 'deadline-out-of-range'
  /** less is left of reviewing than the shortest time anybody may be given */
  | 'no-time-to-answer'

/** the instant a choice comes to, or why it cannot be made */
export const deadlineOf = (
  rule: ResponseRule | null,
  within: ResponseWithin | null,
  now: number,
): { readonly at: number | null } | { readonly refusal: DeadlineRefusal } => {
  if (rule === null) return within === null ? { at: null } : { refusal: 'deadline-not-allowed' }
  const choices = responseChoices(rule, now)
  if (choices.days.length === 0) return { refusal: 'no-time-to-answer' }
  if (within === null) return { refusal: 'deadline-required' }
  if (within.kind === 'review-end') {
    return choices.reviewEnd === null
      ? { refusal: 'deadline-out-of-range' }
      : { at: choices.reviewEnd }
  }
  return choices.days.includes(within.days)
    ? { at: now + within.days * DAY }
    : { refusal: 'deadline-out-of-range' }
}
