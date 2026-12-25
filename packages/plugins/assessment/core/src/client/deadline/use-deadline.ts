import { useState } from 'react'
import {
  deadlineOf,
  type ResponseChoices,
  responseChoices,
  type ResponseRule,
  type ResponseWithin,
} from '../../review/terms.ts'

// Choosing until when somebody has to answer, for whatever asks them to.

export interface Deadline {
  readonly rule: ResponseRule
  readonly choices: ResponseChoices
  /** what is chosen; null while nothing can be */
  readonly within: ResponseWithin | null
  /** the instant it comes to, counted from now */
  readonly at: number | null
  readonly now: number
  readonly choose: (next: ResponseWithin) => void
}

/** still on offer: what the round allows moves while a dialog is open, and between two of them */
const offered = (choices: ResponseChoices, chosen: ResponseWithin | null): boolean =>
  chosen !== null &&
  (chosen.kind === 'review-end' ? choices.reviewEnd !== null : choices.days.includes(chosen.days))

/**
 * What a form that has to set a deadline holds: null where the round sets
 * none, and then nothing is asked and nothing sent.
 *
 * It starts on the round's usual time, or on what was chosen before where the
 * form comes back with what it said.
 */
export const useDeadline = (
  rule: ResponseRule | null,
  initial?: ResponseWithin | null,
): Deadline | null => {
  const [chosen, choose] = useState<ResponseWithin | null>(initial ?? null)
  // counted from the minute the form is read: the server counts again from
  // the moment it is sent, and a form does not stay open for hours
  const [now] = useState(() => Date.now())
  if (rule === null) return null
  const choices = responseChoices(rule, now)
  const within: ResponseWithin | null = offered(choices, chosen)
    ? chosen
    : choices.preset === null
      ? null
      : { kind: 'days', days: choices.preset }
  const set = deadlineOf(rule, within, now)
  return { rule, choices, within, at: 'at' in set ? set.at : null, now, choose }
}

/** whether a form may be sent as far as its deadline goes */
export const deadlineSet = (deadline: Deadline | null): boolean =>
  deadline === null || deadline.within !== null

/** what goes out with it: nothing at all where the round sets no deadlines */
export const withinSent = (deadline: Deadline | null): { readonly within?: ResponseWithin } =>
  deadline?.within == null ? {} : { within: deadline.within }
